/* Edgebook Vest Markets Page Bridge — runs in MAIN world at document_start on *.vestmarkets.com.
 *
 * Emits the EXACT same `edgebook-tv-page-bridge` -> `tv-state` snapshot protocol as
 * `tv-page-bridge.js` so `tradingview-overlay.js`, `embed-bridge.ts`, and `PlanTradeFlow`
 * process Vest Markets trades through the exact same pipeline, schema, Daily Plan
 * Carry-Forward, Trade Gap Tracking, and `brokerTradeId` deduplication (zero fork).
 *
 * Security & Privacy:
 *  - Strictly read-only passive observation of trade/order/position payloads.
 *  - NEVER reads, stores, forwards, or logs credentials, auth headers, tokens, cookies,
 *    signatures, wallet addresses, or account numbers.
 */
(() => {
  "use strict";
  if (window.__edgebookVestPageBridgeInstalled) return;
  window.__edgebookVestPageBridgeInstalled = true;

  const SOURCE = "edgebook-tv-page-bridge";
  const SENSITIVE_KEY_RE =
    /token|secret|password|auth|cookie|session|signature|apikey|api_key|private|mnemonic|seed|accountnumber|account_number|wallet|address|email/i;

  const NY_TIME_FMT = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });

  function hhmmNy(ts = Date.now()) {
    try {
      const parts = NY_TIME_FMT.formatToParts(new Date(ts));
      let hh = parts.find((p) => p.type === "hour")?.value ?? "00";
      if (hh === "24") hh = "00";
      const mm = parts.find((p) => p.type === "minute")?.value ?? "00";
      return `${hh.padStart(2, "0")}:${mm.padStart(2, "0")}`;
    } catch {
      return null;
    }
  }

  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      const cleaned = v.replace(/[,\s$€£₹¥%]/g, "").replace(/[−–—]/g, "-");
      const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
      if (!m) return null;
      const n = Number(m[0]);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  function toEpochMs(v) {
    if (typeof v === "number" && Number.isFinite(v)) {
      return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
    }
    if (typeof v === "string" && v.trim()) {
      const num = Number(v);
      if (Number.isFinite(num)) return num < 1e12 ? Math.round(num * 1000) : Math.round(num);
      const parsed = Date.parse(v);
      if (Number.isFinite(parsed)) return parsed;
    }
    return Date.now();
  }

  function normalizeVestSymbol(raw) {
    if (!raw || typeof raw !== "string") return null;
    const s = raw.trim().toUpperCase().replace(/[^A-Z0-9._/-]/g, "");
    return s.length >= 2 && s.length <= 24 ? s : null;
  }

  function normalizeSide(raw, signedQty) {
    if (typeof raw === "string") {
      const s = raw.trim().toLowerCase();
      if (s === "buy" || s === "long" || s === "bid" || s === "b" || s === "1") return "long";
      if (s === "sell" || s === "short" || s === "ask" || s === "s" || s === "-1") return "short";
    }
    if (typeof raw === "boolean") return raw ? "long" : "short";
    if (typeof signedQty === "number" && Number.isFinite(signedQty) && signedQty !== 0) {
      return signedQty > 0 ? "long" : "short";
    }
    return null;
  }

  /** Strip any sensitive keys before inspecting an object. */
  function safeShallowPick(obj) {
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) return null;
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (SENSITIVE_KEY_RE.test(k)) continue;
      out[k] = v;
    }
    return out;
  }

  /* =====================================================================
   * Position & Fill State Machine
   * Supports: entry, partial fills, scale-in (weighted avg entry),
   * scale-out (partial exits + realized PnL), full close, and reversals.
   * ===================================================================== */

  let resetToken = 0;
  let lastEmittedHash = "";
  const seenFillIds = new Set();
  const openPositions = new Map(); // symbol -> active position state
  const markPrices = new Map(); // symbol -> latest mark/last price
  const workingBrackets = new Map(); // symbol -> { stopLoss, takeProfit }
  let activeSymbol = null;

  function makeBrokerTradeId(symbol, idSeed, entryAt) {
    const cleanSeed = idSeed ? String(idSeed).replace(/[^A-Za-z0-9_:-]/g, "") : "";
    if (cleanSeed) return `vest:${cleanSeed}`;
    return `vest:${symbol}:${entryAt}`;
  }

  function emitSnapshot(snap) {
    if (!snap) return;
    const payload = {
      ...snap,
      brokerSource: "vest",
      resetToken,
      capturedAt: Date.now(),
    };
    const { capturedAt: _c, livePrice: _l, ...comparable } = payload;
    const hash = JSON.stringify(comparable);
    if (!snap.justClosed && hash === lastEmittedHash) return;
    lastEmittedHash = hash;
    window.postMessage({ source: SOURCE, type: "tv-state", snapshot: payload }, "*");
  }

  function buildOpenSnapshot(pos) {
    const live = markPrices.get(pos.symbol) ?? pos.lastPrice ?? null;
    const br = workingBrackets.get(pos.symbol) || {};
    const sl = pos.stopLoss ?? br.stopLoss ?? null;
    const tp = pos.takeProfit ?? br.takeProfit ?? null;
    let unrealized = pos.unrealizedPnl;
    if (unrealized == null && live != null && pos.entryPrice != null && pos.quantity > 0) {
      const diff = pos.direction === "long" ? live - pos.entryPrice : pos.entryPrice - live;
      unrealized = Math.round(diff * pos.quantity * 100) / 100;
    }
    const netPnl =
      unrealized != null
        ? Math.round((unrealized + (pos.realizedPnl || 0) - (pos.fees || 0)) * 100) / 100
        : pos.realizedPnl || null;

    if (netPnl != null && netPnl > 0 && (pos.maxProfit == null || netPnl > pos.maxProfit)) {
      pos.maxProfit = netPnl;
      pos.maxProfitPrice = live ?? pos.entryPrice;
      pos.maxProfitAt = Date.now();
    }
    if (netPnl != null && netPnl < 0 && (pos.maxLoss == null || Math.abs(netPnl) > pos.maxLoss)) {
      pos.maxLoss = Math.abs(netPnl);
      pos.maxLossPrice = live ?? pos.entryPrice;
      pos.maxLossAt = Date.now();
    }

    return {
      instrument: pos.symbol,
      direction: pos.direction,
      entryPrice: pos.entryPrice,
      exitPrice: null,
      stopLoss: sl,
      takeProfit: tp,
      quantity: pos.quantity,
      pnl: netPnl,
      realizedPnl: pos.realizedPnl || 0,
      unrealizedPnl: unrealized,
      fees: pos.fees || 0,
      livePrice: live,
      entryTime: hhmmNy(pos.entryAt),
      exitTime: null,
      entryAt: pos.entryAt,
      closedAt: null,
      isOpen: true,
      justClosed: false,
      partialExits: pos.partialExits.slice(),
      maxProfit: pos.maxProfit,
      maxProfitPrice: pos.maxProfitPrice,
      maxProfitAt: pos.maxProfitAt,
      maxLoss: pos.maxLoss,
      maxLossPrice: pos.maxLossPrice,
      maxLossAt: pos.maxLossAt,
      stopHistory: pos.stopHistory.slice(),
      brokerTradeId: pos.brokerTradeId,
      sourceKind: "position",
    };
  }

  function recordStopHistory(pos, kind, price, at) {
    if (price == null || !Number.isFinite(price) || price <= 0) return;
    const prev = [...pos.stopHistory].reverse().find((s) => s.kind === kind);
    if (prev && Math.abs(prev.price - price) <= Math.max(1e-6, price * 1e-6)) return;
    pos.stopHistory.push({ kind, price, at });
  }

  /**
   * Apply a discrete execution/fill event (supports partial fills, scale-in,
   * scale-out, full close, and position reversal).
   */
  function applyFill(rawFill) {
    const f = safeShallowPick(rawFill);
    if (!f) return;

    const symbol = normalizeVestSymbol(f.symbol || f.market || f.instrument || f.ticker || f.contract);
    const price = toNum(f.fillPrice ?? f.execPrice ?? f.avgPrice ?? f.price);
    const rawQty = toNum(f.fillQty ?? f.execQty ?? f.qty ?? f.size ?? f.quantity ?? f.amount);
    const qty = rawQty != null ? Math.abs(rawQty) : null;
    const side = normalizeSide(f.side ?? f.direction ?? f.isBuy, rawQty);
    if (!symbol || price == null || qty == null || qty <= 0 || !side) return;

    const fillId = f.fillId || f.execId || f.tradeId || f.id || f.orderId;
    const dedupeKey = fillId ? `${symbol}:${fillId}:${qty}:${price}` : null;
    if (dedupeKey && seenFillIds.has(dedupeKey)) return;
    if (dedupeKey) seenFillIds.add(dedupeKey);

    const at = toEpochMs(f.timestamp ?? f.time ?? f.filledAt ?? f.createdAt ?? f.updatedAt);
    const fee = Math.abs(toNum(f.fee ?? f.commission ?? f.fees) ?? 0);
    const fillRealized = toNum(f.realizedPnl ?? f.pnl ?? f.closedPnl);
    const orderTypeRaw = String(f.orderType ?? f.type ?? f.reason ?? "").toLowerCase();
    const exitOrderType = /stop|sl/.test(orderTypeRaw)
      ? "sl"
      : /take|tp/.test(orderTypeRaw)
        ? "tp"
        : "manual";

    activeSymbol = symbol;
    markPrices.set(symbol, price);

    const existing = openPositions.get(symbol);

    // 1. Fresh entry
    if (!existing) {
      const pos = {
        symbol,
        direction: side,
        entryPrice: price,
        quantity: qty,
        entryAt: at,
        stopLoss: toNum(f.stopLoss ?? f.sl),
        takeProfit: toNum(f.takeProfit ?? f.tp),
        realizedPnl: 0,
        unrealizedPnl: 0,
        fees: fee,
        lastPrice: price,
        partialExits: [],
        stopHistory: [],
        maxProfit: null,
        maxProfitPrice: null,
        maxProfitAt: null,
        maxLoss: null,
        maxLossPrice: null,
        maxLossAt: null,
        brokerTradeId: makeBrokerTradeId(symbol, f.positionId || f.orderId || fillId, at),
      };
      if (pos.stopLoss != null) recordStopHistory(pos, "sl", pos.stopLoss, at);
      if (pos.takeProfit != null) recordStopHistory(pos, "tp", pos.takeProfit, at);
      openPositions.set(symbol, pos);
      emitSnapshot(buildOpenSnapshot(pos));
      return;
    }

    // 2. Scale-in / partial fill in same direction (weighted average entry)
    if (existing.direction === side) {
      const totalQty = existing.quantity + qty;
      existing.entryPrice =
        Math.round(((existing.entryPrice * existing.quantity + price * qty) / totalQty) * 1e6) / 1e6;
      existing.quantity = Math.round(totalQty * 1e8) / 1e8;
      existing.fees = Math.round((existing.fees + fee) * 10000) / 10000;
      existing.lastPrice = price;
      emitSnapshot(buildOpenSnapshot(existing));
      return;
    }

    // 3. Opposite-side fill: partial scale-out, full close, or reversal
    const eps = 1e-8;
    const closeQty = Math.min(existing.quantity, qty);
    const computedSlicePnl =
      fillRealized != null
        ? fillRealized
        : Math.round(
            ((existing.direction === "long" ? price - existing.entryPrice : existing.entryPrice - price) *
              closeQty) *
              100,
          ) / 100;

    existing.realizedPnl = Math.round((existing.realizedPnl + computedSlicePnl) * 100) / 100;
    existing.fees = Math.round((existing.fees + fee) * 10000) / 10000;
    existing.lastPrice = price;

    // 3a. Partial scale-out
    if (qty + eps < existing.quantity) {
      existing.quantity = Math.round((existing.quantity - qty) * 1e8) / 1e8;
      existing.partialExits.push({
        id: fillId ? String(fillId) : `pe_${at}`,
        symbol,
        price,
        qty,
        pnl: computedSlicePnl,
        at,
        time: hhmmNy(at),
        kind: "partial",
      });
      emitSnapshot(buildOpenSnapshot(existing));
      return;
    }

    // 3b. Full close (or closing leg of a reversal)
    const closedNetPnl = Math.round((existing.realizedPnl - existing.fees) * 100) / 100;
    const closedSnap = {
      instrument: existing.symbol,
      direction: existing.direction,
      entryPrice: existing.entryPrice,
      exitPrice: price,
      exitOrderType,
      exitQty: closeQty,
      partialExits: existing.partialExits.slice(),
      realizedPnl: existing.realizedPnl,
      unrealizedPnl: 0,
      stopLoss: existing.stopLoss,
      takeProfit: existing.takeProfit,
      quantity: closeQty,
      pnl: closedNetPnl,
      fees: existing.fees,
      livePrice: price,
      entryTime: hhmmNy(existing.entryAt),
      exitTime: hhmmNy(at),
      entryAt: existing.entryAt,
      closedAt: at,
      isOpen: false,
      justClosed: true,
      maxProfit: existing.maxProfit,
      maxProfitPrice: existing.maxProfitPrice,
      maxProfitAt: existing.maxProfitAt,
      maxLoss: existing.maxLoss,
      maxLossPrice: existing.maxLossPrice,
      maxLossAt: existing.maxLossAt,
      stopHistory: existing.stopHistory.slice(),
      brokerTradeId: existing.brokerTradeId,
      sourceKind: "position",
    };
    openPositions.delete(symbol);
    emitSnapshot(closedSnap);

    // 3c. Reversal leg: open new opposite-side position for excess qty
    const excessQty = Math.round((qty - closeQty) * 1e8) / 1e8;
    if (excessQty > eps) {
      const revPos = {
        symbol,
        direction: side,
        entryPrice: price,
        quantity: excessQty,
        entryAt: at,
        stopLoss: null,
        takeProfit: null,
        realizedPnl: 0,
        unrealizedPnl: 0,
        fees: 0,
        lastPrice: price,
        partialExits: [],
        stopHistory: [],
        maxProfit: null,
        maxProfitPrice: null,
        maxProfitAt: null,
        maxLoss: null,
        maxLossPrice: null,
        maxLossAt: null,
        brokerTradeId: makeBrokerTradeId(symbol, `rev_${fillId || at}`, at),
      };
      openPositions.set(symbol, revPos);
      emitSnapshot(buildOpenSnapshot(revPos));
    }
  }

  /** Apply a position snapshot payload (from REST `/account` or `/positions` or WS `account`). */
  function applyPositionSnapshot(rawPos) {
    const p = safeShallowPick(rawPos);
    if (!p) return;

    const symbol = normalizeVestSymbol(p.symbol || p.market || p.instrument || p.ticker);
    if (!symbol) return;

    const rawSize = toNum(p.size ?? p.qty ?? p.quantity ?? p.positionAmt ?? p.contracts);
    const size = rawSize != null ? Math.abs(rawSize) : null;
    const entryPrice = toNum(p.entryPrice ?? p.avgEntryPrice ?? p.avgPrice ?? p.openPrice);
    const mark = toNum(p.markPrice ?? p.indexPrice ?? p.lastPrice);
    if (mark != null) markPrices.set(symbol, mark);

    if (size == null || size <= 1e-8) {
      const existing = openPositions.get(symbol);
      if (existing) {
        const exitPrice = toNum(p.exitPrice ?? p.closePrice) ?? mark ?? existing.lastPrice;
        const closedAt = toEpochMs(p.closedAt ?? p.updatedAt ?? p.timestamp);
        const realized = toNum(p.realizedPnl ?? p.pnl) ?? existing.realizedPnl;
        const fees = Math.abs(toNum(p.fees ?? p.fee) ?? existing.fees);
        const closedSnap = {
          ...buildOpenSnapshot(existing),
          exitPrice,
          exitTime: hhmmNy(closedAt),
          closedAt,
          isOpen: false,
          justClosed: true,
          realizedPnl: realized,
          unrealizedPnl: 0,
          pnl: Math.round((realized - fees) * 100) / 100,
          fees,
        };
        openPositions.delete(symbol);
        emitSnapshot(closedSnap);
      }
      return;
    }

    const direction = normalizeSide(p.side ?? p.direction ?? p.isLong, rawSize);
    if (!direction || entryPrice == null) return;

    activeSymbol = symbol;
    const at = toEpochMs(p.openedAt ?? p.createdAt ?? p.entryTime ?? p.timestamp);
    const sl = toNum(p.stopLoss ?? p.sl ?? p.stopLossPrice);
    const tp = toNum(p.takeProfit ?? p.tp ?? p.takeProfitPrice);
    const unrealized = toNum(p.unrealizedPnl ?? p.uPnl ?? p.pnl);
    const realized = toNum(p.realizedPnl) ?? 0;
    const fees = Math.abs(toNum(p.fees ?? p.fee ?? p.cumFee) ?? 0);

    const existing = openPositions.get(symbol);
    if (!existing || existing.direction !== direction) {
      const pos = {
        symbol,
        direction,
        entryPrice,
        quantity: size,
        entryAt: at,
        stopLoss: sl,
        takeProfit: tp,
        realizedPnl: realized,
        unrealizedPnl: unrealized,
        fees,
        lastPrice: mark ?? entryPrice,
        partialExits: [],
        stopHistory: [],
        maxProfit: null,
        maxProfitPrice: null,
        maxProfitAt: null,
        maxLoss: null,
        maxLossPrice: null,
        maxLossAt: null,
        brokerTradeId: makeBrokerTradeId(symbol, p.positionId || p.id, at),
      };
      if (sl != null) recordStopHistory(pos, "sl", sl, Date.now());
      if (tp != null) recordStopHistory(pos, "tp", tp, Date.now());
      openPositions.set(symbol, pos);
      emitSnapshot(buildOpenSnapshot(pos));
    } else {
      existing.entryPrice = entryPrice;
      existing.quantity = size;
      if (sl != null) {
        existing.stopLoss = sl;
        recordStopHistory(existing, "sl", sl, Date.now());
      }
      if (tp != null) {
        existing.takeProfit = tp;
        recordStopHistory(existing, "tp", tp, Date.now());
      }
      if (unrealized != null) existing.unrealizedPnl = unrealized;
      if (realized !== 0) existing.realizedPnl = realized;
      if (fees > 0) existing.fees = fees;
      if (mark != null) existing.lastPrice = mark;
      emitSnapshot(buildOpenSnapshot(existing));
    }
  }

  /** Apply a working SL/TP/bracket order update. */
  function applyOrderUpdate(rawOrder) {
    const o = safeShallowPick(rawOrder);
    if (!o) return;

    const status = String(o.status ?? o.state ?? "").toLowerCase();
    if (status === "filled" || status === "executed" || status === "partially_filled") {
      applyFill(o);
      return;
    }

    const symbol = normalizeVestSymbol(o.symbol || o.market || o.instrument);
    if (!symbol) return;

    const type = String(o.orderType ?? o.type ?? "").toLowerCase();
    const triggerPrice = toNum(o.triggerPrice ?? o.stopPrice ?? o.price);
    if (triggerPrice == null || triggerPrice <= 0) return;

    const cur = workingBrackets.get(symbol) || { stopLoss: null, takeProfit: null };
    const pos = openPositions.get(symbol);
    if (/stop|sl/.test(type)) {
      cur.stopLoss = triggerPrice;
      if (pos) {
        pos.stopLoss = triggerPrice;
        recordStopHistory(pos, "sl", triggerPrice, Date.now());
        emitSnapshot(buildOpenSnapshot(pos));
      }
    } else if (/take|tp/.test(type)) {
      cur.takeProfit = triggerPrice;
      if (pos) {
        pos.takeProfit = triggerPrice;
        recordStopHistory(pos, "tp", triggerPrice, Date.now());
        emitSnapshot(buildOpenSnapshot(pos));
      }
    }
    workingBrackets.set(symbol, cur);
  }

  /** Route any JSON payload from Vest REST / WebSocket responses into the state machine. */
  function ingestPayload(payload, hintUrl = "") {
    if (!payload || typeof payload !== "object") return;
    const urlLower = String(hintUrl || "").toLowerCase();

    if (Array.isArray(payload)) {
      for (const item of payload) ingestPayload(item, hintUrl);
      return;
    }

    const channel = String(payload.channel ?? payload.topic ?? payload.type ?? payload.event ?? "").toLowerCase();
    const data = payload.data ?? payload.result ?? payload.payload ?? payload;

    // Ticker / mark price updates
    if (/ticker|mark|price/.test(channel) || /ticker/.test(urlLower)) {
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (!item || typeof item !== "object") continue;
        const sym = normalizeVestSymbol(item.symbol || item.market);
        const mp = toNum(item.markPrice ?? item.lastPrice ?? item.price ?? item.indexPrice);
        if (sym && mp != null) {
          markPrices.set(sym, mp);
          const pos = openPositions.get(sym);
          if (pos) emitSnapshot(buildOpenSnapshot(pos));
        }
      }
      return;
    }

    // Account / positions container
    if (Array.isArray(data?.positions)) {
      for (const p of data.positions) applyPositionSnapshot(p);
    }
    if (Array.isArray(data?.orders)) {
      for (const o of data.orders) applyOrderUpdate(o);
    }
    if (Array.isArray(data?.fills) || Array.isArray(data?.executions) || Array.isArray(data?.trades)) {
      const list = data.fills || data.executions || data.trades;
      for (const f of list) applyFill(f);
    }

    if (/fill|exec|trade/.test(channel) || /fills|executions/.test(urlLower)) {
      const list = Array.isArray(data) ? data : [data];
      for (const f of list) applyFill(f);
      return;
    }
    if (/position/.test(channel) || /positions/.test(urlLower)) {
      const list = Array.isArray(data) ? data : [data];
      for (const p of list) applyPositionSnapshot(p);
      return;
    }
    if (/order/.test(channel) || /orders/.test(urlLower)) {
      const list = Array.isArray(data) ? data : [data];
      for (const o of list) applyOrderUpdate(o);
      return;
    }

    // Fallback: single flat object with position or fill signature
    if (data && typeof data === "object" && !Array.isArray(data)) {
      if (data.fillPrice != null || data.execPrice != null || data.fillQty != null) {
        applyFill(data);
      } else if (data.entryPrice != null && (data.size != null || data.qty != null || data.positionAmt != null)) {
        applyPositionSnapshot(data);
      }
    }
  }

  /* =====================================================================
   * Passive Fetch / XHR / WebSocket Taps (zero mutation, zero auth logging)
   * ===================================================================== */

  const VEST_DATA_URL_RE = /vest|position|order|fill|exec|account|ticker|trade/i;

  try {
    const origFetch = window.fetch;
    if (typeof origFetch === "function") {
      window.fetch = function (...args) {
        const p = origFetch.apply(this, args);
        try {
          const reqUrl = typeof args[0] === "string" ? args[0] : args[0]?.url || "";
          if (VEST_DATA_URL_RE.test(reqUrl)) {
            p.then((res) => {
              if (!res || !res.ok) return;
              const ct = res.headers?.get?.("content-type") || "";
              if (!ct.includes("json")) return;
              res
                .clone()
                .json()
                .then((json) => ingestPayload(json, reqUrl))
                .catch(() => {});
            }).catch(() => {});
          }
        } catch {
          /* ignore */
        }
        return p;
      };
    }
  } catch {
    /* ignore */
  }

  try {
    const OrigWS = window.WebSocket;
    if (typeof OrigWS === "function") {
      function PatchedWS(url, protocols) {
        const ws = protocols !== undefined ? new OrigWS(url, protocols) : new OrigWS(url);
        const wsUrl = String(url || "");
        ws.addEventListener("message", (ev) => {
          if (typeof ev.data !== "string" || ev.data.length > 500_000) return;
          if (ev.data[0] !== "{" && ev.data[0] !== "[") return;
          try {
            const parsed = JSON.parse(ev.data);
            ingestPayload(parsed, wsUrl);
          } catch {
            /* ignore non-JSON frames */
          }
        });
        return ws;
      }
      PatchedWS.prototype = OrigWS.prototype;
      Object.setPrototypeOf(PatchedWS, OrigWS);
      window.WebSocket = PatchedWS;
    }
  } catch {
    /* ignore */
  }

  /* =====================================================================
   * Resilient DOM Fallback (reads data-attributes / Positions table if needed)
   * ===================================================================== */

  function readVestDomFallback() {
    if (openPositions.size > 0) {
      const pos = (activeSymbol && openPositions.get(activeSymbol)) || openPositions.values().next().value;
      if (pos) return buildOpenSnapshot(pos);
    }
    try {
      const symEl =
        document.querySelector('[data-testid="market-selector"], [data-symbol], [class*="marketSelector"], [class*="pairName"]');
      const symText = symEl?.getAttribute?.("data-symbol") || symEl?.textContent?.trim() || "";
      const symMatch = /([A-Z0-9]{2,12}(?:[-/]PERP|[-/]USD[CT]?))/.exec(symText.toUpperCase());
      const headerSym = symMatch ? symMatch[1] : null;

      const posRow = document.querySelector('[data-testid*="position-row"], [data-position-id]');
      if (posRow) {
        const sym = normalizeVestSymbol(posRow.getAttribute("data-symbol") || headerSym);
        const side = normalizeSide(posRow.getAttribute("data-side") || posRow.textContent);
        const entry = toNum(posRow.getAttribute("data-entry-price"));
        const qty = toNum(posRow.getAttribute("data-size") || posRow.getAttribute("data-qty"));
        const pnl = toNum(posRow.getAttribute("data-pnl"));
        if (sym && side && entry != null) {
          return {
            instrument: sym,
            direction: side,
            entryPrice: entry,
            exitPrice: null,
            stopLoss: toNum(posRow.getAttribute("data-sl")),
            takeProfit: toNum(posRow.getAttribute("data-tp")),
            quantity: qty != null ? Math.abs(qty) : null,
            pnl,
            isOpen: true,
            justClosed: false,
            brokerTradeId: makeBrokerTradeId(sym, posRow.getAttribute("data-position-id"), Date.now()),
            sourceKind: "position",
          };
        }
      }
      return {
        instrument: headerSym,
        direction: null,
        entryPrice: null,
        exitPrice: null,
        isOpen: false,
        justClosed: false,
        sourceKind: "header",
      };
    } catch {
      return null;
    }
  }

  /* =====================================================================
   * Bridge Messages + Offline Mock Replay Helper
   * ===================================================================== */

  window.addEventListener("message", (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== "edgebook-quick-plan-content") return;
    if (ev.data.type === "poll-tv") {
      window.postMessage({ source: SOURCE, type: "bridge-pong" }, "*");
      const snap = readVestDomFallback();
      if (snap) emitSnapshot(snap);
    } else if (ev.data.type === "reset-tv-trade") {
      resetToken = ev.data.resetToken || resetToken + 1;
      lastEmittedHash = "";
      if (ev.data.dismissCurrent) {
        openPositions.clear();
      }
    }
  });

  // Documented offline mock replay hook for testing without a funded Vest session
  window.__edgebookVestMockReplay = function replayMockEvents(events) {
    if (!Array.isArray(events)) return;
    for (const ev of events) {
      ingestPayload(ev, "mock://vestmarkets/ws");
    }
  };

  window.postMessage({ source: SOURCE, type: "bridge-pong" }, "*");
})();
