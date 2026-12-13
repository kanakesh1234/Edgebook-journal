/* ------------------------------------------------------------------ */
/*  M3 Concept Engine Remote Sync Builder                             */
/*  Pure, deterministic, strictly zero-lookahead, size-budgeted.      */
/*  Reuses the exact cached evaluators from ChartPane & NyOpenPanel.  */
/* ------------------------------------------------------------------ */

import type { CandleData } from "./data/types";
import type { SimPosition, SimTrade } from "./engine/order-engine";
import {
  buildProjectedTimeframeBase,
  sliceProjectedCandles,
} from "./engine/candle-aggregator";
import { resolveInstrumentSpec } from "./instruments";
import {
  clampConceptOverlayToReplayTime,
  SYNC_MAX_CONCEPTS,
  SYNC_MAX_REACTIONS,
  type SyncConceptOverlayPayload,
} from "./sync-protocol";
import { DEFAULT_CONCEPT_ENGINE_CONFIG, type DensityMode } from "@/lib/concept-engine/config";
import { findCorrelatedSymbol } from "@/lib/concept-engine/detectors/smt";
import { evaluateConceptEngineCached, evaluateSmtSuiteCached } from "@/lib/concept-engine/eval-cache";
import { evaluateNyOpenChecklist } from "@/lib/concept-engine/ny-open-checklist";
import { tfDurationSec } from "@/lib/concept-engine/timezone";
import {
  evaluateClosedTradeReview,
  evaluateLiveTradeCoaching,
} from "@/lib/concept-engine/trade-coach";
import type {
  ConceptCategory,
  ConceptObject,
  ConceptTimeframe,
  ReactionEvent,
} from "@/lib/concept-engine/types";
import type { TeachingMode } from "@/lib/concept-engine/ui-store";
import {
  rankSmtConceptsForDisplay,
  rankSmtReactionsForDisplay,
  type SmtFeedbackProfile,
} from "@/lib/concept-engine/smt-feedback";
import type { Timeframe } from "./types";
import { timeframeToSeconds } from "./engine/candle-aggregator";

const ALWAYS_KEEP_TYPES = new Set([
  "fpfvg",
  "rth_org_gap",
  "suspension_block",
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pdc",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "midnight_open",
  "ny_open_930",
  "settle_window",
  "opening_range",
  "session_am",
  "session_lunch",
  "session_pm",
]);

const INTRADAY_ONLY_TYPES = new Set([
  "rth_org_gap",
  "midnight_open",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "fpfvg",
  "ny_open_930",
  "settle_window",
  "opening_range",
  "session_am",
  "session_lunch",
  "session_pm",
]);
const DAILY_REF_TYPES = new Set(["pdh", "pdl", "pdc"]);
const WEEKLY_REF_TYPES = new Set(["pwh", "pwl"]);

function isConceptEligibleForChartTf(c: ConceptObject, chartTf: Timeframe): boolean {
  const chartSec = timeframeToSeconds(chartTf);
  if (WEEKLY_REF_TYPES.has(c.type)) return true;
  if (DAILY_REF_TYPES.has(c.type)) return chartSec <= 86_400;
  if (INTRADAY_ONLY_TYPES.has(c.type)) return chartSec <= 3_600;
  return tfDurationSec(c.timeframe) >= chartSec;
}

export interface SyncConceptUiPrefs {
  enabled: boolean;
  mode: TeachingMode;
  practiceRevealed: boolean;
  density: DensityMode;
  showReactionNotes: boolean;
  categories: Record<ConceptCategory, boolean>;
  timeframes: Record<ConceptTimeframe, boolean>;
  showSwept: boolean;
  showUnqualifiedFpfvg: boolean;
}

