import assert from "node:assert/strict";
import {
  defaultDisciplineRules,
  evaluateDisciplineProgress,
  normalizeDisciplineRules,
} from "../../src/lib/discipline-rules.ts";
import type { Challenge, DisciplineRulesConfig, JournalEntry, NoTradeLog, TradePlan } from "../../src/lib/types.ts";

function mkEntry(overrides: Partial<JournalEntry> & { id: string; date: string; pnl: number }): JournalEntry {
  return {
    rr: null,
    instrument: "MNQ",
    direction: "long",
    setup: "Sweep",
    setupId: "setup-1",
    notes: "",
    images: [],
    entryTime: "09:35",
    stopLoss: 20100,
    createdAt: Date.parse(`${overrides.date}T13:35:00Z`),
    updatedAt: Date.parse(`${overrides.date}T13:35:00Z`),
    ...overrides,
  };
}

/* ---- 1. tradingDays skips disabled weekdays without breaking journalStreak ---- */
{
  // 2026-10-08 Thu, 2026-10-09 Fri, (Sat 10, Sun 11 skipped), 2026-10-12 Mon, 2026-10-13 Tue
  const entries: JournalEntry[] = [
    mkEntry({ id: "e1", date: "2026-10-08", pnl: 150 }),
    mkEntry({ id: "e2", date: "2026-10-09", pnl: 200 }),
    mkEntry({ id: "e3", date: "2026-10-12", pnl: -100 }),
    mkEntry({ id: "e4", date: "2026-10-13", pnl: 300 }),
  ];

  const res = evaluateDisciplineProgress({
    entries,
    allEntries: entries,
    today: "2026-10-13",
    rules: { ...defaultDisciplineRules(), tradingDays: [1, 2, 3, 4, 5] },
  });

  assert.equal(res.journalStreak.current, 4, "Weekend should not break Mon-Fri streak");
  assert.equal(res.journalStreak.best, 4);

  // If Wed 2026-10-14 has no trade yet, active streak from Tue 2026-10-13 remains alive
  const nextMorning = evaluateDisciplineProgress({
    entries,
    allEntries: entries,
    today: "2026-10-14",
    rules: { ...defaultDisciplineRules(), tradingDays: [1, 2, 3, 4, 5] },
  });
  assert.equal(nextMorning.journalStreak.current, 4);

  // If Thu 2026-10-15 also has no trade (Wed was missed), current streak resets to 0, best remains 4
  const missedDay = evaluateDisciplineProgress({
    entries,
    allEntries: entries,
    today: "2026-10-15",
    rules: { ...defaultDisciplineRules(), tradingDays: [1, 2, 3, 4, 5] },
  });
  assert.equal(missedDay.journalStreak.current, 0);
  assert.equal(missedDay.journalStreak.best, 4);

  // A no-trade log or manual rule check counts as journaled activity and keeps the streak going
  const dayLogs: NoTradeLog[] = [{ date: "2026-10-14", reason: "CPI chop", createdAt: Date.parse("2026-10-14T13:00:00Z") }];
  const withRestDay = evaluateDisciplineProgress({
    entries,
    allEntries: entries,
    dayLogs,
    today: "2026-10-14",
    rules: { ...defaultDisciplineRules(), tradingDays: [1, 2, 3, 4, 5] },
  });
  assert.equal(withRestDay.journalStreak.current, 5);
}

