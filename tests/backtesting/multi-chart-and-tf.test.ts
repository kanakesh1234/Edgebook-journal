import { strict as assert } from "node:assert";
import { parseIntervalInput, createDefaultPanes, DEFAULT_PANE_SCALE } from "../../src/lib/backtesting/layouts.ts";
import {
  buildProjectedTimeframeBase,
  projectCandlesForTimeframe,
  sliceProjectedCandles,
} from "../../src/lib/backtesting/engine/candle-aggregator.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";
import { resolve, type RenderEnv } from "../../src/components/backtesting/drawings/render.ts";
import { Projector } from "../../src/components/backtesting/drawings/projector.ts";
import type { CandleData } from "../../src/lib/backtesting/data/types.ts";
import type { DrawingObject } from "../../src/lib/backtesting/types.ts";

// 1. Interval parser (TradingView keyboard shortcuts)
{
  assert.equal(parseIntervalInput("1"), "1m");
  assert.equal(parseIntervalInput("2"), "2m");
  assert.equal(parseIntervalInput("3"), "3m");
  assert.equal(parseIntervalInput("5"), "5m");
  assert.equal(parseIntervalInput("10"), "10m");
  assert.equal(parseIntervalInput("15"), "15m");
  assert.equal(parseIntervalInput("15m"), "15m");
  assert.equal(parseIntervalInput("15min"), "15m");
  assert.equal(parseIntervalInput(" 15 MIN "), "15m");
  assert.equal(parseIntervalInput("30m"), "30m");
  assert.equal(parseIntervalInput("60"), "1h");
  assert.equal(parseIntervalInput("1h"), "1h");
  assert.equal(parseIntervalInput("1hr"), "1h");
  assert.equal(parseIntervalInput("120"), "2h");
  assert.equal(parseIntervalInput("240"), "4h");
  assert.equal(parseIntervalInput("4h"), "4h");
  assert.equal(parseIntervalInput("d"), "1D");
  assert.equal(parseIntervalInput("1d"), "1D");
  assert.equal(parseIntervalInput("1D"), "1D");
  assert.equal(parseIntervalInput("daily"), "1D");
  assert.equal(parseIntervalInput("1s"), "1s");
  assert.equal(parseIntervalInput("5sec"), "5s");
  assert.equal(parseIntervalInput("30s"), "30s");
  assert.equal(parseIntervalInput(""), null);
  assert.equal(parseIntervalInput("7m"), null);
  assert.equal(parseIntervalInput("foo"), null);
}

// 2. Zero-future-leak projection & incremental slice equality across timeframes
{
  const day0 = Math.floor(Date.UTC(2026, 5, 14, 0, 0, 0) / 1000);
  const day1 = Math.floor(Date.UTC(2026, 5, 15, 0, 0, 0) / 1000);
  const start = day1 + 13 * 3600 + 30 * 60; // 13:30 UTC (09:30 NY)

  // Daily history deliberately includes a fake day1 bar with high=99999 — must be stripped!
  const dailyHist: CandleData[] = [
    { time: day0, open: 20000, high: 20100, low: 19950, close: 20080, volume: 1000 },
    { time: day1, open: 10000, high: 99999, low: 10000, close: 55555, volume: 99999 },
  ];

  // 90 1m bars on day1 (13:30 .. 14:59 UTC)
  const base1m: CandleData[] = Array.from({ length: 90 }, (_, i) => ({
    time: start + i * 60,
    open: 21000 + i,
    high: 21005 + i * 2,
    low: 20995 + i,
    close: 21002 + i,
    volume: 10,
  }));

  const hist1m: CandleData[] = [
    { time: start - 120, open: 20980, high: 20990, low: 20970, close: 20985, volume: 5 },
    { time: start - 60, open: 20985, high: 20995, low: 20980, close: 20992, volume: 7 },
  ];

  const tMid = start + 19 * 60; // 13:49 UTC -> partial 15m bar (13:45..13:49) and partial 1D bar
  for (const tf of ["1m", "5m", "15m", "1h", "1D"] as const) {
    const direct = projectCandlesForTimeframe(base1m, hist1m, dailyHist, tf, tMid);
    const fast = sliceProjectedCandles(buildProjectedTimeframeBase(base1m, hist1m, dailyHist, tf), tMid);
    assert.deepEqual(fast, direct, `O(log N) slice matches full aggregation for ${tf}`);

    if (tf === "1D") {
      // Only day0 comes from dailyHist; day1 is constructed strictly from revealed 1m + hist1m up to tMid
      assert.equal(direct.length, 2);
      assert.equal(direct[0].time, day0);
      assert.equal(direct[1].time, day1);
      assert.ok(direct[1].high < 22000, "Future daily bar high=99999 must never leak");
      assert.equal(direct[1].open, 20980);
      assert.equal(direct[1].close, base1m[19].close);
    }
  }
}

