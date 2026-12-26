/* EdgeBook Silent Trade Capture — TradingView Panel-Independent Adapter (MAIN world).
 * ZERO DOM injection. ZERO visible UI. Source priority:
 *  (a) Page-level network (fetch/XHR) + WebSocket hooks at document_start:
 *      orders, positions, executions, brackets (place/modify/cancel), balance history, commissions, live quotes.
 *  (b) Passive Toast MutationObserver (entries, fills, SL/TP place/modify/cancel, commissions).
 *  (c) Optional DOM Positions / Orders / Balance History cross-check ONLY when bottom panel is visible.
 * Emits normalized events + sanitized raw frames to content-relay.js.
 */
(function (root, factory) {
  const cfg =
    typeof module === "object" && module.exports
      ? require("./config-tradingview.js")
      : root.EdgeBookTradingViewConfig;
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

  function createTradingViewAdapter(options) {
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

    /** @type {Map<string, {symbol:string, rawSymbol:string, side:string, qty:number, avgPrice:number, sl:number|null, tp:number|null, lastPrice:number|null, positionId:string|null}>} */
    const trackedPositions = new Map();
    /** @type {Map<string, number>} */
    const latestPrices = new Map();
    /** @type {Map<string, number>} */
    const lastPriceTickSentAt = new Map();
    /** @type {Map<string, number>} */
    const recentToasts = new Map();
    /** @type {Map<string, {tsMs:number, side:string, qty:number, price:number}>} */
    const recentFills = new Map();
    /** @type {Set<string>} */
    const seenBalanceRowKeys = new Set();
    /** @type {Map<string, {kind:string, symbol:string, side:string|null, qty:number|null, price:number|null, parentId:string|null, type:string, tsMs:number}>} */
    const knownOrders = new Map();
    /** @type {Map<string, {sl:number|null, tp:number|null, tsMs:number}>} */
    const pendingEntryBrackets = new Map();
    /** @type {Map<string, any>} */
    const deferredPositionTimers = new Map();
    /** @type {Map<string, any>} */
    const deferredCancelTimers = new Map();
    let lastSelectorMissLoggedAt = 0;
    let lastBrokerNetLoggedAt = 0;
    let lastStructuredBrokerMs = 0;
    let lastUnmatchedToastLoggedAt = 0;

    function hasLiveStructuredFeed(nowMs) {
      return lastStructuredBrokerMs > 0 && (nowMs || Date.now()) - lastStructuredBrokerMs < 300000;
    }
    let hooksInstalled = false;
    const attachedToastRoots = new WeakSet();
    let attachedToastRootCount = 0;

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

    function resolveCanonicalSymbol(rawSym, fallbackSide, fallbackQty) {
      if (rawSym) {
        const norm = EM.normalizeSymbol(rawSym);
        if (norm) {
          if (trackedPositions.has(norm)) return norm;
          const rootSym = EM.rootSymbolOf(norm);
          for (const key of trackedPositions.keys()) {
            if (EM.rootSymbolOf(key) === rootSym) return key;
          }
          return norm;
        }
      }

      if (trackedPositions.size === 1) {
        return Array.from(trackedPositions.keys())[0];
      }

      if (trackedPositions.size > 1) {
        const candidates = Array.from(trackedPositions.values());
        if (fallbackSide && fallbackQty != null) {
          const exactOpp = candidates.find(
            (p) => p.side !== fallbackSide && Math.abs(p.qty - fallbackQty) <= EPS
          );
          if (exactOpp) return exactOpp.symbol;
          const exactSame = candidates.find(
            (p) => p.side === fallbackSide && Math.abs(p.qty - fallbackQty) <= EPS
          );
          if (exactSame) return exactSame.symbol;
        }
        if (fallbackQty != null) {
          const byQty = candidates.find((p) => Math.abs(p.qty - fallbackQty) <= EPS);
          if (byQty) return byQty.symbol;
        }
      }

      const domSym = getActiveChartSymbol();
      if (domSym) {
        const norm = EM.normalizeSymbol(domSym);
        if (norm) {
          if (trackedPositions.has(norm)) return norm;
          const rootSym = EM.rootSymbolOf(norm);
          for (const key of trackedPositions.keys()) {
            if (EM.rootSymbolOf(key) === rootSym) return key;
          }
          return norm;
        }
      }

      return "";
    }

    function getActiveChartSymbol() {
      if (typeof opts.getActiveSymbol === "function") {
        const s = opts.getActiveSymbol();
        if (s) return s;
      }
      if (!isBrowser) return "";
      const el = queryFirst(document, cfg.selectors.activeSymbolEl);
      if (el && el.textContent) {
        const txt = el.textContent.trim();
        if (txt) return txt.split(/\s+/)[0];
      }
      try {
        const params = new URLSearchParams(location.search);
        const sym = params.get("symbol");
        if (sym) return sym;
      } catch {
        /* ignore */
      }
      return "";
    }

    function getLatestPriceFor(symbol) {
      if (symbol && latestPrices.has(symbol)) return latestPrices.get(symbol);
      const pos = symbol ? trackedPositions.get(symbol) : null;
      if (pos && pos.lastPrice != null) return pos.lastPrice;
      if (isBrowser) {
        const el = queryFirst(document, cfg.selectors.lastPriceEl);
        if (el) {
          const p = EM.toNum(el.textContent);
          if (p != null && p > 0) return p;
        }
      }
      return pos ? pos.avgPrice : null;
    }

    function recordPriceTick(rawSym, price, tsMs, source) {
      const p = EM.toNum(price);
      if (p == null || p <= 0) return;
      const sym = resolveCanonicalSymbol(rawSym);
      if (!sym) return;
      latestPrices.set(sym, p);
      const pos = trackedPositions.get(sym);
      if (!pos) return;
      pos.lastPrice = p;
      const now = tsMs || Date.now();
      const lastSent = lastPriceTickSentAt.get(sym) || 0;
      if (now - lastSent >= (cfg.priceTickThrottleMs || 250)) {
        lastPriceTickSentAt.set(sym, now);
        emit(
          {
            type: EM.EVENT_TYPES.PRICE_TICK,
            symbol: sym,
            price: p,
            marketPrice: p,
            tsMs: now,
          },
          source || "price_tick",
          { symbol: rawSym || sym, price: p }
        );
      }
    }

    // ─── BALANCE HISTORY & COMMISSION EXTRACTION ──────────────────────────────

    function emitBalanceHistoryRow(rowObj, traceSource) {
      if (!rowObj || typeof rowObj !== "object") return null;
      const text = String(rowObj.text || rowObj.action || rowObj.description || rowObj.comment || rowObj.message || "").trim();
      if (!text) return null;
      if (!/(close|reduce|partial|commission|position)/i.test(text)) return null;

      let moneyDelta = EM.toNum(
        rowObj.moneyDelta ?? rowObj.realizedPnl ?? rowObj.pnl ?? rowObj.delta ?? rowObj.amount ?? rowObj.money ?? rowObj.profit ?? rowObj.change
      );
      if (moneyDelta == null && rowObj.after != null && rowObj.before != null) {
        const afterNum = EM.toNum(rowObj.after);
        const beforeNum = EM.toNum(rowObj.before);
        if (afterNum != null && beforeNum != null) {
          moneyDelta = EM.round2(afterNum - beforeNum);
        }
      }
      const tsMs =
        typeof rowObj.tsMs === "number"
          ? rowObj.tsMs
          : typeof rowObj.time === "number"
            ? rowObj.time < 1e12
              ? Math.round(rowObj.time * 1000)
              : Math.round(rowObj.time)
            : Date.now();

      const dedupeKey = `${rowObj.id || ""}|${text}|${moneyDelta ?? ""}`;
      if (seenBalanceRowKeys.has(dedupeKey)) return null;
      seenBalanceRowKeys.add(dedupeKey);
      if (seenBalanceRowKeys.size > 400) {
        const first = seenBalanceRowKeys.values().next().value;
        if (first) seenBalanceRowKeys.delete(first);
      }

      const rawSym = extractSymbolFromText(text) || rowObj.symbol || "";
      const sym = resolveCanonicalSymbol(rawSym);
      const isComm = /\bcommission\b/i.test(text);
      const orderId = rowObj.order != null ? String(rowObj.order) : rowObj.orderId != null ? String(rowObj.orderId) : null;

      // If commission applies to an open position, emit COMMISSION only for live non-bulk feeds within 30s (never historical account_history dumps)
      const isBulkHistory = /_balance$|^dom_balance$/.test(String(traceSource || ""));
      if (isComm && !isBulkHistory && Math.abs(Date.now() - tsMs) < 30000 && moneyDelta != null && Math.abs(moneyDelta) > 0 && sym && trackedPositions.has(sym)) {
        emit(
          {
            type: EM.EVENT_TYPES.COMMISSION,
            symbol: sym,
            rawSymbol: rawSym || sym,
            fees: Math.abs(moneyDelta),
            orderId: orderId || (rowObj.id != null ? String(rowObj.id) : null),
            tsMs,
          },
          traceSource || "balance_history",
          rowObj
        );
      }

      return emit(
        {
          type: EM.EVENT_TYPES.BALANCE_HISTORY_ROW,
          symbol: sym || EM.normalizeSymbol(rawSym) || "BALANCE",
          rawSymbol: rawSym,
          realizedPnl: !isComm ? moneyDelta : null,
          fees: isComm && moneyDelta != null ? Math.abs(moneyDelta) : 0,
          meta: {
            balanceRow: {
              id: rowObj.id != null ? String(rowObj.id) : null,
              orderId,
              text,
              moneyDelta,
              symbol: rawSym,
              tsMs,
              currency: rowObj.currency || "USD",
            },
          },
          tsMs,
        },
        traceSource || "balance_history",
        rowObj
      );
    }

    // ─── UNIFIED POSITION / FILL / SL-TP RECONCILIATION ───────────────────────

    function applyFill(fill, traceSource, rawPayload) {
      const now = fill.tsMs || Date.now();
      const side = EM.normalizeSide(fill.side, fill.signedQty);
      const qty = Math.abs(EM.toNum(fill.qty ?? fill.signedQty) ?? 0);
      const price = EM.toNum(fill.price ?? fill.avgPrice);
      const symbol = resolveCanonicalSymbol(fill.symbol, side, qty);

      if (!symbol || !side || qty <= EPS || price == null) return null;

      // Cross-source dedupe (e.g. toast + network both report the exact same fill within 2s)
      const fillKey = fill.executionId
        ? `exec:${fill.executionId}`
        : `${symbol}:${side}:${qty}:${price}`;
      const prevFill = recentFills.get(fillKey);
      if (prevFill && now - prevFill.tsMs < 2000) {
        return null;
      }
      recentFills.set(fillKey, { tsMs: now, side, qty, price });

      const fees = Math.abs(
        EM.toNum(fill.fees ?? fill.fee ?? fill.commission ?? fill.brokerCommission ?? fill.commissionAmount) ?? 0
      );
      const realizedPnl = EM.toNum(fill.realizedPnl ?? fill.pnl);

      latestPrices.set(symbol, price);
      const prev = trackedPositions.get(symbol);

      if (!prev) {
        const sl = EM.sanitizePrice(fill.sl ?? fill.stopLoss, price);
        const tp = EM.sanitizePrice(fill.tp ?? fill.takeProfit, price);
        trackedPositions.set(symbol, {
          symbol,
          rawSymbol: fill.symbol || symbol,
          side,
          qty,
          avgPrice: price,
          sl,
          tp,
          lastPrice: price,
          positionId: fill.positionId || null,
        });
        return emit(
          {
            type: EM.EVENT_TYPES.POSITION_OPENED,
            symbol,
            rawSymbol: fill.symbol || symbol,
            side,
            qty,
            price,
            sl,
            tp,
            marketPrice: price,
            fees,
            orderId: fill.orderId || null,
            positionId: fill.positionId || null,
            executionId: fill.executionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      // Same direction -> scale-in
      if (prev.side === side) {
        const newQty = EM.round6(prev.qty + qty);
        const newAvg = EM.round6((prev.avgPrice * prev.qty + price * qty) / newQty);
        prev.qty = newQty;
        prev.avgPrice = newAvg;
        prev.lastPrice = price;
        const cleanSl = EM.sanitizePrice(fill.sl, price);
        const cleanTp = EM.sanitizePrice(fill.tp, price);
        if (cleanSl != null) prev.sl = cleanSl;
        if (cleanTp != null) prev.tp = cleanTp;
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
            positionId: fill.positionId || prev.positionId || null,
            executionId: fill.executionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      // Opposite direction -> partial close, full close, or reversal
      if (qty < prev.qty - EPS) {
        prev.qty = EM.round6(prev.qty - qty);
        prev.lastPrice = price;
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
            positionId: fill.positionId || prev.positionId || null,
            executionId: fill.executionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      if (Math.abs(qty - prev.qty) <= EPS) {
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
            positionId: fill.positionId || prev.positionId || null,
            executionId: fill.executionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      // Reversal (excess qty flips side)
      const excessQty = EM.round6(qty - prev.qty);
      const closedEv = emit(
        {
          type: EM.EVENT_TYPES.POSITION_CLOSED,
          symbol,
          rawSymbol: prev.rawSymbol,
          side: prev.side,
          qty: prev.qty,
          price,
          marketPrice: price,
          reason: fill.reason || EM.EXIT_REASONS.MANUAL,
          fees,
          orderId: fill.orderId || null,
          positionId: fill.positionId || prev.positionId || null,
          executionId: fill.executionId || null,
          tsMs: now,
        },
        traceSource,
        rawPayload
      );
      trackedPositions.set(symbol, {
        symbol,
        rawSymbol: fill.symbol || prev.rawSymbol,
        side,
        qty: excessQty,
        avgPrice: price,
        sl: EM.toNum(fill.sl ?? fill.stopLoss),
        tp: EM.toNum(fill.tp ?? fill.takeProfit),
        lastPrice: price,
        positionId: fill.positionId || null,
      });
      emit(
        {
          type: EM.EVENT_TYPES.POSITION_OPENED,
          symbol,
          rawSymbol: fill.symbol || prev.rawSymbol,
          side,
          qty: excessQty,
          price,
          marketPrice: price,
          orderId: fill.orderId || null,
          positionId: fill.positionId || null,
          tsMs: now + 1,
        },
        traceSource,
        rawPayload
      );
      return closedEv;
    }

    function applyBracketCancel(kind, info, traceSource, rawPayload) {
      const now = info.tsMs || Date.now();
      const orderSide = EM.normalizeSide(info.orderSide ?? info.side);
      const qty = EM.toNum(info.qty);
      const symbol = resolveCanonicalSymbol(info.symbol, orderSide, qty);
      if (!symbol) return null;
      const pos = trackedPositions.get(symbol);
      if (!pos) return null;

      const marketPrice = EM.toNum(info.marketPrice) ?? getLatestPriceFor(symbol) ?? pos.avgPrice;
      if (kind === "SL" && pos.sl != null) {
        const oldPrice = pos.sl;
        pos.sl = null;
        return emit(
          {
            type: EM.EVENT_TYPES.SL_CANCELLED,
            symbol,
            rawSymbol: pos.rawSymbol,
            side: pos.side,
            qty: qty ?? pos.qty,
            oldPrice,
            marketPrice,
            orderId: info.orderId || null,
            positionId: pos.positionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }
      if (kind === "TP" && pos.tp != null) {
        const oldPrice = pos.tp;
        pos.tp = null;
        return emit(
          {
            type: EM.EVENT_TYPES.TP_CANCELLED,
            symbol,
            rawSymbol: pos.rawSymbol,
            side: pos.side,
            qty: qty ?? pos.qty,
            oldPrice,
            marketPrice,
            orderId: info.orderId || null,
            positionId: pos.positionId || null,
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }
      return null;
    }

    function applyBracketUpdate(kind, info, traceSource, rawPayload) {
      const now = info.tsMs || Date.now();
      const orderSide = EM.normalizeSide(info.orderSide ?? info.side);
      const qty = EM.toNum(info.qty);
      const symbol = resolveCanonicalSymbol(info.symbol, orderSide, qty);
      if (!symbol) return null;

      const pos = trackedPositions.get(symbol);
      if (!pos) return null;

      const marketPrice = EM.toNum(info.marketPrice) ?? getLatestPriceFor(symbol) ?? pos.avgPrice;
      const newPrice = EM.sanitizePrice(info.price ?? info.newPrice, pos.avgPrice || marketPrice);
      if (newPrice == null || newPrice <= 0) return null;

      if (kind === "SL") {
        if (pos.sl != null && Math.abs(pos.sl - newPrice) <= EPS) return null;
        const isSnapshotSource = /pos|snapshot|dom/.test(String(traceSource || ""));
        if (
          isSnapshotSource &&
          !info.explicitModify &&
          pos.slPrev != null &&
          pos.slUpdatedAt != null &&
          now - pos.slUpdatedAt <= 2500 &&
          Math.abs(pos.slPrev - newPrice) <= EPS
        ) {
          return null;
        }
        const oldPrice = pos.sl;
        const isExplicitModify = Boolean(info.explicitModify);
        const type =
          isExplicitModify || oldPrice != null
            ? EM.EVENT_TYPES.SL_MODIFIED
            : EM.EVENT_TYPES.SL_SET;
        pos.slPrev = oldPrice;
        pos.slUpdatedAt = now;
        pos.sl = newPrice;
        return emit(
          {
            type,
            symbol,
            rawSymbol: pos.rawSymbol,
            side: pos.side,
            qty: qty ?? pos.qty,
            oldPrice,
            newPrice,
            price: newPrice,
            marketPrice,
            orderId: info.orderId || null,
            positionId: pos.positionId || null,
            explicitModify: isExplicitModify,
            brokerAck: traceSource === "toast",
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }

      if (kind === "TP") {
        if (pos.tp != null && Math.abs(pos.tp - newPrice) <= EPS) return null;
        const isSnapshotSource = /pos|snapshot|dom/.test(String(traceSource || ""));
        if (
          isSnapshotSource &&
          !info.explicitModify &&
          pos.tpPrev != null &&
          pos.tpUpdatedAt != null &&
          now - pos.tpUpdatedAt <= 2500 &&
          Math.abs(pos.tpPrev - newPrice) <= EPS
        ) {
          return null;
        }
        const oldPrice = pos.tp;
        const isExplicitModify = Boolean(info.explicitModify);
        const type =
          isExplicitModify || oldPrice != null
            ? EM.EVENT_TYPES.TP_MODIFIED
            : EM.EVENT_TYPES.TP_SET;
        pos.tpPrev = oldPrice;
        pos.tpUpdatedAt = now;
        pos.tp = newPrice;
        return emit(
          {
            type,
            symbol,
            rawSymbol: pos.rawSymbol,
            side: pos.side,
            qty: qty ?? pos.qty,
            oldPrice,
            newPrice,
            price: newPrice,
            marketPrice,
            orderId: info.orderId || null,
            positionId: pos.positionId || null,
            explicitModify: isExplicitModify,
            brokerAck: traceSource === "toast",
            tsMs: now,
          },
          traceSource,
          rawPayload
        );
      }
      return null;
    }

    function reconcilePositions(snapshotList, tsMs, traceSource, allowEmptyClose) {
      const now = tsMs || Date.now();
      const source = traceSource || "snapshot";
      const canCloseMissing = allowEmptyClose !== false;
      const seenSymbols = new Set();

      for (const item of snapshotList || []) {
        const rawSym = item.symbol || item.instrument || item.tradableInstrumentId || "";
        const symbol = resolveCanonicalSymbol(rawSym);
        const side = EM.normalizeSide(item.side ?? item.direction, item.signedQty ?? item.qty);
        const qty = Math.abs(EM.toNum(item.qty ?? item.signedQty ?? item.quantity ?? item.size) ?? 0);
        const avgPrice = EM.toNum(item.avgPrice ?? item.avg_price ?? item.price);
        const sl = EM.sanitizePrice(item.sl ?? item.stopLoss ?? item.stop_loss, avgPrice);
        const tp = EM.sanitizePrice(item.tp ?? item.takeProfit ?? item.take_profit, avgPrice);
        const lastPrice = EM.toNum(item.lastPrice ?? item.marketPrice ?? item.last);
        const fees = Math.abs(EM.toNum(item.commission ?? item.fees ?? item.fee) ?? 0);

        if (!symbol || !side || qty <= EPS || avgPrice == null) continue;
        seenSymbols.add(symbol);
        if (lastPrice != null && lastPrice > 0) latestPrices.set(symbol, lastPrice);

        const prev = trackedPositions.get(symbol);
        if (!prev) {
          trackedPositions.set(symbol, {
            symbol,
            rawSymbol: rawSym || symbol,
            side,
            qty,
            avgPrice,
            sl,
            tp,
            lastPrice: lastPrice ?? avgPrice,
            positionId: item.positionId || item.id || null,
          });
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
              marketPrice: lastPrice ?? avgPrice,
              fees,
              positionId: item.positionId || item.id || null,
              meta: { isSnapshot: true },
              tsMs: now,
            },
            source,
            item
          );
          continue;
        }

        if (lastPrice != null && lastPrice !== prev.lastPrice) {
          recordPriceTick(symbol, lastPrice, now, source);
        }

        if (prev.side !== side) {
          emit(
            {
              type: EM.EVENT_TYPES.POSITION_CLOSED,
              symbol,
              rawSymbol: prev.rawSymbol,
              side: prev.side,
              qty: prev.qty,
              price: lastPrice ?? avgPrice,
              marketPrice: lastPrice ?? avgPrice,
              reason: EM.EXIT_REASONS.MANUAL,
              positionId: prev.positionId || null,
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
              marketPrice: lastPrice ?? avgPrice,
              fees,
              positionId: item.positionId || item.id || null,
              tsMs: now + 1,
            },
            source,
            item
          );
          trackedPositions.set(symbol, {
            symbol,
            rawSymbol: rawSym || symbol,
            side,
            qty,
            avgPrice,
            sl,
            tp,
            lastPrice: lastPrice ?? avgPrice,
            positionId: item.positionId || item.id || null,
          });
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
              marketPrice: lastPrice ?? avgPrice,
              fees,
              positionId: item.positionId || item.id || prev.positionId || null,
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
              price: EM.toNum(item.fillPrice) ?? lastPrice ?? avgPrice,
              marketPrice: lastPrice ?? avgPrice,
              fees,
              positionId: item.positionId || item.id || prev.positionId || null,
              tsMs: now,
            },
            source,
            item
          );
        }

        let nextSl = prev.sl;
        let nextSlPrev = prev.slPrev;
        let nextSlUpdatedAt = prev.slUpdatedAt;
        if (sl != null && (prev.sl == null || Math.abs(sl - prev.sl) > EPS)) {
          const isStaleSlRevert =
            prev.slPrev != null &&
            prev.slUpdatedAt != null &&
            now - prev.slUpdatedAt <= 2500 &&
            Math.abs(prev.slPrev - sl) <= EPS;
          if (!isStaleSlRevert) {
            emit(
              {
                type: prev.sl == null ? EM.EVENT_TYPES.SL_SET : EM.EVENT_TYPES.SL_MODIFIED,
                symbol,
                rawSymbol: prev.rawSymbol,
                side,
                qty,
                oldPrice: prev.sl,
                newPrice: sl,
                price: sl,
                marketPrice: lastPrice ?? prev.lastPrice ?? avgPrice,
                positionId: prev.positionId || null,
                tsMs: now,
              },
              source,
              item
            );
            nextSlPrev = prev.sl;
            nextSlUpdatedAt = now;
            nextSl = sl;
          }
        }

        let nextTp = prev.tp;
        let nextTpPrev = prev.tpPrev;
        let nextTpUpdatedAt = prev.tpUpdatedAt;
        if (tp != null && (prev.tp == null || Math.abs(tp - prev.tp) > EPS)) {
          const isStaleTpRevert =
            prev.tpPrev != null &&
            prev.tpUpdatedAt != null &&
            now - prev.tpUpdatedAt <= 2500 &&
            Math.abs(prev.tpPrev - tp) <= EPS;
          if (!isStaleTpRevert) {
            emit(
              {
                type: prev.tp == null ? EM.EVENT_TYPES.TP_SET : EM.EVENT_TYPES.TP_MODIFIED,
                symbol,
                rawSymbol: prev.rawSymbol,
                side,
                qty,
                oldPrice: prev.tp,
                newPrice: tp,
                price: tp,
                marketPrice: lastPrice ?? prev.lastPrice ?? avgPrice,
                positionId: prev.positionId || null,
                tsMs: now,
              },
              source,
              item
            );
            nextTpPrev = prev.tp;
            nextTpUpdatedAt = now;
            nextTp = tp;
          }
        }

        trackedPositions.set(symbol, {
          symbol,
          rawSymbol: rawSym || prev.rawSymbol,
          side,
          qty,
          avgPrice,
          sl: nextSl,
          slPrev: nextSlPrev,
          slUpdatedAt: nextSlUpdatedAt,
          tp: nextTp,
          tpPrev: nextTpPrev,
          tpUpdatedAt: nextTpUpdatedAt,
          lastPrice: lastPrice ?? prev.lastPrice ?? avgPrice,
          positionId: item.positionId || item.id || prev.positionId,
        });
      }

      if (canCloseMissing) {
        for (const [sym, prev] of Array.from(trackedPositions.entries())) {
          if (!seenSymbols.has(sym)) {
            const exitPrice = getLatestPriceFor(sym) ?? prev.lastPrice ?? prev.avgPrice;
            emit(
              {
                type: EM.EVENT_TYPES.POSITION_CLOSED,
                symbol: sym,
                rawSymbol: prev.rawSymbol,
                side: prev.side,
                qty: prev.qty,
                price: exitPrice,
                marketPrice: exitPrice,
                positionId: prev.positionId || null,
                tsMs: now,
              },
              source,
              { closedMissingSymbol: sym }
            );
            trackedPositions.delete(sym);
          }
        }
      }
    }

    function reconcileOrders(ordersList, tsMs, traceSource) {
      if (!Array.isArray(ordersList) || ordersList.length === 0) return;
      const now = tsMs || Date.now();
      const source = traceSource || "orders";

      for (const o of ordersList) {
        if (!o || typeof o !== "object") continue;
        const status = String(o.status || o.state || "").toLowerCase();
        const rawSym = o.symbol || o.instrument || o.tradableInstrumentId || "";
        const typeStr = String(o.type || o.orderType || o.kind || "").toLowerCase();
        const side = EM.normalizeSide(o.side ?? o.direction);
        const qty = Math.abs(EM.toNum(o.qty ?? o.quantity ?? o.size) ?? 0) || null;
        const orderId = o.id || o.orderId || null;

        let targetSym = rawSym;
        if (!targetSym && o.parentId) {
          for (const p of trackedPositions.values()) {
            if (p.positionId && String(p.positionId) === String(o.parentId)) {
              targetSym = p.symbol;
              break;
            }
          }
        }

        const resolvedSym = resolveCanonicalSymbol(targetSym, side, qty);
        const pos = resolvedSym ? trackedPositions.get(resolvedSym) : null;
        if (!pos) continue;

        if (status && /cancel/.test(status)) {
          if (/stop/.test(typeStr) || o.stopPrice != null || o.stopLoss != null) {
            applyBracketCancel("SL", { symbol: resolvedSym, orderSide: side, qty, orderId, tsMs: now }, source, o);
          } else if (/limit|take\s*profit|tp/.test(typeStr) || o.limitPrice != null || o.takeProfit != null) {
            applyBracketCancel("TP", { symbol: resolvedSym, orderSide: side, qty, orderId, tsMs: now }, source, o);
          }
          continue;
        }

        if (status && /reject|inactive|filled|executed/.test(status)) continue;

        const stopPrice = EM.toNum(o.stopPrice ?? o.stop_price ?? o.stopLoss ?? o.sl);
        const limitPrice = EM.toNum(o.limitPrice ?? o.limit_price ?? o.takeProfit ?? o.tp);
        const genericPrice = EM.toNum(o.price);

        const isOpposite = side && side !== pos.side;
        const isBracket = Boolean(o.parentId || isOpposite || /stop\s*loss|take\s*profit|sl|tp/.test(typeStr));
        if (!isBracket) continue;

        const slPrice =
          /stop/.test(typeStr) || stopPrice != null
            ? stopPrice ?? genericPrice
            : null;
        const tpPrice =
          /limit|take\s*profit|tp/.test(typeStr) || limitPrice != null
            ? limitPrice ?? genericPrice
            : null;

        if (slPrice != null && slPrice > 0) {
          if (orderId != null) {
            knownOrders.set(String(orderId), { kind: "SL", symbol: resolvedSym, side, qty, price: slPrice, parentId: o.parentId ? String(o.parentId) : null, type: typeStr, tsMs: now });
          }
          applyBracketUpdate(
            "SL",
            { symbol: resolvedSym, orderSide: side, qty, price: slPrice, orderId: orderId != null ? String(orderId) : null, tsMs: now },
            source,
            o
          );
        }
        if (tpPrice != null && tpPrice > 0) {
          if (orderId != null) {
            knownOrders.set(String(orderId), { kind: "TP", symbol: resolvedSym, side, qty, price: tpPrice, parentId: o.parentId ? String(o.parentId) : null, type: typeStr, tsMs: now });
          }
          applyBracketUpdate(
            "TP",
            { symbol: resolvedSym, orderSide: side, qty, price: tpPrice, orderId: orderId != null ? String(orderId) : null, tsMs: now },
            source,
            o
          );
        }
      }
    }

    // ─── TRADINGVIEW TOAST NOTIFICATION PARSER ────────────────────────────────

    function extractSymbolFromText(text) {
      const exch = /\b([A-Z0-9_]+:[A-Z0-9!._-]{2,20})\b/.exec(text);
      if (exch) return exch[1];
      const fut = /\b((?:MNQ|MES|MYM|M2K|MGC|MCL|MBT|MET|NQ|ES|YM|RTY|GC|CL|SI|SIL)(?:[FGHJKMNQUVXZ]\d{1,4}|[12]!)?)\b/i.exec(text);
      if (fut) return fut[1].toUpperCase();
      return "";
    }

    function extractQtyAndSideFromText(text) {
      const m = /\b(Buy|Bought|Long|Sell|Sold|Short)\s+(\d+(?:,\d{3})*(?:\.\d+)?)\b/i.exec(text);
      if (m) {
        return {
          side: EM.normalizeSide(m[1]),
          qty: EM.toNum(m[2]),
        };
      }
      const q = /\b(?:closed|qty|quantity|contracts?|units?)\s*:?\s*(\d+(?:,\d{3})*(?:\.\d+)?)\b/i.exec(text);
      return {
        side: /\b(buy|bought|long)\b/i.test(text)
          ? "long"
          : /\b(sell|sold|short)\b/i.test(text)
            ? "short"
            : null,
        qty: q ? EM.toNum(q[1]) : null,
      };
    }

    function extractPriceFromText(text) {
      const m = /\b(?:at|@|price(?:\s*of)?)\s*\$?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)/i.exec(text);
      if (m) return EM.toNum(m[1]);
      return null;
    }

    function extractCommissionFromText(text) {
      const m = /\b(?:commission|fee)\s*:?\s*[-−]?\s*\$?\s*(\d+(?:\.\d+)?)\s*(?:USD|EUR|GBP|USDT)?/i.exec(text);
      if (m) return Math.abs(EM.toNum(m[1]) || 0);
      return 0;
    }

    function parseToastText(rawText, tsMs) {
      if (!rawText || typeof rawText !== "string") return null;
      const text = rawText.replace(/\s+/g, " ").trim();
      if (text.length < 8 || text.length > 600) return null;

      if (!/(order|position|stop\s*loss|take\s*profit|filled|executed|closed|modified|placed|reversed|commission|cancell?ed)/i.test(text)) {
        return null;
      }

      const now = tsMs || Date.now();
      const prevToastAt = recentToasts.get(text);
      if (prevToastAt && now - prevToastAt < (cfg.toastDedupeMs || 1500)) {
        return null;
      }
      recentToasts.set(text, now);
      if (recentToasts.size > 120) {
        const cutoff = now - 10000;
        for (const [k, t] of recentToasts.entries()) {
          if (t < cutoff) recentToasts.delete(k);
        }
      }

      const rawSym = extractSymbolFromText(text);
      const { side, qty } = extractQtyAndSideFromText(text);
      const price = extractPriceFromText(text);
      const fees = extractCommissionFromText(text);

      const isSl = /\bstop\s*loss\b/i.test(text);
      const isTp = /\btake\s*profit\b/i.test(text);
      const isModified = /\bmodif(?:ied|y)\b/i.test(text);
      const isPlaced = /\bplaced\b/i.test(text);
      const isExecuted = /\b(executed|filled)\b/i.test(text);
      const isClosed = /\bposition\b[^.]*\bclosed\b|\bclosed\s+position\b/i.test(text);
      const isCancelled = /\bcancell?ed\b/i.test(text);
      const isRejected = /\brejected\b/i.test(text);

      if (isRejected) return null;

      // Bracket cancel toast
      if (isCancelled && isSl) {
        return applyBracketCancel("SL", { symbol: rawSym, orderSide: side, qty, tsMs: now }, "toast", { text });
      }
      if (isCancelled && isTp) {
        return applyBracketCancel("TP", { symbol: rawSym, orderSide: side, qty, tsMs: now }, "toast", { text });
      }
      if (isCancelled) return null;

      // Standalone commission toast
      if (/\bcommission\b/i.test(text) && !isExecuted && !isClosed && fees > 0) {
        return emitBalanceHistoryRow({ text, moneyDelta: -fees, symbol: rawSym, tsMs: now }, "toast");
      }

      // 1. Stop Loss placed / modified
      if (isSl && (isModified || isPlaced) && !isExecuted && price != null) {
        return applyBracketUpdate(
          "SL",
          {
            symbol: rawSym,
            orderSide: side,
            qty,
            price,
            explicitModify: isModified,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      // 2. Take Profit placed / modified
      if (isTp && (isModified || isPlaced) && !isExecuted && price != null) {
        return applyBracketUpdate(
          "TP",
          {
            symbol: rawSym,
            orderSide: side,
            qty,
            price,
            explicitModify: isModified,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      // 3. Stop Loss executed / filled -> SL exit
      if (isSl && isExecuted) {
        const sym = resolveCanonicalSymbol(rawSym, side, qty);
        const pos = sym ? trackedPositions.get(sym) : null;
        if (!pos) return null;
        const fillSide = side || (pos.side === "long" ? "short" : "long");
        const fillQty = qty || pos.qty;
        const fillPrice = price ?? pos.sl ?? getLatestPriceFor(sym) ?? pos.avgPrice;
        return applyFill(
          {
            symbol: sym,
            side: fillSide,
            qty: fillQty,
            price: fillPrice,
            fees,
            reason: EM.EXIT_REASONS.SL,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      // 4. Take Profit executed / filled -> TP exit
      if (isTp && isExecuted) {
        const sym = resolveCanonicalSymbol(rawSym, side, qty);
        const pos = sym ? trackedPositions.get(sym) : null;
        if (!pos) return null;
        const fillSide = side || (pos.side === "long" ? "short" : "long");
        const fillQty = qty || pos.qty;
        const fillPrice = price ?? pos.tp ?? getLatestPriceFor(sym) ?? pos.avgPrice;
        return applyFill(
          {
            symbol: sym,
            side: fillSide,
            qty: fillQty,
            price: fillPrice,
            fees,
            reason: EM.EXIT_REASONS.TP,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      // 5. Position closed toast
      if (isClosed) {
        const sym = resolveCanonicalSymbol(rawSym, side, qty);
        const pos = sym ? trackedPositions.get(sym) : null;
        if (!pos) return null;
        const exitPrice = price ?? getLatestPriceFor(sym) ?? pos.avgPrice;
        const fillSide = pos.side === "long" ? "short" : "long";
        return applyFill(
          {
            symbol: sym,
            side: fillSide,
            qty: qty || pos.qty,
            price: exitPrice,
            fees,
            reason: EM.EXIT_REASONS.MANUAL,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      // 6. General Order filled / executed
      if (isExecuted && side && qty != null && price != null) {
        return applyFill(
          {
            symbol: rawSym,
            side,
            qty,
            price,
            fees,
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      if (now - lastUnmatchedToastLoggedAt > 2000) {
        lastUnmatchedToastLoggedAt = now;
        emit(
          {
            type: "UNMATCHED_TOAST",
            symbol: rawSym || "SYSTEM",
            meta: { text: text.slice(0, 240) },
            tsMs: now,
          },
          "toast",
          { text }
        );
      }

      return null;
    }

    // ─── STRUCTURED NETWORK & WEBSOCKET PAYLOAD PARSER ────────────────────────

    function extractPositionArray(data, url) {
      if (!data || typeof data !== "object") return null;
      if (Array.isArray(data.positions)) return data.positions;
      if (data.d && Array.isArray(data.d.positions)) return data.d.positions;
      if (Array.isArray(data.d)) {
        if (data.d.length && typeof data.d[0] === "object") {
          const first = data.d[0];
          if (first && (first.avgPrice != null || first.avg_price != null || first.unrealizedPl != null)) {
            return data.d;
          }
        } else if (data.d.length === 0 && /positions/i.test(String(url || ""))) {
          return data.d;
        }
      }
      if (Array.isArray(data)) {
        if (data.length && typeof data[0] === "object") {
          const first = data[0];
          if (first && (first.avgPrice != null || first.avg_price != null || first.unrealizedPl != null)) {
            return data;
          }
        } else if (data.length === 0 && /positions/i.test(String(url || ""))) {
          return data;
        }
      }
      return null;
    }

    function extractOrdersArray(data) {
      if (!data || typeof data !== "object") return null;
      if (Array.isArray(data.orders)) return data.orders;
      if (data.d && Array.isArray(data.d.orders)) return data.d.orders;
      if (Array.isArray(data.d) && data.d.length && typeof data.d[0] === "object") {
        const first = data.d[0];
        if (first && (first.stopPrice != null || first.limitPrice != null || first.orderType != null || first.parentId != null)) {
          return data.d;
        }
      }
      if (Array.isArray(data) && data.length && typeof data[0] === "object") {
        const first = data[0];
        if (first && (first.stopPrice != null || first.limitPrice != null || first.orderType != null || first.parentId != null)) {
          return data;
        }
      }
      return null;
    }

    function extractExecutionsArray(data, url) {
      if (!data || typeof data !== "object") return null;
      if (Array.isArray(data.executions)) return data.executions;
      if (data.d && Array.isArray(data.d.executions)) return data.d.executions;
      if (Array.isArray(data.fills)) return data.fills;
      if (data.d && Array.isArray(data.d.fills)) return data.d.fills;
      if (/executions|fills/i.test(String(url || ""))) {
        if (Array.isArray(data.d)) return data.d;
        if (Array.isArray(data)) return data;
      }
      return null;
    }

    function extractBalanceHistoryArray(data) {
      if (!data || typeof data !== "object") return null;
      const candidates = [
        data.balanceHistory,
        data.balance_history,
        data.accountHistory,
        data.history,
        data.ledger,
        data.transactions,
        data.d && data.d.balanceHistory,
        data.d && data.d.accountHistory,
        data.d && data.d.history,
        data.d && data.d.ledger,
        Array.isArray(data.d) ? data.d : null,
        Array.isArray(data) ? data : null,
      ];
      for (const arr of candidates) {
        if (!Array.isArray(arr) || arr.length === 0) continue;
        const sample = arr[0];
        if (sample && typeof sample === "object") {
          const txt = String(sample.text || sample.action || sample.description || sample.comment || sample.message || "");
          if (/(close\s+(long|short)\s+position|commission\s+for|position\s+avg\s+price)/i.test(txt)) {
            return arr;
          }
        }
      }
      return null;
    }

    function inspectStructuredPayload(data, sourceHint, urlHint) {
      if (!data || typeof data !== "object") return;
      const now = Date.now();
      const source = sourceHint || "network";
      const url = urlHint || "";

      emitRawFrame(source, "in", url, data);
      if (/fetch_res|xhr_res|ws/.test(source)) lastStructuredBrokerMs = now;

      if (now - lastBrokerNetLoggedAt > 2000) {
        lastBrokerNetLoggedAt = now;
        emit(
          {
            type: "BROKER_NET_SEEN",
            symbol: "SYSTEM",
            meta: { source, url: String(url).slice(0, 180), keys: Object.keys(data).slice(0, 12) },
            tsMs: now,
          },
          source,
          { url, keys: Object.keys(data).slice(0, 12) }
        );
      }

      // 0. Balance history rows (ground truth P&L + commissions)
      const balanceRows = extractBalanceHistoryArray(data);
      if (balanceRows) {
        for (const row of balanceRows) {
          emitBalanceHistoryRow(row, `${source}_balance`);
        }
      } else if (data.balanceRow || (data.d && data.d.balanceRow)) {
        emitBalanceHistoryRow(data.balanceRow || data.d.balanceRow, `${source}_balance`);
      }

      // 1. Executions array
      const execList = extractExecutionsArray(data, url);
      if (execList) {
        for (const exec of execList) {
          if (!exec || !exec.symbol) continue;
          applyFill(
            {
              symbol: exec.symbol,
              side: exec.side,
              qty: exec.qty ?? exec.quantity,
              price: exec.price ?? exec.avgPrice,
              sl: exec.stopLoss ?? exec.sl,
              tp: exec.takeProfit ?? exec.tp,
              fees: exec.commission ?? exec.fee ?? exec.fees ?? 0,
              realizedPnl: exec.realizedPnl ?? exec.pnl ?? null,
              reason: exec.reason || exec.closeReason || null,
              orderId: exec.orderId || null,
              positionId: exec.positionId || null,
              executionId: exec.id || exec.executionId || null,
              tsMs: exec.time || exec.tsMs || now,
            },
            source,
            exec
          );
        }
      }

      // 2. Positions snapshot
      const posList = extractPositionArray(data, url);
      if (posList) {
        const normalized = posList
          .map((p) => ({
            id: p.id || p.positionId || null,
            positionId: p.positionId || p.id || null,
            symbol: p.symbol || p.instrument || p.tradableInstrumentId,
            side: p.side ?? p.direction,
            signedQty: p.qty ?? p.quantity ?? p.size,
            avgPrice: p.avgPrice ?? p.avg_price ?? p.price,
            sl: p.stopLoss ?? p.stop_loss ?? p.sl,
            tp: p.takeProfit ?? p.take_profit ?? p.tp,
            lastPrice: p.lastPrice ?? p.last ?? p.markPrice ?? p.currentPrice,
            commission: p.commission ?? p.fees ?? p.fee ?? 0,
          }))
          .filter((p) => p.symbol);
        const allowEmptyClose =
          posList.length === 0
            ? /positions|state/i.test(url) ||
              Array.isArray(data.positions) ||
              Boolean(data.d && Array.isArray(data.d.positions))
            : true;
        reconcilePositions(normalized, now, source, allowEmptyClose);
      }

      // 3. Working bracket orders (SL/TP place, modify, cancel)
      const ordersList = extractOrdersArray(data);
      if (ordersList) {
        reconcileOrders(ordersList, now, source);
      }

      // 4. Single execution / fill object
      const exec = data.execution || (data.d && data.d.execution) || null;
      if (exec && exec.symbol && (exec.price != null || exec.avgPrice != null)) {
        applyFill(
          {
            symbol: exec.symbol,
            side: exec.side,
            qty: exec.qty ?? exec.quantity,
            price: exec.price ?? exec.avgPrice,
            sl: exec.stopLoss ?? exec.sl,
            tp: exec.takeProfit ?? exec.tp,
            fees: exec.commission ?? exec.fee ?? exec.fees ?? 0,
            realizedPnl: exec.realizedPnl ?? exec.pnl ?? null,
            reason: exec.reason || exec.closeReason || null,
            orderId: exec.orderId || null,
            positionId: exec.positionId || null,
            executionId: exec.id || exec.executionId || null,
            tsMs: exec.time || exec.tsMs || now,
          },
          source,
          exec
        );
      }

      // 5. Single order modification / placement / cancel object
      const singleOrder =
        data.order ||
        (data.d && data.d.order) ||
        (data.stopLoss != null || data.takeProfit != null || data.stopPrice != null || data.limitPrice != null || data.sl != null || data.tp != null
          ? data
          : null);
      if (singleOrder && typeof singleOrder === "object" && !Array.isArray(singleOrder)) {
        const status = String(singleOrder.status || singleOrder.state || "").toLowerCase();
        const isCancelUrl = /cancel/i.test(url) || /cancel/.test(status);
        const isModifyUrl = /modify|bracket|order/i.test(url);
        const rawSym = singleOrder.symbol || singleOrder.instrument || "";
        const normSym = resolveCanonicalSymbol(rawSym);
        const refPx = (normSym && trackedPositions.get(normSym) && trackedPositions.get(normSym).avgPrice) || getLatestPriceFor(normSym) || EM.toNum(singleOrder.price);
        const slVal = EM.sanitizePrice(singleOrder.stopLoss ?? singleOrder.stop_loss ?? singleOrder.stopPrice ?? singleOrder.sl, refPx);
        const tpVal = EM.sanitizePrice(singleOrder.takeProfit ?? singleOrder.take_profit ?? singleOrder.limitPrice ?? singleOrder.tp, refPx);
        const ordId = singleOrder.id != null ? String(singleOrder.id) : singleOrder.orderId != null ? String(singleOrder.orderId) : null;

        // If placing a new entry order with attached SL/TP while flat, remember brackets for imminent fill
        if (!isCancelUrl && (slVal != null || tpVal != null) && (!normSym || !trackedPositions.has(normSym))) {
          const entry = { sl: slVal, tp: tpVal, tsMs: now };
          if (ordId) pendingEntryBrackets.set(`ord:${ordId}`, entry);
          if (normSym) pendingEntryBrackets.set(`sym:${normSym}`, entry);
        }

        if (isCancelUrl) {
          const typeStr = String(singleOrder.type || singleOrder.orderType || "").toLowerCase();
          if (/stop/.test(typeStr) || slVal != null) {
            applyBracketCancel("SL", { symbol: rawSym, orderSide: singleOrder.side, qty: singleOrder.qty, orderId: ordId, tsMs: now }, source, singleOrder);
          }
          if (/limit|take\s*profit|tp/.test(typeStr) || tpVal != null) {
            applyBracketCancel("TP", { symbol: rawSym, orderSide: singleOrder.side, qty: singleOrder.qty, orderId: ordId, tsMs: now }, source, singleOrder);
          }
        } else {
          if (slVal != null) {
            applyBracketUpdate(
              "SL",
              {
                symbol: rawSym,
                orderSide: singleOrder.side,
                qty: singleOrder.qty ?? singleOrder.quantity,
                price: slVal,
                orderId: ordId,
                explicitModify: isModifyUrl,
                tsMs: now,
              },
              source,
              singleOrder
            );
          }
          if (tpVal != null) {
            applyBracketUpdate(
              "TP",
              {
                symbol: rawSym,
                orderSide: singleOrder.side,
                qty: singleOrder.qty ?? singleOrder.quantity,
                price: tpVal,
                orderId: ordId,
                explicitModify: isModifyUrl,
                tsMs: now,
              },
              source,
              singleOrder
            );
          }
        }
      }
    }

    /**
     * Handle TradingView pushstream trading channel messages:
     * { _ts, m: "order_update"|"execution_update"|"position_update"|"account_change_update"|..., p: {...} }
     */
    function handlePushstreamTradingEvent(content, fallbackNow) {
      if (!content || typeof content !== "object") return;
      const m = String(content.m || "");
      const p = content.p;
      if (!m || !p || typeof p !== "object") return;
      const evTs =
        typeof content._ts === "number" && content._ts > 1e12
          ? content._ts
          : fallbackNow || Date.now();

      emitRawFrame("ws", "in", `ws://pushstream/trading/${m}`, { m, p, _ts: evTs });
      lastStructuredBrokerMs = Date.now();
      if (evTs - lastBrokerNetLoggedAt > 2000) {
        lastBrokerNetLoggedAt = evTs;
        emit(
          {
            type: "BROKER_NET_SEEN",
            symbol: "SYSTEM",
            meta: { source: "ws_pushstream", m, keys: Object.keys(p).slice(0, 12) },
            tsMs: evTs,
          },
          "ws_pushstream",
          { m, keys: Object.keys(p).slice(0, 12) }
        );
      }

      if (m === "account_change_update") {
        emitBalanceHistoryRow(p, "ws_balance");
        return;
      }

      if (m === "order_update") {
        const orderId = p.id != null ? String(p.id) : p.orderId != null ? String(p.orderId) : null;
        const status = String(p.status || p.state || "").toLowerCase();
        const typeStr = String(p.type || p.orderType || "").toLowerCase();
        const side = EM.normalizeSide(p.side);
        const qty = Math.abs(EM.toNum(p.qty ?? p.quantity) ?? 0) || null;
        const rawSym = p.symbol || "";
        const sym = resolveCanonicalSymbol(rawSym, side, qty);
        const refPx = (sym && trackedPositions.get(sym) && trackedPositions.get(sym).avgPrice) || getLatestPriceFor(sym) || EM.toNum(p.price ?? p["limit-price"] ?? p["stop-price"]);
        const slOnOrder = EM.sanitizePrice(p.sl ?? p.stopLoss ?? p.stop_loss, refPx);
        const tpOnOrder = EM.sanitizePrice(p.tp ?? p.takeProfit ?? p.take_profit, refPx);
        const stopPrice = EM.sanitizePrice(p.stopPrice ?? p.stop_price, refPx);
        const limitPrice = EM.sanitizePrice(p.limitPrice ?? p.limit_price, refPx);
        const orderPrice = EM.sanitizePrice(p.price ?? p["limit-price"] ?? p["stop-price"], refPx);

        // Entry order with attached SL/TP while flat -> remember brackets for execution_update
        if ((slOnOrder != null || tpOnOrder != null) && (!sym || !trackedPositions.has(sym))) {
          const entry = { sl: slOnOrder, tp: tpOnOrder, tsMs: evTs };
          if (orderId) pendingEntryBrackets.set(`ord:${orderId}`, entry);
          if (sym) pendingEntryBrackets.set(`sym:${sym}`, entry);
        }

        const pos = sym ? trackedPositions.get(sym) : null;
        const prevKnown = orderId ? knownOrders.get(orderId) : null;
        const parentId = p.parentId != null ? String(p.parentId) : p.parent != null ? String(p.parent) : p["parent-id"] != null ? String(p["parent-id"]) : null;
        const parentType = String(p.parentType || p["parent-type"] || "").toLowerCase();

        // Determine if this order is a bracket SL or TP order
        let bracketKind = prevKnown && (prevKnown.kind === "SL" || prevKnown.kind === "TP") ? prevKnown.kind : null;
        if (!bracketKind && pos && side && side !== pos.side) {
          if (/stop/.test(typeStr) || stopPrice != null) {
            bracketKind = "SL";
          } else if (/limit|take\s*profit|tp/.test(typeStr) || limitPrice != null) {
            const px = limitPrice ?? orderPrice;
            const isProfitSide =
              px != null && (pos.side === "long" ? px > pos.avgPrice : px < pos.avgPrice);
            if (parentId || parentType === "position" || parentType === "order" || isProfitSide) {
              bracketKind = "TP";
            }
          }
        }

        if (status && /cancel/.test(status)) {
          const cancelReason = String((p.misc && (p.misc.cancel_reason || p.misc.cancelReason)) || "").toLowerCase();
          // Ignore automatic broker OCO / position-close sibling cancellations
          if (cancelReason.includes("oco") || cancelReason.includes("position") || cancelReason.includes("close")) {
            if (orderId) knownOrders.delete(orderId);
            return;
          }
          if (bracketKind && sym) {
            const cKey = `${sym}:${bracketKind}`;
            if (deferredCancelTimers.has(cKey)) clearTimeout(deferredCancelTimers.get(cKey));
            const cTimer = setTimeout(() => {
              deferredCancelTimers.delete(cKey);
              if (trackedPositions.has(sym)) {
                applyBracketCancel(bracketKind, { symbol: sym || rawSym, orderSide: side, qty, orderId, tsMs: evTs }, "ws_order", p);
              }
            }, 250);
            deferredCancelTimers.set(cKey, cTimer);
          }
          if (orderId) knownOrders.delete(orderId);
          return;
        }

        if (status && /reject/.test(status)) {
          if (orderId) knownOrders.delete(orderId);
          return;
        }

        if (status && /filled|executed/.test(status)) {
          // Keep in knownOrders briefly so execution_update (arriving ~5ms later) knows SL vs TP exit reason
          if (orderId && bracketKind) {
            knownOrders.set(orderId, { kind: bracketKind, symbol: sym, side, qty, price: orderPrice, parentId, type: typeStr, tsMs: evTs });
          }
          return;
        }

        // Working / placed / modified bracket order
        if (bracketKind && pos) {
          const px = bracketKind === "SL" ? (stopPrice ?? orderPrice) : (limitPrice ?? orderPrice);
          if (px != null && px > 0) {
            const explicitModify = Boolean(prevKnown && prevKnown.price != null && Math.abs(prevKnown.price - px) > EPS);
            if (orderId) {
              knownOrders.set(orderId, { kind: bracketKind, symbol: sym, side, qty, price: px, parentId, type: typeStr, tsMs: evTs });
            }
            applyBracketUpdate(
              bracketKind,
              { symbol: sym || rawSym, orderSide: side, qty, price: px, orderId, explicitModify, tsMs: evTs },
              "ws_order",
              p
            );
          }
        } else if (pos && (slOnOrder != null || tpOnOrder != null)) {
          if (slOnOrder != null && slOnOrder > 0) {
            applyBracketUpdate("SL", { symbol: sym || rawSym, orderSide: side, qty, price: slOnOrder, orderId, tsMs: evTs }, "ws_order", p);
          }
          if (tpOnOrder != null && tpOnOrder > 0) {
            applyBracketUpdate("TP", { symbol: sym || rawSym, orderSide: side, qty, price: tpOnOrder, orderId, tsMs: evTs }, "ws_order", p);
          }
        } else if (!pos && orderId && orderPrice != null && orderPrice > 0 && /working|placing|placed|open/.test(status || "working")) {
          if (prevKnown && prevKnown.kind === "ENTRY" && prevKnown.price != null && Math.abs(prevKnown.price - orderPrice) > EPS) {
            emit(
              {
                type: EM.EVENT_TYPES.ENTRY_MODIFIED,
                symbol: sym || rawSym,
                rawSymbol: rawSym || sym,
                side,
                qty,
                oldPrice: prevKnown.price,
                newPrice: orderPrice,
                price: orderPrice,
                orderId,
                tsMs: evTs,
              },
              "ws_order",
              p
            );
          }
          knownOrders.set(orderId, { kind: "ENTRY", symbol: sym || rawSym, side, qty, price: orderPrice, parentId, type: typeStr, tsMs: evTs });
        }
        return;
      }

      if (m === "execution_update") {
        const rawSym = p.symbol || "";
        const side = EM.normalizeSide(p.side);
        const qty = Math.abs(EM.toNum(p.qty ?? p.quantity) ?? 0);
        const price = EM.toNum(p.price ?? p.avgPrice);
        const sym = resolveCanonicalSymbol(rawSym, side, qty);
        const orderId = p.order != null ? String(p.order) : p.orderId != null ? String(p.orderId) : null;
        const execId = p.id != null ? String(p.id) : null;

        // Cancel any deferred position_update fallback or OCO cancel timers for this symbol
        if (sym && deferredPositionTimers.has(sym)) {
          clearTimeout(deferredPositionTimers.get(sym));
          deferredPositionTimers.delete(sym);
        }
        if (sym) {
          for (const kind of ["SL", "TP"]) {
            const cKey = `${sym}:${kind}`;
            if (deferredCancelTimers.has(cKey)) {
              clearTimeout(deferredCancelTimers.get(cKey));
              deferredCancelTimers.delete(cKey);
            }
          }
        }

        const known = orderId ? knownOrders.get(orderId) : null;
        let reason = null;
        if (known && known.kind === "SL") reason = EM.EXIT_REASONS.SL;
        else if (known && known.kind === "TP") reason = EM.EXIT_REASONS.TP;

        // Attach pending entry SL/TP if this opens a new position
        let pending = null;
        if (orderId && pendingEntryBrackets.has(`ord:${orderId}`)) {
          pending = pendingEntryBrackets.get(`ord:${orderId}`);
          pendingEntryBrackets.delete(`ord:${orderId}`);
        } else if (sym && pendingEntryBrackets.has(`sym:${sym}`)) {
          const cand = pendingEntryBrackets.get(`sym:${sym}`);
          if (cand && evTs - cand.tsMs < 15_000) pending = cand;
          pendingEntryBrackets.delete(`sym:${sym}`);
        }

        const execTsMs =
          typeof p.time === "string" && !Number.isNaN(Date.parse(p.time))
            ? Date.parse(p.time)
            : evTs;

        applyFill(
          {
            symbol: rawSym || sym,
            side,
            qty,
            price,
            fees: p.commission ?? p.fee ?? 0,
            sl: pending ? pending.sl : null,
            tp: pending ? pending.tp : null,
            reason,
            orderId,
            executionId: execId,
            tsMs: Math.abs(evTs - execTsMs) < 5000 ? evTs : execTsMs,
          },
          "ws_exec",
          p
        );
        return;
      }

      if (m === "position_update") {
        const rawSym = p.symbol || "";
        const sym = resolveCanonicalSymbol(rawSym);
        if (!sym) return;
        const sideStr = String(p.side || "").toLowerCase();
        const signedQty = EM.toNum(p.qty ?? p.quantity) ?? 0;
        const absQty = Math.abs(signedQty);
        const avgPrice = EM.toNum(p.avg_price ?? p.avgPrice ?? p.price);
        const posRefPx = avgPrice || (trackedPositions.get(sym) && trackedPositions.get(sym).avgPrice) || getLatestPriceFor(sym);
        const sl = EM.sanitizePrice(p.sl ?? p.stopLoss ?? p.stop_loss, posRefPx);
        const tp = EM.sanitizePrice(p.tp ?? p.takeProfit ?? p.take_profit, posRefPx);

        // Apply bracket updates immediately if present on position_update
        if (trackedPositions.has(sym)) {
          if (sl != null && sl > 0) applyBracketUpdate("SL", { symbol: sym, price: sl, tsMs: evTs }, "ws_pos", p);
          if (tp != null && tp > 0) applyBracketUpdate("TP", { symbol: sym, price: tp, tsMs: evTs }, "ws_pos", p);
        }

        // Defer position_update reconcile by 180ms so execution_update (which carries exact commission/orderId/exit reason) wins first
        if (deferredPositionTimers.has(sym)) {
          clearTimeout(deferredPositionTimers.get(sym));
          deferredPositionTimers.delete(sym);
        }
        const timer = setTimeout(() => {
          deferredPositionTimers.delete(sym);
          if (sideStr === "empty" || absQty <= EPS) {
            if (trackedPositions.has(sym)) {
              const prev = trackedPositions.get(sym);
              const exitPrice = getLatestPriceFor(sym) ?? prev.lastPrice ?? prev.avgPrice;
              emit(
                {
                  type: EM.EVENT_TYPES.POSITION_CLOSED,
                  symbol: sym,
                  rawSymbol: prev.rawSymbol,
                  side: prev.side,
                  qty: prev.qty,
                  price: exitPrice,
                  marketPrice: exitPrice,
                  positionId: prev.positionId || null,
                  tsMs: evTs,
                },
                "ws_pos_fallback",
                p
              );
              trackedPositions.delete(sym);
            }
          } else if (avgPrice != null) {
            reconcilePositions(
              [{ symbol: rawSym || sym, side: sideStr, signedQty, avgPrice, sl, tp }],
              evTs,
              "ws_pos_fallback",
              false
            );
          }
        }, 180);
        deferredPositionTimers.set(sym, timer);
      }
    }

    /**
     * Parse TradingView WebSocket messages (supports ~m~<len>~m~ framed JSON and plain JSON).
     */
    function parseWsMessage(rawData, tsMs) {
      if (typeof rawData !== "string" || !rawData) return;
      const now = tsMs || Date.now();
      const chunks = [];

      if (rawData.startsWith("~m~")) {
        let idx = 0;
        while (idx < rawData.length) {
          if (!rawData.startsWith("~m~", idx)) break;
          const lenEnd = rawData.indexOf("~m~", idx + 3);
          if (lenEnd < 0) break;
          const len = parseInt(rawData.slice(idx + 3, lenEnd), 10);
          if (!Number.isFinite(len) || len <= 0) break;
          const bodyStart = lenEnd + 3;
          const body = rawData.slice(bodyStart, bodyStart + len);
          chunks.push(body);
          idx = bodyStart + len;
        }
      } else {
        chunks.push(rawData);
      }

      for (const chunk of chunks) {
        if (!chunk || chunk[0] !== "{") continue;
        let msg;
        try {
          msg = JSON.parse(chunk);
        } catch {
          continue;
        }

        // Real-time quote tick packet: { m: "qsd", p: [session, { n: "CME_MINI:MNQZ2026", v: { lp: 26540.5 } }] }
        if (msg.m === "qsd" && Array.isArray(msg.p) && msg.p[1] && typeof msg.p[1] === "object") {
          const q = msg.p[1];
          const lp = q.v && (q.v.lp ?? q.v.ask ?? q.v.bid);
          if (q.n && lp != null) {
            recordPriceTick(q.n, lp, now, "ws_quote");
          }
          continue;
        }

        // Direct quote object: { type: "quote", symbol: "...", price: ... }
        if (msg.type === "quote" && msg.symbol && (msg.price != null || msg.lp != null)) {
          recordPriceTick(msg.symbol, msg.price ?? msg.lp, now, "ws_quote");
          continue;
        }

        // TradingView pushstream trading channel envelope:
        // { id, text: { channel: "trading", content: { _ts, m, p, accountId } } }
        if (msg.text && msg.text.channel === "trading" && msg.text.content && typeof msg.text.content === "object") {
          handlePushstreamTradingEvent(msg.text.content, now);
          continue;
        }

        // Broker / paper-trading WS updates (positions, orders, executions, balance history)
        if (
          msg.positions ||
          msg.orders ||
          msg.execution ||
          msg.executions ||
          msg.order ||
          msg.balanceHistory ||
          msg.balanceRow ||
          msg.history ||
          (msg.d &&
            (msg.d.positions ||
              msg.d.orders ||
              msg.d.execution ||
              msg.d.executions ||
              msg.d.order ||
              msg.d.balanceHistory ||
              msg.d.balanceRow ||
              msg.d.history))
        ) {
          inspectStructuredPayload(msg, "ws", "ws");
        }
      }
    }

    // ─── OPTIONAL PASSIVE DOM CROSS-CHECK (ONLY WHEN BOTTOM PANEL IS VISIBLE) ─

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

    function isElementVisible(el) {
      if (!el) return false;
      try {
        const rect = el.getBoundingClientRect();
        return rect.width > 10 && rect.height > 10;
      } catch {
        return true;
      }
    }

    function buildHeaderColumnMap(table) {
      const map = {};
      if (!table) return map;
      const ths = Array.from(table.querySelectorAll("thead th, tr th"));
      ths.forEach((th, idx) => {
        const txt = (th.textContent || "").trim().toLowerCase();
        if (!txt) return;
        if (/\bsymbol\b|\binstrument\b/.test(txt)) map.symbol = idx;
        else if (/\bside\b|\bdir/.test(txt)) map.side = idx;
        else if (/\bqty\b|\bquantity\b|\bsize\b/.test(txt)) map.qty = idx;
        else if (/\bavg\b|\bfill\s*price\b|\bentry\b/.test(txt)) map.avgPrice = idx;
        else if (/\bstop\s*loss\b|\bsl\b/.test(txt)) map.sl = idx;
        else if (/\btake\s*profit\b|\btp\b/.test(txt)) map.tp = idx;
        else if (/\blast\b|\bmark\b|\bprice\b/.test(txt) && map.avgPrice !== idx) map.lastPrice = idx;
        else if (/\btype\b/.test(txt)) map.type = idx;
        else if (/\bstatus\b/.test(txt)) map.status = idx;
        else if (/\baction\b|\bdescription\b|\bcomment\b/.test(txt)) map.action = idx;
        else if (/\bmoney\b|\bamount\b|\bp&l\b|\bpnl\b|\bdelta\b|\bchange\b/.test(txt)) map.money = idx;
        else if (/\btime\b|\bdate\b/.test(txt)) map.time = idx;
      });
      return map;
    }

    function readCellText(row, cells, headerIdx, fallbackSelectors) {
      const byAttr = queryFirst(row, fallbackSelectors);
      if (byAttr && byAttr.textContent) {
        const t = byAttr.textContent.trim();
        if (t) return t;
      }
      if (typeof headerIdx === "number" && cells[headerIdx]) {
        return (cells[headerIdx].textContent || "").trim();
      }
      return "";
    }

    function scanDomPositions() {
      if (!isBrowser) return;
      const panel = queryFirst(document, cfg.selectors.bottomPanel);
      if (!panel || !isElementVisible(panel)) {
        // Panel is closed/minimized/absent — completely normal in Phase 2.
        // Network/WS + toasts drive 100% of capture. Never emit false closes.
        return;
      }

      // Optional cross-check: Balance History table when user has that tab open
      const balanceTable = queryFirst(panel, cfg.selectors.balanceHistoryTables);
      if (balanceTable && isElementVisible(balanceTable)) {
        const bMap = buildHeaderColumnMap(balanceTable);
        const bRows = Array.from(balanceTable.querySelectorAll("tbody tr"));
        for (const row of bRows) {
          const cells = Array.from(row.querySelectorAll("td"));
          const actionText =
            bMap.action != null && cells[bMap.action]
              ? (cells[bMap.action].textContent || "").trim()
              : (row.textContent || "").trim();
          const moneyText = bMap.money != null && cells[bMap.money] ? (cells[bMap.money].textContent || "").trim() : "";
          const timeText = bMap.time != null && cells[bMap.time] ? (cells[bMap.time].textContent || "").trim() : "";
          if (/(close\s+(long|short)\s+position|commission\s+for)/i.test(actionText)) {
            emitBalanceHistoryRow(
              {
                text: actionText,
                moneyDelta: EM.toNum(moneyText),
                time: timeText || undefined,
              },
              "dom_balance"
            );
          }
        }
      }

      // When live WS/REST broker feed is active, skip DOM Orders/Positions polling so stale DOM rows never race with WS events
      if (hasLiveStructuredFeed(Date.now())) return;

      // Optional cross-check: Orders table
      const orderTable = queryFirst(panel, cfg.selectors.orderTables);
      if (orderTable && isElementVisible(orderTable)) {
        const orderHeaderMap = buildHeaderColumnMap(orderTable);
        const orderRows = Array.from(orderTable.querySelectorAll("tbody tr"));
        if (orderRows.length > 0) {
          const parsedOrders = [];
          for (const row of orderRows) {
            const cells = Array.from(row.querySelectorAll("td"));
            const symbol = readCellText(row, cells, orderHeaderMap.symbol, cfg.selectors.symbolCell);
            const side = readCellText(row, cells, orderHeaderMap.side, cfg.selectors.sideCell);
            const type = orderHeaderMap.type != null && cells[orderHeaderMap.type] ? cells[orderHeaderMap.type].textContent.trim() : "";
            const qty = EM.toNum(readCellText(row, cells, orderHeaderMap.qty, cfg.selectors.qtyCell));
            const price = EM.toNum(readCellText(row, cells, orderHeaderMap.avgPrice ?? orderHeaderMap.lastPrice, cfg.selectors.avgPriceCell));
            const status = orderHeaderMap.status != null && cells[orderHeaderMap.status] ? cells[orderHeaderMap.status].textContent.trim() : "working";
            if (symbol && price != null) {
              parsedOrders.push({ symbol, side, type, qty, price, status });
            }
          }
          if (parsedOrders.length > 0) {
            reconcileOrders(parsedOrders, Date.now(), "dom_orders");
          }
        }
      }

      // Optional cross-check: Positions table
      const posTable = queryFirst(panel, cfg.selectors.positionTables);
      const rows = posTable
        ? Array.from(posTable.querySelectorAll("tbody tr"))
        : queryAllFirstMatch(panel, cfg.selectors.positionRows);

      if (!rows.length) {
        const positionsTabActive = Boolean(
          (posTable && isElementVisible(posTable) && /position/i.test(posTable.getAttribute("data-name") || posTable.className || posTable.innerText || "")) ||
            queryFirst(panel, cfg.selectors.positionsTabActive)
        );
        if (positionsTabActive && trackedPositions.size > 0) {
          reconcilePositions([], Date.now(), "dom", true);
        }
        return;
      }

      const headerMap = buildHeaderColumnMap(posTable);
      const lastEl = queryFirst(document, cfg.selectors.lastPriceEl);
      const chartLastPrice = lastEl ? EM.toNum(lastEl.textContent) : null;

      const parsed = [];
      for (const row of rows) {
        const cells = Array.from(row.querySelectorAll("td"));
        const symbol = readCellText(row, cells, headerMap.symbol, cfg.selectors.symbolCell);
        const side = readCellText(row, cells, headerMap.side, cfg.selectors.sideCell);
        const qty = EM.toNum(readCellText(row, cells, headerMap.qty, cfg.selectors.qtyCell));
        const avgPrice = EM.toNum(readCellText(row, cells, headerMap.avgPrice, cfg.selectors.avgPriceCell));
        const sl = EM.toNum(readCellText(row, cells, headerMap.sl, cfg.selectors.slCell));
        const tp = EM.toNum(readCellText(row, cells, headerMap.tp, cfg.selectors.tpCell));
        const rowLast =
          headerMap.lastPrice != null && cells[headerMap.lastPrice]
            ? EM.toNum(cells[headerMap.lastPrice].textContent)
            : null;
        const lastPrice = rowLast ?? chartLastPrice;

        if (symbol && qty != null && avgPrice != null) {
          parsed.push({ symbol, side, signedQty: qty, avgPrice, sl, tp, lastPrice });
        }
      }

      if (parsed.length > 0) {
        reconcilePositions(parsed, Date.now(), "dom", true);
      }
    }

    function extractCleanToastText(el) {
      if (!el) return "";
      try {
        if (typeof el.cloneNode === "function") {
          const clone = el.cloneNode(true);
          if (typeof clone.querySelectorAll === "function") {
            const btns = clone.querySelectorAll("button, [role='button']");
            for (const b of btns) b.remove();
          }
          return (clone.textContent || "").replace(/\s+/g, " ").trim();
        }
      } catch {
        /* fallback */
      }
      return (el.textContent || "").replace(/\s+/g, " ").trim();
    }

    function scanToastNodes(rootNode) {
      if (!rootNode) return;
      const now = Date.now();
      // Toasts are fallback-only; suppress when live WS/REST broker feed is active so stale/delayed toasts never race or double-fire
      if (hasLiveStructuredFeed(now)) return;
      const candidates = [];

      let elNode = rootNode;
      if (rootNode.nodeType === 3) {
        elNode = rootNode.parentElement || null;
      }
      if (!elNode || elNode.nodeType !== 1) return;

      for (const sel of cfg.selectors.toastContainers || []) {
        try {
          if (typeof elNode.matches === "function" && elNode.matches(sel)) {
            candidates.push(elNode);
          }
          if (typeof elNode.closest === "function") {
            const anc = elNode.closest(sel);
            if (anc && !candidates.includes(anc)) candidates.push(anc);
          }
          if (typeof elNode.querySelectorAll === "function") {
            const found = elNode.querySelectorAll(sel);
            if (found && found.length) {
              for (const el of found) {
                if (!candidates.includes(el)) candidates.push(el);
              }
            }
          }
        } catch {
          /* ignore */
        }
      }

      if (candidates.length === 0) {
        const txt = extractCleanToastText(elNode);
        if (
          txt.length >= 10 &&
          txt.length <= 280 &&
          /(stop\s*loss\s*order|take\s*profit\s*order|order\s*(filled|executed|placed|modified|cancell?ed)|position\s+.*closed|commission)/i.test(txt)
        ) {
          candidates.push(elNode);
        } else if (elNode.parentElement) {
          const ptxt = extractCleanToastText(elNode.parentElement);
          if (
            ptxt.length >= 10 &&
            ptxt.length <= 280 &&
            /(stop\s*loss\s*order|take\s*profit\s*order|order\s*(filled|executed|placed|modified|cancell?ed)|position\s+.*closed|commission)/i.test(ptxt)
          ) {
            candidates.push(elNode.parentElement);
          }
        }
      }

      // Filter out wrapper elements that contain another candidate toast inside them
      const leafCandidates = candidates.filter(
        (el) => !candidates.some((other) => other !== el && typeof el.contains === "function" && el.contains(other))
      );

      for (const el of leafCandidates) {
        const txt = extractCleanToastText(el);
        if (txt && txt.length <= 320) parseToastText(txt, now);
      }
    }

    function scanVisibleToasts() {
      if (!isBrowser || !document.documentElement) return;
      const selectors = (cfg.selectors.toastContainers || []).concat(cfg.selectors.toastRootSelectors || []);
      for (const sel of selectors) {
        try {
          const list = document.querySelectorAll(sel);
          if (list && list.length) {
            for (const el of list) scanToastNodes(el);
          }
        } catch {
          /* ignore */
        }
      }
    }

    // ─── PASSIVE NETWORK & WEBSOCKET HOOKS (BROWSER ONLY) ─────────────────────

    function matchesBrokerUrl(url) {
      if (!url || typeof url !== "string") return false;
      return (
        cfg.networkPatterns.positions.test(url) ||
        cfg.networkPatterns.orders.test(url) ||
        (cfg.networkPatterns.balanceHistory && cfg.networkPatterns.balanceHistory.test(url)) ||
        cfg.networkPatterns.anyBroker.test(url)
      );
    }

    function installNetworkHooks() {
      if (!isBrowser) return;

      // 1. fetch
      try {
        const origFetch = window.fetch;
        if (typeof origFetch === "function") {
          window.fetch = function () {
            const url = typeof arguments[0] === "string" ? arguments[0] : arguments[0] && arguments[0].url;
            const init = arguments[1] || {};
            if (url && matchesBrokerUrl(url) && typeof init.body === "string" && init.body.trim().startsWith("{")) {
              try {
                inspectStructuredPayload(JSON.parse(init.body), "fetch_req", url);
              } catch {
                /* silent */
              }
            }
            const p = origFetch.apply(this, arguments);
            if (url && matchesBrokerUrl(url)) {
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

      // 2. XMLHttpRequest
      try {
        const origOpen = XMLHttpRequest.prototype.open;
        const origSend = XMLHttpRequest.prototype.send;
        XMLHttpRequest.prototype.open = function (method, url) {
          this.__ebUrl = typeof url === "string" ? url : "";
          return origOpen.apply(this, arguments);
        };
        XMLHttpRequest.prototype.send = function (body) {
          if (this.__ebUrl && matchesBrokerUrl(this.__ebUrl)) {
            if (typeof body === "string" && body.trim().startsWith("{")) {
              try {
                inspectStructuredPayload(JSON.parse(body), "xhr_req", this.__ebUrl);
              } catch {
                /* silent */
              }
            }
            this.addEventListener("load", function () {
              try {
                if (this.status >= 200 && this.status < 300 && this.responseText) {
                  inspectStructuredPayload(JSON.parse(this.responseText), "xhr_res", this.__ebUrl);
                }
              } catch {
                /* silent */
              }
            });
          }
          return origSend.apply(this, arguments);
        };
      } catch {
        /* silent */
      }

      // 3. Passive WebSocket observer
      try {
        const OrigWS = window.WebSocket;
        if (typeof OrigWS === "function" && !OrigWS.__ebWrapped) {
          const WrappedWS = function (url, protocols) {
            const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
            try {
              ws.addEventListener("message", function (evt) {
                try {
                  if (evt && typeof evt.data === "string") {
                    parseWsMessage(evt.data, Date.now());
                  }
                } catch {
                  /* silent */
                }
              });
            } catch {
              /* silent */
            }
            return ws;
          };
          WrappedWS.prototype = OrigWS.prototype;
          WrappedWS.CONNECTING = OrigWS.CONNECTING;
          WrappedWS.OPEN = OrigWS.OPEN;
          WrappedWS.CLOSING = OrigWS.CLOSING;
          WrappedWS.CLOSED = OrigWS.CLOSED;
          WrappedWS.__ebWrapped = true;
          window.WebSocket = WrappedWS;
        }
      } catch {
        /* silent */
      }
      hooksInstalled = true;
    }

    let debounceTimer = null;
    function scheduleDomScan() {
      if (debounceTimer) return;
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        scanDomPositions();
      }, cfg.domScanDebounceMs);
    }

    function handleToastMutations(mutations) {
      for (const m of mutations) {
        if (m.type === "characterData" && m.target) {
          scanToastNodes(m.target);
        }
        if (m.addedNodes && m.addedNodes.length) {
          for (const node of m.addedNodes) {
            scanToastNodes(node);
          }
        }
      }
    }

    function attachToastContainerObserver() {
      if (!isBrowser || !document.documentElement) return 0;
      let newlyAttached = 0;
      for (const sel of cfg.toastRootSelectors || []) {
        let list = [];
        try {
          list = Array.from(document.querySelectorAll(sel));
        } catch {
          continue;
        }
        for (const container of list) {
          if (!container || attachedToastRoots.has(container)) continue;
          attachedToastRoots.add(container);
          attachedToastRootCount += 1;
          newlyAttached += 1;
          const toastObs = new MutationObserver((mutations) => {
            handleToastMutations(mutations);
          });
          toastObs.observe(container, { childList: true, subtree: true, characterData: true });
          scanToastNodes(container);
          emit(
            {
              type: "TOAST_CONTAINER_ATTACHED",
              symbol: "SYSTEM",
              meta: { selector: sel, id: container.id || null },
              tsMs: Date.now(),
            },
            "dom_toast_root",
            { selector: sel, id: container.id || null }
          );
        }
      }
      return newlyAttached;
    }

    function startDomObserver() {
      if (!isBrowser) return;
      const rootTarget = document.documentElement || document.body;
      if (!rootTarget) {
        window.addEventListener("DOMContentLoaded", startDomObserver, { once: true });
        return;
      }
      attachToastContainerObserver();
      const observer = new MutationObserver((mutations) => {
        handleToastMutations(mutations);
        attachToastContainerObserver();
        scheduleDomScan();
      });
      observer.observe(rootTarget, { childList: true, subtree: true, characterData: true });
      window.addEventListener("DOMContentLoaded", () => {
        attachToastContainerObserver();
        scanVisibleToasts();
        scanDomPositions();
      }, { once: true });
      setInterval(() => {
        attachToastContainerObserver();
        scanVisibleToasts();
        scanDomPositions();
      }, cfg.fallbackPollMs);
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
              toastContainerAttached: attachedToastRootCount > 0,
            },
            "*"
          );
        } catch {
          /* silent */
        }
      });
    }

    function emitBootDiagnostic() {
      emit(
        {
          type: "ADAPTER_BOOT",
          symbol: "SYSTEM",
          meta: {
            world: "MAIN",
            hooksInstalled,
            readyState: isBrowser ? document.readyState : "node",
            url: isBrowser ? location.href : "node",
          },
          tsMs: Date.now(),
        },
        "boot",
        { world: "MAIN", hooksInstalled }
      );
    }

    return {
      platform: cfg.platform,
      emitNormalizedEvent: emit,
      emitBalanceHistoryRow,
      reconcilePositions,
      reconcileOrders,
      applyFill,
      applyBracketUpdate,
      applyBracketCancel,
      parseToastText,
      inspectStructuredPayload,
      parseWsMessage,
      recordPriceTick,
      scanDomPositions,
      scanToastNodes,
      scanVisibleToasts,
      attachToastContainerObserver,
      registerMainWorldHandshake,
      emitBootDiagnostic,
      getTrackedPositions: () => Array.from(trackedPositions.values()),
      installNetworkHooks,
      startDomObserver,
    };
  }

  // Auto-start in browser MAIN world at document_start
  if (isBrowser && !root.__edgebookTvAdapterLoaded) {
    root.__edgebookTvAdapterLoaded = true;
    const instance = createTradingViewAdapter();
    root.__edgebookAdapter = instance;
    instance.installNetworkHooks();
    instance.registerMainWorldHandshake();
    instance.startDomObserver();
    instance.emitBootDiagnostic();
  }

  return { createTradingViewAdapter };
});
