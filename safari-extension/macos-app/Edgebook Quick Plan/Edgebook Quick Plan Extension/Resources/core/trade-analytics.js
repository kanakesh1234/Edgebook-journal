/* EdgeBook Derived Trade Analytics Layer (Task 1 — Non-Destructive).
 * Pure functions computed on top of raw trade records without ever mutating them.
 * Guarantees:
 *  1. First SL is "Initial stop" (not counted as a move); Long & Short SL moves
 *     classify into Widened / Tightened / Breakeven / Locked profit / Stop removed.
 *  2. Initial Risk & Maximum Risk across adds/partials/SL moves;
 *     Headline R always uses Initial Risk; Max-Risk R is secondary.
 *  3. One partial definition everywhere: measured against baselineExit
 *     (finalExit, or initialSl when stop was widened and exited worse than initialSl).
 *     Entry + Adds + Partials + Stop widening + Fees === Net P&L.
 *  4. Missing original SL => "unknown" (null) for R and stop widening, never 0.
 *  5. Behaviour cards measure only what the behaviour itself cost (or null => "unknown").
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
  root.EdgeBookTradeAnalytics = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (EventModel) {
  "use strict";

  const EPS = 1e-8;

  function round2(n) {
    return Math.round(n * 100) / 100;
  }

  function round4(n) {
    return Math.round(n * 10000) / 10000;
  }

  function isNum(v) {
    return typeof v === "number" && Number.isFinite(v);
  }

  function directionSign(sideOrDir) {
    return String(sideOrDir || "").toLowerCase() === "short" ? -1 : 1;
  }

  function resolvePointValue(rawTrade) {
    const cs = rawTrade.captureSource || {};
    const exec = rawTrade.execution || {};
    const explicit = isNum(cs.pointValue) && cs.pointValue > 0
      ? cs.pointValue
      : isNum(exec.pointValue) && exec.pointValue > 0
        ? exec.pointValue
        : null;
    const sym = rawTrade.instrument || rawTrade.symbol || cs.rawSymbol || "";
    if (EventModel && typeof EventModel.pointValueForSymbol === "function") {
      return EventModel.pointValueForSymbol(sym, explicit);
    }
    return explicit || 1;
  }

  function resolveTickSize(rawTrade) {
    const cs = rawTrade.captureSource || {};
    const exec = rawTrade.execution || {};
    const explicit = isNum(cs.tickSize) && cs.tickSize > 0
      ? cs.tickSize
      : isNum(exec.tickSize) && exec.tickSize > 0
        ? exec.tickSize
        : null;
    const sym = rawTrade.instrument || rawTrade.symbol || cs.rawSymbol || "";
    if (EventModel && typeof EventModel.tickSizeForSymbol === "function") {
      return EventModel.tickSizeForSymbol(sym, explicit);
    }
    return explicit || 0.25;
  }

  /**
   * Reconstruct entry lots (initial + scale-in adds) without mutating rawTrade.
   */
  function extractEntries(rawTrade) {
    const exec = rawTrade.execution || {};
    const cs = rawTrade.captureSource || {};
    const entryTs = isNum(cs.entryTimeMs) ? cs.entryTimeMs : isNum(rawTrade.createdAt) ? rawTrade.createdAt : 0;

    if (Array.isArray(exec.entries) && exec.entries.length > 0) {
      return exec.entries
        .filter((e) => e && isNum(e.price) && isNum(e.qty) && e.qty > 0)
        .map((e, idx) => ({
          price: e.price,
          qty: e.qty,
          tsMs: isNum(e.tsMs) ? e.tsMs : entryTs,
          isInitial: idx === 0 || Boolean(e.isInitial),
        }));
    }

    const scaleIns = Array.isArray(exec.scaleIns) ? exec.scaleIns : [];
    const totalQty = isNum(exec.totalQuantity) ? exec.totalQuantity : isNum(rawTrade.quantity) ? rawTrade.quantity : 1;
    const addsQty = scaleIns.reduce((s, a) => s + (isNum(a && a.qty) ? a.qty : 0), 0);
    const initQty = totalQty > addsQty + EPS ? round4(totalQty - addsQty) : totalQty;

    let initPrice = isNum(exec.initialEntryPrice) ? exec.initialEntryPrice : null;
    if (initPrice == null) {
      // Check if rawTrade.entryPrice is the pre-add initial entry or post-add average
      const avgAfterLast = scaleIns.length > 0
        ? (scaleIns[scaleIns.length - 1].avgEntryAfter ?? scaleIns[scaleIns.length - 1].newAverageEntry ?? null)
        : null;
      const rawEntry = isNum(exec.averageEntry) ? exec.averageEntry : isNum(rawTrade.entryPrice) ? rawTrade.entryPrice : null;
      if (rawEntry != null && avgAfterLast != null && Math.abs(rawEntry - avgAfterLast) > 0.05) {
        // rawTrade.entryPrice is already the initial entry price (differs from post-add average)
        initPrice = rawEntry;
      } else if (rawEntry != null && scaleIns.length > 0 && initQty > EPS) {
        // Back-solve initial entry from weighted average
        const addsCost = scaleIns.reduce((s, a) => s + (isNum(a.price) && isNum(a.qty) ? a.price * a.qty : 0), 0);
        initPrice = round4((rawEntry * totalQty - addsCost) / initQty);
      } else {
        initPrice = rawEntry;
      }
    }

    const out = [];
    if (initPrice != null) {
      out.push({ price: initPrice, qty: initQty, tsMs: entryTs, isInitial: true });
    }
    for (const a of scaleIns) {
      if (a && isNum(a.price) && isNum(a.qty) && a.qty > 0) {
        out.push({
          price: a.price,
          qty: a.qty,
          tsMs: isNum(a.tsMs) ? a.tsMs : entryTs,
          isInitial: false,
          inProfitAtAdd: a.inProfitAtAdd,
          classification: a.classification || null,
        });
      }
    }
    return out;
  }

  /**
   * Classify a single SL move for Long (sign = +1) or Short (sign = -1).
   */
  function classifySlMoveDirection(side, avgEntry, prevSl, newSl, opts) {
    const o = opts || {};
    const sign = directionSign(side);
    const tick = isNum(o.tickSize) && o.tickSize > 0 ? o.tickSize : 0.25;
    const fees = isNum(o.fees) && o.fees > 0 ? o.fees : 0;
    const qty = isNum(o.qty) && o.qty > 0 ? o.qty : 1;
    const pv = isNum(o.pointValue) && o.pointValue > 0 ? o.pointValue : 1;

    if (newSl == null) {
      return {
        kind: "REMOVED",
        label: "Stop removed",
        widened: true,
        trailed: false,
        positionBand: "CANCELLED",
        positionRelativeToEntry: "cancelled",
      };
    }

    if (prevSl == null) {
      return {
        kind: "INITIAL_STOP",
        label: "Initial stop",
        widened: false,
        trailed: false,
        positionBand: "INITIAL",
        positionRelativeToEntry: "initial",
      };
    }

    const deltaMove = (newSl - prevSl) * sign;
    const deltaFromEntry = isNum(avgEntry) ? (newSl - avgEntry) * sign : -1;
    const feeCoverPts = fees > 0 ? fees / (qty * pv) : 0;
    const beLowTol = Math.max(tick, isNum(avgEntry) ? Math.abs(avgEntry) * 1e-5 : 0);
    const beHighTol = Math.max(tick, feeCoverPts + tick * 0.5, isNum(avgEntry) ? Math.abs(avgEntry) * 1e-5 : 0);

    if (deltaMove < -EPS) {
      return {
        kind: "WIDENED",
        label: "Widened",
        widened: true,
        trailed: false,
        positionBand: deltaFromEntry < -beLowTol ? "BEYOND_ENTRY" : deltaFromEntry <= beHighTol ? "AT_BREAK_EVEN" : "IN_PROFIT",
        positionRelativeToEntry: "widened",
      };
    }

    if (deltaFromEntry < -beLowTol) {
      return {
        kind: "TIGHTENED",
        label: "Tightened",
        widened: false,
        trailed: deltaMove > EPS,
        positionBand: "BEYOND_ENTRY",
        positionRelativeToEntry: "risk_reduced",
      };
    }

    if (deltaFromEntry <= beHighTol) {
      return {
        kind: "BREAKEVEN",
        label: "Breakeven",
        widened: false,
        trailed: deltaMove > EPS,
        positionBand: "AT_BREAK_EVEN",
        positionRelativeToEntry: "breakeven",
      };
    }

    return {
      kind: "LOCKED_PROFIT",
      label: "Locked profit",
      widened: false,
      trailed: deltaMove > EPS,
      positionBand: "IN_PROFIT",
      positionRelativeToEntry: "profit_locked",
    };
  }

  /**
   * Build the full non-destructive derived analytics for one raw trade record.
   */
  function analyzeTrade(rawTrade) {
    if (!rawTrade || typeof rawTrade !== "object") return null;

    const exec = rawTrade.execution || {};
    const rp = exec.riskPlan || {};
    const cs = rawTrade.captureSource || {};
    const side = String(rawTrade.direction || rawTrade.side || "long").toLowerCase() === "short" ? "short" : "long";
    const sign = directionSign(side);
    const pv = resolvePointValue(rawTrade);
    const tick = resolveTickSize(rawTrade);

    const fees = isNum(rawTrade.fees) ? rawTrade.fees : isNum(exec.result && exec.result.fees) ? exec.result.fees : 0;
    const netPnl = isNum(rawTrade.pnl) ? rawTrade.pnl : isNum(exec.result && exec.result.netPnl) ? exec.result.netPnl : 0;
    const finalExit = isNum(exec.finalExitPrice) ? exec.finalExitPrice : isNum(rawTrade.exitPrice) ? rawTrade.exitPrice : null;

    const entries = extractEntries(rawTrade);
    const initEntry = entries[0] || null;
    const addLots = entries.slice(1);
    const partials = Array.isArray(exec.partials) ? exec.partials : [];
    const scaleIns = Array.isArray(exec.scaleIns) ? exec.scaleIns : [];
    const rawSlMods = Array.isArray(exec.slModifications) ? exec.slModifications : [];
    const entryTs = isNum(cs.entryTimeMs) ? cs.entryTimeMs : isNum(rawTrade.createdAt) ? rawTrade.createdAt : 0;

    // ─── 1. SL TIMELINE (First SL = "Initial stop", NOT a move) ──────────────
    let initialSl = isNum(rp.initialSl)
      ? rp.initialSl
      : isNum(rawTrade.initialStopLoss)
        ? rawTrade.initialStopLoss
        : null;

    const slTimeline = [];
    if (initialSl != null) {
      slTimeline.push({
        kind: "INITIAL_STOP",
        label: "Initial stop",
        isMove: false,
        widened: false,
        trailed: false,
        fromPrice: null,
        toPrice: initialSl,
        tsMs: isNum(rp.initialSlAddedAtMs) ? rp.initialSlAddedAtMs : entryTs,
        raw: null,
      });
    }

    // Track running average entry as adds happen so SL moves are judged against the true avgEntry at that moment
    function avgEntryAt(tsMs) {
      if (entries.length === 0) return isNum(exec.averageEntry) ? exec.averageEntry : rawTrade.entryPrice;
      let qty = 0;
      let cost = 0;
      for (const e of entries) {
        if (e.isInitial || !isNum(tsMs) || e.tsMs <= tsMs) {
          qty += e.qty;
          cost += e.price * e.qty;
        }
      }
      return qty > EPS ? cost / qty : entries[0].price;
    }

    let prevSl = initialSl;
    for (const m of rawSlMods) {
      if (!m) continue;
      const ts = isNum(m.commitTime) ? m.commitTime : isNum(m.tsMs) ? m.tsMs : entryTs;
      const fromP = isNum(m.fromPrice) ? m.fromPrice : isNum(m.oldPrice) ? m.oldPrice : prevSl;
      const toP = m.cancelled ? null : isNum(m.toPrice) ? m.toPrice : isNum(m.newPrice) ? m.newPrice : null;

      // If raw record had no initialSl and first SL landed inside slModifications -> Initial stop, NOT a move
      if (prevSl == null && toP != null && !m.cancelled) {
        initialSl = toP;
        prevSl = toP;
        slTimeline.push({
          kind: "INITIAL_STOP",
          label: "Initial stop",
          isMove: false,
          widened: false,
          trailed: false,
          fromPrice: null,
          toPrice: toP,
          tsMs: ts,
          raw: m,
        });
        continue;
      }

      // Skip zero-distance no-op duplicates
      if (prevSl != null && toP != null && Math.abs(toP - prevSl) <= Math.max(tick * 0.45, EPS)) {
        continue;
      }

      const avgAtTs = avgEntryAt(ts);
      const cls = classifySlMoveDirection(side, avgAtTs, fromP != null ? fromP : prevSl, toP, {
        tickSize: tick,
        fees,
        qty: isNum(m.sizeLeft) ? m.sizeLeft : (rawTrade.quantity || 1),
        pointValue: pv,
      });

      slTimeline.push({
        kind: cls.kind,
        label: cls.label,
        isMove: cls.kind !== "INITIAL_STOP",
        widened: cls.widened,
        trailed: cls.trailed,
        fromPrice: fromP != null ? fromP : prevSl,
        toPrice: toP,
        tsMs: ts,
        avgEntryAtMove: round4(avgAtTs),
        raw: m,
      });
      prevSl = toP;
    }

    const slMoves = slTimeline.filter((x) => x.isMove);
    const hasInitialSl = initialSl != null;

    // ─── 2. INITIAL RISK & MAXIMUM RISK + HEADLINE R (Initial) & MAX-RISK R ──
    let initialRiskPoints = null;
    let initialRiskMoney = null;
    if (hasInitialSl && initEntry != null) {
      const pts = (initEntry.price - initialSl) * sign;
      if (pts > EPS) {
        initialRiskPoints = round4(pts);
        initialRiskMoney = round2(pts * initEntry.qty * pv);
      }
    }

    let maxRiskMoney = null;
    let maxRiskUncapped = false;
    if (hasInitialSl && initEntry != null) {
      const chron = [];
      chron.push({ ts: initEntry.tsMs, ord: 0, type: "ENTRY", qty: initEntry.qty, price: initEntry.price });
      chron.push({ ts: slTimeline[0] ? slTimeline[0].tsMs : initEntry.tsMs, ord: 1, type: "SL", sl: initialSl });
      for (const a of addLots) chron.push({ ts: a.tsMs, ord: 2, type: "ADD", qty: a.qty, price: a.price });
      for (const p of partials) {
        if (p && isNum(p.qty) && p.qty > 0) {
          chron.push({ ts: isNum(p.tsMs) ? p.tsMs : entryTs, ord: 3, type: "PARTIAL", qty: p.qty, price: p.price });
        }
      }
      for (const m of slMoves) chron.push({ ts: m.tsMs, ord: 4, type: "SL", sl: m.toPrice });
      chron.sort((a, b) => (a.ts - b.ts) || (a.ord - b.ord));

      let openQty = 0;
      let totalCost = 0;
      let curSl = null;
      let peakRisk = initialRiskMoney || 0;

      for (const ev of chron) {
        if (ev.type === "ENTRY" || ev.type === "ADD") {
          totalCost += ev.price * ev.qty;
          openQty += ev.qty;
        } else if (ev.type === "PARTIAL") {
          const avg = openQty > EPS ? totalCost / openQty : 0;
          openQty = Math.max(0, openQty - ev.qty);
          totalCost = avg * openQty;
        } else if (ev.type === "SL") {
          curSl = ev.sl;
          if (curSl == null && openQty > EPS) maxRiskUncapped = true;
        }
        if (openQty > EPS && curSl != null) {
          const avg = totalCost / openQty;
          const riskNow = round2(Math.max(0, (avg - curSl) * sign * openQty * pv));
          if (riskNow > peakRisk) peakRisk = riskNow;
        }
      }
      maxRiskMoney = peakRisk > EPS ? round2(peakRisk) : null;
    }

    // Rule 3 & Rule 4: Headline R = Initial Risk; Max-Risk R = secondary; missing original SL => null ("unknown")
    const rInitial = initialRiskMoney != null && initialRiskMoney > EPS ? round2(netPnl / initialRiskMoney) : null;
    const rMaxRisk = maxRiskMoney != null && maxRiskMoney > EPS ? round2(netPnl / maxRiskMoney) : null;

    // ─── 3. EXACT ADDITIVE P&L SPLIT (ONE PARTIAL DEFINITION EVERYWHERE) ─────
    // Baseline exit:
    //   - If original SL exists, stop was widened/removed, AND finalExit is worse than initialSl -> baselineExit = initialSl.
    //   - Otherwise -> baselineExit = finalExit.
    // Every partial is measured against baselineExit (finalExit normally; original SL when stopped past original SL).
    // Both the P&L split and the Early Partials behaviour card use this exact same partialImpact.
    const hadWidening = slMoves.some((m) => m.widened);
    const exitedWorseThanInitSl = hasInitialSl && finalExit != null && (finalExit - initialSl) * sign < -EPS;
    const baselineExit = (hadWidening && exitedWorseThanInitSl) ? initialSl : finalExit;
    const partialBaselineKind = (hadWidening && exitedWorseThanInitSl) ? "initial_sl" : "final_exit";

    let pnlSplit = null;
    const partialImpacts = [];
    const addImpacts = [];

    if (initEntry != null && finalExit != null && baselineExit != null) {
      const totalEntryQty = entries.reduce((s, e) => s + e.qty, 0);
      const partialsQty = partials.reduce((s, p) => s + (isNum(p && p.qty) ? p.qty : 0), 0);
      const remainderQty = Math.max(0, round4(totalEntryQty - partialsQty));

      let entryPnl = round2((baselineExit - initEntry.price) * sign * initEntry.qty * pv);

      let addsPnl = 0;
      for (let i = 0; i < addLots.length; i++) {
        const a = addLots[i];
        const impact = round2((baselineExit - a.price) * sign * a.qty * pv);
        addsPnl = round2(addsPnl + impact);
        const rawScale = scaleIns[i] || null;
        addImpacts.push({
          index: i + 1,
          price: a.price,
          qty: a.qty,
          impact,
          inProfitAtAdd: rawScale ? rawScale.inProfitAtAdd : a.inProfitAtAdd,
          isAveragingDown: rawScale ? rawScale.inProfitAtAdd === false : a.inProfitAtAdd === false,
        });
      }

      let partialsPnl = 0;
      for (let i = 0; i < partials.length; i++) {
        const p = partials[i];
        if (!p || !isNum(p.price) || !isNum(p.qty)) continue;
        const impact = round2((p.price - baselineExit) * sign * p.qty * pv);
        partialsPnl = round2(partialsPnl + impact);
        partialImpacts.push({
          partialNumber: p.partialNumber || i + 1,
          price: p.price,
          qty: p.qty,
          classification: p.classification || null,
          impact,
          baselineExit,
          baselineKind: partialBaselineKind,
        });
      }

      // Rule 4: Missing original SL => stopWidening is null ("unknown"), NEVER 0
      const stopWideningPnl = !hasInitialSl
        ? null
        : round2((finalExit - baselineExit) * sign * remainderQty * pv);

      const feesPnl = round2(-fees);
      const knownSum = round2(entryPnl + addsPnl + partialsPnl + (stopWideningPnl ?? 0) + feesPnl);
      const residual = round2(netPnl - knownSum);
      if (Math.abs(residual) > 0 && Math.abs(residual) <= 0.05) {
        entryPnl = round2(entryPnl + residual);
      }
      const finalSum = round2(entryPnl + addsPnl + partialsPnl + (stopWideningPnl ?? 0) + feesPnl);
      const unexplainedDelta = round2(netPnl - finalSum);

      pnlSplit = {
        entry: entryPnl,
        adds: addsPnl,
        partials: partialsPnl,
        stopWidening: stopWideningPnl, // null means "unknown" (missing original SL)
        fees: feesPnl,
        netPnl,
        sum: finalSum,
        unexplainedDelta: Math.abs(unexplainedDelta) >= 0.01 ? unexplainedDelta : 0,
        exactMatch: Math.abs(unexplainedDelta) < 0.01,
        baselineExit,
        partialBaselineKind,
        pointValue: pv,
      };
    }

    return {
      side,
      pointValue: pv,
      tickSize: tick,
      entries,
      initialSl,
      hasInitialSl,
      slTimeline,
      slMoves,
      slMoveCount: slMoves.length,
      hadWidening,
      risk: {
        initialRiskPoints,
        initialRiskMoney, // null => "unknown"
        maxRiskMoney,     // null => "unknown"
        maxRiskUncapped,
        rInitial,         // Headline R (always uses initial risk; null => "unknown")
        rMaxRisk,         // Secondary line R (null => "unknown")
      },
      pnlSplit,
      partialImpacts,
      addImpacts,
    };
  }

  /**
   * Compute behaviour cards using ONLY what each behaviour itself cost (never whole-trade P&L).
   * Returns null for cost when it cannot be measured ("unknown").
   */
  function computeBehaviourSummary(trades) {
    const list = Array.isArray(trades) ? trades : [];
    const analyzed = list.map((t) => ({ trade: t, derived: analyzeTrade(t) })).filter((x) => x.derived);

    function sumOrUnknown(items, getVal) {
      if (items.length === 0) return { count: 0, cost: null, measurable: 0 };
      let total = 0;
      let measurable = 0;
      let anyUnknown = false;
      for (const item of items) {
        const v = getVal(item);
        if (isNum(v)) {
          total = round2(total + v);
          measurable += 1;
        } else {
          anyUnknown = true;
        }
      }
      // If any matching instance cannot be measured (e.g. missing original SL), report unknown rather than fake 0
      if (measurable === 0 || anyUnknown) {
        return { count: items.length, cost: null, measurable };
      }
      return { count: items.length, cost: total, measurable };
    }

    // 1. SL Widened: extra loss past initialSl only (unknown if initialSl missing)
    const widenedItems = analyzed.filter(({ trade, derived }) =>
      derived.hadWidening || (trade.tags || []).includes("HOPE_AND_HOLD")
    );
    const slWidened = sumOrUnknown(widenedItems, ({ derived }) =>
      derived.pnlSplit && isNum(derived.pnlSplit.stopWidening) ? derived.pnlSplit.stopWidening : null
    );

    // 2. Early Partials: exact same partialImpact (measured vs baselineExit) for FEAR partials
    const earlyPartialItems = analyzed.filter(({ trade, derived }) =>
      (trade.tags || []).includes("PROFIT_ANXIETY") ||
      derived.partialImpacts.some((p) => p.classification === "FEAR")
    );
    const earlyPartials = sumOrUnknown(earlyPartialItems, ({ derived }) => {
      const fears = derived.partialImpacts.filter((p) => p.classification === "FEAR");
      const targets = fears.length > 0 ? fears : derived.partialImpacts;
      if (targets.length === 0) return null;
      return round2(targets.reduce((s, p) => s + p.impact, 0));
    });

    // 3. Averaging Down: add-lot P&L only (excluding initial entry)
    const avgDownItems = analyzed.filter(({ trade, derived }) =>
      (trade.tags || []).includes("AVERAGING_DOWN_RISK") ||
      derived.addImpacts.some((a) => a.isAveragingDown)
    );
    const averagingDown = sumOrUnknown(avgDownItems, ({ derived }) => {
      const badAdds = derived.addImpacts.filter((a) => a.isAveragingDown);
      const targets = badAdds.length > 0 ? badAdds : derived.addImpacts;
      if (targets.length === 0) return null;
      return round2(targets.reduce((s, a) => s + a.impact, 0));
    });

    // 4. Premature Breakeven / Profit Trail / Loss Aversion / 3+ SL Moves:
    //    Only measurable when postExitTracking resolved the untouched counterfactual; otherwise null ("unknown").
    function postExitDeltaOrNull(trade, derived) {
      const pe = trade.postExitTracking || trade.postExit || null;
      const sd = pe && pe.sameDay ? pe.sameDay : null;
      const untouchedR = sd && isNum(sd.untouchedR) ? sd.untouchedR : null;
      const initRisk = derived.risk.initialRiskMoney;
      if (untouchedR == null || !isNum(initRisk) || initRisk <= EPS) return null;
      const untouchedMoney = untouchedR * initRisk;
      const actualMoney = isNum(trade.pnl) ? trade.pnl : 0;
      return round2(actualMoney - untouchedMoney);
    }

    const prematureBeItems = analyzed.filter(({ trade }) =>
      (trade.tags || []).includes("PREMATURE_BE") || (trade.tags || []).includes("FEAR_OF_LOSS")
    );
    const prematureBe = sumOrUnknown(prematureBeItems, ({ trade, derived }) => postExitDeltaOrNull(trade, derived));

    const lossAversionItems = analyzed.filter(({ trade }) =>
      (trade.tags || []).includes("LOSS_AVERSION")
    );
    const lossAversion = sumOrUnknown(lossAversionItems, ({ trade, derived }) => postExitDeltaOrNull(trade, derived));

    const profitTrailItems = analyzed.filter(({ trade, derived }) =>
      (trade.tags || []).includes("DISCIPLINED_TRAIL") ||
      derived.slMoves.some((m) => m.kind === "LOCKED_PROFIT")
    );
    const profitTrail = sumOrUnknown(profitTrailItems, ({ trade, derived }) => postExitDeltaOrNull(trade, derived));

    const overManagedItems = analyzed.filter(({ derived }) => derived.slMoveCount >= 3);
    const overManaged = sumOrUnknown(overManagedItems, ({ trade, derived }) => postExitDeltaOrNull(trade, derived));

    return {
      slWidened,
      earlyPartials,
      averagingDown,
      prematureBe,
      lossAversion,
      profitTrail,
      overManaged,
    };
  }

  return {
    classifySlMoveDirection,
    extractEntries,
    analyzeTrade,
    computeBehaviourSummary,
    resolvePointValue,
    resolveTickSize,
  };
});
