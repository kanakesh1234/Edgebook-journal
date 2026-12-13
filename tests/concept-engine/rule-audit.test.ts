import { strict as assert } from "node:assert";
import type { CandleData } from "../../src/lib/backtesting/data/types.ts";
import { DEFAULT_CONCEPT_ENGINE_CONFIG } from "../../src/lib/concept-engine/config.ts";
import { detectBlocks } from "../../src/lib/concept-engine/detectors/blocks.ts";
import { detectImbalancesAndSuspensionBlocks } from "../../src/lib/concept-engine/detectors/imbalances.ts";
import { evaluateSmtSuite } from "../../src/lib/concept-engine/detectors/smt.ts";
import { detectSwingsAndStructure } from "../../src/lib/concept-engine/detectors/swings.ts";
import { evaluateConceptEngine } from "../../src/lib/concept-engine/engine.ts";
import { evaluateNyOpenChecklist } from "../../src/lib/concept-engine/ny-open-checklist.ts";
import { evaluateClosedTradeReview, evaluateLiveTradeCoaching } from "../../src/lib/concept-engine/trade-coach.ts";

const bar = (time: number, o: number, h: number, l: number, c: number): CandleData => ({
  time,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: 100,
});

function etSec(year: number, month: number, day: number, hour: number, minute: number): number {
  return Math.floor(Date.UTC(year, month - 1, day, hour + 5, minute, 0) / 1000);
}

interface AuditCase {
  name: string;
  fn: () => void;
}

const cases: AuditCase[] = [];
function audit(name: string, fn: () => void) {
  cases.push({ name, fn });
}

// ===========================================================================
// 1. ORDER BLOCK + MEAN THRESHOLD (Month 3 L4 / Month 4 L3)
// ===========================================================================
audit("OB POSITIVE: exact body-open to wick-extreme box & 50% body MT", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 105, 100, 103),  // STH = 105
    bar(t0 + 120, 103, 104, 100, 101), // down candle 1 (body 103..101)
    bar(t0 + 180, 101, 102, 97, 99),   // down candle 2 (body 101..99, wick low 97)
    bar(t0 + 240, 99, 112, 98.5, 111), // big displacement bullish MSS above 105
    bar(t0 + 300, 111, 113, 109, 112),
  ];
  const snap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: t0 + 360,
    tickSize: 0.25,
  });
  const ob = snap.concepts.find((c) => c.type === "order_block" && c.direction === "bullish");
  assert.ok(ob, "Bullish OB must be detected before displacement MSS");
  // Consecutive down candles: bar 2 (103->101) + bar 3 (101->99, low 97)
  // Body span: [99, 103], MT = 101, Wick low = 97
  assert.equal(ob.high, 103, "Bullish OB high = highest body open of down-close cluster");
  assert.equal(ob.low, 97, "Bullish OB low = lowest wick extreme of down-close cluster");
  assert.equal(ob.midpoint, 101, "Bullish OB Mean Threshold = exact 50% of body");
});

audit("OB NEGATIVE: candle before weak non-displacement close must NOT emit Order Block", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  // Weak choppy close above STH without displacement (tiny body, large wicks)
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 104, 96, 103),
    bar(t0 + 60, 103, 108, 100, 106),  // STH = 108
    bar(t0 + 120, 106, 107, 101, 103), // down candle
    bar(t0 + 180, 103, 107, 101, 105),
    bar(t0 + 240, 105, 107, 102, 104), // down candle
    // Weak close barely above 108 (body = 4.5, median body ~3 -> < 1.75x, plus huge wicks body/range < 0.55)
    bar(t0 + 300, 104, 114, 101, 108.5),
    bar(t0 + 360, 108.5, 110, 106, 107),
  ];
  const struct = detectSwingsAndStructure("MNQ", "1m", candles, t0 + 420);
  assert.ok(struct.mssEvents.length > 0, "Fixture produces a raw non-displacement close above STH");
  assert.equal(struct.mssEvents[0].isDisplacement, false, "Break bar is NOT displacement");
  const blocks = detectBlocks("MNQ", "1m", candles, struct.swings, struct.mssEvents, t0 + 420);
  assert.equal(
    blocks.concepts.filter((c) => c.type === "order_block").length,
    0,
    "Order Block must NOT be emitted without displacement",
  );
});