// 3. Multi-pane store & persistence layout management
{
  const st = useBacktest.getState();
  st.reset();
  st.initSession({
    sessionName: "Multi Chart Test",
    instrumentSymbol: "MNQ",
    instruments: ["MNQ", "MES"],
    accountType: "personal",
    startingBalance: 50_000,
    currency: "USD",
    periodStartUtc: "2026-06-15T13:30:00.000Z",
    periodEndUtc: "2026-06-19T20:00:00.000Z",
    sessionId: "new-york",
    timeframe: "15m",
  });

  assert.equal(useBacktest.getState().layout, "1");
  assert.equal(useBacktest.getState().panes.length, 1);

  st.setLayout("2v");
  assert.equal(useBacktest.getState().layout, "2v");
  assert.equal(useBacktest.getState().panes.length, 2);
  assert.equal(useBacktest.getState().panes[0].symbol, "MNQ");
  assert.equal(useBacktest.getState().panes[1].symbol, "MES");
  assert.equal(useBacktest.getState().activePaneId, "pane-1");

  // Switch active pane to pane-2 and change timeframe -> pane-1 remains 15m
  useBacktest.getState().setActivePane("pane-2");
  assert.equal(useBacktest.getState().activeInstrument, "MES");
  useBacktest.getState().changeTimeframe("1D");
  assert.equal(useBacktest.getState().timeframe, "1D");
  assert.equal(useBacktest.getState().panes[0].timeframe, "15m");
  assert.equal(useBacktest.getState().panes[1].timeframe, "1D");

  // ArrowUp/ArrowDown cycle through full futures watchlist
  const before = useBacktest.getState().activeInstrument;
  useBacktest.getState().cyclePaneSymbol(1);
  const after = useBacktest.getState().activeInstrument;
  assert.notEqual(after, before);
  useBacktest.getState().cyclePaneSymbol(-1);
  assert.equal(useBacktest.getState().activeInstrument, before);

  // Expand / Restore layout preserves all panes & timeframes intact
  assert.equal(useBacktest.getState().expandedPaneId, null);
  useBacktest.getState().expandPane("pane-1");
  assert.equal(useBacktest.getState().expandedPaneId, "pane-1");
  assert.equal(useBacktest.getState().activePaneId, "pane-1");
  assert.equal(useBacktest.getState().panes[1].symbol, "MES");
  assert.equal(useBacktest.getState().panes[1].timeframe, "1D");
  useBacktest.getState().restoreLayout();
  assert.equal(useBacktest.getState().expandedPaneId, null);
  assert.equal(useBacktest.getState().panes.length, 2);

  // Check createDefaultPanes retains existing pane configs cleanly
  const panes4 = createDefaultPanes(4, useBacktest.getState().panes, "MNQ", "15m", "candlestick", DEFAULT_PANE_SCALE, ["MNQ", "MES", "NQ", "ES"]);
  assert.equal(panes4.length, 4);
  assert.equal(panes4[0].timeframe, "15m");
  assert.equal(panes4[1].timeframe, "1D");
  st.reset();
}

// 4. Cross-timeframe horizontal-line & far-left 1D drawing projection
{
  const times = [1_700_000_000, 1_700_000_060, 1_700_000_120];
  const mockChart = {
    timeScale: () => ({
      logicalToCoordinate: (l: number) => (l < -1000 ? null : 100 + l * 10),
      getVisibleLogicalRange: () => ({ from: -10, to: 10 }),
      coordinateToLogical: (x: number) => (x - 100) / 10,
    }),
    paneSize: () => ({ width: 800, height: 400 }),
  };
  const mockSeries = {
    priceToCoordinate: (p: number) => 200 - (p - 20000),
    coordinateToPrice: (y: number) => 20000 + (200 - y),
  };
  const proj = new Projector({
    chart: mockChart as never,
    series: mockSeries as never,
    getTimes: () => times,
    getCandles: () => [],
    getBarSec: () => 60,
  });
  const env: RenderEnv = { proj, w: 800, h: 400, tick: 0.25, pointValue: 2, dark: true };

  // Horizontal line drawn 180 days before 1m bars still resolves cleanly (never drops!)
  const hLine: DrawingObject = {
    id: "h1",
    type: "horizontal-line",
    points: [{ time: times[0] - 180 * 86400, price: 20010 }],
    color: "#2962ff",
    lineWidth: 1,
  };
  const resolvedH = resolve(hLine, env);
  assert.ok(resolvedH !== null && resolvedH.length === 1);
  assert.equal(resolvedH[0].y, 190);

  // Trendline anchored far left falls back through visible logical range projection
  const tLine: DrawingObject = {
    id: "t1",
    type: "trend-line",
    points: [
      { time: times[0] - 5 * 86400, price: 20000 },
      { time: times[1], price: 20020 },
    ],
    color: "#2962ff",
    lineWidth: 1,
  };
  const resolvedT = resolve(tLine, env);
  assert.ok(resolvedT !== null && resolvedT.length === 2);
}

console.log("multi-chart-and-tf.test.ts: all checks passed");
