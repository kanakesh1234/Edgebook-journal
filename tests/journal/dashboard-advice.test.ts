import test from "node:test";
import assert from "node:assert/strict";
import {
  MIN_ACTION_TRADES,
  MIN_KELLY_TRADES,
  buildDashboardAdvice,
  computeSizingGuidance,
  resolveAdviceConflicts,
  type AdviceCandidate,
} from "@/lib/dashboard-advice";
import { defaultSettings, type Challenge, type JournalEntry, type JournalSettings } from "@/lib/types";

function makeEntry(overrides: Partial<JournalEntry> = {}): JournalEntry {
  const baseTs = Date.parse("2026-12-01T14:35:00Z");
  return {
    id: overrides.id ?? `t-${Math.random().toString(36).slice(2, 8)}`,
    date: overrides.date ?? "2026-12-01",
    pnl: overrides.pnl ?? 100,
    rr: overrides.rr ?? 1,
    instrument: overrides.instrument ?? "MNQ",
    direction: overrides.direction ?? "long",
    setup: overrides.setup ?? "Silver Bullet",
    notes: overrides.notes ?? "",
    images: overrides.images ?? [],
    entryTime: overrides.entryTime ?? "09:35",
    exitTime: overrides.exitTime ?? "09:55",
    entryPrice: overrides.entryPrice ?? 20000,
    exitPrice: overrides.exitPrice ?? 20010,
    stopLoss: overrides.stopLoss ?? 19990,
    initialStopLoss: overrides.initialStopLoss ?? 19990,
    takeProfit: overrides.takeProfit ?? 20020,
    quantity: overrides.quantity ?? 1,
    rMultiple: overrides.rMultiple ?? 1,
    createdAt: overrides.createdAt ?? baseTs,
    updatedAt: overrides.updatedAt ?? baseTs + 1200_000,
    ...overrides,
  };
}

function makeChallenge(overrides: Partial<Challenge> = {}): Challenge {
  return {
    id: "ch-1",
    name: "Apex 50K",
    firmName: "Apex",
    startingBalance: 50000,
    targetBalance: 53000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    createdAt: Date.parse("2026-11-01T00:00:00Z"),
    ...overrides,
  };
}

function makeSettings(overrides: Partial<JournalSettings> = {}): JournalSettings {
  return {
    ...defaultSettings(),
    startingEquity: 50000,
    targetEquity: 53000,
    maxDrawdown: 2000,
    currency: "USD",
    ...overrides,
  };
}