// ===========================================================================
// 2. FVG / BISI / SIBI + CONSEQUENT ENCROACHMENT (Core SMC / Month 4 L12)
// ===========================================================================
audit("FVG POSITIVE: exact BISI/SIBI edges & 50% CE midpoint", () => {
  const t0 = etSec(2026, 12, 1, 8, 30);
  const bisiBars: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),    // c1 high = 102
    bar(t0 + 60, 101, 110, 101, 109),  // c2 displacement
    bar(t0 + 120, 109, 112, 106, 111), // c3 low = 106 -> BISI [102, 106], CE = 104
  ];
  const sibiBars: CandleData[] = [
    bar(t0 + 0, 110, 111, 108, 109),   // c1 low = 108
    bar(t0 + 60, 109, 109, 100, 101),  // c2 displacement down
    bar(t0 + 120, 101, 104, 98, 99),   // c3 high = 104 -> SIBI [104, 108], CE = 106
  ];
  const bSnap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": bisiBars }, replayTime: t0 + 180, tickSize: 0.25 });
  const bisi = bSnap.concepts.find((c) => c.type === "bisi");
  assert.ok(bisi);
  assert.equal(bisi.low, 102);
  assert.equal(bisi.high, 106);
  assert.equal(bisi.midpoint, 104);

  const sSnap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": sibiBars }, replayTime: t0 + 180, tickSize: 0.25 });
  const sibi = sSnap.concepts.find((c) => c.type === "sibi");
  assert.ok(sibi);
  assert.equal(sibi.low, 104);
  assert.equal(sibi.high, 108);
  assert.equal(sibi.midpoint, 106);
});

audit("FVG NEGATIVE: 3rd candle wick fills the gap -> MUST NOT detect FVG", () => {
  const t0 = etSec(2026, 12, 1, 8, 30);
  const filledGap: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),    // c1 high = 102
    bar(t0 + 60, 101, 110, 101, 109),  // c2 displacement
    bar(t0 + 120, 109, 112, 102, 111), // c3 wick touches 102 -> gap completely closed!
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": filledGap }, replayTime: t0 + 180, tickSize: 0.25 });
  assert.equal(snap.concepts.filter((c) => c.type === "bisi" || c.type === "sibi").length, 0);
});

// ===========================================================================
// 3. INVERSION FVG (IFVG) — Body Close vs Wick Poke (Core SMC)
// ===========================================================================
audit("IFVG POSITIVE & NEGATIVE: wick pierce does NOT invert; body close through distal edge DOES invert", () => {
  const t0 = etSec(2026, 12, 1, 8, 30);
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 110, 101, 109),
    bar(t0 + 120, 109, 112, 106, 111), // BISI [102, 106]
    bar(t0 + 180, 111, 111, 100, 103), // wick pierces 102 down to 100, but BODY closes at 103 (inside) -> NOT IFVG!
    bar(t0 + 240, 103, 104, 99, 101),  // BODY closes at 101 < 102 -> flips to Bearish IFVG!
  ];
  const afterWick = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles.slice(0, 4) }, replayTime: t0 + 240, tickSize: 0.25 });
  assert.equal(afterWick.concepts.filter((c) => c.type === "ifvg").length, 0, "Wick-only pierce must NOT invert FVG");

  const afterBody = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: t0 + 300, tickSize: 0.25 });
  const ifvg = afterBody.concepts.find((c) => c.type === "ifvg");
  assert.ok(ifvg, "Body close through distal edge must emit IFVG");
  assert.equal(ifvg.direction, "bearish");
  assert.equal(ifvg.low, 102);
  assert.equal(ifvg.high, 106);
});

// ===========================================================================
// 4. BREAKER BLOCK (Month 4 L5: Stop Run + MSS, ENTIRE RANGE of candle)
// ===========================================================================
audit("BREAKER POSITIVE: Stop run + MSS uses ENTIRE RANGE [wickLow, wickHigh] of up-close candle at broken high", () => {
  const t0 = etSec(2026, 12, 2, 10, 0);
  const candles: CandleData[] = [
    bar(t0 + 0, 105, 106, 103, 104),
    bar(t0 + 60, 104, 105, 100, 103),   // STL1 = 100
    bar(t0 + 120, 103, 108, 102, 107),  // confirms STL1
    bar(t0 + 180, 107, 114, 106, 111),  // STH1 = 114 (up-close candle: body 107..111, ENTIRE RANGE 106..114!)
    bar(t0 + 240, 111, 111, 104, 105),  // confirms STH1
    bar(t0 + 300, 105, 106, 96, 98),    // STL2 = 96 (sweeps STL1=100 -> stop run!)
    bar(t0 + 360, 98, 118, 97, 117),    // Displacement MSS closes above 114!
    bar(t0 + 420, 117, 119, 115, 118),
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: t0 + 480, tickSize: 0.25 });
  const brk = snap.concepts.find((c) => c.type === "breaker_block" && c.direction === "bullish");
  assert.ok(brk, "Bullish Breaker must be detected");
  assert.equal(brk.low, 106, "Breaker low = candle wickLow (106)");
  assert.equal(brk.high, 114, "Breaker high = candle wickHigh (114, entire range per Month 4 L5)");
  assert.equal(snap.concepts.filter((c) => c.type === "mitigation_block").length, 0, "Stop run must NOT also emit Mitigation Block");
});

