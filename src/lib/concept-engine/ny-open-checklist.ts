/* ------------------------------------------------------------------ */
/*  Tier 3 Step D: Guided NY 9:30 Open Checklist Evaluator             */
/*  Pure, deterministic, strictly zero-lookahead, config-driven.       */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  type ConceptEngineConfig,
  type KeyLevelRegistryEntry,
} from "./config";
import { toNyWallClock } from "./timezone";
import type {
  ConceptEngineSnapshot,
  ConceptObject,
  ConceptTimeframe,
  SmtSuiteResult,
} from "./types";
import { canonicalPairKey } from "./smt-feedback";

export type ChecklistStepStatus = "not_yet" | "waiting" | "met" | "failed";

export interface ChecklistStep {
  number: 1 | 2 | 3 | 4 | 5 | 6;
  title: string;
  status: ChecklistStepStatus;
  reason: string;
  details?: string[];
}

export interface SuggestedPartial {
  conceptId: string;
  label: string;
  price: number;
  rr: number;
}

export interface NyOpenTradePlan {
  recommendedSymbol: string;
  sweeperSymbol: string;
  direction: "bullish" | "bearish";
  entryPrice: number;
  limitZone: { label: string; low: number; high: number } | null;
  stopLoss: number;
  targetPrice: number;
  plannedRR: number;
  limitedRoom: boolean;
  partials: SuggestedPartial[];
  confirmingTime: number;
}

export interface NyOpenChecklistState {
  overallStatus: "pre_open" | "settling" | "scanning" | "setup_ready" | "no_valid_setup";
  grade: "A++" | "A" | "NONE";
  path: "htf_backed" | "key_level" | "none";
  direction: "bullish" | "bearish" | null;
  htfBias: "bullish" | "bearish" | "unclear";
  htfBiasConcepts: string[];
  htfConflictSummary: string | null;
  headline: string;
  noSetupReason: string | null;
  steps: ChecklistStep[];
  tradePlan: NyOpenTradePlan | null;
  pairedSymbol: string | null;
  /** Read-only reference to the primary SMT behind this checklist card for M5 display-only feedback. */
  primarySmtRef?: {
    conceptId: string;
    timeframe: ConceptTimeframe;
    pairKey: string;
    label: string;
    recencyScore?: number;
    proximityScore?: number;
  } | null;
}

export interface NyOpenChecklistInput {
  primarySymbol: string;
  peerSymbol: string | null;
  primarySnapshot: ConceptEngineSnapshot;
  peerSnapshot: ConceptEngineSnapshot | null;
  smtSuite: SmtSuiteResult;
  primary1mCandles: readonly CandleData[];
  peer1mCandles: readonly CandleData[];
  replayTime: number;
  tickSize: number;
  peerTickSize?: number;
}

const HTF_BIAS_TFS = new Set(["1D", "4h", "1h"]);

