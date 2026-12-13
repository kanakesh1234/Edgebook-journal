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

// ---------------------------------------------------------------------------
// 7. Tier 2: Volume Imbalance, Liquidity Void & Daily-ONLY Suspension Block
// ---------------------------------------------------------------------------
{
  // 7a. Verify intraday timeframes (1m, 5m, 15m, 1h, 4h) NEVER emit Suspension Blocks
  const tIntraday = etSec(2026, 12, 3, 10, 0);
  const ltfCandles: CandleData[] = [
    bar(tIntraday + 0, 20000, 20004, 19998, 20002),
    bar(tIntraday + 60, 20006, 20010, 20005, 20009),
    bar(tIntraday + 120, 20014, 20020, 20013, 20019),
    bar(tIntraday + 180, 20019, 20022, 20015, 20020),
  ];
  for (const tf of ["1m", "5m", "15m", "1h", "4h"] as const) {
    const snap = evaluateConceptEngine({
      symbol: "MNQ",
      candlesByTimeframe: { [tf]: ltfCandles },
      replayTime: tIntraday + 600,
      tickSize: 0.25,
    });
    assert.equal(
      snap.concepts.filter((c) => c.type === "suspension_block").length,
      0,
      `${tf} must NEVER emit Suspension Blocks (Daily only)`,
    );
  }
  const viSnap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": ltfCandles.slice(0, 2) },
    replayTime: tIntraday + 120,
    tickSize: 0.25,
  });
  assert.equal(viSnap.concepts.filter((c) => c.type === "volume_imbalance").length, 1, "1m Volume Imbalance detected after bar closes");

  // 7b. Daily Suspension Block: zero lookahead + carry-forward age label + 50% reaction + Daily body-close invalidation
  const d0 = etSec(2026, 11, 30, 0, 0); // Mon Nov 30
  const d1 = etSec(2026, 12, 1, 0, 0);  // Tue Dec 1 (suspended Daily candle!)
  const d2 = etSec(2026, 12, 2, 0, 0);  // Wed Dec 2 (completes upper void -> closes at d3)
  const d3 = etSec(2026, 12, 3, 0, 0);  // Thu Dec 3 (taps 50% midpoint)
  const d4 = etSec(2026, 12, 4, 0, 0);  // Fri Dec 4 (body closes below low -> invalidates once closed)
  const d5 = etSec(2026, 12, 7, 0, 0);  // Mon Dec 7

  const dailyCandles: CandleData[] = [
    bar(d0, 20000, 20040, 19980, 20020),   // Mon: body [20000, 20020]
    bar(d1, 20060, 20100, 20050, 20090),   // Tue: lower void [20020, 20060], range [20050, 20100], mid = 20075
    bar(d2, 20140, 20200, 20130, 20190),   // Wed: upper void [20090, 20140] -> completes Tue Daily Suspension Block once Wed closes
    bar(d3, 20190, 20195, 20070, 20150),   // Thu: taps 50% (20075) and holds above low (20050)
    bar(d4, 20150, 20155, 20010, 20030),   // Fri: body closes below 20050 -> invalidates once Fri closes
    bar(d5, 20030, 20060, 20010, 20040),
  ];

  // Mid-day Wed (d2 + 12h): Wed Daily candle has NOT closed yet -> Suspension Block must NOT appear (zero lookahead!)
  const midWed = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1D": dailyCandles.slice(0, 3) },
    replayTime: d2 + 12 * 3600,
    tickSize: 0.25,
  });
  assert.equal(
    midWed.concepts.filter((c) => c.type === "suspension_block").length,
    0,
    "Daily Suspension Block must not appear before completing Daily candle closes",
  );

  // Thu midday (d3 + 10h, 2 trading days after Tue): active/touched, age label "Daily Suspension Block, 2d old", NOT invalidated yet
  const thuSnap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1D": dailyCandles.slice(0, 4) },
    replayTime: d3 + 10 * 3600,
    tickSize: 0.25,
  });
  const sb = thuSnap.concepts.find((c) => c.type === "suspension_block");
  assert.ok(sb, "Daily Suspension Block detected once Wed Daily candle closes");
  assert.equal(sb.timeframe, "1D");
  assert.equal(sb.high, 20100);
  assert.equal(sb.low, 20050);
  assert.equal(sb.midpoint, 20075);
  assert.equal(sb.label, "Daily Suspension Block, 2d old");
  assert.ok(sb.suspensionVoids?.lower && sb.suspensionVoids?.upper, "Connected lower and upper void bounds recorded");
  assert.equal(sb.status, "touched");
  assert.ok(
    thuSnap.reactions.some((r) => r.conceptId === sb.id && r.kind === "ce_respect"),
    "Daily Suspension Block 50% reaction logged",
  );

  // Mon (after Fri closed below 20050): invalidated
  const monSnap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1D": dailyCandles },
    replayTime: d5 + 3600,
    tickSize: 0.25,
  });
  const sbInv = monSnap.concepts.find((c) => c.type === "suspension_block");
  assert.equal(sbInv?.status, "mitigated", "Daily Suspension Block invalidated after completed Daily body closes through");
  assert.ok(
    monSnap.reactions.some((r) => r.conceptId === sb.id && r.kind === "invalidation"),
    "Daily Suspension Block invalidation reaction logged",
  );
}