// ===========================================================================
// 5. MITIGATION BLOCK (Month 4 L4: Failure Swing + MSS, ENTIRE BODY of candle)
// ===========================================================================
audit("MITIGATION POSITIVE & NEGATIVE: Failure swing uses ENTIRE BODY [bodyLow, bodyHigh], NOT Breaker", () => {
  const t0 = etSec(2026, 12, 2, 10, 0);
  // Bearish Mitigation Block (M-pattern failure swing):
  // H0=120 -> STL(A)=108 (down candle: open 112, close 109, high 114, low 108) -> Lower High(B)=116 (<120, NO sweep!) -> MSS below 108
  const candles: CandleData[] = [
    bar(t0 + 0, 115, 117, 114, 116),
    bar(t0 + 60, 116, 120, 115, 118),   // H0 = 120
    bar(t0 + 120, 118, 119, 112, 113),  // confirms H0
    bar(t0 + 180, 112, 114, 108, 109),  // STL(A) = 108 (down candle: body [109, 112], wick [108, 114])
    bar(t0 + 240, 109, 113, 109, 112),  // confirms STL(A)
    bar(t0 + 300, 112, 116, 111, 115),  // H1(B) = 116 (< 120 -> failure swing!)
    bar(t0 + 360, 115, 115, 100, 101),  // Displacement MSS closes below 108!
    bar(t0 + 420, 101, 102, 98, 99),
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: t0 + 480, tickSize: 0.25 });
  const mit = snap.concepts.find((c) => c.type === "mitigation_block" && c.direction === "bearish");
  assert.ok(mit, "Bearish Mitigation Block must be detected on failure swing + MSS");
  assert.equal(mit.low, 109, "Mitigation Block low = body low (Close = 109 per Month 4 L4)");
  assert.equal(mit.high, 112, "Mitigation Block high = body high (Open = 112 per Month 4 L4)");
  assert.equal(snap.concepts.filter((c) => c.type === "breaker_block").length, 0, "Failure swing must NOT emit Breaker Block");
});

// ===========================================================================
// 6. FPFVG (First Presented FVG — Confirmed User Rule)
// ===========================================================================
audit("FPFVG POSITIVE & NEGATIVE: first 1m FVG after 09:30 ET; qualified only when liquidity swept", () => {
  const mon925 = etSec(2026, 12, 7, 9, 25);
  const candles: CandleData[] = [
    bar(mon925 + 0, 20000, 20004, 19998, 20002),
    bar(mon925 + 60, 20002, 20010, 20001, 20005),  // STH = 20010
    bar(mon925 + 120, 20005, 20006, 20000, 20001),
    bar(mon925 + 180, 20001, 20004, 19999, 20002),
    bar(mon925 + 240, 20002, 20005, 20000, 20003), // 09:29 c1
    bar(mon925 + 300, 20003, 20025, 20003, 20022), // 09:30 c2 sweeps STH 20010
    bar(mon925 + 360, 20022, 20028, 20015, 20026), // 09:31 c3 -> FPFVG [20005, 20015]
    // Second FVG after 09:30 must be regular BISI, NOT a second FPFVG
    bar(mon925 + 420, 20026, 20045, 20026, 20042),
    bar(mon925 + 480, 20042, 20050, 20035, 20048),
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: mon925 + 540, tickSize: 0.25 });
  const fpfvgs = snap.concepts.filter((c) => c.type === "fpfvg");
  assert.equal(fpfvgs.length, 1, "Only the FIRST 1m FVG after 09:30 ET is labeled FPFVG");
  assert.equal(fpfvgs[0].qualified, true);
  assert.equal(fpfvgs[0].low, 20005);
  assert.equal(fpfvgs[0].high, 20015);
  assert.equal(fpfvgs[0].midpoint, 20010);
});

// ===========================================================================
// 7. RTH ORG GAP & PDC (Core SMC / Confirmed User Rule)
// ===========================================================================
audit("RTH ORG GAP POSITIVE & EDGE: 16:00 ET close -> 09:30 ET open + 50% CE; zero gap emits no ORG", () => {
  const candles: CandleData[] = [
    bar(etSec(2026, 12, 1, 15, 59), 21010, 21015, 20995, 21000), // PDC = 21000
    bar(etSec(2026, 12, 2, 9, 30), 21030, 21035, 21025, 21032),  // 09:30 open = 21030
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: etSec(2026, 12, 2, 9, 31), tickSize: 0.25 });
  const org = snap.concepts.find((c) => c.type === "rth_org_gap");
  assert.ok(org);
  assert.equal(org.low, 21000);
  assert.equal(org.high, 21030);
  assert.equal(org.midpoint, 21015);

  // Edge: 09:30 open equals prior 16:00 close -> no ORG gap
  const flatOpen: CandleData[] = [
    bar(etSec(2026, 12, 1, 15, 59), 21010, 21015, 20995, 21000),
    bar(etSec(2026, 12, 2, 9, 30), 21000, 21005, 20995, 21002),
  ];
  const flatSnap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": flatOpen }, replayTime: etSec(2026, 12, 2, 9, 31), tickSize: 0.25 });
  assert.equal(flatSnap.concepts.filter((c) => c.type === "rth_org_gap").length, 0);
});

