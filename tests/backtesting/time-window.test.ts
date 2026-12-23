import { strict as assert } from "node:assert";
import type { CandleData } from "../../src/lib/backtesting/data/types.ts";
import { validateBacktestConfig } from "../../src/lib/backtesting/sessions.ts";
import { sessionToSummary, type PersistedSession } from "../../src/lib/backtesting/persistence.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";
import {
  DEFAULT_DAILY_WINDOW,
  FULL_DAY_WINDOW,
  findAdjacentWindowSessionStart,
  findFirstWindowBar,
  findNextWindowBar,
  findPrevWindowBar,
  formatTimeWindowCompact,
  formatWindowTransitionToast,
  isOvernightWindow,
  isUtcInDailyWindow,
  resolvePeriodForWindowUtc,
  resolveWindowFromConfig,
  validateDailyWindow,
  windowDurationMinutes,
} from "../../src/lib/backtesting/time-window.ts";
import type { DailyTimeWindow } from "../../src/lib/backtesting/types.ts";
import { buildWindowFilterOptions, filterSessions } from "../../src/components/lab/lab-model.ts";
import { zonedToUtc } from "../../src/lib/tz.ts";

function makeBar(unixSec: number, close: number): CandleData {
  return {
    time: unixSec,
    open: close,
    high: close + 5,
    low: close - 5,
    close,
    volume: 100,
  };
}

// 1) Config validation without sessionId (Market removed) & legacy migration
{
  const ok = validateBacktestConfig({
    accountType: "personal",
    instrumentSymbol: "NQ",
    periodStartUtc: "2024-01-08T00:00:00Z",
    periodEndUtc: "2024-01-12T23:59:59Z",
    timeframe: "5m",
    startingBalance: 50000,
    dailyWindow: {
      presetId: "ny_kz",
      startTime: "08:30",
      endTime: "11:30",
      timeZone: "America/New_York",
      fullDay: false,
      flattenAtEnd: true,
    },
  });
  assert.deepEqual(ok, [], "config without Market sessionId validates cleanly");

  const zeroWin = validateBacktestConfig({
    accountType: "personal",
    instrumentSymbol: "NQ",
    periodStartUtc: "2024-01-08T00:00:00Z",
    periodEndUtc: "2024-01-12T23:59:59Z",
    timeframe: "5m",
    startingBalance: 50000,
    dailyWindow: {
      presetId: "custom",
      startTime: "09:30",
      endTime: "09:30",
      timeZone: "America/New_York",
      fullDay: false,
      flattenAtEnd: true,
    },
  });
  assert.ok(zeroWin.length > 0, "zero-length daily window is rejected");

  const shortWin = validateDailyWindow({
    fullDay: false,
    startTime: "09:30",
    endTime: "09:34",
  });
  assert.ok(shortWin?.includes("5 minutes"), "< 5 minute window rejected");

  const exactFiveMin = validateDailyWindow({
    fullDay: false,
    startTime: "09:30",
    endTime: "09:35",
  });
  assert.equal(exactFiveMin, null, "exact 5 minute window accepted");

  // Legacy Market-only session opens as Full day
  const migrated = resolveWindowFromConfig({ sessionId: "new-york" });
  assert.equal(migrated.fullDay, true);
  assert.equal(formatTimeWindowCompact(migrated), "Full day");

  // Legacy custom journal replay session preserves custom window
  const migratedCustom = resolveWindowFromConfig({
    sessionId: "custom",
    customSession: { startTime: "08:37", endTime: "11:12", timezone: "America/New_York" },
  });
  assert.equal(migratedCustom.fullDay, false);
  assert.equal(migratedCustom.startTime, "08:37");
  assert.equal(migratedCustom.endTime, "11:12");
}