// ---------------------------------------------------------------------------
// 8. Tier 2: Index Futures Session Clocks (09:30 Open, Settle, OR, AM/Lunch/PM)
// ---------------------------------------------------------------------------
{
  const candles: CandleData[] = [
    bar(etSec(2026, 12, 4, 9, 29), 21000, 21002, 20998, 21001),
    bar(etSec(2026, 12, 4, 9, 30), 21001, 21015, 20999, 21012), // 09:30 Open + Settle + OR start
    bar(etSec(2026, 12, 4, 9, 33), 21012, 21020, 21008, 21018), // Settle end
    bar(etSec(2026, 12, 4, 10, 15), 21018, 21055, 21010, 21048), // OR expands to 21055
    bar(etSec(2026, 12, 4, 12, 5), 21048, 21050, 21035, 21040),  // NY Lunch
    bar(etSec(2026, 12, 4, 13, 45), 21040, 21065, 21038, 21060), // NY PM
  ];

  // At 09:33 ET: OR high must only reflect bars <= 09:33 (21020), NOT 10:15 (21055) — zero lookahead!
  const at933 = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: etSec(2026, 12, 4, 9, 33),
    tickSize: 0.25,
  });
  assert.ok(at933.concepts.some((c) => c.type === "ny_open_930"), "09:30 Open marker present");
  assert.ok(at933.concepts.some((c) => c.type === "settle_window"), "09:30-09:33 Settle window present");
  const or933 = at933.concepts.find((c) => c.type === "opening_range");
  assert.equal(or933?.high, 21020, "Opening Range high must not leak future 10:15 high");
  assert.equal(at933.concepts.filter((c) => c.type === "session_lunch" || c.type === "session_pm").length, 0, "Lunch/PM must not appear at 09:33");

  // At 13:45 ET: OR high = 21055, Lunch & PM present
  const at1345 = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: etSec(2026, 12, 4, 13, 45),
    tickSize: 0.25,
  });
  assert.equal(at1345.concepts.find((c) => c.type === "opening_range")?.high, 21055);
  assert.ok(at1345.concepts.some((c) => c.type === "session_lunch"), "NY Lunch band present");
  assert.ok(at1345.concepts.some((c) => c.type === "session_pm"), "NY PM band present");
}

// ---------------------------------------------------------------------------
// 9. Config-driven Density Presets (Minimal < Normal < Full)
// ---------------------------------------------------------------------------
{
  const { DEFAULT_CONCEPT_ENGINE_CONFIG } = await import("../../src/lib/concept-engine/config.ts");
  const { minimal, normal, full } = DEFAULT_CONCEPT_ENGINE_CONFIG.density;
  assert.ok(minimal.maxBoxesDesktop < normal.maxBoxesDesktop && normal.maxBoxesDesktop < full.maxBoxesDesktop, "Desktop box caps scale Minimal < Normal < Full");
  assert.ok(minimal.maxBoxesMobile < normal.maxBoxesMobile && normal.maxBoxesMobile < full.maxBoxesMobile, "Mobile box caps scale Minimal < Normal < Full");
  assert.ok(minimal.bucketLimit1m <= normal.bucketLimit1m && normal.bucketLimit1m < full.bucketLimit1m, "1m bucket caps scale Minimal <= Normal < Full");
  assert.equal(normal.maxBoxesDesktop, 9, "Normal default matches approved 9 desktop cap");
  assert.equal(normal.maxBoxesMobile, 5, "Normal default matches approved 5 mobile cap");
  assert.equal(normal.bucketLimit1m, 2, "Normal default matches approved 2 recent 1m buckets");
}

// ---------------------------------------------------------------------------
// 10. Step B: Plain-Language Reaction Notes (Zero Lookahead) & Example Jumper
// ---------------------------------------------------------------------------
{
  const { findAnotherExample, getConceptLesson } = await import("../../src/lib/concept-engine/mentor-knowledge.ts");

  // Liquidity sweep & reversal reaction note: must NOT appear before sweep candle closes
  const t0 = etSec(2026, 12, 5, 9, 40);
  const candles: CandleData[] = [
    bar(t0 + 0, 21000, 21005, 20998, 21002),
    bar(t0 + 60, 21002, 21020, 21001, 21010),  // STH = 21020 (BSL)
    bar(t0 + 120, 21010, 21012, 21000, 21004), // confirms BSL at t0 + 120
    bar(t0 + 180, 21004, 21015, 21003, 21012), // still below 21020 -> NO sweep reaction yet
    bar(t0 + 240, 21012, 21026, 21006, 21008), // wicks above 21020 and closes back below -> sweep_reject!
  ];

  const beforeSweep = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: t0 + 180,
    tickSize: 0.25,
  });
  assert.equal(
    beforeSweep.reactions.filter((r) => r.kind === "sweep_reject").length,
    0,
    "Sweep reaction note must not appear BEFORE the sweep candle",
  );

  const afterSweep = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": candles },
    replayTime: t0 + 240,
    tickSize: 0.25,
  });
  const sweepNote = afterSweep.reactions.find((r) => r.kind === "sweep_reject");
  assert.ok(sweepNote, "Plain-language sweep_reject reaction note emitted at exact sweep bar");
  assert.equal(sweepNote.time, t0 + 240);
  assert.ok(sweepNote.headline.includes("Swept") && sweepNote.headline.includes("reversed"), "Plain-language sweep headline");

  // Mentor lesson + findAnotherExample (strictly past instances only, never leaks future)
  const bsl = afterSweep.concepts.find((c) => c.type === "bsl");
  assert.ok(bsl, "BSL concept exists");
  const lesson = getConceptLesson(bsl);
  assert.ok(lesson.title.length > 0 && lesson.lectureRef.length > 0, "Mentor lesson and lecture reference present");

  const pastEx = { ...bsl, id: "past-bsl", startTime: t0 - 600, confirmedAt: t0 - 540 };
  const futureEx = { ...bsl, id: "future-bsl", startTime: t0 + 600, confirmedAt: t0 + 660 };
  const found = findAnotherExample([bsl, pastEx, futureEx], bsl, t0 + 240);
  assert.equal(found?.id, "past-bsl", "Show me another example only jumps to confirmed PAST instances");
}

