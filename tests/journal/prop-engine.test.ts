import assert from "node:assert/strict";
import { computeDrawdown } from "../../src/lib/drawdown.ts";
import { sessionDateOf, nyDateKey, nyTimeParts } from "../../src/lib/tz.ts";
import { PROP_FIRMS, PROP_PRESETS, challengePatchFromPreset, firmMetaById, inferPlanTrack } from "../../src/lib/prop-presets.ts";
import {
  buildAccountEvaluation,
  computeConsistency,
  computeDailyLossStatus,
  sortAccountsByProximity,
} from "../../src/lib/prop-rules.ts";
import {
  computeFeeLedgerSummary,
  computeUpcomingRenewals,
  exportFeeLedgerCsv,
} from "../../src/lib/fee-ledger.ts";
import { scopeToPrimary } from "../../src/lib/challenges.ts";
import type { Challenge, FeeLedgerEntry, JournalEntry, JournalSettings } from "../../src/lib/types.ts";

/* ---- 1. America/New_York & DST + Session Boundaries ---- */
{
  // Winter EST (UTC-5): 2026-01-15T04:30:00Z = 2026-01-14 23:30 EST
  const est = new Date("2026-01-15T04:30:00Z");
  assert.equal(nyDateKey(est), "2026-01-14");
  assert.equal(nyTimeParts(est).hour, 23);

  // Summer EDT (UTC-4): 2026-07-15T04:30:00Z = 2026-07-15 00:30 EDT
  const edt = new Date("2026-07-15T04:30:00Z");
  assert.equal(nyDateKey(edt), "2026-07-15");
  assert.equal(nyTimeParts(edt).hour, 0);

  // Futures 6pm ET rollover: Tue 18:30 -> Wed; Fri 18:30 -> Mon; Sun 19:00 -> Mon
  assert.equal(sessionDateOf("2026-10-06", "18:30", "futures"), "2026-10-07");
  assert.equal(sessionDateOf("2026-10-06", "16:59", "futures"), "2026-10-06");
  assert.equal(sessionDateOf("2026-10-09", "18:30", "futures"), "2026-10-12"); // Fri -> Mon
  assert.equal(sessionDateOf("2026-10-11", "19:00", "futures"), "2026-10-12"); // Sun -> Mon

  // CFD 5pm ET rollover
  assert.equal(sessionDateOf("2026-10-06", "17:00", "cfd"), "2026-10-07");
  assert.equal(sessionDateOf("2026-10-06", "16:59", "cfd"), "2026-10-06");

  // Legacy calendar
  assert.equal(sessionDateOf("2026-10-06", "23:30", "calendar"), "2026-10-06");
}

/* ---- 2. Verified Prop Presets ---- */
{
  assert.equal(PROP_FIRMS.length, 32);
  assert.ok(PROP_PRESETS.length >= 1100);

  const tdqp = PROP_PRESETS.find(
    (p) => p.firmName === "TradeDay" && p.planName === "Quick Pay" && p.accountKind === "funded" && p.sizeLabel === "$50K",
  );
  assert.ok(tdqp, "TradeDay Quick Pay 50K Funded preset missing");
  assert.equal(tdqp.payoutsLowerDrawdownBalance, false);

  const topstepXfa = PROP_PRESETS.find(
    (p) => p.firmName === "Topstep" && p.planName === "XFA" && p.sizeLabel === "$50K",
  );
  assert.ok(topstepXfa);
  assert.equal(topstepXfa.payoutLocksFloor, true);
  assert.equal(topstepXfa.lockLevelDelta, 0);
  const patch = challengePatchFromPreset(topstepXfa);
  assert.equal(patch.sessionClock, "futures");
  assert.equal(patch.minDayProfit, 150);
}