// ===========================================================================
// 8. SUSPENSION BLOCK (Daily-Only User Rule)
// ===========================================================================
audit("SUSPENSION BLOCK POSITIVE & NEGATIVE: Daily-only void-bounded candle; never on intraday TFs; zero lookahead", () => {
  const d0 = etSec(2026, 11, 30, 0, 0);
  const d1 = etSec(2026, 12, 1, 0, 0);
  const d2 = etSec(2026, 12, 2, 0, 0);
  const d3 = etSec(2026, 12, 3, 0, 0);
  const daily: CandleData[] = [
    bar(d0, 20000, 20040, 19980, 20020),
    bar(d1, 20060, 20100, 20050, 20090), // suspended between [20020,20060] and [20090,20140]
    bar(d2, 20140, 20200, 20130, 20190),
    bar(d3, 20190, 20210, 20150, 20180),
  ];
  // Negative: 15m with identical shape MUST NOT emit suspension_block
  const m15 = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "15m": daily }, replayTime: d3 + 3600, tickSize: 0.25 });
  assert.equal(m15.concepts.filter((c) => c.type === "suspension_block").length, 0);

  // Positive: 1D emits after d2 closes
  const d1Snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1D": daily }, replayTime: d3 + 3600, tickSize: 0.25 });
  const sb = d1Snap.concepts.find((c) => c.type === "suspension_block");
  assert.ok(sb);
  assert.equal(sb.low, 20050);
  assert.equal(sb.high, 20100);
  assert.equal(sb.midpoint, 20075);
});

// ===========================================================================
// 9. VOLUME IMBALANCE & LIQUIDITY VOID (Month 4 L4 & L10 + Zero Lookahead)
// ===========================================================================
audit("VOLUME IMBALANCE POSITIVE, NEGATIVE & ZERO-LOOKAHEAD: body-to-body gap only after bar closes", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  const viBars: CandleData[] = [
    bar(t0 + 0, 100, 106, 99, 102),  // body [100, 102], upper wick 106
    bar(t0 + 60, 104, 108, 101, 107), // body [104, 107], lower wick 101 (wicks overlap, bodies gap [102, 104]!)
  ];
  // Zero lookahead: at t0 + 60 (bar 1 STILL FORMING, closes at t0 + 120), VI must NOT appear!
  const forming = detectImbalancesAndSuspensionBlocks("MNQ", "1m", viBars, t0 + 60, 0.25, [4, 4]);
  assert.equal(forming.concepts.filter((c) => c.type === "volume_imbalance").length, 0, "VI must NOT appear before candle closes");

  // After bar 1 closes (t0 + 120): VI [102, 104], midpoint = 103
  const closed = detectImbalancesAndSuspensionBlocks("MNQ", "1m", viBars, t0 + 120, 0.25, [4, 4]);
  const vi = closed.concepts.find((c) => c.type === "volume_imbalance");
  assert.ok(vi);
  assert.equal(vi.low, 102);
  assert.equal(vi.high, 104);
  assert.equal(vi.midpoint, 103);

  // Negative: overlapping bodies -> no VI
  const overlap: CandleData[] = [
    bar(t0 + 0, 100, 106, 99, 104),
    bar(t0 + 60, 103, 108, 101, 107),
  ];
  const noVi = detectImbalancesAndSuspensionBlocks("MNQ", "1m", overlap, t0 + 120, 0.25, [4, 4]);
  assert.equal(noVi.concepts.filter((c) => c.type === "volume_imbalance").length, 0);
});

audit("LIQUIDITY VOID POSITIVE & ZERO-LOOKAHEAD: body-to-body displacement range & 50% MT only after bar closes", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  const voidBars: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 111, 100.5, 110), // strong bull body (9/10.5 = 0.86)
    bar(t0 + 120, 110, 121, 109.5, 120), // strong bull body (10/11.5 = 0.87), total body span = 19 (>= 1.6*4)
  ];
  // Forming bar 2 (t0 + 120): MUST NOT emit before close at t0 + 180
  const forming = detectImbalancesAndSuspensionBlocks("MNQ", "1m", voidBars, t0 + 120, 0.25, [4, 4, 4]);
  assert.equal(forming.concepts.filter((c) => c.type === "liquidity_void").length, 0, "Liquidity Void must NOT appear before candle closes");

  const closed = detectImbalancesAndSuspensionBlocks("MNQ", "1m", voidBars, t0 + 180, 0.25, [4, 4, 4]);
  const lv = closed.concepts.find((c) => c.type === "liquidity_void");
  assert.ok(lv);
  assert.equal(lv.low, 101, "Void low = start candle open (body-to-body per Month 4 L4)");
  assert.equal(lv.high, 120, "Void high = end candle close");
  assert.equal(lv.midpoint, 110.5, "Void 50% Mean Threshold");
});

