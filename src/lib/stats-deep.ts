import type { JournalEntry } from "./types";
import { parseClockMinutes, parseHoldMinutes, sortEntriesChronologically } from "./stats-behaviour";

/* ------------------------------------------------------------------ */
/*  Deep customizable analytics helpers (TASK-12 through TASK-16)      */
/* ------------------------------------------------------------------ */

export type AnalyticsWindow = "7d" | "30d" | "42d" | "90d" | "all";

export interface AnalyticsFilter {
  window: AnalyticsWindow;
  symbol?: string | "all";
  side?: "all" | "long" | "short";
  session?: string | "all";
  strategy?: string | "all";
  firm?: string | "all";
  replayStatus?: string | "all";
  replayWindow?: string | "all";
}

function sessionLabelFor(entry: JournalEntry): string {
  const mins = parseClockMinutes(entry.entryTime);
  if (mins === null) return "Untimed";
  if (mins < 570) return "Pre-market";
  if (mins < 720) return "NY AM";
  if (mins < 810) return "Lunch";
  if (mins < 960) return "NY PM";
  return "After hours";
}

/** Filter entries by trading-day window (last N distinct trading days), symbol, side, session, and strategy. */
export function filterAnalyticsEntries(
  entries: JournalEntry[],
  filter: AnalyticsFilter,
  setups: ReadonlyArray<{ id: string; name: string }> = [],
): JournalEntry[] {
  let list = entries;

  if (filter.symbol && filter.symbol !== "all") {
    list = list.filter((e) => e.instrument === filter.symbol);
  }
  if (filter.side && filter.side !== "all") {
    list = list.filter((e) => e.direction === filter.side);
  }
  if (filter.session && filter.session !== "all") {
    list = list.filter((e) => sessionLabelFor(e) === filter.session);
  }
  if (filter.strategy && filter.strategy !== "all") {
    if (filter.strategy === "none") {
      list = list.filter((e) => !e.setupId && !e.setup?.trim());
    } else {
      const setupName = setups.find((s) => s.id === filter.strategy)?.name;
      list = list.filter(
        (e) =>
          e.setupId === filter.strategy ||
          e.setup === filter.strategy ||
          (setupName ? e.setup === setupName : false),
      );
    }
  }

  if (filter.window !== "all" && list.length > 0) {
    const limitDays =
      filter.window === "7d" ? 7 : filter.window === "30d" ? 30 : filter.window === "42d" ? 42 : 90;
    const uniqueDates = [...new Set(list.map((e) => e.date))].sort((a, b) => b.localeCompare(a));
    const allowed = new Set(uniqueDates.slice(0, limitDays));
    list = list.filter((e) => allowed.has(e.date));
  }

  return sortEntriesChronologically(list);
}

/* ---- TASK-13: 4-week Mon–Fri heatmap + half-hour NY buckets ---- */

export interface HeatmapDayCell {
  date: string;
  dayOfMonth: number;
  weekday: number; // 1=Mon .. 5=Fri
  pnl: number;
  totalR: number;
  trades: number;
}

export interface FourWeekHeatmap {
  weeks: HeatmapDayCell[][]; // 4 rows x 5 Mon..Fri cells
  totalPnl: number;
  totalR: number;
  activeDays: number;
}