// ---------------------------------------------------------------------------
// 11. Trader-Eye Review Loop Regression Tests
//     - 1m non-displacement micro-chop does NOT spam MSS or Mitigation/Breaker
//     - Breaker Block retest & hold emits zero-lookahead reaction note
// ---------------------------------------------------------------------------
{
  // 11a. Tight 1m micro-chop (no displacement): zero visual 1m MSS or 1m Mitigation spam
  const tChop = etSec(2026, 12, 4, 9, 10);
  const chopBars: CandleData[] = [
    bar(tChop + 0, 21000, 21005, 20996, 21003),
    bar(tChop + 60, 21003, 21008, 21000, 21005),
    bar(tChop + 120, 21005, 21006, 20999, 21001), // confirms STH 21008
    bar(tChop + 180, 21001, 21004, 20995, 20998), // STL 20995
    bar(tChop + 240, 20998, 21005, 20997, 21002), // confirms STL
    // Weak close barely above 21008 with huge wicks (not displacement)
    bar(tChop + 300, 21002, 21015, 21000, 21008.5),
    bar(tChop + 360, 21008.5, 21010, 21003, 21006),
  ];
  const chopSnap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": chopBars },
    replayTime: tChop + 420,
    tickSize: 0.25,
  });
  assert.equal(
    chopSnap.concepts.filter((c) => c.type === "mss" && c.timeframe === "1m").length,
    0,
    "Non-displacement 1m micro-chop must not spam 1M MSS labels",
  );
  assert.equal(
    chopSnap.concepts.filter((c) => c.type === "mitigation_block" && c.timeframe === "1m").length,
    0,
    "Non-displacement 1m micro-chop must not spam 1M Mitigation blocks",
  );

  // 11b. Breaker Block tap reaction (zero lookahead: only after retest candle)
  const tBrk = etSec(2026, 12, 2, 10, 0);
  const brkBars: CandleData[] = [
    bar(tBrk + 0, 105, 106, 103, 104),
    bar(tBrk + 60, 104, 105, 100, 103),   // STL1 = 100
    bar(tBrk + 120, 103, 108, 102, 107), // confirms STL1
    bar(tBrk + 180, 107, 112, 106, 111), // STH1 = 112 (Bullish Breaker zone [106, 111])
    bar(tBrk + 240, 111, 111, 104, 105), // confirms STH1
    bar(tBrk + 300, 105, 106, 96, 98),   // sweeps STL1
    bar(tBrk + 360, 98, 116, 97, 115),   // Displacement MSS -> confirms Bullish Breaker at tBrk + 420
    bar(tBrk + 420, 115, 118, 114, 117), // no retest yet
    bar(tBrk + 480, 117, 117, 109, 115), // dips into Bullish Breaker [106, 111] and holds -> tap reaction!
  ];
  const beforeTap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": brkBars },
    replayTime: tBrk + 420,
    tickSize: 0.25,
  });
  assert.equal(
    beforeTap.reactions.filter((r) => r.kind === "tap" && r.conceptId.includes("breaker_block")).length,
    0,
    "Breaker tap note must not appear before the retest bar",
  );
  const afterTap = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": brkBars },
    replayTime: tBrk + 480,
    tickSize: 0.25,
  });
  assert.ok(
    afterTap.reactions.some((r) => r.kind === "tap" && r.headline.includes("Breaker") && r.time === tBrk + 480),
    "Breaker tap & hold reaction emitted at exact retest bar",
  );
}

