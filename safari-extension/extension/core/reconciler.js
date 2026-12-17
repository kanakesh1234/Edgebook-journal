/* EdgeBook Silent Trade Capture — Broker Balance History Parser & Trade Reconciler.
 * Parses TradingView Balance History rows (from network payloads or DOM table)
 * and cross-checks saved trades: avg entry, per-close price/qty, realized P&L, commission.
 * Marks each trade "verified" (matches or auto-corrected from broker ground truth) or
 * "estimated" (awaiting broker rows or unmatched delta).
 */
(function (root, factory) {
  const EventModel =
    typeof module === "object" && module.exports
      ? require("./event-model.js")
      : root.EdgeBookEventModel;
  const api = factory(EventModel);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookReconciler = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (EventModel) {
  "use strict";

  const { toNum, round2, round4, round6, normalizeSymbol, pointValueForSymbol } = EventModel;

  const PRICE_TOL = 0.015;
  const MONEY_TOL = 0.05;
  const TIME_WINDOW_MS = 15 * 60 * 1000; // 15 min window for matching balance rows

  /**
   * Parse a TradingView Balance History text string (and optional numeric money delta).
   *
   * Supported formats:
   * 1) "Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 4 units. Position AVG Price was 26524.687500, currency: USD, rate: 1.000000, point value: 2.000000"
   * 2) "Commission for: Close long position for symbol CME_MINI:MNQZ2026 at price 26553.00 for 2 units ..." (-2.00 USD)
   * 3) "Commission for: Close long position ... for 2 units ..." (-2.00 USD)
   */
  function parseBalanceHistoryRow(input) {
    if (!input) return null;
    const raw = typeof input === "string" ? { text: input } : input;
    const text = String(raw.text || raw.action || raw.description || raw.comment || raw.message || "").replace(/\s+/g, " ").trim();
    if (!text) return null;

    const tsMs =
      typeof raw.tsMs === "number"
        ? raw.tsMs
        : typeof raw.time === "number"
          ? raw.time < 1e12
            ? Math.round(raw.time * 1000)
            : Math.round(raw.time)
          : typeof raw.timestamp === "number"
            ? raw.timestamp < 1e12
              ? Math.round(raw.timestamp * 1000)
              : Math.round(raw.timestamp)
            : raw.time && typeof raw.time === "string" && !Number.isNaN(Date.parse(raw.time))
              ? Date.parse(raw.time)
              : Date.now();

    let moneyDelta = toNum(
      raw.moneyDelta ?? raw.realizedPnl ?? raw.pnl ?? raw.delta ?? raw.amount ?? raw.money ?? raw.profit ?? raw.change
    );
    if (moneyDelta == null && raw.after != null && raw.before != null) {
      const afterNum = toNum(raw.after);
      const beforeNum = toNum(raw.before);
      if (afterNum != null && beforeNum != null) {
        moneyDelta = round2(afterNum - beforeNum);
      }
    }
    const orderId = raw.order != null ? String(raw.order) : raw.orderId != null ? String(raw.orderId) : null;

    const isCommission = /^\s*commission\s+for\s*:/i.test(text) || /\bcommission\b/i.test(text);
    const sideMatch = /\b(close|reduce|partial|open|enter)\s+(long|short)\s+position\b/i.exec(text);
    const side = sideMatch ? sideMatch[2].toLowerCase() : /\blong\b/i.test(text) ? "long" : /\bshort\b/i.test(text) ? "short" : null;

    const symMatch = /\bfor\s+symbol\s+([A-Z0-9_.:!-]+)\b/i.exec(text) || /\b([A-Z0-9_]+:[A-Z0-9!._-]{2,20})\b/.exec(text);
    const rawSymbol = symMatch ? symMatch[1].replace(/[.,;]+$/, "") : (raw.symbol || "");
    const symbol = normalizeSymbol(rawSymbol);

    const priceMatch = /\bat\s+price\s+([0-9,]+(?:\.[0-9]+)?)\b/i.exec(text);
    const closePrice = priceMatch ? toNum(priceMatch[1]) : toNum(raw.price ?? raw.closePrice);

    const qtyMatch = /\bfor\s+([0-9,]+(?:\.[0-9]+)?)\s+units?\b/i.exec(text);
    const qty = qtyMatch ? toNum(qtyMatch[1]) : toNum(raw.qty ?? raw.units ?? raw.quantity);

    const avgMatch = /\bposition\s+avg\s+price\s+was\s+([0-9,]+(?:\.[0-9]+)?)\b/i.exec(text);
    const avgPrice = avgMatch ? toNum(avgMatch[1]) : toNum(raw.avgPrice ?? raw.avg_price);

    const currMatch = /\bcurrency\s*:\s*([A-Z]{3,5})\b/i.exec(text);
    const currency = currMatch ? currMatch[1].toUpperCase() : raw.currency || "USD";

    const rateMatch = /\brate\s*:\s*([0-9]+(?:\.[0-9]+)?)\b/i.exec(text);
    const rate = rateMatch ? toNum(rateMatch[1]) : toNum(raw.rate) ?? 1;

    const pvMatch = /\bpoint\s+value\s*:\s*([0-9]+(?:\.[0-9]+)?)\b/i.exec(text);
    const pointValue = pvMatch ? toNum(pvMatch[1]) : pointValueForSymbol(symbol, toNum(raw.pointValue));

    // Inline amount fallback from text e.g. "(-2.00 USD)" or "+226.50 USD"
    let inlineMoney = moneyDelta;
    if (inlineMoney == null) {
      const mAmt = /([+-]?\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:USD|EUR|GBP|USDT)\b/i.exec(text);
      if (mAmt) inlineMoney = toNum(mAmt[1]);
    }

    if (isCommission) {
      const commission = inlineMoney != null ? round2(Math.abs(inlineMoney)) : null;
      if (commission == null && qty == null && !symbol) return null;
      return {
        kind: "commission",
        rowId: raw.id ? String(raw.id) : `comm:${symbol}:${side || ""}:${closePrice ?? ""}:${qty ?? ""}:${commission ?? ""}:${Math.floor(tsMs / 1000)}`,
        orderId,
        tsMs,
        symbol,
        rawSymbol,
        side,
        closePrice,
        qty,
        commission: commission ?? 0,
        currency,
        rawText: text,
      };
    }

    // Close / reduce position row
    if (sideMatch && /close|reduce|partial/i.test(sideMatch[1])) {
      let realizedPnl = inlineMoney;
      if (realizedPnl == null && closePrice != null && avgPrice != null && qty != null && side) {
        const sign = side === "short" ? -1 : 1;
        realizedPnl = round2((closePrice - avgPrice) * sign * qty * (pointValue || 1) * (rate || 1));
      }
      return {
        kind: "close",
        rowId: raw.id ? String(raw.id) : `close:${symbol}:${side || ""}:${closePrice ?? ""}:${qty ?? ""}:${avgPrice ?? ""}:${Math.floor(tsMs / 1000)}`,
        orderId,
        tsMs,
        symbol,
        rawSymbol,
        side,
        closePrice,
        qty,
        avgPrice,
        realizedPnl: realizedPnl != null ? round2(realizedPnl) : null,
        currency,
        rate,
        pointValue,
        rawText: text,
      };
    }

    return null;
  }

  /**
   * Match parsed Balance History rows to a saved JournalEntry, compute deltas,
   * auto-correct from broker values when they differ, and return the updated entry
   * plus reconciliation report.
   */
  function reconcileTradeEntry(entry, balanceRows) {
    if (!entry || typeof entry !== "object") return { entry, matched: false };

    const exec = entry.execution || {};
    const res = exec.result || {};
    const rp = exec.riskPlan || {};
    const sym = normalizeSymbol(entry.instrument || (entry.captureSource && entry.captureSource.rawSymbol) || "");
    const side = entry.direction === "short" ? "short" : "long";
    const entryMs = (entry.captureSource && entry.captureSource.entryTimeMs) || entry.createdAt || 0;
    const exitMs = (entry.captureSource && entry.captureSource.exitTimeMs) || entry.createdAt || 0;
    const capturedAvgForFilter = Number(exec.averageEntry ?? entry.entryPrice ?? 0);

    const knownOrderIds = new Set();
    if (Array.isArray(exec.orderIds)) {
      for (const oid of exec.orderIds) if (oid != null) knownOrderIds.add(String(oid));
    }
    if (Array.isArray(exec.entries)) {
      for (const e of exec.entries) if (e && e.orderId != null) knownOrderIds.add(String(e.orderId));
    }

    const rows = Array.isArray(balanceRows) ? balanceRows : [];
    const relevantCloseRows = [];
    const relevantCommRows = [];

    for (const r of rows) {
      if (!r) continue;
      if (r.symbol && sym && r.symbol !== sym) continue;
      if (r.side && r.side !== side) continue;
      // If both trade and row have broker orderIds, require exact orderId match to prevent cross-trade bleed
      if (knownOrderIds.size > 0 && r.orderId) {
        if (!knownOrderIds.has(String(r.orderId))) continue;
      } else {
        if (entryMs > 0 && exitMs > 0 && r.tsMs) {
          if (r.tsMs < entryMs - 10_000 || r.tsMs > exitMs + TIME_WINDOW_MS) continue;
        }
        if (r.kind === "close" && r.avgPrice != null && capturedAvgForFilter > 0 && Math.abs(r.avgPrice - capturedAvgForFilter) > 1.0) {
          continue;
        }
      }
      if (r.kind === "close") relevantCloseRows.push(r);
      else if (r.kind === "commission") relevantCommRows.push(r);
    }

    // Dedupe rows by rowId
    const dedupeBy = (arr) => {
      const seen = new Set();
      const out = [];
      for (const item of arr) {
        if (item.rowId && seen.has(item.rowId)) continue;
        if (item.rowId) seen.add(item.rowId);
        out.push(item);
      }
      return out;
    };

    const closeRows = dedupeBy(relevantCloseRows);
    const commRows = dedupeBy(relevantCommRows);

    if (closeRows.length === 0 && commRows.length === 0) {
      const existingRecon = entry.reconciliation || {
        status: "estimated",
        reason: "No broker balance history matched yet",
        autoCorrected: false,
        checkedAt: new Date().toISOString(),
        deltas: null,
        matchedRows: [],
      };
      return {
        entry: Object.assign({}, entry, { reconciliation: existingRecon }),
        matched: false,
      };
    }

    const capturedAvg = Number(exec.averageEntry ?? entry.entryPrice ?? 0);
    const capturedGross = Number(res.grossPnl ?? entry.pnl ?? 0);
    const capturedFees = Number(res.fees ?? entry.fees ?? 0);
    const capturedNet = Number(res.netPnl ?? entry.pnl ?? 0);
    const capturedQty = Number(exec.totalQuantity ?? entry.quantity ?? entry.size ?? 0);

    // Aggregate broker close rows
    let brokerQty = 0;
    let brokerGrossPnl = 0;
    let brokerAvgEntry = null;
    let weightedAvgNum = 0;
    let weightedAvgDen = 0;
    const brokerCloses = [];

    for (const cr of closeRows) {
      if (cr.qty != null) brokerQty = round6(brokerQty + cr.qty);
      if (cr.realizedPnl != null) brokerGrossPnl = round2(brokerGrossPnl + cr.realizedPnl);
      if (cr.avgPrice != null && cr.qty != null) {
        weightedAvgNum += cr.avgPrice * cr.qty;
        weightedAvgDen += cr.qty;
      } else if (cr.avgPrice != null && brokerAvgEntry == null) {
        brokerAvgEntry = cr.avgPrice;
      }
      brokerCloses.push({
        price: cr.closePrice,
        qty: cr.qty,
        avgPrice: cr.avgPrice,
        realizedPnl: cr.realizedPnl,
        tsMs: cr.tsMs,
      });
    }
    if (weightedAvgDen > 0) {
      brokerAvgEntry = round6(weightedAvgNum / weightedAvgDen);
    }

    const brokerFees = round2(commRows.reduce((s, c) => s + (c.commission || 0), 0));
    const hasCloseRows = closeRows.length > 0;
    const hasCommRows = commRows.length > 0;

    // Effective broker values (keep captured when that category wasn't present)
    const targetAvg = brokerAvgEntry != null ? brokerAvgEntry : capturedAvg;
    const targetGross = hasCloseRows ? brokerGrossPnl : capturedGross;
    const targetFees = hasCommRows ? brokerFees : capturedFees;
    const targetNet = round2(targetGross - targetFees);

    const deltas = {
      avgEntry: brokerAvgEntry != null ? round6(targetAvg - capturedAvg) : 0,
      qty: hasCloseRows && brokerQty > 0 ? round6(brokerQty - capturedQty) : 0,
      grossPnl: hasCloseRows ? round2(targetGross - capturedGross) : 0,
      fees: hasCommRows ? round2(targetFees - capturedFees) : 0,
      netPnl: round2(targetNet - capturedNet),
    };

    const avgMatches = Math.abs(deltas.avgEntry) <= PRICE_TOL;
    const grossMatches = Math.abs(deltas.grossPnl) <= MONEY_TOL;
    const feesMatch = Math.abs(deltas.fees) <= MONEY_TOL;
    const qtyMatches = Math.abs(deltas.qty) <= 1e-6;

    const allMatch = avgMatches && grossMatches && feesMatch && qtyMatches;
    const needsCorrection = !allMatch;

    // Clone and auto-correct from broker ground truth when they differ
    const nextExec = Object.assign({}, exec, {
      averageEntry: needsCorrection ? targetAvg : exec.averageEntry,
      totalQuantity: needsCorrection && hasCloseRows && brokerQty > 0 ? brokerQty : exec.totalQuantity,
      brokerCloses: brokerCloses.length ? brokerCloses : exec.brokerCloses,
      result: Object.assign({}, res, {
        grossPnl: targetGross,
        fees: targetFees,
        netPnl: targetNet,
        rMultiple:
          rp.initialRiskMoney != null && rp.initialRiskMoney > 1e-8
            ? round2(targetNet / rp.initialRiskMoney)
            : res.rMultiple,
      }),
    });

    const nextR = nextExec.result.rMultiple;
    const nextOutcome = targetNet > 0.01 ? "win" : targetNet < -0.01 ? "loss" : "breakeven";

    // If only commission rows arrived without close rows, mark estimated with delta unless fees already matched
    const status = hasCloseRows ? "verified" : feesMatch ? "estimated" : "estimated";

    const reconciliation = {
      status,
      autoCorrected: needsCorrection,
      checkedAt: new Date().toISOString(),
      deltas,
      capturedBefore: needsCorrection
        ? {
            avgEntry: capturedAvg,
            qty: capturedQty,
            grossPnl: capturedGross,
            fees: capturedFees,
            netPnl: capturedNet,
          }
        : null,
      brokerTruth: {
        avgEntry: brokerAvgEntry,
        qty: hasCloseRows ? brokerQty : null,
        grossPnl: hasCloseRows ? brokerGrossPnl : null,
        fees: hasCommRows ? brokerFees : null,
        netPnl: targetNet,
      },
      matchedRows: [...closeRows, ...commRows].map((r) => ({
        rowId: r.rowId,
        kind: r.kind,
        rawText: r.rawText,
        qty: r.qty,
        price: r.closePrice,
        amount: r.kind === "commission" ? -r.commission : r.realizedPnl,
      })),
    };

    const updatedEntry = Object.assign({}, entry, {
      entryPrice: targetAvg,
      quantity: nextExec.totalQuantity,
      size: nextExec.totalQuantity,
      pnl: targetNet,
      fees: targetFees,
      rr: nextR != null ? nextR : entry.rr,
      rMultiple: nextR != null ? nextR : entry.rMultiple,
      outcome: nextOutcome,
      updatedAt: Date.now(),
      execution: nextExec,
      reconciliation,
    });

    return {
      entry: updatedEntry,
      matched: true,
      autoCorrected: needsCorrection,
      deltas,
    };
  }

  return {
    parseBalanceHistoryRow,
    reconcileTradeEntry,
    PRICE_TOL,
    MONEY_TOL,
  };
});