/** Compute HTF Bias from Daily / 4H / 1H liquidity, displacement/MSS, PD arrays, and HTF SMT. */
function evaluateHtfBias(
  concepts: readonly ConceptObject[],
  smtSuite: SmtSuiteResult,
  currentPrice: number,
): { bias: "bullish" | "bearish" | "unclear"; reasons: string[] } {
  let bullScore = 0;
  let bearScore = 0;
  const bullReasons: string[] = [];
  const bearReasons: string[] = [];

  // 1. Active HTF SMT (strongest directional signal when present)
  if (smtSuite.dominantHtfDirection && smtSuite.activeHtfSmts.length > 0) {
    const topSmt = smtSuite.activeHtfSmts[0];
    if (smtSuite.dominantHtfDirection === "bullish") {
      bullScore += 3;
      bullReasons.push(`${topSmt.label} (bullish)`);
    } else {
      bearScore += 3;
      bearReasons.push(`${topSmt.label} (bearish)`);
    }
  }

  // 2. Most recent HTF MSS (1D / 4H / 1H)
  const htfMss = concepts
    .filter((c) => c.type === "mss" && HTF_BIAS_TFS.has(c.timeframe))
    .sort((a, b) => b.confirmedAt - a.confirmedAt)
    .slice(0, 3);
  for (const m of htfMss) {
    const w = m.timeframe === "1D" ? 2.5 : m.timeframe === "4h" ? 2 : 1.25;
    if (m.direction === "bullish") {
      bullScore += w;
      bullReasons.push(m.label);
    } else if (m.direction === "bearish") {
      bearScore += w;
      bearReasons.push(m.label);
    }
  }

  // 3. Nearby active HTF PD arrays (BISI/SIBI, OB, Breaker, Daily Suspension Block)
  const htfPd = concepts
    .filter(
      (c) =>
        HTF_BIAS_TFS.has(c.timeframe) &&
        c.status !== "mitigated" &&
        c.status !== "swept" &&
        (c.type === "bisi" ||
          c.type === "sibi" ||
          c.type === "order_block" ||
          c.type === "breaker_block" ||
          c.type === "suspension_block"),
    )
    .sort((a, b) => b.priority - a.priority || b.startTime - a.startTime)
    .slice(0, 6);

  for (const pd of htfPd) {
    // Support below price = bullish sponsorship; resistance above price = bearish cap
    if (pd.direction === "bullish" && currentPrice >= pd.low) {
      bullScore += 1;
      bullReasons.push(pd.label);
    } else if (pd.direction === "bearish" && currentPrice <= pd.high) {
      bearScore += 1;
      bearReasons.push(pd.label);
    }
  }

  const dedup = (arr: string[]) => Array.from(new Set(arr)).slice(0, 4);

  if (bullScore >= bearScore + 1.5 && bullScore >= 2) {
    return { bias: "bullish", reasons: dedup(bullReasons) };
  }
  if (bearScore >= bullScore + 1.5 && bearScore >= 2) {
    return { bias: "bearish", reasons: dedup(bearReasons) };
  }
  return {
    bias: "unclear",
    reasons: dedup([...bullReasons.slice(0, 2), ...bearReasons.slice(0, 2)]),
  };
}

/** Check whether a concept matches a config-driven KeyLevelRegistryEntry. */
function matchesRegistryEntry(c: ConceptObject, entry: KeyLevelRegistryEntry): boolean {
  if (!entry.conceptTypes.includes(c.type)) return false;
  if (entry.requireQualified && c.qualified === false) return false;
  if (entry.excludeTimeframes?.includes(c.timeframe)) return false;
  if (c.status === "mitigated" || c.status === "expired") return false;
  return true;
}

/** Find any registered key level tapped by today's NY session price action (<= replayTime). */
function findTappedKeyLevel(
  concepts: readonly ConceptObject[],
  todaySessionBars: readonly CandleData[],
  atr: number,
  config: ConceptEngineConfig,
): { concept: ConceptObject; entry: KeyLevelRegistryEntry; tapTime: number } | null {
  if (todaySessionBars.length === 0) return null;
  const tol = Math.max(0, atr * config.nyOpen.keyLevelTouchAtrTolerance);

  // Match concepts against config-driven registry (zero hardcoded concept types)
  const registered: Array<{ concept: ConceptObject; entry: KeyLevelRegistryEntry }> = [];
  for (const c of concepts) {
    for (const entry of config.nyOpen.keyLevelRegistry) {
      if (matchesRegistryEntry(c, entry)) {
        registered.push({ concept: c, entry });
        break;
      }
    }
  }
  if (registered.length === 0) return null;

  // Prefer highest-priority tapped key level
  registered.sort((a, b) => b.concept.priority - a.concept.priority || b.concept.startTime - a.concept.startTime);

  for (const { concept, entry } of registered) {
    for (const b of todaySessionBars) {
      if (b.time < concept.confirmedAt) continue;
      const touched = b.low <= concept.high + tol && b.high >= concept.low - tol;
      if (touched) {
        return { concept, entry, tapTime: b.time };
      }
    }
  }
  return null;
}

