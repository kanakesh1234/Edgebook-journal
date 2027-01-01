import {
  formatLargeSmtChip,
  formatPdArraysChip,
  formatSmallSmtChip,
  hasNarrativeChanged,
  type DailyBiasRead,
} from "./daily-bias";
import type { JournalEntry, NoTradeLog, TradePlan } from "./types";

/* ------------------------------------------------------------------ */
/*  Daily Note — canonical types, defaults & Plan/Trade auto-fill      */
/* ------------------------------------------------------------------ */

export type DailyNoteSleep = "good" | "ok" | "low";
export type DailyNoteFocus = "sharp" | "ok" | "scattered";
export type DailyNoteVerdict = "right" | "partly" | "wrong";

export interface DailyNoteRuleItem {
  id: string;
  label: string;
}

export interface DailyNoteEmotionEntry {
  emotion: string;
  intensity: 1 | 2 | 3 | 4 | 5;
}

export interface DailyNoteMistakeItem {
  id: string;
  label: string;
  /** Optional trade id from the same trading day so dollar & R cost can be computed. */
  tradeId?: string | null;
}

export interface DailyNoteMissedSetup {
  id: string;
  /** NY time "HH:MM" */
  time: string;
  reason: string;
  /** Optional screenshot stored in Edgebook's image store (IndexedDB + Drive). */
  imageId?: string | null;
}

export interface DailyNotePlanChange {
  id: string;
  note: string;
  at: number;
}

export interface DailyNotePlanSnapshot {
  bias: string | null;
  smt: string | null;
  liquidity: string | null;
  pdArray: string | null;
  lockedAt: number;
  planId?: string;
}

export interface DailyNoteRecord {
  /** NY trading date `YYYY-MM-DD`. */
  date: string;

  /** Ready (Before trading) */
  readiness?: 1 | 2 | 3 | 4 | 5 | null;
  sleep?: DailyNoteSleep | null;
  focus?: DailyNoteFocus | null;

  /** Plan vs Actual (original plan locked; later changes timestamped) */
  planSnapshot?: DailyNotePlanSnapshot | null;
  planVerdict?: DailyNoteVerdict | null;
  planChanges?: DailyNotePlanChange[];

  /** Rules: ruleId -> true (kept) | false (broken) */
  ruleChecks?: Record<string, boolean>;

  /** Mind: emotion chip + intensity 1-5, before and after */
  mindBefore?: DailyNoteEmotionEntry | null;
  mindAfter?: DailyNoteEmotionEntry | null;

  /** Mistakes linked to optional trade for cost */
  mistakes?: DailyNoteMistakeItem[];

  /** Missed setups: time, reason chip, optional chart */
  missedSetups?: DailyNoteMissedSetup[];

  /** Tomorrow: one "If ___, then ___" line, shown on the next day */
  tomorrowIf?: string;
  tomorrowThen?: string;

  createdAt: number;
  updatedAt: number;
}

export interface DailyNoteConfig {
  rules: DailyNoteRuleItem[];
  mistakeLabels: string[];
  updatedAt: number;
}

/* ------------------------------ Defaults ------------------------------ */

export const DEFAULT_DAILY_NOTE_RULES: DailyNoteRuleItem[] = [
  { id: "rule-wait-935", label: "Waited till 9:35" },
  { id: "rule-sweep-pda", label: "Liquidity sweep or HTF PDA tap" },
  { id: "rule-1m-smt", label: "1m SMT" },
  { id: "rule-rr-5", label: "RR 5+" },
  { id: "rule-done-1100", label: "Done by 11:00" },
];

export const DEFAULT_MISTAKE_LABELS: string[] = [
  "FOMO",
  "Hesitated",
  "Changed plan",
  "Early exit",
  "Moved SL",
  "Overtraded",
  "Revenge",
];

export const DEFAULT_EMOTION_LABELS: string[] = [
  "Calm",
  "Focused",
  "Confident",
  "Anxious",
  "FOMO",
  "Impatient",
  "Frustrated",
  "Tired",
];

