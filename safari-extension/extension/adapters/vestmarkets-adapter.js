/* EdgeBook Silent Trade Capture — Vest Markets Platform Adapter (MAIN world + Node replay).
 * ZERO DOM injection. ZERO visible UI. Passively observes Vest REST (/v1/account, /v1/positions,
 * /v1/orders, /v1/fills, /v1/ticker) and WebSocket feeds (account_private, positions, orders,
 * fills, tickers) plus passive DOM fallback, emitting identical normalized events + sanitized raw frames.
 */
(function (root, factory) {
  const cfg =
    typeof module === "object" && module.exports
      ? require("./config-vestmarkets.js")
      : root.EdgeBookVestConfig;
  const EM =
    typeof module === "object" && module.exports
      ? require("../core/event-model.js")
      : root.EdgeBookEventModel;
  const api = factory(root, cfg, EM);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : window, function (root, cfg, EM) {
  "use strict";

  if (!cfg || !EM) return null;

  const MESSAGE_SOURCE = "edgebook-adapter-event";
  const RAW_FRAME_SOURCE = "edgebook-adapter-raw-frame";
  const PING_SOURCE = "edgebook-adapter-ping";
  const PONG_SOURCE = "edgebook-adapter-pong";
  const EPS = 1e-8;
  const isBrowser = typeof window !== "undefined" && typeof document !== "undefined";

  function createVestMarketsAdapter(options) {
    const opts = options || {};
    const onEmit =
      typeof opts.onEmit === "function"
        ? opts.onEmit
        : function (event) {
            if (isBrowser && typeof window.postMessage === "function") {
              window.postMessage({ source: MESSAGE_SOURCE, event }, "*");
            }
          };
    const onRawFrame =
      typeof opts.onRawFrame === "function"
        ? opts.onRawFrame
        : function (frame) {
            if (isBrowser && typeof window.postMessage === "function") {
              window.postMessage({ source: RAW_FRAME_SOURCE, frame }, "*");
            }
          };

    /** @type {Map<string, {symbol:string, rawSymbol:string, side:string, qty:number, avgPrice:number, sl:number|null, tp:number|null, markPrice:number|null}>} */
    const trackedPositions = new Map();
    /** @type {Map<string, {kind:string, symbol:string, side:string|null, qty:number|null, price:number|null, tsMs:number}>} */
    const knownOrders = new Map();
    /** @type {Map<string, number>} */
    const recentFills = new Map();
    let lastSelectorMissLoggedAt = 0;
    let lastBrokerNetLoggedAt = 0;
    let lastStructuredFeedMs = 0;
    let hooksInstalled = false;

    function emit(raw, traceSource, rawPayload) {
      try {
        const meta = Object.assign({}, raw.meta || {}, {
          _rawTrace: {
            source: traceSource || "adapter",
            raw: rawPayload !== undefined ? rawPayload : raw,
          },
        });
        const event = EM.createEvent(Object.assign({ platform: cfg.platform }, raw, { meta }));
        onEmit(event);
        return event;
      } catch {
        return null;
      }
    }

    function emitRawFrame(transport, direction, url, payload) {
      try {
        onRawFrame({
          platform: cfg.platform,
          transport,
          direction,
          url: url || "",
          payload,
          tsMs: Date.now(),
        });
      } catch {
        /* silent */
      }
    }

    function queryFirst(parent, selectorList) {
      if (!parent || typeof parent.querySelector !== "function") return null;
      for (const sel of selectorList || []) {
        try {
          const el = parent.querySelector(sel);
          if (el) return el;
        } catch {
          /* ignore */
        }
      }
      return null;
    }

    function queryAllFirstMatch(parent, selectorList) {
      if (!parent || typeof parent.querySelectorAll !== "function") return [];
      for (const sel of selectorList || []) {
        try {
          const list = parent.querySelectorAll(sel);
          if (list && list.length > 0) return Array.from(list);
        } catch {
          /* ignore */
        }
      }
      return [];
    }

    function applyFill(fill, traceSource, rawPayload) {
      const now = fill.tsMs || Date.now();
      const rawSym = fill.symbol || fill.market || fill.pair || "";
      const symbol = EM.normalizeSymbol(rawSym);
      const side = EM.normalizeSide(fill.side ?? (fill.isBuy === true ? "long" : fill.isBuy === false ? "short" : null), fill.signedQty ?? fill.qty ?? fill.size);
      const qty = Math.abs(EM.toNum(fill.qty ?? fill.size ?? fill.quantity) ?? 0);
      const price = EM.toNum(fill.price ?? fill.fillPrice ?? fill.avgPrice);
      if (!symbol || !side || qty <= EPS || price == null) return null;

      const fillKey = fill.executionId || fill.id ? `id:${fill.executionId || fill.id}` : `${symbol}:${side}:${qty}:${price}`;
      const prevFillAt = recentFills.get(fillKey);
      if (prevFillAt && now - prevFillAt < 2000) return null;
      recentFills.set(fillKey, now);

      const fees = Math.abs(EM.toNum(fill.fee ?? fill.fees ?? fill.commission) ?? 0);
      const realizedPnl = EM.toNum(fill.realizedPnl ?? fill.pnl);
      const prev = trackedPositions.get(symbol);

      if (!prev) {
        const sl = EM.sanitizePrice(fill.sl ?? fill.stopLoss ?? fill.stopLossPrice, price);
        const tp = EM.sanitizePrice(fill.tp ?? fill.takeProfit ?? fill.takeProfitPrice, price);
        trackedPositions.set(symbol, { symbol, rawSymbol: rawSym || symbol, side, qty, avgPrice: price, sl, tp, markPrice: price });
        return emit(
          {
            type: EM.EVENT_TYPES.POSITION_OPENED,
            symbol,
            rawSymbol: rawSym || symbol,
            side,
            qty,
            price,
            sl,
            tp,
            marketPrice: price,
            fees,
            orderId: fill.orderId || null,
            executionId: fill.executionId || fill.id || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      if (prev.side === side) {
        const newQty = EM.round6(prev.qty + qty);
        const newAvg = EM.round6((prev.avgPrice * prev.qty + price * qty) / newQty);
        prev.qty = newQty;
        prev.avgPrice = newAvg;
        prev.markPrice = price;
        return emit(
          {
            type: EM.EVENT_TYPES.SCALE_IN,
            symbol,
            rawSymbol: prev.rawSymbol,
            side,
            qty,
            price,
            marketPrice: price,
            fees,
            orderId: fill.orderId || null,
            executionId: fill.executionId || fill.id || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      if (qty < prev.qty - EPS) {
        prev.qty = EM.round6(prev.qty - qty);
        prev.markPrice = price;
        return emit(
          {
            type: EM.EVENT_TYPES.PARTIAL_CLOSE,
            symbol,
            rawSymbol: prev.rawSymbol,
            side: prev.side,
            qty,
            price,
            marketPrice: price,
            reason: fill.reason || null,
            fees,
            realizedPnl,
            orderId: fill.orderId || null,
            executionId: fill.executionId || fill.id || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      trackedPositions.delete(symbol);
      return emit(
        {
          type: EM.EVENT_TYPES.POSITION_CLOSED,
          symbol,
          rawSymbol: prev.rawSymbol,
          side: prev.side,
          qty: prev.qty,
          price,
          marketPrice: price,
          reason: fill.reason || null,
          fees,
          realizedPnl,
          orderId: fill.orderId || null,
          executionId: fill.executionId || fill.id || null,
          tsMs: now,
        },
        traceSource,
        rawPayload
      );
    }

    function reconcilePositions(snapshotList, tsMs, traceSource) {
      const now = tsMs || Date.now();
      const source = traceSource || "positions";
      const seenSymbols = new Set();

      for (const item of snapshotList || []) {
        const rawSym = item.symbol || item.market || item.pair || "";
        const symbol = EM.normalizeSymbol(rawSym);
        const signedQty = EM.toNum(item.signedQty ?? item.size ?? item.quantity ?? item.qty);
        const side = EM.normalizeSide(item.side ?? (item.isLong === true ? "long" : item.isLong === false ? "short" : null), signedQty);
        const qty = Math.abs(signedQty ?? 0);
        const avgPrice = EM.toNum(item.avgPrice ?? item.entryPrice ?? item.openPrice ?? item.avgEntryPrice);
        const sl = EM.sanitizePrice(item.sl ?? item.stopLoss ?? item.stopLossPrice, avgPrice);
        const tp = EM.sanitizePrice(item.tp ?? item.takeProfit ?? item.takeProfitPrice, avgPrice);
        const markPrice = EM.toNum(item.markPrice ?? item.marginMarkPrice ?? item.indexPrice ?? item.lastPrice ?? item.marketPrice);

        if (!symbol || !side || qty <= EPS || avgPrice == null) continue;
        seenSymbols.add(symbol);

        const prev = trackedPositions.get(symbol);
        if (!prev) {
          trackedPositions.set(symbol, { symbol, rawSymbol: rawSym || symbol, side, qty, avgPrice, sl, tp, markPrice });
          emit(
            {
              type: EM.EVENT_TYPES.POSITION_OPENED,
              symbol,
              rawSymbol: rawSym || symbol,
              side,
              qty,
              price: avgPrice,
              sl,
              tp,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now,
            },
            source,
            item
          );
          continue;
        }

        if (markPrice != null && markPrice !== prev.markPrice) {
          emit(
            {
              type: EM.EVENT_TYPES.PRICE_TICK,
              symbol,
              price: markPrice,
              marketPrice: markPrice,
              tsMs: now,
            },
            source,
            item
          );
        }

        if (prev.side !== side) {
          emit(
            {
              type: EM.EVENT_TYPES.POSITION_CLOSED,
              symbol,
              rawSymbol: prev.rawSymbol,
              side: prev.side,
              qty: prev.qty,
              price: markPrice ?? avgPrice,
              reason: EM.EXIT_REASONS.MANUAL,
              tsMs: now,
            },
            source,
            item
          );
          emit(
            {
              type: EM.EVENT_TYPES.POSITION_OPENED,
              symbol,
              rawSymbol: rawSym || symbol,
              side,
              qty,
              price: avgPrice,
              sl,
              tp,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now + 1,
            },
            source,
            item
          );
          trackedPositions.set(symbol, { symbol, rawSymbol: rawSym || symbol, side, qty, avgPrice, sl, tp, markPrice });
          continue;
        }

        if (qty > prev.qty + EPS) {
          const addedQty = EM.round6(qty - prev.qty);
          const marginalPrice =
            EM.toNum(item.fillPrice) ??
            EM.round6((avgPrice * qty - prev.avgPrice * prev.qty) / addedQty);
          emit(
            {
              type: EM.EVENT_TYPES.SCALE_IN,
              symbol,
              rawSymbol: prev.rawSymbol,
              side,
              qty: addedQty,
              price: marginalPrice > 0 ? marginalPrice : avgPrice,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now,
            },
            source,
            item
          );
        }

        if (qty < prev.qty - EPS) {
          const closedQty = EM.round6(prev.qty - qty);
          emit(
            {
              type: EM.EVENT_TYPES.PARTIAL_CLOSE,
              symbol,
              rawSymbol: prev.rawSymbol,
              side,
              qty: closedQty,
              price: EM.toNum(item.fillPrice) ?? markPrice ?? avgPrice,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now,
            },
            source,
            item
          );
        }

        if (sl != null && (prev.sl == null || Math.abs(sl - prev.sl) > EPS)) {
          emit(
            {
              type: prev.sl == null ? EM.EVENT_TYPES.SL_SET : EM.EVENT_TYPES.SL_MODIFIED,
              symbol,
              rawSymbol: prev.rawSymbol,
              side,
              oldPrice: prev.sl,
              newPrice: sl,
              price: sl,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now,
            },
            source,
            item
          );
        }

        if (tp != null && (prev.tp == null || Math.abs(tp - prev.tp) > EPS)) {
          emit(
            {
              type: prev.tp == null ? EM.EVENT_TYPES.TP_SET : EM.EVENT_TYPES.TP_MODIFIED,
              symbol,
              rawSymbol: prev.rawSymbol,
              side,
              oldPrice: prev.tp,
              newPrice: tp,
              price: tp,
              marketPrice: markPrice ?? avgPrice,
              tsMs: now,
            },
            source,
            item
          );
        }

        trackedPositions.set(symbol, {
          symbol,
          rawSymbol: rawSym || prev.rawSymbol,
          side,
          qty,
          avgPrice,
          sl: sl != null ? sl : prev.sl,
          tp: tp != null ? tp : prev.tp,
          markPrice: markPrice ?? prev.markPrice,
        });
      }

      for (const [sym, prev] of Array.from(trackedPositions.entries())) {
        if (!seenSymbols.has(sym)) {
          const exitPrice = prev.markPrice ?? prev.avgPrice;
          emit(
            {
              type: EM.EVENT_TYPES.POSITION_CLOSED,
              symbol: sym,
              rawSymbol: prev.rawSymbol,
              side: prev.side,
              qty: prev.qty,
              price: exitPrice,
              marketPrice: exitPrice,
              tsMs: now,
            },
            source,
            { closedMissingSymbol: sym }
          );
          trackedPositions.delete(sym);
        }
      }
    }

    function reconcileOrders(ordersList, tsMs, traceSource) {
      if (!Array.isArray(ordersList)) return;
      const now = tsMs || Date.now();
      const source = traceSource || "orders";

      for (const o of ordersList) {
        if (!o || typeof o !== "object") continue;
        const rawSym = o.symbol || o.market || "";
        const symbol = EM.normalizeSymbol(rawSym);
        const pos = symbol ? trackedPositions.get(symbol) : null;
        if (!pos) continue;

        const orderId = o.id != null ? String(o.id) : o.orderId != null ? String(o.orderId) : o.stopLossId != null ? String(o.stopLossId) : o.takeProfitId != null ? String(o.takeProfitId) : null;
        const status = String(o.status || o.state || "").toLowerCase();
        const rawType = o.orderType ?? o.type;
        const typeStr = String(rawType ?? "").toLowerCase();
        const isTp = rawType === 2 || /take_?profit|take-profit|tp/.test(typeStr);
        const isSl = !isTp && (rawType === 3 || /stop_?loss|stop-loss|stop|sl/.test(typeStr));
        const px = EM.sanitizePrice(o.triggerPrice ?? o.stopPrice ?? o.limitPrice ?? o.price, pos.avgPrice);

        if (/cancel/.test(status)) {
          if (isSl && pos.sl != null) {
            const oldPrice = pos.sl;
            pos.sl = null;
            emit({ type: EM.EVENT_TYPES.SL_CANCELLED, symbol, side: pos.side, oldPrice, marketPrice: pos.markPrice ?? pos.avgPrice, orderId, tsMs: now }, source, o);
          } else if (isTp && pos.tp != null) {
            const oldPrice = pos.tp;
            pos.tp = null;
            emit({ type: EM.EVENT_TYPES.TP_CANCELLED, symbol, side: pos.side, oldPrice, marketPrice: pos.markPrice ?? pos.avgPrice, orderId, tsMs: now }, source, o);
          }
          if (orderId) knownOrders.delete(orderId);
          continue;
        }

        if (/filled|reject/.test(status) || px == null) continue;

        // Classify reduce-only limit/stop order relative to position entry
        const kind = isSl
          ? "SL"
          : isTp
            ? "TP"
            : o.reduceOnly
              ? (pos.side === "long" ? (px < pos.avgPrice ? "SL" : "TP") : (px > pos.avgPrice ? "SL" : "TP"))
              : null;

        if (kind === "SL" && (pos.sl == null || Math.abs(pos.sl - px) > EPS)) {
          const oldPrice = pos.sl;
          pos.sl = px;
          emit(
            {
              type: oldPrice == null ? EM.EVENT_TYPES.SL_SET : EM.EVENT_TYPES.SL_MODIFIED,
              symbol,
              side: pos.side,
              oldPrice,
              newPrice: px,
              price: px,
              marketPrice: pos.markPrice ?? pos.avgPrice,
              orderId,
              tsMs: now,
            },
            source,
            o
          );
          if (orderId) knownOrders.set(orderId, { kind: "SL", symbol, side: pos.side, qty: pos.qty, price: px, tsMs: now });
        } else if (kind === "TP" && (pos.tp == null || Math.abs(pos.tp - px) > EPS)) {
          const oldPrice = pos.tp;
          pos.tp = px;
          emit(
            {
              type: oldPrice == null ? EM.EVENT_TYPES.TP_SET : EM.EVENT_TYPES.TP_MODIFIED,
              symbol,
              side: pos.side,
              oldPrice,
              newPrice: px,
              price: px,
              marketPrice: pos.markPrice ?? pos.avgPrice,
              orderId,
              tsMs: now,
            },
            source,
            o
          );
          if (orderId) knownOrders.set(orderId, { kind: "TP", symbol, side: pos.side, qty: pos.qty, price: px, tsMs: now });
        }
      }
    }

    function inspectStructuredPayload(data, sourceHint, urlHint, tsMs) {
      if (!data || typeof data !== "object") return;
      const now = tsMs || Date.now();
      const source = sourceHint || "network";
      const url = urlHint || "";
      lastStructuredFeedMs = now;
      emitRawFrame(source, "in", url, data);

      if (now - lastBrokerNetLoggedAt > 2000) {
        lastBrokerNetLoggedAt = now;
        emit(
          {
            type: "BROKER_NET_SEEN",
            symbol: "SYSTEM",
            meta: { source, url: String(url).slice(0, 180), channel: data.channel || null },
            tsMs: now,
          },
          source,
          { url, channel: data.channel || null }
        );
      }

      // Ticker / mark price frames (Vest v3 WS: { channel: "NVDA-USD-PERP@ticker", data: {...} } or /v3/ticker/latest)
      const singleTicker =
        typeof data.channel === "string" && /@ticker$/i.test(data.channel) && data.data && typeof data.data === "object" && !Array.isArray(data.data)
          ? [data.data]
          : null;
      const tickers =
        singleTicker ||
        (data.channel === "tickers" && Array.isArray(data.data) && data.data) ||
        (Array.isArray(data.tickers) && data.tickers) ||
        null;
      if (tickers) {
        for (const t of tickers) {
          const sym = EM.normalizeSymbol(t.symbol || t.market);
          const mp = EM.toNum(t.markPrice ?? t.marginMarkPrice ?? t.indexPrice ?? t.lastPrice ?? t.price);
          if (sym && mp != null && trackedPositions.has(sym)) {
            const pos = trackedPositions.get(sym);
            pos.markPrice = mp;
            emit({ type: EM.EVENT_TYPES.PRICE_TICK, symbol: sym, price: mp, marketPrice: mp, tsMs: now }, source, t);
          }
        }
      }

      // Fills / executions array (/v3/executions returns { items: [...] })
      const fills =
        (Array.isArray(data.fills) && data.fills) ||
        (data.data && Array.isArray(data.data.fills) && data.data.fills) ||
        (/\/executions\b/i.test(url) && Array.isArray(data.items) && data.items) ||
        (data.channel === "fills" && Array.isArray(data.data) && data.data) ||
        null;
      if (fills) {
        for (const f of fills) {
          const fType = f.orderType ?? f.type;
          const fReason =
            f.reason ||
            (fType === 3 || (typeof fType === "string" && /stop/i.test(fType))
              ? EM.EXIT_REASONS.SL
              : fType === 2 || (typeof fType === "string" && /take/i.test(fType))
                ? EM.EXIT_REASONS.TP
                : null);
          applyFill(
            {
              symbol: f.symbol || f.market,
              side: f.side ?? (f.isBuy === true ? "long" : f.isBuy === false ? "short" : f.isLong === true ? "long" : f.isLong === false ? "short" : null),
              qty: f.qty ?? f.size ?? f.quantity,
              price: f.price ?? f.fillPrice ?? f.executionPrice,
              fee: f.fee ?? f.fees ?? 0,
              realizedPnl: f.realizedPnl ?? f.pnl ?? null,
              reason: fReason,
              orderId: f.orderId || null,
              executionId: f.id || f.executionId || f.fillId || null,
              tsMs: f.time || f.timestamp || now,
            },
            source,
            f
          );
        }
      }

      // Positions array (Vest v3 /v3/positions/opened or WS account_state / vest_events)
      const posList =
        (Array.isArray(data.positions) && data.positions) ||
        (data.data && Array.isArray(data.data.positions) && data.data.positions) ||
        (data.channel === "positions" && Array.isArray(data.data) && data.data) ||
        (Array.isArray(data) && data.length && data[0] && (data[0].entryPrice != null || data[0].openPrice != null || data[0].size != null || data[0].quantity != null) ? data : null);

      if (posList) {
        const normalized = posList
          .map((p) => ({
            symbol: p.symbol || p.market || p.pair,
            side: p.side ?? (p.isLong === true ? "long" : p.isLong === false ? "short" : null),
            signedQty: p.size ?? p.quantity ?? p.qty,
            avgPrice: p.entryPrice ?? p.openPrice ?? p.avgEntryPrice ?? p.avgPrice,
            sl: p.stopLoss ?? p.stopLossPrice ?? p.sl,
            tp: p.takeProfit ?? p.takeProfitPrice ?? p.tp,
            markPrice: p.markPrice ?? p.marginMarkPrice ?? p.indexPrice ?? p.lastPrice,
          }))
          .filter((p) => p.symbol);
        reconcilePositions(normalized, now, source);
      }

      // Orders array (SL/TP trigger & reduce-only bracket orders)
      const ordersList =
        (Array.isArray(data.orders) && data.orders) ||
        (data.data && Array.isArray(data.data.orders) && data.data.orders) ||
        (data.channel === "orders" && Array.isArray(data.data) && data.data) ||
        null;
      if (ordersList) {
        reconcileOrders(ordersList, now, source);
      }
    }

    function installNetworkHooks() {
      if (!isBrowser) return;
      try {
        const origFetch = window.fetch;
        if (typeof origFetch === "function") {
          window.fetch = function () {
            const url = typeof arguments[0] === "string" ? arguments[0] : arguments[0] && arguments[0].url;
            const p = origFetch.apply(this, arguments);
            if (
              url &&
              (cfg.networkPatterns.account.test(url) ||
                cfg.networkPatterns.positions.test(url) ||
                cfg.networkPatterns.orders.test(url) ||
                cfg.networkPatterns.fills.test(url) ||
                cfg.networkPatterns.ticker.test(url))
            ) {
              p.then((resp) => {
                try {
                  if (resp && resp.ok) {
                    resp
                      .clone()
                      .json()
                      .then((json) => inspectStructuredPayload(json, "fetch_res", url))
                      .catch(() => {});
                  }
                } catch {
                  /* silent */
                }
              }).catch(() => {});
            }
            return p;
          };
        }
      } catch {
        /* silent */
      }

      try {
        const OrigWS = window.WebSocket;
        if (typeof OrigWS === "function" && !OrigWS.__ebVestWrapped) {
          const PatchedWS = function (url, protocols) {
            const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
            ws.addEventListener("message", function (evt) {
              try {
                if (typeof evt.data === "string" && cfg.networkPatterns.wsChannels.test(evt.data)) {
                  inspectStructuredPayload(JSON.parse(evt.data), "ws", String(url || "ws"));
                }
              } catch {
                /* silent */
              }
            });
            return ws;
          };
          PatchedWS.prototype = OrigWS.prototype;
          PatchedWS.CONNECTING = OrigWS.CONNECTING;
          PatchedWS.OPEN = OrigWS.OPEN;
          PatchedWS.CLOSING = OrigWS.CLOSING;
          PatchedWS.CLOSED = OrigWS.CLOSED;
          PatchedWS.__ebVestWrapped = true;
          window.WebSocket = PatchedWS;
        }
      } catch {
        /* silent */
      }
      hooksInstalled = true;
    }

    function scanDomPositions() {
      if (!isBrowser) return;
      if (lastStructuredFeedMs > 0 && Date.now() - lastStructuredFeedMs < 120000) return;
      const container = queryFirst(document, cfg.selectors.positionsContainer);
      if (!container) {
        const now = Date.now();
        if (now - lastSelectorMissLoggedAt > 60000) {
          lastSelectorMissLoggedAt = now;
          emit({
            type: EM.EVENT_TYPES.SELECTOR_MISS,
            symbol: "SYSTEM",
            meta: { selector: "positionsContainer", url: location.href },
            tsMs: now,
          });
        }
        return;
      }

      const rows = queryAllFirstMatch(container, cfg.selectors.positionRows);
      if (!rows.length) {
        if (trackedPositions.size > 0) reconcilePositions([], Date.now(), "dom");
        return;
      }

      const parsed = [];
      for (const row of rows) {
        const symEl = queryFirst(row, cfg.selectors.symbolCell);
        const sideEl = queryFirst(row, cfg.selectors.sideCell);
        const qtyEl = queryFirst(row, cfg.selectors.qtyCell);
        const avgEl = queryFirst(row, cfg.selectors.avgPriceCell);
        const markEl = queryFirst(row, cfg.selectors.markPriceCell);
        const slEl = queryFirst(row, cfg.selectors.slCell);
        const tpEl = queryFirst(row, cfg.selectors.tpCell);

        const symbol = symEl ? symEl.textContent.trim() : "";
        const side = sideEl ? sideEl.textContent.trim() : "";
        const qty = qtyEl ? EM.toNum(qtyEl.textContent) : null;
        const avgPrice = avgEl ? EM.toNum(avgEl.textContent) : null;
        const markPrice = markEl ? EM.toNum(markEl.textContent) : null;
        const sl = slEl ? EM.sanitizePrice(slEl.textContent, avgPrice) : null;
        const tp = tpEl ? EM.sanitizePrice(tpEl.textContent, avgPrice) : null;

        if (symbol && qty != null && avgPrice != null) {
          parsed.push({ symbol, side, signedQty: qty, avgPrice, markPrice, sl, tp });
        }
      }

      if (parsed.length > 0) {
        reconcilePositions(parsed, Date.now(), "dom");
      }
    }

    let debounceTimer = null;
    function scheduleDomScan() {
      if (debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        scanDomPositions();
      }, cfg.domScanDebounceMs);
    }

    function startDomObserver() {
      if (!isBrowser) return;
      if (!document.body) {
        window.addEventListener("DOMContentLoaded", startDomObserver, { once: true });
        return;
      }
      const observer = new MutationObserver(scheduleDomScan);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      setInterval(scanDomPositions, cfg.fallbackPollMs);
    }

    function registerMainWorldHandshake() {
      if (!isBrowser) return;
      window.addEventListener("message", (evt) => {
        if (evt.source !== window || !evt.data || evt.data.source !== PING_SOURCE) return;
        try {
          window.postMessage(
            {
              source: PONG_SOURCE,
              world: "MAIN",
              platform: cfg.platform,
              hooksInstalled,
            },
            "*"
          );
        } catch {
          /* silent */
        }
      });
    }

    return {
      platform: cfg.platform,
      emitNormalizedEvent: emit,
      applyFill,
      reconcilePositions,
      reconcileOrders,
      inspectStructuredPayload,
      scanDomPositions,
      getTrackedPositions: () => Array.from(trackedPositions.values()),
      installNetworkHooks,
      startDomObserver,
      registerMainWorldHandshake,
    };
  }

  if (isBrowser && !root.__edgebookVestAdapterLoaded) {
    root.__edgebookVestAdapterLoaded = true;
    const instance = createVestMarketsAdapter();
    root.__edgebookAdapter = instance;
    instance.installNetworkHooks();
    instance.registerMainWorldHandshake();
    instance.startDomObserver();
  }

  return { createVestMarketsAdapter };
});