export interface SyncConceptBuildInput {
  symbol: string;
  /** Chart timeframe of the synced pane so lower-TF concepts don't consume the cap on HTF charts. */
  chartTimeframe?: Timeframe;
  currentTime: number;
  allCandles: Record<string, CandleData[]>;
  historyCandles: Record<string, CandleData[]>;
  hourlyHistoryCandles: Record<string, CandleData[]>;
  dailyHistoryCandles: Record<string, CandleData[]>;
  availableSymbols: readonly string[];
  openPositions: readonly SimPosition[];
  closedTrades: readonly SimTrade[];
  ui: SyncConceptUiPrefs;
  /** Optional visible candle time range on the synced pane so off-screen clutter is omitted. */
  visibleWindow?: { minTime: number; maxTime: number } | null;
  /** Optional M5 per-session SMT display-emphasis profile (host-authoritative). */
  smtFeedbackProfile?: SmtFeedbackProfile | null;
}

export interface DisplayConceptFilterOpts {
  density: DensityMode;
  categories: Record<ConceptCategory, boolean>;
  chartTimeframe?: Timeframe;
  timeframes?: Record<ConceptTimeframe, boolean>;
  showSwept?: boolean;
  showUnqualifiedFpfvg?: boolean;
  showReactionNotes?: boolean;
  currentTime?: number;
  visibleWindow?: { minTime: number; maxTime: number } | null;
}

/**
 * Shared concept density & layer filter used by both host sync packaging and
 * the remote's local Density/Layers override sheet so display rules stay 1:1.
 */
export function filterConceptsForDisplay(
  concepts: readonly ConceptObject[],
  reactions: readonly ReactionEvent[],
  opts: DisplayConceptFilterOpts,
): { concepts: ConceptObject[]; reactions: ReactionEvent[] } {
  const preset = DEFAULT_CONCEPT_ENGINE_CONFIG.density[opts.density];
  const win = opts.visibleWindow;
  const nowSec = opts.currentTime ?? Infinity;

  const filtered = concepts.filter((c) => {
    if (!opts.categories[c.category]) return false;
    if (opts.chartTimeframe && !isConceptEligibleForChartTf(c, opts.chartTimeframe)) return false;
    if (opts.timeframes && !opts.timeframes[c.timeframe]) return false;
    if (!preset.show1mMitigationBlocks && c.type === "mitigation_block" && c.timeframe === "1m") {
      return false;
    }
    if (opts.showSwept === false && (c.status === "swept" || c.status === "mitigated")) {
      return false;
    }
    if (opts.showUnqualifiedFpfvg === false && c.type === "fpfvg" && c.qualified === false) {
      return false;
    }
    if (win && Number.isFinite(win.minTime) && Number.isFinite(win.maxTime)) {
      const endT = c.endTime ?? nowSec;
      if (endT < win.minTime || c.startTime > win.maxTime) return false;
    }
    return true;
  });

  const bucketCounts = new Map<string, number>();
  const byRecency = [...filtered].sort((a, b) => b.startTime - a.startTime);
  const pruned: ConceptObject[] = [];
  for (const c of byRecency) {
    if (
      ALWAYS_KEEP_TYPES.has(c.type) ||
      (c.type === "smt_divergence" && c.timeframe !== "1m" && c.timeframe !== "5m")
    ) {
      pruned.push(c);
      continue;
    }
    const key = `${c.timeframe}:${c.type}:${c.direction}`;
    const limit =
      c.type === "mss"
        ? preset.bucketLimitMss
        : c.type === "smt_divergence"
          ? Math.max(1, Math.min(2, preset.bucketLimit1m))
          : c.timeframe === "1m"
            ? preset.bucketLimit1m
            : preset.bucketLimitHtf;
    const cur = bucketCounts.get(key) ?? 0;
    if (cur < limit) {
      bucketCounts.set(key, cur + 1);
      pruned.push(c);
    }
  }

  const visibleIds = new Set(pruned.map((c) => c.id));
  const filteredReactions = opts.showReactionNotes === false
    ? []
    : reactions.filter((r) => visibleIds.has(r.conceptId) && r.time <= nowSec);
  return { concepts: pruned, reactions: filteredReactions };
}

