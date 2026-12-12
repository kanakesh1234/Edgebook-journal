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
    replayTime: tIntraday + 60,
    tickSize: 0.25,
  });
  assert.equal(viSnap.concepts.filter((c) => c.type === "volume_imbalance").length, 1, "1m Volume Imbalance still detected");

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

console.log("concept-engine Tier 1 + Trimmed Tier 2 + Teaching Layer + Review Regression tests passed");
