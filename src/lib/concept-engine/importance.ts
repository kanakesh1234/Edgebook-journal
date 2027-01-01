/* ------------------------------------------------------------------ */
/*  Concept Engine — Importance-Based Clean Chart Filter               */
/*  Pure, deterministic, strictly zero-lookahead.                      */
/*                                                                      */
/*  Under the My Setup profile (Clean mode):                            */
/*   • Always-visible anchors: PDH/PDL, PWH/PWL, PWC, PDC,              */
/*     NY/London/Asia H/L (kill zones), 20/40/60-day ranges, RTH ORG    */
/*   • SMT Clutter Filter (Item 1):                                     */
/*     - 1m SMT: ONLY valid current-session SMTs (after 09:35 ET with   */
/*       a post-09:35 sweep, qualified FPFVG, or HTF PD array tap)      */
/*     - Current-session SMTs (15m+ always; 5m only when 5m enabled)    */
/*     - 15m+ SMTs still relevant (recent, near price, or backing)      */
/*     - Raw/invalid & earlier-session SMTs move to hiddenSignals       */
/*       (Signals log) and Show All view — never deleted.               */
/*   • 1st Presented FVG: ONLY when qualified AND nearby to validate    */
/*   • 1W / 1D / 4H / 1H: always eligible                               */
/*   • 15m: liquidity lines only (+ relevant SMT)                       */
/*   • 5m: hidden in Clean mode                                         */
/*   • 1m: execution-relevant only                                      */
/*   • Non-anchor eligible items ranked by:                             */
/*     timeframeWeight × proximity × freshness × confluence × crucial   */
/*     and capped to top K above + top K below current price.           */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  type CleanViewMode,
  type ConceptEngineConfig,
  type ConceptProfileId,
} from "./config";
import { tfDurationSec, toNyWallClock } from "./timezone";
import type { ConceptObject, ConceptTimeframe, SignalLogEntry } from "./types";

const ANCHOR_TYPES = new Set<string>([
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pdc",
  "pwc",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "rth_org_gap",
  "lookback_high",
  "lookback_low",
  "ny_open_930",
  "settle_window",
]);

const LIQUIDITY_LINE_TYPES = new Set<string>([
  "bsl",
  "ssl",
  "eqh",
  "eql",
  "session_high",
  "session_low",
  "ny_high",
  "ny_low",
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pwc",
  "pdc",
  "lookback_high",
  "lookback_low",
]);

const HTF_SET = new Set<ConceptTimeframe>(["1W", "1D", "4h", "1h"]);
const HTF_SMT_SET = new Set<ConceptTimeframe>(["1W", "1D", "4h", "1h", "15m"]);
const CRUCIAL_HTF_TFS = new Set<ConceptTimeframe>(["4h", "1h"]);
const CRUCIAL_HTF_TYPES = new Set<string>([
  "order_block",
  "bisi",
  "sibi",
  "ifvg",
  "breaker_block",
  "mitigation_block",
  "suspension_block",
  "liquidity_void",
]);

const PRECONDITION_PD_ARRAY_TYPES = new Set<string>([
  "order_block",
  "bisi",
  "sibi",
  "mitigation_block",
  "breaker_block",
  "suspension_block",
  "liquidity_void",
  "rth_org_gap",
]);

export interface ScoredConcept {
  concept: ConceptObject;
  score: number;
  side: "above" | "below" | "straddling";
  isAnchor: boolean;
  isSmt: boolean;
  hasConfluence: boolean;
  isCrucialHtf: boolean;
}

export interface CleanChartStats {
  totalDetected: number;
  visibleCount: number;
  hiddenCount: number;
  anchorCount: number;
  smtCount: number;
  smtTotalDetected: number;
  smtFilteredToLogCount: number;
  aboveCount: number;
  belowCount: number;
}

export interface CleanChartResult {
  visible: ConceptObject[];
  scored: ScoredConcept[];
  /** Filtered-out SMTs (and later LTF pulses) logged to the Signals log — never deleted. */
  hiddenSignals: SignalLogEntry[];
  stats: CleanChartStats;
}

