import {
  DEFAULT_DAILY_NOTE_RULES,
  defaultDailyNoteConfig,
  type DailyNoteConfig,
  type DailyNoteRecord,
} from "@/lib/daily-note";
import { addDays, todayKey } from "@/lib/format";
import type { JournalEntry, NoTradeLog, TradePlan } from "@/lib/types";

/**
 * Isolated in-memory test dataset for Phase 4 verification (`?dn_demo=1`).
 * Never touches real trades, IndexedDB, localStorage, or Google Drive.
 */
export interface DailyNoteSandboxData {
  entries: JournalEntry[];
  dayLogs: NoTradeLog[];
  dailyPlans: Record<string, TradePlan>;
  dailyNotes: Record<string, DailyNoteRecord>;
  config: DailyNoteConfig;
}

export function buildDailyNoteSandboxData(): DailyNoteSandboxData {
  const today = todayKey();
  const config = defaultDailyNoteConfig();
  const [r1, r2, r3, r4, r5] = DEFAULT_DAILY_NOTE_RULES.map((r) => r.id);

  const entries: JournalEntry[] = [];
  const dayLogs: NoTradeLog[] = [];
  const dailyPlans: Record<string, TradePlan> = {};
  const dailyNotes: Record<string, DailyNoteRecord> = {};

  const now = Date.now();

  const makeEntry = (
    id: string,
    date: string,
    pnl: number,
    rr: number | null,
    instrument: string,
    direction: "long" | "short",
    entryTime: string,
    idx: number,
  ): JournalEntry => ({
    id,
    date,
    pnl,
    rr,
    instrument,
    direction,
    setup: "NY AM SMT",
    notes: "",
    images: [],
    entryTime,
    createdAt: now - (20 - idx) * 60_000,
    updatedAt: now - (20 - idx) * 60_000,
  });

  const makePlan = (
    date: string,
    bias: "long" | "short",
    draw: string,
    levels: string,
  ): TradePlan => ({
    id: `demo-plan-${date}`,
    date,
    bias,
    thesis: `${bias === "long" ? "Bullish" : "Bearish"} NY AM continuation`,
    drawOnLiquidity: draw,
    importantLevels: levels,
    rules: [],
    status: "executed",
    createdAt: now - 3 * 3600_000,
    updatedAt: now - 3 * 3600_000,
  });

  // Today: Many-trade day (5 trades) with Plan, mistakes, rules, tomorrow line
  dailyPlans[today] = makePlan(today, "long", "PDH 21,480 (BSL)", "15m FVG + 1H OB");
  entries.push(
    makeEntry("dn-t1", today, 420, 2.1, "MNQ", "long", "09:38", 1),
    makeEntry("dn-t2", today, -180, -0.9, "MNQ", "short", "09:54", 2),
    makeEntry("dn-t3", today, -240, -1.2, "MNQ", "short", "10:12", 3),
    makeEntry("dn-t4", today, 680, 3.4, "MNQ", "long", "10:28", 4),
    makeEntry("dn-t5", today, 290, 1.5, "ES", "long", "10:49", 5),
  );
  dailyNotes[today] = {
    date: today,
    readiness: 2,
    sleep: "good",
    focus: "sharp",
    planSnapshot: {
      bias: "Bullish",
      smt: "NQ/ES 1m SMT",
      liquidity: "PDH 21,480 (BSL)",
      pdArray: "15m FVG + 1H OB",
      lockedAt: now - 3 * 3600_000,
      planId: `demo-plan-${today}`,
    },
    planVerdict: "right",
    planChanges: [{ id: "chg-1", note: "Waited for 9:45 sweep of London low", at: now - 2 * 3600_000 }],
    ruleChecks: { [r1]: true, [r2]: true, [r3]: true, [r4]: false, [r5]: true },
    mindBefore: { emotion: "Calm", intensity: 2 },
    mindAfter: { emotion: "Focused", intensity: 2 },
    mistakes: [{ id: "m-1", label: "Early exit", tradeId: "dn-t2" }],
    missedSetups: [{ id: "ms-1", time: "10:05", reason: "Hesitated", imageId: null }],
    tomorrowIf: "price sweeps London low before 9:45",
    tomorrowThen: "wait for 1m SMT before entry",
    createdAt: now - 3600_000,
    updatedAt: now - 600_000,
  };

  // Yesterday (-1): No-trade day with carry-over Tomorrow line
  const d1 = addDays(today, -1);
  dayLogs.push({ date: d1, reason: "Choppy pre-CPI range", createdAt: now - 86400_000 });
  dailyNotes[d1] = {
    date: d1,
    readiness: 2,
    sleep: "good",
    focus: "sharp",
    planVerdict: null,
    ruleChecks: { [r1]: true, [r2]: true, [r5]: true },
    mindBefore: { emotion: "Calm", intensity: 1 },
    mindAfter: { emotion: "Calm", intensity: 1 },
    mistakes: [],
    missedSetups: [],
    tomorrowIf: "first 5m candle expands without sweep",
    tomorrowThen: "sit on hands until 9:50",
    createdAt: now - 86400_000,
    updatedAt: now - 86400_000,
  };

  // -2 days: Loss day with missing Plan (tests Missing Plan state)
  const d2 = addDays(today, -2);
  entries.push(
    makeEntry("dn-t6", d2, -310, -1.5, "MNQ", "short", "09:32", 1),
    makeEntry("dn-t7", d2, -260, -1.3, "MNQ", "short", "10:18", 2),
  );
  dailyNotes[d2] = {
    date: d2,
    readiness: 4,
    sleep: "low",
    focus: "scattered",
    planVerdict: "wrong",
    ruleChecks: { [r1]: false, [r2]: false, [r3]: false, [r4]: false, [r5]: true },
    mindBefore: { emotion: "Impatient", intensity: 4 },
    mindAfter: { emotion: "Frustrated", intensity: 5 },
    mistakes: [
      { id: "m-2", label: "FOMO", tradeId: "dn-t6" },
      { id: "m-3", label: "Revenge", tradeId: "dn-t7" },
    ],
    missedSetups: [],
    tomorrowIf: "sleep is low",
    tomorrowThen: "cut size in half and take 1 trade max",
    createdAt: now - 2 * 86400_000,
    updatedAt: now - 2 * 86400_000,
  };

  // Populate 9 more historical days (-3 .. -11) so total = 12 logged days (>= 10 threshold for Insights)
  const historySpec: Array<{
    offset: number;
    pnl: number;
    rr: number;
    verdict: "right" | "partly" | "wrong";
    intensity: 1 | 2 | 3 | 4 | 5;
    emotion: string;
    rules: [boolean, boolean, boolean, boolean, boolean];
    mistake?: string;
  }> = [
    { offset: -3, pnl: 540, rr: 2.7, verdict: "right", intensity: 2, emotion: "Calm", rules: [true, true, true, true, true] },
    { offset: -4, pnl: 310, rr: 1.6, verdict: "partly", intensity: 2, emotion: "Focused", rules: [true, true, true, false, true] },
    { offset: -5, pnl: -220, rr: -1.1, verdict: "wrong", intensity: 4, emotion: "Anxious", rules: [false, true, false, false, true], mistake: "FOMO" },
    { offset: -6, pnl: 780, rr: 3.9, verdict: "right", intensity: 1, emotion: "Calm", rules: [true, true, true, true, true] },
    { offset: -7, pnl: -190, rr: -1.0, verdict: "partly", intensity: 3, emotion: "Impatient", rules: [true, false, true, false, true], mistake: "Early exit" },
    { offset: -8, pnl: 460, rr: 2.3, verdict: "right", intensity: 2, emotion: "Confident", rules: [true, true, true, true, true] },
    { offset: -9, pnl: -410, rr: -2.0, verdict: "wrong", intensity: 5, emotion: "Frustrated", rules: [false, false, false, false, false], mistake: "Overtraded" },
    { offset: -10, pnl: 620, rr: 3.1, verdict: "right", intensity: 2, emotion: "Calm", rules: [true, true, true, true, true] },
    { offset: -11, pnl: 250, rr: 1.2, verdict: "partly", intensity: 3, emotion: "Focused", rules: [true, true, false, false, true], mistake: "Hesitated" },
  ];

  for (const h of historySpec) {
    const dt = addDays(today, h.offset);
    const tid = `dn-h-${Math.abs(h.offset)}`;
    entries.push(makeEntry(tid, dt, h.pnl, h.rr, "MNQ", h.pnl >= 0 ? "long" : "short", "09:42", 1));
    dailyPlans[dt] = makePlan(dt, h.pnl >= 0 ? "long" : "short", "Asia High / Low", "5m FVG");
    dailyNotes[dt] = {
      date: dt,
      readiness: h.intensity,
      sleep: h.intensity <= 2 ? "good" : h.intensity === 3 ? "ok" : "low",
      focus: h.intensity <= 2 ? "sharp" : "ok",
      planVerdict: h.verdict,
      ruleChecks: {
        [r1]: h.rules[0],
        [r2]: h.rules[1],
        [r3]: h.rules[2],
        [r4]: h.rules[3],
        [r5]: h.rules[4],
      },
      mindBefore: { emotion: h.emotion, intensity: h.intensity },
      mindAfter: { emotion: h.emotion, intensity: h.intensity },
      mistakes: h.mistake ? [{ id: `hm-${h.offset}`, label: h.mistake, tradeId: tid }] : [],
      missedSetups: [],
      createdAt: now + h.offset * 86400_000,
      updatedAt: now + h.offset * 86400_000,
    };
  }

  return { entries, dayLogs, dailyPlans, dailyNotes, config };
}
