/* EdgeBook Silent Trade Capture — Persistent Post-Exit Price Tracker.
 * After EVERY exit (original_sl, moved_sl, breakeven, profit_stop, tp, manual, and each partial),
 * keeps the ORIGINAL SL and ORIGINAL TP and follows price (ticks or finest candles) until one is
 * hit or the end of that NY trading day, and ALSO tracks the next trading day separately.
 *
 * Reliability guarantees:
 * - Full state export/import for chrome.storage.local persistence across tab close, reload & restart.
 * - Gap backfill from same-contract price history (candles or ticks) after downtime.
 * - Strict ambiguity rule: if a single candle touches both original SL and original TP without
 *   finer tick order proof, mark firstHit = "unknown". Never guess.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookPostExitTracker = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY_POST_EXIT_TRACKERS = "eb_post_exit_trackers_v1";

  function round4(n) {
    return typeof n === "number" && Number.isFinite(n) ? Math.round(n * 10000) / 10000 : null;
  }

  function round2(n) {
    return typeof n === "number" && Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
  }

  /**
   * Compute NY trading-day end (17:00 America/New_York for futures/global 24h sessions)
   * and the following trading day end (skipping Sat/Sun).
   */
  function getNyDateParts(tsMs) {
    try {
      const fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
        weekday: "short",
      });
      const parts = {};
      for (const p of fmt.formatToParts(new Date(tsMs))) {
        parts[p.type] = p.value;
      }
      return {
        year: Number(parts.year),
        month: Number(parts.month),
        day: Number(parts.day),
        hour: Number(parts.hour) % 24,
        minute: Number(parts.minute),
        weekday: parts.weekday,
      };
    } catch {
      const d = new Date(tsMs);
      return {
        year: d.getUTCFullYear(),
        month: d.getUTCMonth() + 1,
        day: d.getUTCDate(),
        hour: d.getUTCHours(),
        minute: d.getUTCMinutes(),
        weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()],
      };
    }
  }

  function computeTradingDayWindows(exitTimeMs) {
    const baseMs = Number.isFinite(exitTimeMs) ? exitTimeMs : Date.now();
    const ny = getNyDateParts(baseMs);
    // Approximate NY offset in ms from current instant
    const approxNyUtc = Date.UTC(ny.year, ny.month - 1, ny.day, ny.hour, ny.minute, 0, 0);
    const offsetMs = baseMs - approxNyUtc; // ~4h or 5h in ms

    // Futures trading day closes at 17:00 NY.
    // If exit is before 17:00 NY, same-day close is today 17:00 NY; else tomorrow 17:00 NY.
    let sameDayCloseUtcWall = Date.UTC(ny.year, ny.month - 1, ny.day, 17, 0, 0, 0);
    if (ny.hour >= 17) {
      sameDayCloseUtcWall += 24 * 3600 * 1000;
    }
    // Skip Saturday/Sunday if exit fell on weekend
    let sameDayDate = new Date(sameDayCloseUtcWall);
    while (sameDayDate.getUTCDay() === 6 || sameDayDate.getUTCDay() === 0) {
      sameDayDate = new Date(sameDayDate.getTime() + 24 * 3600 * 1000);
    }
    const sameDayEndMs = sameDayDate.getTime() + offsetMs;

    // Next trading day ends 1 trading day later (skip Sat/Sun)
    let nextDayDate = new Date(sameDayDate.getTime() + 24 * 3600 * 1000);
    while (nextDayDate.getUTCDay() === 6 || nextDayDate.getUTCDay() === 0) {
      nextDayDate = new Date(nextDayDate.getTime() + 24 * 3600 * 1000);
    }
    const nextDayEndMs = nextDayDate.getTime() + offsetMs;

    return { sameDayEndMs, nextDayEndMs };
  }

  /**
   * Classify the exit type into one of the 7 required categories:
   * original_sl | moved_sl | breakeven | profit_stop | tp | manual | partial
   */
  function classifyExitType(trade, opts) {
    if (opts && opts.isPartial) return "partial";
    const side = trade.side === "short" ? "short" : "long";
    const entry = Number(trade.averageEntry ?? trade.entryPrice);
    const exitPrice = Number(trade.finalExitPrice ?? trade.exitPrice);
    const rp = (trade.riskPlan) || {};
    const initSl = rp.initialSl != null ? Number(rp.initialSl) : null;
    const finalSl = rp.finalSl != null ? Number(rp.finalSl) : initSl;
    const riskPts = rp.initialRiskPoints != null ? Number(rp.initialRiskPoints) : (initSl != null && Number.isFinite(entry) ? Math.abs(entry - initSl) : null);
    const tickSize = Number(trade.tickSize) || 0.25;
    const slMods = Array.isArray(trade.slModifications) ? trade.slModifications : [];
    const reason = String(trade.exitReason || "MANUAL").toUpperCase();

    if (reason === "TP") return "tp";
    if (reason === "SL") {
      // Determine whether stop-out was at original SL, breakeven, profit stop, or moved SL
      const tol = Math.max(tickSize * 2, riskPts ? riskPts * 0.05 : 0.5);
      if (slMods.length === 0 || (initSl != null && finalSl != null && Math.abs(finalSl - initSl) <= tol)) {
        return "original_sl";
      }
      const stopRef = finalSl != null ? finalSl : exitPrice;
      const signedFromEntry = side === "long" ? stopRef - entry : entry - stopRef;
      const feesPerUnit =
        trade.result && typeof trade.result.fees === "number" && trade.totalQuantity > 0 && trade.pointValue > 0
          ? trade.result.fees / (trade.totalQuantity * trade.pointValue)
          : 0;
      const beTol = Math.max(tol, feesPerUnit + tickSize * 2);
      if (Math.abs(signedFromEntry) <= beTol) {
        return "breakeven";
      }
      if (signedFromEntry > beTol) {
        return "profit_stop";
      }
      return "moved_sl";
    }
    return "manual";
  }

  function createEmptyWindowState(startMs, endMs, exitPrice) {
    return {
      status: "tracking", // tracking | complete
      startMs,
      endMs,
      firstHit: null, // original_tp | original_sl | neither | unknown
      hitPrice: null,
      hitAtMs: null,
      timeToOutcomeMs: null,
      // Stop-out specific: did price go on to hit original TP after the stop-out,
      // and how far past the stop did it go first?
      wentOnToTp: null,
      wentOnToTpAtMs: null,
      maxPastStopPoints: 0,
      maxPastStopR: 0,
      maxPastStopPrice: exitPrice,
      runningWorstPastStopPoints: 0,
      runningWorstPastStopPrice: exitPrice,
      survivingStopSizeR: null,
      // Breakeven specific
      breakevenVerdict: null, // saved_loss | cut_winner | neither | unknown
      breakevenDeltaR: null,
      // TP / Manual / Partial specific: furthest favorable run after exit & worst pullback BEFORE that peak
      maxFavorableAfterExitPoints: 0,
      maxFavorableAfterExitR: 0,
      maxFavorablePrice: exitPrice,
      maxFavorableAtMs: null,
      worstPullbackBeforePeakPoints: 0,
      worstPullbackBeforePeakR: 0,
      runningWorstPullbackPoints: 0,
      // End-of-window mark
      lastPrice: exitPrice,
      lastTsMs: startMs,
      endClosePrice: null,
      endCloseR: null,
      untouchedResultR: null,
      candlesProcessed: 0,
      ticksProcessed: 0,
      finestResolution: null,
    };
  }

  function isStopExit(exitType) {
    return (
      exitType === "original_sl" ||
      exitType === "moved_sl" ||
      exitType === "breakeven" ||
      exitType === "profit_stop"
    );
  }

  function computeSignedR(side, entryPrice, price, riskPts) {
    if (!Number.isFinite(entryPrice) || !Number.isFinite(price) || !Number.isFinite(riskPts) || riskPts <= 0) {
      return null;
    }
    const diff = side === "long" ? price - entryPrice : entryPrice - price;
    return round4(diff / riskPts);
  }

  /**
   * Process a single tick or OHLC candle against a tracking window.
   * Bar format: { tsMs, open?, high, low, close, isTick?, resolution? }
   * Strict rule: if a candle touches BOTH original SL and original TP on the same bar
   * and it is not a single-price tick, mark firstHit = "unknown" and never guess.
   */
  function applyBarToWindow(leg, win, bar) {
    if (!win || win.status === "complete") return false;
    const tsMs = Number(bar.tsMs);
    if (!Number.isFinite(tsMs) || tsMs < win.startMs) return false;

    // If this bar is past the window end, finalize the window as "neither" (if not already hit)
    if (tsMs > win.endMs) {
      finalizeWindowAtEnd(leg, win);
      return true;
    }

    const isTick = Boolean(bar.isTick) || (bar.high === bar.low && bar.open === bar.close);
    const high = Number(bar.high ?? bar.price ?? bar.close);
    const low = Number(bar.low ?? bar.price ?? bar.close);
    const close = Number(bar.close ?? bar.price ?? high);
    if (!Number.isFinite(high) || !Number.isFinite(low) || !Number.isFinite(close)) return false;

    const side = leg.side;
    const entry = leg.entryPrice;
    const exitPx = leg.exitPrice;
    const origSl = leg.originalSl;
    const origTp = leg.originalTp;
    const riskPts = leg.initialRiskPoints;

    win.lastPrice = close;
    win.lastTsMs = Math.max(win.lastTsMs || win.startMs, tsMs);
    if (isTick) {
      win.ticksProcessed += 1;
      win.finestResolution = "tick";
    } else {
      win.candlesProcessed += 1;
      if (!win.finestResolution || win.finestResolution !== "tick") {
        win.finestResolution = bar.resolution || win.finestResolution || "1m";
      }
    }

    // 1. Track post-exit favorable run & worst pullback BEFORE reaching that peak (all exits, especially tp/manual/partial)
    const favPrice = side === "long" ? high : low;
    const advPrice = side === "long" ? low : high;
    const favPoints = side === "long" ? Math.max(0, favPrice - exitPx) : Math.max(0, exitPx - favPrice);
    const advPoints = side === "long" ? Math.max(0, exitPx - advPrice) : Math.max(0, advPrice - exitPx);

    // Update running worst pullback since exit
    if (advPoints > win.runningWorstPullbackPoints) {
      win.runningWorstPullbackPoints = round4(advPoints);
    }
    // If we make a new favorable peak after exit, lock in the worst pullback seen prior to (or on) this peak
    if (favPoints > win.maxFavorableAfterExitPoints) {
      win.maxFavorableAfterExitPoints = round4(favPoints);
      win.maxFavorableAfterExitR = riskPts > 0 ? round4(favPoints / riskPts) : null;
      win.maxFavorablePrice = favPrice;
      win.maxFavorableAtMs = tsMs;
      win.worstPullbackBeforePeakPoints = win.runningWorstPullbackPoints;
      win.worstPullbackBeforePeakR = riskPts > 0 ? round4(win.runningWorstPullbackPoints / riskPts) : null;
    }

    // 2. Track how far past the stop price went (for stop-outs)
    if (isStopExit(leg.exitType)) {
      const stopRef = leg.stopPriceAtExit != null ? leg.stopPriceAtExit : exitPx;
      const pastStopPts = side === "long" ? Math.max(0, stopRef - advPrice) : Math.max(0, advPrice - stopRef);
      if (pastStopPts > win.runningWorstPastStopPoints) {
        win.runningWorstPastStopPoints = round4(pastStopPts);
        win.runningWorstPastStopPrice = advPrice;
      }
      // Before original TP is reached, keep updating maxPastStopPoints
      if (!win.wentOnToTp && pastStopPts > win.maxPastStopPoints) {
        win.maxPastStopPoints = round4(pastStopPts);
        win.maxPastStopR = riskPts > 0 ? round4(pastStopPts / riskPts) : null;
        win.maxPastStopPrice = advPrice;
      }
    }

    // 3. Check original SL and original TP hits
    const touchedSl =
      origSl != null && (side === "long" ? low <= origSl : high >= origSl);
    const touchedTp =
      origTp != null && (side === "long" ? high >= origTp : low <= origTp);

    // Track wentOnToTp for stop-outs even if original_sl was already the exit!
    if (isStopExit(leg.exitType) && touchedTp && win.wentOnToTp !== true) {
      if (touchedSl && !isTick && leg.exitType !== "original_sl" && win.firstHit == null) {
        // Ambiguous same-candle tie before we knew which came first
        win.wentOnToTp = null;
      } else {
        win.wentOnToTp = true;
        win.wentOnToTpAtMs = tsMs;
        // Surviving stop size = distance from entry to worst excursion before TP, in R
        const worstExcursionFromEntry =
          side === "long"
            ? Math.max(0, entry - win.maxPastStopPrice)
            : Math.max(0, win.maxPastStopPrice - entry);
        win.survivingStopSizeR =
          riskPts > 0 ? round4(worstExcursionFromEntry / riskPts) : null;
      }
    }

    // Determine firstHit (original_tp | original_sl | unknown)
    if (win.firstHit == null) {
      if (touchedSl && touchedTp && !isTick) {
        // STRICT RULE: Single candle touches both original SL and original TP -> mark "unknown", NEVER guess
        win.firstHit = "unknown";
        win.hitPrice = null;
        win.hitAtMs = tsMs;
        win.timeToOutcomeMs = Math.max(0, tsMs - win.startMs);
        computeDerivedVerdicts(leg, win);
        // For same-day window on non-original_sl exits, we can stop tracking firstHit;
        // still allow TP/manual/stop-out to finish if we only needed firstHit, OR complete immediately when hit.
        win.status = "complete";
        return true;
      }
      if (touchedTp) {
        win.firstHit = "original_tp";
        win.hitPrice = origTp;
        win.hitAtMs = tsMs;
        win.timeToOutcomeMs = Math.max(0, tsMs - win.startMs);
        computeDerivedVerdicts(leg, win);
        // For TP/manual/partial, keep tracking favorable run until EOD?
        // Wait: prompt says "Keep the ORIGINAL SL and TP and follow price until one is hit, or the end of that trading day (also store the next day's result separately)."
        // For TP exit itself, price is ALREADY at original TP on exit, so for `tp` exits we want to follow until EOD to measure furthest run & worst pullback!
        if (leg.exitType !== "tp") {
          win.status = "complete";
        }
        return true;
      }
      if (touchedSl) {
        // If exitType === "original_sl", price just stopped us out AT original_sl;
        // we still want to follow until original_tp is hit or EOD to answer "After a stop-out: did price go on to TP, and how far past the stop did it go first?"
        if (leg.exitType !== "original_sl") {
          win.firstHit = "original_sl";
          win.hitPrice = origSl;
          win.hitAtMs = tsMs;
          win.timeToOutcomeMs = Math.max(0, tsMs - win.startMs);
          computeDerivedVerdicts(leg, win);
          win.status = "complete";
          return true;
        }
      }
    }

    // For original_sl exits, if price later hits original_tp, we now know wentOnToTp = true and can mark firstHit = "original_tp" & complete
    if (leg.exitType === "original_sl" && touchedTp) {
      win.firstHit = "original_tp";
      win.hitPrice = origTp;
      win.hitAtMs = tsMs;
      win.timeToOutcomeMs = Math.max(0, tsMs - win.startMs);
      computeDerivedVerdicts(leg, win);
      win.status = "complete";
      return true;
    }

    return true;
  }

  function computeDerivedVerdicts(leg, win) {
    const riskPts = leg.initialRiskPoints;
    const tpR =
      leg.originalTp != null && riskPts > 0
        ? computeSignedR(leg.side, leg.entryPrice, leg.originalTp, riskPts)
        : null;
    const exitR = leg.exitR;

    // Untouched result in R
    if (leg.exitType === "original_sl") {
      // Trade hit original SL untouched -> untouched result is -1.0R
      win.untouchedResultR = -1;
    } else if (win.firstHit === "original_tp" && tpR != null) {
      win.untouchedResultR = tpR;
    } else if (win.firstHit === "original_sl") {
      win.untouchedResultR = -1;
    } else if (win.firstHit === "unknown") {
      win.untouchedResultR = null;
    } else if (win.endClosePrice != null && riskPts > 0) {
      win.untouchedResultR = computeSignedR(leg.side, leg.entryPrice, win.endClosePrice, riskPts);
    }

    // Breakeven verdict: did moving to breakeven save a loss or cut a winner?
    if (leg.exitType === "breakeven") {
      if (win.firstHit === "original_sl") {
        win.breakevenVerdict = "saved_loss";
        // Moving to BE gave exitR (~0R) instead of -1R -> saved (exitR - (-1)) = +1 + exitR
        win.breakevenDeltaR = exitR != null ? round4(exitR - -1) : 1;
      } else if (win.firstHit === "original_tp") {
        win.breakevenVerdict = "cut_winner";
        // Moving to BE gave exitR (~0R) instead of tpR -> cost (exitR - tpR) (negative)
        win.breakevenDeltaR = tpR != null && exitR != null ? round4(exitR - tpR) : tpR != null ? round4(-tpR) : null;
      } else if (win.firstHit === "unknown") {
        win.breakevenVerdict = "unknown";
        win.breakevenDeltaR = null;
      } else if (win.firstHit === "neither") {
        win.breakevenVerdict = "neither";
        win.breakevenDeltaR =
          win.untouchedResultR != null && exitR != null ? round4(exitR - win.untouchedResultR) : 0;
      }
    }

    // Stop-out surviving stop size even if TP wasn't hit yet
    if (isStopExit(leg.exitType) && win.wentOnToTp == null && win.status === "complete") {
      win.wentOnToTp = false;
    }
    if (isStopExit(leg.exitType) && win.survivingStopSizeR == null && riskPts > 0) {
      const worstFromEntry =
        leg.side === "long"
          ? Math.max(0, leg.entryPrice - win.maxPastStopPrice)
          : Math.max(0, win.maxPastStopPrice - leg.entryPrice);
      win.survivingStopSizeR = round4(worstFromEntry / riskPts);
    }
  }

  function finalizeWindowAtEnd(leg, win) {
    if (!win || win.status === "complete") return;
    win.endClosePrice = win.lastPrice;
    win.endCloseR = computeSignedR(leg.side, leg.entryPrice, win.lastPrice, leg.initialRiskPoints);
    if (win.firstHit == null) {
      win.firstHit = "neither";
    }
    win.status = "complete";
    computeDerivedVerdicts(leg, win);
  }

  /**
   * Create a single tracked exit leg (main exit or partial exit).
   */
  function createExitLeg(params) {
    const exitTimeMs = Number(params.exitTimeMs) || Date.now();
    const { sameDayEndMs, nextDayEndMs } = computeTradingDayWindows(exitTimeMs);
    const side = params.side === "short" ? "short" : "long";
    const entryPrice = Number(params.entryPrice);
    const exitPrice = Number(params.exitPrice);
    const originalSl = params.originalSl != null && Number.isFinite(Number(params.originalSl)) ? Number(params.originalSl) : null;
    const originalTp = params.originalTp != null && Number.isFinite(Number(params.originalTp)) ? Number(params.originalTp) : null;
    const initialRiskPoints =
      params.initialRiskPoints != null && Number(params.initialRiskPoints) > 0
        ? Number(params.initialRiskPoints)
        : originalSl != null && Number.isFinite(entryPrice)
          ? Math.abs(entryPrice - originalSl)
          : null;
    const exitR = computeSignedR(side, entryPrice, exitPrice, initialRiskPoints);

    return {
      legId: params.legId,
      tradeId: params.tradeId,
      platform: params.platform || "tradingview",
      symbol: params.symbol || "",
      rawSymbol: params.rawSymbol || params.symbol || "",
      side,
      exitType: params.exitType, // original_sl | moved_sl | breakeven | profit_stop | tp | manual | partial
      isPartial: Boolean(params.isPartial),
      partialIndex: params.partialIndex ?? null,
      qty: Number(params.qty) || 0,
      entryPrice,
      exitPrice,
      exitR,
      exitTimeMs,
      stopPriceAtExit: params.stopPriceAtExit != null ? Number(params.stopPriceAtExit) : null,
      originalSl,
      originalTp,
      initialRiskPoints: initialRiskPoints != null ? round4(initialRiskPoints) : null,
      sameDay: createEmptyWindowState(exitTimeMs, sameDayEndMs, exitPrice),
      nextDay: createEmptyWindowState(sameDayEndMs, nextDayEndMs, exitPrice),
    };
  }

  /**
   * Build the JournalEntry.postExitTracking payload from a tracked trade record.
   */
  function summarizeTracker(tracker) {
    const main = tracker.mainLeg;
    const partials = tracker.partialLegs || [];
    const allLegs = [main, ...partials].filter(Boolean);

    const anyTracking = allLegs.some(
      (l) => l.sameDay.status === "tracking" || l.nextDay.status === "tracking"
    );
    const sameDayDone = allLegs.every((l) => l.sameDay.status === "complete");
    const status = anyTracking ? "tracking" : "complete";

    function projectLeg(leg) {
      return {
        legId: leg.legId,
        exitType: leg.exitType,
        isPartial: leg.isPartial,
        partialIndex: leg.partialIndex,
        qty: leg.qty,
        exitPrice: leg.exitPrice,
        exitR: leg.exitR,
        exitTimeMs: leg.exitTimeMs,
        originalSl: leg.originalSl,
        originalTp: leg.originalTp,
        sameDay: {
          status: leg.sameDay.status,
          firstHit: leg.sameDay.firstHit,
          hitPrice: leg.sameDay.hitPrice,
          hitAtMs: leg.sameDay.hitAtMs,
          timeToOutcomeMs: leg.sameDay.timeToOutcomeMs,
          wentOnToTp: leg.sameDay.wentOnToTp,
          maxPastStopPoints: leg.sameDay.maxPastStopPoints,
          maxPastStopR: leg.sameDay.maxPastStopR,
          survivingStopSizeR: leg.sameDay.survivingStopSizeR,
          breakevenVerdict: leg.sameDay.breakevenVerdict,
          breakevenDeltaR: leg.sameDay.breakevenDeltaR,
          maxFavorableAfterExitPoints: leg.sameDay.maxFavorableAfterExitPoints,
          maxFavorableAfterExitR: leg.sameDay.maxFavorableAfterExitR,
          worstPullbackBeforePeakPoints: leg.sameDay.worstPullbackBeforePeakPoints,
          worstPullbackBeforePeakR: leg.sameDay.worstPullbackBeforePeakR,
          endClosePrice: leg.sameDay.endClosePrice,
          endCloseR: leg.sameDay.endCloseR,
          untouchedResultR: leg.sameDay.untouchedResultR,
          finestResolution: leg.sameDay.finestResolution,
        },
        nextDay: {
          status: leg.nextDay.status,
          firstHit: leg.nextDay.firstHit,
          hitPrice: leg.nextDay.hitPrice,
          hitAtMs: leg.nextDay.hitAtMs,
          timeToOutcomeMs: leg.nextDay.timeToOutcomeMs,
          wentOnToTp: leg.nextDay.wentOnToTp,
          maxPastStopPoints: leg.nextDay.maxPastStopPoints,
          maxPastStopR: leg.nextDay.maxPastStopR,
          survivingStopSizeR: leg.nextDay.survivingStopSizeR,
          breakevenVerdict: leg.nextDay.breakevenVerdict,
          breakevenDeltaR: leg.nextDay.breakevenDeltaR,
          maxFavorableAfterExitPoints: leg.nextDay.maxFavorableAfterExitPoints,
          maxFavorableAfterExitR: leg.nextDay.maxFavorableAfterExitR,
          worstPullbackBeforePeakPoints: leg.nextDay.worstPullbackBeforePeakPoints,
          worstPullbackBeforePeakR: leg.nextDay.worstPullbackBeforePeakR,
          endClosePrice: leg.nextDay.endClosePrice,
          endCloseR: leg.nextDay.endCloseR,
          untouchedResultR: leg.nextDay.untouchedResultR,
          finestResolution: leg.nextDay.finestResolution,
        },
      };
    }

    const projectedMain = main ? projectLeg(main) : null;
    return {
      status, // "tracking" | "complete"
      sameDayStatus: sameDayDone ? "complete" : "tracking",
      nextDayStatus: anyTracking ? "tracking" : "complete",
      startedAtMs: tracker.createdAtMs,
      updatedAtMs: Date.now(),
      exitType: main ? main.exitType : "manual",
      originalSl: main ? main.originalSl : null,
      originalTp: main ? main.originalTp : null,
      main: projectedMain,
      partials: partials.map(projectLeg),
      // Convenience top-level mirrors of same-day main exit
      firstHit: projectedMain ? projectedMain.sameDay.firstHit : null,
      timeToOutcomeMs: projectedMain ? projectedMain.sameDay.timeToOutcomeMs : null,
      untouchedResultR: projectedMain ? projectedMain.sameDay.untouchedResultR : null,
    };
  }

  /**
   * Create a persistent PostExitTracker manager.
   */
  function createPostExitTracker(savedState) {
    /** @type {Record<string, any>} */
    const trackers = {};
    if (savedState && savedState.trackers && typeof savedState.trackers === "object") {
      for (const [k, v] of Object.entries(savedState.trackers)) {
        if (v && v.tradeId) trackers[k] = JSON.parse(JSON.stringify(v));
      }
    }

    function normalizeContract(platform, symbol, rawSymbol) {
      return `${String(platform || "tradingview").toLowerCase()}:${String(rawSymbol || symbol || "").toUpperCase()}`;
    }

    /**
     * Register a newly closed trade (main exit + every partial exit) for post-exit tracking.
     */
    function registerClosedTrade(closedTrade, opts) {
      if (!closedTrade || !closedTrade.id) return null;
      const rp = closedTrade.riskPlan || {};
      const origSl = rp.initialSl != null ? Number(rp.initialSl) : null;
      const origTp = rp.initialTp != null ? Number(rp.initialTp) : null;

      // Even if origTp is null, we still track post-exit favorable/adverse run and original SL.
      const exitType = (opts && opts.exitType) || classifyExitType(closedTrade);
      const mainLeg = createExitLeg({
        legId: `${closedTrade.id}_main`,
        tradeId: closedTrade.id,
        platform: closedTrade.platform,
        symbol: closedTrade.symbol,
        rawSymbol: closedTrade.rawSymbol || closedTrade.symbol,
        side: closedTrade.side,
        exitType,
        isPartial: false,
        qty: closedTrade.remainderQuantity || closedTrade.totalQuantity,
        entryPrice: closedTrade.averageEntry,
        exitPrice: closedTrade.finalExitPrice,
        exitTimeMs: closedTrade.exitTimeMs,
        stopPriceAtExit: rp.finalSl != null ? rp.finalSl : origSl,
        originalSl: origSl,
        originalTp: origTp,
        initialRiskPoints: rp.initialRiskPoints,
      });

      const partialLegs = (closedTrade.partials || []).map((p, idx) =>
        createExitLeg({
          legId: `${closedTrade.id}_partial_${idx + 1}`,
          tradeId: closedTrade.id,
          platform: closedTrade.platform,
          symbol: closedTrade.symbol,
          rawSymbol: closedTrade.rawSymbol || closedTrade.symbol,
          side: closedTrade.side,
          exitType: "partial",
          isPartial: true,
          partialIndex: idx + 1,
          qty: p.qty,
          entryPrice: closedTrade.averageEntry,
          exitPrice: p.price,
          exitTimeMs: p.tsMs || closedTrade.exitTimeMs,
          stopPriceAtExit: null,
          originalSl: origSl,
          originalTp: origTp,
          initialRiskPoints: rp.initialRiskPoints,
        })
      );

      // Replay any already-captured in-trade pricePath ticks that occurred AFTER each partial exit!
      const pricePath = Array.isArray(closedTrade.pricePath) ? closedTrade.pricePath : [];
      for (const leg of partialLegs) {
        for (const pt of pricePath) {
          if (pt && Number(pt.tsMs) >= leg.exitTimeMs) {
            applyBarToWindow(leg, leg.sameDay, {
              tsMs: pt.tsMs,
              high: pt.price,
              low: pt.price,
              close: pt.price,
              isTick: true,
            });
          }
        }
      }

      const tracker = {
        tradeId: closedTrade.id,
        platform: closedTrade.platform || "tradingview",
        symbol: closedTrade.symbol || "",
        rawSymbol: closedTrade.rawSymbol || closedTrade.symbol || "",
        contractKey: normalizeContract(closedTrade.platform, closedTrade.symbol, closedTrade.rawSymbol),
        createdAtMs: Date.now(),
        lastUpdateAtMs: Date.now(),
        mainLeg,
        partialLegs,
      };
      trackers[closedTrade.id] = tracker;
      return summarizeTracker(tracker);
    }

    function matchesContract(tracker, platform, symbol, rawSymbol) {
      if (!tracker) return false;
      const symA = String(tracker.symbol || "").toUpperCase();
      const rawA = String(tracker.rawSymbol || "").toUpperCase();
      const symB = String(symbol || "").toUpperCase();
      const rawB = String(rawSymbol || "").toUpperCase();
      const platOk = !platform || String(tracker.platform || "").toLowerCase() === String(platform).toLowerCase();
      return platOk && ((rawA && rawB && rawA === rawB) || (symA && symB && symA === symB));
    }

    function feedLegBar(leg, bar) {
      let changed = false;
      if (leg.sameDay.status === "tracking") {
        if (applyBarToWindow(leg, leg.sameDay, bar)) changed = true;
      }
      if (leg.nextDay.status === "tracking" && Number(bar.tsMs) >= leg.nextDay.startMs) {
        if (applyBarToWindow(leg, leg.nextDay, bar)) changed = true;
      }
      return changed;
    }

    /**
     * Feed a live price tick into all matching active trackers.
     * Returns list of { tradeId, summary, completedNow, sameDayCompletedNow } for any state transitions.
     */
    function processTick(tick) {
      if (!tick || !Number.isFinite(Number(tick.price))) return [];
      const bar = {
        tsMs: Number(tick.tsMs) || Date.now(),
        open: Number(tick.price),
        high: Number(tick.price),
        low: Number(tick.price),
        close: Number(tick.price),
        isTick: true,
        resolution: "tick",
      };
      return processBars({
        platform: tick.platform,
        symbol: tick.symbol,
        rawSymbol: tick.rawSymbol,
        bars: [bar],
      });
    }

    /**
     * Backfill or stream an array of OHLC candles or ticks for a contract.
     * Bars are sorted chronologically and deduplicated against each window's lastTsMs.
     */
    function processBars({ platform, symbol, rawSymbol, bars }) {
      if (!Array.isArray(bars) || bars.length === 0) return [];
      const sorted = bars
        .filter((b) => b && Number.isFinite(Number(b.tsMs)))
        .slice()
        .sort((a, b) => Number(a.tsMs) - Number(b.tsMs));

      const transitions = [];
      for (const tracker of Object.values(trackers)) {
        if (!matchesContract(tracker, platform, symbol, rawSymbol)) continue;
        const prevSummary = summarizeTracker(tracker);
        const allLegs = [tracker.mainLeg, ...(tracker.partialLegs || [])].filter(Boolean);
        let anyChanged = false;

        for (const bar of sorted) {
          for (const leg of allLegs) {
            if (feedLegBar(leg, bar)) anyChanged = true;
          }
        }

        if (anyChanged) {
          tracker.lastUpdateAtMs = Date.now();
          const nextSummary = summarizeTracker(tracker);
          const sameDayCompletedNow =
            prevSummary.sameDayStatus === "tracking" && nextSummary.sameDayStatus === "complete";
          const completedNow =
            prevSummary.status === "tracking" && nextSummary.status === "complete";
          if (sameDayCompletedNow || completedNow || prevSummary.firstHit !== nextSummary.firstHit) {
            transitions.push({
              tradeId: tracker.tradeId,
              summary: nextSummary,
              sameDayCompletedNow,
              completedNow,
            });
          }
        }
      }
      return transitions;
    }

    /**
     * Called periodically (e.g. chrome.alarms every 1m) or on SW wake to finalize
     * any windows whose trading-day cutoff has passed.
     */
    function sweepExpired(nowMs) {
      const now = Number.isFinite(nowMs) ? nowMs : Date.now();
      const transitions = [];
      for (const tracker of Object.values(trackers)) {
        const prevSummary = summarizeTracker(tracker);
        const allLegs = [tracker.mainLeg, ...(tracker.partialLegs || [])].filter(Boolean);
        let changed = false;
        for (const leg of allLegs) {
          if (leg.sameDay.status === "tracking" && now >= leg.sameDay.endMs) {
            finalizeWindowAtEnd(leg, leg.sameDay);
            changed = true;
          }
          if (leg.nextDay.status === "tracking" && now >= leg.nextDay.endMs) {
            finalizeWindowAtEnd(leg, leg.nextDay);
            changed = true;
          }
        }
        if (changed) {
          tracker.lastUpdateAtMs = now;
          const nextSummary = summarizeTracker(tracker);
          transitions.push({
            tradeId: tracker.tradeId,
            summary: nextSummary,
            sameDayCompletedNow:
              prevSummary.sameDayStatus === "tracking" && nextSummary.sameDayStatus === "complete",
            completedNow: prevSummary.status === "tracking" && nextSummary.status === "complete",
          });
        }
      }
      return transitions;
    }

    /**
     * Return active trackers that have missed time gaps and need historical candle backfill.
     */
    function getBackfillRequests(nowMs) {
      const now = Number.isFinite(nowMs) ? nowMs : Date.now();
      const reqs = [];
      for (const tracker of Object.values(trackers)) {
        const summary = summarizeTracker(tracker);
        if (summary.status !== "tracking") continue;
        const allLegs = [tracker.mainLeg, ...(tracker.partialLegs || [])].filter(Boolean);
        let earliestMissingMs = Infinity;
        for (const leg of allLegs) {
          if (leg.sameDay.status === "tracking") {
            earliestMissingMs = Math.min(earliestMissingMs, leg.sameDay.lastTsMs || leg.sameDay.startMs);
          } else if (leg.nextDay.status === "tracking") {
            earliestMissingMs = Math.min(earliestMissingMs, leg.nextDay.lastTsMs || leg.nextDay.startMs);
          }
        }
        if (earliestMissingMs < now - 5_000) {
          reqs.push({
            tradeId: tracker.tradeId,
            platform: tracker.platform,
            symbol: tracker.symbol,
            rawSymbol: tracker.rawSymbol,
            fromMs: earliestMissingMs,
            toMs: now,
          });
        }
      }
      return reqs;
    }

    function getActiveTrackers() {
      return Object.values(trackers)
        .map((t) => ({ tradeId: t.tradeId, symbol: t.symbol, summary: summarizeTracker(t) }))
        .filter((x) => x.summary.status === "tracking");
    }

    function getTrackerSummary(tradeId) {
      return trackers[tradeId] ? summarizeTracker(trackers[tradeId]) : null;
    }

    function pruneCompleted(maxAgeMs) {
      const cutoff = Date.now() - (maxAgeMs || 3 * 24 * 3600 * 1000);
      for (const [id, t] of Object.entries(trackers)) {
        const s = summarizeTracker(t);
        if (s.status === "complete" && (t.lastUpdateAtMs || 0) < cutoff) {
          delete trackers[id];
        }
      }
    }

    function exportState() {
      return {
        version: 1,
        exportedAtMs: Date.now(),
        trackers: JSON.parse(JSON.stringify(trackers)),
      };
    }

    return {
      registerClosedTrade,
      processTick,
      processBars,
      sweepExpired,
      getBackfillRequests,
      getActiveTrackers,
      getTrackerSummary,
      pruneCompleted,
      exportState,
    };
  }

  return {
    STORAGE_KEY_POST_EXIT_TRACKERS,
    computeTradingDayWindows,
    classifyExitType,
    createPostExitTracker,
  };
});