/* ---- 3. Drawdown, Lock Level & Payout Chronology ---- */
{
  // EOD trailing with lock level $50,100
  const eod = computeDrawdown({
    startingBalance: 50_000,
    maxDrawdown: 2_000,
    mode: "dynamic",
    basis: "eod",
    lockLevel: 50_100,
    sessionClock: "futures",
    asOf: "2026-10-15",
    trades: [
      { date: "2026-10-12", pnl: 1_500 },
      { date: "2026-10-13", pnl: 600 },
      { date: "2026-10-14", pnl: 900 },
    ],
  });
  assert.equal(eod.threshold, 50_100);
  assert.equal(eod.floorLocked, true);
  assert.equal(eod.remaining, 2_900);

  // Payout lowers balance & locks floor when payoutLocksFloor=true
  const withPayout = computeDrawdown({
    startingBalance: 50_000,
    maxDrawdown: 2_000,
    mode: "dynamic",
    basis: "eod",
    lockLevel: 50_000,
    payoutLocksFloor: true,
    payoutsLowerDrawdownBalance: true,
    sessionClock: "futures",
    asOf: "2026-10-15",
    trades: [{ date: "2026-10-12", pnl: 1_500 }],
    payouts: [{ date: "2026-10-13", amount: 1_000 }],
  });
  assert.equal(withPayout.currentEquity, 50_500);
  assert.equal(withPayout.threshold, 50_000);
  assert.equal(withPayout.remaining, 500);

  // Gross-profit firm (payoutsLowerDrawdownBalance=false): payout does NOT reduce drawdown ruleBalance
  const grossPayout = computeDrawdown({
    startingBalance: 50_000,
    maxDrawdown: 2_000,
    mode: "dynamic",
    basis: "live",
    lockLevel: 50_000,
    payoutsLowerDrawdownBalance: false,
    asOf: "2026-10-15",
    trades: [
      { date: "2026-10-12", pnl: 3_000 },
      { date: "2026-10-14", pnl: -600 },
    ],
    payouts: [{ date: "2026-10-13", amount: 2_500 }],
  });
  assert.equal(grossPayout.currentEquity, 49_900);
  assert.equal(grossPayout.ruleBalance, 52_400);
  assert.equal(grossPayout.breached, false);
  assert.equal(grossPayout.remaining, 2_400);

  // Already-trading account with initialFloor
  const joined = computeDrawdown({
    startingBalance: 50_000,
    maxDrawdown: 2_000,
    mode: "dynamic",
    basis: "eod",
    priorPnl: 2_500,
    initialFloor: 51_000,
    asOf: "2026-10-15",
    trades: [],
  });
  assert.equal(joined.currentEquity, 52_500);
  assert.equal(joined.threshold, 51_000);
  assert.equal(joined.remaining, 1_500);
}

/* ---- 4. Dynamic Daily Loss Tiers & Soft/Hard ---- */
{
  const tradeifyFunded: Challenge = {
    id: "tf-1",
    name: "Tradeify 50K Growth",
    startingBalance: 50_000,
    maxDrawdown: 2_000,
    drawdownMode: "dynamic",
    trailingBasis: "eod",
    accountKind: "funded",
    sessionClock: "futures",
    dailyLossLimit: 1_250,
    dailyLossMode: "soft",
    dailyLossSteps: [{ kind: "balance_delta", triggerProfit: 3_000, newLimit: 2_000, resetsOnPayout: true }],
    createdAt: 1,
  };
  const baseTrade: JournalEntry = {
    id: "t1",
    date: "2026-10-12",
    pnl: 3_100,
    rr: 2,
    instrument: "MNQ",
    direction: "long",
    setup: "Sweep",
    notes: "",
    images: [],
    challengeId: "tf-1",
    createdAt: 10,
    updatedAt: 10,
  };
  const dd = computeDrawdown({ startingBalance: 50_000, maxDrawdown: 2_000, mode: "dynamic", basis: "eod", trades: [baseTrade], asOf: "2026-10-14" });
  const dllNextDay = computeDailyLossStatus(tradeifyFunded, [baseTrade], [], dd, "2026-10-13");
  assert.equal(dllNextDay.limit, 2_000);
  const dllAfterPayout = computeDailyLossStatus(
    tradeifyFunded,
    [baseTrade],
    [{ date: "2026-10-13", amount: 1_000 }],
    dd,
    "2026-10-14",
  );
  assert.equal(dllAfterPayout.limit, 1_250);
}