type SupportedMtfTimeframe = "1m" | "5m" | "15m" | "1h" | "4h" | "1D";

const MTF_WINDOWS: Array<[SupportedMtfTimeframe, number]> = [
  ["1m", 1600],
  ["5m", 400],
  ["15m", 300],
  ["1h", 240],
  ["4h", 120],
  ["1D", 60],
];

function buildMtfSlices(
  sym: string,
  currentTime: number,
  allCandles: Record<string, CandleData[]>,
  historyCandles: Record<string, CandleData[]>,
  hourlyHistoryCandles: Record<string, CandleData[]>,
  dailyHistoryCandles: Record<string, CandleData[]>,
): Partial<Record<ConceptTimeframe, readonly CandleData[]>> {
  const base1m = allCandles[sym] ?? [];
  const hist1m = historyCandles[sym] ?? [];
  const hourly = hourlyHistoryCandles[sym] ?? [];
  const daily = dailyHistoryCandles[sym] ?? [];
  const byTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> = {};
  for (const [tf, limit] of MTF_WINDOWS) {
    const proj = buildProjectedTimeframeBase(base1m, hist1m, daily, tf, hourly);
    byTf[tf] = sliceProjectedCandles(proj, currentTime).slice(-limit);
  }
  return byTf;
}

/**
 * Builds the size-budgeted, strictly zero-lookahead M3 concept overlay payload
 * for the synced pane. Returns `null` with zero overhead when Concepts are OFF.
 */
