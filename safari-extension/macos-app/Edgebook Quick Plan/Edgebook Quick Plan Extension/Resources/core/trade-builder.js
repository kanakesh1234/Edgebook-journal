/* EdgeBook Silent Trade Capture — Platform-Agnostic Trade Builder State Machine (Phase 5).
 * Features:
 * - Coalesces SL, TP, and pending-entry drag bursts (~700ms configurable debounce + broker ACK)
 *   into ONE deliberate modification with fromPrice, toPrice, commitTime, dragStartTime,
 *   dragDuration, and rawStepCount; ignores no-ops, sub-tick jitter, and out-and-back drags.
 * - Live "Adjusting SL/TP..." state while a drag is in flight without adding timeline rows.
 * - Deep trade analysis: timing (entry/exit to ms, hold, first SL/partial, action gaps,
 *   time in profit vs drawdown, time from MFE to exit), SL move R/pts/$/position band
 *   (BEYOND_ENTRY / AT_BREAK_EVEN / IN_PROFIT), numbered partials with R-based classification
 *   (PLANNED / NEUTRAL / FEAR) + evidence + runner-vs-partial comparison, scale-in conviction vs
 *   averaging risk, and strict No-TP price sanity guard (blocks sentinel/order-ID numbers).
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
  root.EdgeBookTradeBuilder = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (EventModel) {
  "use strict";

  const {
    EVENT_TYPES,
    EXIT_REASONS,
    round2,
    round4,
    round6,
    createEvent,
    sanitizePrice,
    tickSizeForSymbol,
  } = EventModel;

  const MAX_SEEN_IDS = 1500;
  const MAX_PRICE_PATH_POINTS = 240;
  const PRICE_PATH_MIN_INTERVAL_MS = 1000;
  const MULTI_TAB_DEDUPE_WINDOW_MS = 2500;
  const DEFAULT_DRAG_DEBOUNCE_MS = 1500;
  const STALE_REVERT_WINDOW_MS = 2500;
  const EPS = 1e-8;

  const DEFAULT_ANALYSIS_CONFIG = Object.freeze({
    dragDebounceMs: DEFAULT_DRAG_DEBOUNCE_MS,
    plannedPartialMinR: 2.0,
    neutralPartialMinR: 1.0,
    fearPartialMaxR: 1.0,
    fearQuickWindowMs: 30_000,
    fearMajorityClosePct: 60,
    drawdownScareWindowMs: 60_000,
    drawdownScareMinR: 0.2,
  });

  function tradeKey(platform, symbol) {
    return `${platform || "unknown"}:${symbol || "UNKNOWN"}`;
  }

  function directionSign(side) {
    return side === "short" ? -1 : 1;
  }

  function makeTradeId(platform, symbol, tsMs) {
    const rand = Math.random().toString(36).slice(2, 8);
    return `eb_${platform}_${symbol}_${tsMs}_${rand}`;
  }

  function fmtDurShort(ms) {
    if (ms == null || !Number.isFinite(ms) || ms < 0) return "0s";
    const s = Math.round(ms / 1000);
    if (s < 60) return `${s}s`;
    const m = Math.floor(s / 60);
    const rem = s % 60;
    if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm ? `${h}h ${rm}m` : `${h}h`;
  }

  function computeProgressTowardTpPct(side, entryPrice, targetTp, marketPrice) {
    if (
      entryPrice == null ||
      targetTp == null ||
      marketPrice == null ||
      !Number.isFinite(entryPrice) ||
      !Number.isFinite(targetTp) ||
      !Number.isFinite(marketPrice)
    ) {
      return null;
    }
    const sign = directionSign(side);
    const totalDist = (targetTp - entryPrice) * sign;
    if (totalDist <= EPS) return null;
    const travelled = (marketPrice - entryPrice) * sign;
    return round2((travelled / totalDist) * 100);
  }

  function computeSlToTpBarPct(side, sl, tp, marketPrice) {
    if (sl == null || tp == null || marketPrice == null) return null;
    const sign = directionSign(side);
    const span = (tp - sl) * sign;
    if (span <= EPS) return null;
    const pos = (marketPrice - sl) * sign;
    return round2(Math.max(0, Math.min(100, (pos / span) * 100)));
  }

  /**
   * Classify SL position relative to entry:
   * - BEYOND_ENTRY (still risking)
   * - AT_BREAK_EVEN (within 1 tick or covering fees)
   * - IN_PROFIT (locked X R)
   * Also returns legacy positionRelativeToEntry ('widened'|'breakeven'|'profit_locked'|'risk_reduced')
   * for backward compatibility with existing consumers and tests.
   */
  function classifySlPosition(side, avgEntry, prevSl, newSl, opts) {
    const o = opts || {};
    const sign = directionSign(side);
    const tick = typeof o.tickSize === "number" && o.tickSize > 0 ? o.tickSize : 0.01;
    const fees = typeof o.fees === "number" && o.fees > 0 ? o.fees : 0;
    const qty = typeof o.qty === "number" && o.qty > 0 ? o.qty : 1;
    const pv = typeof o.pointValue === "number" && o.pointValue > 0 ? o.pointValue : 1;
    const feeCoverPts = fees > 0 ? fees / (qty * pv) : 0;
    // Break-even band: within 1 tick below entry up to max(1 tick, fee-cover + 1 tick) above entry
    const beLowTol = Math.max(tick, Math.abs(avgEntry) * 1e-5);
    const beHighTol = Math.max(tick, feeCoverPts + tick * 0.5, Math.abs(avgEntry) * 1e-5);

    const deltaFromEntry = (newSl - avgEntry) * sign;
    const movedInFavor = prevSl != null ? (newSl - prevSl) * sign > EPS : false;
    const movedAgainst = prevSl != null ? (newSl - prevSl) * sign < -EPS : false;

    let positionBand;
    if (deltaFromEntry < -beLowTol) {
      positionBand = "BEYOND_ENTRY";
    } else if (deltaFromEntry <= beHighTol) {
      positionBand = "AT_BREAK_EVEN";
    } else {
      positionBand = "IN_PROFIT";
    }

    let positionRelativeToEntry;
    let actionLabel;
    if (movedAgainst) {
      positionRelativeToEntry = "widened";
      actionLabel = "Widened";
    } else if (positionBand === "AT_BREAK_EVEN") {
      positionRelativeToEntry = "breakeven";
      actionLabel = "Breakeven";
    } else if (positionBand === "IN_PROFIT") {
      positionRelativeToEntry = "profit_locked";
      actionLabel = "Locked profit";
    } else {
      positionRelativeToEntry = "risk_reduced";
      actionLabel = "Tightened";
    }

    const initRiskPts = typeof o.initialRiskPoints === "number" && o.initialRiskPoints > EPS ? o.initialRiskPoints : null;
    const lockedPoints = positionBand === "IN_PROFIT" ? round4(deltaFromEntry) : 0;
    const lockedR = positionBand === "IN_PROFIT" && initRiskPts ? round2(deltaFromEntry / initRiskPts) : 0;
    const lockedDollars = positionBand === "IN_PROFIT" ? round2(deltaFromEntry * qty * pv) : 0;

    return {
      trailed: movedInFavor,
      widened: movedAgainst,
      positionRelativeToEntry,
      positionBand,
      actionLabel,
      lockedPoints,
      lockedR,
      lockedDollars,
    };
  }

  function classifyPartial(p, trade, cfg) {
    const c = cfg || DEFAULT_ANALYSIS_CONFIG;
    const r = p.rAtTime;
    const pctClosed = p.pctOfPositionClosed;
    const elapsedMs = p.timeSinceEntryMs;
    const hasPlannedLevel = Boolean(p.atKeyLevel || p.plannedLevel || p.liquiditySweep);

    // Drawdown scare: took partial shortly after experiencing drawdown while price is still near entry
    const maePts = trade.maePoints || 0;
    const maeR =
      trade.initialRiskPoints && trade.initialRiskPoints > EPS
        ? round2(maePts / trade.initialRiskPoints)
        : null;
    const msSinceMae =
      trade.maeTimeMs != null && maePts > 0 ? Math.max(0, p.tsMs - trade.maeTimeMs) : null;
    const postDrawdownScare =
      msSinceMae != null &&
      msSinceMae <= c.drawdownScareWindowMs &&
      (maeR != null ? maeR >= c.drawdownScareMinR : maePts > 0);

    const evidenceBits = [];
    evidenceBits.push(`closed ${Math.round(pctClosed)}%`);
    if (r != null) evidenceBits.push(`at ${r >= 0 ? "+" : ""}${r}R`);
    else if (p.progressTowardTpPct != null) evidenceBits.push(`at ${Math.round(p.progressTowardTpPct)}% to TP`);
    evidenceBits.push(`${fmtDurShort(elapsedMs)} after entry`);
    if (postDrawdownScare && maeR != null) {
      evidenceBits.push(`after a ${maeR}R drawdown`);
    } else if (hasPlannedLevel) {
      evidenceBits.push(p.liquiditySweep ? "at liquidity sweep" : "at planned key level");
    }
    const evidence = evidenceBits.join(", ");

    // 1. Planned / Target partial: >= 2R or at a pre-planned/key level
    if (hasPlannedLevel || (r != null && r >= c.plannedPartialMinR)) {
      return { classification: "PLANNED", classificationLabel: "Planned Partial", evidence };
    }

    // 2. Fear partial:
    //    - below ~1R
    //    - taken within seconds of entry (<30s) below 1.5R
    //    - taken right after a drawdown scare while still near entry (<1.2R)
    //    - closing most of the position early (>=60%) below 1.5R
    const isBelow1R = r != null && r < c.fearPartialMaxR;
    const isTooFast = elapsedMs < c.fearQuickWindowMs && (r == null || r < 1.5);
    const isPostDdScare = postDrawdownScare && (r == null || r < 1.2);
    const isMajorityEarly = pctClosed >= c.fearMajorityClosePct && (r == null || r < 1.5);
    const isEarlyPctNoR = r == null && p.progressTowardTpPct != null && p.progressTowardTpPct < 25;

    if (isBelow1R || isTooFast || isPostDdScare || isMajorityEarly || isEarlyPctNoR) {
      return { classification: "FEAR", classificationLabel: "Fear Partial", evidence };
    }

    // 3. Neutral partial: between 1R and 2R (or moderate progress without fear triggers)
    return { classification: "NEUTRAL", classificationLabel: "Neutral Partial", evidence };
  }

  function inferExitReason(trade, exitPrice, explicitReason) {
    if (explicitReason) return explicitReason;
    const sign = directionSign(trade.side);
    const tol = Math.max(Math.min(Math.abs(exitPrice) * 0.0001, 2.0), 1e-4);
    if (trade.currentSl != null) {
      if ((exitPrice - trade.currentSl) * sign <= tol) {
        return EXIT_REASONS.SL;
      }
    }
    if (trade.currentTp != null) {
      if ((exitPrice - trade.currentTp) * sign >= -tol) {
        return EXIT_REASONS.TP;
      }
    }
    return EXIT_REASONS.MANUAL;
  }

  function createTradeBuilder(initialState, customConfig) {
    const cfg = Object.assign({}, DEFAULT_ANALYSIS_CONFIG, customConfig || {});
    /** @type {Map<string, any>} */
    const openTrades = new Map();
    /** @type {string[]} */
    let seenEventIds = [];
    /** @type {Set<string>} */
    let seenEventSet = new Set();
    /** @type {Map<string, number>} */
    const recentSemanticEvents = new Map();
    /** @type {Map<string, number>} */
    const lastPrices = new Map();
    /**
     * Pending coalesced drags keyed by `${tradeKey}:${kind}:${orderId || "default"}`
     * @type {Map<string, {dragKey:string, tradeKey:string, kind:"SL"|"TP"|"ENTRY", orderId:string|null, fromPrice:number, lastPrice:number, dragStartTime:number, lastTsMs:number, rawStepCount:number, marketPrice:number|null, lastEv:any}>}
     */
    const pendingDrags = new Map();
    /** @type {Array<any>} */
    const committedPendingOrderDrags = [];

    function markSeen(id) {
      if (!id) return;
      seenEventSet.add(id);
      seenEventIds.push(id);
      if (seenEventIds.length > MAX_SEEN_IDS) {
        const drop = seenEventIds.shift();
        if (drop) seenEventSet.delete(drop);
      }
    }

    function jitterToleranceFor(symbol, tickSize) {
      const tick = tickSize || tickSizeForSymbol(symbol);
      // Ignore sub-tick jitter (< 0.45 * tick); a genuine 1-tick move always passes
      return Math.max(tick * 0.45, EPS);
    }

    function semanticSignature(ev) {
      if (!ev || ev.type === EVENT_TYPES.PRICE_TICK) return null;
      // Do NOT collapse distinct drag steps into multi-tab duplicates — DragCoalescer handles modify bursts
      if (
        ev.type === EVENT_TYPES.SL_MODIFIED ||
        ev.type === EVENT_TYPES.TP_MODIFIED ||
        ev.type === EVENT_TYPES.ENTRY_MODIFIED
      ) {
        return null;
      }
      if (ev.executionId) return `${ev.platform}:exec:${ev.executionId}`;
      if (
        ev.orderId &&
        (ev.type === EVENT_TYPES.POSITION_OPENED ||
          ev.type === EVENT_TYPES.ORDER_OPENED ||
          ev.type === EVENT_TYPES.SCALE_IN ||
          ev.type === EVENT_TYPES.PARTIAL_CLOSE ||
          ev.type === EVENT_TYPES.POSITION_CLOSED)
      ) {
        return `${ev.platform}:${ev.type}:ord:${ev.orderId}:${ev.qty ?? ""}:${ev.price ?? ""}`;
      }
      if (ev.orderId && (ev.type === EVENT_TYPES.SL_SET || ev.type === EVENT_TYPES.TP_SET)) {
        return `${ev.platform}:${ev.type}:ord:${ev.orderId}:${ev.newPrice ?? ev.price ?? ""}`;
      }
      if (ev.positionId && ev.type === EVENT_TYPES.POSITION_OPENED) {
        return `${ev.platform}:pos_open:${ev.positionId}`;
      }
      if (ev.type === EVENT_TYPES.COMMISSION) {
        return `${ev.platform}:comm:${ev.symbol}:${ev.fees}:${ev.orderId || ""}:${Math.floor(ev.tsMs / 2000)}`;
      }
      return `${ev.platform}:${ev.type}:${ev.symbol}:${ev.side || ""}:${ev.qty ?? ""}:${ev.newPrice ?? ev.price ?? ""}`;
    }

    function isMultiTabDuplicate(ev) {
      if (!ev || ev.type === EVENT_TYPES.PRICE_TICK) return false;
      if (seenEventSet.has(ev.eventId)) return true;
      const sig = semanticSignature(ev);
      if (!sig) return false;
      const prevTs = recentSemanticEvents.get(sig);
      if (prevTs != null && Math.abs(ev.tsMs - prevTs) <= MULTI_TAB_DEDUPE_WINDOW_MS) {
        return true;
      }
      recentSemanticEvents.set(sig, ev.tsMs);
      if (recentSemanticEvents.size > 400) {
        const cutoff = ev.tsMs - 30_000;
        for (const [k, t] of recentSemanticEvents.entries()) {
          if (t < cutoff) recentSemanticEvents.delete(k);
        }
      }
      return false;
    }

    function appendPricePathPoint(trade, price, tsMs, force) {
      if (price == null || !Number.isFinite(price)) return;
      if (!Array.isArray(trade.pricePath)) trade.pricePath = [];
      const last = trade.pricePath.length ? trade.pricePath[trade.pricePath.length - 1] : null;
      if (!force && last && tsMs - last.t < PRICE_PATH_MIN_INTERVAL_MS) {
        return;
      }
      if (last && last.p === price && tsMs - last.t < 5000 && !force) {
        return;
      }
      trade.pricePath.push({ t: tsMs, p: round4(price) });
      if (trade.pricePath.length > MAX_PRICE_PATH_POINTS) {
        const thinned = [trade.pricePath[0]];
        for (let i = 1; i < trade.pricePath.length - 1; i += 2) {
          thinned.push(trade.pricePath[i]);
        }
        thinned.push(trade.pricePath[trade.pricePath.length - 1]);
        trade.pricePath = thinned;
      }
    }

    function accumulateTimeInState(trade, nextTsMs) {
      if (trade.lastStateTsMs == null) {
        trade.lastStateTsMs = nextTsMs;
        return;
      }
      const dt = Math.max(0, nextTsMs - trade.lastStateTsMs);
      if (dt <= 0) return;
      const prevPrice = trade.lastMarketPrice != null ? trade.lastMarketPrice : trade.averageEntry;
      const sign = directionSign(trade.side);
      const pts = (prevPrice - trade.averageEntry) * sign;
      if (pts > EPS) {
        trade.timeInProfitMs = (trade.timeInProfitMs || 0) + dt;
      } else if (pts < -EPS) {
        trade.timeInDrawdownMs = (trade.timeInDrawdownMs || 0) + dt;
      } else {
        trade.timeAtFlatMs = (trade.timeAtFlatMs || 0) + dt;
      }
      trade.lastStateTsMs = nextTsMs;
    }

    function computeLiveMetrics(trade) {
      const price = trade.lastMarketPrice != null ? trade.lastMarketPrice : trade.averageEntry;
      const sign = directionSign(trade.side);
      const unrealizedPoints = round4((price - trade.averageEntry) * sign);
      const unrealizedPnl = round2(unrealizedPoints * trade.remainingQuantity * trade.pointValue);
      const partialsPnl = round2((trade.partials || []).reduce((s, p) => s + (p.pnl || 0), 0));
      const totalOpenNet = round2(unrealizedPnl + partialsPnl - (trade.fees || 0));
      const liveR =
        trade.initialRiskMoney != null && trade.initialRiskMoney > EPS
          ? round2(totalOpenNet / trade.initialRiskMoney)
          : trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
            ? round2(unrealizedPoints / trade.initialRiskPoints)
            : null;
      const rawTp = trade.currentTp != null ? trade.currentTp : trade.initialTp;
      const rawSl = trade.currentSl != null ? trade.currentSl : trade.initialSl;
      const targetTp = sanitizePrice(rawTp, trade.averageEntry);
      const targetSl = sanitizePrice(rawSl, trade.averageEntry);
      const hasTp = targetTp != null;
      const progressTowardTpPct = hasTp
        ? computeProgressTowardTpPct(trade.side, trade.averageEntry, targetTp, price)
        : null;
      const slToTpBarPct = hasTp
        ? computeSlToTpBarPct(trade.side, targetSl, targetTp, price)
        : null;

      trade.live = {
        price,
        unrealizedPoints,
        unrealizedPnl,
        totalOpenNet,
        liveR,
        hasTp,
        progressTowardTpPct,
        slToTpBarPct,
        mfePoints: trade.mfePoints,
        mfeMoney: trade.mfeMoney,
        maePoints: trade.maePoints,
        maeMoney: trade.maeMoney,
        adjusting: trade.adjusting || null,
        updatedAt: Date.now(),
      };
    }

    function updateExcursions(trade, price, tsMs, forcePath) {
      if (price == null || !Number.isFinite(price)) return;
      const now = tsMs || Date.now();
      accumulateTimeInState(trade, now);
      trade.lastMarketPrice = price;
      const sign = directionSign(trade.side);
      const pts = (price - trade.averageEntry) * sign;
      if (pts > trade.mfePoints) {
        trade.mfePoints = round4(pts);
        trade.maxFavorablePrice = price;
        trade.mfeMoney = round2(pts * trade.remainingQuantity * trade.pointValue);
        trade.mfeTimeMs = now;
      }
      if (pts < 0 && Math.abs(pts) > trade.maePoints) {
        trade.maePoints = round4(Math.abs(pts));
        trade.maxAdversePrice = price;
        trade.maeMoney = round2(Math.abs(pts) * trade.remainingQuantity * trade.pointValue);
        trade.maeTimeMs = now;
      }
      appendPricePathPoint(trade, price, now, Boolean(forcePath));
      computeLiveMetrics(trade);
    }

    function updateMaxRisk(trade) {
      if (!trade || trade.currentSl == null || trade.remainingQuantity <= EPS) return;
      const sign = directionSign(trade.side);
      const pts = (trade.averageEntry - trade.currentSl) * sign;
      if (pts > EPS) {
        const riskNow = round2(pts * trade.remainingQuantity * trade.pointValue);
        if (trade.maxRiskMoney == null || riskNow > trade.maxRiskMoney) {
          trade.maxRiskMoney = riskNow;
        }
      }
    }

    function recomputeRiskPlan(trade) {
      const sign = directionSign(trade.side);
      if (trade.initialSl != null && trade.initialEntryPrice != null) {
        const riskPts = (trade.initialEntryPrice - trade.initialSl) * sign;
        if (riskPts > 0) {
          trade.initialRiskPoints = round4(riskPts);
          trade.initialRiskMoney = round2(riskPts * trade.initialQuantity * trade.pointValue);
          if (trade.maxRiskMoney == null || trade.initialRiskMoney > trade.maxRiskMoney) {
            trade.maxRiskMoney = trade.initialRiskMoney;
          }
        }
      }
      updateMaxRisk(trade);
      if (
        trade.initialTp != null &&
        trade.initialEntryPrice != null &&
        trade.initialRiskPoints != null &&
        trade.initialRiskPoints > 0
      ) {
        const rewardPts = (trade.initialTp - trade.initialEntryPrice) * sign;
        if (rewardPts > 0) {
          trade.plannedRR = round2(rewardPts / trade.initialRiskPoints);
        }
      }
    }

    function openNewTrade(ev, overrideQty) {
      const qty = overrideQty != null ? overrideQty : ev.qty;
      if (qty == null || qty <= 0 || ev.price == null || !ev.side || !ev.symbol) {
        return null;
      }
      const key = tradeKey(ev.platform, ev.symbol);
      const id = makeTradeId(ev.platform, ev.symbol, ev.tsMs);
      const initPrice = ev.marketPrice != null ? ev.marketPrice : ev.price;
      const cleanSl = sanitizePrice(ev.sl, ev.price);
      const cleanTp = sanitizePrice(ev.tp, ev.price);
      const tickSize = ev.tickSize || tickSizeForSymbol(ev.symbol);

      const trade = {
        id,
        key,
        platform: ev.platform,
        symbol: ev.symbol,
        rawSymbol: ev.rawSymbol || ev.symbol,
        side: ev.side,
        pointValue: ev.pointValue || 1,
        tickSize,
        positionId: ev.positionId || null,
        orderIds: ev.orderId ? [ev.orderId] : [],
        status: "open",

        initialEntryPrice: ev.price,
        initialQuantity: qty,
        averageEntry: ev.price,
        totalQuantity: qty,
        remainingQuantity: qty,
        totalEntryCost: ev.price * qty,
        entries: [
          {
            price: ev.price,
            qty,
            tsMs: ev.tsMs,
            tsUtc: ev.tsUtc,
            tsLocal: ev.tsLocal,
            isInitial: true,
            orderId: ev.orderId || null,
          },
        ],
        entryTimeMs: ev.tsMs,
        entryTimeUtc: ev.tsUtc,
        entryTimeLocal: ev.tsLocal,
        entryNyDate: ev.nyDate,
        entryNyTime: ev.nyTime,

        initialSl: cleanSl,
        initialTp: cleanTp,
        initialSlAddedAtMs: null,
        initialTpAddedAtMs: null,
        currentSl: cleanSl,
        currentTp: cleanTp,
        initialRiskPoints: null,
        initialRiskMoney: null,
        maxRiskMoney: null,
        plannedRR: null,
        plannedDurationMs: ev.plannedDurationMs || null,

        slModifications: [],
        tpModifications: [],
        partials: [],
        scaleIns: [],
        addedToPosition: false,
        addedToPositionLabel: null,
        actionTimestampsMs: [],
        adjusting: null,

        lastMarketPrice: initPrice,
        lastStateTsMs: ev.tsMs,
        timeInProfitMs: 0,
        timeInDrawdownMs: 0,
        timeAtFlatMs: 0,
        maxFavorablePrice: ev.price,
        maxAdversePrice: ev.price,
        mfePoints: 0,
        mfeMoney: 0,
        mfeTimeMs: null,
        maePoints: 0,
        maeMoney: 0,
        maeTimeMs: null,
        fees: ev.fees || 0,
        pricePath: [{ t: ev.tsMs, p: round4(ev.price) }],
        live: null,

        events: [ev],
      };

      recomputeRiskPlan(trade);
      computeLiveMetrics(trade);
      openTrades.set(key, trade);
      lastPrices.set(key, trade.lastMarketPrice);
      return trade;
    }

    function computeExcursionRSoFar(trade) {
      if (trade.initialRiskPoints == null || trade.initialRiskPoints <= EPS) {
        return { bestRSoFar: null, worstRSoFar: null };
      }
      return {
        bestRSoFar: round2((trade.mfePoints || 0) / trade.initialRiskPoints),
        worstRSoFar: round2(-Math.abs(trade.maePoints || 0) / trade.initialRiskPoints),
      };
    }

    function timeSinceLastAction(trade, tsMs) {
      const prevTs =
        trade.actionTimestampsMs.length > 0
          ? trade.actionTimestampsMs[trade.actionTimestampsMs.length - 1]
          : trade.entryTimeMs;
      return Math.max(0, tsMs - prevTs);
    }

    function applyScaleIn(trade, ev) {
      if (ev.qty == null || ev.qty <= 0 || ev.price == null) return;
      const sign = directionSign(trade.side);
      const marketPrice = ev.marketPrice != null ? ev.marketPrice : ev.price;
      updateExcursions(trade, marketPrice, ev.tsMs, true);
      const unrealizedPointsAtAdd = round4((marketPrice - trade.averageEntry) * sign);
      const rAtTime =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
          ? round2(unrealizedPointsAtAdd / trade.initialRiskPoints)
          : null;
      const { bestRSoFar, worstRSoFar } = computeExcursionRSoFar(trade);
      const timeSinceLastActionMs = timeSinceLastAction(trade, ev.tsMs);
      const inProfitAtAdd = unrealizedPointsAtAdd > EPS;
      const beTolerance = Math.max(trade.tickSize || 0.01, Math.abs(trade.averageEntry) * 1e-5);
      const slAtOrBeyondBeAtAdd =
        trade.currentSl != null ? (trade.currentSl - trade.averageEntry) * sign >= -beTolerance : false;

      const sizeBefore = trade.remainingQuantity;
      trade.totalEntryCost += ev.price * ev.qty;
      trade.totalQuantity = round6(trade.totalQuantity + ev.qty);
      trade.remainingQuantity = round6(trade.remainingQuantity + ev.qty);
      trade.averageEntry = round6(trade.totalEntryCost / trade.totalQuantity);
      trade.fees = round2(trade.fees + (ev.fees || 0));
      if (ev.orderId && !trade.orderIds.includes(ev.orderId)) trade.orderIds.push(ev.orderId);

      trade.entries.push({
        price: ev.price,
        qty: ev.qty,
        tsMs: ev.tsMs,
        tsUtc: ev.tsUtc,
        tsLocal: ev.tsLocal,
        isInitial: false,
        orderId: ev.orderId || null,
      });

      trade.scaleIns.push({
        scaleInNumber: trade.scaleIns.length + 1,
        price: ev.price,
        qty: ev.qty,
        sizeBefore,
        sizeLeft: trade.remainingQuantity,
        tsMs: ev.tsMs,
        tsUtc: ev.tsUtc,
        tsLocal: ev.tsLocal,
        avgEntryAfter: trade.averageEntry,
        marketPrice,
        unrealizedPointsAtAdd,
        rAtTime,
        bestRSoFar,
        worstRSoFar,
        inProfitAtAdd,
        classification: inProfitAtAdd ? "CONVICTION" : "AVERAGING_RISK",
        classificationLabel: inProfitAtAdd ? "Conviction Add" : "Averaging Risk",
        slAtOrBeyondBeAtAdd,
        timeSinceEntryMs: Math.max(0, ev.tsMs - trade.entryTimeMs),
        timeSinceLastActionMs,
      });

      trade.addedToPosition = true;
      trade.addedToPositionLabel = "added to position";
      trade.actionTimestampsMs.push(ev.tsMs);
      trade.events.push(ev);
      updateMaxRisk(trade);
      computeLiveMetrics(trade);
    }

    function applyPartialClose(trade, ev, overrideQty) {
      const rawQty = overrideQty != null ? overrideQty : ev.qty;
      if (rawQty == null || rawQty <= 0 || ev.price == null) return null;

      if (rawQty >= trade.remainingQuantity - EPS) {
        return finalizeTrade(trade, ev);
      }

      updateExcursions(trade, ev.price, ev.tsMs, true);
      const closedQty = round6(rawQty);
      const sizeBefore = trade.remainingQuantity;
      const sign = directionSign(trade.side);
      const pts = round4((ev.price - trade.averageEntry) * sign);
      const computedPnl = round2(pts * closedQty * trade.pointValue);
      const pnl = ev.realizedPnl != null ? round2(ev.realizedPnl) : computedPnl;
      const targetTp = sanitizePrice(trade.currentTp != null ? trade.currentTp : trade.initialTp, trade.averageEntry);
      const progressTowardTpPct = targetTp != null
        ? computeProgressTowardTpPct(trade.side, trade.averageEntry, targetTp, ev.price)
        : null;
      const rAtTime =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
          ? round2(pts / trade.initialRiskPoints)
          : null;
      const { bestRSoFar, worstRSoFar } = computeExcursionRSoFar(trade);
      const timeSinceLastActionMs = timeSinceLastAction(trade, ev.tsMs);
      const pctOfPositionClosed =
        trade.totalQuantity > EPS ? round2((closedQty / trade.totalQuantity) * 100) : 0;
      const partialNumber = trade.partials.length + 1;

      trade.remainingQuantity = round6(Math.max(0, trade.remainingQuantity - closedQty));
      trade.fees = round2(trade.fees + (ev.fees || 0));
      if (ev.orderId && !trade.orderIds.includes(ev.orderId)) trade.orderIds.push(ev.orderId);

      const partialRecord = {
        partialNumber,
        label: `Partial ${partialNumber}`,
        price: ev.price,
        level: ev.price,
        qty: closedQty,
        sizeBefore,
        sizeLeft: trade.remainingQuantity,
        tsMs: ev.tsMs,
        tsUtc: ev.tsUtc,
        tsLocal: ev.tsLocal,
        points: pts,
        pnl,
        lockedPnl: pnl,
        rAtTime,
        bestRSoFar,
        worstRSoFar,
        pctOfPositionClosed,
        fees: ev.fees || 0,
        atKeyLevel: Boolean(ev.atKeyLevel),
        liquiditySweep: Boolean(ev.liquiditySweep),
        plannedLevel: Boolean(ev.plannedLevel),
        progressTowardTpPct,
        timeSinceEntryMs: Math.max(0, ev.tsMs - trade.entryTimeMs),
        timeSinceLastActionMs,
      };

      const cls = classifyPartial(partialRecord, trade, cfg);
      partialRecord.classification = cls.classification;
      partialRecord.classificationLabel = cls.classificationLabel;
      partialRecord.classificationEvidence = cls.evidence;

      trade.partials.push(partialRecord);
      trade.actionTimestampsMs.push(ev.tsMs);
      trade.events.push(ev);
      computeLiveMetrics(trade);
      return null;
    }

    /**
     * Commit a single coalesced SL modification onto a trade.
     */
    function commitSlModification(trade, drag) {
      const ev = drag.lastEv;
      const fromPrice = drag.fromPrice;
      const toPrice = drag.lastPrice;
      const commitTime = drag.lastTsMs;
      const dragStartTime = drag.dragStartTime;
      const dragDuration = Math.max(0, commitTime - dragStartTime);
      const rawStepCount = drag.rawStepCount;
      const jitTol = jitterToleranceFor(trade.symbol, trade.tickSize);

      // Dragged out and back to start price, or already committed to this price -> record NOTHING
      if (fromPrice != null && Math.abs(toPrice - fromPrice) <= jitTol) {
        return null;
      }
      if (trade.currentSl != null && Math.abs(toPrice - trade.currentSl) <= jitTol) {
        return null;
      }

      if (trade.initialSl == null) {
        trade.initialSl = fromPrice != null ? fromPrice : toPrice;
        recomputeRiskPlan(trade);
      }

      const marketPrice =
        drag.marketPrice != null
          ? drag.marketPrice
          : lastPrices.get(trade.key) != null
            ? lastPrices.get(trade.key)
            : trade.lastMarketPrice;

      updateExcursions(trade, marketPrice, commitTime, true);

      const sign = directionSign(trade.side);
      const cls = classifySlPosition(trade.side, trade.averageEntry, fromPrice, toPrice, {
        tickSize: trade.tickSize,
        fees: trade.fees,
        qty: trade.remainingQuantity,
        pointValue: trade.pointValue,
        initialRiskPoints: trade.initialRiskPoints,
      });

      const targetTp = sanitizePrice(trade.currentTp != null ? trade.currentTp : trade.initialTp, trade.averageEntry);
      const hasTpAtMove = targetTp != null;
      const progressTowardTpPct = hasTpAtMove
        ? computeProgressTowardTpPct(trade.side, trade.averageEntry, targetTp, marketPrice)
        : null;
      const rProgressAtMove =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS && marketPrice != null
          ? round2(((marketPrice - trade.averageEntry) * sign) / trade.initialRiskPoints)
          : null;

      const distSignedPts = fromPrice != null ? round4((toPrice - fromPrice) * sign) : 0;
      const distancePoints = fromPrice != null ? round4(Math.abs(toPrice - fromPrice)) : 0;
      const distanceDollars = round2(distancePoints * trade.remainingQuantity * trade.pointValue);
      const distanceR =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
          ? round2(distancePoints / trade.initialRiskPoints)
          : null;

      const prevMod = trade.slModifications.length > 0 ? trade.slModifications[trade.slModifications.length - 1] : null;
      const timeGapSincePrevMs = prevMod ? Math.max(0, commitTime - prevMod.tsMs) : null;
      const timeSinceLastActionMs = timeSinceLastAction(trade, commitTime);
      const { bestRSoFar, worstRSoFar } = computeExcursionRSoFar(trade);
      const tsInfo = EventModel.makeTimestamps(commitTime);

      const modRecord = {
        oldPrice: fromPrice,
        newPrice: toPrice,
        fromPrice,
        toPrice,
        commitTime,
        tsMs: commitTime,
        tsUtc: tsInfo.tsUtc,
        tsLocal: tsInfo.tsLocal,
        dragStartTime,
        dragDuration,
        rawStepCount,
        orderId: drag.orderId || null,
        marketPrice,
        trailed: cls.trailed,
        widened: cls.widened,
        positionRelativeToEntry: cls.positionRelativeToEntry,
        positionBand: cls.positionBand,
        actionLabel: cls.actionLabel,
        lockedPoints: cls.lockedPoints,
        lockedR: cls.lockedR,
        lockedDollars: cls.lockedDollars,
        distancePoints,
        distanceSignedPoints: distSignedPts,
        distanceDollars,
        distanceR,
        rProgressAtMove,
        bestRSoFar,
        worstRSoFar,
        sizeLeft: trade.remainingQuantity,
        hasTpAtMove,
        progressTowardTpPct,
        timeSinceEntryMs: Math.max(0, commitTime - trade.entryTimeMs),
        timeGapSincePrevMs,
        timeSinceLastActionMs,
      };

      trade.slModifications.push(modRecord);
      trade.currentSl = toPrice;
      updateMaxRisk(trade);
      trade.actionTimestampsMs.push(commitTime);

      // Push ONE clean coalesced event into the trade timeline (never intermediate steps)
      const coalescedEv = Object.assign({}, ev, {
        type: EVENT_TYPES.SL_MODIFIED,
        oldPrice: fromPrice,
        newPrice: toPrice,
        fromPrice,
        toPrice,
        price: toPrice,
        commitTime,
        dragStartTime,
        dragDuration,
        rawStepCount,
        tsMs: commitTime,
        tsUtc: tsInfo.tsUtc,
        tsLocal: tsInfo.tsLocal,
      });
      trade.events.push(coalescedEv);
      computeLiveMetrics(trade);
      return modRecord;
    }

    /**
     * Commit a single coalesced TP modification onto a trade.
     */
    function commitTpModification(trade, drag) {
      const ev = drag.lastEv;
      const fromPrice = drag.fromPrice;
      const toPrice = drag.lastPrice;
      const commitTime = drag.lastTsMs;
      const dragStartTime = drag.dragStartTime;
      const dragDuration = Math.max(0, commitTime - dragStartTime);
      const rawStepCount = drag.rawStepCount;
      const jitTol = jitterToleranceFor(trade.symbol, trade.tickSize);

      if (fromPrice != null && Math.abs(toPrice - fromPrice) <= jitTol) {
        return null;
      }
      if (trade.currentTp != null && Math.abs(toPrice - trade.currentTp) <= jitTol) {
        return null;
      }

      if (trade.initialTp == null) {
        trade.initialTp = fromPrice != null ? fromPrice : toPrice;
        recomputeRiskPlan(trade);
      }

      const marketPrice =
        drag.marketPrice != null
          ? drag.marketPrice
          : lastPrices.get(trade.key) != null
            ? lastPrices.get(trade.key)
            : trade.lastMarketPrice;
      updateExcursions(trade, marketPrice, commitTime, true);

      const sign = directionSign(trade.side);
      const distSignedPts = fromPrice != null ? round4((toPrice - fromPrice) * sign) : 0;
      const distancePoints = fromPrice != null ? round4(Math.abs(toPrice - fromPrice)) : 0;
      const distanceR =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
          ? round2(distancePoints / trade.initialRiskPoints)
          : null;
      const rProgressAtMove =
        trade.initialRiskPoints != null && trade.initialRiskPoints > EPS && marketPrice != null
          ? round2(((marketPrice - trade.averageEntry) * sign) / trade.initialRiskPoints)
          : null;
      const { bestRSoFar, worstRSoFar } = computeExcursionRSoFar(trade);
      const prevMod = trade.tpModifications.length > 0 ? trade.tpModifications[trade.tpModifications.length - 1] : null;
      const timeGapSincePrevMs = prevMod ? Math.max(0, commitTime - prevMod.tsMs) : null;
      const timeSinceLastActionMs = timeSinceLastAction(trade, commitTime);
      const tsInfo = EventModel.makeTimestamps(commitTime);

      const modRecord = {
        oldPrice: fromPrice,
        newPrice: toPrice,
        fromPrice,
        toPrice,
        commitTime,
        tsMs: commitTime,
        tsUtc: tsInfo.tsUtc,
        tsLocal: tsInfo.tsLocal,
        dragStartTime,
        dragDuration,
        rawStepCount,
        orderId: drag.orderId || null,
        marketPrice,
        distancePoints,
        distanceSignedPoints: distSignedPts,
        distanceR,
        rProgressAtMove,
        bestRSoFar,
        worstRSoFar,
        sizeLeft: trade.remainingQuantity,
        timeSinceEntryMs: Math.max(0, commitTime - trade.entryTimeMs),
        timeGapSincePrevMs,
        timeSinceLastActionMs,
      };

      trade.tpModifications.push(modRecord);
      trade.currentTp = toPrice;
      trade.actionTimestampsMs.push(commitTime);

      const coalescedEv = Object.assign({}, ev, {
        type: EVENT_TYPES.TP_MODIFIED,
        oldPrice: fromPrice,
        newPrice: toPrice,
        fromPrice,
        toPrice,
        price: toPrice,
        commitTime,
        dragStartTime,
        dragDuration,
        rawStepCount,
        tsMs: commitTime,
        tsUtc: tsInfo.tsUtc,
        tsLocal: tsInfo.tsLocal,
      });
      trade.events.push(coalescedEv);
      computeLiveMetrics(trade);
      return modRecord;
    }

    function refreshTradeAdjustingState(trade) {
      if (!trade) return;
      let active = null;
      for (const drag of pendingDrags.values()) {
        if (drag.tradeKey === trade.key) {
          active = {
            kind: drag.kind,
            orderId: drag.orderId,
            fromPrice: drag.fromPrice,
            previewPrice: drag.lastPrice,
            startedAt: drag.dragStartTime,
            lastTsMs: drag.lastTsMs,
            rawStepCount: drag.rawStepCount,
          };
          break;
        }
      }
      trade.adjusting = active;
      computeLiveMetrics(trade);
    }

    /**
     * Flush pending drags whose quiet window (>= dragDebounceMs) has elapsed,
     * or all drags when force === true (e.g. on position close or broker final ACK).
     */
    function flushPendingDrags(nowMs, opts) {
      const now = nowMs != null ? nowMs : Date.now();
      const force = Boolean(opts && opts.force);
      const filterTradeKey = opts && opts.tradeKey ? opts.tradeKey : null;
      const filterDragKey = opts && opts.dragKey ? opts.dragKey : null;
      const committed = [];

      for (const [dKey, drag] of Array.from(pendingDrags.entries())) {
        if (filterTradeKey && drag.tradeKey !== filterTradeKey) continue;
        if (filterDragKey && dKey !== filterDragKey) continue;
        if (!force && now - drag.lastTsMs < cfg.dragDebounceMs) continue;

        pendingDrags.delete(dKey);
        if (drag.kind === "ENTRY") {
          const jitTol = jitterToleranceFor(drag.lastEv && drag.lastEv.symbol, drag.lastEv && drag.lastEv.tickSize);
          if (drag.fromPrice == null || Math.abs(drag.lastPrice - drag.fromPrice) > jitTol) {
            const entryMod = {
              kind: "ENTRY",
              orderId: drag.orderId,
              symbol: drag.lastEv && drag.lastEv.symbol,
              fromPrice: drag.fromPrice,
              toPrice: drag.lastPrice,
              commitTime: drag.lastTsMs,
              dragStartTime: drag.dragStartTime,
              dragDuration: Math.max(0, drag.lastTsMs - drag.dragStartTime),
              rawStepCount: drag.rawStepCount,
            };
            committedPendingOrderDrags.push(entryMod);
            if (committedPendingOrderDrags.length > 50) committedPendingOrderDrags.shift();
            committed.push(entryMod);
          }
          continue;
        }

        const trade = openTrades.get(drag.tradeKey);
        if (!trade) continue;
        let rec = null;
        if (drag.kind === "SL") rec = commitSlModification(trade, drag);
        else if (drag.kind === "TP") rec = commitTpModification(trade, drag);
        refreshTradeAdjustingState(trade);
        if (rec) committed.push({ kind: drag.kind, tradeKey: drag.tradeKey, record: rec });
      }

      return committed;
    }

    /**
     * Queue or coalesce an SL/TP/ENTRY modification burst.
     * Returns { queued, ignored, intermediateStep, committed }
     */
    function enqueueBracketDrag(kind, trade, ev) {
      const refPx = trade ? trade.averageEntry : ev.price;
      const newPrice = sanitizePrice(ev.newPrice != null ? ev.newPrice : ev.price, refPx);
      if (newPrice == null) return { ignored: true, reason: "implausible_price" };

      const tKey = trade ? trade.key : tradeKey(ev.platform, ev.symbol);
      // Key SL/TP drags per trade+kind so positions (orderId:null) and orders (orderId:'...') coalesce as ONE gesture
      const dKey = kind === "ENTRY" ? `${tKey}:${kind}:${ev.orderId || "default"}` : `${tKey}:${kind}`;
      const jitTol = jitterToleranceFor(ev.symbol, trade ? trade.tickSize : ev.tickSize);
      const existing = pendingDrags.get(dKey);

      if (existing) {
        if (ev.orderId && !existing.orderId) existing.orderId = ev.orderId;
        // If gap since last step already exceeded debounce window, commit prior drag first
        if (ev.tsMs - existing.lastTsMs >= cfg.dragDebounceMs) {
          flushPendingDrags(ev.tsMs, { force: true, dragKey: dKey });
        } else {
          // Sub-tick jitter or duplicate price (e.g. broker orders+positions echo) within same drag
          if (Math.abs(newPrice - existing.lastPrice) <= jitTol) {
            if (ev.brokerAck) {
              const committed = flushPendingDrags(ev.tsMs, { force: true, dragKey: dKey });
              return { queued: false, committed };
            }
            return { ignored: true, reason: "sub_tick_jitter" };
          }
          existing.lastPrice = newPrice;
          existing.lastTsMs = ev.tsMs;
          existing.rawStepCount += 1;
          if (ev.marketPrice != null) existing.marketPrice = ev.marketPrice;
          existing.lastEv = ev;
          if (trade) refreshTradeAdjustingState(trade);
          const stepInfo = {
            kind,
            orderId: existing.orderId,
            symbol: ev.symbol,
            fromPrice: existing.fromPrice,
            stepPrice: newPrice,
            rawStepCount: existing.rawStepCount,
            tsMs: ev.tsMs,
          };
          if (ev.brokerAck) {
            const committed = flushPendingDrags(ev.tsMs, { force: true, dragKey: dKey });
            return { queued: false, intermediateStep: stepInfo, committed };
          }
          return { queued: true, intermediateStep: stepInfo };
        }
      }

      // Starting a new drag gesture
      const committedBase =
        kind === "SL"
          ? trade
            ? trade.currentSl
            : ev.oldPrice
          : kind === "TP"
            ? trade
              ? trade.currentTp
              : ev.oldPrice
            : ev.oldPrice;
      const fromPrice = committedBase != null ? committedBase : ev.oldPrice;

      // Ignore no-op modify (same price as already committed)
      if (fromPrice != null && Math.abs(newPrice - fromPrice) <= jitTol) {
        return { ignored: true, reason: "no_op_same_price" };
      }

      // Suppress stale snapshot echo reverting to the just-replaced SL/TP within STALE_REVERT_WINDOW_MS
      if (trade && (kind === "SL" || kind === "TP") && !ev.explicitModify) {
        const mods = kind === "SL" ? trade.slModifications : trade.tpModifications;
        const prevMod = mods && mods.length > 0 ? mods[mods.length - 1] : null;
        if (
          prevMod &&
          !prevMod.cancelled &&
          prevMod.fromPrice != null &&
          Math.abs(newPrice - prevMod.fromPrice) <= jitTol &&
          Math.abs(ev.tsMs - (prevMod.commitTime || prevMod.tsMs || 0)) <= STALE_REVERT_WINDOW_MS
        ) {
          return { ignored: true, reason: "stale_revert_echo" };
        }
      }

      const drag = {
        dragKey: dKey,
        tradeKey: tKey,
        kind,
        orderId: ev.orderId || null,
        fromPrice,
        lastPrice: newPrice,
        dragStartTime: ev.tsMs,
        lastTsMs: ev.tsMs,
        rawStepCount: 1,
        marketPrice: ev.marketPrice != null ? ev.marketPrice : trade ? trade.lastMarketPrice : null,
        lastEv: ev,
      };
      pendingDrags.set(dKey, drag);
      if (trade) refreshTradeAdjustingState(trade);

      const stepInfo = {
        kind,
        orderId: drag.orderId,
        symbol: ev.symbol,
        fromPrice: drag.fromPrice,
        stepPrice: newPrice,
        rawStepCount: 1,
        tsMs: ev.tsMs,
      };

      if (ev.brokerAck) {
        const committed = flushPendingDrags(ev.tsMs, { force: true, dragKey: dKey });
        return { queued: false, intermediateStep: stepInfo, committed };
      }

      return { queued: true, intermediateStep: stepInfo };
    }

    function applySlUpdate(trade, ev) {
      if (ev.type === EVENT_TYPES.SL_CANCELLED) {
        // Flush any in-flight SL drag before cancelling
        flushPendingDrags(ev.tsMs, { force: true, tradeKey: trade.key });
        if (trade.currentSl == null) return { ignored: true };
        const oldPrice = trade.currentSl;
        const prevMod = trade.slModifications.length > 0 ? trade.slModifications[trade.slModifications.length - 1] : null;
        trade.slModifications.push({
          oldPrice,
          newPrice: null,
          fromPrice: oldPrice,
          toPrice: null,
          commitTime: ev.tsMs,
          cancelled: true,
          tsMs: ev.tsMs,
          tsUtc: ev.tsUtc,
          tsLocal: ev.tsLocal,
          marketPrice: ev.marketPrice ?? trade.lastMarketPrice,
          trailed: false,
          widened: true,
          positionRelativeToEntry: "cancelled",
          positionBand: "CANCELLED",
          progressTowardTpPct: computeProgressTowardTpPct(
            trade.side,
            trade.averageEntry,
            sanitizePrice(trade.currentTp ?? trade.initialTp, trade.averageEntry),
            ev.marketPrice ?? trade.lastMarketPrice
          ),
          timeSinceEntryMs: Math.max(0, ev.tsMs - trade.entryTimeMs),
          timeGapSincePrevMs: prevMod ? Math.max(0, ev.tsMs - prevMod.tsMs) : null,
        });
        trade.currentSl = null;
        trade.actionTimestampsMs.push(ev.tsMs);
        trade.events.push(ev);
        computeLiveMetrics(trade);
        return { queued: false };
      }

      const newSl = sanitizePrice(ev.newPrice != null ? ev.newPrice : ev.price, trade.averageEntry);
      if (newSl == null) return { ignored: true };

      const isInitialSet =
        (ev.type === EVENT_TYPES.SL_SET || ev.type === EVENT_TYPES.SL_MODIFIED) &&
        trade.initialSl == null &&
        trade.currentSl == null &&
        ev.oldPrice == null &&
        !ev.explicitModify;

      if (isInitialSet) {
        trade.initialSl = newSl;
        trade.currentSl = newSl;
        if (ev.tsMs != null && ev.tsMs > trade.entryTimeMs) {
          trade.initialSlAddedAtMs = ev.tsMs;
        }
        recomputeRiskPlan(trade);
        trade.events.push(ev);
        computeLiveMetrics(trade);
        return { queued: false };
      }

      return enqueueBracketDrag("SL", trade, ev);
    }

    function applyTpUpdate(trade, ev) {
      if (ev.type === EVENT_TYPES.TP_CANCELLED) {
        flushPendingDrags(ev.tsMs, { force: true, tradeKey: trade.key });
        if (trade.currentTp == null) return { ignored: true };
        trade.tpModifications.push({
          oldPrice: trade.currentTp,
          newPrice: null,
          fromPrice: trade.currentTp,
          toPrice: null,
          commitTime: ev.tsMs,
          cancelled: true,
          tsMs: ev.tsMs,
          tsUtc: ev.tsUtc,
          tsLocal: ev.tsLocal,
          sizeLeft: trade.remainingQuantity,
          timeSinceEntryMs: Math.max(0, ev.tsMs - trade.entryTimeMs),
          timeSinceLastActionMs: timeSinceLastAction(trade, ev.tsMs),
        });
        trade.currentTp = null;
        trade.actionTimestampsMs.push(ev.tsMs);
        trade.events.push(ev);
        computeLiveMetrics(trade);
        return { queued: false };
      }

      const newTp = sanitizePrice(ev.newPrice != null ? ev.newPrice : ev.price, trade.averageEntry);
      if (newTp == null) return { ignored: true };

      const isInitialSet =
        (ev.type === EVENT_TYPES.TP_SET || ev.type === EVENT_TYPES.TP_MODIFIED) &&
        trade.initialTp == null &&
        trade.currentTp == null &&
        ev.oldPrice == null &&
        !ev.explicitModify;

      if (isInitialSet) {
        trade.initialTp = newTp;
        trade.currentTp = newTp;
        if (ev.tsMs != null && ev.tsMs > trade.entryTimeMs) {
          trade.initialTpAddedAtMs = ev.tsMs;
        }
        recomputeRiskPlan(trade);
        trade.events.push(ev);
        computeLiveMetrics(trade);
        return { queued: false };
      }

      return enqueueBracketDrag("TP", trade, ev);
    }

    function finalizeTrade(trade, ev) {
      // Commit any in-flight drag before closing so final SL/TP is accurate
      flushPendingDrags(ev.tsMs, { force: true, tradeKey: trade.key });

      const exitPrice = ev.price != null ? ev.price : trade.lastMarketPrice;
      updateExcursions(trade, exitPrice, ev.tsMs, true);

      const sign = directionSign(trade.side);
      const remainingQty = trade.remainingQuantity;
      const remainderPoints = round4((exitPrice - trade.averageEntry) * sign);
      const computedRemainderPnl = round2(remainderPoints * remainingQty * trade.pointValue);
      const remainderPnl = ev.realizedPnl != null ? round2(ev.realizedPnl) : computedRemainderPnl;

      const partialsPnlTotal = round2(trade.partials.reduce((sum, p) => sum + (p.pnl || 0), 0));
      const grossPnl = round2(partialsPnlTotal + remainderPnl);
      const totalFees = round2(trade.fees + (ev.fees || 0));
      const netPnl = round2(grossPnl - totalFees);
      const exitReason = inferExitReason(trade, exitPrice, ev.reason);

      // Strip automatic broker bracket-cancel artifacts occurring within 1000ms of any exit
      if (trade.slModifications.length > 0) {
        const lastSl = trade.slModifications[trade.slModifications.length - 1];
        if (lastSl && lastSl.cancelled && Math.abs(ev.tsMs - lastSl.tsMs) <= 1000) {
          trade.slModifications.pop();
          if (lastSl.oldPrice != null) trade.currentSl = lastSl.oldPrice;
        }
      }
      if (trade.tpModifications.length > 0) {
        const lastTp = trade.tpModifications[trade.tpModifications.length - 1];
        if (lastTp && lastTp.cancelled && Math.abs(ev.tsMs - lastTp.tsMs) <= 1000) {
          trade.tpModifications.pop();
          if (lastTp.oldPrice != null) trade.currentTp = lastTp.oldPrice;
        }
      }

      // Compute runner-vs-partial comparison for every partial now that final exitPrice is known
      const enrichedPartials = trade.partials.map((p) => {
        const runnerDiffPts = round4((exitPrice - p.price) * sign);
        const runnerDiffDollars = round2(runnerDiffPts * p.qty * trade.pointValue);
        const runnerDiffR =
          trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
            ? round2(runnerDiffPts / trade.initialRiskPoints)
            : null;
        let summary;
        if (runnerDiffR != null) {
          if (runnerDiffR > 0.05) {
            summary = `Runner left +${runnerDiffR}R (+$${Math.abs(runnerDiffDollars).toFixed(2)}) on the table`;
          } else if (runnerDiffR < -0.05) {
            summary = `Partial saved you ${Math.abs(runnerDiffR)}R ($${Math.abs(runnerDiffDollars).toFixed(2)})`;
          } else {
            summary = "Partial matched final runner exit";
          }
        } else if (runnerDiffDollars > 0.5) {
          summary = `Runner left +$${Math.abs(runnerDiffDollars).toFixed(2)} on the table`;
        } else if (runnerDiffDollars < -0.5) {
          summary = `Partial saved you $${Math.abs(runnerDiffDollars).toFixed(2)}`;
        } else {
          summary = "Partial matched final runner exit";
        }
        return Object.assign({}, p, {
          runnerComparison: {
            runnerExitPrice: exitPrice,
            runnerDiffPoints: runnerDiffPts,
            runnerDiffDollars,
            runnerDiffR,
            summary,
          },
        });
      });

      const rMultiple =
        trade.initialRiskMoney != null && trade.initialRiskMoney > EPS
          ? round2(netPnl / trade.initialRiskMoney)
          : null;
      const rMultipleMaxRisk =
        trade.maxRiskMoney != null && trade.maxRiskMoney > EPS
          ? round2(netPnl / trade.maxRiskMoney)
          : null;

      // Timing metrics
      const timeInTradeMs = Math.max(0, ev.tsMs - trade.entryTimeMs);
      const timeToFirstSlMoveMs =
        trade.slModifications.length > 0
          ? Math.max(0, trade.slModifications[0].tsMs - trade.entryTimeMs)
          : null;
      const timeToFirstPartialMs =
        enrichedPartials.length > 0
          ? Math.max(0, enrichedPartials[0].tsMs - trade.entryTimeMs)
          : null;
      const timeFromMfeToExitMs =
        trade.mfeTimeMs != null ? Math.max(0, ev.tsMs - trade.mfeTimeMs) : null;

      const sortedActions = trade.actionTimestampsMs.slice().sort((a, b) => a - b);
      const timeBetweenActionsMs = [];
      for (let i = 1; i < sortedActions.length; i++) {
        timeBetweenActionsMs.push(Math.max(0, sortedActions[i] - sortedActions[i - 1]));
      }

      const plannedTp = sanitizePrice(trade.initialTp, trade.averageEntry);
      const plannedSl = sanitizePrice(trade.initialSl, trade.averageEntry);
      const finalSl = sanitizePrice(trade.currentSl, trade.averageEntry);
      const finalTp = sanitizePrice(trade.currentTp, trade.averageEntry);
      const capturedPlannedMovePct =
        plannedTp != null
          ? computeProgressTowardTpPct(trade.side, trade.averageEntry, plannedTp, exitPrice)
          : null;
      const diffFromPlannedTpPoints =
        plannedTp != null ? round4((exitPrice - plannedTp) * sign) : null;
      const diffFromPlannedSlPoints =
        plannedSl != null ? round4((exitPrice - plannedSl) * sign) : null;

      const msSinceMae =
        trade.maeTimeMs != null && trade.maePoints > 0
          ? Math.max(0, ev.tsMs - trade.maeTimeMs)
          : null;

      if (ev.orderId && !trade.orderIds.includes(ev.orderId)) trade.orderIds.push(ev.orderId);
      trade.events.push(ev);
      openTrades.delete(trade.key);

      return {
        id: trade.id,
        platform: trade.platform,
        symbol: trade.symbol,
        rawSymbol: trade.rawSymbol,
        side: trade.side,
        pointValue: trade.pointValue,
        tickSize: trade.tickSize,
        positionId: trade.positionId || null,
        orderIds: trade.orderIds.slice(),
        status: "closed",

        entries: trade.entries,
        entryPrices: trade.entries.map((e) => e.price),
        entryTimes: trade.entries.map((e) => e.tsUtc),
        entryTimeMs: trade.entryTimeMs,
        entryTimeUtc: trade.entryTimeUtc,
        entryTimeLocal: trade.entryTimeLocal,
        entryNyDate: trade.entryNyDate,
        entryNyTime: trade.entryNyTime,
        initialEntryPrice: trade.initialEntryPrice,
        averageEntry: trade.averageEntry,
        totalQuantity: trade.totalQuantity,

        finalExitPrice: exitPrice,
        exitTimeMs: ev.tsMs,
        exitTimeUtc: ev.tsUtc,
        exitTimeLocal: ev.tsLocal,
        exitNyDate: ev.nyDate,
        exitNyTime: ev.nyTime,
        exitReason,
        exitContext: {
          atKeyLevel: Boolean(ev.atKeyLevel),
          liquiditySweep: Boolean(ev.liquiditySweep),
          plannedLevel: Boolean(ev.plannedLevel),
          plannedDurationMs: ev.plannedDurationMs || trade.plannedDurationMs || null,
          msSinceMae,
          maeTimeMs: trade.maeTimeMs,
          mfeTimeMs: trade.mfeTimeMs,
          timeFromMfeToExitMs,
        },

        riskPlan: {
          initialSl: plannedSl,
          initialTp: plannedTp,
          initialSlAddedAtMs: trade.initialSlAddedAtMs ?? null,
          initialTpAddedAtMs: trade.initialTpAddedAtMs ?? null,
          finalSl,
          finalTp,
          initialRiskPoints: trade.initialRiskPoints,
          initialRiskMoney: trade.initialRiskMoney,
          maxRiskMoney: trade.maxRiskMoney,
          plannedRR: trade.plannedRR,
        },

        slModifications: trade.slModifications,
        tpModifications: trade.tpModifications,

        partials: enrichedPartials,
        partialsPnlTotal,
        remainderQuantity: remainingQty,
        remainderPnl,
        scaleIns: trade.scaleIns,
        addedToPosition: trade.addedToPosition,
        addedToPositionLabel: trade.addedToPositionLabel,

        timing: {
          timeInTradeMs,
          timeToFirstSlMoveMs,
          timeToFirstPartialMs,
          timeBetweenActionsMs,
          timeInProfitMs: trade.timeInProfitMs || 0,
          timeInDrawdownMs: trade.timeInDrawdownMs || 0,
          timeAtFlatMs: trade.timeAtFlatMs || 0,
          timeFromMfeToExitMs,
          msSinceMae,
        },

        result: {
          grossPnl,
          fees: totalFees,
          netPnl,
          rMultiple,
          rMultipleMaxRisk,
          mfe: {
            points: trade.mfePoints,
            money: trade.mfeMoney,
            price: trade.maxFavorablePrice,
            tsMs: trade.mfeTimeMs,
          },
          mae: {
            points: trade.maePoints,
            money: trade.maeMoney,
            price: trade.maxAdversePrice,
            tsMs: trade.maeTimeMs,
          },
          plannedVsActualExit: {
            plannedTp,
            plannedSl,
            actualExit: exitPrice,
            exitReason,
            hitPlannedTp: exitReason === EXIT_REASONS.TP,
            hitPlannedSl: exitReason === EXIT_REASONS.SL,
            diffFromPlannedTpPoints,
            diffFromPlannedSlPoints,
            capturedPlannedMovePct,
          },
        },

        pricePath: Array.isArray(trade.pricePath) ? trade.pricePath.slice() : [],
        events: trade.events,
      };
    }

    /**
     * Process a single normalized event.
     */
    function processEvent(rawEvent) {
      const ev = rawEvent && rawEvent.eventId ? rawEvent : createEvent(rawEvent);
      if (!ev || !ev.type) {
        return { deduped: false, closedTrades: [], activeTrade: null, isTick: false };
      }

      // Auto-flush any pending drags whose debounce window elapsed before this event's timestamp
      if (pendingDrags.size > 0 && ev.tsMs) {
        flushPendingDrags(ev.tsMs, { force: false });
      }

      if (ev.type !== EVENT_TYPES.PRICE_TICK && isMultiTabDuplicate(ev)) {
        return {
          deduped: true,
          closedTrades: [],
          activeTrade: openTrades.get(tradeKey(ev.platform, ev.symbol)) || null,
          isTick: false,
        };
      }
      if (ev.type !== EVENT_TYPES.PRICE_TICK) {
        markSeen(ev.eventId);
      }

      const key = tradeKey(ev.platform, ev.symbol);
      const closedTrades = [];
      let trade = openTrades.get(key) || null;
      let dragResult = null;

      if (ev.marketPrice != null) {
        lastPrices.set(key, ev.marketPrice);
      }

      switch (ev.type) {
        case EVENT_TYPES.PRICE_TICK: {
          const p = ev.price != null ? ev.price : ev.marketPrice;
          if (p != null) {
            lastPrices.set(key, p);
            if (trade) updateExcursions(trade, p, ev.tsMs, false);
          }
          return { deduped: false, closedTrades: [], activeTrade: trade, isTick: true };
        }

        case EVENT_TYPES.COMMISSION: {
          if (trade && ev.fees > 0) {
            trade.fees = round2(trade.fees + ev.fees);
            trade.events.push(ev);
            computeLiveMetrics(trade);
          }
          break;
        }

        case EVENT_TYPES.ENTRY_MODIFIED: {
          dragResult = enqueueBracketDrag("ENTRY", null, ev);
          break;
        }

        case EVENT_TYPES.ORDER_OPENED:
        case EVENT_TYPES.POSITION_OPENED: {
          if (!trade) {
            trade = openNewTrade(ev);
          } else if (
            ev.side === trade.side &&
            Math.abs((ev.qty || 0) - trade.remainingQuantity) <= EPS &&
            Math.abs((ev.price || 0) - trade.averageEntry) <= EPS &&
            ((ev.meta && ev.meta.isSnapshot) ||
              (ev.positionId && trade.positionId && ev.positionId === trade.positionId))
          ) {
            if (ev.positionId && !trade.positionId) trade.positionId = ev.positionId;
            const cSl = sanitizePrice(ev.sl, trade.averageEntry);
            const cTp = sanitizePrice(ev.tp, trade.averageEntry);
            if (cSl != null && trade.currentSl == null) {
              trade.currentSl = cSl;
              if (trade.initialSl == null) trade.initialSl = cSl;
            }
            if (cTp != null && trade.currentTp == null) {
              trade.currentTp = cTp;
              if (trade.initialTp == null) trade.initialTp = cTp;
            }
            break;
          } else if (ev.side && ev.side === trade.side) {
            applyScaleIn(trade, ev);
          } else if (ev.side && ev.side !== trade.side && ev.qty != null) {
            if (ev.qty < trade.remainingQuantity - EPS) {
              applyPartialClose(trade, ev);
            } else if (Math.abs(ev.qty - trade.remainingQuantity) <= EPS) {
              const closed = finalizeTrade(trade, ev);
              if (closed) closedTrades.push(closed);
              trade = null;
            } else {
              const excessQty = round6(ev.qty - trade.remainingQuantity);
              const closeEv = Object.assign({}, ev, {
                type: EVENT_TYPES.POSITION_CLOSED,
                qty: trade.remainingQuantity,
                reason: ev.reason || EXIT_REASONS.MANUAL,
              });
              const closed = finalizeTrade(trade, closeEv);
              if (closed) closedTrades.push(closed);

              const openEv = Object.assign({}, ev, {
                type: EVENT_TYPES.POSITION_OPENED,
                qty: excessQty,
              });
              trade = openNewTrade(openEv, excessQty);
            }
          }
          break;
        }

        case EVENT_TYPES.SCALE_IN: {
          if (!trade) {
            trade = openNewTrade(ev);
          } else {
            applyScaleIn(trade, ev);
          }
          break;
        }

        case EVENT_TYPES.PARTIAL_CLOSE: {
          if (trade) {
            const maybeClosed = applyPartialClose(trade, ev);
            if (maybeClosed) {
              closedTrades.push(maybeClosed);
              trade = null;
            }
          }
          break;
        }

        case EVENT_TYPES.SL_SET:
        case EVENT_TYPES.SL_MODIFIED:
        case EVENT_TYPES.SL_CANCELLED: {
          if (trade) {
            dragResult = applySlUpdate(trade, ev);
          }
          break;
        }

        case EVENT_TYPES.TP_SET:
        case EVENT_TYPES.TP_MODIFIED:
        case EVENT_TYPES.TP_CANCELLED: {
          if (trade) {
            dragResult = applyTpUpdate(trade, ev);
          }
          break;
        }

        case EVENT_TYPES.POSITION_CLOSED: {
          if (trade) {
            const closed = finalizeTrade(trade, ev);
            if (closed) closedTrades.push(closed);
            trade = null;
          }
          break;
        }

        default:
          break;
      }

      return {
        deduped: false,
        closedTrades,
        activeTrade: trade,
        isTick: false,
        dragPending: Boolean(dragResult && dragResult.queued),
        dragIgnored: Boolean(dragResult && dragResult.ignored),
        intermediateDragStep: dragResult ? dragResult.intermediateStep || null : null,
        pendingDragFlushMs: pendingDrags.size > 0 ? cfg.dragDebounceMs : 0,
      };
    }

    function getOpenTrades() {
      const list = Array.from(openTrades.values());
      for (const tr of list) computeLiveMetrics(tr);
      return list;
    }

    function getOpenTrade(platform, symbol) {
      const tr = openTrades.get(tradeKey(platform, symbol)) || null;
      if (tr) computeLiveMetrics(tr);
      return tr;
    }

    function getPendingOrderDrags() {
      return committedPendingOrderDrags.slice();
    }

    function hasPendingDrags() {
      return pendingDrags.size > 0;
    }

    function exportState() {
      return {
        version: 3,
        openTrades: Array.from(openTrades.entries()),
        seenEventIds: seenEventIds.slice(-MAX_SEEN_IDS),
        lastPrices: Array.from(lastPrices.entries()),
      };
    }

    function importState(snapshot) {
      openTrades.clear();
      lastPrices.clear();
      pendingDrags.clear();
      seenEventIds = [];
      seenEventSet = new Set();
      recentSemanticEvents.clear();
      if (!snapshot || typeof snapshot !== "object") return;
      if (Array.isArray(snapshot.openTrades)) {
        for (const [k, v] of snapshot.openTrades) {
          if (k && v && v.status === "open") {
            if (!Array.isArray(v.pricePath)) v.pricePath = [{ t: v.entryTimeMs || Date.now(), p: v.averageEntry }];
            if (!Array.isArray(v.orderIds)) v.orderIds = [];
            v.currentTp = sanitizePrice(v.currentTp, v.averageEntry);
            v.initialTp = sanitizePrice(v.initialTp, v.averageEntry);
            v.currentSl = sanitizePrice(v.currentSl, v.averageEntry);
            v.initialSl = sanitizePrice(v.initialSl, v.averageEntry);
            computeLiveMetrics(v);
            openTrades.set(k, v);
          }
        }
      }
      if (Array.isArray(snapshot.seenEventIds)) {
        for (const id of snapshot.seenEventIds.slice(-MAX_SEEN_IDS)) {
          markSeen(id);
        }
      }
      if (Array.isArray(snapshot.lastPrices)) {
        for (const [k, v] of snapshot.lastPrices) {
          if (k && typeof v === "number") lastPrices.set(k, v);
        }
      }
    }

    if (initialState) importState(initialState);

    return {
      processEvent,
      flushPendingDrags,
      hasPendingDrags,
      getOpenTrades,
      getOpenTrade,
      getPendingOrderDrags,
      exportState,
      importState,
      config: cfg,
    };
  }

  return {
    createTradeBuilder,
    computeProgressTowardTpPct,
    computeSlToTpBarPct,
    classifySlPosition,
    classifyPartial,
    inferExitReason,
    DEFAULT_ANALYSIS_CONFIG,
    DEFAULT_DRAG_DEBOUNCE_MS,
    MAX_PRICE_PATH_POINTS,
    PRICE_PATH_MIN_INTERVAL_MS,
  };
});