/* ---- 2. Auto rules: tradingHours, startMyDayCutoff, requirePlaybook, requireStopLoss, maxLossPerTrade (USD & %) ---- */
{
  const ch: Challenge = {
    id: "ch-50k",
    name: "50K Eval",
    startingBalance: 50_000,
    createdAt: 1,
  };

  // Day 1 (Mon 2026-10-12): All auto rules followed
  // Day 2 (Tue 2026-10-13): Late entry (14:00), missing playbook, missing SL, loss -$600 (> $300 and > 1% of $50k = $500)
  const e1 = mkEntry({
    id: "t1",
    date: "2026-10-12",
    pnl: 400,
    rr: 2.0,
    entryTime: "09:45",
    setup: "Silver Bullet",
    setupId: "sb-1",
    stopLoss: 20120,
    challengeId: "ch-50k",
  });
  const e2 = mkEntry({
    id: "t2",
    date: "2026-10-13",
    pnl: -600,
    rr: -2.0,
    entryTime: "14:00",
    setup: "",
    setupId: undefined,
    stopLoss: null,
    challengeId: "ch-50k",
  });

  // Plan created at 08:15 EDT (12:15 UTC) on Day 1, and 09:05 EDT (13:05 UTC) on Day 2
  const plans: TradePlan[] = [
    {
      id: "p1",
      date: "2026-10-12",
      thesis: "Long above London high",
      rules: [],
      status: "executed",
      createdAt: Date.parse("2026-10-12T12:15:00Z"),
      updatedAt: Date.parse("2026-10-12T12:15:00Z"),
    },
    {
      id: "p2",
      date: "2026-10-13",
      thesis: "Late start",
      rules: [],
      status: "executed",
      createdAt: Date.parse("2026-10-13T13:05:00Z"),
      updatedAt: Date.parse("2026-10-13T13:05:00Z"),
    },
  ];

  const rulesUsd: DisciplineRulesConfig = {
    ...defaultDisciplineRules(),
    tradingHours: { enabled: true, start: "09:00", end: "11:30" },
    startMyDayCutoff: { enabled: true, time: "08:30" },
    requirePlaybook: true,
    requireStopLoss: true,
    maxLossPerTrade: { enabled: true, mode: "usd", value: 300 },
    maxLossPerDayAllAccounts: { enabled: false, value: 600 },
    manualRules: [],
    manualRuleChecks: {},
  };

  const resUsd = evaluateDisciplineProgress({
    entries: [e1, e2],
    allEntries: [e1, e2],
    challenges: [ch],
    plans,
    today: "2026-10-13",
    rules: rulesUsd,
  });

  const byId = new Map(resUsd.ruleBreakdown.map((r) => [r.id, r]));
  for (const id of [
    "auto.tradingHours",
    "auto.startMyDayCutoff",
    "auto.requirePlaybook",
    "auto.requireStopLoss",
    "auto.maxLossPerTrade",
  ]) {
    const row = byId.get(id);
    assert.ok(row, `Missing rule row ${id}`);
    assert.equal(row.evaluatedDays, 2, `${id} should evaluate 2 days`);
    assert.equal(row.followedDays, 1, `${id} should follow 1 day`);
    assert.equal(row.followRatePct, 50, `${id} followRatePct should be 50`);
    assert.equal(row.currentStreak, 0, `${id} broken on latest day -> streak 0`);
    assert.equal(row.avgPnlWhenFollowed, 400);
    assert.equal(row.avgPnlWhenBroken, -600);
    assert.equal(row.avgRWhenFollowed, 2.0);
    assert.equal(row.avgRWhenBroken, -2.0);
  }

  // Test % mode for maxLossPerTrade: 1% of $50,000 = $500; -$600 breaches, -$450 passes
  const e3 = mkEntry({
    id: "t3",
    date: "2026-10-14",
    pnl: -450,
    entryTime: "10:00",
    challengeId: "ch-50k",
  });
  const resPct = evaluateDisciplineProgress({
    entries: [e1, e2, e3],
    allEntries: [e1, e2, e3],
    challenges: [ch],
    today: "2026-10-14",
    rules: {
      ...rulesUsd,
      startMyDayCutoff: { enabled: false, time: "08:30" },
      maxLossPerTrade: { enabled: true, mode: "pct", value: 1 },
    },
  });
  const pctRow = resPct.ruleBreakdown.find((r) => r.id === "auto.maxLossPerTrade")!;
  assert.equal(pctRow.condition, "≤ 1% / trade");
  assert.equal(pctRow.evaluatedDays, 3);
  assert.equal(pctRow.followedDays, 2); // e1 (+400) and e3 (-450 <= $500) pass; e2 (-600) fails
  assert.equal(pctRow.currentStreak, 1);
}

