/* EdgeBook Silent Trade Capture — Normalized Event Model (platform-agnostic).
 * Works in MV3 Service Worker (importScripts), Browser window, and Node/CJS/VM.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookEventModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const EVENT_TYPES = Object.freeze({
    ORDER_OPENED: "ORDER_OPENED",
    ENTRY_MODIFIED: "ENTRY_MODIFIED",
    POSITION_OPENED: "POSITION_OPENED",
    SCALE_IN: "SCALE_IN",
    PARTIAL_CLOSE: "PARTIAL_CLOSE",
    SL_SET: "SL_SET",
    SL_MODIFIED: "SL_MODIFIED",
    SL_CANCELLED: "SL_CANCELLED",
    TP_SET: "TP_SET",
    TP_MODIFIED: "TP_MODIFIED",
    TP_CANCELLED: "TP_CANCELLED",
    POSITION_CLOSED: "POSITION_CLOSED",
    PRICE_TICK: "PRICE_TICK",
    COMMISSION: "COMMISSION",
    BALANCE_HISTORY_ROW: "BALANCE_HISTORY_ROW",
    SELECTOR_MISS: "SELECTOR_MISS",
  });

  const EXIT_REASONS = Object.freeze({
    SL: "SL",
    TP: "TP",
    MANUAL: "MANUAL",
  });

  const FUTURES_POINT_VALUES = Object.freeze({
    MNQ: 2,
    NQ: 20,
    MES: 5,
    ES: 50,
    MYM: 0.5,
    YM: 5,
    M2K: 5,
    RTY: 50,
    MGC: 10,
    GC: 100,
    MCL: 100,
    CL: 1000,
    SI: 5000,
    SIL: 1000,
    MBT: 0.1,
    MET: 0.1,
  });

  const FUTURES_TICK_SIZES = Object.freeze({
    MNQ: 0.25,
    NQ: 0.25,
    MES: 0.25,
    ES: 0.25,
    MYM: 1,
    YM: 1,
    M2K: 0.1,
    RTY: 0.1,
    MGC: 0.1,
    GC: 0.1,
    MCL: 0.01,
    CL: 0.01,
    SI: 0.005,
    SIL: 0.005,
    MBT: 5,
    MET: 0.5,
  });

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  function round6(n) {
    return Math.round(n * 1e6) / 1e6;
  }

  function toNum(v) {
    if (typeof v === "number") return Number.isFinite(v) ? v : null;
    if (typeof v === "string") {
      let cleaned = v.replace(/[,\s$€£₹¥%]/g, "").replace(/[−–—]/g, "-");
      const paren = /^\(([^)]+)\)$/.exec(cleaned);
      if (paren) cleaned = "-" + paren[1];
      const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
      if (!m) return null;
      const n = Number(m[0]);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  /**
   * Guards against broker order-ID integers (e.g. 3952807287) or sentinel values
   * leaking into SL/TP price fields.
   */
  function isPlausiblePrice(val, referencePrice) {
    const n = toNum(val);
    if (n == null || !Number.isFinite(n) || n <= 0) return false;
    // Reject obvious 9-13 digit integer order IDs / epoch timestamps
    if (Number.isInteger(n) && n >= 1e8) return false;
    if (n >= 1e9) return false;
    const ref = toNum(referencePrice);
    if (ref != null && Number.isFinite(ref) && ref > 0) {
      if (n > ref * 5 || n < ref * 0.1) return false;
    }
    return true;
  }

  function sanitizePrice(val, referencePrice) {
    return isPlausiblePrice(val, referencePrice) ? toNum(val) : null;
  }

  function normalizeSymbol(raw) {
    if (!raw) return "";
    let s = String(raw).trim().toUpperCase();
    if (s.includes(":")) s = s.split(":").pop() || s;
    s = s.replace(/\s+/g, "").replace(/[12]!$/, "");
    return s;
  }

  function rootSymbolOf(raw) {
    const t = normalizeSymbol(raw);
    if (!t) return "";
    return t.replace(/[FGHJKMNQUVXZ]\d{1,4}$/, "") || t;
  }

  function pointValueForSymbol(raw, explicitMultiplier) {
    if (typeof explicitMultiplier === "number" && Number.isFinite(explicitMultiplier) && explicitMultiplier > 0) {
      return explicitMultiplier;
    }
    const root = rootSymbolOf(raw);
    if (root && FUTURES_POINT_VALUES[root]) return FUTURES_POINT_VALUES[root];
    return 1;
  }

  function tickSizeForSymbol(raw, explicitTick) {
    if (typeof explicitTick === "number" && Number.isFinite(explicitTick) && explicitTick > 0) {
      return explicitTick;
    }
    const root = rootSymbolOf(raw);
    if (root && FUTURES_TICK_SIZES[root]) return FUTURES_TICK_SIZES[root];
    return 0.01;
  }

  function normalizeSide(raw, signedQty) {
    if (raw === 1 || raw === "1" || raw === true) return "long";
    if (raw === -1 || raw === "-1" || raw === false) return "short";
    if (typeof raw === "string") {
      const s = raw.trim().toLowerCase();
      if (/\b(buy|long|bid)\b/.test(s) || s === "b") return "long";
      if (/\b(sell|short|ask)\b/.test(s) || s === "s") return "short";
    }
    if (typeof signedQty === "number" && Number.isFinite(signedQty) && signedQty !== 0) {
      return signedQty > 0 ? "long" : "short";
    }
    return null;
  }

  function normalizeExitReason(raw) {
    if (!raw) return null;
    const s = String(raw).trim().toUpperCase();
    if (s === "SL" || /STOP|SL|TRAIL/.test(s)) return EXIT_REASONS.SL;
    if (s === "TP" || /TAKE|PROFIT|TP|TARGET/.test(s)) return EXIT_REASONS.TP;
    if (s === "MANUAL" || /MANUAL|MARKET|CLOSE|USER/.test(s)) return EXIT_REASONS.MANUAL;
    return null;
  }

  const NY_TIMEZONE = "America/New_York";

  function getNyParts(d) {
    const pad2 = (n) => String(n).padStart(2, "0");
    try {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
        timeZoneName: "short",
      }).formatToParts(d);
      const get = (t) => parts.find((p) => p.type === t)?.value || "";
      const y = get("year");
      const mo = get("month").padStart(2, "0");
      const da = get("day").padStart(2, "0");
      let hh = get("hour").padStart(2, "0");
      if (hh === "24") hh = "00";
      const mm = get("minute").padStart(2, "0");
      const ss = get("second").padStart(2, "0");
      const tzName = get("timeZoneName") || "ET";
      // Compute exact NY offset in minutes (EST = -300, EDT = -240)
      const asUtcMs = Date.UTC(Number(y), Number(mo) - 1, Number(da), Number(hh), Number(mm), Number(ss));
      const utcSecMs = Math.floor(d.getTime() / 1000) * 1000;
      const offsetMin = Math.round((asUtcMs - utcSecMs) / 60000);
      return { y, mo, da, hh, mm, ss, tzName, offsetMin };
    } catch {
      return {
        y: String(d.getUTCFullYear()),
        mo: pad2(d.getUTCMonth() + 1),
        da: pad2(d.getUTCDate()),
        hh: pad2(d.getUTCHours()),
        mm: pad2(d.getUTCMinutes()),
        ss: pad2(d.getUTCSeconds()),
        tzName: "UTC",
        offsetMin: 0,
      };
    }
  }

  function formatNyTime(epochMs, withMs) {
    if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return "—";
    const d = new Date(epochMs);
    const p = getNyParts(d);
    const msStr = withMs ? `.${String(d.getMilliseconds()).padStart(3, "0")}` : "";
    return `${p.hh}:${p.mm}:${p.ss}${msStr} ET`;
  }

  function formatNyDate(epochMs) {
    if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return "";
    const p = getNyParts(new Date(epochMs));
    return `${p.y}-${p.mo}-${p.da}`;
  }

  function formatNyDateTime(epochMs) {
    if (typeof epochMs !== "number" || !Number.isFinite(epochMs)) return "—";
    const d = new Date(epochMs);
    const monDay = d.toLocaleDateString("en-US", {
      timeZone: NY_TIMEZONE,
      month: "short",
      day: "numeric",
    });
    return `${monDay} · ${formatNyTime(epochMs, false)}`;
  }

  function getNyHourMinute(epochMs) {
    const p = getNyParts(new Date(typeof epochMs === "number" && Number.isFinite(epochMs) ? epochMs : Date.now()));
    return { hour: Number(p.hh) || 0, minute: Number(p.mm) || 0 };
  }

  /**
   * Build millisecond timestamps standardized to New York time (America/New_York) plus UTC.
   * tsLocal is always recorded in New York time (EST/EDT) so trade logs never drift to IST/browser TZ.
   */
  function makeTimestamps(epochMs) {
    const ms =
      typeof epochMs === "number" && Number.isFinite(epochMs)
        ? epochMs < 1e12
          ? Math.round(epochMs * 1000)
          : Math.round(epochMs)
        : Date.now();
    const d = new Date(ms);
    const pad2 = (n) => String(n).padStart(2, "0");
    const pad3 = (n) => String(n).padStart(3, "0");
    const ny = getNyParts(d);
    const tzSign = ny.offsetMin >= 0 ? "+" : "-";
    const tzAbs = Math.abs(ny.offsetMin);
    const tzStr = `${tzSign}${pad2(Math.floor(tzAbs / 60))}:${pad2(tzAbs % 60)}`;
    const nyDate = `${ny.y}-${ny.mo}-${ny.da}`;
    const nyTime = `${ny.hh}:${ny.mm}`;
    const nyTimeSec = `${ny.hh}:${ny.mm}:${ny.ss}`;
    const nyTimeMs = `${nyTimeSec}.${pad3(d.getMilliseconds())}`;
    const nyIso = `${nyDate}T${nyTimeMs}${tzStr}`;

    return {
      tsMs: ms,
      tsUtc: d.toISOString(),
      tsLocal: nyIso,
      tzOffsetMin: ny.offsetMin,
      timezone: NY_TIMEZONE,
      nyDate,
      nyTime,
      nyTimeSec,
      nyTimeMs,
      nyIso,
      nyTz: ny.tzName,
    };
  }

  /**
   * Create a validated, normalized event ready for the event bus & TradeBuilder.
   * Dedupe IDs are broker-centric (orderId/executionId/positionId + semantic key), never tab-scoped.
   */
  function createEvent(params) {
    const p = params || {};
    const ts = makeTimestamps(p.tsMs ?? p.timestamp ?? p.time ?? Date.now());
    const platform =
      p.platform === "vest"
        ? "vest"
        : p.platform === "tradingview"
          ? "tradingview"
          : String(p.platform || "unknown");
    const symbol = normalizeSymbol(p.symbol || p.instrument || "");
    const type = p.type;
    const price = toNum(p.price ?? p.newPrice);
    const qty = toNum(p.qty ?? p.quantity);
    const absQty = qty != null ? Math.abs(qty) : null;
    const side = normalizeSide(p.side ?? p.direction, qty);
    const oldPrice = toNum(p.oldPrice ?? p.fromPrice);
    const newPrice = toNum(p.newPrice ?? p.toPrice ?? p.price);
    const refPx = price ?? toNum(p.marketPrice ?? p.livePrice);
    const sl = sanitizePrice(p.sl ?? p.stopLoss, refPx);
    const tp = sanitizePrice(p.tp ?? p.takeProfit, refPx);
    const orderId = p.orderId ? String(p.orderId) : null;
    const positionId = p.positionId ? String(p.positionId) : null;
    const executionId = p.executionId ? String(p.executionId) : null;

    let dedupeCore;
    if (p.eventId) {
      dedupeCore = String(p.eventId);
    } else if (executionId) {
      dedupeCore = `${platform}:${type}:exec:${executionId}`;
    } else if (
      orderId &&
      (type === EVENT_TYPES.SL_SET ||
        type === EVENT_TYPES.SL_MODIFIED ||
        type === EVENT_TYPES.TP_SET ||
        type === EVENT_TYPES.TP_MODIFIED ||
        type === EVENT_TYPES.ENTRY_MODIFIED ||
        type === EVENT_TYPES.SL_CANCELLED ||
        type === EVENT_TYPES.TP_CANCELLED)
    ) {
      dedupeCore = `${platform}:${type}:ord:${orderId}:${newPrice ?? price ?? ""}:${ts.tsMs}`;
    } else if (
      orderId &&
      (type === EVENT_TYPES.POSITION_OPENED ||
        type === EVENT_TYPES.ORDER_OPENED ||
        type === EVENT_TYPES.SCALE_IN ||
        type === EVENT_TYPES.PARTIAL_CLOSE ||
        type === EVENT_TYPES.POSITION_CLOSED)
    ) {
      dedupeCore = `${platform}:${type}:ord:${orderId}:${absQty ?? ""}:${price ?? ""}`;
    } else {
      dedupeCore = `${platform}:${type}:${symbol}:${side || ""}:${newPrice ?? price ?? ""}:${absQty ?? ""}:${Math.floor(ts.tsMs / 1000)}`;
    }

    return {
      eventId: dedupeCore,
      type,
      platform,
      symbol,
      rawSymbol: p.rawSymbol || p.symbol || symbol,
      side,
      qty: absQty,
      price,
      oldPrice,
      newPrice,
      fromPrice: toNum(p.fromPrice ?? oldPrice),
      toPrice: toNum(p.toPrice ?? newPrice),
      sl,
      tp,
      marketPrice: toNum(p.marketPrice ?? p.livePrice),
      fees: Math.abs(toNum(p.fees ?? p.fee ?? p.commission) ?? 0),
      realizedPnl: toNum(p.realizedPnl ?? p.pnl),
      reason: normalizeExitReason(p.reason ?? p.exitReason),
      pointValue: pointValueForSymbol(symbol, toNum(p.pointValue)),
      tickSize: tickSizeForSymbol(symbol, toNum(p.tickSize)),
      orderId,
      positionId,
      executionId,
      brokerAck: Boolean(p.brokerAck),
      explicitModify: Boolean(p.explicitModify),
      atKeyLevel: Boolean(p.atKeyLevel),
      liquiditySweep: Boolean(p.liquiditySweep),
      plannedLevel: Boolean(p.plannedLevel),
      plannedDurationMs: toNum(p.plannedDurationMs),
      meta: p.meta && typeof p.meta === "object" ? p.meta : undefined,
      tsMs: ts.tsMs,
      tsUtc: ts.tsUtc,
      tsLocal: ts.tsLocal,
      tzOffsetMin: ts.tzOffsetMin,
      nyDate: ts.nyDate,
      nyTime: ts.nyTime,
      nyTimeSec: ts.nyTimeSec,
    };
  }

  return {
    EVENT_TYPES,
    EXIT_REASONS,
    FUTURES_POINT_VALUES,
    FUTURES_TICK_SIZES,
    round2,
    round4,
    round6,
    toNum,
    isPlausiblePrice,
    sanitizePrice,
    normalizeSymbol,
    rootSymbolOf,
    pointValueForSymbol,
    tickSizeForSymbol,
    normalizeSide,
    normalizeExitReason,
    NY_TIMEZONE,
    makeTimestamps,
    formatNyTime,
    formatNyDate,
    formatNyDateTime,
    getNyHourMinute,
    createEvent,
  };
});