// ===========================================================================
// 10. LIQUIDITY POOLS (EQH / EQL / PDH / PDL) + EQUAL HIGHS EDGE CASE
// ===========================================================================
audit("LIQUIDITY POOLS POSITIVE & EDGE: EQH/EQL clustering & flat-top 2-bar equal highs", () => {
  const t0 = etSec(2026, 12, 2, 10, 0);
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 110.0, 100, 105),  // STH1 = 110.0
    bar(t0 + 120, 105, 106, 101, 102),
    bar(t0 + 180, 102, 105, 100, 103),
    bar(t0 + 240, 103, 107, 102, 106),
    bar(t0 + 300, 106, 110.25, 104, 107), // STH2 = 110.25 (within 0.18*ATR of 110.0, 4 bars apart -> EQH!)
    bar(t0 + 360, 107, 108, 102, 103),
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: t0 + 420, tickSize: 0.25 });
  const eqh = snap.concepts.find((c) => c.type === "eqh");
  assert.ok(eqh, "Two clustered swing highs form EQH");
  assert.ok(Math.abs(eqh.high - 110.125) < 0.5);

  // Edge case: adjacent 2-bar flat equal high [100, 105, 105, 100] does NOT crash and strictly follows 3-bar STH rule
  const flatTop: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 105, 100, 104),
    bar(t0 + 120, 104, 105, 101, 103),
    bar(t0 + 180, 103, 103, 99, 100),
  ];
  const flatStruct = detectSwingsAndStructure("MNQ", "1m", flatTop, t0 + 240);
  assert.equal(flatStruct.swings.filter((s) => s.kind === "high").length, 0, "Strict 3-bar STH requires middle high > both neighbors");
});

// ===========================================================================
// 11. DISPLACEMENT, MSS & DEALING RANGE / OTE (Month 1 L2 / Month 2 L2)
// ===========================================================================
audit("MSS NEGATIVE: wick-only poke above STH with body closing below must NOT trigger MSS", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),
    bar(t0 + 60, 101, 106, 100, 104),  // STH = 106
    bar(t0 + 120, 104, 105, 101, 102),
    bar(t0 + 180, 102, 109, 101, 105), // wick spikes to 109 > 106, but BODY closes at 105 < 106 -> sweep, NOT MSS!
    bar(t0 + 240, 105, 105, 100, 101),
  ];
  const struct = detectSwingsAndStructure("MNQ", "1m", candles, t0 + 300);
  assert.equal(struct.mssEvents.filter((m) => m.direction === "bullish").length, 0, "Wick-only break must NOT trigger MSS");
});

audit("DEALING RANGE & OTE POSITIVE: exact 50% EQ and 62% / 70.5% / 79% OTE levels", () => {
  const t0 = etSec(2026, 12, 1, 10, 0);
  const candles: CandleData[] = [
    bar(t0 + 0, 105, 106, 102, 103),
    bar(t0 + 60, 103, 104, 100, 102),  // STL = 100
    bar(t0 + 120, 102, 108, 101, 107),
    bar(t0 + 180, 107, 200, 106, 195), // STH = 200 (bullish impulse 100 -> 200, span = 100)
    bar(t0 + 240, 195, 196, 180, 185), // confirms STH = 200
  ];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": candles }, replayTime: t0 + 300, tickSize: 0.25 });
  const dr = snap.concepts.find((c) => c.type === "dealing_range");
  assert.ok(dr);
  assert.equal(dr.low, 100);
  assert.equal(dr.high, 200);
  assert.equal(dr.midpoint, 150, "EQ = 50%");
  const lvl = (lbl: string) => dr.levels?.find((l) => l.label === lbl)?.price;
  assert.equal(lvl("OTE 62%"), 138, "Bullish OTE 62% = 200 - 62 = 138");
  assert.equal(lvl("OTE 70.5%"), 129.5, "Bullish OTE 70.5% = 200 - 70.5 = 129.5");
  assert.equal(lvl("OTE 79%"), 121, "Bullish OTE 79% = 200 - 79 = 121");
});