export function isAnchorConcept(c: ConceptObject): boolean {
  return ANCHOR_TYPES.has(c.type);
}

/** Whether a concept is an SMT divergence. */
export function isAlwaysVisibleSmt(c: ConceptObject): boolean {
  return c.type === "smt_divergence";
}

/** Distance from currentPrice to a concept's [low, high] band (0 if inside). */
export function distanceToConceptPrice(c: ConceptObject, currentPrice: number): number {
  if (!Number.isFinite(currentPrice)) return 0;
  if (currentPrice >= c.low && currentPrice <= c.high) return 0;
  return currentPrice < c.low ? c.low - currentPrice : currentPrice - c.high;
}

/** Compute 14-bar ATR from strictly sliced candles up to replayTime (zero lookahead). */
export function computeAtrAtReplay(candles: readonly CandleData[], period = 14): number {
  if (candles.length < 2) return 0;
  const count = Math.min(period, candles.length - 1);
  let sum = 0;
  for (let i = candles.length - count; i < candles.length; i++) {
    const cur = candles[i];
    const prev = candles[i - 1];
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prev.close),
      Math.abs(cur.low - prev.close),
    );
    sum += tr;
  }
  return count > 0 ? sum / count : 0;
}

function rangesOverlap(a: ConceptObject, b: ConceptObject, pad: number): boolean {
  return Math.min(a.high, b.high) + pad >= Math.max(a.low, b.low);
}

/**
 * Evaluate whether a 1m SMT meets the My Setup hard precondition after 09:35 ET:
 *   (a) price swept a liquidity level after 09:35 ET, OR
 *   (b) price reached/tapped a qualified 1st Presented FVG after 09:35 ET, OR
 *   (c) price reached/tapped a higher-timeframe PD array (1H/4H/1D/1W or RTH ORG) after 09:35 ET.
 * Strictly zero-lookahead: uses only concepts knowable at or before `smt.confirmedAt <= replayTime`.
 */
export function hasValid1mSmtPrecondition(
  smt: ConceptObject,
  allSafeConcepts: readonly ConceptObject[],
  atr: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): { valid: boolean; reason: string } {
  const smtClock = toNyWallClock(smt.confirmedAt);
  const startMin = config.importance.smtValid1mStartMinuteET;
  if (smtClock.minutesOfDay < startMin) {
    return { valid: false, reason: "Pre-09:35 ET 1m divergence (before execution window)" };
  }

  const smtDayKey = smtClock.dayKey;
  const pad = Math.max(0.5, (atr > 0 ? atr : 10) * config.importance.smtPreconditionTouchAtr);
  const smtPrice = smt.anchors?.p2 ?? (smt.direction === "bearish" ? smt.high : smt.low);

  // (a) Any liquidity level swept on the same day at/after 09:35 ET and at/before smt.confirmedAt
  for (const c of allSafeConcepts) {
    if (c.confirmedAt > smt.confirmedAt) continue;
    if (LIQUIDITY_LINE_TYPES.has(c.type) && c.status === "swept" && typeof c.mitigatedAt === "number") {
      if (c.mitigatedAt <= smt.confirmedAt) {
        const mc = toNyWallClock(c.mitigatedAt);
        if (mc.dayKey === smtDayKey && mc.minutesOfDay >= startMin) {
          return { valid: true, reason: `Precondition (a): swept ${c.label} after 09:35 ET` };
        }
      }
    }
  }

  // (b) Qualified First Presented FVG reached/tapped after 09:35 ET
  for (const c of allSafeConcepts) {
    if (c.type !== "fpfvg" || c.qualified === false) continue;
    if (c.confirmedAt > smt.confirmedAt) continue;
    const touchedPost0935 =
      typeof c.mitigatedAt === "number" &&
      c.mitigatedAt <= smt.confirmedAt &&
      toNyWallClock(c.mitigatedAt).dayKey === smtDayKey &&
      toNyWallClock(c.mitigatedAt).minutesOfDay >= startMin;
    const nearNow = smtPrice >= c.low - pad && smtPrice <= c.high + pad;
    if (touchedPost0935 || nearNow) {
      return { valid: true, reason: `Precondition (b): reached qualified ${c.label}` };
    }
  }

  // (c) Higher-timeframe PD array (1W/1D/4H/1H or RTH ORG) tapped/reached as manipulation
  for (const c of allSafeConcepts) {
    if (c.confirmedAt > smt.confirmedAt) continue;
    if (!PRECONDITION_PD_ARRAY_TYPES.has(c.type)) continue;
    if (c.type !== "rth_org_gap" && !HTF_SET.has(c.timeframe)) continue;
    const touchedPost0935 =
      typeof c.mitigatedAt === "number" &&
      c.mitigatedAt <= smt.confirmedAt &&
      toNyWallClock(c.mitigatedAt).dayKey === smtDayKey &&
      toNyWallClock(c.mitigatedAt).minutesOfDay >= startMin;
    const nearNow = smtPrice >= c.low - pad && smtPrice <= c.high + pad;
    if (touchedPost0935 || nearNow) {
      return { valid: true, reason: `Precondition (c): tapped HTF ${c.label}` };
    }
  }

  return {
    valid: false,
    reason: "Raw 1m divergence (no post-09:35 sweep, FPFVG, or HTF PD array tap)",
  };
}