/** Find nearby opposing PD arrays / liquidity pools for suggested partial targets. */
function findSuggestedPartials(
  concepts: readonly ConceptObject[],
  direction: "bullish" | "bearish",
  entryPrice: number,
  risk: number,
  maxTargetPrice: number,
): SuggestedPartial[] {
  if (risk <= 0) return [];
  const partials: SuggestedPartial[] = [];
  const seenPrices: number[] = [];

  const eligible = concepts.filter((c) => {
    if (c.status === "swept" || c.status === "mitigated" || c.status === "expired") return false;
    return (
      c.type === "pdh" ||
      c.type === "pdl" ||
      c.type === "pwh" ||
      c.type === "pwl" ||
      c.type === "ny_high" ||
      c.type === "ny_low" ||
      c.type === "session_high" ||
      c.type === "session_low" ||
      c.type === "eqh" ||
      c.type === "eql" ||
      c.type === "bsl" ||
      c.type === "ssl" ||
      c.type === "fpfvg" ||
      c.type === "rth_org_gap" ||
      c.type === "bisi" ||
      c.type === "sibi" ||
      c.type === "order_block" ||
      c.type === "breaker_block"
    );
  });

  const candidates = eligible
    .map((c) => {
      const price = direction === "bullish" ? c.low : c.high;
      const rr =
        direction === "bullish"
          ? (price - entryPrice) / risk
          : (entryPrice - price) / risk;
      return { concept: c, price, rr };
    })
    .filter((item) => {
      if (item.rr < 0.75) return false;
      if (direction === "bullish") return item.price <= maxTargetPrice * 1.001;
      return item.price >= maxTargetPrice * 0.999;
    })
    .sort((a, b) => a.rr - b.rr);

  for (const item of candidates) {
    // Space partials at least 0.6R apart so the list stays clean and actionable
    if (seenPrices.some((p) => Math.abs(p - item.price) < risk * 0.6)) continue;
    seenPrices.push(item.price);
    partials.push({
      conceptId: item.concept.id,
      label: item.concept.label,
      price: Number(item.price.toFixed(2)),
      rr: Number(item.rr.toFixed(1)),
    });
    if (partials.length >= 4) break;
  }

  return partials;
}

function tfShortLabel(tf: string): string {
  return tf === "1D" ? "1D" : tf === "1W" ? "1W" : tf.toUpperCase();
}

