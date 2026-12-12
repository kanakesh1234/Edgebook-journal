/* ------------------------------------------------------------------ */
/*  Mentor Knowledge Base — Click-to-Learn Explanations & Citations    */
/*  Grounded in the user's 14 ICT mentor courses + confirmed rules.    */
/* ------------------------------------------------------------------ */

import type { ConceptObject, ConceptType } from "./types";

export interface ConceptLesson {
  title: string;
  summary: string;
  howToRead: string;
  lectureRef: string;
}

const LESSONS: Partial<Record<ConceptType, ConceptLesson>> = {
  fpfvg: {
    title: "First Presented Fair Value Gap (FPFVG)",
    summary:
      "The first 1-minute Fair Value Gap that forms after the 09:30 ET equity open. It acts as an intraday and multi-day institutional magnet and pivot.",
    howToRead:
      "Qualified FPFVGs sweep nearby 1m liquidity during displacement; unqualified ones stay faded. Carry it forward until a candle body closes through its distal edge, flipping it to an IFVG.",
    lectureRef: "2024–2025 Mentorship · NY 9:30 Open FPFVG",
  },
  bisi: {
    title: "Buyside Imbalance Sellside Inefficiency (BISI)",
    summary:
      "A 3-candle bullish Fair Value Gap where candle 3's low stays above candle 1's high, leaving an area of rapid buy-side delivery that price often rebalances.",
    howToRead:
      "Watch the 50% Consequent Encroachment (CE) for institutional support. It stays active until a candle body closes below its distal low, flipping it to a bearish IFVG.",
    lectureRef: "Core Content Month 4 · Fair Value Gaps (BISI)",
  },
  sibi: {
    title: "Sellside Imbalance Buyside Inefficiency (SIBI)",
    summary:
      "A 3-candle bearish Fair Value Gap where candle 3's high stays below candle 1's low, marking aggressive sell-side delivery.",
    howToRead:
      "Watch the 50% Consequent Encroachment (CE) for resistance on retracements. A body close above its distal high flips it into a bullish IFVG.",
    lectureRef: "Core Content Month 4 · Fair Value Gaps (SIBI)",
  },
  ifvg: {
    title: "Inversion Fair Value Gap (IFVG)",
    summary:
      "A former BISI or SIBI whose distal edge was closed through by a candle body, flipping its polarity from support to resistance (or vice versa).",
    howToRead:
      "When price returns to an inverted gap, look for quick rejection in the new direction — especially after a liquidity sweep.",
    lectureRef: "2022–2023 Mentorship · Inversion FVG",
  },
  order_block: {
    title: "Order Block (OB)",
    summary:
      "The last opposing candle (or consecutive run of opposing candles) immediately before a displacement move and Market Structure Shift (MSS).",
    howToRead:
      "Box runs from body open to wick extreme, with Mean Threshold (MT) at 50% of the body. Institutional sponsorship should hold the open or MT without bodies closing through.",
    lectureRef: "Core Content Month 4 · Order Blocks & Mean Threshold",
  },
  breaker_block: {
    title: "Breaker Block",
    summary:
      "A failed swing's opposing candle(s) after a stop run and displacement MSS. Holds top PD-array precedence because trapped traders fuel the reversal.",
    howToRead:
      "Expect price to retrace into the Breaker and accelerate away in the new direction. Pairs powerfully with an overlapping FVG (Unicorn).",
    lectureRef: "Core Content Month 4 · Breaker Blocks",
  },
  mitigation_block: {
    title: "Mitigation Block",
    summary:
      "Similar to a Breaker, formed when price fails to make a new extreme (no stop run) and breaks structure in the opposite direction.",
    howToRead:
      "Smart money returns to mitigate underwater entries at the failed swing before continuing the shift.",
    lectureRef: "Core Content Month 4 · Mitigation Blocks",
  },
  suspension_block: {
    title: "Daily Suspension Block",
    summary:
      "A Daily candle (or small Daily cluster) suspended between a price gap/void below it and a price gap/void above it, carried forward onto lower timeframes.",
    howToRead:
      "Detected on the Daily chart only (intraday void-candle-void patterns are filtered out as noise). Watch intraday reactions at its high, low, and 50% midpoint; invalidated when a completed Daily candle body closes fully through.",
    lectureRef: "Mentor Rule · Daily Suspension Block (Void-Bounded Candle)",
  },
  volume_imbalance: {
    title: "Volume Imbalance (VI)",
    summary:
      "An unfilled gap between adjacent candle bodies (close to next open) where wicks may overlap, signaling urgent institutional repricing.",
    howToRead:
      "Often acts as a precision sensitivity level or forms the lower/upper boundary of a Suspension Block.",
    lectureRef: "Core Content Month 4 · Volume Imbalance",
  },
  liquidity_void: {
    title: "Liquidity Void",
    summary:
      "A rapid, one-sided multi-candle displacement leaving an unfilled pocket of price action that the algorithm frequently returns to rebalance.",
    howToRead:
      "Price tends to re-enter the void toward its 50% midpoint or fill it completely before resuming the higher-timeframe draw.",
    lectureRef: "Core Content Month 4 · Liquidity Voids",
  },
  rth_org_gap: {
    title: "RTH Opening Range Gap (ORG)",
    summary:
      "The overnight price gap between the previous day's 16:00 ET RTH close and today's 09:30 ET RTH open, including its 50% CE.",
    howToRead:
      "Major NY session magnet. Watch whether price fills the gap, rejects its 50% CE, or uses it as a launchpad after 09:34 ET.",
    lectureRef: "2023–2024 Index Futures · New Day / RTH Opening Gap",
  },
  pdh: {
    title: "Previous Day High (PDH)",
    summary: "The highest price of the prior trading day — a primary external buy-side liquidity pool.",
    howToRead: "Watch for a sweep above PDH followed by a quick close back below (turtle soup / reversal) or displacement continuation.",
    lectureRef: "Core Content Month 2 & 8 · Daily Liquidity Pools",
  },
  pdl: {
    title: "Previous Day Low (PDL)",
    summary: "The lowest price of the prior trading day — a primary external sell-side liquidity pool.",
    howToRead: "Watch for a sweep below PDL and sharp reclaim as a classic NY session manipulation leg.",
    lectureRef: "Core Content Month 2 & 8 · Daily Liquidity Pools",
  },
  pwh: {
    title: "Previous Week High (PWH)",
    summary: "The highest price of the prior trading week — major higher-timeframe buy-side liquidity.",
    howToRead: "Strong weekly draw on liquidity; sweeps here often trigger multi-session reversals.",
    lectureRef: "Core Content Month 5 · Weekly Profiles & Liquidity",
  },
  pwl: {
    title: "Previous Week Low (PWL)",
    summary: "The lowest price of the prior trading week — major higher-timeframe sell-side liquidity.",
    howToRead: "Strong weekly draw on liquidity; sweeps here often anchor weekly lows.",
    lectureRef: "Core Content Month 5 · Weekly Profiles & Liquidity",
  },
  pdc: {
    title: "Previous Day Close (16:00 ET)",
    summary: "The official 16:00 ET RTH closing price of the prior trading day.",
    howToRead: "Forms one boundary of the RTH ORG gap and serves as a clean intraday reference pivot.",
    lectureRef: "Month 10 Index Futures · RTH Close Reference",
  },
  ny_high: {
    title: "NY Session High (09:30–16:00 ET)",
    summary: "The highest price printed during the prior New York RTH session.",
    howToRead: "Key intraday buy-side liquidity pool for the next NY open model.",
    lectureRef: "Month 10 Index Futures · NY Session Range",
  },
  ny_low: {
    title: "NY Session Low (09:30–16:00 ET)",
    summary: "The lowest price printed during the prior New York RTH session.",
    howToRead: "Key intraday sell-side liquidity pool for the next NY open model.",
    lectureRef: "Month 10 Index Futures · NY Session Range",
  },
  session_high: {
    title: "Session High (Asia / London)",
    summary: "The high of the Asia or London session resting as intraday buy-side liquidity.",
    howToRead: "NY AM frequently sweeps London or Asia highs before delivering the true intraday expansion.",
    lectureRef: "Core Content Month 8 · Session Liquidity & Judas Swing",
  },
  session_low: {
    title: "Session Low (Asia / London)",
    summary: "The low of the Asia or London session resting as intraday sell-side liquidity.",
    howToRead: "NY AM frequently sweeps London or Asia lows before reversing higher.",
    lectureRef: "Core Content Month 8 · Session Liquidity & Judas Swing",
  },
  midnight_open: {
    title: "NY Midnight Open (00:00 ET)",
    summary: "The 00:00 ET opening price — ICT's Power of 3 (Accumulation, Manipulation, Distribution) divider.",
    howToRead: "In bullish days, look for buys below Midnight Open (discount manipulation); in bearish days, look for sells above it.",
    lectureRef: "Core Content Month 8 · Power of 3 & True Day Open",
  },
  bsl: {
    title: "Buy-Side Liquidity (BSL)",
    summary: "Resting buy stops sitting above a confirmed swing high.",
    howToRead: "Smart money drives price above swing highs to pair buy stops with institutional sell orders.",
    lectureRef: "Core Content Month 2 · Internal & External Liquidity",
  },
  ssl: {
    title: "Sell-Side Liquidity (SSL)",
    summary: "Resting sell stops sitting below a confirmed swing low.",
    howToRead: "Smart money drives price below swing lows to accumulate long positions against retail stops.",
    lectureRef: "Core Content Month 2 · Internal & External Liquidity",
  },
  eqh: {
    title: "Equal Highs (EQH)",
    summary: "Two or more swing highs clustered tightly together, concentrating a dense pool of buy-side stops.",
    howToRead: "Treated as engineered liquidity (not 'strong resistance') — high-probability draw for a sweep.",
    lectureRef: "Core Content Month 2 · Engineered Liquidity (EQH/EQL)",
  },
  eql: {
    title: "Equal Lows (EQL)",
    summary: "Two or more swing lows clustered tightly together, concentrating a dense pool of sell-side stops.",
    howToRead: "Treated as engineered liquidity (not 'strong support') — high-probability draw for a sweep.",
    lectureRef: "Core Content Month 2 · Engineered Liquidity (EQH/EQL)",
  },
  mss: {
    title: "Market Structure Shift (MSS)",
    summary: "An energetic displacement candle closing through a prior opposing swing, signaling a change in delivery.",
    howToRead: "Wait for displacement (strong body) rather than a weak wick poke; look for an FVG or OB left behind in the shift leg.",
    lectureRef: "2022 Mentorship · Market Structure Shift",
  },
  ith: {
    title: "Intermediate-Term High (ITH)",
    summary: "A swing high flanked by lower short-term highs on both sides — a key structural reference.",
    howToRead: "In a bearish trend, ITHs should remain unbroken; a break signals higher-timeframe shift.",
    lectureRef: "Core Content Month 1 · Market Structure (STH/ITH/LTH)",
  },
  itl: {
    title: "Intermediate-Term Low (ITL)",
    summary: "A swing low flanked by higher short-term lows on both sides — a key structural reference.",
    howToRead: "In a bullish trend, ITLs should remain unbroken; a break signals higher-timeframe shift.",
    lectureRef: "Core Content Month 1 · Market Structure (STL/ITL/LTL)",
  },
  dealing_range: {
    title: "Dealing Range (Premium / Discount)",
    summary: "The active range between the anchor swing high and low, split at 50% Equilibrium.",
    howToRead: "Favor longs in Discount (below 50%, especially 62–79% OTE) and shorts in Premium (above 50%).",
    lectureRef: "Core Content Month 1 & 4 · Premium/Discount & OTE",
  },
  ny_open_930: {
    title: "NY 09:30 ET Equity Open",
    summary: "The cash equities open where index futures inject opening volatility and liquidity sweeps.",
    howToRead: "Avoid chasing the 09:30–09:33 impulse; let the settle window pass before grading entries at 09:34+.",
    lectureRef: "Month 10 Index Futures · NY 09:30 Open",
  },
  settle_window: {
    title: "09:30–09:33 ET Settle Window",
    summary: "The opening 3-minute volatility window where opening imbalances and stop runs print.",
    howToRead: "Observe which liquidity pool gets swept and where the FPFVG prints; the first eligible entry candle is 09:34 ET.",
    lectureRef: "Mentor Rule · NY 9:30 Open Settle Window",
  },
  opening_range: {
    title: "NY Opening Range (09:30–10:30 ET)",
    summary: "The first hour of NY RTH trading, establishing the morning's high/low framework.",
    howToRead: "Tracks the evolving high and low without lookahead; expansions out of the OR often define the AM trend.",
    lectureRef: "Month 10 Index Futures · NY Opening Range",
  },
  session_am: {
    title: "NY AM Session (09:30–12:00 ET)",
    summary: "Primary morning index futures expansion window.",
    howToRead: "Highest probability window for the NY 9:30 Open Model and morning liquidity draws.",
    lectureRef: "Month 10 Index Futures · AM / Lunch / PM Clocks",
  },
  session_lunch: {
    title: "NY Lunch (12:00–13:30 ET)",
    summary: "Midday consolidation and stop-hunt window before the afternoon session.",
    howToRead: "Avoid forcing breakouts during Lunch; watch for Lunch sweeps that set up the 13:30 PM expansion.",
    lectureRef: "Month 10 Index Futures · NY Lunch Macro",
  },
  session_pm: {
    title: "NY PM Session (13:30–16:00 ET)",
    summary: "Afternoon index futures delivery window following NY Lunch.",
    howToRead: "Look for either continuation of the AM draw or an afternoon reversal after Lunch takes an extreme.",
    lectureRef: "Month 10 Index Futures · PM Session Expansion",
  },
  smt_divergence: {
    title: "Smart Money Technique (SMT) Divergence",
    summary:
      "An intermarket crack in correlation between paired indices (e.g. NQ/MNQ vs ES/MES) where one instrument sweeps a prior swing high or low by wick while the other fails to do so.",
    howToRead:
      "Signals institutional accumulation or distribution. Higher timeframes carry greater weight (Daily > 4H > 1H > 15m > 5m > 1m); if HTFs conflict, the higher timeframe wins. For the NY 9:30 Open Model, favor entry on the sentiment side that did NOT take liquidity.",
    lectureRef: "Core Content Month 5 & Month 10 · Intermarket SMT Divergence",
  },
};

