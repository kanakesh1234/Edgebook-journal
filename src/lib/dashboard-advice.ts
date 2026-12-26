/* ------------------------------------------------------------------ */
/*  Dashboard Action Alerts Aggregator (pure, zero React imports)      */
/*                                                                     */
/*  Translates Analytics & Math Edge signals into clear, conflict-free */
/*  actions with exact target values (risk $, BE R, trade caps, etc.). */
/*                                                                     */
/*  Trust rules:                                                       */
/*  1. Risk warnings (drawdown room / breach risk) come first and      */
/*     require no minimum trade count.                                 */
/*  2. Non-risk signals with fewer than 20 relevant trades are never   */
/*     shown as advice — they are downgraded to "Watch".               */
/*  3. Conflicting advice is never shown together.                     */
/* ------------------------------------------------------------------ */

import type {
  Challenge,
  JournalEntry,
  JournalSettings,
  NoTradeLog,
  TradePlan,
} from "./types";
import { computeDrawdown } from "./drawdown";
import { adaptJournalEntryToMathEdge, buildMathEdgeReport } from "./math-edge";
import { evaluateDisciplineProgress } from "./discipline-rules";
import { computePostLossWait, computeTradeOrdinalStats } from "./stats-behaviour";
import { mistakeIndex } from "./mistakes";
import { setupStats } from "./setup-stats";

export const MIN_ACTION_TRADES = 20;
export const MIN_KELLY_TRADES = 30;

const FUTURES_POINT_VALUE: Record<string, number> = {
  MNQ: 2,
  NQ: 20,
  MES: 5,
  ES: 50,
  MYM: 0.5,
  YM: 5,
  M2K: 5,
  RTY: 50,
  MGC: 10,
  GC: 100,
  MCL: 100,
  CL: 1000,
};