// ---------------------------------------------------------------------------
// 12. Tier 3 Step C: ES vs NQ SMT (Zero Lookahead, Weighting, HTF Conflicts,
//     1m Mitigation Full-only Config, & Extensible NY Key-Level Registry)
// ---------------------------------------------------------------------------
{
  const { DEFAULT_CONCEPT_ENGINE_CONFIG } = await import("../../src/lib/concept-engine/config.ts");
  const { evaluateSmtSuite, findCorrelatedSymbol } = await import("../../src/lib/concept-engine/detectors/smt.ts");
  const { getConceptLesson } = await import("../../src/lib/concept-engine/mentor-knowledge.ts");

  // 12a. Confirmed review answers: 1m Mitigation Full-only + config-driven NY key-level registry
  assert.equal(DEFAULT_CONCEPT_ENGINE_CONFIG.density.minimal.show1mMitigationBlocks, false);
  assert.equal(DEFAULT_CONCEPT_ENGINE_CONFIG.density.normal.show1mMitigationBlocks, false);
  assert.equal(DEFAULT_CONCEPT_ENGINE_CONFIG.density.full.show1mMitigationBlocks, true);
  assert.ok(
    DEFAULT_CONCEPT_ENGINE_CONFIG.nyOpen.keyLevelRegistry.some((e) => e.id === "qualified_fpfvg" && e.requireQualified),
    "NY Open key-level registry is config-driven with qualified FPFVG",
  );

  // 12b. Instrument pairing & single-instrument graceful fallback
  assert.equal(findCorrelatedSymbol("MNQ", ["MNQ", "MES"]), "MES");
  assert.equal(findCorrelatedSymbol("NQ.F", ["NQ.F", "ES.F"]), "ES.F");
  assert.equal(findCorrelatedSymbol("YM", ["YM", "RTY"]), "RTY");
  assert.equal(findCorrelatedSymbol("MNQ", ["MNQ"]), null);
  const singleRes = evaluateSmtSuite("MNQ", null, {}, null, etSec(2026, 12, 4, 9, 40));
  assert.equal(singleRes.pairedSymbol, null);
  assert.equal(singleRes.primaryConcepts.length, 0);

  // 12c. Bearish 1m wick SMT + strict zero-lookahead prefix equivalence
  const t0 = etSec(2026, 12, 4, 9, 30);
  const mnq1m: CandleData[] = [
    bar(t0 + 0, 21000, 21010, 20995, 21008),
    bar(t0 + 60, 21008, 21030, 21005, 21020),  // STH1 = 21030 at t0+60
    bar(t0 + 120, 21020, 21022, 21002, 21005), // confirms STH1 at t0+180
    bar(t0 + 180, 21005, 21018, 21000, 21015),
    bar(t0 + 240, 21015, 21038, 21010, 21012), // 09:34: MNQ sweeps 21030 -> 21038 and closes bearish!
    bar(t0 + 300, 21012, 21014, 20990, 20992),
  ];
  const mes1m: CandleData[] = [
    bar(t0 + 0, 7000, 7004, 6998, 7003),
    bar(t0 + 60, 7003, 7012, 7002, 7008),      // STH1 = 7012 at t0+60
    bar(t0 + 120, 7008, 7009, 7000, 7002),     // confirms STH1 at t0+180
    bar(t0 + 180, 7002, 7007, 7001, 7006),
    bar(t0 + 240, 7006, 7010, 7002, 7003),     // 09:34: MES fails to take 7012 (lower high 7010) -> Bearish SMT!
    bar(t0 + 300, 7003, 7004, 6994, 6995),
  ];

  // At t0+240 (completing candle 09:34 has NOT closed yet, closes at t0+300): SMT MUST NOT appear
  const beforeClose = evaluateSmtSuite(
    "MNQ",
    "MES",
    { "1m": mnq1m.slice(0, 5) },
    { "1m": mes1m.slice(0, 5) },
    t0 + 240,
  );
  assert.equal(beforeClose.primaryConcepts.length, 0, "1m SMT must not appear before completing candle closes");

  // At t0+300 (09:34 candle closed): Bearish 1m SMT appears in BOTH panes + reaction note + Click-to-Learn
  const afterClose = evaluateSmtSuite(
    "MNQ",
    "MES",
    { "1m": mnq1m },
    { "1m": mes1m },
    t0 + 300,
  );
  assert.equal(afterClose.primaryConcepts.length, 1, "1m Bearish SMT emitted on MNQ pane");
  assert.equal(afterClose.peerConcepts.length, 1, "1m Bearish SMT emitted on MES pane");
  const smtP = afterClose.primaryConcepts[0];
  const smtC = afterClose.peerConcepts[0];
  assert.equal(smtP.direction, "bearish");
  assert.equal(smtP.label, "1m SMT");
  assert.equal(smtP.anchors?.p1, 21030);
  assert.equal(smtP.anchors?.p2, 21038);
  assert.equal(smtC.anchors?.p1, 7012);
  assert.equal(smtC.anchors?.p2, 7010);
  assert.equal(smtP.smtMeta?.sweeperSymbol, "MNQ");
  assert.equal(smtP.smtMeta?.nonSweeperSymbol, "MES");
  assert.ok(
    afterClose.primaryReactions.some((r) => r.kind === "smt_confirm" && r.headline.includes("MNQ swept the high, MES did not")),
    "SMT reaction note emitted with plain-language wording",
  );
  assert.ok(getConceptLesson(smtP).lectureRef.includes("SMT"), "Click-to-Learn SMT lesson wired");

  // Prefix-equivalence check across all steps
  for (let k = 1; k <= mnq1m.length; k++) {
    const rt = mnq1m[k - 1].time + 60;
    const pref = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m.slice(0, k) }, { "1m": mes1m.slice(0, k) }, rt);
    const full = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m }, { "1m": mes1m }, rt);
    assert.deepEqual(
      pref.primaryConcepts.map((c) => c.id),
      full.primaryConcepts.map((c) => c.id),
      `SMT prefix equivalence failed at k=${k}`,
    );
  }

  // 12d. Weighting order (1D > 4h > 1h > 15m > 5m > 1m) & HTF Conflict Resolution (4H overrides 1H)
  const w = DEFAULT_CONCEPT_ENGINE_CONFIG.smt.timeframeWeights;
  assert.ok(w["1D"] > w["4h"] && w["4h"] > w["1h"] && w["1h"] > w["15m"] && w["15m"] > w["5m"] && w["5m"] > w["1m"]);

  const h4Start = etSec(2026, 12, 2, 0, 0);
  const h4 = 4 * 3600;
  const mnq4h: CandleData[] = [
    bar(h4Start + 0 * h4, 20900, 20920, 20850, 20880),
    bar(h4Start + 1 * h4, 20880, 20890, 20800, 20840), // STL1 = 20800
    bar(h4Start + 2 * h4, 20840, 20920, 20830, 20910), // confirms STL1
    bar(h4Start + 3 * h4, 20910, 20930, 20860, 20870),
    bar(h4Start + 4 * h4, 20870, 20900, 20780, 20890), // sweeps 20800 -> bullish 4H SMT!
    bar(h4Start + 5 * h4, 20890, 20980, 20880, 20960),
  ];
  const mes4h: CandleData[] = [
    bar(h4Start + 0 * h4, 6940, 6950, 6920, 6930),
    bar(h4Start + 1 * h4, 6930, 6935, 6900, 6915),     // STL1 = 6900
    bar(h4Start + 2 * h4, 6915, 6945, 6912, 6940),     // confirms STL1
    bar(h4Start + 3 * h4, 6940, 6950, 6922, 6925),
    bar(h4Start + 4 * h4, 6925, 6940, 6910, 6935),     // higher low 6910 -> Bullish 4H SMT!
    bar(h4Start + 5 * h4, 6935, 6970, 6930, 6965),
  ];

  const h1Start = h4Start + 4 * h4;
  const h1 = 3600;
  const mnq1h: CandleData[] = [
    bar(h1Start + 0 * h1, 20900, 20915, 20890, 20910),
    bar(h1Start + 1 * h1, 20910, 20960, 20905, 20945), // STH1 = 20960
    bar(h1Start + 2 * h1, 20945, 20950, 20915, 20920), // confirms STH1
    bar(h1Start + 3 * h1, 20920, 20945, 20918, 20940),
    bar(h1Start + 4 * h1, 20940, 20975, 20930, 20932), // sweeps 20960 -> Bearish 1H SMT!
    bar(h1Start + 5 * h1, 20932, 20935, 20900, 20905),
  ];
  const mes1h: CandleData[] = [
    bar(h1Start + 0 * h1, 6940, 6948, 6935, 6945),
    bar(h1Start + 1 * h1, 6945, 6965, 6942, 6958),     // STH1 = 6965
    bar(h1Start + 2 * h1, 6958, 6960, 6946, 6948),     // confirms STH1
    bar(h1Start + 3 * h1, 6948, 6956, 6946, 6954),
    bar(h1Start + 4 * h1, 6954, 6962, 6948, 6950),     // lower high 6962 -> Bearish 1H SMT!
    bar(h1Start + 5 * h1, 6950, 6952, 6940, 6942),
  ];

  const conflictRes = evaluateSmtSuite(
    "MNQ",
    "MES",
    { "4h": mnq4h, "1h": mnq1h },
    { "4h": mes4h, "1h": mes1h },
    h1Start + 6 * h1,
  );
  assert.equal(conflictRes.dominantHtfDirection, "bullish", "4H Bullish SMT overrides 1H Bearish SMT");
  assert.ok(conflictRes.conflict?.hasConflict, "HTF conflict explicitly flagged");
  assert.equal(conflictRes.conflict?.winnerTf, "4h");
  assert.equal(conflictRes.conflict?.loserTf, "1h");
}

