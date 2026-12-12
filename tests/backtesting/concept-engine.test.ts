import { strict as assert } from "node:assert";
import type { CandleData } from "../../src/lib/backtesting/data/types.ts";
import { evaluateConceptEngine } from "../../src/lib/concept-engine/engine.ts";
import { tradingDaysBetween } from "../../src/lib/concept-engine/timezone.ts";

const bar = (time: number, o: number, h: number, l: number, c: number): CandleData => ({
  time,
  open: o,
  high: h,
  low: l,
  close: c,
  volume: 100,
});

// Helper: UTC Unix seconds for an EST (UTC-5) wall-clock date/time in December 2026
function etSec(year: number, month: number, day: number, hour: number, minute: number): number {
  return Math.floor(Date.UTC(year, month - 1, day, hour + 5, minute, 0) / 1000);
}

// ---------------------------------------------------------------------------
// 1. Trading-day age helper (Mon -> Thu = 3d, Fri -> Mon = 1d)
// ---------------------------------------------------------------------------
{
  const mon = etSec(2026, 12, 7, 9, 31);  // Mon Dec 7 2026
  const thu = etSec(2026, 12, 10, 10, 0); // Thu Dec 10 2026
  const fri = etSec(2026, 12, 11, 10, 0); // Fri Dec 11 2026
  const nextMon = etSec(2026, 12, 14, 10, 0); // Mon Dec 14 2026
  assert.equal(tradingDaysBetween(mon, mon + 600), 0, "same day = 0d");
  assert.equal(tradingDaysBetween(mon, thu), 3, "Mon -> Thu = 3 trading days");
  assert.equal(tradingDaysBetween(fri, nextMon), 1, "Fri -> Mon skips weekend = 1 trading day");
}

// ---------------------------------------------------------------------------
// 2. BISI / SIBI, CE touch reaction, and body-close flip to IFVG
// ---------------------------------------------------------------------------
{
  const t0 = etSec(2026, 12, 1, 8, 30); // Pre-09:30 ET so regular 1m BISI (not FPFVG)
  const candles: CandleData[] = [
    bar(t0 + 0, 100, 102, 99, 101),    // c1 (high 102)
    bar(t0 + 60, 101, 110, 101, 109),  // c2 displacement
    bar(t0 + 120, 109, 112, 106, 111), // c3 (low 106) -> BISI [102, 106], CE = 104, confirmedAt = t0 + 180
    // Bar 3: wick taps CE (104) and closes above 104 -> CE respect reaction
    bar(t0 + 180, 111, 111, 103.5, 107),
    // Bar 4: body closes below distal edge (102) -> flips to bearish IFVG
    bar(t0 + 240, 107, 107, 100, 101),
    bar(t0 + 300, 101, 102, 99, 100),
  ];

  // Before c3 closes (replayTime = t0 + 120): BISI must NOT exist yet (zero lookahead!)
  const before = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles.slice(0, 3) },
    replayTime: t0 + 120,
    tickSize: 0.25,
  });
  assert.equal(
    before.concepts.filter((c) => c.type === "bisi").length,
    0,
    "BISI must not appear before bar 3 closes",
  );

  // At t0 + 240 (bar 3 closed, bar 4 forming): BISI active/touched + CE reaction logged, NOT inverted yet
  const during = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles.slice(0, 4) },
    replayTime: t0 + 240,
    tickSize: 0.25,
  });
  const bisi = during.concepts.find((c) => c.type === "bisi");
  assert.ok(bisi, "BISI detected after bar 3 closes");
  assert.equal(bisi.low, 102);
  assert.equal(bisi.high, 106);
  assert.equal(bisi.midpoint, 104, "CE = 50% midpoint");
  assert.equal(bisi.status, "touched");
  assert.equal(during.reactions.filter((r) => r.kind === "ce_respect").length, 1, "CE touch logged");
  assert.equal(during.concepts.filter((c) => c.type === "ifvg").length, 0, "Not inverted before body closes through");

  // After bar 4 closes (replayTime = t0 + 300): BISI inverted -> Bearish IFVG emitted
  const after = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: t0 + 300,
    tickSize: 0.25,
  });
  const invBisi = after.concepts.find((c) => c.type === "bisi");
  const ifvg = after.concepts.find((c) => c.type === "ifvg");
  assert.equal(invBisi?.status, "inverted");
  assert.ok(ifvg, "IFVG emitted when body closes through distal edge");
  assert.equal(ifvg.direction, "bearish");
}