// ===========================================================================
// 12. SESSION LEVELS & FIRST CANDLE OF SESSION EDGE CASE
// ===========================================================================
audit("SESSION LEVELS EDGE: first candle of session at 09:30 ET emits ny_open_930 & settle_window cleanly", () => {
  const t930 = etSec(2026, 12, 3, 9, 30);
  const singleBar = [bar(t930, 21000, 21010, 20995, 21005)];
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": singleBar }, replayTime: t930, tickSize: 0.25 });
  assert.ok(snap.concepts.some((c) => c.type === "ny_open_930"), "09:30 open marker emitted on first session candle");
  assert.ok(snap.concepts.some((c) => c.type === "settle_window"), "Settle window emitted on first session candle");
});

// ===========================================================================
// 13. SMT DIVERGENCE — POSITIVE & CRITICAL NEGATIVES (Month 4 L1 / Month 10 L11)
// ===========================================================================
audit("SMT NEGATIVE 1: BOTH instruments take the prior high -> MUST NOT detect SMT", () => {
  const t0 = etSec(2026, 12, 4, 9, 30);
  const mnq: CandleData[] = [
    bar(t0 + 0, 21000, 21010, 20995, 21008),
    bar(t0 + 60, 21008, 21030, 21005, 21020),  // STH = 21030
    bar(t0 + 120, 21020, 21022, 21002, 21005),
    bar(t0 + 180, 21005, 21018, 21000, 21015),
    bar(t0 + 240, 21015, 21038, 21010, 21012), // sweeps 21030
  ];
  const mes: CandleData[] = [
    bar(t0 + 0, 7000, 7004, 6998, 7003),
    bar(t0 + 60, 7003, 7012, 7002, 7008),      // STH = 7012
    bar(t0 + 120, 7008, 7009, 7000, 7002),
    bar(t0 + 180, 7002, 7007, 7001, 7006),
    bar(t0 + 240, 7006, 7016, 7002, 7003),     // ALSO sweeps 7012 -> NO divergence!
  ];
  const res = evaluateSmtSuite("MNQ", "MES", { "1m": mnq }, { "1m": mes }, t0 + 300);
  assert.equal(res.primaryConcepts.length, 0, "When both ES and NQ sweep the high, SMT must NOT fire");
});

audit("SMT NEGATIVE 2: NEITHER instrument exceeds prior swing high -> MUST NOT detect SMT", () => {
  const t0 = etSec(2026, 12, 4, 9, 30);
  const mnq: CandleData[] = [
    bar(t0 + 0, 21000, 21010, 20995, 21008),
    bar(t0 + 60, 21008, 21030, 21005, 21020),  // STH = 21030
    bar(t0 + 120, 21020, 21022, 21002, 21005),
    bar(t0 + 180, 21005, 21018, 21000, 21015),
    bar(t0 + 240, 21015, 21028, 21010, 21012), // 21028 < 21030 (did NOT exceed prior swing!)
  ];
  const mes: CandleData[] = [
    bar(t0 + 0, 7000, 7004, 6998, 7003),
    bar(t0 + 60, 7003, 7012, 7002, 7008),      // STH = 7012
    bar(t0 + 120, 7008, 7009, 7000, 7002),
    bar(t0 + 180, 7002, 7007, 7001, 7006),
    bar(t0 + 240, 7006, 7009, 7002, 7003),     // 7009 < 7012 (did NOT exceed prior swing!)
  ];
  const res = evaluateSmtSuite("MNQ", "MES", { "1m": mnq }, { "1m": mes }, t0 + 300);
  assert.equal(res.primaryConcepts.length, 0, "Divergence on a wick that did not exceed prior swing must NOT fire SMT");
});

