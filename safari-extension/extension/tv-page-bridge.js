/* Edgebook Quick Plan — MAIN-world TradingView bridge (runs at document_start).
 * Passively captures Paper Trading & Broker positions, Buy/Sell Stop orders, SL/TP,
 * executions, and live unrealized P&L from:
 *  1) TradingView's fetch / XHR / WebSocket payloads (captured from document_start)
 *  2) React fiber / broker store in memory (works even if bottom Paper Trading drawer is collapsed)
 *  3) TradingView chart model & pane lineDataSources
 */
(() => {
  "use strict";
  if (window.__edgebookTvPageBridge) return;
  window.__edgebookTvPageBridge = true;

  const MSG_SOURCE = "edgebook-tv-page-bridge";
  let lastEmitHash = "";
  let cachedState = {
    instrument: null,
    direction: null,
    entryPrice: null,
    exitPrice: null,
    stopLoss: null,
    takeProfit: null,
    buyStop: null,
    sellStop: null,
    buyLimit: null,
    sellLimit: null,
    quantity: null,
    pnl: null,
    livePrice: null,
    isOpen: false,
    sourceKind: "bridge",
  };

  function num(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      const cleaned = v.replace(/[,\s$€£₹¥]/g, "").replace(/−/g, "-");
      const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
      if (!m) return null;
      const n = Number(m[0]);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function emit(next) {
    const merged = { ...cachedState, ...next, capturedAt: Date.now() };
    const { capturedAt: _ts, ...comp } = merged;
    const hash = JSON.stringify(comp);
    if (hash === lastEmitHash) return;
    lastEmitHash = hash;
    cachedState = merged;
    window.postMessage({ source: MSG_SOURCE, type: "tv-state", snapshot: merged }, "*");
  }

  function sideToDir(raw) {
    if (raw === 1 || raw === "1") return "long";
    if (raw === -1 || raw === "-1") return "short";
    const s = String(raw || "").toLowerCase();
    if (/\b(buy|long)\b/.test(s)) return "long";
    if (/\b(sell|short)\b/.test(s)) return "short";
    return null;
  }

  function ingestOrdersAndPositions(positions, orders, executions) {
    const patch = {};
    let hasPos = false;

    if (Array.isArray(positions)) {
      const active = positions.find((p) => p && (num(p.qty) ?? num(p.size) ?? num(p.quantity) ?? 0) !== 0) || positions[0];
      if (active && (num(active.qty) ?? num(active.size) ?? num(active.quantity) ?? 1) !== 0) {
        hasPos = true;
        const q = num(active.qty) ?? num(active.size) ?? num(active.quantity);
        const dir = sideToDir(active.side) || (q !== null && q < 0 ? "short" : q !== null && q > 0 ? "long" : null);
        const entry = num(active.avgPrice) ?? num(active.avg_price) ?? num(active.entryPrice) ?? num(active.price);
        const sl = num(active.stopLoss) ?? num(active.stop_loss) ?? num(active.sl);
        const tp = num(active.takeProfit) ?? num(active.take_profit) ?? num(active.tp);
        const pl = num(active.unrealizedPl) ?? num(active.unrealized_pl) ?? num(active.pl) ?? num(active.pnl) ?? num(active.profit);
        const sym = active.symbol || active.instrument || active.ticker;
        if (sym) patch.instrument = String(sym);
        if (dir) patch.direction = dir;
        if (entry !== null) patch.entryPrice = entry;
        if (sl !== null) patch.stopLoss = sl;
        if (tp !== null) patch.takeProfit = tp;
        if (q !== null && q !== 0) patch.quantity = Math.abs(q);
        if (pl !== null) patch.pnl = pl;
        patch.isOpen = true;
        patch.sourceKind = "position";
      }
    }

    if (Array.isArray(orders)) {
      for (const o of orders) {
        if (!o || typeof o !== "object") continue;
        const status = String(o.status || o.state || "").toLowerCase();
        // TradingView status enums: 1=Cancelled, 2=Filled, 3=Inactive, 5=Rejected, 6=Working
        if (status && (/cancel|reject|inactive|filled/.test(status) || status === "1" || status === "2" || status === "3" || status === "5")) continue;
        const rawType = o.type ?? o.orderType;
        // TradingView Broker API numeric types: 1=Limit, 2=Market, 3=Stop, 4=StopLimit
        const type =
          rawType === 1 || rawType === "1"
            ? "limit"
            : rawType === 2 || rawType === "2"
              ? "market"
              : rawType === 3 || rawType === "3"
                ? "stop"
                : rawType === 4 || rawType === "4"
                  ? "stoplimit"
                  : String(rawType || "").toLowerCase();
        const dir = sideToDir(o.side);
        const stopP = num(o.stopPrice) ?? num(o.stop_price) ?? num(o.price);
        const limitP = num(o.limitPrice) ?? num(o.limit_price) ?? num(o.price);
        const sl = num(o.stopLoss) ?? num(o.stop_loss);
        const tp = num(o.takeProfit) ?? num(o.take_profit);
        const q = num(o.qty) ?? num(o.quantity);

        if (sl !== null && patch.stopLoss == null) patch.stopLoss = sl;
        if (tp !== null && patch.takeProfit == null) patch.takeProfit = tp;
        if (q !== null && q > 0 && patch.quantity == null) patch.quantity = q;
        if (o.symbol && !patch.instrument) patch.instrument = String(o.symbol);

        if (/stop_loss|stoploss|\bsl\b/.test(type) || (o.parentId && /stop/.test(type))) {
          if (stopP !== null && patch.stopLoss == null) patch.stopLoss = stopP;
        } else if (/take_profit|takeprofit|\btp\b/.test(type) || (o.parentId && /limit/.test(type))) {
          if (limitP !== null && patch.takeProfit == null) patch.takeProfit = limitP;
        } else if (/stop/.test(type) && stopP !== null) {
          if (dir === "long" && patch.buyStop == null) patch.buyStop = stopP;
          else if (dir === "short" && patch.sellStop == null) patch.sellStop = stopP;
        } else if (/limit/.test(type) && limitP !== null) {
          if (dir === "long" && patch.buyLimit == null) patch.buyLimit = limitP;
          else if (dir === "short" && patch.sellLimit == null) patch.sellLimit = limitP;
        }
      }
    }

    if (!hasPos && cachedState.isOpen && Array.isArray(executions) && executions.length > 0) {
      const lastExec = executions[executions.length - 1];
      const exPrice = num(lastExec?.price) ?? num(lastExec?.avgPrice);
      const exPl = num(lastExec?.pl) ?? num(lastExec?.realizedPl) ?? num(lastExec?.pnl);
      patch.isOpen = false;
      if (exPrice !== null) patch.exitPrice = exPrice;
      if (exPl !== null) patch.pnl = exPl;
      patch.closedAt = Date.now();
    }

    if (Object.keys(patch).length > 0) emit(patch);
  }

  function inspectJsonPayload(data, depth = 0) {
    if (!data || typeof data !== "object" || depth > 3) return;
    const d = data.d && typeof data.d === "object" ? data.d : data.result && typeof data.result === "object" ? data.result : data;
    const positions = Array.isArray(d.positions) ? d.positions : Array.isArray(data.positions) ? data.positions : null;
    const orders = Array.isArray(d.orders) ? d.orders : Array.isArray(data.orders) ? data.orders : null;
    const executions = Array.isArray(d.executions) ? d.executions : Array.isArray(data.executions) ? data.executions : null;
    if (positions || orders || executions) {
      ingestOrdersAndPositions(positions, orders, executions);
      return;
    }
    if (d.avgPrice != null || d.avg_price != null || d.unrealizedPl != null || d.unrealized_pl != null) {
      ingestOrdersAndPositions([d], null, null);
    } else if (d.stopLoss != null || d.takeProfit != null || d.stopPrice != null || d.limitPrice != null) {
      ingestOrdersAndPositions(null, [d], null);
    } else if (Array.isArray(d) && d.length && typeof d[0] === "object") {
      if (d[0].avgPrice != null || d[0].avg_price != null || d[0].unrealizedPl != null || d[0].unrealized_pl != null) {
        ingestOrdersAndPositions(d, null, null);
      } else if (d[0].stopPrice != null || d[0].limitPrice != null || d[0].stopLoss != null || d[0].takeProfit != null) {
        ingestOrdersAndPositions(null, d, null);
      }
    } else if (depth < 2 && data.d && typeof data.d === "object") {
      inspectJsonPayload(data.d, depth + 1);
    }
  }

  // 1. Passive fetch tap (installed at document_start)
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (...args) {
      const p = origFetch.apply(this, args);
      try {
        const raw = args[0];
        const url = typeof raw === "string" ? raw : (raw?.url || raw?.href || String(raw || ""));
        if (/papertrading|trading|broker|account|position|order|execution|trade/i.test(url)) {
          p.then((res) => {
            if (!res || !res.ok) return;
            res.clone().json().then((j) => inspectJsonPayload(j)).catch(() => {});
          }).catch(() => {});
        }
      } catch { /* ignore */ }
      return p;
    };
  }

  // 2. Passive XHR tap
  const origSend = XMLHttpRequest.prototype.send;
  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__ebUrl = typeof url === "string" ? url : "";
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (this.__ebUrl && /papertrading|trading|broker|account|position|order|execution|trade/i.test(this.__ebUrl)) {
      this.addEventListener("load", () => {
        try {
          if (this.responseText && (this.responseText.startsWith("{") || this.responseText.startsWith("["))) {
            inspectJsonPayload(JSON.parse(this.responseText));
          }
        } catch { /* ignore */ }
      });
    }
    return origSend.apply(this, args);
  };

  // 3. Passive WebSocket tap (captures realtime Paper Trading pushstream updates)
  try {
    const OrigWS = window.WebSocket;
    if (typeof OrigWS === "function") {
      window.WebSocket = function (...wsArgs) {
        const ws = new OrigWS(...wsArgs);
        ws.addEventListener("message", (ev) => {
          try {
            if (typeof ev.data === "string" && /position|order|execution|avgPrice|avg_price|unrealizedPl|stopLoss|takeProfit/i.test(ev.data)) {
              const idx = ev.data.indexOf("{");
              if (idx >= 0) inspectJsonPayload(JSON.parse(ev.data.slice(idx)));
            }
          } catch { /* ignore */ }
        });
        return ws;
      };
      window.WebSocket.prototype = OrigWS.prototype;
      Object.assign(window.WebSocket, OrigWS);
    }
  } catch { /* ignore */ }

  // 4. React Fiber / TradingView global probe (supports sync arrays, WatchedValue, and Promise Broker APIs)
  function unwrapVal(v) {
    try {
      if (!v) return v;
      if (Array.isArray(v)) return v;
      if (typeof v === "object") {
        if (Array.isArray(v._value)) return v._value;
        if (typeof v.value === "function") {
          const inner = v.value();
          if (Array.isArray(inner)) return inner;
        }
      }
    } catch { /* ignore */ }
    return null;
  }

  function probeBrokerObject(obj, depth = 0, seen = new Set(), stats = { count: 0 }) {
    if (!obj || typeof obj !== "object" || depth > 4 || stats.count > 260 || seen.has(obj)) return;
    seen.add(obj);
    stats.count++;

    const rawPos = unwrapVal(obj.positions) || unwrapVal(obj._positions) || unwrapVal(obj.positionsWV);
    const rawOrd = unwrapVal(obj.orders) || unwrapVal(obj._orders) || unwrapVal(obj.ordersWV);
    if (rawPos || rawOrd) {
      ingestOrdersAndPositions(rawPos, rawOrd, unwrapVal(obj.executions));
    }

    if (typeof obj.positions === "function" || typeof obj.orders === "function") {
      try {
        const posP = typeof obj.positions === "function" ? Promise.resolve(obj.positions()).catch(() => null) : Promise.resolve(null);
        const ordP = typeof obj.orders === "function" ? Promise.resolve(obj.orders()).catch(() => null) : Promise.resolve(null);
        Promise.all([posP, ordP]).then(([pos, ord]) => {
          if (Array.isArray(pos) || Array.isArray(ord)) {
            ingestOrdersAndPositions(Array.isArray(pos) ? pos : null, Array.isArray(ord) ? ord : null, null);
          }
        }).catch(() => {});
      } catch { /* ignore */ }
    }

    for (const k of [
      "broker", "activeBroker", "trading", "accountManager", "paperTrading",
      "model", "value", "props", "memoizedProps", "stateNode", "_broker", "_adapter", "_tradingController",
    ]) {
      try {
        if (k in obj && obj[k] && typeof obj[k] === "object") {
          probeBrokerObject(obj[k], depth + 1, seen, stats);
        } else if (typeof obj[k] === "function" && (k === "activeBroker" || k === "broker" || k === "value")) {
          const b = obj[k]();
          if (b && typeof b === "object") probeBrokerObject(b, depth + 1, seen, stats);
        }
      } catch { /* ignore */ }
    }
  }

  function probeReactBrokerState() {
    try {
      const seen = new Set();
      const stats = { count: 0 };
      if (window.TradingView) probeBrokerObject(window.TradingView, 0, seen, stats);
      if (window._exposed_chartWidgetCollection) probeBrokerObject(window._exposed_chartWidgetCollection, 0, seen, stats);

      const roots = document.querySelectorAll(
        '#bottom-area, [data-name="bottom-area"], [class*="bottom-widgetbar"], [class*="trading"], [class*="chart-gui-wrapper"], [class*="buySell"]',
      );
      for (const el of roots) {
        const fiberKey = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
        if (!fiberKey) continue;
        let cur = el[fiberKey];
        let steps = 0;
        while (cur && steps < 20) {
          if (cur.memoizedProps) probeBrokerObject(cur.memoizedProps, 0, seen, stats);
          if (cur.memoizedState) probeBrokerObject(cur.memoizedState, 0, seen, stats);
          cur = cur.return;
          steps++;
        }
      }
    } catch { /* ignore */ }
  }

  function probeChartModel() {
    try {
      const patch = {};
      const coll = window._exposed_chartWidgetCollection;
      const widget = coll?.activeChartWidget?.value?.() ?? coll?.activeChartWidget;
      const model = widget?.model?.();
      if (model) {
        const mainSeries = model.mainSeries?.();
        const sym = mainSeries?.symbol?.() || mainSeries?.actualSymbol?.();
        if (sym) patch.instrument = String(sym);
        const lastBar = mainSeries?.bars?.()?.last?.();
        const closeP = num(lastBar?.value?.[4] ?? lastBar?.close);
        if (closeP !== null) patch.livePrice = closeP;

        const sources = [...(model.lineDataSources?.() || []), ...(model.dataSources?.() || [])];
        const panes = model.panes?.() || [];
        for (const p of panes) {
          const pSources = p?.dataSources?.() || [];
          for (const ps of pSources) sources.push(ps);
        }

        let foundPos = false;
        for (const src of sources) {
          if (!src || typeof src !== "object") continue;
          const ctor = String(src.constructor?.name || src._sourceType || "");
          const title = typeof src.title === "function" ? String(src.title() || "") : String(src._title || "");
          const data = src._data || src._position || src._order || null;
          if (/position|order|execution/i.test(ctor) || /position|order|stop|profit/i.test(title) || data) {
            const d = data || src;
            const entry = num(d.avgPrice ?? d.entryPrice ?? d.price ?? src.price?.());
            const qty = num(d.qty ?? d.quantity);
            const pl = num(d.pl ?? d.unrealizedPl ?? d.profit);
            const sl = num(d.stopLoss ?? d.sl);
            const tp = num(d.takeProfit ?? d.tp);
            const dir = sideToDir(d.side) || (qty !== null && qty < 0 ? "short" : qty !== null && qty > 0 ? "long" : null);
            if (/position/i.test(ctor) || pl !== null) {
              foundPos = true;
              patch.isOpen = true;
              if (entry !== null && patch.entryPrice == null) patch.entryPrice = entry;
              if (qty !== null && qty !== 0 && patch.quantity == null) patch.quantity = Math.abs(qty);
              if (pl !== null) patch.pnl = pl;
              if (dir && !patch.direction) patch.direction = dir;
              if (sl !== null) patch.stopLoss = sl;
              if (tp !== null) patch.takeProfit = tp;
            } else if (/take\s*profit|\btp\b/i.test(title) && entry !== null) {
              patch.takeProfit = entry;
            } else if (/stop\s*loss|\bsl\b/i.test(title) && entry !== null) {
              patch.stopLoss = entry;
            } else if (/buy\s*stop/i.test(title) && entry !== null) {
              patch.buyStop = entry;
            } else if (/sell\s*stop/i.test(title) && entry !== null) {
              patch.sellStop = entry;
            }
          }
        }
        if (foundPos) patch.sourceKind = "position";
      }

      if (Object.keys(patch).length > 0) emit(patch);
    } catch { /* ignore */ }
  }

  window.addEventListener("message", (ev) => {
    if (ev.data && ev.data.source === "edgebook-quick-plan-content" && ev.data.type === "poll-tv") {
      probeChartModel();
      probeReactBrokerState();
      if (Object.values(cachedState).some((v) => v !== null && v !== false && v !== "bridge")) {
        window.postMessage({ source: MSG_SOURCE, type: "tv-state", snapshot: { ...cachedState, capturedAt: Date.now() } }, "*");
      }
    }
  });

  if (document.readyState !== "loading") {
    probeChartModel();
    probeReactBrokerState();
  } else {
    document.addEventListener("DOMContentLoaded", () => {
      probeChartModel();
      probeReactBrokerState();
    }, { once: true });
  }
  setInterval(() => {
    probeChartModel();
    probeReactBrokerState();
  }, 1200);
})();