/**
 * Evaluate whether an SMT divergence belongs on the Clean chart under My Setup,
 * or should be routed to the Signals log + Show All view.
 */
export function evaluateCleanSmtVisibility(
  smt: ConceptObject,
  allSafeConcepts: readonly ConceptObject[],
  currentPrice: number,
  atr: number,
  replayTime: number,
  backingSmtIds: ReadonlySet<string>,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): { keep: boolean; reason: string } {
  const curDayKey = toNyWallClock(replayTime).dayKey;
  const smtDayKey = toNyWallClock(smt.confirmedAt).dayKey;
  const isCurrentSession = smtDayKey === curDayKey;

  // 1. 1m SMT: ONLY valid current-session 1m SMTs (after 09:35 ET with precondition met)
  if (smt.timeframe === "1m") {
    if (!isCurrentSession) {
      return { keep: false, reason: "Earlier-session 1m SMT (moved to Signals log)" };
    }
    const check = hasValid1mSmtPrecondition(smt, allSafeConcepts, atr, config);
    return { keep: check.valid, reason: check.reason };
  }

  // 2. 5m SMT: hidden from earlier sessions; keep only current-session 5m SMT if backing or recent
  if (smt.timeframe === "5m") {
    if (!isCurrentSession) {
      return { keep: false, reason: "Earlier-session 5m SMT (moved to Signals log)" };
    }
    const ageHours = Math.max(0, (replayTime - smt.confirmedAt) / 3600);
    if (ageHours <= (config.importance.smtCleanHtfMaxAgeHours["5m"] ?? 2) || backingSmtIds.has(smt.id)) {
      return { keep: true, reason: "Current-session 5m SMT" };
    }
    return { keep: false, reason: "Stale 5m SMT (moved to Signals log)" };
  }

  // 3. 15m+ SMT: keep if current session OR still relevant (recent, near price, or backing setup)
  if (HTF_SMT_SET.has(smt.timeframe)) {
    if (isCurrentSession) {
      return { keep: true, reason: `Current-session ${smt.label}` };
    }
    if (backingSmtIds.has(smt.id)) {
      return { keep: true, reason: `Backing setup (${smt.label})` };
    }
    const ageHours = Math.max(0, (replayTime - smt.confirmedAt) / 3600);
    const maxAge = config.importance.smtCleanHtfMaxAgeHours[smt.timeframe] ?? 24;
    const safeAtr = atr > 0 ? atr : 25;
    const dist = distanceToConceptPrice(smt, currentPrice);
    const isNearPrice = Number.isFinite(currentPrice) && dist <= config.importance.smtCleanHtfMaxAtr * safeAtr;
    const isRecent = ageHours <= maxAge || (smt.smtMeta?.recencyScore ?? 0) >= config.smt.activeHtfMinRecency;

    if (isRecent || (isNearPrice && ageHours <= maxAge * 2)) {
      return { keep: true, reason: `Relevant HTF ${smt.label}` };
    }
    return {
      keep: false,
      reason: `Earlier-session ${smt.label} (${ageHours.toFixed(1)}h old, distant from price)`,
    };
  }

  return { keep: false, reason: "Filtered SMT" };
}