/* ---- 3. maxLossPerDayAllAccounts sums across multiple accounts accurately ---- */
{
  const a1 = mkEntry({ id: "a1", date: "2026-10-12", pnl: -350, challengeId: "acc-1" });
  const a2 = mkEntry({ id: "a2", date: "2026-10-12", pnl: -400, challengeId: "acc-2" });
  // Combined across both accounts = -$750 (> $600 cap), even though scoped acc-1 alone is only -$350!
  const b1 = mkEntry({ id: "b1", date: "2026-10-13", pnl: -300, challengeId: "acc-1" });
  const b2 = mkEntry({ id: "b2", date: "2026-10-13", pnl: 100, challengeId: "acc-2" });
  // Combined = -$200 (<= $600 cap) -> followed!

  const res = evaluateDisciplineProgress({
    entries: [a1, b1], // scoped to acc-1 only
    allEntries: [a1, a2, b1, b2], // all accounts
    today: "2026-10-13",
    rules: {
      ...defaultDisciplineRules(),
      tradingHours: { enabled: false, start: "09:00", end: "11:30" },
      requirePlaybook: false,
      requireStopLoss: false,
      maxLossPerTrade: { enabled: false, mode: "usd", value: 300 },
      maxLossPerDayAllAccounts: { enabled: true, value: 600 },
      manualRules: [],
      manualRuleChecks: {},
    },
  });

  const row = res.ruleBreakdown.find((r) => r.id === "auto.maxLossPerDayAllAccounts")!;
  assert.equal(row.evaluatedDays, 2);
  assert.equal(row.followedDays, 1);
  assert.equal(row.followRatePct, 50);
  assert.equal(row.currentStreak, 1);

  const day1Cell = res.dailyHeatmap.find((d) => d.date === "2026-10-12")!;
  assert.equal(day1Cell.rulesFollowed, 0);
  assert.equal(day1Cell.rulesTotal, 1);
  assert.ok(day1Cell.brokenLabels.includes("Daily loss cap (all accounts)"));
}

/* ---- 4. Missing optional fields skipped gracefully (no false failures) ---- */
{
  const noTimeEntry = mkEntry({
    id: "nt1",
    date: "2026-10-12",
    pnl: 250,
    entryTime: undefined,
    captureSource: undefined,
  });

  const res = evaluateDisciplineProgress({
    entries: [noTimeEntry],
    allEntries: [noTimeEntry],
    today: "2026-10-12",
    rules: {
      ...defaultDisciplineRules(),
      tradingHours: { enabled: true, start: "09:00", end: "11:30" },
      requirePlaybook: false,
      requireStopLoss: false,
      maxLossPerTrade: { enabled: false, mode: "usd", value: 300 },
      maxLossPerDayAllAccounts: { enabled: false, value: 600 },
      manualRules: [],
      manualRuleChecks: {},
    },
  });

  const hoursRow = res.ruleBreakdown.find((r) => r.id === "auto.tradingHours")!;
  assert.equal(hoursRow.evaluatedDays, 0, "Trade missing entryTime must be skipped, not failed");
  assert.equal(hoursRow.followRatePct, null);
  const cell = res.dailyHeatmap.find((d) => d.date === "2026-10-12")!;
  assert.equal(cell.rulesTotal, 0);
  assert.equal(cell.brokenLabels.length, 0);
}

/* ---- 5. Manual rule checklist persistence, followRatePct & currentStreak ---- */
{
  const rules: DisciplineRulesConfig = {
    ...normalizeDisciplineRules(null),
    tradingHours: { enabled: false, start: "09:00", end: "11:30" },
    requirePlaybook: false,
    requireStopLoss: false,
    maxLossPerTrade: { enabled: false, mode: "usd", value: 300 },
    maxLossPerDayAllAccounts: { enabled: false, value: 600 },
    manualRules: [
      { id: "mr-1", label: "2 losses and I'm done", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "mr-2", label: "No revenge trading", days: [1, 2, 3, 4, 5], enabled: true },
    ],
    manualRuleChecks: {
      "2026-10-12": { "mr-1": true, "mr-2": false },
      "2026-10-13": { "mr-1": true, "mr-2": true },
      "2026-10-14": { "mr-1": true, "mr-2": true },
    },
  };

  const res = evaluateDisciplineProgress({
    entries: [
      mkEntry({ id: "m1", date: "2026-10-12", pnl: -200 }),
      mkEntry({ id: "m2", date: "2026-10-13", pnl: 300 }),
      mkEntry({ id: "m3", date: "2026-10-14", pnl: 100 }),
    ],
    allEntries: [],
    today: "2026-10-14",
    rules,
  });

  const r1 = res.ruleBreakdown.find((r) => r.id === "mr-1")!;
  const r2 = res.ruleBreakdown.find((r) => r.id === "mr-2")!;
  assert.equal(r1.followRatePct, 100);
  assert.equal(r1.currentStreak, 3);
  assert.equal(r2.followRatePct, 67); // 2/3
  assert.equal(r2.currentStreak, 2);
  // Sorted lowest followRatePct first
  assert.equal(res.ruleBreakdown[0]!.id, "mr-2");
  assert.equal(res.todaySummary.followed, 2);
  assert.equal(res.todaySummary.total, 2);
  assert.equal(res.overallFollowRatePct, 83); // 5/6
}

console.log("discipline-rules.test.ts ok");