export const DEFAULT_MISSED_REASONS: string[] = [
  "Hesitated",
  "No fill",
  "Away",
  "Late",
  "Missed alert",
  "Rule block",
];

export const READINESS_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Calm",
  2: "Steady",
  3: "Alert",
  4: "Tense",
  5: "Charged",
};

export function defaultDailyNoteConfig(): DailyNoteConfig {
  return {
    rules: DEFAULT_DAILY_NOTE_RULES.map((r) => ({ ...r })),
    mistakeLabels: [...DEFAULT_MISTAKE_LABELS],
    updatedAt: 0,
  };
}

export function normalizeDailyNoteConfig(raw?: DailyNoteConfig | null): DailyNoteConfig {
  if (!raw) return defaultDailyNoteConfig();
  const rules = Array.isArray(raw.rules) && raw.rules.length > 0
    ? raw.rules.filter((r) => r && typeof r.id === "string" && typeof r.label === "string" && r.label.trim())
    : DEFAULT_DAILY_NOTE_RULES.map((r) => ({ ...r }));
  const mistakeLabels = Array.isArray(raw.mistakeLabels) && raw.mistakeLabels.length > 0
    ? raw.mistakeLabels.filter((m) => typeof m === "string" && m.trim())
    : [...DEFAULT_MISTAKE_LABELS];
  return {
    rules,
    mistakeLabels,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
  };
}

export function emptyDailyNote(date: string): DailyNoteRecord {
  const now = Date.now();
  return {
    date,
    readiness: null,
    sleep: null,
    focus: null,
    planSnapshot: null,
    planVerdict: null,
    planChanges: [],
    ruleChecks: {},
    mindBefore: null,
    mindAfter: null,
    mistakes: [],
    missedSetups: [],
    tomorrowIf: "",
    tomorrowThen: "",
    createdAt: now,
    updatedAt: now,
  };
}

/* --------------------- Plan & Trade Auto-Fill Helpers --------------------- */

function extractFromRead(read: DailyBiasRead | null | undefined, plan: TradePlan): {
  bias: string | null;
  smt: string | null;
  liquidity: string | null;
  pdArray: string | null;
} {
  // 1. Bias
  let bias: string | null = read?.dailyBias?.label?.trim() || null;
  if (!bias && plan.bias) {
    bias = plan.bias === "long" ? "Bullish" : plan.bias === "short" ? "Bearish" : "Either";
  }

  // 2. SMT
  const smtParts: string[] = [];
  if (read?.largeSmt) {
    const s = formatLargeSmtChip(read.largeSmt);
    if (s) smtParts.push(s);
  }
  if (read?.smallSmt) {
    const s = formatSmallSmtChip(read.smallSmt);
    if (s) smtParts.push(s);
  }
  const smt = smtParts.length > 0 ? smtParts.join(" · ") : null;

  // 3. Liquidity
  let liquidity: string | null = null;
  if (read?.liquidity) {
    const side = read.liquiditySide ? ` (${read.liquiditySide})` : "";
    liquidity = `${read.liquidity}${side}`;
  } else if (read?.delivery?.drawOnLiquidity?.trim()) {
    liquidity = read.delivery.drawOnLiquidity.trim();
  } else if (plan.drawOnLiquidity?.trim()) {
    liquidity = plan.drawOnLiquidity.trim();
  } else if (plan.liquidityObservations?.trim()) {
    liquidity = plan.liquidityObservations.trim();
  }

  // 4. PD Array
  let pdArray: string | null = null;
  if (read?.pdArrays && read.pdArrays.length > 0) {
    pdArray = formatPdArraysChip(read.pdArrays) || null;
  } else if (plan.importantLevels?.trim()) {
    pdArray = plan.importantLevels.trim();
  }

  return { bias, smt, liquidity, pdArray };
}

export interface ResolvedDayPlan {
  /** Locked initial plan snapshot (never mutated after initial lock). */
  locked: DailyNotePlanSnapshot | null;
  /** Current live read from Plan stage if it changed after initial lock. */
  liveDiff: {
    bias: string | null;
    smt: string | null;
    liquidity: string | null;
    pdArray: string | null;
    updatedAt: number;
  } | null;
  plan: TradePlan | null;
}

