/* ------------------------------------------------------------------ */
/*  Trading Rules & Discipline Progress Engine (pure, zero UI imports) */
/* ------------------------------------------------------------------ */

import type {
  Challenge,
  CurrencyCode,
  DisciplineRulesConfig,
  JournalEntry,
  ManualDisciplineRule,
  NoTradeLog,
  TradePlan,
} from "./types";
import { CURRENCY_SYMBOLS } from "./types";
import { calendarUtcDate, nyDateKey, nyTimeParts } from "./tz";

export interface HeatmapDay {
  date: string;
  /** 0 = Sun .. 6 = Sat */
  weekday: number;
  scheduled: boolean;
  isFuture: boolean;
  isToday: boolean;
  hasActivity: boolean;
  rulesTotal: number;
  rulesFollowed: number;
  /** 0..1 when rulesTotal > 0, else null */
  ratio: number | null;
  /** Pure Gold intensity level: 0 (empty/none) .. 4 (100% followed) */
  level: 0 | 1 | 2 | 3 | 4;
  brokenLabels: string[];
  dayPnl: number | null;
  dayR: number | null;
  tradeCount: number;
}

export type RuleDayStatus = "followed" | "broken" | "empty";

export interface RuleRecentDay {
  date: string;
  status: RuleDayStatus;
}

export interface RuleBreakdownRow {
  id: string;
  label: string;
  condition: string;
  kind: "auto" | "manual";
  /** 0..100 or null when not yet evaluated on any day */
  followRatePct: number | null;
  currentStreak: number;
  bestStreak: number;
  followedDays: number;
  evaluatedDays: number;
  avgPnlWhenFollowed: number | null;
  avgPnlWhenBroken: number | null;
  avgRWhenFollowed: number | null;
  avgRWhenBroken: number | null;
  /** Last 14 calendar days ending at `today` (oldest -> newest) */
  recentDays: RuleRecentDay[];
}

export interface DisciplineProgressResult {
  rules: DisciplineRulesConfig;
  today: string;
  journalStreak: {
    current: number;
    best: number;
  };
  todaySummary: {
    date: string;
    scheduled: boolean;
    followed: number;
    total: number;
    ratio: number;
  };
  /** 0..100 across evaluated scheduled days in the heatmap window, or null if none */
  overallFollowRatePct: number | null;
  evaluatedDaysCount: number;
  heatmapYear: number;
  availableYears: number[];
  dailyHeatmap: HeatmapDay[];
  ruleBreakdown: RuleBreakdownRow[];
}

export interface EvaluateDisciplineInput {
  /** Scoped entries for the active account / filter view. */
  entries: JournalEntry[];
  /** All entries across ALL accounts (used for combined daily loss cap). */
  allEntries: JournalEntry[];
  challenges?: Challenge[];
  /** Fallback equity when a trade has no challengeId (for % max loss per trade). */
  startingEquity?: number;
  currency?: CurrencyCode;
  rules?: Partial<DisciplineRulesConfig> | null;
  plans?: TradePlan[];
  dailyPlans?: Record<string, TradePlan>;
  dayLogs?: NoTradeLog[];
  /** Override NY "today" YYYY-MM-DD for deterministic testing. */
  today?: string;
  /** Number of weeks to generate for dailyHeatmap when heatmapYear is omitted (default 18). */
  heatmapWeeks?: number;
  /** When provided, dailyHeatmap spans full calendar year (Jan 1 - Dec 31) of this year. */
  heatmapYear?: number;
}

export const DEFAULT_TRADING_DAYS = [1, 2, 3, 4, 5] as const;

export function defaultDisciplineRules(): DisciplineRulesConfig {
  return {
    tradingDays: [1, 2, 3, 4, 5],
    tradingHours: { enabled: true, start: "09:00", end: "11:30" },
    startMyDayCutoff: { enabled: false, time: "08:30" },
    requirePlaybook: true,
    requireStopLoss: true,
    maxLossPerTrade: { enabled: true, mode: "usd", value: 300 },
    maxLossPerDayAllAccounts: { enabled: false, value: 600 },
    manualRules: [
      { id: "mr-two-losses", label: "2 losses and I'm done", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "mr-no-revenge", label: "No revenge trading", days: [1, 2, 3, 4, 5], enabled: true },
      { id: "mr-one-win", label: "1 win and I'm done", days: [1, 2, 3, 4, 5], enabled: false },
    ],
    manualRuleChecks: {},
  };
}