/* ---- 5. Consistency Rule & Gap ---- */
{
  const ch: Challenge = {
    id: "c1",
    name: "Eval",
    startingBalance: 50_000,
    targetBalance: 53_000,
    accountKind: "evaluation",
    sessionClock: "futures",
    consistencyLimitPct: 50,
    consistencyScope: "pass",
    consistencyBasis: "total_profit",
    createdAt: 1,
  };
  const mk = (id: string, date: string, pnl: number): JournalEntry => ({
    id, date, pnl, rr: 1, instrument: "MNQ", direction: "long", setup: "A", notes: "", images: [], challengeId: "c1", createdAt: 1, updatedAt: 1,
  });
  const trades = [mk("1", "2026-10-05", 1_800), mk("2", "2026-10-06", 400), mk("3", "2026-10-07", -200), mk("4", "2026-10-08", 600)];
  const c = computeConsistency(ch, trades, []);
  assert.equal(c.status, "over");
  assert.equal(Math.round(c.ratioPct! * 10) / 10, 69.2);
  assert.equal(c.moreProfitNeeded, 1_000);
  assert.equal(c.minMoreDaysNeeded, 1);
}

/* ---- 6. Global Scope & Untagged Trades & Fee Ledger ---- */
{
  const ch1: Challenge = { id: "a1", name: "Acc 1", startingBalance: 50_000, maxDrawdown: 2_000, createdAt: 1 };
  const ch2: Challenge = { id: "a2", name: "Acc 2", startingBalance: 50_000, maxDrawdown: 1_000, createdAt: 2 };
  const e1: JournalEntry = { id: "e1", date: "2026-10-05", pnl: 200, rr: 1, instrument: "MNQ", direction: "long", setup: "S", notes: "", images: [], challengeId: "a1", createdAt: 1, updatedAt: 1 };
  const eUntagged: JournalEntry = { id: "e2", date: "2026-10-06", pnl: 150, rr: 1, instrument: "ES", direction: "short", setup: "S", notes: "", images: [], createdAt: 2, updatedAt: 2 };
  const settings: JournalSettings = {
    traderName: "Trader",
    startingEquity: 10_000,
    targetEquity: 20_000,
    maxDrawdown: 2_000,
    currency: "USD",
    challenges: [ch1, ch2],
    primaryChallengeId: "a1",
  };

  // Specific account excludes untagged trades
  const scopedA1 = scopeToPrimary(settings, [e1, eUntagged]);
  assert.equal(scopedA1.entries.length, 1);
  assert.equal(scopedA1.entries[0]!.id, "e1");

  // All Accounts includes untagged trades and leaves individual drawdown limits separate
  const allAccounts = scopeToPrimary({ ...settings, primaryChallengeId: null }, [e1, eUntagged]);
  assert.equal(allAccounts.entries.length, 2);
  assert.equal(allAccounts.challenge, null);
  assert.equal(allAccounts.settings.drawdownMode, undefined);

  // Proximity sort: smaller headroom first
  const sorted = sortAccountsByProximity([
    buildAccountEvaluation(ch1, [e1], []),
    buildAccountEvaluation(ch2, [], []),
  ]);
  assert.equal(sorted[0]!.challenge.id, "a2");

  // Fee Ledger ROI, Break-Even, Renewals & CSV
  const ledger: FeeLedgerEntry[] = [
    { id: "f1", kind: "eval_fee", amount: 150, date: "2026-10-01", challengeId: "a1", firmName: "Topstep", createdAt: 1, updatedAt: 1 },
    { id: "f2", kind: "reset", amount: 80, date: "2026-10-05", challengeId: "a1", firmName: "Topstep", createdAt: 2, updatedAt: 2 },
    { id: "f3", kind: "payout", amount: 1_000, date: "2026-10-15", challengeId: "a1", firmName: "Topstep", createdAt: 3, updatedAt: 3 },
  ];
  const sum = computeFeeLedgerSummary(ledger, [ch1, ch2]);
  assert.equal(sum.spent, 230);
  assert.equal(sum.paidOut, 1_000);
  assert.equal(sum.propNet, 770);
  assert.equal(sum.breakEvenDate, "2026-10-15");
  assert.equal(sum.resetsCost, 80);

  const csv = exportFeeLedgerCsv(ledger, [ch1, ch2], "USD");
  assert.ok(csv.includes("Topstep"));
  assert.ok(csv.includes("Payout"));

  const renewingCh: Challenge = { ...ch1, billingDayOfMonth: 20, billingAmount: 49 };
  const renewals = computeUpcomingRenewals([renewingCh], ledger, {}, "2026-10-19");
  assert.equal(renewals.length, 1);
  assert.equal(renewals[0]!.daysUntil, 1);
}