/**
 * Resolve the Plan stage data for a given NY trading date.
 * Prefers the Daily Note's locked `planSnapshot` if already captured; otherwise reads
 * `dailyPlans[date]` (or matching `plans`) and uses `dailyBias.initialSnapshot` as the
 * immutable original plan while surfacing any later `dailyBias.current` change.
 */
export function resolveDayPlan(
  date: string,
  dailyPlans: Record<string, TradePlan>,
  plans: TradePlan[],
  existingNote?: DailyNoteRecord | null,
): ResolvedDayPlan {
  const plan =
    dailyPlans[date] ??
    plans.find((p) => p.date === date) ??
    null;

  if (!plan && !existingNote?.planSnapshot) {
    return { locked: null, liveDiff: null, plan: null };
  }

  let locked: DailyNotePlanSnapshot | null = existingNote?.planSnapshot ?? null;

  if (!locked && plan) {
    const initialRead = plan.dailyBias?.initialSnapshot?.read ?? plan.dailyBias?.current ?? null;
    const extracted = extractFromRead(initialRead, plan);
    if (extracted.bias || extracted.smt || extracted.liquidity || extracted.pdArray) {
      locked = {
        ...extracted,
        lockedAt: plan.dailyBias?.initialSnapshot?.capturedAt ?? plan.createdAt,
        planId: plan.id,
      };
    }
  }

  let liveDiff: ResolvedDayPlan["liveDiff"] = null;
  if (plan?.dailyBias?.initialSnapshot && plan.dailyBias.current) {
    if (hasNarrativeChanged(plan.dailyBias.initialSnapshot.read, plan.dailyBias.current)) {
      const currentExtracted = extractFromRead(plan.dailyBias.current, plan);
      const changed =
        !locked ||
        currentExtracted.bias !== locked.bias ||
        currentExtracted.smt !== locked.smt ||
        currentExtracted.liquidity !== locked.liquidity ||
        currentExtracted.pdArray !== locked.pdArray;
      if (changed) {
        liveDiff = {
          ...currentExtracted,
          updatedAt: plan.updatedAt,
        };
      }
    }
  }

  return { locked, liveDiff, plan };
}

export interface IntradayCurvePoint {
  index: number;
  trade: JournalEntry;
  timeLabel: string;
  cumPnl: number;
  pnl: number;
  rr: number | null;
}

export interface DayTradeSummary {
  trades: JournalEntry[];
  netPnl: number;
  tradeCount: number;
  wins: number;
  losses: number;
  breakeven: number;
  winRate: number | null;
  totalR: number | null;
  rCount: number;
  curve: IntradayCurvePoint[];
}

function tradeSortKey(t: JournalEntry): string {
  const time = t.entryTime?.trim() || "99:99";
  return `${time}-${String(t.createdAt).padStart(16, "0")}`;
}

export function computeDayTradeSummary(date: string, entries: JournalEntry[]): DayTradeSummary {
  const trades = entries
    .filter((e) => e.date === date)
    .sort((a, b) => tradeSortKey(a).localeCompare(tradeSortKey(b)));

  let netPnl = 0;
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let rSum = 0;
  let rCount = 0;
  let running = 0;

  const curve: IntradayCurvePoint[] = [];

  trades.forEach((trade, i) => {
    netPnl += trade.pnl;
    running += trade.pnl;
    if (trade.pnl > 0) wins++;
    else if (trade.pnl < 0) losses++;
    else breakeven++;

    const rVal = typeof trade.rr === "number" && Number.isFinite(trade.rr)
      ? trade.rr
      : typeof trade.rMultiple === "number" && Number.isFinite(trade.rMultiple)
        ? trade.rMultiple
        : null;
    if (rVal !== null) {
      rSum += rVal;
      rCount++;
    }

    curve.push({
      index: i + 1,
      trade,
      timeLabel: trade.entryTime?.trim() || `#${i + 1}`,
      cumPnl: Math.round(running * 100) / 100,
      pnl: trade.pnl,
      rr: rVal,
    });
  });

  const decided = wins + losses;
  return {
    trades,
    netPnl: Math.round(netPnl * 100) / 100,
    tradeCount: trades.length,
    wins,
    losses,
    breakeven,
    winRate: decided > 0 ? wins / decided : null,
    totalR: rCount > 0 ? Math.round(rSum * 100) / 100 : null,
    rCount,
    curve,
  };
}