function isoDateOffset(baseIso: string, deltaDays: number): string {
  const dt = new Date(`${baseIso}T12:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return dt.toISOString().slice(0, 10);
}

/** Build a 4-week Mon–Fri P&L grid ending on the week of the latest trade (or referenceDate). */
export function computeFourWeekHeatmap(
  entries: JournalEntry[],
  referenceDate?: string,
): FourWeekHeatmap {
  const latest =
    referenceDate ??
    entries.reduce((max, e) => (e.date > max ? e.date : max), "") ??
    new Date().toISOString().slice(0, 10);
  const anchor = latest || new Date().toISOString().slice(0, 10);
  const anchorDt = new Date(`${anchor}T12:00:00Z`);
  const dow = anchorDt.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMon = dow === 0 ? -6 : 1 - dow;
  const currentMonday = isoDateOffset(anchor, offsetToMon);

  const byDate = new Map<string, { pnl: number; totalR: number; trades: number }>();
  for (const e of entries) {
    const cur = byDate.get(e.date) ?? { pnl: 0, totalR: 0, trades: 0 };
    cur.pnl += e.pnl;
    if (e.rr != null && Number.isFinite(e.rr)) cur.totalR += e.rr;
    cur.trades += 1;
    byDate.set(e.date, cur);
  }

  const weeks: HeatmapDayCell[][] = [];
  let totalPnl = 0;
  let totalR = 0;
  let activeDays = 0;

  for (let w = 3; w >= 0; w--) {
    const monday = isoDateOffset(currentMonday, -w * 7);
    const row: HeatmapDayCell[] = [];
    for (let d = 0; d < 5; d++) {
      const date = isoDateOffset(monday, d);
      const stat = byDate.get(date) ?? { pnl: 0, totalR: 0, trades: 0 };
      if (stat.trades > 0) {
        totalPnl += stat.pnl;
        totalR += stat.totalR;
        activeDays += 1;
      }
      row.push({
        date,
        dayOfMonth: Number(date.slice(8, 10)),
        weekday: d + 1,
        pnl: stat.pnl,
        totalR: stat.totalR,
        trades: stat.trades,
      });
    }
    weeks.push(row);
  }

  return { weeks, totalPnl, totalR, activeDays };
}

export interface HoldScatterPoint {
  holdMin: number;
  pnl: number;
  rr: number | null;
  symbol: string;
  date: string;
  isWin: boolean | null;
}

export interface HoldScatterThreshold {
  thresholdMin: number;
  total: number;
  won: number;
  lost: number;
  breakeven: number;
}

export interface HoldScatterStats {
  points: HoldScatterPoint[];
  medianHoldMin: number | null;
  split20m: HoldScatterThreshold;
}

/** Build hold-time vs result scatter points and 20-minute threshold summary. */
export function computeHoldScatterStats(entries: JournalEntry[]): HoldScatterStats {
  const thresholdMin = 20;
  const points: HoldScatterPoint[] = [];
  let pastTotal = 0;
  let won = 0;
  let lost = 0;
  let breakeven = 0;

  for (const e of entries) {
    const holdMin = parseHoldMinutes(e);
    if (holdMin === null || !Number.isFinite(holdMin) || holdMin < 0) continue;
    const isWin = e.pnl > 0 ? true : e.pnl < 0 ? false : null;
    const rr = e.rr != null && Number.isFinite(e.rr) ? e.rr : null;

    points.push({
      holdMin,
      pnl: e.pnl,
      rr,
      symbol: e.instrument,
      date: e.date,
      isWin,
    });

    if (holdMin >= thresholdMin) {
      pastTotal += 1;
      if (isWin === true) won += 1;
      else if (isWin === false) lost += 1;
      else breakeven += 1;
    }
  }

  return {
    points,
    medianHoldMin: median(points.map((p) => p.holdMin)),
    split20m: {
      thresholdMin,
      total: pastTotal,
      won,
      lost,
      breakeven,
    },
  };
}

export interface HalfHourBucket {
  slot: string; // e.g. "09:30"
  trades: number;
  wins: number;
  winRate: number;
  netPnl: number;
  totalR: number;
}

/** Group trades into 30-minute NY clock buckets. */
export function computeHalfHourStats(entries: JournalEntry[]): HalfHourBucket[] {
  const map = new Map<number, { trades: number; wins: number; losses: number; netPnl: number; totalR: number }>();
  for (const e of entries) {
    const mins = parseClockMinutes(e.entryTime);
    if (mins === null) continue;
    const slotMin = Math.floor(mins / 30) * 30;
    const b = map.get(slotMin) ?? { trades: 0, wins: 0, losses: 0, netPnl: 0, totalR: 0 };
    b.trades += 1;
    b.netPnl += e.pnl;
    if (e.pnl > 0) b.wins += 1;
    else if (e.pnl < 0) b.losses += 1;
    if (e.rr != null && Number.isFinite(e.rr)) b.totalR += e.rr;
    map.set(slotMin, b);
  }

  return [...map.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([slotMin, b]) => {
      const h = String(Math.floor(slotMin / 60)).padStart(2, "0");
      const m = String(slotMin % 60).padStart(2, "0");
      const decided = b.wins + b.losses;
      return {
        slot: `${h}:${m}`,
        trades: b.trades,
        wins: b.wins,
        winRate: decided > 0 ? b.wins / decided : 0,
        netPnl: b.netPnl,
        totalR: b.totalR,
      };
    });
}

/* ---- TASK-14: Drawdown episodes, streaks, R-histogram & after-streak ---- */

export interface DrawdownEpisode {
  startDate: string;
  troughDate: string;
  recoveryDate: string | null;
  depthUsd: number;
  daysDown: number;
  daysToRecover: number | null;
}

export interface DrawdownAnalysis {
  episodes: DrawdownEpisode[];
  underwaterSeries: { date: string; drawdownUsd: number }[];
  maxDrawdownUsd: number;
}

/** Identify distinct underwater drawdown episodes and daily drawdown depth. */
export function computeDrawdownEpisodes(entries: JournalEntry[]): DrawdownAnalysis {
  const byDay = new Map<string, number>();
  for (const e of entries) byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.pnl);
  const days = [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]));

  let equity = 0;
  let peak = 0;
  let maxDrawdownUsd = 0;
  const underwaterSeries: { date: string; drawdownUsd: number }[] = [];
  const episodes: DrawdownEpisode[] = [];

  let active: {
    startDate: string;
    troughDate: string;
    depthUsd: number;
    troughIdx: number;
    startIdx: number;
  } | null = null;

  days.forEach(([date, pnl], idx) => {
    equity += pnl;
    if (equity >= peak) {
      peak = equity;
      underwaterSeries.push({ date, drawdownUsd: 0 });
      if (active) {
        episodes.push({
          startDate: active.startDate,
          troughDate: active.troughDate,
          recoveryDate: date,
          depthUsd: active.depthUsd,
          daysDown: active.troughIdx - active.startIdx + 1,
          daysToRecover: idx - active.troughIdx,
        });
        active = null;
      }
      return;
    }

    const dd = equity - peak; // negative
    maxDrawdownUsd = Math.min(maxDrawdownUsd, dd);
    underwaterSeries.push({ date, drawdownUsd: dd });

    if (!active) {
      active = { startDate: date, troughDate: date, depthUsd: dd, troughIdx: idx, startIdx: idx };
    } else if (dd < active.depthUsd) {
      active.depthUsd = dd;
      active.troughDate = date;
      active.troughIdx = idx;
    }
  });

  if (active) {
    const open = active as {
      startDate: string;
      troughDate: string;
      depthUsd: number;
      troughIdx: number;
      startIdx: number;
    };
    episodes.push({
      startDate: open.startDate,
      troughDate: open.troughDate,
      recoveryDate: null,
      depthUsd: open.depthUsd,
      daysDown: open.troughIdx - open.startIdx + 1,
      daysToRecover: null,
    });
  }

  return {
    episodes: [...episodes].sort((a, b) => a.depthUsd - b.depthUsd),
    underwaterSeries,
    maxDrawdownUsd,
  };
}

export interface StreakAndHoldStats {
  longestWinTrades: number;
  longestLossTrades: number;
  longestGreenDays: number;
  longestRedDays: number;
  avgGreenDay: number;
  avgRedDay: number;
  winnersMedianHoldMin: number | null;
  losersMedianHoldMin: number | null;
  rHistogram: { label: string; count: number; tone: "profit" | "loss" | "neutral" }[];
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

/** Compute streak records, green/red day averages, median hold times, and R histogram. */
export function computeStreakAndHoldStats(entries: JournalEntry[]): StreakAndHoldStats {
  const sorted = sortEntriesChronologically(entries);
  let longestWinTrades = 0;
  let longestLossTrades = 0;
  let curWin = 0;
  let curLoss = 0;

  const winHolds: number[] = [];
  const lossHolds: number[] = [];
  const rBuckets = [
    { label: "≤−2R", min: -Infinity, max: -1.5, count: 0, tone: "loss" as const },
    { label: "−1R", min: -1.5, max: -0.25, count: 0, tone: "loss" as const },
    { label: "0R", min: -0.25, max: 0.25, count: 0, tone: "neutral" as const },
    { label: "+1R", min: 0.25, max: 1.5, count: 0, tone: "profit" as const },
    { label: "+2R", min: 1.5, max: 2.5, count: 0, tone: "profit" as const },
    { label: "+3R+", min: 2.5, max: Infinity, count: 0, tone: "profit" as const },
  ];

  const byDay = new Map<string, number>();
  for (const e of sorted) {
    byDay.set(e.date, (byDay.get(e.date) ?? 0) + e.pnl);
    if (e.pnl > 0) {
      curWin += 1;
      curLoss = 0;
      longestWinTrades = Math.max(longestWinTrades, curWin);
    } else if (e.pnl < 0) {
      curLoss += 1;
      curWin = 0;
      longestLossTrades = Math.max(longestLossTrades, curLoss);
    }

    const hold = parseHoldMinutes(e);
    if (hold !== null) {
      if (e.pnl > 0) winHolds.push(hold);
      else if (e.pnl < 0) lossHolds.push(hold);
    }

    if (e.rr != null && Number.isFinite(e.rr)) {
      const bucket = rBuckets.find((b) => e.rr! >= b.min && e.rr! < b.max);
      if (bucket) bucket.count += 1;
    }
  }

  let longestGreenDays = 0;
  let longestRedDays = 0;
  let curG = 0;
  let curR = 0;
  const greenTotals: number[] = [];
  const redTotals: number[] = [];

  for (const [, dayPnl] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (dayPnl > 0) {
      greenTotals.push(dayPnl);
      curG += 1;
      curR = 0;
      longestGreenDays = Math.max(longestGreenDays, curG);
    } else if (dayPnl < 0) {
      redTotals.push(dayPnl);
      curR += 1;
      curG = 0;
      longestRedDays = Math.max(longestRedDays, curR);
    }
  }

  return {
    longestWinTrades,
    longestLossTrades,
    longestGreenDays,
    longestRedDays,
    avgGreenDay: greenTotals.length > 0 ? greenTotals.reduce((s, v) => s + v, 0) / greenTotals.length : 0,
    avgRedDay: redTotals.length > 0 ? redTotals.reduce((s, v) => s + v, 0) / redTotals.length : 0,
    winnersMedianHoldMin: median(winHolds),
    losersMedianHoldMin: median(lossHolds),
    rHistogram: rBuckets.map(({ label, count, tone }) => ({ label, count, tone })),
  };
}

export interface AfterStreakRow {
  label: string;
  trades: number;
  avgPnl: number;
  avgR: number | null;
  winRate: number;
}

/** Measure next-trade expectancy after 1–2 consecutive wins or losses on the same day. */
export function computeAfterStreakStats(entries: JournalEntry[]): AfterStreakRow[] {
  const keys = ["After 2 wins", "After 1 win", "After 1 loss", "After 2 losses"] as const;
  const map = new Map<string, { trades: number; wins: number; losses: number; pnlSum: number; rSum: number; rCount: number }>();
  for (const k of keys) map.set(k, { trades: 0, wins: 0, losses: 0, pnlSum: 0, rSum: 0, rCount: 0 });

  const sorted = sortEntriesChronologically(entries);
  let activeDate = "";
  let streak = 0; // +N = wins, -N = losses

  for (const e of sorted) {
    if (e.date !== activeDate) {
      activeDate = e.date;
      streak = 0;
    } else {
      const bucketKey =
        streak >= 2 ? "After 2 wins" : streak === 1 ? "After 1 win" : streak === -1 ? "After 1 loss" : streak <= -2 ? "After 2 losses" : null;
      if (bucketKey) {
        const b = map.get(bucketKey)!;
        b.trades += 1;
        b.pnlSum += e.pnl;
        if (e.pnl > 0) b.wins += 1;
        else if (e.pnl < 0) b.losses += 1;
        if (e.rr != null && Number.isFinite(e.rr)) {
          b.rSum += e.rr;
          b.rCount += 1;
        }
      }
    }

    if (e.pnl > 0) streak = streak > 0 ? streak + 1 : 1;
    else if (e.pnl < 0) streak = streak < 0 ? streak - 1 : -1;
  }

  return keys.map((label) => {
    const b = map.get(label)!;
    const decided = b.wins + b.losses;
    return {
      label,
      trades: b.trades,
      avgPnl: b.trades > 0 ? b.pnlSum / b.trades : 0,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
      winRate: decided > 0 ? b.wins / decided : 0,
    };
  });
}

export type DayAfterOutcome = "green" | "red" | "breakeven";

export interface DayAfterTradeDay {
  date: string;
  tradeOutcome: "won" | "lost";
  restTrades: number;
  restPnl: number;
  restTotalR: number | null;
  restOutcome: DayAfterOutcome;
}

export interface DayAfterTradeBucket {
  days: number;
  restTrades: number;
  restNetPnl: number;
  restTotalR: number | null;
  greenDays: number;
  redDays: number;
  breakevenDays: number;
  dayOutcomes: DayAfterTradeDay[];
}

export interface DayAfterTradeStats {
  ordinal: 1 | 2 | 3 | 4;
  wonIt: DayAfterTradeBucket;
  lostIt: DayAfterTradeBucket;
}

function emptyDayAfterBucket(): DayAfterTradeBucket {
  return {
    days: 0,
    restTrades: 0,
    restNetPnl: 0,
    restTotalR: null,
    greenDays: 0,
    redDays: 0,
    breakevenDays: 0,
    dayOutcomes: [],
  };
}

function summarizeDayAfterBucket(dayOutcomes: DayAfterTradeDay[]): DayAfterTradeBucket {
  if (dayOutcomes.length === 0) return emptyDayAfterBucket();
  let restTrades = 0;
  let restNetPnl = 0;
  let greenDays = 0;
  let redDays = 0;
  let breakevenDays = 0;
  let allRValid = true;
  let rSum = 0;

  for (const d of dayOutcomes) {
    restTrades += d.restTrades;
    restNetPnl += d.restPnl;
    if (d.restOutcome === "green") greenDays += 1;
    else if (d.restOutcome === "red") redDays += 1;
    else breakevenDays += 1;

    if (d.restTotalR === null) {
      allRValid = false;
    } else {
      rSum += d.restTotalR;
    }
  }

  return {
    days: dayOutcomes.length,
    restTrades,
    restNetPnl,
    restTotalR: allRValid ? rSum : null,
    greenDays,
    redDays,
    breakevenDays,
    dayOutcomes,
  };
}

/** Measure how the rest of the day ended after winning or losing the Nth trade of the day (1–4). */
export function computeDayAfterTradeStats(
  entries: JournalEntry[],
  ordinal: 1 | 2 | 3 | 4,
): DayAfterTradeStats {
  const valid = entries.filter(
    (ent) => typeof ent.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(ent.date) && Number.isFinite(ent.pnl),
  );
  const sorted = sortEntriesChronologically(valid);

  const byDay = new Map<string, JournalEntry[]>();
  for (const ent of sorted) {
    const list = byDay.get(ent.date);
    if (list) list.push(ent);
    else byDay.set(ent.date, [ent]);
  }

  const wonDays: DayAfterTradeDay[] = [];
  const lostDays: DayAfterTradeDay[] = [];

  for (const [date, dayTrades] of [...byDay.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (dayTrades.length < ordinal + 1) continue;

    const target = dayTrades[ordinal - 1]!;
    if (target.pnl === 0) continue;

    const tradeOutcome: "won" | "lost" = target.pnl > 0 ? "won" : "lost";
    const rest = dayTrades.slice(ordinal);

    let restPnl = 0;
    let allRestRValid = true;
    let restRSum = 0;
    for (const t of rest) {
      restPnl += t.pnl;
      if (t.rr == null || !Number.isFinite(t.rr)) {
        allRestRValid = false;
      } else {
        restRSum += t.rr;
      }
    }

    const restOutcome: DayAfterOutcome =
      restPnl > 0 ? "green" : restPnl < 0 ? "red" : "breakeven";

    const dayRecord: DayAfterTradeDay = {
      date,
      tradeOutcome,
      restTrades: rest.length,
      restPnl,
      restTotalR: allRestRValid ? restRSum : null,
      restOutcome,
    };

    if (tradeOutcome === "won") wonDays.push(dayRecord);
    else lostDays.push(dayRecord);
  }

  return {
    ordinal,
    wonIt: summarizeDayAfterBucket(wonDays),
    lostIt: summarizeDayAfterBucket(lostDays),
  };
}

/* ---- TASK-16: Discipline, Checklist Impact & Strategy Deep-Dive ---- */

export interface ChecklistImpactRow {
  label: string;
  followedCount: number;
  skippedCount: number;
  totalCount: number;
  winWhenFollowed: number | null;
  winWhenSkipped: number | null;
  diffPct: number | null;
  netWhenFollowed: number;
}

export interface DisciplineSummary {
  keptDays: number;
  brokenDays: number;
  keptAvgPnl: number;
  brokenAvgPnl: number;
  keptTotalPnl: number;
  brokenTotalPnl: number;
  rrTrackedPct: number;
  notesLoggedPct: number;
  checklistTickedPct: number;
  checklistImpact: ChecklistImpactRow[];
}

/** Measure rule-keeping vs rule-breaking days, logging completeness, and checklist win-rate impact. */
export function computeDisciplineStats(entries: JournalEntry[]): DisciplineSummary {
  const byDay = new Map<string, { pnl: number; broke: boolean; hasCheck: boolean }>();
  let rrCount = 0;
  let noteCount = 0;
  let checkCount = 0;

  const itemStats = new Map<
    string,
    { folTrades: number; folWins: number; folLosses: number; folNet: number; skipTrades: number; skipWins: number; skipLosses: number }
  >();

  for (const e of entries) {
    if (e.rr != null && Number.isFinite(e.rr)) rrCount += 1;
    if (e.notes.trim().length > 0 || Boolean(e.reflection?.wentWell || e.reflection?.wentPoorly)) noteCount += 1;
    if (e.preTradeChecklist && e.preTradeChecklist.length > 0) checkCount += 1;

    const brokeEntry =
      e.reflection?.followedSetup === false ||
      e.reflection?.followedRisk === false ||
      (e.preTradeChecklist?.some((c) => !c.confirmed) ?? false);
    const hasCheck =
      e.reflection?.followedSetup != null ||
      e.reflection?.followedRisk != null ||
      Boolean(e.preTradeChecklist && e.preTradeChecklist.length > 0);

    const day = byDay.get(e.date) ?? { pnl: 0, broke: false, hasCheck: false };
    day.pnl += e.pnl;
    if (brokeEntry) day.broke = true;
    if (hasCheck) day.hasCheck = true;
    byDay.set(e.date, day);

    for (const item of e.preTradeChecklist ?? []) {
      const s = itemStats.get(item.label) ?? {
        folTrades: 0, folWins: 0, folLosses: 0, folNet: 0, skipTrades: 0, skipWins: 0, skipLosses: 0,
      };
      if (item.confirmed) {
        s.folTrades += 1;
        s.folNet += e.pnl;
        if (e.pnl > 0) s.folWins += 1;
        else if (e.pnl < 0) s.folLosses += 1;
      } else {
        s.skipTrades += 1;
        if (e.pnl > 0) s.skipWins += 1;
        else if (e.pnl < 0) s.skipLosses += 1;
      }
      itemStats.set(item.label, s);
    }
  }

  let keptDays = 0;
  let brokenDays = 0;
  let keptTotalPnl = 0;
  let brokenTotalPnl = 0;

  for (const d of byDay.values()) {
    if (!d.hasCheck) continue;
    if (d.broke) {
      brokenDays += 1;
      brokenTotalPnl += d.pnl;
    } else {
      keptDays += 1;
      keptTotalPnl += d.pnl;
    }
  }

  const checklistImpact: ChecklistImpactRow[] = [...itemStats.entries()]
    .map(([label, s]) => {
      const folDec = s.folWins + s.folLosses;
      const skipDec = s.skipWins + s.skipLosses;
      const winWhenFollowed = folDec > 0 ? s.folWins / folDec : null;
      const winWhenSkipped = skipDec > 0 ? s.skipWins / skipDec : null;
      const diffPct =
        winWhenFollowed !== null && winWhenSkipped !== null
          ? Math.round((winWhenFollowed - winWhenSkipped) * 100)
          : null;
      return {
        label,
        followedCount: s.folTrades,
        skippedCount: s.skipTrades,
        totalCount: s.folTrades + s.skipTrades,
        winWhenFollowed,
        winWhenSkipped,
        diffPct,
        netWhenFollowed: s.folNet,
      };
    })
    .sort((a, b) => {
      const aComp = a.diffPct !== null ? 1 : 0;
      const bComp = b.diffPct !== null ? 1 : 0;
      if (aComp !== bComp) return bComp - aComp;
      if (a.diffPct !== null && b.diffPct !== null && Math.abs(b.diffPct) !== Math.abs(a.diffPct)) {
        return Math.abs(b.diffPct) - Math.abs(a.diffPct);
      }
      return b.totalCount - a.totalCount;
    });

  const n = entries.length;
  return {
    keptDays,
    brokenDays,
    keptAvgPnl: keptDays > 0 ? keptTotalPnl / keptDays : 0,
    brokenAvgPnl: brokenDays > 0 ? brokenTotalPnl / brokenDays : 0,
    keptTotalPnl,
    brokenTotalPnl,
    rrTrackedPct: n > 0 ? rrCount / n : 0,
    notesLoggedPct: n > 0 ? noteCount / n : 0,
    checklistTickedPct: n > 0 ? checkCount / n : 0,
    checklistImpact,
  };
}

export interface StrategySummaryRow {
  setup: string;
  trades: number;
  wins: number;
  winRate: number;
  netPnl: number;
  totalR: number;
  avgR: number | null;
  profitFactor: number | null;
  avgHoldMin: number | null;
}

/** Aggregate per-strategy performance metrics for the Strategies tab. */
export function computeStrategySummaries(entries: JournalEntry[]): StrategySummaryRow[] {
  const map = new Map<
    string,
    { trades: number; wins: number; losses: number; grossWin: number; grossLoss: number; netPnl: number; rSum: number; rCount: number; holdSum: number; holdCount: number }
  >();

  for (const e of entries) {
    const setup = e.setup.trim() || "Untagged setup";
    const s = map.get(setup) ?? {
      trades: 0, wins: 0, losses: 0, grossWin: 0, grossLoss: 0, netPnl: 0, rSum: 0, rCount: 0, holdSum: 0, holdCount: 0,
    };
    s.trades += 1;
    s.netPnl += e.pnl;
    if (e.pnl > 0) {
      s.wins += 1;
      s.grossWin += e.pnl;
    } else if (e.pnl < 0) {
      s.losses += 1;
      s.grossLoss += Math.abs(e.pnl);
    }
    if (e.rr != null && Number.isFinite(e.rr)) {
      s.rSum += e.rr;
      s.rCount += 1;
    }
    const hold = parseHoldMinutes(e);
    if (hold !== null) {
      s.holdSum += hold;
      s.holdCount += 1;
    }
    map.set(setup, s);
  }

  return [...map.entries()]
    .map(([setup, s]) => {
      const decided = s.wins + s.losses;
      return {
        setup,
        trades: s.trades,
        wins: s.wins,
        winRate: decided > 0 ? s.wins / decided : 0,
        netPnl: s.netPnl,
        totalR: s.rSum,
        avgR: s.rCount > 0 ? s.rSum / s.rCount : null,
        profitFactor: s.grossLoss > 0 ? s.grossWin / s.grossLoss : s.grossWin > 0 ? Infinity : null,
        avgHoldMin: s.holdCount > 0 ? s.holdSum / s.holdCount : null,
      };
    })
    .sort((a, b) => b.netPnl - a.netPnl);
}