function makeCandidate(overrides: Partial<AdviceCandidate>): AdviceCandidate {
  return {
    id: overrides.id ?? "cand-1",
    tone: overrides.tone ?? "improve",
    tier: overrides.tier ?? "action",
    isRiskWarning: overrides.isRiskWarning ?? false,
    pinned: overrides.pinned ?? false,
    isStopTrading: overrides.isStopTrading ?? false,
    severity: overrides.severity ?? 10,
    icon: overrides.icon ?? "edge",
    action: overrides.action ?? "Do something",
    reason: overrides.reason ?? "Reason",
    relevantTrades: overrides.relevantTrades ?? 25,
    href: overrides.href ?? "/progress?tab=math-edge",
    priority: overrides.priority ?? 700,
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/*  1. 20-Trade Rule, Exact Actionable Values & Risk Priority         */
/* ------------------------------------------------------------------ */

test("20-trade rule: non-risk advice with <20 relevant trades goes to Watch, not actions", () => {
  const entries: JournalEntry[] = Array.from({ length: 12 }, (_, i) =>
    makeEntry({
      id: `loss-${i}`,
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      setup: "Silver Bullet",
      pnl: -25,
      rr: -0.25,
      rMultiple: -0.25,
    }),
  );
  const res = buildDashboardAdvice({
    entries,
    allEntries: entries,
    settings: makeSettings({ maxDrawdown: 5000 }),
    rawSettings: makeSettings({ maxDrawdown: 5000 }),
    challenge: null,
  });

  const nonRiskActions = res.actions.filter((a) => !a.isRiskWarning);
  assert.equal(nonRiskActions.length, 0, "Expected zero non-risk actions under 20 trades");
  assert.ok(res.watch.length > 0, "Expected <20-trade signals to appear in watch");
  for (const w of res.watch) {
    assert.equal(w.tier, "watch");
    assert.equal(w.tone, "improve", "Watch items must never be urgent red");
    assert.ok(w.relevantTrades < MIN_ACTION_TRADES);
  }
});

test("20-trade rule: >=20 relevant trades promotes signal to actions with exact cost figure", () => {
  const entries: JournalEntry[] = Array.from({ length: 24 }, (_, i) =>
    makeEntry({
      id: `sb-${i}`,
      date: `2026-11-${String((i % 24) + 1).padStart(2, "0")}`,
      setup: "Silver Bullet",
      pnl: i % 5 === 0 ? 40 : -35,
      rr: i % 5 === 0 ? 0.4 : -0.35,
      rMultiple: i % 5 === 0 ? 0.4 : -0.35,
    }),
  );
  const res = buildDashboardAdvice({
    entries,
    allEntries: entries,
    settings: makeSettings({ maxDrawdown: 10000 }),
    rawSettings: makeSettings({ maxDrawdown: 10000 }),
    challenge: null,
  });

  const setupAction = res.actions.find(
    (a) => a.id.startsWith("strategy-leak-") || a.id.startsWith("math-cell-cut-"),
  );
  assert.ok(setupAction, "Expected setup leak to be promoted to actions at 24 trades");
  assert.equal(setupAction.tier, "action");
  assert.ok(setupAction.relevantTrades >= MIN_ACTION_TRADES);
  assert.match(setupAction.reason, /[\$\dR]/, "Expected concrete number in reason");
});

test("Risk warnings need no 20-trade minimum, rank first, and include exact dollar risk cap", () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: "dd-1", date: "2026-12-01", pnl: -750, rr: -1, rMultiple: -1 }),
    makeEntry({ id: "dd-2", date: "2026-12-02", pnl: -700, rr: -1, rMultiple: -1 }),
  ];
  const challenge = makeChallenge({ maxDrawdown: 2000, drawdownMode: "static" });
  const res = buildDashboardAdvice({
    entries,
    allEntries: entries,
    settings: makeSettings(),
    rawSettings: makeSettings({ challenges: [challenge] }),
    challenge,
  });

  assert.ok(res.actions.length >= 1);
  assert.equal(res.actions[0]!.id, "prop-dd-critical");
  assert.equal(res.actions[0]!.isRiskWarning, true);
  assert.equal(res.actions[0]!.pinned, true);
  assert.equal(res.actions[0]!.tone, "urgent");
  assert.match(res.actions[0]!.action, /Risk max \$\d+\/trade/, "Expected exact risk cap in action");
  assert.match(res.actions[0]!.reason, /\$550 drawdown room left/, "Expected exact room left in reason");
});

test("Daily overtrading alert includes exact daily trade cap number", () => {
  const entries: JournalEntry[] = [];
  for (let d = 1; d <= 12; d++) {
    const date = `2026-11-${String(d).padStart(2, "0")}`;
    for (let k = 1; k <= 5; k++) {
      const win = k <= 3;
      const ts = Date.parse(`${date}T${String(13 + k).padStart(2, "0")}:00:00Z`);
      entries.push(
        makeEntry({
          id: `d${d}-t${k}`,
          date,
          entryTime: `${String(8 + k).padStart(2, "0")}:35`,
          exitTime: `${String(8 + k).padStart(2, "0")}:55`,
          tradeIndexOfDay: k,
          pnl: win ? 60 : -110,
          rr: win ? 0.6 : -1.1,
          rMultiple: win ? 0.6 : -1.1,
          createdAt: ts,
          updatedAt: ts + 1200_000,
        }),
      );
    }
  }
  const res = buildDashboardAdvice({
    entries,
    allEntries: entries,
    settings: makeSettings({ maxDrawdown: 10000 }),
    rawSettings: makeSettings({ maxDrawdown: 10000 }),
    challenge: null,
  });

  const capAlert = [...res.actions, ...res.watch].find((a) => a.id === "mindset-overtrade");
  assert.ok(capAlert, "Expected daily overtrading cap alert");
  assert.match(capAlert.action, /^Cap at [34] trades\/day$/);
  assert.match(capAlert.reason, /cost −\$\d+/);
});

/* ------------------------------------------------------------------ */
/*  2. Conflicting Advice Prevention                                  */
/* ------------------------------------------------------------------ */

