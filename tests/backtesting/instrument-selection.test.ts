import { strict as assert } from "node:assert";
import {
  INSTRUMENTS,
  instrumentBySymbol,
  resolveInstrumentSpec,
} from "../../src/lib/backtesting/instruments.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";

// 1. Catalog includes more than the original 4 futures symbols (futures, forex, crypto, stocks)
{
  const classes = new Set(INSTRUMENTS.map((i) => i.assetClass));
  assert.ok(INSTRUMENTS.length > 4, "Should expose many instruments beyond the original 4");
  assert.ok(classes.has("futures"));
  assert.ok(classes.has("forex"));
  assert.ok(classes.has("crypto"));
  assert.ok(classes.has("stock"));

  // Dynamic fallback for catalog symbols not in static list
  const dynFx = resolveInstrumentSpec("EURNZD");
  assert.equal(dynFx.assetClass, "forex");
  assert.equal(dynFx.tickSize, 0.00001);

  const dynFut = resolveInstrumentSpec("PL.F");
  assert.equal(dynFut.assetClass, "futures");
  assert.equal(dynFut.providerSymbol, "PL.F");

  // Exact lookup still works for NQ
  assert.equal(instrumentBySymbol("NQ")?.providerSymbol, "NQ.F");
}

// 2. Single-pair session isolation: cycling down/up never leaks unselected symbols
{
  const st = useBacktest.getState();
  st.reset();
  st.initSession({
    sessionName: "Single Pair Test",
    instrumentSymbol: "EURUSD",
    instruments: ["EURUSD"],
    accountType: "personal",
    startingBalance: 50_000,
    currency: "USD",
    periodStartUtc: "2026-06-15T13:30:00.000Z",
    periodEndUtc: "2026-06-19T20:00:00.000Z",
    sessionId: "new-york",
    timeframe: "1m",
  });

  assert.equal(useBacktest.getState().activeInstrument, "EURUSD");

  useBacktest.getState().cyclePaneSymbol(1);
  assert.equal(useBacktest.getState().activeInstrument, "EURUSD", "ArrowDown must stay on EURUSD");

  useBacktest.getState().cyclePaneSymbol(-1);
  assert.equal(useBacktest.getState().activeInstrument, "EURUSD", "ArrowUp must stay on EURUSD");

  useBacktest.getState().switchInstrument("NQ");
  assert.equal(useBacktest.getState().activeInstrument, "EURUSD", "Unselected symbol cannot be switched to");

  useBacktest.getState().setLayout("2v");
  assert.deepEqual(
    useBacktest.getState().panes.map((p) => p.symbol),
    ["EURUSD", "EURUSD"],
    "Multi-pane layout uses only session pairs",
  );
}

// 3. Multi-pair session isolation: cycling only visits selected pairs
{
  const st = useBacktest.getState();
  st.reset();
  st.initSession({
    sessionName: "Two Pair Test",
    instrumentSymbol: "XAUUSD",
    instruments: ["XAUUSD", "BTCUSD"],
    accountType: "personal",
    startingBalance: 50_000,
    currency: "USD",
    periodStartUtc: "2026-06-15T13:30:00.000Z",
    periodEndUtc: "2026-06-19T20:00:00.000Z",
    sessionId: "new-york",
    timeframe: "1m",
  });

  assert.equal(useBacktest.getState().activeInstrument, "XAUUSD");
  useBacktest.getState().cyclePaneSymbol(1);
  assert.equal(useBacktest.getState().activeInstrument, "BTCUSD");
  useBacktest.getState().cyclePaneSymbol(1);
  assert.equal(useBacktest.getState().activeInstrument, "XAUUSD");
}

console.log("instrument-selection tests passed");
