/* ------------------------------------------------------------------ */
/*  Concept Engine — Zero-Lookahead Plain-Language Reaction Notes      */
/*  Emits ReactionEvents strictly at the exact candle where price      */
/*  reacts to a confirmed concept (r.time <= replayTime).              */
/* ------------------------------------------------------------------ */

import type { CandleData } from "@/lib/backtesting/data/types";
import type { ConceptObject, ConceptType, ReactionEvent } from "./types";

const HIGH_LIQUIDITY_TYPES = new Set<ConceptType>([
  "pdh",
  "pwh",
  "ny_high",
  "session_high",
  "eqh",
  "bsl",
]);

const LOW_LIQUIDITY_TYPES = new Set<ConceptType>([
  "pdl",
  "pwl",
  "ny_low",
  "session_low",
  "eql",
  "ssl",
]);

function humanizeDetectorReaction(r: ReactionEvent, concept: ConceptObject | undefined): ReactionEvent {
  if (!concept) return r;
  const lbl = concept.label;

  if (r.kind === "ce_respect") {
    if (concept.type === "fpfvg" || concept.type === "bisi" || concept.type === "sibi" || concept.type === "ifvg") {
      return {
        ...r,
        headline: `${lbl} CE tap — price reversed`,
      };
    }
    if (concept.type === "suspension_block") {
      return {
        ...r,
        headline: `Tapped ${lbl} 50% — held`,
      };
    }
  }

  if (r.kind === "mt_respect") {
    return {
      ...r,
      headline: `Tapped ${lbl} MT — rejected`,
    };
  }

  return r;
}

/**
 * Synthesize plain-language chart-anchored ReactionEvents across all confirmed
 * Tier 1 + Trimmed Tier 2 concepts.
 *
 * Zero-lookahead guarantee:
 *  - Only inspects candles with `c.time <= replayTime` and `c.time > concept.confirmedAt`.
 *  - Every emitted reaction has `r.time <= replayTime`.
 */
