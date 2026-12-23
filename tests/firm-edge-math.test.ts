import assert from "node:assert/strict";
import {
  buildVerifiedPlans,
  combineCompositeScore,
  extractJournalDailyDistribution,
  rankMarketPlans,
  simulatePlanMonteCarlo,
} from "@/lib/firm-edge/engine";
import { buildDefaultReviewRecord, computeTrustScore } from "@/lib/firm-edge/reviews";
import type { JournalEntry } from "@/lib/types";

function makeEntry(idx: number, dayOffset: number, pnl: number): JournalEntry {
  const d = new Date(Date.UTC(2026, 8, 1 + dayOffset));
  const date = d.toISOString().slice(0, 10);
  return {
    id: `t-${idx}`,
    date,
    pnl,
    instrument: "MNQ",
    direction: pnl >= 0 ? "long" : "short",
    createdAt: d.getTime(),
  } as JournalEntry;
}

function run() {
  console.log("=== Firm Edge Math & Rules Verification ===\n");

  // 1. Verified Plans Filter across all 3 markets
  const futuresPlans = buildVerifiedPlans("futures");
  const cfdPlans = buildVerifiedPlans("cfd");
  const perpsPlans = buildVerifiedPlans("perps");
  assert.ok(futuresPlans.length >= 10, `Expected >=10 verified futures plans, got ${futuresPlans.length}`);
  assert.ok(cfdPlans.length >= 10, `Expected >=10 verified CFD plans, got ${cfdPlans.length}`);
  assert.ok(perpsPlans.length >= 5, `Expected >=5 verified perps plans, got ${perpsPlans.length}`);
  for (const p of [...futuresPlans, ...cfdPlans, ...perpsPlans]) {
    assert.ok(p.officialSources.length > 0, `Plan ${p.id} missing official sources`);
    assert.ok(Boolean(p.verifiedAt), `Plan ${p.id} missing verifiedAt`);
    assert.ok(p.evalFeeUsd > 0 && p.evalFeeUsd < p.startingBalance * 0.08, `Plan ${p.id} invalid fee ${p.evalFeeUsd}`);
  }
  console.log(`✓ Verified plan counts: Futures=${futuresPlans.length}, CFD=${cfdPlans.length}, Perps=${perpsPlans.length}`);

  // 2. Hand-checked Case A: 100% winning days (40 trades, +$500/day -> 2R/day)
  const winningJournal: JournalEntry[] = Array.from({ length: 40 }, (_, i) =>
    makeEntry(i, i, 500),
  );
  const winDist = extractJournalDailyDistribution(winningJournal);
  assert.equal(winDist.tradeCount, 40);
  assert.equal(winDist.riskUnitUsd, 250); // 0.5 * meanWinningDay(500)
  assert.ok(winDist.dailyRs.every((r) => Math.abs(r - 2) < 1e-9));

  const topstepPlan = futuresPlans.find((p) => p.id === "topstep-combine-evaluation-50k");
  assert.ok(topstepPlan, "Expected topstep-combine-evaluation-50k");
  const winSim = simulatePlanMonteCarlo(topstepPlan, winDist.dailyRs, 200);
  assert.equal(winSim.passRatePct, 100);
  assert.equal(winSim.firstPayoutRatePct, 100);
  assert.equal(winSim.expectedAttempts, 1);
  assert.equal(winSim.expectedResets, 0);
  assert.equal(winSim.expectedFeesUsd, topstepPlan.evalFeeUsd); // 1 month, 0 resets, $0 activation
  assert.equal(winSim.expectedValueUsd, Math.round(winSim.avgNetPayoutUsd - winSim.expectedFeesUsd));
  console.log(
    `✓ Hand Case A (100% Win -> Topstep $50K): Pass=${winSim.passRatePct}%, Payout=${winSim.firstPayoutRatePct}%, Days=${winSim.medianDaysToPayout}d, AvgPayout=$${winSim.avgNetPayoutUsd}, Fees=$${winSim.expectedFeesUsd}, EV=$${winSim.expectedValueUsd}`,
  );

  // 3. Hand-checked Case B: 100% losing days (40 trades, -$200/day -> -1R/day)
  const losingJournal: JournalEntry[] = Array.from({ length: 40 }, (_, i) =>
    makeEntry(i, i, -200),
  );
  const loseDist = extractJournalDailyDistribution(losingJournal);
  assert.equal(loseDist.riskUnitUsd, 200);
  const loseSim = simulatePlanMonteCarlo(topstepPlan, loseDist.dailyRs, 200);
  const expectedLoseFees = topstepPlan.evalFeeUsd + 2 * topstepPlan.resetFeeUsd;
  assert.equal(loseSim.passRatePct, 0);
  assert.equal(loseSim.firstPayoutRatePct, 0);
  assert.equal(loseSim.medianDaysToPayout, null);
  assert.equal(loseSim.expectedAttempts, 3);
  assert.equal(loseSim.expectedResets, 2);
  assert.equal(loseSim.expectedFeesUsd, expectedLoseFees);
  assert.equal(loseSim.expectedValueUsd, -expectedLoseFees);
  console.log(
    `✓ Hand Case B (100% Loss -> Topstep $50K): Pass=${loseSim.passRatePct}%, Resets=${loseSim.expectedResets}x, Fees=$${loseSim.expectedFeesUsd}, EV=$${loseSim.expectedValueUsd}`,
  );

  // 4. Hand-checked Case C: Realistic edge (60% win +$300, 40% loss -$200, 45 trades)
  const realisticJournal: JournalEntry[] = Array.from({ length: 45 }, (_, i) =>
    makeEntry(i, i, i % 5 < 3 ? 300 : -200),
  );
  for (const m of ["futures", "cfd", "perps"] as const) {
    const res = rankMarketPlans(m, realisticJournal, { iterations: 300 });
    assert.equal(res.insufficientData, false);
    assert.equal(res.basis, "monte_carlo");
    assert.ok(res.hero != null, `Expected hero for ${m}`);
    assert.ok(res.hero.simulation != null);
    assert.ok(res.hero.simulation.firstPayoutRatePct <= res.hero.simulation.passRatePct);
    console.log(
      `✓ Hand Case C (${m.toUpperCase()} #1): ${res.hero.plan.firmName} ${res.hero.plan.planName} | Score=${res.hero.score} | Pass=${res.hero.simulation.passRatePct}% | Payout=${res.hero.simulation.firstPayoutRatePct}% | Days=${res.hero.simulation.medianDaysToPayout}d | EV=$${res.hero.simulation.expectedValueUsd}`,
    );
  }

  // 5. Under-30 trades threshold (18 trades -> Rules-only mode)
  const smallJournal = realisticJournal.slice(0, 18);
  const smallRes = rankMarketPlans("futures", smallJournal);
  assert.equal(smallRes.insufficientData, true);
  assert.equal(smallRes.basis, "rules_only");
  assert.equal(smallRes.tradeCount, 18);
  assert.ok(smallRes.hero != null && smallRes.hero.simulation === null);
  console.log(
    `✓ Under-30 trades (18/30): basis=${smallRes.basis}, #1=${smallRes.hero.plan.firmName} ${smallRes.hero.plan.planName} (Rules Score=${smallRes.hero.score})`,
  );

  // 6. Trust Score & Composite Score Hand Check
  const unrated = buildDefaultReviewRecord("topstep");
  assert.equal(computeTrustScore(unrated), null); // NEVER invent a number!
  const ratedScore = computeTrustScore({
    ...unrated,
    rating: 4.5,
    reviewCount: 900,
    payoutComplaints: 0,
    source: "trustpilot_api",
    status: "ok",
  });
  // base = (3.5/4)*100 = 87.5; w = 900/1000 = 0.9; shrunk = 0.9*87.5 + 0.1*65 = 85.25 -> 85
  assert.equal(ratedScore, 85);
  assert.equal(combineCompositeScore(80, 90), 82); // 80*0.82 + 90*0.18 = 65.6 + 16.2 = 81.8 -> 82
  assert.equal(combineCompositeScore(80, null), 80); // 100% EV when unrated
  console.log("✓ Trust Score & Composite Score formulas verified exactly by hand.");

  // 7. One Row Per Firm & Hard-Rule Difficulty Calibration
  for (const m of ["futures", "cfd", "perps"] as const) {
    const r = rankMarketPlans(m, smallJournal);
    const firmIds = r.allItems.map((x) => x.plan.firmId);
    assert.equal(new Set(firmIds).size, firmIds.length, `Duplicate firms found in ${m}`);
  }
  const futuresRulesRank = rankMarketPlans("futures", smallJournal);
  const allFuturesScored = [
    ...futuresRulesRank.allItems,
    ...futuresRulesRank.allItems.flatMap((x) => x.otherPlans),
  ];
  const hardRulePlan = allFuturesScored.find(
    (x) =>
      x.plan.payoutPolicy.minQualifyingDays >= 5 &&
      x.plan.payoutPolicy.bufferUsd > 0 &&
      (x.plan.evalPhases[0]?.drawdownMode ?? "dynamic") !== "static",
  );
  assert.ok(hardRulePlan, "Expected a Futures plan with 5+ win days + trailing DD + buffer");
  assert.equal(
    hardRulePlan.difficulty,
    "hard",
    `Expected ${hardRulePlan.plan.firmName} ${hardRulePlan.plan.planName} to be hard, got ${hardRulePlan.difficulty}`,
  );
  console.log(
    `✓ One-row-per-firm verified (Futures=${futuresRulesRank.allItems.length} firms) & hard-rule stack (${hardRulePlan.plan.firmName} ${hardRulePlan.plan.planName} -> ${hardRulePlan.difficulty})`,
  );

  // 8. Rule-Change Approval Gate: pending diff must NOT affect score until approved
  const findPlan = (res: ReturnType<typeof rankMarketPlans>, id: string) =>
    [...res.allItems, ...res.allItems.flatMap((x) => x.otherPlans)].find((x) => x.plan.id === id)!;

  const baseRank = rankMarketPlans("futures", smallJournal);
  const baseTopstep = findPlan(baseRank, "topstep-combine-evaluation-50k");
  const withPending = rankMarketPlans("futures", smallJournal, {
    pendingRuleChanges: [
      {
        id: "test-diff",
        firmId: "topstep",
        firmName: "Topstep",
        presetId: "topstep-combine-evaluation-50k",
        planName: "Combine ($50K)",
        detectedAt: new Date().toISOString(),
        sourceUrl: null,
        changes: [{ field: "listPrice", label: "Evaluation Fee", oldValue: "$95", newValue: "$500" }],
        overridePatch: { listPrice: 500 },
      },
    ],
  });
  const pendingTopstep = findPlan(withPending, "topstep-combine-evaluation-50k");
  assert.equal(pendingTopstep.score, baseTopstep.score);
  assert.equal(pendingTopstep.hasPendingRuleChange, true);

  const withApproved = rankMarketPlans("futures", smallJournal, {
    approvedRuleOverrides: {
      "topstep-combine-evaluation-50k": { listPrice: 500 },
    },
  });
  const approvedTopstep = findPlan(withApproved, "topstep-combine-evaluation-50k");
  assert.ok(approvedTopstep.score < baseTopstep.score, "Expected approved fee hike to reduce score");
  console.log(
    `✓ Rule-change approval gate verified: base=${baseTopstep.score}, pending=${pendingTopstep.score} (unchanged), approved($500 fee)=${approvedTopstep.score}`,
  );

  console.log("\nALL FIRM EDGE MATH & RULE CHECKS PASSED!");
}

run();