test("Conflicts: stop-trading suppresses all other directives", () => {
  const resolved = resolveAdviceConflicts([
    makeCandidate({
      id: "prop-breached",
      tone: "urgent",
      isRiskWarning: true,
      pinned: true,
      isStopTrading: true,
      action: "Stop trading",
      priority: 1000,
      conflictTags: ["stop-trading", "risk-sizing", "cut-size"],
    }),
    makeCandidate({
      id: "math-edge-decay",
      tone: "urgent",
      action: "Cut size",
      priority: 860,
      conflictTags: ["edge-decay", "cut-size"],
    }),
    makeCandidate({
      id: "strategy-leak-sb",
      action: "Pause Silver Bullet",
      priority: 730,
      setupKey: "silver bullet",
      conflictTags: ["setup-cut"],
    }),
  ]);

  assert.equal(resolved.length, 1);
  assert.equal(resolved[0]!.id, "prop-breached");
});

test("Conflicts: opposing breakeven & stop-loss directions never appear together", () => {
  const resolved = resolveAdviceConflicts([
    makeCandidate({
      id: "math-no-be",
      action: "Hold initial SL",
      priority: 810,
      conflictTags: ["sl-be-no"],
    }),
    makeCandidate({
      id: "math-best-be-rule",
      action: "Move BE at +2R",
      priority: 700,
      conflictTags: ["sl-be-yes"],
    }),
    makeCandidate({
      id: "math-best-tighten-rule",
      action: "Tighten SL at +1R",
      priority: 640,
      conflictTags: ["sl-tighten"],
    }),
  ]);

  assert.deepEqual(
    resolved.map((r) => r.id),
    ["math-no-be"],
  );
});

test("Conflicts: never tell user to focus a setup while telling them to cut/trim size", () => {
  const resolved = resolveAdviceConflicts([
    makeCandidate({
      id: "prop-dd-watch",
      isRiskWarning: true,
      pinned: true,
      action: "Risk max $115/trade",
      priority: 910,
      conflictTags: ["risk-sizing"],
    }),
    makeCandidate({
      id: "math-cell-focus-ny",
      action: "Focus NY Open Long",
      priority: 615,
      setupKey: "ny open",
      conflictTags: ["setup-focus"],
    }),
  ]);

  assert.deepEqual(
    resolved.map((r) => r.id),
    ["prop-dd-watch"],
  );
});

test("Conflicts: same setup cannot receive two directives and duplicate stop-widening is blocked", () => {
  const resolved = resolveAdviceConflicts([
    makeCandidate({
      id: "math-no-widen-sl",
      action: "Never widen SL",
      priority: 830,
      conflictTags: ["no-widen-sl"],
    }),
    makeCandidate({
      id: "mindset-mistake-moved-stop",
      action: "Avoid moved stop",
      priority: 735,
      conflictTags: ["no-widen-sl"],
    }),
    makeCandidate({
      id: "math-cell-cut-sb",
      action: "Skip Silver Bullet Long",
      priority: 755,
      setupKey: "silver bullet",
      conflictTags: ["setup-cut"],
    }),
    makeCandidate({
      id: "strategy-leak-sb",
      action: "Pause Silver Bullet",
      priority: 730,
      setupKey: "silver bullet",
      conflictTags: ["setup-cut"],
    }),
  ]);

  assert.deepEqual(
    resolved.map((r) => r.id),
    ["math-no-widen-sl", "math-cell-cut-sb"],
  );
});

test("Breached drawdown returns Stop trading as sole action with isStopTrading=true", () => {
  const entries: JournalEntry[] = [
    makeEntry({ id: "b-1", date: "2026-12-01", pnl: -1200, rr: -2, rMultiple: -2 }),
    makeEntry({ id: "b-2", date: "2026-12-02", pnl: -900, rr: -1.5, rMultiple: -1.5 }),
  ];
  const challenge = makeChallenge({ maxDrawdown: 2000, drawdownMode: "static" });
  const res = buildDashboardAdvice({
    entries,
    allEntries: entries,
    settings: makeSettings(),
    rawSettings: makeSettings({ challenges: [challenge] }),
    challenge,
  });

  assert.equal(res.actions.length, 1);
  assert.equal(res.actions[0]!.id, "prop-breached");
  assert.equal(res.actions[0]!.isStopTrading, true);
  assert.equal(res.actions[0]!.action, "Stop trading");
});