// ---------------------------------------------------------------------------
// 13. Tier 3 Step D: Guided NY 9:30 Open Checklist (Settle, A++, Key-Level
//     Registry Fallback, No Valid Setup, Zero Lookahead)
// ---------------------------------------------------------------------------
{
  const { evaluateSmtSuite } = await import("../../src/lib/concept-engine/detectors/smt.ts");
  const { evaluateNyOpenChecklist } = await import("../../src/lib/concept-engine/ny-open-checklist.ts");

  const t0 = etSec(2026, 12, 4, 9, 30);
  const h1Start = etSec(2026, 12, 4, 3, 0);
  const h1 = 3600;
  // 1H Bearish SMT backing
  const mnq1h: CandleData[] = [
    bar(h1Start + 0 * h1, 21000, 21015, 20990, 21010),
    bar(h1Start + 1 * h1, 21010, 21060, 21005, 21045), // STH1 = 21060
    bar(h1Start + 2 * h1, 21045, 21050, 21015, 21020),
    bar(h1Start + 3 * h1, 21020, 21045, 21018, 21040),
    bar(h1Start + 4 * h1, 21040, 21075, 21030, 21032), // sweeps 21060 -> Bearish 1H SMT!
    bar(h1Start + 5 * h1, 21032, 21035, 21000, 21005),
  ];
  const mes1h: CandleData[] = [
    bar(h1Start + 0 * h1, 7000, 7008, 6995, 7005),
    bar(h1Start + 1 * h1, 7005, 7025, 7002, 7018),     // STH1 = 7025
    bar(h1Start + 2 * h1, 7018, 7020, 7006, 7008),
    bar(h1Start + 3 * h1, 7008, 7016, 7006, 7014),
    bar(h1Start + 4 * h1, 7014, 7022, 7008, 7010),     // lower high 7022 -> Bearish 1H SMT!
    bar(h1Start + 5 * h1, 7010, 7012, 7000, 7002),
  ];

  // 1m Bearish SMT at 09:34 ET
  const mnq1m: CandleData[] = [
    bar(t0 + 0, 21000, 21010, 20995, 21008),   // 09:30
    bar(t0 + 60, 21008, 21030, 21005, 21020),  // 09:31 STH1 = 21030
    bar(t0 + 120, 21020, 21022, 21002, 21005), // 09:32
    bar(t0 + 180, 21005, 21018, 21000, 21015), // 09:33
    bar(t0 + 240, 21015, 21038, 21010, 21012), // 09:34 sweeps 21030 -> Bearish 1m SMT once closed at 09:35!
    bar(t0 + 300, 21012, 21014, 20980, 20982), // 09:35
  ];
  const mes1m: CandleData[] = [
    bar(t0 + 0, 7000, 7004, 6998, 7003),
    bar(t0 + 60, 7003, 7012, 7002, 7008),
    bar(t0 + 120, 7008, 7009, 7000, 7002),
    bar(t0 + 180, 7002, 7007, 7001, 7006),
    bar(t0 + 240, 7006, 7010, 7002, 7003),     // MES fails to sweep 7012 -> non-sweeper!
    bar(t0 + 300, 7003, 7004, 6990, 6992),
  ];

  // 13a. At 09:32 ET (inside settle window): MUST be "settling", Step 2 "waiting", Step 3 "not_yet" (zero lookahead!)
  const t932 = etSec(2026, 12, 4, 9, 32);
  const snap932 = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1m, "1h": mnq1h }, replayTime: t932, tickSize: 0.25 });
  const smt932 = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m, "1h": mnq1h }, { "1m": mes1m, "1h": mes1h }, t932);
  const cl932 = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snap932, peerSnapshot: null, smtSuite: smt932,
    primary1mCandles: mnq1m, peer1mCandles: mes1m, replayTime: t932, tickSize: 0.25,
  });
  assert.equal(cl932.overallStatus, "settling");
  assert.equal(cl932.steps[1].status, "waiting");
  assert.equal(cl932.steps[2].status, "not_yet");
  assert.equal(cl932.tradePlan, null, "No trade plan leaked during settle window");

  // 13b. At 09:35 ET (after 09:34 candle closed): Grade A++ Bearish Setup, non-sweeper = MES, RR >= 5
  const t935 = etSec(2026, 12, 4, 9, 35);
  const snap935 = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1m, "1h": mnq1h }, replayTime: t935, tickSize: 0.25 });
  const peer935 = evaluateConceptEngine({ symbol: "MES", candlesByTimeframe: { "1m": mes1m, "1h": mes1h }, replayTime: t935, tickSize: 0.25 });
  const smt935 = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m, "1h": mnq1h }, { "1m": mes1m, "1h": mes1h }, t935);
  const cl935 = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snap935, peerSnapshot: peer935, smtSuite: smt935,
    primary1mCandles: mnq1m, peer1mCandles: mes1m, replayTime: t935, tickSize: 0.25,
  });
  assert.equal(cl935.overallStatus, "setup_ready");
  assert.equal(cl935.grade, "A++");
  assert.equal(cl935.path, "htf_backed");
  assert.equal(cl935.tradePlan?.recommendedSymbol, "MES", "Entry recommended on sentiment side that did NOT take liquidity");
  assert.equal(cl935.steps[2].status, "met");
  assert.equal(cl935.steps[5].status, "met");

  // 13b-ii. Prefix-equivalence check on checklist at 09:32 ET (truncated vs full stream)
  const snap932Trunc = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1m.slice(0, 3), "1h": mnq1h }, replayTime: t932, tickSize: 0.25 });
  const smt932Trunc = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m.slice(0, 3), "1h": mnq1h }, { "1m": mes1m.slice(0, 3), "1h": mes1h }, t932);
  const cl932Trunc = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snap932Trunc, peerSnapshot: null, smtSuite: smt932Trunc,
    primary1mCandles: mnq1m.slice(0, 3), peer1mCandles: mes1m.slice(0, 3), replayTime: t932, tickSize: 0.25,
  });
  assert.deepEqual(
    cl932Trunc.steps.map((s) => ({ number: s.number, status: s.status })),
    cl932.steps.map((s) => ({ number: s.number, status: s.status })),
    "NY 9:30 checklist must be strictly prefix-equivalent (zero lookahead)",
  );

  // 13b-iii. Path B (Key-Level Registry fallback without HTF SMT -> Grade A)
  const prevDayBar = bar(etSec(2026, 12, 3, 15, 0), 21000, 21035, 20950, 21010); // PDH = 21035 tapped by 09:34 high 21038!
  const mnqPathB = [prevDayBar, ...mnq1m];
  const snapPathB = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnqPathB }, replayTime: t935, tickSize: 0.25 });
  const smtPathB = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m }, { "1m": mes1m }, t935);
  const clPathB = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapPathB, peerSnapshot: null, smtSuite: smtPathB,
    primary1mCandles: mnqPathB, peer1mCandles: mes1m, replayTime: t935, tickSize: 0.25,
  });
  assert.equal(clPathB.overallStatus, "setup_ready");
  assert.equal(clPathB.path, "key_level");
  assert.equal(clPathB.grade, "A", "Key-level fallback produces lower grade (A) than A++");
  assert.equal(clPathB.steps[2].status, "failed", "Step 3 (HTF-backed A++) failed when no HTF SMT");
  assert.equal(clPathB.steps[3].status, "met", "Step 4 (Key-Level registry fallback) met via PDH");

  // 13c. No valid setup after 11:30 ET when no divergence occurred
  const t1145 = etSec(2026, 12, 4, 11, 45);
  const flatBars = [bar(etSec(2026, 12, 4, 9, 30), 21000, 21005, 20995, 21002), bar(t1145, 21002, 21006, 20998, 21001)];
  const snapFlat = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": flatBars }, replayTime: t1145, tickSize: 0.25 });
  const smtFlat = evaluateSmtSuite("MNQ", "MES", { "1m": flatBars }, { "1m": flatBars }, t1145);
  const clNoSetup = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapFlat, peerSnapshot: null, smtSuite: smtFlat,
    primary1mCandles: flatBars, peer1mCandles: flatBars, replayTime: t1145, tickSize: 0.25,
  });
  assert.equal(clNoSetup.overallStatus, "no_valid_setup");
  assert.equal(clNoSetup.headline, "No valid setup");
  assert.ok(clNoSetup.noSetupReason && clNoSetup.noSetupReason.length > 0);
  assert.equal(clNoSetup.steps[2].status, "failed");
  assert.equal(clNoSetup.steps[3].status, "failed");

  // ---------------------------------------------------------------------------
  // 14. Tier 3 Step E: Light Trade Management Coaching & Post-Trade Review
  // ---------------------------------------------------------------------------
  const { evaluateLiveTradeCoaching, evaluateClosedTradeReview } = await import("../../src/lib/concept-engine/trade-coach.ts");

  const mockPos = {
    orderId: "pos-1",
    symbol: "MES",
    side: "sell" as const,
    quantity: 1,
    entryPrice: cl935.tradePlan!.entryPrice,
    entryTime: t935,
    stopLoss: cl935.tradePlan!.stopLoss,
    takeProfit: cl935.tradePlan!.targetPrice,
    unrealizedPnl: 250,
    mae: -20,
    mfe: 280,
  };
  const liveCoach = evaluateLiveTradeCoaching(mockPos, cl935.tradePlan!.entryPrice - 15, cl935);
  assert.equal(liveCoach.stopStatus, "good");
  assert.ok(liveCoach.liveR !== null && liveCoach.liveR > 0);
  assert.ok(liveCoach.plannedRR !== null && liveCoach.plannedRR >= 5);

  const mockClosed = {
    id: "t-1",
    orderId: "o-1",
    symbol: "MES",
    side: "sell" as const,
    quantity: 1,
    entryTime: t935,
    entryPrice: cl935.tradePlan!.entryPrice,
    exitTime: t935 + 900,
    exitPrice: cl935.tradePlan!.targetPrice,
    stopLoss: cl935.tradePlan!.stopLoss,
    takeProfit: cl935.tradePlan!.targetPrice,
    grossPnl: 1000,
    commission: 1.5,
    fees: 0.5,
    netPnl: 998,
    points: 40,
    ticks: 160,
    durationSeconds: 900,
    mae: -20,
    mfe: 1000,
  };
  const review = evaluateClosedTradeReview(mockClosed, cl935);
  assert.equal(review.planFollowed, "Followed");
  assert.ok(review.rrAchieved !== null && review.rrAchieved >= 5);
}