// 2) Overnight windows, custom minute offsets, and IANA DST transitions
{
  assert.equal(isOvernightWindow("20:00", "00:00"), true);
  assert.equal(windowDurationMinutes("20:00", "00:00"), 240);
  assert.equal(isOvernightWindow("22:00", "02:00"), true);
  assert.equal(windowDurationMinutes("22:00", "02:00"), 240);
  assert.equal(isOvernightWindow("08:37", "11:12"), false);
  assert.equal(windowDurationMinutes("08:37", "11:12"), 155);

  const nyKz: DailyTimeWindow = {
    presetId: "ny_kz",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: "America/New_York",
    fullDay: false,
    flattenAtEnd: true,
  };

  // EST (winter): 08:30 ET == 13:30 UTC; 11:30 ET == 16:30 UTC
  const estInStart = zonedToUtc("2024-01-10", "08:30:00", "America/New_York")!.getTime() / 1000;
  const estOutEnd = zonedToUtc("2024-01-10", "11:30:00", "America/New_York")!.getTime() / 1000;
  assert.equal(isUtcInDailyWindow(estInStart - 60, nyKz), false);
  assert.equal(isUtcInDailyWindow(estInStart, nyKz), true);
  assert.equal(isUtcInDailyWindow(estOutEnd - 60, nyKz), true);
  assert.equal(isUtcInDailyWindow(estOutEnd, nyKz), false, "end boundary is exclusive [start, end)");

  // EDT (summer DST): 08:30 ET == 12:30 UTC; 11:30 ET == 15:30 UTC
  const edtInStart = zonedToUtc("2024-07-10", "08:30:00", "America/New_York")!.getTime() / 1000;
  const edtOutEnd = zonedToUtc("2024-07-10", "11:30:00", "America/New_York")!.getTime() / 1000;
  assert.equal(isUtcInDailyWindow(edtInStart - 60, nyKz), false);
  assert.equal(isUtcInDailyWindow(edtInStart, nyKz), true);
  assert.equal(isUtcInDailyWindow(edtOutEnd, nyKz), false);

  // Overnight window 22:00 -> 02:00 ET
  const overnightWin: DailyTimeWindow = {
    presetId: "custom",
    startTime: "22:00",
    endTime: "02:00",
    timeZone: "America/New_York",
    fullDay: false,
    flattenAtEnd: true,
  };
  const nightIn = zonedToUtc("2024-01-10", "23:15:00", "America/New_York")!.getTime() / 1000;
  const afterMidnightIn = zonedToUtc("2024-01-11", "01:45:00", "America/New_York")!.getTime() / 1000;
  const afterMidnightOut = zonedToUtc("2024-01-11", "02:00:00", "America/New_York")!.getTime() / 1000;
  assert.equal(isUtcInDailyWindow(nightIn, overnightWin), true);
  assert.equal(isUtcInDailyWindow(afterMidnightIn, overnightWin), true);
  assert.equal(isUtcInDailyWindow(afterMidnightOut, overnightWin), false);

  const period = resolvePeriodForWindowUtc("2024-01-10", "2024-01-10", overnightWin);
  assert.ok(period?.endUtc.startsWith("2024-01-11T"), "overnight window expands period end into next morning");
}

// 3) Bar navigation helpers inside [start, end)
{
  const win: DailyTimeWindow = {
    presetId: "ny_kz",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: "America/New_York",
    fullDay: false,
    flattenAtEnd: true,
  };
  const d1Pre = zonedToUtc("2024-01-08", "08:00:00", "America/New_York")!.getTime() / 1000;
  const d1Start = zonedToUtc("2024-01-08", "08:30:00", "America/New_York")!.getTime() / 1000;
  const d1Mid = zonedToUtc("2024-01-08", "10:00:00", "America/New_York")!.getTime() / 1000;
  const d1Close = zonedToUtc("2024-01-08", "11:30:00", "America/New_York")!.getTime() / 1000;
  const d3Start = zonedToUtc("2024-01-10", "08:30:00", "America/New_York")!.getTime() / 1000;

  const bars = [
    makeBar(d1Pre, 20000),
    makeBar(d1Start, 20010),
    makeBar(d1Mid, 20020),
    makeBar(d1Close, 20030), // outside [08:30, 11:30)
    makeBar(d3Start, 20050),
  ];

  assert.equal(findFirstWindowBar(bars, win), d1Start);
  assert.equal(findNextWindowBar(bars, d1Mid, win), d3Start, "skips outside bar at 11:30");
  assert.equal(findPrevWindowBar(bars, d3Start, win), d1Mid, "steps back over gap into previous window");
  assert.equal(findAdjacentWindowSessionStart(bars, d1Start, 1, win), d3Start);
  assert.equal(findAdjacentWindowSessionStart(bars, d3Start, -1, win), d1Start);
  assert.match(formatWindowTransitionToast(d3Start, win), /Window closed · next session/);
}