export function buildConceptOverlayForSync(
  input: SyncConceptBuildInput,
): SyncConceptOverlayPayload | null {
  const { ui, symbol, currentTime } = input;
  if (!ui.enabled || !symbol || !Number.isFinite(currentTime) || currentTime <= 0) {
    return null;
  }

  const candidateSyms = Array.from(
    new Set([symbol, ...input.availableSymbols, ...Object.keys(input.allCandles)].filter(Boolean)),
  );
  const partner = findCorrelatedSymbol(symbol, candidateSyms);
  const peerSymbol = partner && (input.allCandles[partner]?.length ?? 0) > 0 ? partner : null;

  // In Practice mode before Reveal, avoid leaking any concepts/checklist answers to the remote
  if (ui.mode === "practice" && !ui.practiceRevealed) {
    return {
      enabled: true,
      mode: ui.mode,
      practiceRevealed: false,
      density: ui.density,
      showReactionNotes: ui.showReactionNotes,
      categories: { ...ui.categories },
      pairedSymbol: peerSymbol,
      concepts: [],
      reactions: [],
      checklist: null,
      liveCoach: null,
      closedReview: null,
      smtFeedbackProfile: null,
    };
  }

  const primaryTick = resolveInstrumentSpec(symbol).tickSize;
  const peerTick = peerSymbol ? resolveInstrumentSpec(peerSymbol).tickSize : primaryTick;

  const pByTf = buildMtfSlices(
    symbol,
    currentTime,
    input.allCandles,
    input.historyCandles,
    input.hourlyHistoryCandles,
    input.dailyHistoryCandles,
  );
  const primarySnap = evaluateConceptEngineCached({
    symbol,
    candlesByTimeframe: pByTf,
    replayTime: currentTime,
    tickSize: primaryTick,
  });

  let peerByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> | null = null;
  let peerSnap = null;
  if (peerSymbol) {
    peerByTf = buildMtfSlices(
      peerSymbol,
      currentTime,
      input.allCandles,
      input.historyCandles,
      input.hourlyHistoryCandles,
      input.dailyHistoryCandles,
    );
    peerSnap = evaluateConceptEngineCached({
      symbol: peerSymbol,
      candlesByTimeframe: peerByTf,
      replayTime: currentTime,
      tickSize: peerTick,
    });
  }

  const smtSuite = evaluateSmtSuiteCached(symbol, peerSymbol, pByTf, peerByTf, currentTime);

  const combinedConcepts: ConceptObject[] = [...primarySnap.concepts];
  const combinedReactions: ReactionEvent[] = [...primarySnap.reactions];
  if (peerSymbol && ui.categories.smt) {
    combinedConcepts.push(...smtSuite.primaryConcepts);
    combinedReactions.push(...smtSuite.primaryReactions);
  }

  // Apply exact same density, chart-TF, visible-range & UI filtering as ChartPane so phone matches desktop 1:1
  const { concepts: pruned } = filterConceptsForDisplay(combinedConcepts, combinedReactions, {
    density: ui.density,
    categories: ui.categories,
    chartTimeframe: input.chartTimeframe,
    timeframes: ui.timeframes,
    showSwept: ui.showSwept,
    showUnqualifiedFpfvg: ui.showUnqualifiedFpfvg,
    currentTime,
    visibleWindow: input.visibleWindow,
  });

  // Prioritize current-session / visible-range concepts (incl. SMT & active chart TF) over older-day anchors
  const recentCutoff = currentTime - 18 * 3600;
  const prioritizedRaw = [...pruned]
    .sort((a, b) => {
      const aRecent = a.startTime >= recentCutoff ? 1 : 0;
      const bRecent = b.startTime >= recentCutoff ? 1 : 0;
      if (aRecent !== bRecent) return bRecent - aRecent;
      const aSmt = a.type === "smt_divergence" ? 1 : 0;
      const bSmt = b.type === "smt_divergence" ? 1 : 0;
      if (aSmt !== bSmt) return bSmt - aSmt;
      return b.startTime - a.startTime || b.priority - a.priority;
    })
    .slice(0, SYNC_MAX_CONCEPTS);
  const prioritized = rankSmtConceptsForDisplay(prioritizedRaw, input.smtFeedbackProfile);
  const conceptsById = new Map(prioritized.map((c) => [c.id, c]));
  const visibleIds = new Set(prioritized.map((c) => c.id));
  const filteredReactionsRaw = combinedReactions
    .filter((r) => visibleIds.has(r.conceptId) && r.time <= currentTime)
    .sort((a, b) => b.time - a.time)
    .slice(0, SYNC_MAX_REACTIONS);
  const filteredReactions = rankSmtReactionsForDisplay(
    filteredReactionsRaw,
    conceptsById,
    input.smtFeedbackProfile,
  );

  const p1m = pByTf["1m"] ?? [];
  const c1m = peerByTf?.["1m"] ?? [];
  const checklist = evaluateNyOpenChecklist({
    primarySymbol: symbol,
    peerSymbol,
    primarySnapshot: primarySnap,
    peerSnapshot: peerSnap,
    smtSuite,
    primary1mCandles: p1m,
    peer1mCandles: c1m,
    replayTime: currentTime,
    tickSize: primaryTick,
    peerTickSize: peerTick,
  });

  const curPrimaryPrice = p1m[p1m.length - 1]?.close ?? 0;
  const curPeerPrice = c1m[c1m.length - 1]?.close ?? 0;

  const activePos =
    input.openPositions.find((p) => p.symbol === symbol) ?? input.openPositions[0] ?? null;
  const liveCoach = activePos
    ? evaluateLiveTradeCoaching(
        activePos,
        (activePos.symbol === peerSymbol ? curPeerPrice : curPrimaryPrice) || activePos.entryPrice,
        checklist,
      )
    : null;

  const lastClosed =
    input.closedTrades.length > 0 ? input.closedTrades[input.closedTrades.length - 1] : null;
  const closedReview = lastClosed
    ? evaluateClosedTradeReview(lastClosed, checklist, undefined, input.closedTrades)
    : null;

  return clampConceptOverlayToReplayTime(
    {
      enabled: true,
      mode: ui.mode,
      practiceRevealed: ui.practiceRevealed,
      density: ui.density,
      showReactionNotes: ui.showReactionNotes,
      categories: { ...ui.categories },
      pairedSymbol: peerSymbol,
      concepts: prioritized,
      reactions: filteredReactions,
      checklist,
      liveCoach,
      closedReview,
      smtFeedbackProfile: input.smtFeedbackProfile ?? null,
    },
    currentTime,
  );
}