// ---------------------------------------------------------------------------
// 3. FPFVG (1m after 09:30 ET): Qualified vs Unqualified + Multi-Day Age Label
// ---------------------------------------------------------------------------
{
  // Monday Dec 7 2026: build a 1m swing high BEFORE 09:30, then sweep it at 09:30-09:32 creating a qualified FPFVG
  const mon925 = etSec(2026, 12, 7, 9, 25);
  const monCandles: CandleData[] = [
    bar(mon925 + 0, 20000, 20004, 19998, 20002),
    bar(mon925 + 60, 20002, 20010, 20001, 20005),  // STH at 20010
    bar(mon925 + 120, 20005, 20006, 20000, 20001), // confirms STH at 09:28
    bar(mon925 + 180, 20001, 20004, 19999, 20002), // 09:28
    bar(mon925 + 240, 20002, 20005, 20000, 20003), // 09:29 (c1, high 20005)
    bar(mon925 + 300, 20003, 20025, 20003, 20022), // 09:30 (c2 sweeps STH 20010!)
    bar(mon925 + 360, 20022, 20028, 20015, 20026), // 09:31 (c3, low 20015 -> FPFVG [20005, 20015])
    // Jump to Thursday Dec 10 2026 10:00 ET (3 trading days later)
    bar(etSec(2026, 12, 10, 10, 0), 20050, 20055, 20048, 20052),
  ];

  const snap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": monCandles },
    replayTime: etSec(2026, 12, 10, 10, 1),
    tickSize: 0.25,
  });
  const fpfvg = snap.concepts.find((c) => c.type === "fpfvg");
  assert.ok(fpfvg, "Qualified FPFVG detected");
  assert.equal(fpfvg.qualified, true, "Displacement swept nearby 1m STH -> qualified");
  assert.equal(fpfvg.ageTradingDays, 3);
  assert.equal(fpfvg.label, "Mon FPFVG, 3d old", "Exact age carry-forward label");

  // Unqualified FPFVG: no prior swing swept
  const tue929 = etSec(2026, 12, 8, 9, 29);
  const unqualCandles: CandleData[] = [
    bar(tue929 - 180, 20100, 20105, 20095, 20098),
    bar(tue929 - 120, 20098, 20100, 20090, 20092),
    bar(tue929 - 60, 20092, 20094, 20085, 20088),
    bar(tue929 + 0, 20088, 20090, 20080, 20082),   // 09:29 (c1, low 20080)
    bar(tue929 + 60, 20082, 20083, 20060, 20062),  // 09:30 (c2 drops, no prior confirmed STL swept)
    bar(tue929 + 120, 20062, 20070, 20055, 20058), // 09:31 (c3, high 20070 -> SIBI [20070, 20080])
  ];
  const unqualSnap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": unqualCandles },
    replayTime: tue929 + 180,
    tickSize: 0.25,
  });
  const unqual = unqualSnap.concepts.find((c) => c.type === "fpfvg");
  assert.ok(unqual, "Unqualified FPFVG still emitted");
  assert.equal(unqual.qualified, false, "No nearby 1m liquidity swept -> unqualified");
}

// ---------------------------------------------------------------------------
// 4. Order Block (body open -> wick extreme, MT = 50% body) & Breaker Block
// ---------------------------------------------------------------------------
{
  const t0 = etSec(2026, 12, 2, 10, 0);
  // Structure: Low(100) -> High(112) -> Stop-run Low(96) -> Aggressive MSS close above 112
  const candles: CandleData[] = [
    bar(t0 + 0, 105, 106, 103, 104),
    bar(t0 + 60, 104, 105, 100, 103),   // STL1 = 100
    bar(t0 + 120, 103, 108, 102, 107), // confirms STL1
    bar(t0 + 180, 107, 112, 106, 111), // STH1 = 112 (up-close candle at broken swing -> Bullish Breaker!)
    bar(t0 + 240, 111, 111, 104, 105), // confirms STH1
    bar(t0 + 300, 105, 106, 96, 98),   // STL2 = 96 (sweeps STL1=100! Also last down-close OB candle)
    bar(t0 + 360, 98, 116, 97, 115),   // Displacement MSS closes above 112!
    bar(t0 + 420, 115, 118, 114, 117),
  ];

  const snap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: t0 + 480,
    tickSize: 0.25,
  });

  const ob = snap.concepts.find((c) => c.type === "order_block" && c.direction === "bullish");
  assert.ok(ob, "Bullish Order Block detected");
  // Consecutive down candles before MSS: bar 4 (111->105) + bar 5 (105->98, low 96)
  // Body open-to-close spans 111..98 -> MT = (111 + 98) / 2 = 104.5, wickLow = 96
  assert.equal(ob.high, 111, "OB high = body high of consecutive down candles");
  assert.equal(ob.low, 96, "OB low = wick extreme");
  assert.equal(ob.midpoint, 104.5, "OB Mean Threshold = 50% of body");

  const breaker = snap.concepts.find((c) => c.type === "breaker_block" && c.direction === "bullish");
  assert.ok(breaker, "Bullish Breaker Block detected after stop run + MSS");
  assert.equal(breaker.priority, 9, "Breaker holds highest precedence");
}