// 4) Store replay engine: flattenAtEnd ON vs OFF, jump to next window, skip empty day notice once
{
  const S = () => useBacktest.getState();
  const winFlatten: DailyTimeWindow = {
    presetId: "ny_kz",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: "America/New_York",
    fullDay: false,
    flattenAtEnd: true,
  };

  const d1Pre = zonedToUtc("2024-01-08", "08:00:00", "America/New_York")!.getTime() / 1000;
  const d1Start = zonedToUtc("2024-01-08", "08:30:00", "America/New_York")!.getTime() / 1000;
  const d1Last = zonedToUtc("2024-01-08", "11:25:00", "America/New_York")!.getTime() / 1000;
  const d1Post = zonedToUtc("2024-01-08", "11:30:00", "America/New_York")!.getTime() / 1000;
  // Day 2 (2024-01-09) has only out-of-window bars -> no data inside window -> skipped cleanly
  const d2Out = zonedToUtc("2024-01-09", "14:00:00", "America/New_York")!.getTime() / 1000;
  const d3Start = zonedToUtc("2024-01-10", "08:30:00", "America/New_York")!.getTime() / 1000;
  const d3Mid = zonedToUtc("2024-01-10", "09:30:00", "America/New_York")!.getTime() / 1000;

  const bars = [
    makeBar(d1Pre, 20000),
    makeBar(d1Start, 20010),
    makeBar(d1Last, 20025),
    makeBar(d1Post, 20100), // outside window — must never fill or appear as active clock
    makeBar(d2Out, 20200),  // outside window
    makeBar(d3Start, 20040),
    makeBar(d3Mid, 20060),
  ];

  S().initSession({
    instrumentSymbol: "NQ",
    sessionName: "NY KZ Test",
    instruments: ["NQ"],
    accountType: "personal",
    startingBalance: 50000,
    currency: "USD",
    periodStartUtc: "2024-01-08T00:00:00Z",
    periodEndUtc: "2024-01-10T23:59:59Z",
    timeframe: "5m",
    dailyWindow: winFlatten,
  });
  S().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: d1Start, status: "paused" });
  S().updateVisibleCandles();

  // Open a position inside Day 1 window at 08:30 (20010)
  S().placeOrder("buy", 1);
  assert.equal(S().openPositions.length, 1);

  // Step to d1Last (11:25)
  S().advanceClock();
  assert.equal(S().currentTime, d1Last);
  assert.equal(S().openPositions.length, 1);

  // Advance across window boundary: must flatten open position at 11:25 (20025), skip d1Post & d2Out, land on d3Start
  S().advanceClock();
  assert.equal(S().currentTime, d3Start, "clock jumps directly to next day window start");
  assert.equal(S().openPositions.length, 0, "flattenAtEnd=true closes open positions on window close");
  assert.equal(S().closedTrades.length, 1);
  assert.equal(S().closedTrades[0]?.exitPrice, 20025, "flattened at last in-window bar close, not d1Post");
  assert.ok(
    S().killZoneTransition?.label.includes("Window closed · next session"),
    "window close transition toast shown",
  );
  assert.ok(
    S().killZoneTransition?.label.includes("skipped day with no data"),
    "empty window day skip noted once",
  );
  assert.equal(S().skippedWindowNoticeShown, true, "empty window day skip noted once");

  // stepBack from d3Start lands back on d1Last
  S().stepBack();
  assert.equal(S().currentTime, d1Last, "stepBack skips outside bars and returns to d1Last");

  // navigateNextDay / navigatePrevDay respect daily window
  S().navigateNextDay();
  assert.equal(S().currentTime, d3Start, "navigateNextDay lands on next window start");
  S().navigatePrevDay();
  assert.equal(S().currentTime, d1Start, "navigatePrevDay lands on prev window start");

  // With flattenAtEnd: false, open position carries into next day window
  S().initSession({
    instrumentSymbol: "NQ",
    sessionName: "NY KZ Carry Test",
    instruments: ["NQ"],
    accountType: "personal",
    startingBalance: 50000,
    currency: "USD",
    periodStartUtc: "2024-01-08T00:00:00Z",
    periodEndUtc: "2024-01-10T23:59:59Z",
    timeframe: "5m",
    dailyWindow: { ...winFlatten, flattenAtEnd: false },
  });
  S().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: d1Last, status: "paused" });
  S().updateVisibleCandles();
  S().placeOrder("buy", 1);
  S().advanceClock();
  assert.equal(S().currentTime, d3Start);
  assert.equal(S().openPositions.length, 1, "flattenAtEnd=false carries position across window gap");
  assert.equal(S().closedTrades.length, 0);
}