/**
 * Host-only helper for M4 "jump to previous / next concept" control.
 * Locates the nearest confirmed concept, reaction, FVG, SMT, or session event
 * within the loaded session window without ever leaking future concepts to the remote.
 */
export function findAdjacentConceptTime(input: {
  symbol: string;
  currentTime: number;
  direction: "prev" | "next";
  filter?: "all" | "reaction" | "fvg" | "smt" | "session";
  allCandles: Record<string, CandleData[]>;
  historyCandles: Record<string, CandleData[]>;
  hourlyHistoryCandles: Record<string, CandleData[]>;
  dailyHistoryCandles: Record<string, CandleData[]>;
  availableSymbols: readonly string[];
}): { time: number; label: string } | null {
  const { symbol, currentTime, direction, filter = "all" } = input;
  const base1m = input.allCandles[symbol] ?? [];
  if (base1m.length === 0) return null;
  const sessionStart = base1m[0].time;
  const sessionEnd = base1m[base1m.length - 1].time;
  const evalTime = direction === "prev" ? currentTime : sessionEnd;

  const candidateSyms = Array.from(
    new Set([symbol, ...input.availableSymbols, ...Object.keys(input.allCandles)].filter(Boolean)),
  );
  const partner = findCorrelatedSymbol(symbol, candidateSyms);
  const peerSymbol = partner && (input.allCandles[partner]?.length ?? 0) > 0 ? partner : null;

  const primaryTick = resolveInstrumentSpec(symbol).tickSize;
  const pByTf = buildMtfSlices(
    symbol,
    evalTime,
    input.allCandles,
    input.historyCandles,
    input.hourlyHistoryCandles,
    input.dailyHistoryCandles,
  );
  const primarySnap = evaluateConceptEngineCached({
    symbol,
    candlesByTimeframe: pByTf,
    replayTime: evalTime,
    tickSize: primaryTick,
  });

  const concepts: ConceptObject[] = [...primarySnap.concepts];
  const reactions: ReactionEvent[] = [...primarySnap.reactions];
  if (peerSymbol) {
    const peerByTf = buildMtfSlices(
      peerSymbol,
      evalTime,
      input.allCandles,
      input.historyCandles,
      input.hourlyHistoryCandles,
      input.dailyHistoryCandles,
    );
    const smtSuite = evaluateSmtSuiteCached(symbol, peerSymbol, pByTf, peerByTf, evalTime);
    concepts.push(...smtSuite.primaryConcepts);
    reactions.push(...smtSuite.primaryReactions);
  }

  const events: Array<{ time: number; label: string }> = [];
  if (filter === "all" || filter === "reaction") {
    for (const r of reactions) {
      if (r.time >= sessionStart && r.time <= sessionEnd) {
        events.push({ time: r.time, label: r.headline || "Reaction" });
      }
    }
  }
  if (filter !== "reaction") {
    for (const c of concepts) {
      const t = Number.isFinite(c.confirmedAt) ? c.confirmedAt : c.startTime;
      if (t < sessionStart || t > sessionEnd) continue;
      if (filter === "fvg" && c.category !== "fvg") continue;
      if (filter === "smt" && c.type !== "smt_divergence") continue;
      if (filter === "session" && c.category !== "sessions") continue;
      events.push({ time: t, label: c.label || c.type });
    }
  }

  if (events.length === 0) return null;

  if (direction === "prev") {
    const earlier = events
      .filter((e) => e.time < currentTime)
      .sort((a, b) => b.time - a.time);
    return earlier[0] ?? null;
  }
  const later = events
    .filter((e) => e.time > currentTime)
    .sort((a, b) => a.time - b.time);
  return later[0] ?? null;
}