export interface SizingGuidance {
  riskDollars: number | null;
  source: "kelly_and_dd" | "dd_cap_only" | "none";
  kellyUsed: boolean;
  contracts: number | null;
  typicalStopRiskDollars: number | null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function estimatePerContractStopRisk(entries: JournalEntry[]): number | null {
  const perContract: number[] = [];
  for (const e of entries) {
    const qty = typeof e.quantity === "number" && Number.isFinite(e.quantity) && e.quantity > 0 ? e.quantity : 1;
    const sl = e.initialStopLoss ?? e.stopLoss;
    if (typeof e.entryPrice === "number" && typeof sl === "number" && Number.isFinite(e.entryPrice) && Number.isFinite(sl)) {
      const stopPts = Math.abs(e.entryPrice - sl);
      if (stopPts > 1e-8) {
        const sym = (e.instrument ?? "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
        const pv = FUTURES_POINT_VALUE[sym];
        if (pv) {
          perContract.push(stopPts * pv);
          continue;
        }
      }
    }
    if (typeof e.rMultiple === "number" && Number.isFinite(e.rMultiple) && Math.abs(e.rMultiple) > 1e-6 && typeof e.pnl === "number" && Number.isFinite(e.pnl)) {
      const tradeRisk = Math.abs(e.pnl / e.rMultiple);
      if (tradeRisk > 0 && Number.isFinite(tradeRisk)) {
        perContract.push(tradeRisk / qty);
      }
    }
  }
  return median(perContract);
}

/**
 * Phase 0B sizing rule:
 * - Risk = min(cautious quarter-Kelly, safe share of drawdown room).
 * - Fewer than 30 trades with R -> drawdown cap only (never Kelly).
 * - No positive edge (mean R <= 0) -> drawdown cap only (no Kelly suggestion).
 * - Computes exact contract count for the trader's typical stop when stop/instrument data exists.
 */
export function computeSizingGuidance(args: {
  entries: JournalEntry[];
  remainingRoomDollars: number | null;
  urgent: boolean;
  rTradeCount: number;
  meanR: number | null;
  kellySafeDollars: number | null;
}): SizingGuidance {
  const { entries, remainingRoomDollars, urgent, rTradeCount, meanR, kellySafeDollars } = args;
  const ddCap =
    remainingRoomDollars != null && remainingRoomDollars > 0
      ? remainingRoomDollars * (urgent ? 0.06 : 0.08)
      : null;

  const hasPositiveEdge = meanR != null && Number.isFinite(meanR) && meanR > 0;
  const kellyEligible = rTradeCount >= MIN_KELLY_TRADES && hasPositiveEdge;
  const validKelly =
    kellyEligible && kellySafeDollars != null && Number.isFinite(kellySafeDollars) && kellySafeDollars > 0
      ? kellySafeDollars
      : null;

  let riskDollars: number | null = null;
  let source: SizingGuidance["source"] = "none";
  let kellyUsed = false;

  if (validKelly != null) {
    riskDollars = ddCap != null ? Math.min(validKelly, ddCap) : validKelly;
    source = "kelly_and_dd";
    kellyUsed = true;
  } else if (ddCap != null) {
    riskDollars = ddCap;
    source = "dd_cap_only";
    kellyUsed = false;
  }

  const typicalStopRiskDollars = estimatePerContractStopRisk(entries);
  const contracts =
    riskDollars != null && typicalStopRiskDollars != null && typicalStopRiskDollars > 0
      ? Math.floor(riskDollars / typicalStopRiskDollars)
      : null;

  return {
    riskDollars,
    source,
    kellyUsed,
    contracts: contracts != null && contracts >= 1 ? contracts : null,
    typicalStopRiskDollars,
  };
}

/** Red = urgent, Gold = improve. */
export type AdviceTone = "urgent" | "improve";

/** "action" = ready to act on; "watch" = <20 relevant trades (early signal). */
export type AdviceTier = "action" | "watch";

export type AdviceIconKind =
  | "drawdown"
  | "size"
  | "edge"
  | "stop-ban"
  | "breakeven"
  | "stop-room"
  | "setup-skip"
  | "setup-focus"
  | "cooldown"
  | "cap"
  | "discipline"
  | "simplify"
  | "log-sl";

export interface DashboardAdviceItem {
  id: string;
  tone: AdviceTone;
  tier: AdviceTier;
  isRiskWarning: boolean;
  /** Drawdown & stop-trading warnings stay prioritized while true. */
  pinned: boolean;
  /** True when drawdown limit is breached. */
  isStopTrading: boolean;
  /** Monotonic severity metric (higher = worse). */
  severity: number;
  icon: AdviceIconKind;
  /** Crisp actionable directive with concrete target when available (e.g. "Risk max $120"). */
  action: string;
  /** Short concrete reason with the key number (e.g. "$766 drawdown room left"). */
  reason: string;
  /** Number of relevant trades backing this signal. */
  relevantTrades: number;
  /** Analytics destination showing the underlying evidence. */
  href: string;
  priority: number;
}

export interface DashboardAdviceResult {
  /** Actionable directives (risk warnings first, then >=20 relevant trades). */
  actions: DashboardAdviceItem[];
  /** Early signals (<20 relevant trades) shown as "Watch" under More. */
  watch: DashboardAdviceItem[];
}

export interface DashboardAdviceInput {
  entries: JournalEntry[];
  allEntries: JournalEntry[];
  settings: JournalSettings;
  rawSettings: JournalSettings;
  challenge: Challenge | null;
  plans?: TradePlan[];
  dailyPlans?: Record<string, TradePlan>;
  dayLogs?: NoTradeLog[];
  today?: string;
}

export interface AdviceCandidate extends DashboardAdviceItem {
  conflictTags?: string[];
  setupKey?: string;
}

/** Shorten setup names so actions stay crisp. */
function shortSetupLabel(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words.join(" ");
  const trimmed = words.slice(0, 2).filter((w) => w !== "+" && w !== "&" && w !== "/");
  return trimmed.join(" ") || words[0]!;
}

/** Shorten mistake labels to 1–2 words for crisp action titles. */
function shortMistakeLabel(label: string): string {
  const clean = label.trim().replace(/^avoid\s+/i, "");
  const words = clean.split(/\s+/).filter(Boolean);
  if (words.length <= 2) return words.join(" ").toLowerCase();
  return words.slice(0, 2).join(" ").toLowerCase();
}

function currencySymbol(currency: string): string {
  switch (currency.toUpperCase()) {
    case "INR":
      return "₹";
    case "EUR":
      return "€";
    case "GBP":
      return "£";
    case "JPY":
      return "¥";
    case "USD":
    default:
      return "$";
  }
}

function fmtMoney(amount: number, currency: string): string {
  const abs = Math.abs(amount);
  const rounded = abs >= 10 ? Math.round(abs) : Math.round(abs * 10) / 10;
  const formatted = rounded.toLocaleString("en-US", {
    maximumFractionDigits: abs >= 10 ? 0 : 1,
  });
  return `${currencySymbol(currency)}${formatted}`;
}

function fmtSignedR(r: number): string {
  const sign = r >= 0 ? "+" : "−";
  return `${sign}${Math.abs(r).toFixed(2)}R`;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/** Extract a concise R or % token from a bestRule label if present (e.g. "+2.0R", "50%"). */
function compactRuleToken(label: string): string | null {
  const rMatch = label.match(/[+-]?\d+(?:\.\d+)?\s*R/i);
  if (rMatch) return rMatch[0].replace(/\s+/g, "").toUpperCase();
  const pctMatch = label.match(/\d+(?:\.\d+)?%/);
  if (pctMatch) return pctMatch[0];
  return null;
}

/** Enforce mutual exclusion so conflicting or duplicate directives never appear together. */
export function resolveAdviceConflicts(candidates: AdviceCandidate[]): AdviceCandidate[] {
  const sorted = candidates.slice().sort((a, b) => {
    if (a.isRiskWarning !== b.isRiskWarning) return a.isRiskWarning ? -1 : 1;
    if (a.tier !== b.tier) return a.tier === "action" ? -1 : 1;
    return b.priority - a.priority;
  });

  const accepted: AdviceCandidate[] = [];
  const activeTags = new Set<string>();
  const activeSetups = new Set<string>();
  const activeActions = new Set<string>();

  for (const item of sorted) {
    const tags = item.conflictTags ?? [];

    // If drawdown is breached ("Stop trading"), suppress all other trading directives.
    if (activeTags.has("stop-trading")) continue;

    // Risk sizing: keep only the highest-priority drawdown / ruin sizing warning.
    if (tags.includes("risk-sizing") && activeTags.has("risk-sizing")) continue;

    // Widening SL: don't duplicate "Stop widening SL" with "Avoid moved stop".
    if (tags.includes("no-widen-sl") && activeTags.has("no-widen-sl")) continue;

    // Breakeven & stop-loss direction conflicts.
    if (tags.includes("sl-be-yes") && (activeTags.has("sl-be-no") || activeTags.has("sl-wider-room"))) continue;
    if (tags.includes("sl-be-no") && (activeTags.has("sl-be-yes") || activeTags.has("sl-tighten"))) continue;
    if (tags.includes("sl-wider-room") && (activeTags.has("sl-tighten") || activeTags.has("sl-be-yes") || activeTags.has("no-widen-sl"))) continue;
    if (tags.includes("sl-tighten") && (activeTags.has("sl-wider-room") || activeTags.has("sl-be-no"))) continue;

    // Never tell the user to press/focus a setup while telling them to cut or trim size.
    if (tags.includes("setup-focus") && (activeTags.has("cut-size") || activeTags.has("risk-sizing"))) continue;

    // Never show conflicting or duplicate advice for the same setup.
    if (item.setupKey && activeSetups.has(item.setupKey)) continue;

    // Don't duplicate missing-SL advice with a stop-loss discipline rule.
    if (tags.includes("disc-sl") && activeTags.has("log-sl")) continue;

    // Avoid duplicate or redundant sizing labels when a drawdown sizing warning is already shown.
    let finalItem = item;
    if (
      item.id === "math-edge-decay" &&
      (activeTags.has("risk-sizing") || activeActions.has(item.action.toLowerCase()))
    ) {
      finalItem = { ...item, action: "Review recent trades" };
    } else if (activeActions.has(item.action.toLowerCase())) {
      continue;
    }

    accepted.push(finalItem);
    for (const t of tags) activeTags.add(t);
    if (finalItem.setupKey) activeSetups.add(finalItem.setupKey);
    activeActions.add(finalItem.action.toLowerCase());
  }

  return accepted;
}

export function buildDashboardAdvice(
  input: DashboardAdviceInput,
): DashboardAdviceResult {
  const {
    entries,
    allEntries,
    settings,
    rawSettings,
    challenge,
    plans,
    dailyPlans,
    dayLogs,
    today,
  } = input;

  if (entries.length === 0 && allEntries.length === 0) {
    return { actions: [], watch: [] };
  }

  const currency = settings.currency ?? "USD";
  const candidates: AdviceCandidate[] = [];

  const pushCandidate = (
    c: Omit<AdviceCandidate, "tier" | "pinned" | "isStopTrading"> & {
      tier?: AdviceTier;
      pinned?: boolean;
      isStopTrading?: boolean;
    },
  ) => {
    const meetsMin = c.isRiskWarning || c.relevantTrades >= MIN_ACTION_TRADES;
    const tier: AdviceTier = c.tier ?? (meetsMin ? "action" : "watch");
    // Watch items are early signals (<20 trades): never scream urgent red.
    const tone: AdviceTone = tier === "watch" ? "improve" : c.tone;
    candidates.push({
      ...c,
      tier,
      tone,
      pinned: c.pinned ?? false,
      isStopTrading: c.isStopTrading ?? false,
    });
  };

  /* ---- Compute Drawdown Context First ---- */
  let remainingRoomDollars: number | null = null;
  let firmMaxDrawdown: number | null = null;
  let firmTrailing = false;
  let ddContext: {
    kind: "prop" | "account";
    breached: boolean;
    budgetUsed: number;
    remaining: number;
  } | null = null;

  const chMaxDd = challenge?.maxDrawdown ?? 0;
  if (challenge && chMaxDd > 0) {
    const chStart = challenge.startingBalance ?? settings.startingEquity;
    const chMode = challenge.drawdownMode ?? "static";
    const chLockLevel =
      challenge.lockLevelDelta != null ? chStart + challenge.lockLevelDelta : null;
    const chPayouts = (rawSettings.feeLedger ?? [])
      .filter((f) => f.kind === "payout" && f.challengeId === challenge.id && f.amount > 0)
      .map((f) => ({ date: f.date, amount: f.amount }));
    firmMaxDrawdown = chMaxDd;
    firmTrailing = chMode === "dynamic";
    const dd = computeDrawdown({
      startingBalance: chStart,
      maxDrawdown: chMaxDd,
      mode: chMode,
      basis: challenge.trailingBasis,
      floor: challenge.drawdownFloor,
      lockLevel: chLockLevel,
      priorPnl: challenge.priorPnl,
      initialFloor: challenge.initialFloor,
      sessionClock: challenge.sessionClock,
      payouts: chPayouts,
      payoutLocksFloor: challenge.payoutLocksFloor,
      payoutsLowerDrawdownBalance: challenge.payoutsLowerDrawdownBalance,
      trades: entries,
    });
    remainingRoomDollars = dd.remaining;
    ddContext = {
      kind: "prop",
      breached: dd.breached,
      budgetUsed: dd.budgetUsed,
      remaining: dd.remaining,
    };
  } else if (settings.maxDrawdown > 0 && entries.length > 0) {
    firmMaxDrawdown = settings.maxDrawdown;
    const dd = computeDrawdown({
      startingBalance: settings.startingEquity,
      maxDrawdown: settings.maxDrawdown,
      mode: "static",
      trades: entries,
    });
    remainingRoomDollars = dd.remaining;
    ddContext = {
      kind: "account",
      breached: dd.breached,
      budgetUsed: dd.budgetUsed,
      remaining: dd.remaining,
    };
  }

  /* ---- Compute Math Edge Early so Drawdown Alerts Can Quote Exact Safe Risk $ ---- */
  const adapted = entries
    .map((e) => adaptJournalEntryToMathEdge(e))
    .filter((t): t is NonNullable<typeof t> => t !== null);

  const mathReport =
    adapted.length > 0
      ? buildMathEdgeReport(adapted, {
          source: "live",
          sourceLabel: challenge?.name ?? "Live",
          isSample: false,
          firmMaxDrawdown,
          remainingDrawdownRoomDollars: remainingRoomDollars,
          firmTrailing,
        })
      : null;

  const kellySafeDollars = mathReport?.advanced.constrainedKelly.safeRiskDollars ?? null;
  const kellySafePct = mathReport?.advanced.constrainedKelly.constrainedFraction ?? null;
  const rTradeCount = mathReport?.coreStats.n ?? 0;
  const meanR = mathReport?.coreStats.expectancy ?? null;

  const getSizing = (remaining: number | null, urgent: boolean): SizingGuidance =>
    computeSizingGuidance({
      entries,
      remainingRoomDollars: remaining,
      urgent,
      rTradeCount,
      meanR,
      kellySafeDollars,
    });

  const formatRiskAction = (sizing: SizingGuidance, fallback: string): string => {
    if (sizing.riskDollars == null || sizing.riskDollars <= 0) return fallback;
    const ctPart = sizing.contracts != null ? ` (${sizing.contracts} ${sizing.contracts === 1 ? "ct" : "cts"})` : "";
    return `Risk max ${fmtMoney(sizing.riskDollars, currency)}/trade${ctPart}`;
  };

  /* ---- 1. Prop / Drawdown Risk Warnings (ALWAYS FIRST, PINNED, NO MINIMUM) ---- */
  if (ddContext) {
    const prefix = ddContext.kind === "prop" ? "prop" : "account";
    const basePrio = ddContext.kind === "prop" ? 0 : -5;

    if (ddContext.breached) {
      pushCandidate({
        id: `${prefix}-breached`,
        tone: "urgent",
        isRiskWarning: true,
        pinned: true,
        isStopTrading: true,
        severity: round2(1000 + Math.max(0, -ddContext.remaining)),
        icon: "drawdown",
        action: "Stop trading",
        reason: "Drawdown limit hit",
        relevantTrades: entries.length,
        href: "/progress?tab=prop",
        priority: 1000 + basePrio,
        conflictTags: ["stop-trading", "risk-sizing", "cut-size"],
      });
    } else if (ddContext.budgetUsed >= 0.65) {
      const sizing = getSizing(ddContext.remaining, true);
      const roomLabel = fmtMoney(Math.max(0, ddContext.remaining), currency);
      pushCandidate({
        id: `${prefix}-dd-critical`,
        tone: "urgent",
        isRiskWarning: true,
        pinned: true,
        severity: round2(ddContext.budgetUsed * 100),
        icon: "drawdown",
        action: formatRiskAction(sizing, "Cut size"),
        reason: `${roomLabel} drawdown room left`,
        relevantTrades: entries.length,
        href: "/progress?tab=prop",
        priority: 960 + basePrio,
        conflictTags: ["risk-sizing", "cut-size"],
      });
    } else if (ddContext.budgetUsed >= 0.4) {
      const sizing = getSizing(ddContext.remaining, false);
      const roomLabel = fmtMoney(Math.max(0, ddContext.remaining), currency);
      pushCandidate({
        id: `${prefix}-dd-watch`,
        tone: "improve",
        isRiskWarning: true,
        pinned: true,
        severity: round2(ddContext.budgetUsed * 100),
        icon: "drawdown",
        action: formatRiskAction(sizing, "Trim risk size"),
        reason: `${roomLabel} drawdown room left`,
        relevantTrades: entries.length,
        href: "/progress?tab=prop",
        priority: 910 + basePrio,
        conflictTags: ["risk-sizing"],
      });
    }
  }

  /* ---- 2. Math Edge (Survival, BOCPD, Decision Edge, Setup Map, PBO, SL Coverage) ---- */
  if (mathReport) {
    const ror = mathReport.risk.riskOfRuin;
    const urgentSizing = getSizing(remainingRoomDollars, true);
    const steadySizing = getSizing(remainingRoomDollars, false);
    const safeDollars = steadySizing.riskDollars;
    const pctNote =
      steadySizing.kellyUsed && kellySafePct != null && kellySafePct > 0
        ? ` (${(kellySafePct * 100).toFixed(1)}% of DD)`
        : "";

    // 2a. Risk of Ruin (risk warning — no minimum sample)
    if (ror != null && ror > 0.15) {
      pushCandidate({
        id: "math-ruin-critical",
        tone: "urgent",
        isRiskWarning: true,
        pinned: true,
        severity: round2(ror * 100),
        icon: "size",
        action: formatRiskAction(urgentSizing, "Cut size"),
        reason: `${Math.round(ror * 100)}% breach risk${pctNote}`,
        relevantTrades: mathReport.coreStats.n,
        href: "/progress?tab=math-risk",
        priority: 940,
        conflictTags: ["risk-sizing", "cut-size"],
      });
    } else if (ror != null && ror > 0.05 && steadySizing.riskDollars != null && steadySizing.riskDollars > 0) {
      pushCandidate({
        id: "math-ruin-important",
        tone: "improve",
        isRiskWarning: true,
        pinned: true,
        severity: round2(ror * 100),
        icon: "size",
        action: formatRiskAction(steadySizing, "Trim risk size"),
        reason: `${Math.round(ror * 100)}% breach risk${pctNote}`,
        relevantTrades: mathReport.coreStats.n,
        href: "/progress?tab=math-risk",
        priority: 900,
        conflictTags: ["risk-sizing"],
      });
    }

    // 2b. Edge decay (Adams & MacKay BOCPD)
    const cp = mathReport.advanced.changepoint;
    if (cp.edgeDecayDetected) {
      const meanDrop =
        cp.preMeanR != null && cp.postMeanR != null
          ? Math.max(0, cp.preMeanR - cp.postMeanR)
          : 0;
      const decayReason =
        cp.preMeanR != null && cp.postMeanR != null
          ? `Avg dropped ${fmtSignedR(cp.preMeanR)} → ${fmtSignedR(cp.postMeanR)}`
          : "Recent edge falling";
      pushCandidate({
        id: "math-edge-decay",
        tone: "urgent",
        isRiskWarning: false,
        severity: round2(cp.decayProb * 100 + meanDrop * 10),
        icon: "edge",
        action:
          safeDollars != null && safeDollars > 0
            ? `Cut risk to ${fmtMoney(safeDollars, currency)}`
            : "Cut size",
        reason: decayReason,
        relevantTrades: mathReport.coreStats.n,
        href: "/progress?tab=math-edge",
        priority: 860,
        conflictTags: ["edge-decay", "cut-size"],
      });
    }

    // 2c. Decision Edge (widening SL, breakeven, partials, tightening, stop room)
    const beRule = mathReport.decisionEdge.bestRules.find((r) => r.id === "when_to_breakeven");
    const tightenRule = mathReport.decisionEdge.bestRules.find((r) => r.id === "when_to_tighten");
    const partialRule = mathReport.decisionEdge.bestRules.find((r) => r.id === "first_partial_size");

    const beSummary = mathReport.decisionEdge.byType.find((d) => d.type === "sl_breakeven");
    const widenSummary = mathReport.decisionEdge.byType.find((d) => d.type === "sl_widened");
    const postExit = mathReport.decisionEdge.postExit;
    const timelines = mathReport.decisionEdge.timelines;

    // Stop widening SL
    if (widenSummary && (widenSummary.netEffectR ?? 0) < -0.25) {
      pushCandidate({
        id: "math-no-widen-sl",
        tone: "urgent",
        isRiskWarning: false,
        severity: round3(Math.abs(widenSummary.netEffectR ?? 0)),
        icon: "stop-ban",
        action: "Never widen SL",
        reason: `Cost ${fmtSignedR(widenSummary.netEffectR ?? 0)} on ${widenSummary.resolvedCount} trades`,
        relevantTrades: widenSummary.resolvedCount,
        href: "/progress?tab=math-risk",
        priority: 830,
        conflictTags: ["no-widen-sl"],
      });
    } else if (widenSummary && widenSummary.timesUsed >= 5) {
      const widenedTradeCount = timelines.filter((tl) =>
        tl.actions.some((a) => a.type === "sl_widened"),
      ).length;
      const count = Math.max(widenedTradeCount, widenSummary.timesUsed);
      pushCandidate({
        id: "math-no-widen-sl-count",
        tone: "urgent",
        isRiskWarning: false,
        severity: count,
        icon: "stop-ban",
        action: "Never widen SL",
        reason: `Widened ${count} times recently`,
        relevantTrades: count,
        href: "/progress?tab=math-risk",
        priority: 825,
        conflictTags: ["no-widen-sl"],
      });
    }

    // Breakeven management
    if (
      beSummary &&
      beSummary.resolvedCount >= 3 &&
      beSummary.netEffectR != null &&
      beSummary.netEffectR < -0.35
    ) {
      pushCandidate({
        id: "math-no-be",
        tone: beSummary.netEffectR <= -1.0 ? "urgent" : "improve",
        isRiskWarning: false,
        severity: round3(Math.abs(beSummary.netEffectR)),
        icon: "breakeven",
        action: "Hold initial SL",
        reason: `Early BE cost ${fmtSignedR(beSummary.netEffectR)} (${beSummary.resolvedCount}×)`,
        relevantTrades: beSummary.resolvedCount,
        href: "/progress?tab=math-risk",
        priority: beSummary.netEffectR <= -1.0 ? 810 : 720,
        conflictTags: ["sl-be-no"],
      });
    } else if (
      postExit.breakevenCount >= 4 &&
      postExit.breakevenNetDeltaR != null &&
      postExit.breakevenNetDeltaR < -0.4
    ) {
      pushCandidate({
        id: "math-postexit-no-be",
        tone: postExit.breakevenNetDeltaR <= -1.0 ? "urgent" : "improve",
        isRiskWarning: false,
        severity: round3(Math.abs(postExit.breakevenNetDeltaR)),
        icon: "breakeven",
        action: "Hold initial SL",
        reason: `BE cost ${fmtSignedR(postExit.breakevenNetDeltaR)} (${postExit.breakevenCount}×)`,
        relevantTrades: postExit.breakevenCount,
        href: "/progress?tab=math-risk",
        priority: postExit.breakevenNetDeltaR <= -1.0 ? 805 : 715,
        conflictTags: ["sl-be-no"],
      });
    } else if (
      beRule &&
      beRule.status === "ready" &&
      beRule.ruleLabel &&
      beRule.trainAvgR != null &&
      beRule.trainAvgR > 0.05 &&
      beRule.heldUp !== false
    ) {
      const token = compactRuleToken(beRule.ruleLabel);
      pushCandidate({
        id: "math-best-be-rule",
        tone: "improve",
        isRiskWarning: false,
        severity: round3(beRule.trainAvgR),
        icon: "breakeven",
        action: token ? `Move BE at ${token}` : "Move stop to BE",
        reason: `Adds ${fmtSignedR(beRule.trainAvgR)} avg`,
        relevantTrades: beRule.trainCount + beRule.testCount,
        href: "/progress?tab=math-risk",
        priority: 700,
        conflictTags: ["sl-be-yes"],
      });
    } else if (beSummary && beSummary.timesUsed >= 8) {
      const beIds = new Set(
        timelines
          .filter((tl) => tl.actions.some((a) => a.type === "sl_breakeven"))
          .map((tl) => tl.tradeId),
      );
      const slTouchedIds = new Set(
        timelines
          .filter((tl) => tl.actions.some((a) => a.type.startsWith("sl_")))
          .map((tl) => tl.tradeId),
      );
      const beRs = adapted
        .filter((t) => beIds.has(t.id) && t.r != null)
        .map((t) => t.r!);
      const holdRs = adapted
        .filter((t) => !slTouchedIds.has(t.id) && t.r != null)
        .map((t) => t.r!);
      if (beRs.length >= 8 && holdRs.length >= 8) {
        const beAvg = beRs.reduce((s, v) => s + v, 0) / beRs.length;
        const holdAvg = holdRs.reduce((s, v) => s + v, 0) / holdRs.length;
        const delta = beAvg - holdAvg;
        if (delta <= -0.15) {
          pushCandidate({
            id: "math-empirical-no-be",
            tone: delta <= -0.4 ? "urgent" : "improve",
            isRiskWarning: false,
            severity: round3(Math.abs(delta)),
            icon: "breakeven",
            action: "Hold initial SL",
            reason: `BE trails hold by ${fmtSignedR(delta)}/trade`,
            relevantTrades: beRs.length,
            href: "/progress?tab=math-risk",
            priority: delta <= -0.4 ? 795 : 705,
            conflictTags: ["sl-be-no"],
          });
        } else if (delta >= 0.15) {
          pushCandidate({
            id: "math-empirical-be-helps",
            tone: "improve",
            isRiskWarning: false,
            severity: round3(delta),
            icon: "breakeven",
            action: "Move stop to BE",
            reason: `Adds ${fmtSignedR(delta)}/trade vs holding`,
            relevantTrades: beRs.length,
            href: "/progress?tab=math-risk",
            priority: 695,
            conflictTags: ["sl-be-yes"],
          });
        }
      }
    }

    // Partial / Tighten / Other hurting move
    if (
      partialRule &&
      partialRule.status === "ready" &&
      partialRule.ruleLabel &&
      partialRule.trainAvgR != null &&
      partialRule.trainAvgR > 0.05 &&
      partialRule.heldUp !== false
    ) {
      const token = compactRuleToken(partialRule.ruleLabel);
      pushCandidate({
        id: "math-best-partial-rule",
        tone: "improve",
        isRiskWarning: false,
        severity: round3(partialRule.trainAvgR),
        icon: "breakeven",
        action: token ? `Take ${token} partial` : "Take first partial",
        reason: `Adds ${fmtSignedR(partialRule.trainAvgR)} avg`,
        relevantTrades: partialRule.trainCount + partialRule.testCount,
        href: "/progress?tab=math-risk",
        priority: 645,
      });
    } else if (
      tightenRule &&
      tightenRule.status === "ready" &&
      tightenRule.ruleLabel &&
      tightenRule.trainAvgR != null &&
      tightenRule.trainAvgR > 0.05 &&
      tightenRule.heldUp !== false
    ) {
      const token = compactRuleToken(tightenRule.ruleLabel);
      pushCandidate({
        id: "math-best-tighten-rule",
        tone: "improve",
        isRiskWarning: false,
        severity: round3(tightenRule.trainAvgR),
        icon: "breakeven",
        action: token ? `Tighten SL at ${token}` : "Tighten stop sooner",
        reason: `Adds ${fmtSignedR(tightenRule.trainAvgR)} avg`,
        relevantTrades: tightenRule.trainCount + tightenRule.testCount,
        href: "/progress?tab=math-risk",
        priority: 640,
        conflictTags: ["sl-tighten"],
      });
    } else {
      const otherWorst = mathReport.decisionEdge.byType
        .filter(
          (d) =>
            d.type !== "sl_widened" &&
            d.type !== "sl_breakeven" &&
            d.resolvedCount >= 2 &&
            d.netEffectR != null &&
            d.netEffectR < -0.35,
        )
        .sort((a, b) => a.netEffectR! - b.netEffectR!)[0];
      if (otherWorst && otherWorst.netEffectR != null) {
        pushCandidate({
          id: `math-decision-${otherWorst.type}`,
          tone: otherWorst.netEffectR <= -1.0 ? "urgent" : "improve",
          isRiskWarning: false,
          severity: round3(Math.abs(otherWorst.netEffectR)),
          icon: "stop-ban",
          action: `Stop ${otherWorst.shortLabel.toLowerCase()}`,
          reason: `Cost ${fmtSignedR(otherWorst.netEffectR)} (${otherWorst.resolvedCount}×)`,
          relevantTrades: otherWorst.resolvedCount,
          href: "/progress?tab=math-risk",
          priority: otherWorst.netEffectR <= -1.0 ? 770 : 655,
        });
      }
    }

    // Stop-out room
    if (
      postExit.stopOutsTotal >= 4 &&
      postExit.stopOutsHitTpRate != null &&
      postExit.stopOutsHitTpRate >= 0.45 &&
      postExit.extraStopRoomP75R != null
    ) {
      const extraR = Math.max(0.1, round2(postExit.extraStopRoomP75R));
      const pct = Math.round(postExit.stopOutsHitTpRate * 100);
      pushCandidate({
        id: "math-stop-room",
        tone: "improve",
        isRiskWarning: false,
        severity: round2(postExit.stopOutsHitTpRate * 100),
        icon: "stop-room",
        action: `Add +${extraR.toFixed(1)}R stop room`,
        reason: `${pct}% of stop-outs still hit TP`,
        relevantTrades: postExit.stopOutsTotal,
        href: "/progress?tab=math-risk",
        priority: 680,
        conflictTags: ["sl-wider-room"],
      });
    }

    // 2d. Setup × Time × Side hierarchical shrinkage
    const cells = mathReport.matrices.setupTimeSide;
    const worstCell = cells
      .filter((c) => c.n >= 5 && c.shrunkExpectancy < -0.1)
      .sort((a, b) => a.shrunkExpectancy - b.shrunkExpectancy)[0];
    if (worstCell) {
      const sideLabel = worstCell.side === "long" ? "Long" : "Short";
      pushCandidate({
        id: `math-cell-cut-${worstCell.setup}-${worstCell.timeBucket}-${worstCell.side}`,
        tone: worstCell.n >= 20 && worstCell.shrunkExpectancy <= -0.25 ? "urgent" : "improve",
        isRiskWarning: false,
        severity: round3(Math.abs(worstCell.shrunkExpectancy)),
        icon: "setup-skip",
        action: `Skip ${shortSetupLabel(worstCell.setup)} ${sideLabel}`,
        reason: `${worstCell.timeBucket} · ${fmtSignedR(worstCell.shrunkExpectancy)} avg`,
        relevantTrades: worstCell.n,
        href: "/progress?tab=math-edge",
        priority: worstCell.n >= 20 ? 755 : 630,
        setupKey: worstCell.setup.trim().toLowerCase(),
        conflictTags: ["setup-cut"],
      });
    }

    const bestCell = cells
      .filter((c) => c.n >= 10 && c.shrunkExpectancy >= 0.45 && c.posteriorLower95 > 0)
      .sort((a, b) => b.shrunkExpectancy - a.shrunkExpectancy)[0];
    if (bestCell) {
      const sideLabel = bestCell.side === "long" ? "Long" : "Short";
      pushCandidate({
        id: `math-cell-focus-${bestCell.setup}-${bestCell.timeBucket}-${bestCell.side}`,
        tone: "improve",
        isRiskWarning: false,
        severity: round3(bestCell.shrunkExpectancy),
        icon: "setup-focus",
        action: `Focus ${shortSetupLabel(bestCell.setup)} ${sideLabel}`,
        reason: `${bestCell.timeBucket} · ${fmtSignedR(bestCell.shrunkExpectancy)} avg`,
        relevantTrades: bestCell.n,
        href: "/progress?tab=math-edge",
        priority: 615,
        setupKey: bestCell.setup.trim().toLowerCase(),
        conflictTags: ["setup-focus"],
      });
    }

    // 2e. Overfit warning (CSCV PBO >= 0.5)
    const pboVal = mathReport.advanced.pbo.pbo;
    if (pboVal != null && pboVal >= 0.5) {
      pushCandidate({
        id: "math-pbo-high",
        tone: "improve",
        isRiskWarning: false,
        severity: round2(pboVal * 100),
        icon: "simplify",
        action: "Keep rules simple",
        reason: `${Math.round(pboVal * 100)}% overfit risk`,
        relevantTrades: mathReport.coreStats.n,
        href: "/progress?tab=math-edge",
        priority: 590,
      });
    }

    // 2f. Missing initial stop-loss
    const cov = mathReport.coverage;
    if (cov.excludedWithoutR > 0 && cov.totalTrades > 0) {
      const missingShare = cov.excludedWithoutR / cov.totalTrades;
      if (cov.selectionBias.flagged) {
        pushCandidate({
          id: "math-missing-sl-bias",
          tone: "urgent",
          isRiskWarning: false,
          severity: round2(missingShare * 100),
          icon: "log-sl",
          action: "Log stop loss",
          reason: `${cov.excludedWithoutR} of ${cov.totalTrades} trades missing SL`,
          relevantTrades: cov.totalTrades,
          href: "/progress?tab=math-edge",
          priority: 790,
          conflictTags: ["log-sl"],
        });
      } else if (missingShare >= 0.35 || cov.withR === 0) {
        pushCandidate({
          id: "math-missing-sl",
          tone: "improve",
          isRiskWarning: false,
          severity: round2(missingShare * 100),
          icon: "log-sl",
          action: "Log stop loss",
          reason: `${cov.excludedWithoutR} of ${cov.totalTrades} trades missing SL`,
          relevantTrades: cov.totalTrades,
          href: "/progress?tab=math-edge",
          priority: 620,
          conflictTags: ["log-sl"],
        });
      }
    }
  }

  /* ---- 3. Discipline Rules ---- */
  if (entries.length >= 2) {
    const disc = evaluateDisciplineProgress({
      entries,
      allEntries,
      challenges: rawSettings.challenges ?? [],
      startingEquity: settings.startingEquity,
      currency,
      rules: rawSettings.disciplineRules,
      plans,
      dailyPlans,
      dayLogs,
      today,
    });

    if (
      disc.overallFollowRatePct != null &&
      disc.evaluatedDaysCount >= 3 &&
      disc.overallFollowRatePct < 60
    ) {
      pushCandidate({
        id: "disc-overall-low",
        tone: "urgent",
        isRiskWarning: false,
        severity: round2(100 - disc.overallFollowRatePct),
        icon: "discipline",
        action: "Follow your rules",
        reason: `Only ${Math.round(disc.overallFollowRatePct)}% rule adherence`,
        relevantTrades: entries.length,
        href: "/progress?tab=discipline",
        priority: 780,
      });
    } else {
      const weakest = disc.ruleBreakdown.find(
        (r) =>
          r.evaluatedDays >= 3 &&
          r.followRatePct != null &&
          r.followRatePct < 70,
      );
      if (weakest && weakest.followRatePct != null) {
        pushCandidate({
          id: `disc-rule-${weakest.id}`,
          tone: weakest.followRatePct < 45 ? "urgent" : "improve",
          isRiskWarning: false,
          severity: round2(100 - weakest.followRatePct),
          icon: "discipline",
          action: "Follow your rules",
          reason: `${Math.round(weakest.followRatePct)}% followed (${weakest.evaluatedDays}d)`,
          relevantTrades: entries.length,
          href: "/progress?tab=discipline",
          priority: weakest.followRatePct < 45 ? 745 : 600,
          conflictTags: weakest.id === "auto.requireStopLoss" ? ["disc-sl"] : undefined,
        });
      }
    }
  }

  /* ---- 4. Mindset & Behaviour ---- */
  if (entries.length >= 3) {
    const fastReentry = computePostLossWait(entries).find((b) => b.bucket === "<5 min");
    if (fastReentry && fastReentry.trades >= 2 && fastReentry.avgPnl < 0) {
      pushCandidate({
        id: "mindset-revenge",
        tone: "urgent",
        isRiskWarning: false,
        severity: round2(Math.abs(fastReentry.avgPnl * fastReentry.trades)),
        icon: "cooldown",
        action: "Wait 5+ min after loss",
        reason: `<5m re-entries avg −${fmtMoney(fastReentry.avgPnl, currency)}`,
        relevantTrades: fastReentry.trades,
        href: "/progress?tab=behaviour",
        priority: 820,
      });
    }

    const lateBad = computeTradeOrdinalStats(entries)
      .filter((o) => (o.ordinalLabel === "4th" || o.ordinalLabel === "5th+") && o.trades >= 2 && o.netPnl < 0)
      .sort((a, b) => a.netPnl - b.netPnl)[0];

    if (lateBad) {
      const cap = lateBad.ordinalLabel === "4th" ? 3 : 4;
      pushCandidate({
        id: "mindset-overtrade",
        tone: "improve",
        isRiskWarning: false,
        severity: round2(Math.abs(lateBad.netPnl)),
        icon: "cap",
        action: `Cap at ${cap} trades/day`,
        reason: `${lateBad.ordinalLabel} trades cost −${fmtMoney(lateBad.netPnl, currency)}`,
        relevantTrades: lateBad.trades,
        href: "/progress?tab=behaviour",
        priority: 635,
      });
    }

    const topMistake = mistakeIndex(entries).find(
      (m) => m.count >= 2 && m.cost > 0,
    );
    if (topMistake) {
      const isStopMove = /moved\s*stop|widened/i.test(topMistake.label);
      pushCandidate({
        id: `mindset-mistake-${topMistake.key}`,
        tone: topMistake.count >= 4 ? "urgent" : "improve",
        isRiskWarning: false,
        severity: round2(topMistake.cost),
        icon: "cap",
        action: `Avoid ${shortMistakeLabel(topMistake.label)}`,
        reason: `Cost −${fmtMoney(topMistake.cost, currency)} (${topMistake.count}×)`,
        relevantTrades: topMistake.count,
        href: "/progress?tab=behaviour",
        priority: topMistake.count >= 4 ? 735 : 580,
        conflictTags: isStopMove ? ["no-widen-sl"] : undefined,
      });
    }
  }

  /* ---- 5. Strategies (Negative-expectancy setup) ---- */
  if (entries.length >= 4) {
    const bySetup = new Map<string, { label: string; list: JournalEntry[] }>();
    for (const e of entries) {
      const label = e.setup?.trim();
      if (!label) continue;
      const key = label.toLowerCase();
      const bucket = bySetup.get(key) ?? { label, list: [] };
      bucket.list.push(e);
      bySetup.set(key, bucket);
    }

    let worstSetup: { label: string; pnl: number; wr: number | null; trades: number } | null = null;
    for (const bucket of bySetup.values()) {
      if (bucket.list.length < 3) continue;
      const st = setupStats(bucket.list);
      if (st.totalPnl < 0 && (!worstSetup || st.totalPnl < worstSetup.pnl)) {
        worstSetup = {
          label: bucket.label,
          pnl: st.totalPnl,
          wr: st.winRate,
          trades: st.trades,
        };
      }
    }

    if (worstSetup) {
      const severe = worstSetup.trades >= 20 && (worstSetup.wr ?? 1) < 0.35;
      const wrPart =
        worstSetup.wr != null ? ` · ${Math.round(worstSetup.wr * 100)}% WR` : "";
      pushCandidate({
        id: `strategy-leak-${worstSetup.label.toLowerCase().replace(/\s+/g, "-")}`,
        tone: severe ? "urgent" : "improve",
        isRiskWarning: false,
        severity: round2(Math.abs(worstSetup.pnl)),
        icon: "setup-skip",
        action: `Pause ${shortSetupLabel(worstSetup.label)}`,
        reason: `Net −${fmtMoney(worstSetup.pnl, currency)}${wrPart}`,
        relevantTrades: worstSetup.trades,
        href: "/progress?tab=strategies",
        priority: severe ? 730 : 570,
        setupKey: worstSetup.label.trim().toLowerCase(),
        conflictTags: ["setup-cut"],
      });
    }
  }

  const resolved = resolveAdviceConflicts(candidates);

  const stripInternal = (c: AdviceCandidate): DashboardAdviceItem => ({
    id: c.id,
    tone: c.tone,
    tier: c.tier,
    isRiskWarning: c.isRiskWarning,
    pinned: c.pinned,
    isStopTrading: c.isStopTrading,
    severity: c.severity,
    icon: c.icon,
    action: c.action,
    reason: c.reason,
    relevantTrades: c.relevantTrades,
    href: c.href,
    priority: c.priority,
  });

  const actions = resolved.filter((c) => c.tier === "action").map(stripInternal);
  const watch = resolved.filter((c) => c.tier === "watch").map(stripInternal);

  return { actions, watch };
}
