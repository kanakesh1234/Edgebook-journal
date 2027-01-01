/* ------------------------------------------------------------------ */
/*  Stable Concept ID — Deterministic Identity Across Replay & Views  */
/*                                                                    */
/*  Derived STRICTLY from:                                            */
/*    symbol + type + timeframe + anchorTime + direction              */
/*    (+ semantic discriminator when session/lookback shares anchor)  */
/*                                                                    */
/*  NEVER depends on:                                                 */
/*    - list position / array index                                   */
/*    - density mode (Minimal / Normal / Full)                        */
/*    - Clean / Show all toggle                                       */
/*    - replay speed or current replayTime                            */
/*    - chart timeframe view                                          */
/*    - mutable geometry (e.g. partial FVG fill or endTime extension) */
/* ------------------------------------------------------------------ */

import type { ConceptObject } from "./types";

const SESSION_DISCRIMINATORS: ReadonlyArray<readonly [RegExp, string]> = [
  [/\basia\b/i, "asia"],
  [/\blondon\b/i, "london"],
  [/\bny\b/i, "ny"],
];

const LOOKBACK_DISCRIMINATOR = /\b(20|40|60)D\b/i;

function extractDiscriminator(c: ConceptObject): string {
  if (c.type === "session_high" || c.type === "session_low") {
    for (const [re, tag] of SESSION_DISCRIMINATORS) {
      if (re.test(c.label)) return tag;
    }
  }
  if (c.type === "lookback_high" || c.type === "lookback_low") {
    const m = LOOKBACK_DISCRIMINATOR.exec(c.label);
    if (m) return `${m[1]}d`;
  }
  return "";
}

/**
 * Returns a deterministic, stable concept ID that survives reload,
 * rewind/forward, density changes, Clean/All toggles, and partial fills.
 */
export function getStableConceptId(c: ConceptObject): string {
  const sym = (c.symbol || "").trim().toUpperCase();
  const anchorTime =
    c.type === "smt_divergence" && c.anchors
      ? Math.round(c.anchors.t1)
      : Math.round(c.startTime);
  const disc = extractDiscriminator(c);
  return disc
    ? `cid:${sym}:${c.type}:${c.timeframe}:${anchorTime}:${c.direction}:${disc}`
    : `cid:${sym}:${c.type}:${c.timeframe}:${anchorTime}:${c.direction}`;
}