export function normalizeDisciplineRules(
  raw?: Partial<DisciplineRulesConfig> | null,
): DisciplineRulesConfig {
  const def = defaultDisciplineRules();
  if (!raw) return def;
  const tradingDays = Array.isArray(raw.tradingDays)
    ? [...new Set(raw.tradingDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(
        (a, b) => a - b,
      )
    : def.tradingDays;

  return {
    tradingDays,
    tradingHours: {
      enabled: raw.tradingHours?.enabled ?? def.tradingHours.enabled,
      start: raw.tradingHours?.start || def.tradingHours.start,
      end: raw.tradingHours?.end || def.tradingHours.end,
    },
    startMyDayCutoff: {
      enabled: raw.startMyDayCutoff?.enabled ?? def.startMyDayCutoff.enabled,
      time: raw.startMyDayCutoff?.time || def.startMyDayCutoff.time,
    },
    requirePlaybook: raw.requirePlaybook ?? def.requirePlaybook,
    requireStopLoss: raw.requireStopLoss ?? def.requireStopLoss,
    maxLossPerTrade: {
      enabled: raw.maxLossPerTrade?.enabled ?? def.maxLossPerTrade.enabled,
      mode: raw.maxLossPerTrade?.mode === "pct" ? "pct" : "usd",
      value:
        typeof raw.maxLossPerTrade?.value === "number" && Number.isFinite(raw.maxLossPerTrade.value)
          ? Math.max(0, raw.maxLossPerTrade.value)
          : def.maxLossPerTrade.value,
    },
    maxLossPerDayAllAccounts: {
      enabled: raw.maxLossPerDayAllAccounts?.enabled ?? def.maxLossPerDayAllAccounts.enabled,
      value:
        typeof raw.maxLossPerDayAllAccounts?.value === "number" &&
        Number.isFinite(raw.maxLossPerDayAllAccounts.value)
          ? Math.max(0, raw.maxLossPerDayAllAccounts.value)
          : def.maxLossPerDayAllAccounts.value,
    },
    manualRules: Array.isArray(raw.manualRules)
      ? raw.manualRules
          .filter((r): r is ManualDisciplineRule => Boolean(r && r.id && typeof r.label === "string"))
          .map((r) => ({
            id: r.id,
            label: r.label.trim(),
            days:
              Array.isArray(r.days) && r.days.length > 0
                ? [...new Set(r.days.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort(
                    (a, b) => a - b,
                  )
                : [...tradingDays],
            enabled: Boolean(r.enabled),
          }))
      : def.manualRules,
    manualRuleChecks:
      raw.manualRuleChecks && typeof raw.manualRuleChecks === "object"
        ? raw.manualRuleChecks
        : {},
  };
}

/* ------------------------------------------------------------------ */
/*  Date & time helpers                                                */
/* ------------------------------------------------------------------ */

function addDays(dateKey: string, delta: number): string {
  const dt = calendarUtcDate(dateKey);
  dt.setUTCDate(dt.getUTCDate() + delta);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function weekdayOf(dateKey: string): number {
  return calendarUtcDate(dateKey).getUTCDay(); // 0=Sun..6=Sat
}

/** Parse "HH:MM" (24-hour) into minutes since midnight (0..1439). Returns null if absent/invalid. */
export function parseHHMM(raw?: string | null): number | null {
  if (!raw) return null;
  const s = raw.trim();
  const m = /^(\d{1,2}):(\d{2})/.exec(s);
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (!Number.isInteger(hh) || !Number.isInteger(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
    return null;
  }
  return hh * 60 + mm;
}

function entryClockMinutes(e: JournalEntry): number | null {
  const direct = parseHHMM(e.entryTime);
  if (direct !== null) return direct;
  const nyStr = e.captureSource?.entryTimeNy;
  if (nyStr) {
    const match = /(\d{1,2}:\d{2})/.exec(nyStr);
    if (match) {
      const parsed = parseHHMM(match[1]);
      if (parsed !== null) return parsed;
    }
  }
  return null;
}

function timestampMinutesOnDate(ts: number | undefined, targetDate: string): number | null {
  if (typeof ts !== "number" || !Number.isFinite(ts) || ts <= 0) return null;
  const parts = nyTimeParts(ts);
  const dateKey = `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
  if (dateKey !== targetDate) return null;
  return parts.hour * 60 + parts.minute;
}

function isWithinTimeWindow(mins: number, startMin: number, endMin: number): boolean {
  if (startMin <= endMin) {
    return mins >= startMin && mins <= endMin;
  }
  // Overnight wrap (e.g. 20:00 -> 04:00)
  return mins >= startMin || mins <= endMin;
}

function hasStopLossRecorded(e: JournalEntry): boolean {
  if (typeof e.stopLoss === "number" && Number.isFinite(e.stopLoss)) return true;
  if (typeof e.initialStopLoss === "number" && Number.isFinite(e.initialStopLoss)) return true;
  const riskSl = e.execution?.riskPlan?.initialSl;
  if (typeof riskSl === "number" && Number.isFinite(riskSl)) return true;
  const finalSl = e.execution?.riskPlan?.finalSl;
  if (typeof finalSl === "number" && Number.isFinite(finalSl)) return true;
  return false;
}

function hasPlaybookLinked(e: JournalEntry): boolean {
  return Boolean(e.setupId?.trim() || e.setup?.trim());
}

function formatCap(value: number, currency: CurrencyCode): string {
  const sym = CURRENCY_SYMBOLS[currency] ?? "$";
  const rounded = Math.round(value * 100) / 100;
  return `${sym}${rounded.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
}

function ratioToLevel(ratio: number | null, rulesTotal: number): 0 | 1 | 2 | 3 | 4 {
  if (ratio === null || rulesTotal <= 0 || ratio <= 0) return 0;
  if (ratio >= 1) return 4;
  if (ratio >= 0.75) return 3;
  if (ratio >= 0.5) return 2;
  return 1;
}

/* ------------------------------------------------------------------ */
/*  Rule definition & per-day evaluation                               */
/* ------------------------------------------------------------------ */

interface ActiveRuleSpec {
  id: string;
  label: string;
  condition: string;
  kind: "auto" | "manual";
  /** Returns true = followed, false = broken, null = N/A / skipped for this day. */
  evaluateDay: (date: string, dow: number) => boolean | null;
}

export function evaluateDisciplineProgress(
  input: EvaluateDisciplineInput,
): DisciplineProgressResult {
  const rules = normalizeDisciplineRules(input.rules);
  const today = input.today ?? nyDateKey();
  const currency = input.currency ?? "USD";
  const heatmapWeeks = Math.max(4, Math.min(52, input.heatmapWeeks ?? 18));
  const scheduledSet = new Set(rules.tradingDays);
  const challengeById = new Map<string, Challenge>();
  for (const c of input.challenges ?? []) {
    challengeById.set(c.id, c);
  }

  // Group scoped entries & allEntries by date
  const scopedByDate = new Map<string, JournalEntry[]>();
  for (const e of input.entries) {
    if (!e?.date) continue;
    const list = scopedByDate.get(e.date);
    if (list) list.push(e);
    else scopedByDate.set(e.date, [e]);
  }

  const allByDate = new Map<string, JournalEntry[]>();
  for (const e of input.allEntries) {
    if (!e?.date) continue;
    const list = allByDate.get(e.date);
    if (list) list.push(e);
    else allByDate.set(e.date, [e]);
  }

  // Plans & dayLogs by date
  const plansByDate = new Map<string, TradePlan[]>();
  for (const p of input.plans ?? []) {
    if (!p?.date) continue;
    const list = plansByDate.get(p.date);
    if (list) list.push(p);
    else plansByDate.set(p.date, [p]);
  }
  for (const [date, p] of Object.entries(input.dailyPlans ?? {})) {
    if (!date || !p) continue;
    const list = plansByDate.get(date);
    if (list) {
      if (!list.some((x) => x.id === p.id)) list.push(p);
    } else {
      plansByDate.set(date, [p]);
    }
  }

  const dayLogsByDate = new Map<string, NoTradeLog[]>();
  for (const dl of input.dayLogs ?? []) {
    if (!dl?.date) continue;
    const list = dayLogsByDate.get(dl.date);
    if (list) list.push(dl);
    else dayLogsByDate.set(dl.date, [dl]);
  }

  // Determine all dates with journaled activity (for streak & manual-rule evaluation)
  const activityDates = new Set<string>();
  for (const date of scopedByDate.keys()) activityDates.add(date);
  for (const date of allByDate.keys()) activityDates.add(date);
  for (const date of plansByDate.keys()) activityDates.add(date);
  for (const date of dayLogsByDate.keys()) activityDates.add(date);
  for (const [date, checks] of Object.entries(rules.manualRuleChecks)) {
    if (checks && Object.values(checks).some((v) => v === true)) {
      activityDates.add(date);
    }
  }

  // Daily P&L and R aggregates from scoped entries (for Avg When Followed / Broken & heatmap)
  const dayPnlMap = new Map<string, { pnl: number; rSum: number; hasR: boolean; hasTrades: boolean; tradeCount: number }>();
  for (const [date, list] of scopedByDate) {
    let pnl = 0;
    let rSum = 0;
    let hasR = false;
    for (const e of list) {
      pnl += e.pnl;
      if (e.rr != null && Number.isFinite(e.rr)) {
        rSum += e.rr;
        hasR = true;
      }
    }
    dayPnlMap.set(date, { pnl, rSum, hasR, hasTrades: list.length > 0, tradeCount: list.length });
  }

  // Build active rule specs
  const activeRules: ActiveRuleSpec[] = [];

  if (rules.tradingHours.enabled) {
    const startMin = parseHHMM(rules.tradingHours.start);
    const endMin = parseHHMM(rules.tradingHours.end);
    if (startMin !== null && endMin !== null) {
      activeRules.push({
        id: "auto.tradingHours",
        label: "Trading hours",
        condition: `${rules.tradingHours.start}–${rules.tradingHours.end} ET`,
        kind: "auto",
        evaluateDay: (date) => {
          const dayEntries = scopedByDate.get(date);
          if (!dayEntries || dayEntries.length === 0) return null;
          const timed = dayEntries
            .map((e) => entryClockMinutes(e))
            .filter((m): m is number => m !== null);
          // Skip gracefully if trades lack entry timestamps
          if (timed.length === 0) return null;
          return timed.every((m) => isWithinTimeWindow(m, startMin, endMin));
        },
      });
    }
  }

  if (rules.startMyDayCutoff.enabled) {
    const cutoffMin = parseHHMM(rules.startMyDayCutoff.time);
    if (cutoffMin !== null) {
      activeRules.push({
        id: "auto.startMyDayCutoff",
        label: "Start my day",
        condition: `Before ${rules.startMyDayCutoff.time} ET`,
        kind: "auto",
        evaluateDay: (date) => {
          const mins: number[] = [];
          for (const p of plansByDate.get(date) ?? []) {
            const m = timestampMinutesOnDate(p.createdAt, date);
            if (m !== null) mins.push(m);
          }
          for (const dl of dayLogsByDate.get(date) ?? []) {
            const m = timestampMinutesOnDate(dl.createdAt, date);
            if (m !== null) mins.push(m);
          }
          for (const e of scopedByDate.get(date) ?? []) {
            const em = entryClockMinutes(e);
            if (em !== null) mins.push(em);
            const cm = timestampMinutesOnDate(e.createdAt, date);
            if (cm !== null) mins.push(cm);
          }
          if (mins.length === 0) return null;
          const earliest = Math.min(...mins);
          return earliest <= cutoffMin;
        },
      });
    }
  }

  if (rules.requirePlaybook) {
    activeRules.push({
      id: "auto.requirePlaybook",
      label: "Playbook linked",
      condition: "Setup required",
      kind: "auto",
      evaluateDay: (date) => {
        const dayEntries = scopedByDate.get(date);
        if (!dayEntries || dayEntries.length === 0) return null;
        return dayEntries.every(hasPlaybookLinked);
      },
    });
  }

  if (rules.requireStopLoss) {
    activeRules.push({
      id: "auto.requireStopLoss",
      label: "Stop loss set",
      condition: "SL required",
      kind: "auto",
      evaluateDay: (date) => {
        const dayEntries = scopedByDate.get(date);
        if (!dayEntries || dayEntries.length === 0) return null;
        return dayEntries.every(hasStopLossRecorded);
      },
    });
  }

  if (rules.maxLossPerTrade.enabled && rules.maxLossPerTrade.value > 0) {
    const { mode, value } = rules.maxLossPerTrade;
    activeRules.push({
      id: "auto.maxLossPerTrade",
      label: "Max loss / trade",
      condition:
        mode === "pct"
          ? `≤ ${value}% / trade`
          : `≤ ${formatCap(value, currency)} / trade`,
      kind: "auto",
      evaluateDay: (date) => {
        const dayEntries = scopedByDate.get(date);
        if (!dayEntries || dayEntries.length === 0) return null;
        let evaluated = 0;
        for (const e of dayEntries) {
          let cap: number | null = null;
          if (mode === "usd") {
            cap = value;
          } else {
            const ch = e.challengeId ? challengeById.get(e.challengeId) : undefined;
            const baseEquity =
              ch?.startingBalance != null && ch.startingBalance > 0
                ? ch.startingBalance
                : input.startingEquity != null && input.startingEquity > 0
                  ? input.startingEquity
                  : null;
            if (baseEquity != null) {
              cap = (baseEquity * value) / 100;
            }
          }
          if (cap === null) continue;
          evaluated += 1;
          if (e.pnl < 0 && Math.abs(e.pnl) > cap + 1e-6) {
            return false;
          }
        }
        return evaluated === 0 ? null : true;
      },
    });
  }

  if (rules.maxLossPerDayAllAccounts.enabled && rules.maxLossPerDayAllAccounts.value > 0) {
    const cap = rules.maxLossPerDayAllAccounts.value;
    activeRules.push({
      id: "auto.maxLossPerDayAllAccounts",
      label: "Daily loss cap (all accounts)",
      condition: `≤ ${formatCap(cap, currency)} / day`,
      kind: "auto",
      evaluateDay: (date) => {
        const dayAll = allByDate.get(date);
        if (!dayAll || dayAll.length === 0) return null;
        const combinedPnl = dayAll.reduce((sum, e) => sum + e.pnl, 0);
        return !(combinedPnl < 0 && Math.abs(combinedPnl) > cap + 1e-6);
      },
    });
  }

  for (const mr of rules.manualRules) {
    if (!mr.enabled || !mr.label.trim()) continue;
    const ruleDays = new Set(mr.days.length > 0 ? mr.days : rules.tradingDays);
    activeRules.push({
      id: mr.id,
      label: mr.label.trim(),
      condition: "Manual checklist",
      kind: "manual",
      evaluateDay: (date, dow) => {
        if (!ruleDays.has(dow)) return null;
        if (date > today) return null;
        const explicit = rules.manualRuleChecks[date]?.[mr.id];
        if (explicit === true) return true;
        if (explicit === false) return false;
        // On active trading days (or today when scheduled), unchecked counts as not yet followed
        if (activityDates.has(date)) return false;
        return null;
      },
    });
  }

  /* ---- 1. Journal Streak (respecting scheduled tradingDays) ---- */
  let currentStreak = 0;
  let bestStreak = 0;

  if (scheduledSet.size > 0) {
    // Current streak: walk backward from today across scheduled days.
    // If today is scheduled but has no activity yet, start counting from the prior scheduled day
    // so an active streak isn't prematurely zeroed before the trader logs today's session.
    let cursor = today;
    if (scheduledSet.has(weekdayOf(cursor)) && !activityDates.has(cursor)) {
      cursor = addDays(cursor, -1);
    }
    const maxLookback = 730; // 2 years cap
    for (let i = 0; i < maxLookback; i++) {
      const dow = weekdayOf(cursor);
      if (scheduledSet.has(dow)) {
        if (activityDates.has(cursor)) {
          currentStreak += 1;
        } else {
          break;
        }
      }
      cursor = addDays(cursor, -1);
    }

    // Best streak across all recorded activity dates up to today
    const pastActivity = [...activityDates].filter((d) => d <= today).sort((a, b) => a.localeCompare(b));
    if (pastActivity.length > 0) {
      let run = 0;
      let d = pastActivity[0]!;
      let safety = 0;
      while (d <= today && safety < 3650) {
        const dow = weekdayOf(d);
        if (scheduledSet.has(dow)) {
          if (activityDates.has(d)) {
            run += 1;
            if (run > bestStreak) bestStreak = run;
          } else {
            run = 0;
          }
        }
        d = addDays(d, 1);
        safety += 1;
      }
    }
    if (currentStreak > bestStreak) bestStreak = currentStreak;
  }

  /* ---- 2. Daily Heatmap (full calendar year when heatmapYear is set, else last N weeks) ---- */
  const todayYear = Number(today.slice(0, 4)) || new Date().getUTCFullYear();
  const yearsSet = new Set<number>([todayYear]);
  for (const d of activityDates) {
    const y = Number(d.slice(0, 4));
    if (Number.isInteger(y) && y >= 2000 && y <= 2100) yearsSet.add(y);
  }
  const availableYears = [...yearsSet].sort((a, b) => a - b);
  const resolvedHeatmapYear =
    typeof input.heatmapYear === "number" && Number.isInteger(input.heatmapYear)
      ? input.heatmapYear
      : todayYear;

  const todayDow = weekdayOf(today); // 0=Sun..6=Sat
  let gridStart: string;
  let totalGridDays: number;

  if (typeof input.heatmapYear === "number" && Number.isInteger(input.heatmapYear)) {
    gridStart = `${resolvedHeatmapYear}-01-01`;
    const isLeap =
      (resolvedHeatmapYear % 4 === 0 && resolvedHeatmapYear % 100 !== 0) ||
      resolvedHeatmapYear % 400 === 0;
    totalGridDays = isLeap ? 366 : 365;
  } else {
    const daysUntilSunday = todayDow === 0 ? 0 : 7 - todayDow;
    const gridEnd = addDays(today, daysUntilSunday);
    totalGridDays = heatmapWeeks * 7;
    gridStart = addDays(gridEnd, -(totalGridDays - 1));
  }

  const dailyHeatmap: HeatmapDay[] = [];
  let windowFollowed = 0;
  let windowTotal = 0;
  let evaluatedDaysCount = 0;

  for (let i = 0; i < totalGridDays; i++) {
    const date = addDays(gridStart, i);
    const dow = weekdayOf(date);
    const scheduled = scheduledSet.has(dow);
    const isFuture = date > today;
    const isToday = date === today;
    const hasActivity = activityDates.has(date);

    let rulesTotal = 0;
    let rulesFollowed = 0;
    const brokenLabels: string[] = [];

    if (!isFuture && (scheduled || hasActivity)) {
      for (const rule of activeRules) {
        const res = rule.evaluateDay(date, dow);
        if (res === null) continue;
        rulesTotal += 1;
        if (res) rulesFollowed += 1;
        else brokenLabels.push(rule.label);
      }
    }

    const ratio = rulesTotal > 0 ? rulesFollowed / rulesTotal : null;
    const level = isFuture ? 0 : ratioToLevel(ratio, rulesTotal);

    if (!isFuture && scheduled && rulesTotal > 0) {
      windowFollowed += rulesFollowed;
      windowTotal += rulesTotal;
      evaluatedDaysCount += 1;
    }

    const dayAgg = dayPnlMap.get(date);

    dailyHeatmap.push({
      date,
      weekday: dow,
      scheduled,
      isFuture,
      isToday,
      hasActivity,
      rulesTotal,
      rulesFollowed,
      ratio,
      level,
      brokenLabels,
      dayPnl: dayAgg && dayAgg.hasTrades ? dayAgg.pnl : null,
      dayR: dayAgg && dayAgg.hasTrades && dayAgg.hasR ? dayAgg.rSum : null,
      tradeCount: dayAgg?.tradeCount ?? 0,
    });
  }

  const overallFollowRatePct =
    windowTotal > 0 ? Math.round((windowFollowed / windowTotal) * 100) : null;

  /* ---- 3. Today's Summary ---- */
  // Include all active manual rules scheduled for today even before any trade is logged,
  // plus any auto rules that have evaluated trades today.
  const todayScheduled = scheduledSet.has(todayDow);
  let todayFollowed = 0;
  let todayTotal = 0;
  for (const rule of activeRules) {
    if (rule.kind === "manual") {
      const mr = rules.manualRules.find((m) => m.id === rule.id);
      const rDays = new Set(mr && mr.days.length > 0 ? mr.days : rules.tradingDays);
      if (!rDays.has(todayDow)) continue;
      todayTotal += 1;
      if (rules.manualRuleChecks[today]?.[rule.id] === true) todayFollowed += 1;
    } else {
      const res = rule.evaluateDay(today, todayDow);
      if (res === null) continue;
      todayTotal += 1;
      if (res) todayFollowed += 1;
    }
  }

  /* ---- 4. Per-Rule Breakdown ---- */
  // Collect all unique relevant dates <= today (activity dates + explicit manual check dates)
  const candidateDatesSet = new Set<string>(activityDates);
  for (const date of Object.keys(rules.manualRuleChecks)) {
    if (date <= today) candidateDatesSet.add(date);
  }
  const sortedDates = [...candidateDatesSet]
    .filter((d) => d <= today)
    .sort((a, b) => a.localeCompare(b));

  const ruleBreakdown: RuleBreakdownRow[] = activeRules.map((rule) => {
    let evaluatedDays = 0;
    let followedDays = 0;

    let folPnlSum = 0;
    let folPnlDays = 0;
    let brkPnlSum = 0;
    let brkPnlDays = 0;

    let folRSum = 0;
    let folRDays = 0;
    let brkRSum = 0;
    let brkRDays = 0;

    const evalHistory: { date: string; followed: boolean }[] = [];

    for (const date of sortedDates) {
      const dow = weekdayOf(date);
      const res = rule.evaluateDay(date, dow);
      if (res === null) continue;

      evaluatedDays += 1;
      if (res) followedDays += 1;
      evalHistory.push({ date, followed: res });

      const dayPnl = dayPnlMap.get(date);
      if (dayPnl && dayPnl.hasTrades) {
        if (res) {
          folPnlSum += dayPnl.pnl;
          folPnlDays += 1;
          if (dayPnl.hasR) {
            folRSum += dayPnl.rSum;
            folRDays += 1;
          }
        } else {
          brkPnlSum += dayPnl.pnl;
          brkPnlDays += 1;
          if (dayPnl.hasR) {
            brkRSum += dayPnl.rSum;
            brkRDays += 1;
          }
        }
      }
    }

    // Current consecutive streak & best streak for this specific rule
    let ruleStreak = 0;
    for (let i = evalHistory.length - 1; i >= 0; i--) {
      if (evalHistory[i]!.followed) ruleStreak += 1;
      else break;
    }

    let ruleBestStreak = 0;
    let run = 0;
    for (let i = 0; i < evalHistory.length; i++) {
      if (evalHistory[i]!.followed) {
        run += 1;
        if (run > ruleBestStreak) ruleBestStreak = run;
      } else {
        run = 0;
      }
    }

    // Last 14 calendar days ending at `today` (oldest -> newest)
    const recentDays: RuleRecentDay[] = [];
    for (let offset = 13; offset >= 0; offset--) {
      const d = addDays(today, -offset);
      const dow = weekdayOf(d);
      const res = rule.evaluateDay(d, dow);
      recentDays.push({
        date: d,
        status: res === true ? "followed" : res === false ? "broken" : "empty",
      });
    }

    return {
      id: rule.id,
      label: rule.label,
      condition: rule.condition,
      kind: rule.kind,
      followRatePct: evaluatedDays > 0 ? Math.round((followedDays / evaluatedDays) * 100) : null,
      currentStreak: ruleStreak,
      bestStreak: ruleBestStreak,
      followedDays,
      evaluatedDays,
      avgPnlWhenFollowed: folPnlDays > 0 ? folPnlSum / folPnlDays : null,
      avgPnlWhenBroken: brkPnlDays > 0 ? brkPnlSum / brkPnlDays : null,
      avgRWhenFollowed: folRDays > 0 ? folRSum / folRDays : null,
      avgRWhenBroken: brkRDays > 0 ? brkRSum / brkRDays : null,
      recentDays,
    };
  });

  // Sort evaluated rules by lowest followRatePct first so weak rules stand out; unevaluated at bottom
  ruleBreakdown.sort((a, b) => {
    if (a.followRatePct === null && b.followRatePct === null) return a.label.localeCompare(b.label);
    if (a.followRatePct === null) return 1;
    if (b.followRatePct === null) return -1;
    if (a.followRatePct !== b.followRatePct) return a.followRatePct - b.followRatePct;
    return b.evaluatedDays - a.evaluatedDays;
  });

  return {
    rules,
    today,
    journalStreak: {
      current: currentStreak,
      best: bestStreak,
    },
    todaySummary: {
      date: today,
      scheduled: todayScheduled,
      followed: todayFollowed,
      total: todayTotal,
      ratio: todayTotal > 0 ? todayFollowed / todayTotal : 0,
    },
    overallFollowRatePct,
    evaluatedDaysCount,
    heatmapYear: resolvedHeatmapYear,
    availableYears,
    dailyHeatmap,
    ruleBreakdown,
  };
}