/**
 * Determine if a non-SMT concept is eligible under the My Setup Clean profile.
 */
export function isEligibleUnderMySetup(
  c: ConceptObject,
  currentPrice: number,
  atr: number,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): boolean {
  // SMT visibility is handled by evaluateCleanSmtVisibility in selectCleanChartConcepts
  if (isAlwaysVisibleSmt(c)) return true;

  // Anchors (kill zones H/L, PDH/PDL, PWH/PWL, PWC, 20/40/60 ranges, RTH ORG, NY open/settle) always eligible
  if (isAnchorConcept(c)) return true;

  // 1st Presented FVG: ONLY when qualified AND nearby to our setup to validate
  if (c.type === "fpfvg") {
    if (c.qualified === false) return false;
    if (atr <= 0 || !Number.isFinite(currentPrice)) return true;
    const dist = distanceToConceptPrice(c, currentPrice);
    return dist <= config.importance.fpfvgValidationMaxAtr * atr;
  }

  // Weekly / Daily / 4H / 1H: always eligible
  if (HTF_SET.has(c.timeframe)) return true;

  // 15m: liquidity lines only
  if (c.timeframe === "15m") {
    return LIQUIDITY_LINE_TYPES.has(c.type);
  }

  // 5m: hidden by default in My Setup Clean mode
  if (c.timeframe === "5m") {
    return false;
  }

  // 1m: execution-relevant items only (SMT & nearby FPFVG already handled above;
  // allow active nearby 1m IFVG as execution entry zone, hide 1m noise OBs/FVGs/BSL/SSL/MSS)
  if (c.timeframe === "1m") {
    if (c.type === "ifvg" && c.status !== "expired" && c.status !== "mitigated") {
      if (atr <= 0 || !Number.isFinite(currentPrice)) return true;
      return distanceToConceptPrice(c, currentPrice) <= 2.5 * atr;
    }
    return false;
  }

  return false;
}

/**
 * Score a concept by:
 *   timeframeWeight × proximity × freshness × confluence × crucialHtf
 * Strictly zero-lookahead (uses only confirmedAt <= replayTime and currentPrice).
 */
export function computeImportanceScore(
  c: ConceptObject,
  currentPrice: number,
  atr: number,
  replayTime: number,
  htfReferenceZones: readonly ConceptObject[],
  hasRecentHtfSweep: boolean,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): { score: number; hasConfluence: boolean; isCrucialHtf: boolean } {
  const imp = config.importance;
  const tfWeight = imp.timeframeWeights[c.timeframe] ?? 0.35;

  // Proximity factor in (0, 1]
  const safeAtr = atr > 0 ? atr : Math.max(1, Math.abs(c.high - c.low) || 10);
  const dist = distanceToConceptPrice(c, currentPrice);
  const proximity = 1 / (1 + dist / (imp.proximityHalfLifeAtr * safeAtr));

  // Freshness decay in [0.15, 1]
  const ageHours = Math.max(0, (replayTime - c.confirmedAt) / 3600);
  const halfLife = imp.freshnessHalfLifeHours[c.timeframe] ?? 12;
  const freshness = Math.max(0.15, Math.pow(0.5, ageHours / Math.max(0.25, halfLife)));

  // Confluence: overlaps a higher-timeframe PD array or anchor level
  const myTfSec = tfDurationSec(c.timeframe);
  const pad = safeAtr * 0.15;
  const hasConfluence = htfReferenceZones.some(
    (ref) =>
      ref.id !== c.id &&
      (isAnchorConcept(ref) || tfDurationSec(ref.timeframe) > myTfSec) &&
      rangesOverlap(c, ref, pad),
  );
  const confluence = hasConfluence ? imp.confluenceBoost : 1.0;

  // Crucial 4H / 1H OBs, FVGs, and IFVGs (especially after HTF liquidity sweep)
  const isCrucialHtf =
    CRUCIAL_HTF_TFS.has(c.timeframe) &&
    CRUCIAL_HTF_TYPES.has(c.type) &&
    c.status !== "expired";
  const crucialBoost = isCrucialHtf
    ? c.type === "ifvg" && hasRecentHtfSweep
      ? imp.crucialHtfBoost * 1.15
      : imp.crucialHtfBoost
    : 1.0;

  return {
    score: tfWeight * proximity * freshness * confluence * crucialBoost,
    hasConfluence,
    isCrucialHtf,
  };
}