export function synthesizeReactionNotes(
  symbol: string,
  concepts: readonly ConceptObject[],
  candles1m: readonly CandleData[],
  replayTime: number,
  detectorReactions: readonly ReactionEvent[],
): ReactionEvent[] {
  const byConceptId = new Map<string, ConceptObject>();
  for (const c of concepts) byConceptId.set(c.id, c);

  const out: ReactionEvent[] = [];
  const seenKey = new Set<string>();

  const pushUnique = (r: ReactionEvent) => {
    if (r.time > replayTime) return;
    const key = `${r.conceptId}:${r.kind}`;
    if (seenKey.has(key)) return;
    seenKey.add(key);
    out.push(r);
  };

  // 1. Upgrade existing detector reactions (FVG CE, OB MT, Suspension Block 50% / invalidation)
  for (const r of detectorReactions) {
    if (r.time > replayTime) continue;
    pushUnique(humanizeDetectorReaction(r, byConceptId.get(r.conceptId)));
  }

  if (candles1m.length === 0) {
    return out.sort((a, b) => a.time - b.time);
  }

  // Filter 1m bars defensively to replayTime
  let endIdx = candles1m.length;
  while (endIdx > 0 && candles1m[endIdx - 1].time > replayTime) endIdx--;
  const bars = endIdx === candles1m.length ? candles1m : candles1m.slice(0, endIdx);
  if (bars.length === 0) return out.sort((a, b) => a.time - b.time);

  // Binary search helper for first bar strictly after `t`
  const firstBarAfter = (t: number): number => {
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (bars[mid].time <= t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  // 2. Synthesize Liquidity Sweep & Reversal notes + Breaker/RTH ORG/Daily Suspension taps + HTF/FPFVG IFVG flips
  for (const c of concepts) {
    if (c.confirmedAt > replayTime) continue;

    // 2a. Buy-side liquidity sweep + rejection close back below
    if (HIGH_LIQUIDITY_TYPES.has(c.type)) {
      const level = c.high;
      const start = firstBarAfter(c.confirmedAt);
      for (let i = start; i < bars.length; i++) {
        const b = bars[i];
        if (b.high > level && b.close < level) {
          pushUnique({
            id: `${c.id}:sweep_reject:${b.time}`,
            conceptId: c.id,
            symbol,
            time: b.time,
            price: b.high,
            kind: "sweep_reject",
            headline: `Swept ${c.label} — reversed lower`,
            detail: `Wick ran buy-side liquidity above ${c.label} (${level.toFixed(2)}) and closed back below (${b.close.toFixed(2)}).`,
            confluenceIds: [c.id],
          });
          break;
        }
        // If body closed cleanly above, it broke rather than sweep-rejected
        if (b.close > level) break;
      }
      continue;
    }

    // 2b. Sell-side liquidity sweep + rejection close back above
    if (LOW_LIQUIDITY_TYPES.has(c.type)) {
      const level = c.low;
      const start = firstBarAfter(c.confirmedAt);
      for (let i = start; i < bars.length; i++) {
        const b = bars[i];
        if (b.low < level && b.close > level) {
          pushUnique({
            id: `${c.id}:sweep_reject:${b.time}`,
            conceptId: c.id,
            symbol,
            time: b.time,
            price: b.low,
            kind: "sweep_reject",
            headline: `Swept ${c.label} — reversed higher`,
            detail: `Wick ran sell-side liquidity below ${c.label} (${level.toFixed(2)}) and closed back above (${b.close.toFixed(2)}).`,
            confluenceIds: [c.id],
          });
          break;
        }
        if (b.close < level) break;
      }
      continue;
    }

    // 2b-bis. Breaker Block retest & hold (highest-precedence PD array reaction)
    if (c.type === "breaker_block" && c.status !== "mitigated") {
      const start = firstBarAfter(c.confirmedAt);
      for (let i = start; i < bars.length; i++) {
        const b = bars[i];
        const enters = b.low <= c.high && b.high >= c.low;
        const holds = c.direction === "bullish" ? b.close >= c.low : b.close <= c.high;
        if (enters && holds) {
          pushUnique({
            id: `${c.id}:tap:${b.time}`,
            conceptId: c.id,
            symbol,
            time: b.time,
            price: c.direction === "bullish" ? Math.max(b.low, c.low) : Math.min(b.high, c.high),
            kind: "tap",
            headline: `Tapped ${c.label} — held`,
            detail: `Price returned into ${c.label} (${c.low.toFixed(2)}–${c.high.toFixed(2)}) and respected the zone.`,
            confluenceIds: [c.id],
          });
          break;
        }
        if (c.direction === "bullish" ? b.close < c.low : b.close > c.high) break;
      }
      continue;
    }

    // 2c. RTH ORG Gap 50% CE tap
    if (c.type === "rth_org_gap" && c.midpoint !== undefined) {
      const ce = c.midpoint;
      const start = firstBarAfter(c.confirmedAt);
      for (let i = start; i < bars.length; i++) {
        const b = bars[i];
        if (b.low <= ce && b.high >= ce) {
          pushUnique({
            id: `${c.id}:ce_respect:${b.time}`,
            conceptId: c.id,
            symbol,
            time: b.time,
            price: ce,
            kind: "ce_respect",
            headline: `Tapped ${c.label} 50% CE`,
            detail: `Price reached the 50% Consequent Encroachment (${ce.toFixed(2)}) of the ${c.label}.`,
            confluenceIds: [c.id],
          });
          break;
        }
      }
      continue;
    }

    // 2c-bis. Carried-forward Daily Suspension Block intraday 50% midpoint tap
    if (c.type === "suspension_block" && c.timeframe === "1D" && c.midpoint !== undefined) {
      const mid = c.midpoint;
      const start = firstBarAfter(c.confirmedAt);
      for (let i = start; i < bars.length; i++) {
        const b = bars[i];
        if (b.low <= mid && b.high >= mid) {
          pushUnique({
            id: `${c.id}:ce_respect:${b.time}`,
            conceptId: c.id,
            symbol,
            time: b.time,
            price: mid,
            kind: "ce_respect",
            headline: `Tapped ${c.label} 50% — held`,
            detail: `Intraday price tapped the 50% midpoint (${mid.toFixed(2)}) of the carried-forward ${c.label}.`,
            confluenceIds: [c.id],
          });
          break;
        }
      }
      continue;
    }

    // 2d. IFVG inversion moment (skip noisy regular 1m IFVGs; keep FPFVG IFVGs and 5m+ HTF IFVGs)
    if (c.type === "ifvg" && c.confirmedAt <= replayTime) {
      const isFpfvgFlip = c.label.includes("FPFVG");
      if (c.timeframe === "1m" && !isFpfvgFlip) continue;
      const flipDir = c.direction === "bullish" ? "support" : "resistance";
      pushUnique({
        id: `${c.id}:inversion:${c.confirmedAt}`,
        conceptId: c.id,
        symbol,
        time: c.confirmedAt,
        price: c.midpoint ?? (c.high + c.low) / 2,
        kind: "inversion",
        headline: `Closed through — ${c.label} (${flipDir})`,
        detail: `A candle body closed through the distal edge, inverting the FVG into ${c.label}.`,
        confluenceIds: [c.id],
      });
    }
  }

  return out.sort((a, b) => a.time - b.time);
}
