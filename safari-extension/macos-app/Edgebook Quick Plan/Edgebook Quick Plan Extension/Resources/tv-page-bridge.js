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
  const DISMISS_STORAGE_KEY = "eb_tv_dismissed_v1";
  let lastEmitHash = "";
  let brokerSourceWithPos = null;
  let posSeenByBroker = false;
  let posSeenByChart = false;
  let activeTradeKey = "";
  let tradeOpenedAt = 0;
  let lastClosedTrade = null;
  let tradeOriginalQty = null;
  let tradeExits = [];
  let linkedHedges = [];
  let seenExecIds = new Set();
  const knownExecIds = new Set();

  const FUTURES_PT_VAL = {
    MNQ: 2, NQ: 20, MES: 5, ES: 50, MYM: 0.5, YM: 5, M2K: 5, RTY: 50, MGC: 10, GC: 100, MCL: 100, CL: 1000,
  };
  const CORRELATED_GROUPS = {
    MNQ: "NASDAQ", NQ: "NASDAQ",
    MES: "SP500", ES: "SP500",
    MYM: "DOW", YM: "DOW",
    M2K: "RUSSELL", RTY: "RUSSELL",
    MGC: "GOLD", GC: "GOLD",
    MCL: "OIL", CL: "OIL",
  };
  function normalizeTicker(raw) {
    if (!raw) return "";
    let s = String(raw).trim().toUpperCase();
    if (s.includes(":")) s = s.split(":").pop() || s;
    s = s.replace(/\s+/g, "").replace(/[12]!$/, "");
    return s;
  }
  function normalizeRootSymbol(raw) {
    const t = normalizeTicker(raw);
    if (!t) return "";
    return t.replace(/[FGHJKMNQUVXZ]\d{1,4}$/, "") || t;
  }
  function pointValueFor(raw) {
    const r = normalizeRootSymbol(raw);
    return (r && FUTURES_PT_VAL[r]) || 1;
  }
  function correlatedGroupFor(raw) {
    const r = normalizeRootSymbol(raw);
    return (r && CORRELATED_GROUPS[r]) || null;
  }
  const dismissedExecIds = new Set();
  let dismissedAt = 0;
  let dismissedPosKey = "";
  let flatTicks = 0;
  let resetGeneration = 0;
  let lastResetToken = 0;

  function loadDismissState() {
    try {
      const raw = window.sessionStorage.getItem(DISMISS_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.at === "number") dismissedAt = parsed.at;
      if (parsed && typeof parsed.posKey === "string") dismissedPosKey = parsed.posKey;
      if (Array.isArray(parsed?.execIds)) {
        for (const id of parsed.execIds) if (typeof id === "string") dismissedExecIds.add(id);
      }
    } catch { /* ignore */ }
  }
  function saveDismissState() {
    try {
      window.sessionStorage.setItem(
        DISMISS_STORAGE_KEY,
        JSON.stringify({
          at: dismissedAt,
          posKey: dismissedPosKey,
          execIds: Array.from(dismissedExecIds).slice(-80),
        }),
      );
    } catch { /* ignore */ }
  }
  loadDismissState();
  let cachedState = {
    instrument: null,
    direction: null,
    entryPrice: null,
    exitPrice: null,
    exitOrderType: null,
    exitQty: null,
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
      let cleaned = v.replace(/[,\s$€£₹¥]/g, "").replace(/[−–—]/g, "-");
      const paren = /^\(([^)]+)\)$/.exec(cleaned);
      if (paren) cleaned = `-${paren[1]}`;
      const m = /-?\d+(?:\.\d+)?/.exec(cleaned);
      if (!m) return null;
      const n = Number(m[0]);
      return Number.isFinite(n) ? n : null;
    }
    return null;
  }

  /** Reject impossible P&L values that are actually instrument price levels (e.g. Take Profit 27123.25). */
  function safePnlNum(v, refPrices = []) {
    const n = num(v);
    if (n === null) return null;
    for (const rp of refPrices) {
      if (rp != null && rp > 100 && Math.abs(n - rp) < 1e-4) return null;
    }
    return n;
  }

  function emit(next) {
    const merged = { ...cachedState, ...next, resetToken: lastResetToken, capturedAt: Date.now() };
    const { capturedAt: _ts, resetToken: _rt, ...comp } = merged;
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

  function ingestOrdersAndPositions(positions, orders, executions, sourceOwner = null) {
    const patch = {};
    let hasPos = false;

    const posQtyOf = (p) => num(p?.qty) ?? num(p?.size) ?? num(p?.quantity) ?? num(p?.netQty) ?? num(p?.contracts);

    if (Array.isArray(positions)) {
      const active = positions.find((p) => {
        if (!p || typeof p !== "object") return false;
        const st = String(p.status || p.state || "").toLowerCase();
        if (/closed|flat|inactive/.test(st)) return false;
        const q = posQtyOf(p);
        if (q !== null) return q !== 0;
        const upl = num(p.unrealizedPl ?? p.unrealized_pl ?? p.unrealizedPnl);
        return upl !== null && upl !== 0;
      });
      if (active) {
        const q = posQtyOf(active);
        const dir = sideToDir(active.side) || (q !== null && q < 0 ? "short" : q !== null && q > 0 ? "long" : null);
        const entry = num(active.avgPrice) ?? num(active.avg_price) ?? num(active.avgFillPrice) ?? num(active.entryPrice) ?? num(active.price);
        const sym = active.symbol || active.instrument || active.ticker;
        const candidateKey = `${sym || cachedState.instrument || ""}:${dir || cachedState.direction || ""}:${entry ?? cachedState.entryPrice ?? ""}`;
        if (dismissedPosKey && candidateKey && candidateKey === dismissedPosKey) {
          flatTicks = 0;
          return;
        }
        if (dismissedPosKey && candidateKey && candidateKey !== dismissedPosKey) {
          dismissedPosKey = "";
          saveDismissState();
        }
        flatTicks = 0;
        hasPos = true;
        posSeenByBroker = true;
        if (sourceOwner) brokerSourceWithPos = sourceOwner;
        const sl = num(active.stopLoss) ?? num(active.stop_loss) ?? num(active.sl);
        const tp = num(active.takeProfit) ?? num(active.take_profit) ?? num(active.tp);
        // Never use ambiguous `.profit` alone as P&L when it matches TP/entry price
        const pl = safePnlNum(
          active.unrealizedPl ?? active.unrealized_pl ?? active.unrealizedPnl ?? active.realizedPl ?? active.pl ?? active.pnl,
          [tp, sl, entry],
        );
        if (sym) patch.instrument = String(sym);
        if (dir) patch.direction = dir;
        if (entry !== null) patch.entryPrice = entry;
        if (sl !== null) patch.stopLoss = sl;
        if (tp !== null) patch.takeProfit = tp;
        if (q !== null && q !== 0) {
          const absQ = Math.abs(q);
          patch.quantity = absQ;
          const nextKey = `${sym || cachedState.instrument || ""}:${dir || cachedState.direction || ""}:${entry ?? cachedState.entryPrice ?? ""}`;
          if (nextKey && nextKey !== activeTradeKey) {
            activeTradeKey = nextKey;
            tradeOpenedAt = Date.now();
            lastClosedTrade = null;
            tradeOriginalQty = absQ;
            tradeExits = [];
            linkedHedges = [];
            seenExecIds = new Set();
            if (sl === null) patch.stopLoss = null;
            if (tp === null) patch.takeProfit = null;
            patch.buyStop = null;
            patch.sellStop = null;
            patch.buyLimit = null;
            patch.sellLimit = null;
          } else if (tradeOriginalQty === null || absQ > tradeOriginalQty) {
            tradeOriginalQty = absQ;
          }
          patch.originalQuantity = tradeOriginalQty;
          patch.remainingQuantity = absQ;
          patch.entryAt = tradeOpenedAt || Date.now();
        }
        if (pl !== null) patch.pnl = pl;
        patch.isOpen = true;
        patch.exitPrice = null;
        patch.exitOrderType = null;
        patch.exitQty = null;
        patch.closedAt = null;
        patch.sourceKind = "position";
      } else {
        if (dismissedPosKey && !posSeenByChart) {
          flatTicks++;
          if (flatTicks >= 4) {
            dismissedPosKey = "";
            flatTicks = 0;
            saveDismissState();
          }
        }
        if (
          cachedState.isOpen &&
          !hasPos &&
          ((sourceOwner && sourceOwner === brokerSourceWithPos) ||
            sourceOwner === "net" ||
            !brokerSourceWithPos ||
            (Array.isArray(executions) && executions.length > 0))
        ) {
          const closedAt = Date.now();
          lastClosedTrade = {
            key: activeTradeKey,
            instrument: cachedState.instrument,
            direction: cachedState.direction,
            entryPrice: cachedState.entryPrice,
            openedAt: tradeOpenedAt,
            closedAt,
          };
          patch.isOpen = false;
          patch.closedAt = closedAt;
          brokerSourceWithPos = null;
          posSeenByBroker = false;
        }
      }
    }

    if (Array.isArray(orders)) {
      const activeDir = patch.direction ?? cachedState.direction;
      const activeEntry = patch.entryPrice ?? cachedState.entryPrice;
      const activeLive = patch.livePrice ?? cachedState.livePrice;
      const activeQty = patch.quantity ?? cachedState.quantity ?? null;
      const isActiveOpen = hasPos || cachedState.isOpen;
      let explicitSl = patch.stopLoss ?? null;
      let explicitTp = patch.takeProfit ?? null;
      const candidateProtectiveStops = [];
      const candidateTargets = [];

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

        if (isActiveOpen) {
          if (sl !== null && explicitSl == null) explicitSl = sl;
          if (tp !== null && explicitTp == null) explicitTp = tp;
          if (q !== null && q > 0 && patch.quantity == null) patch.quantity = q;
          if (o.symbol && !patch.instrument) patch.instrument = String(o.symbol);
        }

        const isOppositeSide = Boolean(isActiveOpen && activeDir && dir && dir !== activeDir);
        const isExplicitProtective = Boolean(o.parentId || o.isStopLoss || o.reduceOnly || o.reduce_only);
        const isProtectiveStopPrice = (p) => {
          if (p === null) return false;
          if (activeEntry == null || !activeDir) return false;
          if (activeDir === "long") return p < activeEntry || (activeLive != null && p >= activeEntry && p < activeLive);
          return p > activeEntry || (activeLive != null && p <= activeEntry && p > activeLive);
        };
        const isTargetLimitPrice = (p) => {
          if (p === null) return false;
          if (activeEntry == null || !activeDir) return false;
          return activeDir === "long" ? p > activeEntry : p < activeEntry;
        };

        if (isActiveOpen && (/stop_loss|stoploss|\bsl\b/.test(type) || (isExplicitProtective && /stop/.test(type)))) {
          if (stopP !== null && explicitSl == null) explicitSl = stopP;
        } else if (isActiveOpen && (/take_profit|takeprofit|\btp\b/.test(type) || (isExplicitProtective && /limit/.test(type)))) {
          if (limitP !== null && explicitTp == null) explicitTp = limitP;
        } else if (isActiveOpen && isOppositeSide && /stop/.test(type) && isProtectiveStopPrice(stopP) && (q === null || activeQty === null || q <= activeQty)) {
          candidateProtectiveStops.push(stopP);
        } else if (isActiveOpen && isOppositeSide && /limit/.test(type) && isTargetLimitPrice(limitP) && (q === null || activeQty === null || q <= activeQty)) {
          candidateTargets.push(limitP);
        } else if (/stop/.test(type) && stopP !== null) {
          if (dir === "long" && patch.buyStop == null) patch.buyStop = stopP;
          else if (dir === "short" && patch.sellStop == null) patch.sellStop = stopP;
        } else if (/limit/.test(type) && limitP !== null) {
          if (dir === "long" && patch.buyLimit == null) patch.buyLimit = limitP;
          else if (dir === "short" && patch.sellLimit == null) patch.sellLimit = limitP;
        }
      }

      if (isActiveOpen) {
        if (explicitSl !== null) {
          patch.stopLoss = explicitSl;
        } else if (candidateProtectiveStops.length > 0 && activeEntry != null) {
          // If multiple unparented opposite-side stops exist, pick the closest protective stop rather than first-seen
          candidateProtectiveStops.sort((a, b) => Math.abs(a - activeEntry) - Math.abs(b - activeEntry));
          patch.stopLoss = candidateProtectiveStops[0];
        } else if (Array.isArray(orders) && cachedState.stopLoss != null && !("stopLoss" in patch)) {
          // Working orders snapshot confirmed SL was removed
          patch.stopLoss = null;
        }
        if (explicitTp !== null) {
          patch.takeProfit = explicitTp;
        } else if (candidateTargets.length > 0 && activeEntry != null) {
          candidateTargets.sort((a, b) => Math.abs(a - activeEntry) - Math.abs(b - activeEntry));
          patch.takeProfit = candidateTargets[0];
        } else if (Array.isArray(orders) && cachedState.takeProfit != null && !("takeProfit" in patch)) {
          // Working orders snapshot confirmed TP was removed
          patch.takeProfit = null;
        }
      }
    }

    if (Array.isArray(executions)) {
      for (const ex of executions) {
        if (!ex || typeof ex !== "object") continue;
        const rawTime = num(ex.time) ?? num(ex.timestamp);
        const exAt = rawTime != null ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : null;
        const exP = num(ex.price) ?? num(ex.avgPrice) ?? num(ex.avgFillPrice) ?? num(ex.execPrice) ?? num(ex.fillPrice);
        const exQ = Math.abs(num(ex.qty) ?? num(ex.quantity) ?? 1) || 1;
        const kid = String(ex.id ?? ex.execId ?? ex.executionId ?? `${ex.orderId || ""}:${exAt ?? ""}:${exP ?? ""}:${exQ}`);
        knownExecIds.add(kid);
      }
    }

    // Track actual closing/reducing executions (exact symbol match for partial/final exits; correlated different-symbol opposite-side executions recorded separately as linkedHedges)
    const canMatchRecentClose = Boolean(!hasPos && !cachedState.isOpen && lastClosedTrade && Date.now() - lastClosedTrade.closedAt < 60_000);
    const activeDir = patch.direction ?? cachedState.direction ?? lastClosedTrade?.direction ?? null;
    const activeInst = patch.instrument ?? cachedState.instrument ?? lastClosedTrade?.instrument ?? null;
    const activeEntry = patch.entryPrice ?? cachedState.entryPrice ?? lastClosedTrade?.entryPrice ?? null;
    const activeTicker = normalizeTicker(activeInst);
    const activeRoot = normalizeRootSymbol(activeInst);
    const activeGroup = correlatedGroupFor(activeRoot);
    let addedExit = false;
    let addedHedge = false;

    if ((hasPos || cachedState.isOpen || canMatchRecentClose) && Array.isArray(executions) && executions.length > 0) {
      const minExecAt = (tradeOpenedAt || lastClosedTrade?.openedAt || 0) - 5_000;
      for (const ex of executions) {
        if (!ex || typeof ex !== "object") continue;
        const exSide = sideToDir(ex.side);
        if (activeDir && exSide && exSide === activeDir) continue; // opening/scaling in, not an exit or hedge
        const exSym = ex.symbol || ex.instrument || ex.ticker;
        const exTicker = normalizeTicker(exSym);
        const exRoot = normalizeRootSymbol(exSym);
        const isSameSymbol = !activeTicker || !exTicker || exTicker === activeTicker || (activeRoot && exRoot && exRoot === activeRoot);
        const isCorrelatedHedge = !isSameSymbol && activeGroup && correlatedGroupFor(exRoot) === activeGroup;
        if (!isSameSymbol && !isCorrelatedHedge) continue;
        const exPrice = num(ex.price) ?? num(ex.avgPrice) ?? num(ex.avgFillPrice) ?? num(ex.execPrice) ?? num(ex.fillPrice);
        if (exPrice === null) continue;
        const exQty = Math.abs(num(ex.qty) ?? num(ex.quantity) ?? 1) || 1;
        const rawTime = num(ex.time) ?? num(ex.timestamp);
        const parsedExAt = rawTime != null ? (rawTime < 1e12 ? rawTime * 1000 : rawTime) : null;
        // Event times must reflect the real moment the user acted, not delayed Indicative bar timestamps
        const nowMs = Date.now();
        const exAt = parsedExAt != null && Math.abs(nowMs - parsedExAt) <= 60_000 ? parsedExAt : nowMs;
        if (minExecAt > 0 && rawTime != null && exAt < minExecAt) continue;
        if (dismissedAt > 0 && (rawTime != null ? exAt <= dismissedAt : (tradeOpenedAt <= dismissedAt && Date.now() - dismissedAt < 60_000))) continue;
        const exId = String(ex.id ?? ex.execId ?? ex.executionId ?? `${ex.orderId || ""}:${exRoot || ""}:${rawTime != null ? exAt : ""}:${exPrice}:${exQty}`);
        knownExecIds.add(exId);
        if (seenExecIds.has(exId) || dismissedExecIds.has(exId)) continue;
        seenExecIds.add(exId);
        const rawExPl = safePnlNum(ex.pl ?? ex.realizedPl ?? ex.pnl, [exPrice]);
        const ptVal = pointValueFor(exRoot || activeRoot);
        const derivedPl =
          rawExPl !== null
            ? rawExPl
            : isSameSymbol && activeEntry != null && activeDir
              ? Math.round((activeDir === "long" ? exPrice - activeEntry : activeEntry - exPrice) * exQty * ptVal * 100) / 100
              : null;
        const rawKind = String(ex.orderType ?? ex.type ?? ex.exitReason ?? ex.reason ?? "").toLowerCase();
        const exitKind = /trail/.test(rawKind)
          ? "trailed-sl"
          : /stop_loss|stoploss|\bsl\b|stop/.test(rawKind)
            ? "sl"
            : /take_profit|takeprofit|\btp\b|limit/.test(rawKind)
              ? "tp"
              : /market|manual/.test(rawKind)
                ? "manual"
                : null;
        if (isCorrelatedHedge) {
          linkedHedges.push({
            id: exId,
            orderId: ex.orderId ?? null,
            symbol: exTicker || exRoot,
            rootSymbol: exRoot,
            side: exSide || (activeDir === "long" ? "short" : "long"),
            price: exPrice,
            qty: exQty,
            pnl: rawExPl,
            pointValue: ptVal,
            at: exAt,
            kind: exitKind,
          });
          addedHedge = true;
        } else {
          tradeExits.push({
            id: exId,
            orderId: ex.orderId ?? null,
            symbol: exTicker || activeRoot || undefined,
            price: exPrice,
            qty: exQty,
            pnl: derivedPl,
            at: exAt,
            kind: exitKind,
          });
          addedExit = true;
        }
      }
    }

    // Retain partial-close realized P&L + linked hedges across positions-only updates (even when executions are omitted)
    if (tradeExits.length > 0 && (addedExit || hasPos)) {
      patch.partialExits = tradeExits.slice();
      const realizedSum = tradeExits.reduce((s, e) => (e.pnl != null ? s + e.pnl : s), 0);
      if (tradeExits.some((e) => e.pnl != null)) {
        patch.realizedPnl = Math.round(realizedSum * 100) / 100;
        const remQty = patch.remainingQuantity ?? cachedState.remainingQuantity ?? patch.quantity ?? cachedState.quantity ?? null;
        const hasPartialReduction = hasPos && tradeOriginalQty !== null && remQty !== null && remQty < tradeOriginalQty;
        if (hasPartialReduction) {
          const unrl = patch.pnl ?? cachedState.unrealizedPnl ?? null;
          if (unrl !== null) {
            patch.unrealizedPnl = unrl;
            patch.pnl = Math.round((patch.realizedPnl + unrl) * 100) / 100;
          }
        }
      }
    }
    if (linkedHedges.length > 0 && (addedHedge || hasPos)) {
      patch.linkedHedges = linkedHedges.slice();
    }
    if (hasPos && activeRoot) {
      const primaryRemQty = patch.remainingQuantity ?? patch.quantity ?? cachedState.remainingQuantity ?? cachedState.quantity ?? 0;
      const primaryPt = pointValueFor(activeRoot);
      const primarySign = activeDir === "long" ? 1 : activeDir === "short" ? -1 : 0;
      const primaryDollarPerPt = primarySign * Math.max(0, primaryRemQty) * primaryPt;
      const hedgeDollarPerPt = linkedHedges.reduce((sum, h) => sum + (h.side === "long" ? 1 : -1) * h.qty * h.pointValue, 0);
      const netDollarPerPoint = Math.round((primaryDollarPerPt + hedgeDollarPerPt) * 100) / 100;
      patch.netExposure = {
        primarySymbol: activeRoot,
        primaryPointValue: primaryPt,
        primaryRemainingQty: primaryRemQty,
        netDollarPerPoint,
        netEquivalentPrimaryContracts: primaryPt > 0 ? Math.round((netDollarPerPoint / primaryPt) * 1000) / 1000 : 0,
      };
    }

    if (!hasPos && (cachedState.isOpen || canMatchRecentClose)) {
      if (tradeExits.length > 0) {
        const totalQty = tradeExits.reduce((s, e) => s + e.qty, 0);
        const weighted = totalQty > 0 ? tradeExits.reduce((s, e) => s + e.price * e.qty, 0) / totalQty : tradeExits[tradeExits.length - 1].price;
        const lastExit = tradeExits[tradeExits.length - 1];
        patch.exitPrice = Math.round(weighted * 10000) / 10000;
        patch.exitQty = totalQty;
        if (lastExit?.kind) patch.exitOrderType = lastExit.kind;
        const plSum = tradeExits.reduce((s, e) => (e.pnl != null ? s + e.pnl : s), 0);
        if (tradeExits.some((e) => e.pnl != null)) patch.pnl = Math.round(plSum * 100) / 100;
        patch.partialExits = tradeExits.slice();
        patch.linkedHedges = linkedHedges.length ? linkedHedges.slice() : undefined;
        patch.realizedPnl = Math.round(plSum * 100) / 100;
        patch.unrealizedPnl = 0;
        patch.remainingQuantity = 0;
        patch.entryAt = tradeOpenedAt || lastClosedTrade?.openedAt || null;
        patch.closedAt = lastExit?.at || patch.closedAt || Date.now();
        patch.isOpen = false;
        brokerSourceWithPos = null;
        posSeenByBroker = false;
      }
    }

    if (Object.keys(patch).length > 0) emit(patch);
  }

  function inspectJsonPayload(data, depth = 0) {
    if (!data || depth > 4) return;
    if (typeof data === "string") {
      if ((data.startsWith("{") || data.startsWith("[")) && data.length < 250000) {
        try { inspectJsonPayload(JSON.parse(data), depth + 1); } catch { /* ignore */ }
      }
      return;
    }
    if (typeof data !== "object") return;

    // TradingView WebSocket real-time quote packet: { m: "qsd", p: ["qs_...", { n: "SYM", v: { lp: 27149 } }] }
    if (data.m === "qsd" && Array.isArray(data.p) && data.p[1]?.v) {
      const lp = num(data.p[1].v.lp);
      if (lp !== null && (!cachedState.instrument || !data.p[1].n || String(data.p[1].n).includes(cachedState.instrument.split(":").pop()))) {
        emit({ livePrice: lp });
      }
      return;
    }

    const d = data.d && typeof data.d === "object" ? data.d : data.result && typeof data.result === "object" ? data.result : data;
    const positions = Array.isArray(d.positions) ? d.positions : Array.isArray(data.positions) ? data.positions : null;
    const orders = Array.isArray(d.orders) ? d.orders : Array.isArray(data.orders) ? data.orders : null;
    const executions = Array.isArray(d.executions) ? d.executions : Array.isArray(data.executions) ? data.executions : null;
    if (positions || orders || executions) {
      ingestOrdersAndPositions(positions, orders, executions, "net");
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
    } else if (depth < 4) {
      for (const k of ["d", "result", "content", "text", "payload", "data", "p"]) {
        if (k in data && data[k] != null) {
          if (Array.isArray(data[k])) {
            for (const item of data[k].slice(0, 6)) inspectJsonPayload(item, depth + 1);
          } else {
            inspectJsonPayload(data[k], depth + 1);
          }
        }
      }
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
          const gen = resetGeneration;
          p.then((res) => {
            if (gen !== resetGeneration || !res || !res.ok) return;
            res.clone().json().then((j) => {
              if (gen === resetGeneration) inspectJsonPayload(j);
            }).catch(() => {});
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
      const gen = resetGeneration;
      this.addEventListener("load", () => {
        if (gen !== resetGeneration) return;
        try {
          if (this.responseText && (this.responseText.startsWith("{") || this.responseText.startsWith("["))) {
            inspectJsonPayload(JSON.parse(this.responseText));
          }
        } catch { /* ignore */ }
      });
    }
    return origSend.apply(this, args);
  };

  // 3. Passive WebSocket tap (handles ~m~LEN~m~ framed pushstream updates + real-time quotes)
  function parsePushStreamFrames(raw) {
    if (typeof raw !== "string") return [];
    const out = [];
    if (raw.startsWith("~m~")) {
      const parts = raw.split(/~m~\d+~m~/);
      for (const part of parts) {
        const s = part.trim();
        if (s.startsWith("{") || s.startsWith("[")) {
          try { out.push(JSON.parse(s)); } catch { /* ignore */ }
        }
      }
      return out;
    }
    const idx = raw.indexOf("{");
    if (idx >= 0) {
      try { out.push(JSON.parse(raw.slice(idx))); } catch { /* ignore */ }
    }
    return out;
  }

  try {
    const OrigWS = window.WebSocket;
    if (typeof OrigWS === "function") {
      window.WebSocket = function (...wsArgs) {
        const ws = new OrigWS(...wsArgs);
        ws.addEventListener("message", (ev) => {
          try {
            if (typeof ev.data !== "string") return;
            if (!/position|order|execution|avgPrice|avg_price|unrealizedPl|stopLoss|takeProfit|"qsd"/i.test(ev.data)) return;
            for (const msg of parsePushStreamFrames(ev.data)) {
              inspectJsonPayload(msg);
            }
          } catch { /* ignore */ }
        });
        return ws;
      };
      window.WebSocket.prototype = OrigWS.prototype;
      Object.assign(window.WebSocket, OrigWS);
    }
  } catch { /* ignore */ }

  // 4. React Fiber / TradingView global probe (supports sync arrays, WatchedValue, hooks/contexts, Promise Broker APIs)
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

  const BROKER_KEY_RE = /^(?:_?broker|_?activeBroker|_?trading(?:Controller)?|_?accountManager|_?paperTrading|_?adapter|_?service|_?manager|_?store|_?state|_?model|_?value|activeChartWidget|chartWidget|widget|props|memoizedProps|memoizedState|stateNode|current|next|firstContext|dependencies|memoizedValue|_value|positions|orders|executions)$/i;

  function probeBrokerObject(obj, depth = 0, seen = new Set(), stats = { count: 0 }) {
    if (!obj || typeof obj !== "object" || depth > 5 || stats.count > 420 || seen.has(obj)) return;
    if (obj === window || obj === document || (typeof Node !== "undefined" && obj instanceof Node)) return;
    seen.add(obj);
    stats.count++;

    const rawPos = unwrapVal(obj.positions) || unwrapVal(obj._positions) || unwrapVal(obj.positionsWV);
    const rawOrd = unwrapVal(obj.orders) || unwrapVal(obj._orders) || unwrapVal(obj.ordersWV);
    if (rawPos || rawOrd) {
      ingestOrdersAndPositions(rawPos, rawOrd, unwrapVal(obj.executions) || unwrapVal(obj._executions), obj);
    }

    if (typeof obj.positions === "function" || typeof obj.orders === "function" || typeof obj.executions === "function") {
      try {
        const gen = resetGeneration;
        const posP = typeof obj.positions === "function" ? Promise.resolve(obj.positions()).catch(() => null) : Promise.resolve(null);
        const ordP = typeof obj.orders === "function" ? Promise.resolve(obj.orders()).catch(() => null) : Promise.resolve(null);
        const exP =
          typeof obj.executions === "function"
            ? Promise.resolve(cachedState.instrument ? obj.executions(cachedState.instrument) : obj.executions())
                .catch(() => (typeof obj.executions === "function" ? Promise.resolve(obj.executions()).catch(() => null) : null))
            : Promise.resolve(null);
        Promise.all([posP, ordP, exP]).then(([pos, ord, ex]) => {
          if (gen !== resetGeneration) return;
          if (Array.isArray(pos) || Array.isArray(ord) || Array.isArray(ex)) {
            ingestOrdersAndPositions(Array.isArray(pos) ? pos : null, Array.isArray(ord) ? ord : null, Array.isArray(ex) ? ex : null, obj);
          }
        }).catch(() => {});
      } catch { /* ignore */ }
    }

    let keys = [];
    try { keys = Object.keys(obj); } catch { return; }
    for (const k of keys) {
      if (!BROKER_KEY_RE.test(k) && !/broker|trading|paper|account|position|order/i.test(k)) continue;
      try {
        const val = obj[k];
        if (val && typeof val === "object") {
          probeBrokerObject(val, depth + 1, seen, stats);
        } else if (typeof val === "function" && (k === "activeBroker" || k === "broker" || k === "value" || k === "activeChartWidget" || k === "tradingController")) {
          const b = val.call(obj);
          if (b && typeof b === "object") probeBrokerObject(b, depth + 1, seen, stats);
        }
      } catch { /* ignore */ }
    }
  }

  function walkReactHooksAndContext(cur, seen, stats) {
    let hook = cur.memoizedState;
    let hCount = 0;
    while (hook && hCount < 16) {
      if (hook.memoizedState && typeof hook.memoizedState === "object") {
        probeBrokerObject(hook.memoizedState, 0, seen, stats);
      }
      hook = hook.next;
      hCount++;
    }
    let ctx = cur.dependencies?.firstContext;
    let cCount = 0;
    while (ctx && cCount < 16) {
      if (ctx.memoizedValue && typeof ctx.memoizedValue === "object") {
        probeBrokerObject(ctx.memoizedValue, 0, seen, stats);
      }
      ctx = ctx.next;
      cCount++;
    }
  }

  function probeReactBrokerState() {
    try {
      const seen = new Set();
      const stats = { count: 0 };
      if (window.TradingView) probeBrokerObject(window.TradingView, 0, seen, stats);
      if (window._exposed_chartWidgetCollection) probeBrokerObject(window._exposed_chartWidgetCollection, 0, seen, stats);

      const roots = document.querySelectorAll(
        '#bottom-area, [data-name="bottom-area"], [class*="bottom-widgetbar"], [class*="trading"], [class*="chart-gui-wrapper"], [class*="buySell"], [class*="layout"], #root > div, body > div',
      );
      for (const el of roots) {
        const fiberKey = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
        if (!fiberKey) continue;
        let cur = el[fiberKey];
        let steps = 0;
        while (cur && steps < 65) {
          if (cur.memoizedProps) probeBrokerObject(cur.memoizedProps, 0, seen, stats);
          if (cur.memoizedState) probeBrokerObject(cur.memoizedState, 0, seen, stats);
          walkReactHooksAndContext(cur, seen, stats);
          cur = cur.return;
          steps++;
        }
      }
    } catch { /* ignore */ }
  }

  function resolveActiveWidget() {
    const coll = window._exposed_chartWidgetCollection;
    if (!coll) return null;
    try {
      if (typeof coll.activeChartWidget === "function") {
        const w = coll.activeChartWidget();
        return w?.value?.() ?? w;
      }
      const raw = coll.activeChartWidget?.value?.() ?? coll.activeChartWidget;
      if (raw) return raw;
      if (typeof coll.getAll === "function") {
        const all = coll.getAll();
        if (Array.isArray(all) && all[0]) return all[0];
      }
    } catch { /* ignore */ }
    return null;
  }

  function mapClientYToChartPrice(clientY, model) {
    try {
      if (!Number.isFinite(clientY) || !model) return null;
      const pane = model.mainPane?.() ?? model.panes?.()?.[0];
      const ps = pane?.defaultPriceScale?.() ?? model.mainSeries?.()?.priceScale?.();
      const firstVal = model.mainSeries?.()?.firstValue?.();
      if (!ps || typeof ps.coordinateToPrice !== "function" || firstVal == null) return null;
      const paneEl =
        document.querySelector('[class*="chart-markup-table"] [class*="pane"] canvas') ||
        document.querySelector('[class*="chart-gui-wrapper"] canvas');
      if (!paneEl) return null;
      const rect = paneEl.getBoundingClientRect();
      if (!rect || rect.height <= 0) return null;
      const price = num(ps.coordinateToPrice(clientY - rect.top, firstVal));
      return price !== null && price > 0 ? Math.round(price * 10000) / 10000 : null;
    } catch {
      return null;
    }
  }

  function probeChartModel(pillYs) {
    try {
      const patch = {};
      const widget = resolveActiveWidget();
      const model = widget?.model?.() ?? widget?._model;
      if (widget) {
        const seen = new Set();
        probeBrokerObject(widget, 0, seen, { count: 0 });
      }
      if (model) {
        const mainSeries = model.mainSeries?.();
        const sym = mainSeries?.symbol?.() || mainSeries?.actualSymbol?.();
        if (sym) patch.instrument = String(sym);
        const lastBar = mainSeries?.bars?.()?.last?.();
        const closeP = num(lastBar?.value?.[4] ?? lastBar?.close);
        if (closeP !== null) patch.livePrice = closeP;

        if (Array.isArray(pillYs) && pillYs.length > 0) {
          const mapped = {};
          for (const item of pillYs) {
            if (!item || item.id == null || !Number.isFinite(item.centerY)) continue;
            const pr = mapClientYToChartPrice(item.centerY, model);
            if (pr !== null) mapped[item.id] = pr;
          }
          if (Object.keys(mapped).length > 0) patch.coordPrices = mapped;
        }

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
          // Never treat static Risk/Reward drawing tools or historical execution arrows as live positions
          if (/exec|arrow|history|journal|riskreward/i.test(ctor)) continue;
          if (/linetool/i.test(ctor) && !/positionline/i.test(ctor)) continue;
          const title = typeof src.title === "function" ? String(src.title() || "") : String(src._title || "");
          const data = src._data || src._position || src._order || null;
          if (/position|order/i.test(ctor) || /position|order|stop|profit/i.test(title) || data) {
            const d = data || src;
            const entry = num(d.avgPrice ?? d.avg_price ?? d.entryPrice ?? d.price ?? src.price?.() ?? d._points?.[0]?.price ?? src.points?.()?.[0]?.price);
            const qty = num(d.qty ?? d.quantity ?? d.netQty);
            const sl = num(d.stopLoss ?? d.sl);
            const tp = num(d.takeProfit ?? d.tp);
            // NEVER read `.profit` here because drawing/order objects store TP price in `.profit`
            const pl = safePnlNum(d.unrealizedPl ?? d.unrealized_pl ?? d.unrealizedPnl ?? d.pl ?? d.pnl, [tp, sl, entry]);
            const dir = sideToDir(d.side) || (qty !== null && qty < 0 ? "short" : qty !== null && qty > 0 ? "long" : null);
            if ((/position/i.test(ctor) || src._position) && !/order|closed/i.test(ctor) && (qty === null || qty !== 0)) {
              const candSym = patch.instrument ?? cachedState.instrument ?? "";
              const candKey = `${candSym}:${dir ?? cachedState.direction ?? ""}:${entry ?? cachedState.entryPrice ?? ""}`;
              if (dismissedPosKey && candKey === dismissedPosKey) continue;
              foundPos = true;
              patch.isOpen = true;
              if (entry !== null && patch.entryPrice == null) patch.entryPrice = entry;
              if (qty !== null && qty !== 0 && patch.quantity == null) patch.quantity = Math.abs(qty);
              if (pl !== null) patch.pnl = pl;
              if (dir && !patch.direction) patch.direction = dir;
              if (sl !== null) patch.stopLoss = sl;
              if (tp !== null) patch.takeProfit = tp;
            } else if ((foundPos || cachedState.isOpen) && /take\s*profit|\btp\b/i.test(title) && entry !== null) {
              patch.takeProfit = entry;
            } else if ((foundPos || cachedState.isOpen) && /stop\s*loss|\bsl\b/i.test(title) && entry !== null) {
              patch.stopLoss = entry;
            } else if (/buy\s*stop/i.test(title) && entry !== null) {
              patch.buyStop = entry;
            } else if (/sell\s*stop/i.test(title) && entry !== null) {
              patch.sellStop = entry;
            }
          }
        }
        if (foundPos) {
          patch.sourceKind = "position";
          patch.isOpen = true;
          patch.exitPrice = null;
          patch.closedAt = null;
          posSeenByChart = true;
        } else if (cachedState.isOpen && posSeenByChart && !posSeenByBroker) {
          patch.isOpen = false;
          patch.closedAt = Date.now();
          posSeenByChart = false;
        }
      }

      if (Object.keys(patch).length > 0) emit(patch);
    } catch { /* ignore */ }
  }

  window.addEventListener("message", (ev) => {
    if (!ev.data || ev.data.source !== "edgebook-quick-plan-content") return;
    if (ev.data.type === "clear-tv-dismiss") {
      dismissedPosKey = "";
      flatTicks = 0;
      saveDismissState();
      return;
    }
    if (ev.data.type === "reset-tv-trade") {
      if (typeof ev.data.resetToken === "number" && ev.data.resetToken > lastResetToken) {
        lastResetToken = ev.data.resetToken;
      }
      if (ev.data.dismissCurrent !== false) {
        dismissedAt = Date.now();
        for (const id of seenExecIds) dismissedExecIds.add(id);
        for (const id of knownExecIds) dismissedExecIds.add(id);
        if (cachedState.isOpen && (cachedState.direction || cachedState.entryPrice != null)) {
          dismissedPosKey = `${cachedState.instrument || ""}:${cachedState.direction || ""}:${cachedState.entryPrice ?? ""}`;
        } else if (lastClosedTrade && (lastClosedTrade.direction || lastClosedTrade.entryPrice != null)) {
          dismissedPosKey = `${lastClosedTrade.instrument || ""}:${lastClosedTrade.direction || ""}:${lastClosedTrade.entryPrice ?? ""}`;
        } else {
          dismissedPosKey = "";
        }
        saveDismissState();
      }
      resetGeneration++;
      seenExecIds = new Set();
      tradeExits = [];
      linkedHedges = [];
      tradeOriginalQty = null;
      lastClosedTrade = null;
      brokerSourceWithPos = null;
      posSeenByBroker = false;
      posSeenByChart = false;
      flatTicks = 0;
      activeTradeKey = "";
      tradeOpenedAt = 0;
      lastEmitHash = "";
      cachedState = {
        instrument: cachedState.instrument,
        direction: null,
        entryPrice: null,
        exitPrice: null,
        exitOrderType: null,
        exitQty: null,
        stopLoss: null,
        takeProfit: null,
        buyStop: null,
        sellStop: null,
        buyLimit: null,
        sellLimit: null,
        quantity: null,
        pnl: null,
        livePrice: cachedState.livePrice,
        isOpen: false,
        realizedPnl: null,
        unrealizedPnl: null,
        partialExits: undefined,
        linkedHedges: undefined,
        netExposure: null,
        sourceKind: "bridge",
      };
      return;
    }
    if (ev.data.type === "poll-tv") {
      if (ev.data.force) {
        // Force refresh re-emits fresh detection without clearing protections against dismissed positions/executions
        lastEmitHash = "";
      }
      window.postMessage({ source: MSG_SOURCE, type: "bridge-pong" }, "*");
      probeChartModel(ev.data.pillYs);
      probeReactBrokerState();
      if (Object.values(cachedState).some((v) => v !== null && v !== false && v !== "bridge")) {
        window.postMessage({ source: MSG_SOURCE, type: "tv-state", snapshot: { ...cachedState, resetToken: lastResetToken, capturedAt: Date.now() } }, "*");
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
  }, 1000);
})();