export function evaluateNyOpenChecklist(
  input: NyOpenChecklistInput,
  config: ConceptEngineConfig = DEFAULT_CONCEPT_ENGINE_CONFIG,
): NyOpenChecklistState {
  const {
    primarySymbol,
    peerSymbol,
    primarySnapshot,
    peerSnapshot,
    smtSuite,
    primary1mCandles,
    peer1mCandles,
    replayTime,
    tickSize,
    peerTickSize,
  } = input;

  // Defensive zero-lookahead slice
  const pBars = primary1mCandles.filter((b) => b.time <= replayTime);
  const cBars = peer1mCandles.filter((b) => b.time <= replayTime);
  const curBar = pBars[pBars.length - 1];
  const curPrice = curBar?.close ?? 0;

  // Compute simple 14-bar 1m ATR for key-level touch tolerance
  let atr = tickSize * 8;
  if (pBars.length >= 2) {
    const recent = pBars.slice(-14);
    const sum = recent.reduce((acc, b) => acc + (b.high - b.low), 0);
    atr = Math.max(tickSize * 4, sum / recent.length);
  }

  const et = toNyWallClock(replayTime);
  const minET = et.minutesOfDay;
  const openMin = config.nyOpen.openMinuteET;
  const firstEntryMin = config.nyOpen.firstEntryMinuteET;
  const endMin = config.nyOpen.windowEndMinuteET;

  // Today's NY session 1m bars (>= 09:30 ET on current ET date)
  const todaySessionBars = pBars.filter((b) => {
    const p = toNyWallClock(b.time);
    return p.dayKey === et.dayKey && p.minutesOfDay >= openMin;
  });

  // ------------------------------------------------------------------
  // Step 1: HTF Bias (Daily / 4H / 1H)
  // ------------------------------------------------------------------
  const { bias: htfBias, reasons: htfBiasConcepts } = evaluateHtfBias(
    primarySnapshot.concepts,
    smtSuite,
    curPrice,
  );
  const htfConflictSummary = smtSuite.conflict?.summary ?? null;

  const step1Status: ChecklistStepStatus =
    htfBias !== "unclear"
      ? "met"
      : minET >= endMin
        ? "failed"
        : "waiting";
  const step1Reason =
    htfBias !== "unclear"
      ? `${htfBias === "bullish" ? "Bullish" : "Bearish"} bias from ${htfBiasConcepts.join(", ") || "HTF structure"}.`
      : htfBiasConcepts.length > 0
        ? `Unclear — mixed HTF signals (${htfBiasConcepts.join(", ")}).`
        : "Unclear — no dominant Daily/4H/1H liquidity or displacement signal yet.";

  const step1: ChecklistStep = {
    number: 1,
    title: "HTF Bias (1D / 4H / 1H)",
    status: step1Status,
    reason: step1Reason,
    details: htfConflictSummary ? [htfConflictSummary] : undefined,
  };

  // ------------------------------------------------------------------
  // Step 2: 09:30 Open & Settle Window (09:30–09:33 ET)
  // ------------------------------------------------------------------
  let step2: ChecklistStep;
  if (minET < openMin) {
    const minsLeft = openMin - minET;
    step2 = {
      number: 2,
      title: "09:30 Open & Settle (09:30–09:33)",
      status: "not_yet",
      reason: `Pre-open — ${minsLeft}m until 09:30 ET open.`,
    };
  } else if (minET < firstEntryMin) {
    const settleLeft = firstEntryMin - minET;
    step2 = {
      number: 2,
      title: "09:30 Open & Settle (09:30–09:33)",
      status: "waiting",
      reason: `Settle window active — ${settleLeft}m left (first eligible candle 09:34 ET).`,
    };
  } else {
    step2 = {
      number: 2,
      title: "09:30 Open & Settle (09:30–09:33)",
      status: "met",
      reason: "09:30–09:33 ET settle window complete (09:34+ active).",
    };
  }

  // Find qualifying 1m SMTs formed today from 09:34 ET onwards (strictly confirmedAt <= replayTime)
  const today1mSmts = smtSuite.primaryConcepts
    .filter((c) => {
      if (c.timeframe !== "1m" || c.confirmedAt > replayTime) return false;
      const p = toNyWallClock(c.anchors?.t2 ?? c.endTime ?? c.startTime);
      return p.dayKey === et.dayKey && p.minutesOfDay >= firstEntryMin;
    })
    .sort((a, b) => b.confirmedAt - a.confirmedAt);

  const active1mSmt = today1mSmts[0] ?? null;

  // ------------------------------------------------------------------
  // Step 3: 09:34+ 1m Wick SMT Backed by HTF SMT (Grade A++)
  // ------------------------------------------------------------------
  let step3: ChecklistStep;
  let path: "htf_backed" | "key_level" | "none" = "none";
  let grade: "A++" | "A" | "NONE" = "NONE";
  let chosenSmt: ConceptObject | null = null;

  const conflictsWithHtfBias =
    active1mSmt !== null &&
    htfBias !== "unclear" &&
    htfBias !== active1mSmt.direction;

  const htfBackedMatch =
    active1mSmt !== null &&
    !conflictsWithHtfBias &&
    smtSuite.dominantHtfDirection === active1mSmt.direction &&
    smtSuite.alignedHtfScore >= config.smt.aPlusPlusMinScore;

  if (!peerSymbol) {
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "failed",
      reason: "Load a second correlated instrument (e.g. MES) to check ES vs NQ SMT.",
    };
  } else if (minET < firstEntryMin) {
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "not_yet",
      reason: "Waiting for 09:34 ET to scan 1m wick divergence.",
    };
  } else if (htfBackedMatch && active1mSmt) {
    path = "htf_backed";
    grade = "A++";
    chosenSmt = active1mSmt;
    const alignedTfs = smtSuite.activeHtfSmts
      .filter((c) => c.direction === active1mSmt.direction)
      .map((c) => `${tfShortLabel(c.timeframe)} (${(c.smtMeta?.totalScore ?? 0).toFixed(2)})`)
      .join(" + ");
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "met",
      reason: `Grade A++: 1m ${active1mSmt.direction} SMT backed by ${alignedTfs} (total ${smtSuite.alignedHtfScore.toFixed(2)}).`,
      details: [
        `${active1mSmt.smtMeta?.sweeperSymbol} swept ${active1mSmt.direction === "bearish" ? "high" : "low"}; ${active1mSmt.smtMeta?.nonSweeperSymbol} did not.`,
      ],
    };
  } else if (active1mSmt) {
    const whyNoHtf =
      smtSuite.dominantHtfDirection && smtSuite.dominantHtfDirection !== active1mSmt.direction
        ? `Winning HTF SMT is ${smtSuite.dominantHtfDirection} (conflicts with 1m ${active1mSmt.direction} SMT — cannot grade A++)`
        : conflictsWithHtfBias
          ? `HTF bias is ${htfBias} (conflicts with 1m ${active1mSmt.direction} SMT — cannot grade A++)`
          : "No recent aligned HTF SMT backing";
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "failed",
      reason: `${whyNoHtf} — evaluate Step 4 key-level fallback.`,
    };
  } else if (minET >= endMin) {
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "failed",
      reason: "No 1m wick SMT formed during 09:34–11:30 ET.",
    };
  } else {
    const htfNote = smtSuite.dominantHtfDirection
      ? ` (HTF SMT: ${smtSuite.dominantHtfDirection}, score ${smtSuite.alignedHtfScore.toFixed(2)})`
      : " (no active HTF SMT)";
    step3 = {
      number: 3,
      title: "1m SMT + HTF Backing (A++)",
      status: "waiting",
      reason: `Scanning 09:34+ candles for 1m wick SMT${htfNote}.`,
    };
  }

  // ------------------------------------------------------------------
  // Step 4: Key-Level Fallback Path (Registry-Driven)
  // ------------------------------------------------------------------
  let step4: ChecklistStep;
  const tappedKeyLevel = findTappedKeyLevel(
    primarySnapshot.concepts,
    todaySessionBars,
    atr,
    config,
  );

  const conflictsWithHtfSmt =
    active1mSmt !== null &&
    smtSuite.dominantHtfDirection !== null &&
    smtSuite.dominantHtfDirection !== active1mSmt.direction;

  if (path === "htf_backed") {
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "met",
      reason: "Bypassed — Grade A++ HTF-backed path already satisfied.",
    };
  } else if (!peerSymbol) {
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "failed",
      reason: "Second instrument required to confirm ES vs NQ SMT at key level.",
    };
  } else if (minET < firstEntryMin) {
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "not_yet",
      reason: "Active from 09:34 ET if no HTF SMT backing is present.",
    };
  } else if (active1mSmt && (conflictsWithHtfBias || conflictsWithHtfSmt)) {
    const htfDir = smtSuite.dominantHtfDirection ?? htfBias;
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "failed",
      reason: `Rejected — 1m ${active1mSmt.direction} SMT conflicts with ${htfDir} HTF direction.`,
    };
  } else if (tappedKeyLevel && active1mSmt && (active1mSmt.anchors?.t2 ?? active1mSmt.startTime) >= tappedKeyLevel.tapTime) {
    path = "key_level";
    grade = "A";
    chosenSmt = active1mSmt;
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "met",
      reason: `Grade A (no HTF SMT): price tapped ${tappedKeyLevel.concept.label} (${tappedKeyLevel.entry.label}), then 1m ${active1mSmt.direction} SMT confirmed.`,
    };
  } else if (minET >= endMin) {
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "failed",
      reason: tappedKeyLevel
        ? `Tapped ${tappedKeyLevel.concept.label}, but no confirming 1m SMT printed before 11:30 ET.`
        : "Price did not tap a registered key level with 1m SMT before 11:30 ET.",
    };
  } else if (tappedKeyLevel) {
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "waiting",
      reason: `Tapped ${tappedKeyLevel.concept.label} — waiting for 1m ES vs NQ wick divergence.`,
    };
  } else {
    const regNames = config.nyOpen.keyLevelRegistry.map((e) => e.label).slice(0, 4).join(", ");
    step4 = {
      number: 4,
      title: "Key-Level + SMT Fallback",
      status: "waiting",
      reason: `Waiting for price to reach a key level (${regNames}…).`,
    };
  }

  // ------------------------------------------------------------------
  // Step 5 & Step 6: Entry Zone, Stop, Partials & >= 5:1 R:R
  // ------------------------------------------------------------------
  let step5: ChecklistStep;
  let step6: ChecklistStep;
  let tradePlan: NyOpenTradePlan | null = null;
  let rrFailedReason: string | null = null;

  if (chosenSmt && chosenSmt.smtMeta && chosenSmt.anchors) {
    const dir = chosenSmt.direction === "bullish" ? "bullish" : "bearish";
    const nonSweeper = chosenSmt.smtMeta.nonSweeperSymbol;
    const sweeper = chosenSmt.smtMeta.sweeperSymbol;
    const usePeerForPlan = nonSweeper === peerSymbol && cBars.length > 0;
    const planBars = usePeerForPlan ? cBars : pBars;
    const planConcepts = usePeerForPlan && peerSnapshot ? peerSnapshot.concepts : primarySnapshot.concepts;
    const planTick = usePeerForPlan ? (peerTickSize ?? tickSize) : tickSize;

    const confirmBarTime = usePeerForPlan
      ? (chosenSmt.anchors.corrT2 ?? chosenSmt.anchors.t2)
      : chosenSmt.anchors.t2;
    const confirmBar = planBars.find((b) => b.time === confirmBarTime) ?? planBars[planBars.length - 1];
    const entryPrice = confirmBar?.close ?? curPrice;
    const wickExtreme = usePeerForPlan
      ? (chosenSmt.anchors.corrP2 ?? (dir === "bullish" ? (confirmBar?.low ?? entryPrice) : (confirmBar?.high ?? entryPrice)))
      : chosenSmt.anchors.p2;

    const buffer = planTick * config.nyOpen.stopBufferTicks;
    const stopLoss =
      dir === "bullish"
        ? Number((Math.min(wickExtreme, confirmBar?.low ?? wickExtreme) - buffer).toFixed(2))
        : Number((Math.max(wickExtreme, confirmBar?.high ?? wickExtreme) + buffer).toFixed(2));

    const risk = Math.max(planTick * 4, Math.abs(entryPrice - stopLoss));

    // Look for a 1m FVG or OB formed around the divergence as a limit entry option
    const limitConcept = planConcepts
      .filter(
        (c) =>
          c.timeframe === "1m" &&
          c.direction === dir &&
          (c.type === "bisi" || c.type === "sibi" || c.type === "fpfvg" || c.type === "order_block") &&
          c.confirmedAt <= replayTime &&
          c.startTime >= confirmBarTime - 600,
      )
      .sort((a, b) => b.confirmedAt - a.confirmedAt)[0];

    const limitZone = limitConcept
      ? { label: limitConcept.label, low: Number(limitConcept.low.toFixed(2)), high: Number(limitConcept.high.toFixed(2)) }
      : null;

    // Opposing external liquidity target (config-driven intraday cap, or uncapped when null)
    const minTarget =
      dir === "bullish"
        ? entryPrice + risk * config.nyOpen.minRiskReward
        : entryPrice - risk * config.nyOpen.minRiskReward;

    const maxTargetRR = config.nyOpen.maxIntradayTargetRR;
    const opposingRRs = planConcepts
      .filter(
        (c) =>
          c.status !== "swept" &&
          c.status !== "mitigated" &&
          (c.type === "pdh" ||
            c.type === "pdl" ||
            c.type === "pwh" ||
            c.type === "pwl" ||
            c.type === "ny_high" ||
            c.type === "ny_low" ||
            c.type === "session_high" ||
            c.type === "session_low" ||
            c.type === "eqh" ||
            c.type === "eql"),
      )
      .map((c) => {
        const price = dir === "bullish" ? c.high : c.low;
        const rr = (dir === "bullish" ? price - entryPrice : entryPrice - price) / risk;
        return { price, rr };
      })
      .filter((item) => item.rr > 0.5 && (maxTargetRR === null || item.rr <= maxTargetRR))
      .sort((a, b) => a.rr - b.rr);

    const qualifyingTarget = opposingRRs.find((item) => item.rr >= config.nyOpen.minRiskReward);
    let targetPrice: number;
    let plannedRR: number;
    if (qualifyingTarget) {
      targetPrice = Number(qualifyingTarget.price.toFixed(2));
      plannedRR = Number(qualifyingTarget.rr.toFixed(1));
    } else if (opposingRRs.length > 0) {
      // Nearest realistic opposing liquidity exists, but all pools within cap are below minRiskReward
      const farthest = opposingRRs[opposingRRs.length - 1];
      targetPrice = Number(farthest.price.toFixed(2));
      plannedRR = Number(farthest.rr.toFixed(1));
    } else {
      // Open air beyond cap — project the model minimum 5R target
      targetPrice = Number(minTarget.toFixed(2));
      plannedRR = config.nyOpen.minRiskReward;
    }

    const limitedRoom =
      plannedRR < config.nyOpen.minRiskReward &&
      plannedRR >= config.nyOpen.limitedRoomMinRR;

    const partials = findSuggestedPartials(
      planConcepts,
      dir,
      entryPrice,
      risk,
      dir === "bullish" ? Math.max(targetPrice, minTarget) : Math.min(targetPrice, minTarget),
    );

    tradePlan = {
      recommendedSymbol: nonSweeper,
      sweeperSymbol: sweeper,
      direction: dir,
      entryPrice: Number(entryPrice.toFixed(2)),
      limitZone,
      stopLoss,
      targetPrice,
      plannedRR,
      limitedRoom,
      partials,
      confirmingTime: confirmBarTime,
    };

    step5 = {
      number: 5,
      title: "Entry Zone (Non-Sweeping Side)",
      status: "met",
      reason: `${dir === "bullish" ? "Long" : "Short"} ${nonSweeper} (did not sweep) on close @ ${entryPrice.toFixed(2)}${limitZone ? ` · Limit at ${limitZone.label} (${limitZone.low}–${limitZone.high})` : ""}.`,
    };

    if (plannedRR >= config.nyOpen.minRiskReward) {
      step6 = {
        number: 6,
        title: `Stop, Partials & ≥${config.nyOpen.minRiskReward}R Target`,
        status: "met",
        reason: `Stop ${stopLoss.toFixed(2)} · Target ${targetPrice.toFixed(2)} (${plannedRR.toFixed(1)}R) · ${partials.length} suggested partial${partials.length === 1 ? "" : "s"}.`,
        details: partials.map((p) => `${p.label} @ ${p.price.toFixed(2)} (${p.rr.toFixed(1)}R)`),
      };
    } else if (limitedRoom) {
      step6 = {
        number: 6,
        title: `Stop, Partials & ≥${config.nyOpen.minRiskReward}R Target`,
        status: "met",
        reason: `Met with limited room (${plannedRR.toFixed(1)}R) — Stop ${stopLoss.toFixed(2)} · Target ${targetPrice.toFixed(2)}, scale partials at nearer liquidity (Month 02 Lec 03).`,
        details: partials.map((p) => `${p.label} @ ${p.price.toFixed(2)} (${p.rr.toFixed(1)}R)`),
      };
    } else {
      rrFailedReason = `Planned R:R to opposing liquidity is ${plannedRR.toFixed(1)}R, below the ${config.nyOpen.limitedRoomMinRR}R minimum room threshold.`;
      step6 = {
        number: 6,
        title: `Stop, Partials & ≥${config.nyOpen.minRiskReward}R Target`,
        status: "failed",
        reason: rrFailedReason,
      };
    }
  } else {
    const failed = minET >= endMin || !peerSymbol;
    step5 = {
      number: 5,
      title: "Entry Zone (Non-Sweeping Side)",
      status: failed ? "failed" : "not_yet",
      reason: failed
        ? "No qualifying SMT divergence to define an entry."
        : "Waiting for Step 3 or Step 4 SMT confirmation.",
    };
    step6 = {
      number: 6,
      title: `Stop, Partials & ≥${config.nyOpen.minRiskReward}R Target`,
      status: failed ? "failed" : "not_yet",
      reason: failed
        ? "No valid trade plan for this session."
        : `Requires stop beyond wick and ≥${config.nyOpen.minRiskReward}:1 R:R.`,
    };
  }

  // ------------------------------------------------------------------
  // Overall Status & Explicit "No Valid Setup" Lesson State
  // ------------------------------------------------------------------
  let overallStatus: NyOpenChecklistState["overallStatus"];
  let headline: string;
  let noSetupReason: string | null = null;
  const direction = tradePlan?.direction ?? null;

  if (!peerSymbol) {
    overallStatus = "no_valid_setup";
    grade = "NONE";
    headline = "No valid setup";
    noSetupReason = "Only one instrument is loaded — load a correlated pair (e.g. MNQ + MES) to evaluate SMT.";
  } else if (minET < openMin) {
    overallStatus = "pre_open";
    headline = `Pre-Open (${openMin - minET}m to 09:30 ET)`;
  } else if (minET < firstEntryMin) {
    overallStatus = "settling";
    headline = `Settle Window (${firstEntryMin - minET}m left)`;
  } else if (tradePlan && step6.status === "met") {
    overallStatus = "setup_ready";
    headline =
      grade === "A++"
        ? `A++ ${tradePlan.direction === "bullish" ? "Bullish" : "Bearish"} Setup (${tradePlan.recommendedSymbol})`
        : `Grade ${grade} Key-Level ${tradePlan.direction === "bullish" ? "Bullish" : "Bearish"} (${tradePlan.recommendedSymbol})`;
  } else if (rrFailedReason) {
    overallStatus = "no_valid_setup";
    grade = "NONE";
    headline = "No valid setup";
    noSetupReason = rrFailedReason;
  } else if (minET >= endMin) {
    overallStatus = "no_valid_setup";
    grade = "NONE";
    headline = "No valid setup";
    noSetupReason =
      active1mSmt
        ? "1m SMT printed without HTF backing or a prior registered key-level tap."
        : "NY AM window (09:34–11:30 ET) closed without a qualifying ES vs NQ divergence.";
  } else {
    overallStatus = "scanning";
    headline = "Scanning NY Open (09:34+ ET)";
  }

  const primarySmt = chosenSmt ?? active1mSmt ?? smtSuite.activeHtfSmts[0] ?? null;
  const primarySmtRef = primarySmt
    ? {
        conceptId: primarySmt.id,
        timeframe: primarySmt.timeframe,
        pairKey: canonicalPairKey(primarySmt.symbol, primarySmt.correlatedSymbol ?? peerSymbol),
        label: primarySmt.label,
        recencyScore: primarySmt.smtMeta?.recencyScore,
        proximityScore: primarySmt.smtMeta?.proximityScore,
      }
    : null;

  return {
    overallStatus,
    grade,
    path,
    direction,
    htfBias,
    htfBiasConcepts,
    htfConflictSummary,
    headline,
    noSetupReason,
    steps: [step1, step2, step3, step4, step5, step6],
    tradePlan,
    pairedSymbol: peerSymbol,
    primarySmtRef,
  };
}