export function getConceptLesson(concept: ConceptObject): ConceptLesson {
  const base = LESSONS[concept.type];
  if (base) {
    return {
      title: base.title,
      summary: base.summary,
      howToRead: base.howToRead,
      lectureRef: concept.lectureRef || base.lectureRef,
    };
  }
  return {
    title: concept.label,
    summary: concept.reason,
    howToRead: "Observe how price reacts when returning to this reference level.",
    lectureRef: concept.lectureRef || "ICT Core Content",
  };
}

/**
 * Find another confirmed PAST instance of the same concept type (`confirmedAt <= replayTime`).
 * Never leaks future bars. Prefers unseen examples, cycling smoothly when exhausted.
 */
export function findAnotherExample(
  allConcepts: readonly ConceptObject[],
  current: ConceptObject,
  replayTime: number,
  excludeIds?: ReadonlySet<string>,
): ConceptObject | null {
  const candidates = allConcepts
    .filter(
      (c) =>
        c.type === current.type &&
        c.id !== current.id &&
        c.confirmedAt <= replayTime &&
        c.startTime !== current.startTime,
    )
    .sort((a, b) => b.startTime - a.startTime);

  if (candidates.length === 0) return null;
  if (excludeIds && excludeIds.size > 0) {
    const unseen = candidates.find((c) => !excludeIds.has(c.id));
    if (unseen) return unseen;
  }
  return candidates[0];
}

export function countPastExamples(
  allConcepts: readonly ConceptObject[],
  current: ConceptObject,
  replayTime: number,
): number {
  return allConcepts.filter(
    (c) =>
      c.type === current.type &&
      c.id !== current.id &&
      c.confirmedAt <= replayTime &&
      c.startTime !== current.startTime,
  ).length;
}