// ---------------------------------------------------------------------------
// 15. Pre-Merge Hardening Regression & Edge-Case Tests
// ---------------------------------------------------------------------------
{
  const { DEFAULT_CONCEPT_ENGINE_CONFIG } = await import("../../src/lib/concept-engine/config.ts");
  const { evaluateSmtSuite } = await import("../../src/lib/concept-engine/detectors/smt.ts");
  const { evaluateNyOpenChecklist } = await import("../../src/lib/concept-engine/ny-open-checklist.ts");
  const { evaluateClosedTradeReview } = await import("../../src/lib/concept-engine/trade-coach.ts");

  // 15a. Day 4 Regression: 1D Bearish overrides 4H Bullish -> Bullish 1m SMT CANNOT be A++
  const d0 = etSec(2026, 11, 25, 0, 0);
  const day = 86400;
  const mnq1D: CandleData[] = [
    bar(d0 + 0 * day, 21000, 21100, 20900, 21050),
    bar(d0 + 1 * day, 21050, 21300, 21000, 21200), // STH1 = 21300
    bar(d0 + 2 * day, 21200, 21220, 21020, 21050),
    bar(d0 + 3 * day, 21050, 21180, 21010, 21150),
    bar(d0 + 4 * day, 21150, 21360, 21100, 21120), // sweeps 21300 -> 1D Bearish SMT!
    bar(d0 + 5 * day, 21120, 21140, 20950, 20980),
  ];
  const mes1D: CandleData[] = [
    bar(d0 + 0 * day, 7000, 7030, 6970, 7015),
    bar(d0 + 1 * day, 7015, 7090, 7000, 7060),     // STH1 = 7090
    bar(d0 + 2 * day, 7060, 7065, 7005, 7015),
    bar(d0 + 3 * day, 7015, 7050, 7000, 7045),
    bar(d0 + 4 * day, 7045, 7080, 7020, 7025),     // lower high 7080 -> 1D Bearish SMT!
    bar(d0 + 5 * day, 7025, 7030, 6980, 6990),
  ];
  const h4Start = d0 + 4 * day;
  const h4 = 4 * 3600;
  const mnq4h: CandleData[] = [
    bar(h4Start + 0 * h4, 21000, 21020, 20950, 20980),
    bar(h4Start + 1 * h4, 20980, 20990, 20900, 20940), // STL1 = 20900
    bar(h4Start + 2 * h4, 20940, 21010, 20930, 21000),
    bar(h4Start + 3 * h4, 21000, 21020, 20960, 20970),
    bar(h4Start + 4 * h4, 20970, 20990, 20880, 20980), // sweeps 20900 -> 4H Bullish SMT!
    bar(h4Start + 5 * h4, 20980, 21040, 20970, 21030),
  ];
  const mes4h: CandleData[] = [
    bar(h4Start + 0 * h4, 6990, 7000, 6975, 6985),
    bar(h4Start + 1 * h4, 6985, 6990, 6960, 6972),     // STL1 = 6960
    bar(h4Start + 2 * h4, 6972, 6995, 6970, 6990),
    bar(h4Start + 3 * h4, 6990, 6998, 6978, 6980),
    bar(h4Start + 4 * h4, 6980, 6992, 6968, 6988),     // higher low 6968 -> 4H Bullish SMT!
    bar(h4Start + 5 * h4, 6988, 7010, 6985, 7005),
  ];

  // 1m BULLISH SMT at 09:34 ET (conflicts with winning 1D Bearish SMT!)
  const tOpen = etSec(2026, 12, 4, 9, 30);
  const mnq1mBull: CandleData[] = [
    bar(tOpen + 0, 21000, 21005, 20995, 20998),
    bar(tOpen + 60, 20998, 21002, 20980, 20990),  // STL1 = 20980
    bar(tOpen + 120, 20990, 21004, 20988, 21000),
    bar(tOpen + 180, 21000, 21002, 20986, 20988),
    bar(tOpen + 240, 20988, 20996, 20972, 20994), // 09:34 sweeps 20980 -> 1m Bullish SMT!
    bar(tOpen + 300, 20994, 21010, 20992, 21008),
  ];
  const mes1mBull: CandleData[] = [
    bar(tOpen + 0, 7000, 7002, 6998, 6999),
    bar(tOpen + 60, 6999, 7001, 6990, 6995),      // STL1 = 6990
    bar(tOpen + 120, 6995, 7002, 6994, 7000),
    bar(tOpen + 180, 7000, 7001, 6994, 6995),
    bar(tOpen + 240, 6995, 6999, 6992, 6998),     // higher low 6992 -> 1m Bullish SMT!
    bar(tOpen + 300, 6998, 7006, 6997, 7005),
  ];

  const t935 = etSec(2026, 12, 4, 9, 35);
  const smtConflict = evaluateSmtSuite(
    "MNQ", "MES",
    { "1m": mnq1mBull, "4h": mnq4h, "1D": mnq1D },
    { "1m": mes1mBull, "4h": mes4h, "1D": mes1D },
    t935,
  );
  assert.equal(smtConflict.dominantHtfDirection, "bearish", "1D Bearish must override 4H Bullish");
  const snapConflict = evaluateConceptEngine({
    symbol: "MNQ",
    candlesByTimeframe: { "1m": mnq1mBull, "4h": mnq4h, "1D": mnq1D },
    replayTime: t935,
    tickSize: 0.25,
  });
  const clConflict = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapConflict, peerSnapshot: null,
    smtSuite: smtConflict, primary1mCandles: mnq1mBull, peer1mCandles: mes1mBull,
    replayTime: t935, tickSize: 0.25,
  });
  assert.notEqual(clConflict.grade, "A++", "Bullish 1m SMT conflicting with winning 1D Bearish HTF MUST NEVER be A++");
  assert.equal(clConflict.steps[2].status, "failed", "Step 3 must fail when 1m SMT conflicts with winning HTF");

  // 15b. Config maxIntradayTargetRR (default 15R vs null no-cap) & Step 6 "Met with limited room (X.XR)"
  assert.equal(DEFAULT_CONCEPT_ENGINE_CONFIG.nyOpen.maxIntradayTargetRR, 15, "Default cap is 15R");
  assert.equal(DEFAULT_CONCEPT_ENGINE_CONFIG.nyOpen.limitedRoomMinRR, 1.5, "Limited room floor is 1.5R");

  // Build a bearish setup where entry = 7003, stop = 7010.5 (risk = 7.5), and nearest PDL = 6980 (~3.1R < 5R)
  const prevDayLimited = bar(etSec(2026, 12, 3, 14, 0), 7000, 7015, 6980, 7005); // PDL = 6980 -> 3.1R from 7003
  const mes1mBear: CandleData[] = [
    prevDayLimited,
    bar(tOpen + 0, 7000, 7004, 6998, 7003),
    bar(tOpen + 60, 7003, 7012, 7002, 7008),
    bar(tOpen + 120, 7008, 7009, 7000, 7002),
    bar(tOpen + 180, 7002, 7007, 7001, 7006),
    bar(tOpen + 240, 7006, 7010, 7002, 7003),
    bar(tOpen + 300, 7003, 7004, 6990, 6992),
  ];
  const mnq1mBear: CandleData[] = [
    bar(tOpen + 0, 21000, 21010, 20995, 21008),
    bar(tOpen + 60, 21008, 21030, 21005, 21020),
    bar(tOpen + 120, 21020, 21022, 21002, 21005),
    bar(tOpen + 180, 21005, 21018, 21000, 21015),
    bar(tOpen + 240, 21015, 21038, 21010, 21012),
    bar(tOpen + 300, 21012, 21014, 20980, 20982),
  ];
  const smtBear = evaluateSmtSuite(
    "MNQ", "MES",
    { "1m": mnq1mBear, "1D": mnq1D },
    { "1m": mes1mBear, "1D": mes1D },
    t935,
  );
  const snapP = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1mBear, "1D": mnq1D }, replayTime: t935, tickSize: 0.25 });
  const snapC = evaluateConceptEngine({ symbol: "MES", candlesByTimeframe: { "1m": mes1mBear, "1D": mes1D }, replayTime: t935, tickSize: 0.25 });
  const clLimited = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapP, peerSnapshot: snapC,
    smtSuite: smtBear, primary1mCandles: mnq1mBear, peer1mCandles: mes1mBear,
    replayTime: t935, tickSize: 0.25,
  });
  assert.equal(clLimited.steps[5].status, "met", "Step 6 meets with limited room when nearest liquidity is ~3R (Month 02 Lec 03)");
  assert.ok(clLimited.steps[5].reason.includes("Met with limited room"), "Step 6 reason explicitly says Met with limited room");
  assert.equal(clLimited.tradePlan?.limitedRoom, true, "tradePlan.limitedRoom flagged true");

  // Verify maxIntradayTargetRR: null ("no cap") allows a 20R target while default 15R caps it
  const prevDayFar = bar(etSec(2026, 12, 3, 14, 0), 7000, 7015, 6850, 7005); // PDL = 6850 -> ~20.4R from 7003
  const mes1mFar = [prevDayFar, ...mes1mBear.slice(1)];
  const snapCFar = evaluateConceptEngine({ symbol: "MES", candlesByTimeframe: { "1m": mes1mFar, "1D": mes1D }, replayTime: t935, tickSize: 0.25 });
  const clCapped = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapP, peerSnapshot: snapCFar,
    smtSuite: smtBear, primary1mCandles: mnq1mBear, peer1mCandles: mes1mFar,
    replayTime: t935, tickSize: 0.25,
  }, DEFAULT_CONCEPT_ENGINE_CONFIG);
  const clUncapped = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: snapP, peerSnapshot: snapCFar,
    smtSuite: smtBear, primary1mCandles: mnq1mBear, peer1mCandles: mes1mFar,
    replayTime: t935, tickSize: 0.25,
  }, { ...DEFAULT_CONCEPT_ENGINE_CONFIG, nyOpen: { ...DEFAULT_CONCEPT_ENGINE_CONFIG.nyOpen, maxIntradayTargetRR: null } });
  assert.equal(clCapped.tradePlan?.plannedRR, 5, "Default 15R cap projects 5R instead of 20R pool");
  assert.ok((clUncapped.tradePlan?.plannedRR ?? 0) > 15, "maxIntradayTargetRR: null allows uncapped >15R target");

  // 15c. Edge Cases: Missing candles / data gaps & Half-session day
  const emptySnap = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": [] }, replayTime: t935, tickSize: 0.25 });
  const emptySmt = evaluateSmtSuite("MNQ", "MES", { "1m": [] }, { "1m": [] }, t935);
  const emptyCl = evaluateNyOpenChecklist({
    primarySymbol: "MNQ", peerSymbol: "MES", primarySnapshot: emptySnap, peerSnapshot: null,
    smtSuite: emptySmt, primary1mCandles: [], peer1mCandles: [], replayTime: t935, tickSize: 0.25,
  });
  assert.equal(emptyCl.overallStatus, "scanning");
  assert.equal(emptyCl.steps.length, 6);

  // Data gap + Half-session day (bars stop at 13:00 ET)
  const halfDayBars: CandleData[] = [
    bar(etSec(2026, 11, 27, 9, 30), 21000, 21010, 20995, 21005),
    // 45-minute data gap
    bar(etSec(2026, 11, 27, 10, 15), 21020, 21035, 21015, 21030),
    bar(etSec(2026, 11, 27, 13, 0), 21040, 21045, 21030, 21035),
  ];
  const halfSnap = evaluateConceptEngine({
    symbol: "MNQ", candlesByTimeframe: { "1m": halfDayBars },
    replayTime: etSec(2026, 11, 27, 13, 0), tickSize: 0.25,
  });
  assert.ok(halfSnap.concepts.every((c) => Number.isFinite(c.high) && Number.isFinite(c.low)), "No NaN on data gaps / half-session day");

  // 15d. Edge Case: Switching instruments mid-replay (MES primary <-> MNQ peer) & Jump Back/Forward Determinism
  const smtSwapped = evaluateSmtSuite(
    "MES", "MNQ",
    { "1m": mes1mBear, "1D": mes1D },
    { "1m": mnq1mBear, "1D": mnq1D },
    t935,
  );
  const clSwapped = evaluateNyOpenChecklist({
    primarySymbol: "MES", peerSymbol: "MNQ", primarySnapshot: snapC, peerSnapshot: snapP,
    smtSuite: smtSwapped, primary1mCandles: mes1mBear, peer1mCandles: mnq1mBear,
    replayTime: t935, tickSize: 0.25,
  });
  assert.equal(clSwapped.grade, clLimited.grade, "Switching primary/peer instruments preserves grade");
  assert.equal(clSwapped.tradePlan?.recommendedSymbol, "MES", "Recommended non-sweeping symbol stays MES after swap");

  // Jump forward -> backward -> forward produces identical snapshot & checklist
  const snapBack = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1mBear, "1D": mnq1D }, replayTime: etSec(2026, 12, 4, 9, 32), tickSize: 0.25 });
  const snapForwardAgain = evaluateConceptEngine({ symbol: "MNQ", candlesByTimeframe: { "1m": mnq1mBear, "1D": mnq1D }, replayTime: t935, tickSize: 0.25 });
  assert.ok(snapBack.concepts.every((c) => c.confirmedAt <= etSec(2026, 12, 4, 9, 32)), "Jumping backwards hides future concepts");
  assert.deepEqual(
    snapForwardAgain.concepts.map((c) => c.id),
    snapP.concepts.map((c) => c.id),
    "Jumping backwards then forwards is 100% deterministic",
  );

  // 15e. Edge Case: Closed trade with partial exits (3 scale-out legs sharing orderId)
  const leg1 = {
    id: "trd-p1", orderId: "ord-scale-1", symbol: "MES", side: "sell" as const, quantity: 1,
    entryTime: t935, entryPrice: 7003, exitTime: t935 + 300, exitPrice: 6995.5, // +1.0R
    stopLoss: 7010.5, takeProfit: null, grossPnl: 37.5, commission: 1, fees: 0.5, netPnl: 36,
    ticks: 30, points: 7.5, durationSeconds: 300, mae: -5, mfe: 40,
  };
  const leg2 = {
    ...leg1, id: "trd-p2", quantity: 1, exitTime: t935 + 600, exitPrice: 6988, // +2.0R
    points: 15, ticks: 60, grossPnl: 75, netPnl: 73.5, durationSeconds: 600,
  };
  const leg3 = {
    ...leg1, id: "trd-p3", quantity: 1, exitTime: t935 + 900, exitPrice: 6980.5, // +3.0R
    points: 22.5, ticks: 90, grossPnl: 112.5, netPnl: 111, durationSeconds: 900,
  };
  const partialReview = evaluateClosedTradeReview(leg3, clLimited, DEFAULT_CONCEPT_ENGINE_CONFIG, [leg1, leg2, leg3]);
  assert.equal(partialReview.planFollowed, "Followed");
  assert.equal(partialReview.rrAchieved, 2, "Blended R:R across 1R + 2R + 3R equal legs = +2.0R");
  assert.ok(partialReview.partialsVerdict.includes("3 exits"), "Partial review acknowledges multi-leg scale-out");
  assert.ok(partialReview.summary.includes("blended across 3 exits"), "Summary reflects blended multi-leg exit");
}

console.log("concept-engine Tier 1 + Trimmed Tier 2 + Teaching Layer + Tier 3 (C + D + E) + Hardening tests passed");