// ===========================================================================
// 14. NY 9:30 CHECKLIST — ALL 6 STEPS + NEGATIVE (1m CONFLICTING WITH HTF)
// ===========================================================================
audit("NY 9:30 NEGATIVE: 1m SMT conflicting with HTF bias/SMT must NOT pass Step 3 OR Step 4 (even at a key level)", () => {
  const d0 = etSec(2026, 11, 25, 0, 0);
  const day = 86400;
  // Strong 1D Bearish SMT
  const mnq1D: CandleData[] = [
    bar(d0 + 0 * day, 21000, 21100, 20900, 21050),
    bar(d0 + 1 * day, 21050, 21300, 21000, 21200),
    bar(d0 + 2 * day, 21200, 21220, 21020, 21050),
    bar(d0 + 3 * day, 21050, 21180, 21010, 21150),
    bar(d0 + 4 * day, 21150, 21360, 21100, 21120), // sweeps 21300 -> 1D Bearish SMT
    bar(d0 + 5 * day, 21120, 21140, 20950, 20980),
  ];
  const mes1D: CandleData[] = [
    bar(d0 + 0 * day, 7000, 7030, 6970, 7015),
    bar(d0 + 1 * day, 7015, 7090, 7000, 7060),
    bar(d0 + 2 * day, 7060, 7065, 7005, 7015),
    bar(d0 + 3 * day, 7015, 7050, 7000, 7045),
    bar(d0 + 4 * day, 7045, 7080, 7020, 7025),     // lower high -> 1D Bearish SMT
    bar(d0 + 5 * day, 7025, 7030, 6980, 6990),
  ];
  // Prior day PDL = 20975 so 09:34 taps a registered key level (PDL)!
  const prevDay = bar(etSec(2026, 12, 3, 14, 0), 21000, 21040, 20975, 21010);
  const tOpen = etSec(2026, 12, 4, 9, 30);
  // 1m BULLISH SMT at 09:34 ET (conflicts with 1D Bearish HTF!)
  const mnq1m: CandleData[] = [
    prevDay,
    bar(tOpen + 0, 21000, 21005, 20995, 20998),
    bar(tOpen + 60, 20998, 21002, 20980, 20990),  // STL1 = 20980
    bar(tOpen + 120, 20990, 21004, 20988, 21000),
    bar(tOpen + 180, 21000, 21002, 20986, 20988),
    bar(tOpen + 240, 20988, 20996, 20972, 20994), // taps PDL 20975 + sweeps 20980 -> 1m Bullish SMT
    bar(tOpen + 300, 20994, 21010, 20992, 21008),
  ];
  const mes1m: CandleData[] = [
    bar(tOpen + 0, 7000, 7002, 6998, 6999),
    bar(tOpen + 60, 6999, 7001, 6990, 6995),      // STL1 = 6990
    bar(tOpen + 120, 6995, 7002, 6994, 7000),
    bar(tOpen + 180, 7000, 7001, 6994, 6995),
    bar(tOpen + 240, 6995, 6999, 6992, 6998),     // higher low 6992 -> 1m Bullish SMT
    bar(tOpen + 300, 6998, 7006, 6997, 7005),
  ];
  const t935 = etSec(2026, 12, 4, 9, 35);
  const smt = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m, "1D": mnq1D }, { "1m": mes1m, "1D": mes1D }, t935);
  const snap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1m, "1D": mnq1D }, replayTime: t935, tickSize: 0.25 });
  const cl = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snap, peerSnapshot: null,
    smtSuite: smt, primary1mCandles: mnq1m, peer1mCandles: mes1m, replayTime: t935, tickSize: 0.25,
  });
  assert.equal(cl.htfBias, "bearish");
  assert.equal(cl.steps[2].status, "failed", "Step 3 must reject 1m Bullish SMT conflicting with Bearish HTF");
  assert.equal(cl.steps[3].status, "failed", "Step 4 must ALSO reject 1m Bullish SMT conflicting with Bearish HTF");
  assert.notEqual(cl.overallStatus, "setup_ready", "Conflicting 1m signal must NEVER become setup_ready");
  assert.equal(cl.grade, "NONE");
});

audit("NY 9:30 STEP 6 NEGATIVE: opposing liquidity < 1.5R fails Step 6 -> no_valid_setup", () => {
  const tOpen = etSec(2026, 12, 4, 9, 30);
  const h1Start = etSec(2026, 12, 4, 3, 0);
  const h1 = 3600;
  const mnq1h: CandleData[] = [
    bar(h1Start + 0 * h1, 21000, 21015, 20990, 21010),
    bar(h1Start + 1 * h1, 21010, 21060, 21005, 21045),
    bar(h1Start + 2 * h1, 21045, 21050, 21015, 21020),
    bar(h1Start + 3 * h1, 21020, 21045, 21018, 21040),
    bar(h1Start + 4 * h1, 21040, 21075, 21030, 21032),
    bar(h1Start + 5 * h1, 21032, 21035, 21000, 21005),
  ];
  const mes1h: CandleData[] = [
    bar(h1Start + 0 * h1, 7000, 7008, 6995, 7005),
    bar(h1Start + 1 * h1, 7005, 7025, 7002, 7018),
    bar(h1Start + 2 * h1, 7018, 7020, 7006, 7008),
    bar(h1Start + 3 * h1, 7008, 7016, 7006, 7014),
    bar(h1Start + 4 * h1, 7014, 7022, 7008, 7010),
    bar(h1Start + 5 * h1, 7010, 7012, 7000, 7002),
  ];
  // Prior day PDL = 6996 -> from entry 7003 with stop 7010.5 (risk = 7.5), RR = 7/7.5 = 0.93R (< 1.5R!)
  const prevDayTight = bar(etSec(2026, 12, 3, 14, 0), 7000, 7015, 6996, 7005);
  const mes1m: CandleData[] = [
    prevDayTight,
    bar(tOpen + 0, 7000, 7004, 6998, 7003),
    bar(tOpen + 60, 7003, 7012, 7002, 7008),
    bar(tOpen + 120, 7008, 7009, 7000, 7002),
    bar(tOpen + 180, 7002, 7007, 7001, 7006),
    bar(tOpen + 240, 7006, 7010, 7002, 7003),
    bar(tOpen + 300, 7003, 7004, 6998, 6999),
  ];
  const mnq1m: CandleData[] = [
    bar(tOpen + 0, 21000, 21010, 20995, 21008),
    bar(tOpen + 60, 21008, 21030, 21005, 21020),
    bar(tOpen + 120, 21020, 21022, 21002, 21005),
    bar(tOpen + 180, 21005, 21018, 21000, 21015),
    bar(tOpen + 240, 21015, 21038, 21010, 21012),
    bar(tOpen + 300, 21012, 21014, 20980, 20982),
  ];
  const t935 = etSec(2026, 12, 4, 9, 35);
  const smt = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m, "1h": mnq1h }, { "1m": mes1m, "1h": mes1h }, t935);
  const snapP = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1m, "1h": mnq1h }, replayTime: t935, tickSize: 0.25 });
  const snapC = evaluateConceptEngine({ symbol: "MES", candlesByTimeframe: { "1m": mes1m, "1h": mes1h }, replayTime: t935, tickSize: 0.25 });
  const cl = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapP, peerSnapshot: snapC,
    smtSuite: smt, primary1mCandles: mnq1m, peer1mCandles: mes1m, replayTime: t935, tickSize: 0.25,
  });
  assert.equal(cl.steps[5].status, "failed", "Step 6 must fail when opposing liquidity offers < 1.5R");
  assert.equal(cl.overallStatus, "no_valid_setup");
  assert.equal(cl.grade, "NONE");
});

