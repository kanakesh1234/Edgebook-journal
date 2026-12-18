/**
 * Generates safari-live-dashboard.html by running the REAL TradingView adapter,
 * TradeBuilder, Reconciler, PsychologyEngine, JournalWriter, and DebugLog across:
 *   - Verified Balance-History reconciled trade with real commission (-$2.00)
 *   - Disciplined Neutral Manual Exit with explicit evidence
 *   - Early / Emotional Exit (41% of planned reward, 12s after MAE) with explicit evidence
 *   - Vest Markets clean SL hit (RISK_ACCEPTED)
 *   - Active Live Open Position (CME_MINI:MNQZ2026 LONG 4) fed by a live tick/SL/partial/close simulator
 * Renders the REAL extension dashboard.html + dashboard.css + dashboard.js in Safari.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const EventModel = require("../extension/core/event-model.js");
const TvAdapter = require("../extension/adapters/tradingview-adapter.js");
const TradeBuilder = require("../extension/core/trade-builder.js");
const PsychologyEngine = require("../extension/core/psychology-engine.js");
const JournalWriter = require("../extension/core/journal-writer.js");
const DebugLog = require("../extension/core/debug-log.js");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const EXT_DIR = path.join(ROOT, "extension");

async function main() {
  const mem = new Map();
  const storage = {
    async get(keys) {
      const out = {};
      for (const k of keys) out[k] = mem.get(k);
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) mem.set(k, v);
    },
  };

  DebugLog.clearEventTrace();
  DebugLog.clearSanitizedFrames();
  const builder = TradeBuilder.createTradeBuilder();
  const writer = JournalWriter.createJournalWriter({ storage, logger: DebugLog });
  const pendingSaves = [];

  const adapter = TvAdapter.createTradingViewAdapter({
    getActiveSymbol: () => "CME_MINI:MNQZ2026",
    onEmit: (ev) => {
      const rawTrace = ev.meta && ev.meta._rawTrace ? ev.meta._rawTrace : { source: "adapter", raw: ev };
      const outcome = builder.processEvent(ev);
      DebugLog.recordEventMapping({
        platform: ev.platform,
        source: rawTrace.source,
        raw: rawTrace.raw,
        normalized: ev,
        outcome: outcome.closedTrades.length ? "closed_and_saved" : "accepted",
      });
      for (const closed of outcome.closedTrades) {
        const psy = PsychologyEngine.analyzeTrade(closed);
        pendingSaves.push(writer.saveEntry(closed, psy));
      }
    },
  });

  const now = Date.now();
  const dayMs = 86400000;

  // Trade 1 (2 days ago): Long MNQZ2026, reconciled with exact Balance History close + commission (-2.00 USD)
  const t1 = now - 2 * dayMs - 3600_000;
  adapter.parseToastText("Order filled: Buy 4 CME_MINI:MNQZ2026 at 26,525.00", t1);
  adapter.parseToastText("Stop Loss order placed: Sell 4 at 26,505.00", t1 + 1_000);
  adapter.parseToastText("Take Profit order placed: Sell 4 at 26,565.00", t1 + 2_000);
  for (let i = 1; i <= 12; i++) {
    const p = 26525 + Math.sin(i / 2.2) * 8 + i * 2.4;
    builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MNQZ2026", price: p, tsMs: t1 + i * 15_000 }));
  }
  adapter.parseToastText("Stop Loss order modified: Sell 4 at 26,525.00", t1 + 120_000);
  adapter.parseToastText("Take Profit order executed: Sell 4 CME_MINI:MNQZ2026 at 26,553.00", t1 + 240_000);

  // Trade 2 (1 day ago): Disciplined Neutral Manual Exit at key level after partial
  const t2 = now - dayMs - 7200_000;
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.POSITION_OPENED, symbol: "MESZ2026", side: "long", qty: 2, price: 6930, sl: 6920, tp: 6960, tsMs: t2 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MESZ2026", price: 6927, tsMs: t2 + 20_000 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MESZ2026", price: 6948, tsMs: t2 + 90_000 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PARTIAL_CLOSE, symbol: "MESZ2026", side: "long", qty: 1, price: 6948, atKeyLevel: true, fees: 1.25, tsMs: t2 + 120_000 }));
  const r2 = builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.POSITION_CLOSED, symbol: "MESZ2026", side: "long", qty: 1, price: 6954, reason: EventModel.EXIT_REASONS.MANUAL, atKeyLevel: true, fees: 1.25, tsMs: t2 + 240_000 }));
  for (const c of r2.closedTrades) pendingSaves.push(writer.saveEntry(c, PsychologyEngine.analyzeTrade(c)));

  // Trade 3 (today, earlier): Early / Emotional Exit at 41% of planned reward, 12s after MAE
  const t3 = now - 35 * 60_000;
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.POSITION_OPENED, symbol: "MNQZ2026", side: "long", qty: 2, price: 26500, sl: 26480, tp: 26600, tsMs: t3 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MNQZ2026", price: 26486, tsMs: t3 + 30_000 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.SL_MODIFIED, symbol: "MNQZ2026", oldPrice: 26480, newPrice: 26500, marketPrice: 26520, tsMs: t3 + 36_000 }));
  const r3 = builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.POSITION_CLOSED, symbol: "MNQZ2026", side: "long", qty: 2, price: 26541, reason: EventModel.EXIT_REASONS.MANUAL, fees: 2.0, tsMs: t3 + 42_000 }));
  for (const c of r3.closedTrades) pendingSaves.push(writer.saveEntry(c, PsychologyEngine.analyzeTrade(c)));

  // Trade 4 (3 days ago): Vest Markets clean SL hit
  const t4 = now - 3 * dayMs;
  builder.processEvent(EventModel.createEvent({ platform: "vest", type: EventModel.EVENT_TYPES.POSITION_OPENED, symbol: "BTC-PERP", side: "short", qty: 0.25, price: 96400, sl: 96800, tp: 95200, tsMs: t4 }));
  const r4 = builder.processEvent(EventModel.createEvent({ platform: "vest", type: EventModel.EVENT_TYPES.POSITION_CLOSED, symbol: "BTC-PERP", side: "short", qty: 0.25, price: 96800, reason: EventModel.EXIT_REASONS.SL, fees: 1.8, tsMs: t4 + 480_000 }));
  for (const c of r4.closedTrades) pendingSaves.push(writer.saveEntry(c, PsychologyEngine.analyzeTrade(c)));

  await Promise.all(pendingSaves);

  // Reconcile Trade 1 with exact TradingView Balance History rows
  await writer.recordBalanceRowsAndReconcile([
    {
      id: "bh-1",
      text: "Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 4 units. Position AVG Price was 26524.687500, currency: USD, rate: 1.000000, point value: 2.000000",
      realizedPnl: 226.5,
      tsMs: t1 + 240_500,
    },
    {
      id: "bh-2",
      text: "Commission for: Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 2 units",
      amount: "-2.00 USD",
      tsMs: t1 + 240_600,
    },
  ]);

  // Active Live Open Position: LONG 4 MNQZ2026 @ 26513.25, SL 26499.25, TP 26563.75
  const tOpen = now - 95_000;
  adapter.parseToastText("Order filled: Buy 4 CME_MINI:MNQZ2026 at 26,513.25", tOpen);
  adapter.parseToastText("Stop Loss order placed: Sell 4 at 26,499.25", tOpen + 1_000);
  adapter.parseToastText("Take Profit order placed: Sell 4 at 26,563.75", tOpen + 2_000);
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MNQZ2026", price: 26508.5, tsMs: tOpen + 25_000 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.PRICE_TICK, symbol: "MNQZ2026", price: 26539.75, tsMs: tOpen + 65_000 }));
  builder.processEvent(EventModel.createEvent({ platform: "tradingview", type: EventModel.EVENT_TYPES.COMMISSION, symbol: "MNQZ2026", fees: 2.0, tsMs: tOpen + 70_000 }));

  const state = {
    ok: true,
    trades: await writer.loadTrades(),
    openTrades: builder.getOpenTrades(),
    pendingSyncCount: (await writer.loadQueue()).length,
    hasAuthToken: false,
    debugEnabled: false,
    debugEntries: DebugLog.getEntries(),
    eventTraceCount: DebugLog.getEventTrace(200).length,
    eventTrace: DebugLog.getEventTrace(200),
    rawFramesCount: 12,
  };

  let html = fs.readFileSync(path.join(EXT_DIR, "dashboard.html"), "utf8");
  const css = fs.readFileSync(path.join(EXT_DIR, "dashboard.css"), "utf8");
  const js = fs.readFileSync(path.join(EXT_DIR, "dashboard.js"), "utf8");

  const shim = `<script>
    (function() {
      var params = new URLSearchParams(window.location.search);
      var themeParam = params.get("theme");
      if (themeParam === "light" || themeParam === "dark") {
        document.documentElement.setAttribute("data-theme", themeParam);
      }

      var state = ${JSON.stringify(state).replace(/</g, "\\u003c")};
      var subscribers = [];

      function push(msg) {
        subscribers.forEach(function(fn) { try { fn(msg); } catch (e) {} });
      }

      window.__EB_SIM_API__ = {
        subscribe: function(fn) {
          subscribers.push(fn);
          setTimeout(function() { push({ type: "STATE_UPDATE", state: state }); }, 20);
        },
        sendMessage: function(msg) {
          if (!msg) return { ok: true };
          if (msg.type === "EB_GET_DASHBOARD_STATE") return state;
          if (msg.type === "EB_DUMP_EVENT_TRACE") return { ok: true, exportedAt: new Date().toISOString(), count: state.eventTrace.length, events: state.eventTrace };
          if (msg.type === "EB_DUMP_SANITIZED_FRAMES") return { ok: true, exportedAt: new Date().toISOString(), count: state.rawFramesCount, sanitized: true, frames: [] };
          if (msg.type === "EB_TOGGLE_DEBUG") { state.debugEnabled = Boolean(msg.enabled); return { ok: true, debugEnabled: state.debugEnabled }; }
          if (msg.type === "EB_UPDATE_TRADE_META") {
            var tr = state.trades.find(function(t) { return t.id === msg.id; });
            if (tr && msg.patch) Object.assign(tr, msg.patch);
            return { ok: true, trade: tr };
          }
          if (msg.type === "EB_DELETE_TRADE") {
            var del = state.trades.find(function(t) { return t.id === msg.id; });
            state.trades = state.trades.filter(function(t) { return t.id !== msg.id; });
            return { ok: true, deleted: del };
          }
          if (msg.type === "EB_RESTORE_TRADE" && msg.entry) {
            state.trades.unshift(msg.entry);
            return { ok: true };
          }
          return { ok: true };
        },
        triggerTick: function(newPrice) {
          var ot = state.openTrades[0];
          if (!ot) return;
          ot.lastMarketPrice = newPrice;
          if (newPrice > ot.maxFavorablePrice) ot.maxFavorablePrice = newPrice;
          if (newPrice < ot.maxAdversePrice) ot.maxAdversePrice = newPrice;
          var pts = newPrice - ot.averageEntry;
          var upnl = Math.round(pts * ot.remainingQuantity * ot.pointValue * 100) / 100;
          var net = Math.round((upnl - (ot.fees || 0)) * 100) / 100;
          var liveR = ot.initialRiskMoney ? Math.round((net / ot.initialRiskMoney) * 100) / 100 : null;
          var tpPct = ot.currentTp ? Math.round(((newPrice - ot.averageEntry) / (ot.currentTp - ot.averageEntry)) * 100) : null;
          ot.live = Object.assign({}, ot.live, {
            price: newPrice,
            currentPrice: newPrice,
            unrealizedPnl: upnl,
            totalOpenNet: net,
            liveR: liveR,
            progressTowardTpPct: tpPct,
            updatedAt: Date.now()
          });
          push({ type: "LIVE_TICK", openTrades: state.openTrades, tsMs: Date.now() });
        },
        triggerSlMove: function(newSl) {
          var ot = state.openTrades[0];
          if (!ot) return;
          ot.currentSl = newSl;
          ot.events.push({ type: "SL_MOVED", price: newSl, tsMs: Date.now(), meta: { progressTowardTpPct: 62 } });
          push({ type: "LIVE_TICK", openTrades: state.openTrades, tsMs: Date.now() });
        }
      };

      // Live tick simulator (unless ?paused=1)
      if (params.get("paused") !== "1") {
        var tickSeq = [26541.50, 26544.25, 26542.00, 26547.75, 26551.25, 26549.50, 26554.00];
        var idx = 0;
        setInterval(function() {
          window.__EB_SIM_API__.triggerTick(tickSeq[idx % tickSeq.length]);
          if (idx === 3) window.__EB_SIM_API__.triggerSlMove(26513.25);
          idx++;
        }, 1200);
      }

      // Deterministic view routing via URL params for Safari visual verification
      window.addEventListener("load", function() {
        setTimeout(function() {
          if (!window.__EB_DASHBOARD__) return;
          var tab = params.get("tab");
          if (tab) window.__EB_DASHBOARD__.setActiveTab(tab);
          if (params.get("sheet") === "1" && state.trades[0]) {
            window.__EB_DASHBOARD__.setActiveTab("journal");
            window.__EB_DASHBOARD__.openTradeSheet(state.trades[0].id);
          }
          if (params.get("palette") === "1") {
            window.__EB_DASHBOARD__.openPalette();
          }
        }, 80);
      });
    })();
  </script>`;

  html = html.replace('<link rel="stylesheet" href="dashboard.css" />', () => `<style>\n${css}\n</style>`);
  html = html.replace('<script src="dashboard.js"></script>', () => `${shim}\n<script>\n${js}\n</script>`);

  const outPath = path.join(ROOT, "test-harness", "safari-live-dashboard.html");
  fs.writeFileSync(outPath, html, "utf8");
  console.log("[PREVIEW] Generated:", outPath, {
    completedTrades: state.trades.length,
    openTrades: state.openTrades.length,
    tracedEvents: state.eventTraceCount,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