// ---------------------------------------------------------------------------
// 5. PDH / PDL, PDC (16:00 ET), and RTH ORG Gap (16:00 -> 09:30 ET + 50% CE)
// ---------------------------------------------------------------------------
{
  const candles: CandleData[] = [
    bar(etSec(2026, 12, 1, 10, 0), 21000, 21050, 20950, 21020),
    bar(etSec(2026, 12, 1, 15, 59), 21020, 21030, 21010, 21000), // 16:00 ET RTH close = 21000
    bar(etSec(2026, 12, 2, 0, 0), 21005, 21010, 20995, 21002),   // Midnight Open
    bar(etSec(2026, 12, 2, 9, 30), 21040, 21045, 21035, 21042),  // 09:30 ET RTH open = 21040 -> ORG [21000, 21040]
  ];

  const snap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: etSec(2026, 12, 2, 9, 31),
    tickSize: 0.25,
  });

  const pdh = snap.concepts.find((c) => c.type === "pdh");
  const pdl = snap.concepts.find((c) => c.type === "pdl");
  const pdc = snap.concepts.find((c) => c.type === "pdc");
  const org = snap.concepts.find((c) => c.type === "rth_org_gap");
  assert.equal(pdh?.high, 21050, "PDH = prior day high");
  assert.equal(pdl?.low, 20950, "PDL = prior day low");
  assert.equal(pdc?.high, 21000, "PDC = prior 16:00 ET RTH close");
  assert.ok(org, "RTH ORG Gap detected");
  assert.equal(org.low, 21000);
  assert.equal(org.high, 21040);
  assert.equal(org.midpoint, 21020, "ORG 50% CE");
}

// ---------------------------------------------------------------------------
// 6. STRICT ZERO-LOOKAHEAD PREFIX EQUIVALENCE PROPERTY TEST
// ---------------------------------------------------------------------------
{
  const t0 = etSec(2026, 12, 1, 9, 25);
  const fullStream: CandleData[] = [];
  let px = 20500;
  // Deterministic 40-bar stream with swings, gaps, and breaks
  const deltas = [
    4, 6, -5, -7, 3, 14, 12, -4, -6, 8,
    5, -9, -11, -3, 16, 10, -2, -5, 4, 9,
    -8, -12, 6, 11, 8, -3, -7, -9, 13, 7,
    2, -6, -4, 10, 6, -11, -8, 5, 9, 4,
  ];
  for (let i = 0; i < deltas.length; i++) {
    const o = px;
    const c = px + deltas[i];
    const h = Math.max(o, c) + (i % 3 === 0 ? 4 : 1.5);
    const l = Math.min(o, c) - (i % 4 === 0 ? 4 : 1.5);
    fullStream.push(bar(t0 + i * 60, o, h, l, c));
    px = c;
  }

  for (let k = 3; k <= fullStream.length; k++) {
    const replayTime = fullStream[k - 1].time;
    const prefixSnap = evaluateConceptEngine({
      symbol: "MNQ",
      candlesByTimeframe: { "1m": fullStream.slice(0, k) },
      replayTime,
      tickSize: 0.25,
    });
    const fullAtTSnap = evaluateConceptEngine({
      symbol: "MNQ",
      candlesByTimeframe: { "1m": fullStream },
      replayTime,
      tickSize: 0.25,
    });

    // Invariant A: No concept or reaction may ever leak future timestamps
    for (const c of prefixSnap.concepts) {
      assert.ok(c.confirmedAt <= replayTime, `Concept ${c.id} confirmedAt ${c.confirmedAt} > replayTime ${replayTime}`);
      if (c.mitigatedAt !== undefined) {
        assert.ok(c.mitigatedAt <= replayTime, `Concept ${c.id} mitigatedAt ${c.mitigatedAt} > replayTime ${replayTime}`);
      }
    }
    for (const r of prefixSnap.reactions) {
      assert.ok(r.time <= replayTime, `Reaction ${r.id} time ${r.time} > replayTime ${replayTime}`);
    }

    // Invariant B: Passing fullStream with replayTime produces identical concept IDs & geometry to passing truncated prefix
    assert.deepEqual(
      prefixSnap.concepts.map((c) => ({ id: c.id, high: c.high, low: c.low, status: c.status })),
      fullAtTSnap.concepts.map((c) => ({ id: c.id, high: c.high, low: c.low, status: c.status })),
      `Prefix equivalence failed at step k=${k}`,
    );
  }
}

console.log("concept-engine Tier 1 tests passed");