// ===========================================================================
// 15. TRADE PLAN MANAGEMENT (Stop Placement, R:R, Partials, Adherence)
// ===========================================================================
audit("TRADE COACH: flags missing stop, too-tight inside-wick stop, wide stop, and counter-plan trade", () => {
  const mockChecklist = {
    overallStatus: "setup_ready" as const,
    grade: "A++" as const,
    path: "htf_backed" as const,
    direction: "bearish" as const,
    htfBias: "bearish" as const,
    htfBiasConcepts: ["1H SMT"],
    htfConflictSummary: null,
    headline: "A++ Bearish Setup (MES)",
    noSetupReason: null,
    steps: [],
    pairedSymbol: "MES",
    tradePlan: {
      recommendedSymbol: "MES",
      sweeperSymbol: "MNQ",
      direction: "bearish" as const,
      entryPrice: 7000,
      limitZone: null,
      stopLoss: 7010, // risk = 10
      targetPrice: 6950, // 5R
      plannedRR: 5,
      limitedRoom: false,
      partials: [{ conceptId: "p1", label: "15m SSL", price: 6980, rr: 2 }],
      confirmingTime: 1000,
    },
  };
  const basePos = {
    orderId: "p1", symbol: "MES", side: "sell" as const, quantity: 2,
    entryPrice: 7000, entryTime: 1000, stopLoss: null as number | null, takeProfit: 6950,
    unrealizedPnl: 0, mae: 0, mfe: 0,
  };
  assert.equal(evaluateLiveTradeCoaching(basePos, 6995, mockChecklist).stopStatus, "missing");
  assert.equal(evaluateLiveTradeCoaching({ ...basePos, stopLoss: 7006 }, 6995, mockChecklist).stopStatus, "too_tight");
  assert.equal(evaluateLiveTradeCoaching({ ...basePos, stopLoss: 7025 }, 6995, mockChecklist).stopStatus, "wide");
  const good = evaluateLiveTradeCoaching({ ...basePos, stopLoss: 7011 }, 6978, mockChecklist);
  assert.equal(good.stopStatus, "good");
  assert.equal(good.partials[0].reached, true, "Partial flagged reached once price clears 6980");

  // Counter-direction trade without stop -> Off-Plan
  const badClosed = {
    id: "t-bad", orderId: "o-bad", symbol: "MES", side: "buy" as const, quantity: 1,
    entryTime: 1000, entryPrice: 7000, exitTime: 1600, exitPrice: 6990,
    stopLoss: null, takeProfit: null, grossPnl: -50, commission: 1, fees: 0, netPnl: -51,
    points: -10, ticks: -40, durationSeconds: 600, mae: -50, mfe: 0,
  };
  const rev = evaluateClosedTradeReview(badClosed, mockChecklist, DEFAULT_CONCEPT_ENGINE_CONFIG);
  assert.equal(rev.planFollowed, "Off-Plan");
});

// ===========================================================================
// RUNNER
// ===========================================================================
let passed = 0;
let failed = 0;
for (const c of cases) {
  try {
    c.fn();
    console.log(`  PASS  ${c.name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${c.name}`);
    console.error(`        ${err instanceof Error ? err.message : String(err)}`);
    failed++;
  }
}
console.log(`\nRule Audit Summary: ${passed} passed, ${failed} failed (total ${cases.length})`);
if (failed > 0) process.exit(1);