// 5) Persistence summary & History/Journal/Analytics window filtering
{
  const mkSummary = (id: string, dailyWindow?: DailyTimeWindow) =>
    sessionToSummary({
      id,
      config: {
        sessionName: `Session ${id}`,
        instrumentSymbol: "NQ",
        instruments: ["NQ"],
        periodStartUtc: "2024-01-08T00:00:00Z",
        periodEndUtc: "2024-01-10T23:59:59Z",
        timeframe: "5m",
        startingBalance: 50000,
        currency: "USD",
        accountType: "personal",
        commissionPerContract: 0,
        dailyWindow,
      },
      status: "completed",
      accountState: {
        startingBalance: 50000,
        balance: 50500,
        equity: 50500,
        openPnl: 0,
        dailyPnl: 500,
        netPnl: 500,
        totalTrades: 1,
        winCount: 1,
        lossCount: 0,
        winRate: 100,
        profitFactor: 99,
        maxDrawdown: 0,
        currentDrawdown: 0,
        largestWin: 500,
        largestLoss: 0,
        peakEquity: 50500,
        drawdownThreshold: 48000,
        drawdownRemaining: 2000,
        floorLocked: false,
        dailyLossRemaining: null,
        consistencyPct: null,
        consistencyWarning: null,
        tradingDays: 1,
        targetProgressPct: null,
        breached: false,
        breachInfo: null,
        passed: false,
        passInfo: null,
      },
      currentTime: 1704720000,
      timeframe: "5m",
      activeInstrument: "NQ",
      speed: 1,
      closedTrades: [],
      openPositions: [],
      pendingOrders: [],
      drawings: {},
      indicators: [],
      alerts: [],
      chartType: "candlestick",
      createdAt: 1000,
      lastModified: 2000,
    } as unknown as PersistedSession);

  assert.equal(DEFAULT_DAILY_WINDOW.fullDay, false);
  assert.equal(DEFAULT_DAILY_WINDOW.startTime, "08:30");
  assert.equal(DEFAULT_DAILY_WINDOW.endTime, "10:45");

  const sFull = mkSummary("full", { ...FULL_DAY_WINDOW });
  const sKz = mkSummary("kz", {
    presetId: "ny_kz",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: "America/New_York",
    fullDay: false,
    flattenAtEnd: true,
  });
  assert.equal(sFull.windowLabel, "Full day");
  assert.equal(sKz.windowLabel, "08:30–11:30 NY");

  const opts = buildWindowFilterOptions([sFull, sKz]);
  assert.equal(opts.length, 3); // All + Full day + 08:30–11:30 NY
  const filtered = filterSessions([sFull, sKz], "", "recent", "all", "all", "all", "08:30–11:30 NY");
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0]?.id, "kz");
}

console.log("time-window.test.ts passed");