export type WeekDayDotStatus = "profit" | "loss" | "breakeven" | "no-trade" | "empty";

export interface WeekDayStripItem {
  date: string;
  status: WeekDayDotStatus;
  netPnl: number | null;
  tradeCount: number;
  rulesKept: number;
  rulesTotal: number;
  mood: string | null;
  hasNote: boolean;
}

/** Find the previous day's "If ___, then ___" line (looks back up to 5 calendar days to cross weekends). */
export function findCarryOverRule(
  date: string,
  dailyNotes: Record<string, DailyNoteRecord>,
  addDaysFn: (key: string, days: number) => string,
): { fromDate: string; ifText: string; thenText: string } | null {
  for (let offset = 1; offset <= 5; offset++) {
    const prevDate = addDaysFn(date, -offset);
    const prev = dailyNotes[prevDate];
    if (prev && (prev.tomorrowIf?.trim() || prev.tomorrowThen?.trim())) {
      return {
        fromDate: prevDate,
        ifText: prev.tomorrowIf?.trim() ?? "",
        thenText: prev.tomorrowThen?.trim() ?? "",
      };
    }
  }
  return null;
}

export function buildWeekStrip(
  anchorDate: string,
  entries: JournalEntry[],
  dayLogs: NoTradeLog[],
  dailyNotes: Record<string, DailyNoteRecord>,
  config: DailyNoteConfig,
  addDaysFn: (key: string, days: number) => string,
  weekdayIndexFn: (key: string) => number,
): WeekDayStripItem[] {
  // Monday-to-Sunday 7-day week containing anchorDate
  const dow = weekdayIndexFn(anchorDate); // 0=Sun..6=Sat
  const offsetToMonday = dow === 0 ? -6 : 1 - dow;
  const monday = addDaysFn(anchorDate, offsetToMonday);

  const noTradeSet = new Set(dayLogs.map((d) => d.date));
  const rulesTotal = config.rules.length;

  return Array.from({ length: 7 }, (_, i) => {
    const date = addDaysFn(monday, i);
    const dayTrades = entries.filter((e) => e.date === date);
    const note = dailyNotes[date];
    const hasNoTrade = noTradeSet.has(date);

    let status: WeekDayDotStatus = "empty";
    let netPnl: number | null = null;
    if (dayTrades.length > 0) {
      netPnl = Math.round(dayTrades.reduce((s, e) => s + e.pnl, 0) * 100) / 100;
      status = netPnl > 0 ? "profit" : netPnl < 0 ? "loss" : "breakeven";
    } else if (hasNoTrade) {
      status = "no-trade";
    }

    const checks = note?.ruleChecks ?? {};
    const rulesKept = config.rules.filter((r) => checks[r.id] === true).length;
    const mood = note?.mindAfter?.emotion ?? note?.mindBefore?.emotion ?? null;
    const hasNote = Boolean(
      note &&
        (note.readiness != null ||
          note.sleep != null ||
          note.focus != null ||
          note.planVerdict != null ||
          Object.keys(checks).length > 0 ||
          note.mindBefore != null ||
          note.mindAfter != null ||
          (note.mistakes?.length ?? 0) > 0 ||
          (note.missedSetups?.length ?? 0) > 0 ||
          note.tomorrowIf?.trim() ||
          note.tomorrowThen?.trim()),
    );

    return {
      date,
      status,
      netPnl,
      tradeCount: dayTrades.length,
      rulesKept,
      rulesTotal,
      mood,
      hasNote,
    };
  });
}