export interface SelectCleanChartParams {
  concepts: readonly ConceptObject[];
  currentPrice: number;
  atr: number;
  replayTime: number;
  profile: ConceptProfileId;
  viewMode: CleanViewMode;
  selectedConceptId?: string | null;
  /** Optional IDs of SMTs currently backing an active setup (always kept in Clean view). */
  backingSmtIds?: ReadonlySet<string>;
  config?: ConceptEngineConfig;
}

/**
 * Filter and rank concepts for Clean vs Show All rendering.
 * Zero-lookahead: never inspects any concept with confirmedAt > replayTime.
 */
export function selectCleanChartConcepts(params: SelectCleanChartParams): CleanChartResult {
  const {
    concepts,
    currentPrice,
    atr,
    replayTime,
    profile,
    viewMode,
    selectedConceptId = null,
    backingSmtIds = new Set<string>(),
    config = DEFAULT_CONCEPT_ENGINE_CONFIG,
  } = params;

  // Defensive zero-lookahead gate
  const safe = concepts.filter((c) => c.confirmedAt <= replayTime);
  const smtTotalDetected = safe.filter((c) => isAlwaysVisibleSmt(c)).length;

  // Lecture profile or explicit Show All bypasses Clean importance pruning
  if (profile !== "my_setup" || viewMode === "show_all") {
    const scored: ScoredConcept[] = safe.map((c) => ({
      concept: c,
      score: c.priority,
      side:
        c.low > currentPrice
          ? "above"
          : c.high < currentPrice
            ? "below"
            : "straddling",
      isAnchor: isAnchorConcept(c),
      isSmt: isAlwaysVisibleSmt(c),
      hasConfluence: false,
      isCrucialHtf: CRUCIAL_HTF_TFS.has(c.timeframe) && CRUCIAL_HTF_TYPES.has(c.type),
    }));
    return {
      visible: safe,
      scored,
      hiddenSignals: [],
      stats: {
        totalDetected: safe.length,
        visibleCount: safe.length,
        hiddenCount: 0,
        anchorCount: scored.filter((s) => s.isAnchor).length,
        smtCount: smtTotalDetected,
        smtTotalDetected,
        smtFilteredToLogCount: 0,
        aboveCount: scored.filter((s) => !s.isAnchor && !s.isSmt && s.side === "above").length,
        belowCount: scored.filter((s) => !s.isAnchor && !s.isSmt && s.side === "below").length,
      },
    };
  }

  // Reference HTF zones + anchors for confluence detection
  const htfReferenceZones = safe.filter(
    (c) => isAnchorConcept(c) || HTF_SET.has(c.timeframe),
  );
  const hasRecentHtfSweep = safe.some(
    (c) =>
      c.status === "swept" &&
      (isAnchorConcept(c) || HTF_SET.has(c.timeframe) || c.timeframe === "15m"),
  );

  const anchors: ScoredConcept[] = [];
  const smts: ScoredConcept[] = [];
  const hiddenSignals: SignalLogEntry[] = [];
  const eligibleAbove: ScoredConcept[] = [];
  const eligibleBelow: ScoredConcept[] = [];
  const eligibleStraddling: ScoredConcept[] = [];

  for (const c of safe) {
    const isSmt = isAlwaysVisibleSmt(c);
    if (isSmt) {
      const verdict = evaluateCleanSmtVisibility(
        c,
        safe,
        currentPrice,
        atr,
        replayTime,
        backingSmtIds,
        config,
      );
      if (!verdict.keep) {
        hiddenSignals.push({
          id: `sig:${c.id}`,
          conceptId: c.id,
          symbol: c.symbol,
          timeframe: c.timeframe,
          type: c.type,
          direction: c.direction,
          time: c.confirmedAt,
          price: c.anchors?.p2 ?? (c.direction === "bearish" ? c.high : c.low),
          label: c.label,
          reason: verdict.reason,
          source: "smt_filtered",
        });
        continue;
      }
    } else if (!isEligibleUnderMySetup(c, currentPrice, atr, config)) {
      continue;
    }

    const isAnchor = isAnchorConcept(c);
    const side: "above" | "below" | "straddling" =
      !Number.isFinite(currentPrice)
        ? "straddling"
        : c.low > currentPrice
          ? "above"
          : c.high < currentPrice
            ? "below"
            : "straddling";

    const { score, hasConfluence, isCrucialHtf } = computeImportanceScore(
      c,
      currentPrice,
      atr,
      replayTime,
      htfReferenceZones,
      hasRecentHtfSweep,
      config,
    );

    const item: ScoredConcept = {
      concept: c,
      score,
      side,
      isAnchor,
      isSmt,
      hasConfluence,
      isCrucialHtf,
    };

    if (isSmt) {
      smts.push(item);
    } else if (isAnchor || c.type === "fpfvg") {
      // Nearby qualified FPFVG already passed eligibility; keep alongside anchors
      anchors.push(item);
    } else if (side === "above") {
      eligibleAbove.push(item);
    } else if (side === "below") {
      eligibleBelow.push(item);
    } else {
      eligibleStraddling.push(item);
    }
  }

  const byScoreDesc = (a: ScoredConcept, b: ScoredConcept) =>
    b.score - a.score || b.concept.priority - a.concept.priority || b.concept.confirmedAt - a.concept.confirmedAt;

  eligibleAbove.sort(byScoreDesc);
  eligibleBelow.sort(byScoreDesc);
  eligibleStraddling.sort(byScoreDesc);

  const topK = Math.max(1, config.importance.topKPerSideClean);
  const keptAbove = eligibleAbove.slice(0, topK);
  const keptBelow = eligibleBelow.slice(0, topK);
  const keptStraddling = eligibleStraddling.slice(0, Math.max(2, topK));

  const keptScored: ScoredConcept[] = [
    ...smts,
    ...anchors,
    ...keptStraddling,
    ...keptAbove,
    ...keptBelow,
  ];

  // Ensure any explicitly selected concept stays visible
  if (selectedConceptId && !keptScored.some((s) => s.concept.id === selectedConceptId)) {
    const sel = safe.find((c) => c.id === selectedConceptId);
    if (sel) {
      keptScored.push({
        concept: sel,
        score: 99,
        side: "straddling",
        isAnchor: isAnchorConcept(sel),
        isSmt: isAlwaysVisibleSmt(sel),
        hasConfluence: false,
        isCrucialHtf: false,
      });
    }
  }

  // Sort hidden signals newest first for Signals log readability
  hiddenSignals.sort((a, b) => b.time - a.time);

  const visible = keptScored.map((s) => s.concept);

  return {
    visible,
    scored: keptScored,
    hiddenSignals,
    stats: {
      totalDetected: safe.length,
      visibleCount: visible.length,
      hiddenCount: Math.max(0, safe.length - visible.length),
      anchorCount: anchors.length,
      smtCount: smts.length,
      smtTotalDetected,
      smtFilteredToLogCount: hiddenSignals.length,
      aboveCount: keptAbove.length,
      belowCount: keptBelow.length,
    },
  };
}