/* ---- 6. Firm Identity, Instant Plan Tracks & Verified Enrichment ---- */
{
  const topstepMeta = firmMetaById("topstep");
  assert.ok(topstepMeta);
  assert.equal(topstepMeta.monogram, "T");
  assert.ok(topstepMeta.sources.length >= 2);
  assert.ok(PROP_FIRMS.every((f) => Boolean(f.monogram) && f.markets.length >= 1));

  const combine50 = PROP_PRESETS.find((p) => p.id === "topstep-combine-evaluation-50k")!;
  assert.equal(combine50.planTrack, "evaluation");
  assert.equal(combine50.maxContracts, "5");
  assert.equal(combine50.listPrice, 95);
  assert.equal(combine50.billingModel, "monthly");
  const patch50 = challengePatchFromPreset(combine50);
  assert.equal(patch50.maxContracts, "5");
  assert.equal(patch50.billingAmount, 95);
  assert.equal(patch50.resetFee, 95);

  const lucidDirect = PROP_PRESETS.find((p) => p.id === "lucid-trading-luciddirect-funded-50k");
  assert.ok(lucidDirect);
  assert.equal(lucidDirect.planTrack, "instant");
  assert.equal(inferPlanTrack("XFA", "funded"), "funded");
  assert.equal(inferPlanTrack("Direct to Funded", "funded"), "instant");

  // Perpetuals (Perps) prop firms & verified presets
  for (const id of ["vest-markets", "myfundedperps", "tradeify-perps"]) {
    const meta = firmMetaById(id);
    assert.ok(meta, `Perps firm ${id} missing`);
    assert.ok(meta.markets.includes("perps"), `Perps firm ${id} missing perps market`);
  }
  const vest1Step = PROP_PRESETS.find((p) => p.id === "vest-markets-1-step-evaluation-10k");
  assert.ok(vest1Step);
  assert.equal(vest1Step.market, "perps");
  assert.equal(vest1Step.profitTarget, 1_000);
  assert.equal(vest1Step.maxLoss, 600);

  const vestInstant500 = PROP_PRESETS.find((p) => p.id === "vest-markets-instant-funded-500");
  assert.ok(vestInstant500);
  assert.equal(vestInstant500.planTrack, "instant");
  assert.equal(vestInstant500.maxLoss, 10);

  const mfpSelect50 = PROP_PRESETS.find((p) => p.id === "myfundedperps-select-evaluation-50k");
  assert.ok(mfpSelect50);
  assert.equal(mfpSelect50.dailyLossLimit, 1_500);
  assert.equal(mfpSelect50.dailyLossMode, "hard");

  const mfpElite25 = PROP_PRESETS.find((p) => p.id === "myfundedperps-elite-evaluation-25k");
  assert.ok(mfpElite25);
  assert.equal(mfpElite25.maxLoss, 1_250);

  const tpLimitless25 = PROP_PRESETS.find((p) => p.id === "tradeify-perps-limitless-evaluation-25k");
  assert.ok(tpLimitless25);
  assert.equal(tpLimitless25.dailyLossOptional, true);

  const tpCons25 = PROP_PRESETS.find((p) => p.id === "tradeify-perps-limitless-50-consistency-add-on-evaluation-25k");
  assert.ok(tpCons25);
  assert.equal(tpCons25.consistencyLimitPct, 50);
}

console.log("prop-engine.test.ts ok");
