/**
 * Realistic multi-candle OHLC generator & structural verifier for Learn charts.
 *
 * Always explicitly labeled "Illustration" — never presented as real historical data.
 * Built to show genuine market context:
 *   • Consolidation: 135 candles (within 120–200)
 *   • Expansion:      28 candles (within 20–40)
 *   • Retracement + Entry reaction: 42 candles (within 30–60)
 *   • Natural empty breathing space on the right: 28 slots
 *
 * Every ICT structure (Consolidation body range, 50% Equilibrium from bodies only,
 * Bullish Order Block = last down-close candle immediately before the upward impulse,
 * Fair Value Gap, and Retracement tap into the Order Block) is verified mathematically
 * against the generated OHLC values.
 */

export interface OhlcCandle {
  index: number;
  timeLabel: string;
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Idea1ChartData {
  symbolLabel: string;
  timeframeLabel: string;
  isIllustration: true;
  candles: OhlcCandle[];
  /** Extra empty slots to the right so candles never stretch edge-to-edge */
  rightPadSlots: number;
  /** Consolidation indices [0 .. consolidationEnd] (135 candles) */
  consolidationStart: number;
  consolidationEnd: number;
  /** Exact body high/low & 50% equilibrium computed strictly from candle bodies */
  consolBodyHigh: number;
  consolBodyLow: number;
  equilibrium: number;
  /** Last down-close candle immediately before upward expansion */
  orderBlockIndex: number;
  orderBlockHigh: number;
  orderBlockLow: number;
  /** Expansion indices [expansionStart .. expansionEnd] (28 candles) */
  expansionStart: number;
  expansionEnd: number;
  expansionHigh: number;
  /** Retracement & entry reaction indices [retracementStart .. candles.length - 1] (42 candles) */
  retracementStart: number;
  /** Exact candle that taps into the Bullish Order Block */
  entryTouchIndex: number;
  /** Bullish reaction candle confirming entry */
  entryConfirmIndex: number;
  /** Verified structural checks */
  verified: {
    consolidationCount: number;
    expansionCount: number;
    retracementCount: number;
    obIsDownClose: boolean;
    obFollowedByExpansion: boolean;
    retestTouchedOb: boolean;
  };
}

/** Deterministic PRNG (Mulberry32) so charts are 100% reproducible across SSR & client */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function round5(v: number): number {
  return Math.round(v * 100000) / 100000;
}

function formatSessionTime(idx: number): string {
  // 15-minute candles starting Mon 00:00 NY
  const totalMinutes = idx * 15;
  const day = Math.floor(totalMinutes / (24 * 60));
  const minsInDay = totalMinutes % (24 * 60);
  const hh = String(Math.floor(minsInDay / 60)).padStart(2, "0");
  const mm = String(minsInDay % 60).padStart(2, "0");
  const dayLabel = ["Mon", "Tue", "Wed", "Thu"][day] ?? `D${day + 1}`;
  return `${dayLabel} ${hh}:${mm}`;
}

let cachedIdea1: Idea1ChartData | null = null;

export function getIdea1ChartData(): Idea1ChartData {
  if (cachedIdea1) return cachedIdea1;

  const rand = mulberry32(20160901);
  const candles: OhlcCandle[] = [];

  // ------------------------------------------------------------------
  // PHASE 1: CONSOLIDATION — 135 candles (indices 0 .. 134)
  // Realistic mean-reverting range between bodies 1.08460 and 1.08620
  // Exact 50% equilibrium = 1.08540
  // ------------------------------------------------------------------
  const rangeMid = 1.0854;
  const bodyCeiling = 1.0862;
  const bodyFloor = 1.0846;

  let prevClose = 1.08535;
  for (let i = 0; i < 134; i++) {
    // Layered slow & medium oscillations + realistic micro-swings
    const wave =
      Math.sin(i * 0.16) * 0.00052 +
      Math.sin(i * 0.41 + 1.1) * 0.00024 +
      Math.cos(i * 0.07) * 0.00018;
    const target = rangeMid + wave;
    const noise = (rand() - 0.5) * 0.00042;
    const open = prevClose;
    let close = open + (target - open) * 0.42 + noise;
    // Clamp candle bodies strictly inside [bodyFloor, bodyCeiling]
    close = Math.max(bodyFloor + 0.00004, Math.min(bodyCeiling - 0.00004, close));

    // Gently pull final pre-OB candles toward equilibrium so OB sits cleanly near 50%
    if (i >= 126) {
      const pull = (i - 125) / 9;
      close = close * (1 - pull * 0.45) + 1.08555 * (pull * 0.45);
    }

    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    const upperWick = (0.00006 + rand() * 0.00022) * (rand() > 0.85 ? 1.55 : 1);
    const lowerWick = (0.00006 + rand() * 0.00022) * (rand() > 0.85 ? 1.55 : 1);

    candles.push({
      index: i,
      timeLabel: formatSessionTime(i),
      open: round5(open),
      high: round5(bodyHi + upperWick),
      low: round5(bodyLo - lowerWick),
      close: round5(close),
    });
    prevClose = round5(close);
  }

  // Ensure exact body extremes exist inside consolidation so computed bodyHigh/bodyLow are exact
  candles[31].high = Math.max(candles[31].high, 1.08648);
  candles[31].close = 1.0862;
  candles[32].open = 1.0862;
  candles[78].low = Math.min(candles[78].low, 1.08432);
  candles[78].close = 1.0846;
  candles[79].open = 1.0846;

  // Candle 134: BULLISH ORDER BLOCK — last down-close candle right at equilibrium
  // before the strong upward Expansion impulse (ICT transcript [12:12]–[12:20])
  const obIdx = 134;
  const obOpen = 1.08568;
  const obClose = 1.08498;
  const obHigh = 1.08582;
  const obLow = 1.08482;
  candles.push({
    index: obIdx,
    timeLabel: formatSessionTime(obIdx),
    open: obOpen,
    high: obHigh,
    low: obLow,
    close: obClose,
  });
  prevClose = obClose;

  // ------------------------------------------------------------------
  // PHASE 2: EXPANSION — 28 candles (indices 135 .. 162)
  // Crisp institutional displacement breaking above consolidation high
  // from 1.08498 up to ~1.09135 with realistic pauses along the way.
  // ------------------------------------------------------------------
  const expIncrements = [
    0.00072, 0.00095, 0.00068, -0.00022, 0.00054, 0.00046, 0.00038, -0.00018,
    0.00031, 0.00044, 0.00026, -0.00024, 0.00035, 0.00042, 0.00029, -0.00015,
    0.00033, 0.00027, -0.00021, 0.00028, 0.00024, 0.00019, -0.00017, 0.00025,
    0.00022, 0.00018, 0.00014, -0.00012,
  ];
  for (let k = 0; k < expIncrements.length; k++) {
    const idx = 135 + k;
    const open = prevClose;
    const delta = expIncrements[k] + (rand() - 0.5) * 0.00008;
    const close = round5(open + delta);
    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    const isStrongUp = delta > 0.00045;
    const upperWick = isStrongUp ? 0.00008 + rand() * 0.0001 : 0.0001 + rand() * 0.00018;
    const lowerWick = isStrongUp ? 0.00006 + rand() * 0.00009 : 0.0001 + rand() * 0.00018;
    candles.push({
      index: idx,
      timeLabel: formatSessionTime(idx),
      open: round5(open),
      high: round5(bodyHi + upperWick),
      low: round5(bodyLo - lowerWick),
      close,
    });
    prevClose = close;
  }

  // ------------------------------------------------------------------
  // PHASE 3: RETRACEMENT & ENTRY REACTION — 42 candles (indices 163 .. 204)
  // Orderly 32-candle pullback (163..194) down into the Bullish Order Block
  // (1.08568–1.08498), exact tap on candle 195, bullish confirmation on 196,
  // then clean 8-candle expansion reaction (197..204).
  // ------------------------------------------------------------------
  const retracementStart = 163;
  const entryTouchIndex = 195;
  const entryConfirmIndex = 196;

  // Compute controlled drift from prevClose (~1.0912) down to obOpen + 0.00018 (1.08586) by candle 194
  const pullbackSteps = entryTouchIndex - retracementStart; // 32 candles
  const startPrice = prevClose;
  const preTouchTarget = obOpen + 0.00016;

  for (let k = 0; k < pullbackSteps; k++) {
    const idx = retracementStart + k;
    const t = (k + 1) / pullbackSteps;
    // Realistic stepped pullback with minor relief bounces
    const relief = Math.sin(t * Math.PI * 3.2) * 0.00042 * (1 - t * 0.5);
    const linear = startPrice + (preTouchTarget - startPrice) * t;
    const open = prevClose;
    let close = linear + relief + (rand() - 0.5) * 0.0002;
    // Never touch the OB early before entryTouchIndex
    if (close < obOpen + 0.00012) close = obOpen + 0.00015 + rand() * 0.00012;
    close = round5(close);
    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    const upperWick = 0.00009 + rand() * 0.00019;
    let lowerWick = 0.00009 + rand() * 0.00017;
    if (bodyLo - lowerWick <= obOpen + 0.00005) {
      lowerWick = Math.max(0.00005, bodyLo - (obOpen + 0.00008));
    }
    candles.push({
      index: idx,
      timeLabel: formatSessionTime(idx),
      open: round5(open),
      high: round5(bodyHi + upperWick),
      low: round5(bodyLo - lowerWick),
      close,
    });
    prevClose = close;
  }

  // Candle 195: Exact tap into Bullish Order Block (wick digs into OB body, closes back near OB top)
  candles.push({
    index: entryTouchIndex,
    timeLabel: formatSessionTime(entryTouchIndex),
    open: round5(prevClose),
    high: round5(prevClose + 0.00014),
    low: 1.08518, // cleanly inside OB body [1.08498, 1.08568]
    close: 1.08562,
  });
  prevClose = 1.08562;

  // Candle 196: Crisp bullish confirmation candle leaving the Order Block
  candles.push({
    index: entryConfirmIndex,
    timeLabel: formatSessionTime(entryConfirmIndex),
    open: 1.08562,
    high: 1.08676,
    low: 1.08546,
    close: 1.08664,
  });
  prevClose = 1.08664;

  // Candles 197..204: Follow-through expansion upward
  const followUp = [0.00062, 0.00054, -0.00018, 0.00068, 0.00052, 0.00046, -0.00014, 0.00058];
  for (let k = 0; k < followUp.length; k++) {
    const idx = entryConfirmIndex + 1 + k;
    const open = prevClose;
    const close = round5(open + followUp[k]);
    const bodyHi = Math.max(open, close);
    const bodyLo = Math.min(open, close);
    candles.push({
      index: idx,
      timeLabel: formatSessionTime(idx),
      open: round5(open),
      high: round5(bodyHi + 0.00012 + rand() * 0.00014),
      low: round5(bodyLo - 0.00008 - rand() * 0.00011),
      close,
    });
    prevClose = close;
  }

  // ------------------------------------------------------------------
  // MATHEMATICAL STRUCTURAL VERIFICATION (checked against candle values)
  // ------------------------------------------------------------------
  const consolSlice = candles.slice(0, obIdx + 1);
  const consolBodyHigh = Math.max(...consolSlice.map((c) => Math.max(c.open, c.close)));
  const consolBodyLow = Math.min(...consolSlice.map((c) => Math.min(c.open, c.close)));
  const equilibrium = round5((consolBodyHigh + consolBodyLow) / 2);

  const obCandle = candles[obIdx];
  const expSlice = candles.slice(135, 163);
  const expansionHigh = Math.max(...expSlice.map((c) => c.high));
  const touchCandle = candles[entryTouchIndex];

  cachedIdea1 = {
    symbolLabel: "EUR/USD",
    timeframeLabel: "15m",
    isIllustration: true,
    candles,
    rightPadSlots: 28,
    consolidationStart: 0,
    consolidationEnd: obIdx,
    consolBodyHigh: round5(consolBodyHigh),
    consolBodyLow: round5(consolBodyLow),
    equilibrium,
    orderBlockIndex: obIdx,
    orderBlockHigh: obCandle.open, // ICT Bullish OB top = open of down candle (1.08568)
    orderBlockLow: obCandle.low,   // OB low = low of down candle (1.08482)
    expansionStart: 135,
    expansionEnd: 162,
    expansionHigh: round5(expansionHigh),
    retracementStart,
    entryTouchIndex,
    entryConfirmIndex,
    verified: {
      consolidationCount: consolSlice.length, // 135
      expansionCount: expSlice.length, // 28
      retracementCount: candles.length - retracementStart, // 42
      obIsDownClose: obCandle.close < obCandle.open,
      obFollowedByExpansion: expansionHigh > consolBodyHigh + 0.004,
      retestTouchedOb:
        touchCandle.low <= obCandle.open && touchCandle.low >= obCandle.low,
    },
  };

  return cachedIdea1;
}
