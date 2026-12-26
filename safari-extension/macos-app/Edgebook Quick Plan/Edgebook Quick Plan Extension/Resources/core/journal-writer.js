/* EdgeBook Silent Trade Capture — Journal Writer, Reconciliation & Resilient Auto-Sync.
 * Maps a completed trade + psychology analysis into an EdgeBook JournalEntry,
 * writes instantly to chrome.storage.local (write-ahead backup), cross-checks against
 * Broker Balance History, supports user edits (notes/emotion/star) + Undo delete,
 * and persists live to the user's Google Drive journal with silent token refresh & retry.
 */
(function (root, factory) {
  const Reconciler =
    typeof module === "object" && module.exports
      ? require("./reconciler.js")
      : root.EdgeBookReconciler;
  const EventModel =
    typeof module === "object" && module.exports
      ? require("./event-model.js")
      : root.EdgeBookEventModel;
  const api = factory(Reconciler, EventModel);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookJournalWriter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Reconciler, EventModel) {
  "use strict";

  const STORAGE_KEY_TRADES = "eb_journal_trades_v1";
  const STORAGE_KEY_SYNC_QUEUE = "eb_sync_queue_v1";
  const STORAGE_KEY_AUTH_TOKEN = "eb_auth_token_v1";
  const STORAGE_KEY_AUTH_USER = "eb_auth_user_v1";
  const STORAGE_KEY_AUTH_SYNCED_AT = "eb_auth_synced_at_v1";
  const STORAGE_KEY_AUTH_EXPIRED = "eb_auth_expired_v1";
  const STORAGE_KEY_SYNC_ORIGIN = "eb_sync_origin_v1";
  const STORAGE_KEY_LAST_SYNC_AT = "eb_last_drive_sync_at_v1";
  const STORAGE_KEY_LAST_SYNC_ERROR = "eb_last_drive_sync_error_v1";
  const STORAGE_KEY_BALANCE_ROWS = "eb_balance_rows_v1";
  const EDGEBOOK_ORIGIN = "https://edgebook-journal.vercel.app";
  const MAX_BALANCE_ROWS = 300;
  const ALLOWED_ORIGIN_RE = /^https:\/\/edgebook-journal\.vercel\.app$|^http:\/\/localhost:\d+$/;

  function mapOutcome(netPnl) {
    if (netPnl > 0.01) return "win";
    if (netPnl < -0.01) return "loss";
    return "breakeven";
  }

  function mapDirection(side) {
    return side === "short" ? "short" : "long";
  }

  /**
   * Convert a completed TradeBuilder record + PsychologyEngine output into
   * an EdgeBook JournalEntry (v3 schema, backward-compatible with v1/v2).
   */
  function fmtHoldDuration(ms) {
    if (typeof ms !== "number" || !Number.isFinite(ms) || ms < 0) return null;
    const totalSec = Math.round(ms / 1000);
    if (totalSec < 60) return `${totalSec}s`;
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m < 60) return s > 0 ? `${m}m ${s}s` : `${m}m`;
    const h = Math.floor(m / 60);
    const rm = m % 60;
    return rm > 0 ? `${h}h ${rm}m` : `${h}h`;
  }

  function toJournalEntry(trade, psychology, postExitTracking) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const res = trade.result || {};
    const rp = trade.riskPlan || {};
    const timing = trade.timing || {};
    const psy = psychology || {};

    const entryTs = EventModel && typeof EventModel.makeTimestamps === "function"
      ? EventModel.makeTimestamps(trade.entryTimeMs || nowMs)
      : null;
    const exitTs = EventModel && typeof EventModel.makeTimestamps === "function"
      ? EventModel.makeTimestamps(trade.exitTimeMs || nowMs)
      : null;

    const entryId = trade.id || `eb_${trade.platform || "auto"}_${nowMs}`;
    const netPnl = typeof res.netPnl === "number" ? res.netPnl : 0;
    const outcome = mapOutcome(netPnl);
    const exitReasonLower =
      trade.exitReason === "TP" ? "tp" : trade.exitReason === "SL" ? "sl" : "manual";
    const holdMs = typeof timing.timeInTradeMs === "number" && Number.isFinite(timing.timeInTradeMs)
      ? timing.timeInTradeMs
      : null;

    // Populate website-native MFE/MAE, stopAdjustments, and partialExits alongside v3 execution memory
    const nativeStopAdjustments = [];
    if (rp.initialSl != null) {
      nativeStopAdjustments.push({
        id: `${entryId}_sl_0`,
        kind: "sl",
        label: "SL 0",
        fromPrice: null,
        toPrice: rp.initialSl,
        move: "initial",
        at: trade.entryTimeMs || nowMs,
        source: "tradingview",
      });
    }
    (trade.slModifications || []).forEach((m, idx) => {
      const toPx = m.toPrice !== undefined ? m.toPrice : m.newPrice;
      if (toPx == null) return;
      nativeStopAdjustments.push({
        id: `${entryId}_sl_${idx + 1}`,
        kind: "sl",
        label: `SL ${idx + 1}`,
        fromPrice: m.fromPrice !== undefined ? m.fromPrice : m.oldPrice ?? null,
        toPrice: toPx,
        move: m.widened
          ? "widen"
          : m.positionBand === "AT_BREAK_EVEN" || m.positionRelativeToEntry === "breakeven"
            ? "breakeven"
            : m.trailed
              ? "trail"
              : "tighten",
        at: m.commitTime || m.tsMs || nowMs,
        source: "tradingview",
      });
    });
    (trade.tpModifications || []).forEach((m, idx) => {
      const toPx = m.toPrice !== undefined ? m.toPrice : m.newPrice;
      if (toPx == null) return;
      nativeStopAdjustments.push({
        id: `${entryId}_tp_${idx + 1}`,
        kind: "tp",
        label: `TP ${idx + 1}`,
        fromPrice: m.fromPrice !== undefined ? m.fromPrice : m.oldPrice ?? null,
        toPrice: toPx,
        at: m.commitTime || m.tsMs || nowMs,
        source: "tradingview",
      });
    });

    const nativePartialExits = (trade.partials || []).map((p, idx) => ({
      id: `${entryId}_partial_${idx + 1}`,
      symbol: trade.symbol || "",
      price: p.price,
      qty: p.qty,
      pnl: typeof p.pnl === "number" ? p.pnl : null,
      at: p.tsMs || nowMs,
      kind: p.classification || null,
    }));

    return {
      // Standard EdgeBook JournalEntry fields (compatible with src/lib/types.ts)
      id: entryId,
      schemaVersion: 3,
      createdAt: trade.exitTimeMs || nowMs,
      updatedAt: nowMs,
      date: (entryTs && entryTs.nyDate) || trade.entryNyDate || (trade.entryTimeUtc ? trade.entryTimeUtc.slice(0, 10) : nowIso.slice(0, 10)),
      entryTime: (entryTs && entryTs.nyTime) || trade.entryNyTime || "",
      exitTime: (exitTs && exitTs.nyTime) || trade.exitNyTime || "",
      holdDuration: holdMs != null ? fmtHoldDuration(holdMs) : null,
      holdMinutes: holdMs != null ? Math.round((holdMs / 60000) * 100) / 100 : null,
      instrument: trade.symbol || "",
      direction: mapDirection(trade.side),
      entryPrice: trade.averageEntry,
      exitPrice: trade.finalExitPrice,
      stopLoss: rp.initialSl != null ? rp.initialSl : rp.finalSl != null ? rp.finalSl : null,
      initialStopLoss: rp.initialSl != null ? rp.initialSl : null,
      takeProfit: rp.initialTp != null ? rp.initialTp : rp.finalTp != null ? rp.finalTp : null,
      initialTakeProfit: rp.initialTp != null ? rp.initialTp : null,
      ...(nativeStopAdjustments.length > 0 ? { stopAdjustments: nativeStopAdjustments } : {}),
      ...(nativePartialExits.length > 0 ? { partialExits: nativePartialExits } : {}),
      ...(res.mfe && typeof res.mfe.money === "number"
        ? {
            maxProfit: res.mfe.money,
            maxProfitPrice: res.mfe.price ?? null,
            maxProfitAt: res.mfe.tsMs ?? null,
          }
        : {}),
      ...(res.mae && typeof res.mae.money === "number"
        ? {
            maxLoss: res.mae.money,
            maxLossPrice: res.mae.price ?? null,
            maxLossAt: res.mae.tsMs ?? null,
          }
        : {}),
      quantity: trade.totalQuantity,
      size: trade.totalQuantity,
      pnl: netPnl,
      rr: res.rMultiple != null ? res.rMultiple : null,
      rMultiple: res.rMultiple != null ? res.rMultiple : undefined,
      fees: res.fees != null ? res.fees : 0,
      exitReason: exitReasonLower,
      reviewStatus: "not_reviewed",
      brokerTradeId: entryId,
      brokerSource: trade.platform === "vest" ? "vest" : "tradingview",
      images: [],
      outcome,
      setup: trade.platform === "vest" ? "Vest Auto-Capture" : "TradingView Auto-Capture",
      tags: Array.isArray(psy.tags) ? psy.tags.slice() : [],
      notes: psy.narrative || "",
      userNotes: "",
      emotionRating: null,
      starred: false,
      ruleBroken: Array.isArray(psy.tags) && psy.tags.includes("BROKEN_RULE"),
      addedToPosition: Boolean(trade.addedToPosition),

      // Extended silent-capture schema (v3) — standardized to America/New_York
      captureSource: {
        platform: trade.platform || "unknown",
        rawSymbol: trade.rawSymbol || trade.symbol || "",
        pointValue: trade.pointValue || 1,
        tickSize: trade.tickSize || null,
        capturedAutomatically: true,
        timezone: "America/New_York",
        entryTimeMs: trade.entryTimeMs,
        entryTimeUtc: trade.entryTimeUtc,
        entryTimeLocal: (entryTs && entryTs.nyIso) || trade.entryTimeLocal,
        entryTimeNy: (entryTs && entryTs.nyTimeSec) || trade.entryNyTime || "",
        exitTimeMs: trade.exitTimeMs,
        exitTimeUtc: trade.exitTimeUtc,
        exitTimeLocal: (exitTs && exitTs.nyIso) || trade.exitTimeLocal,
        exitTimeNy: (exitTs && exitTs.nyTimeSec) || trade.exitNyTime || "",
      },
      execution: {
        orderIds: Array.isArray(trade.orderIds) ? trade.orderIds.slice() : [],
        entries: trade.entries || [],
        initialEntryPrice: trade.initialEntryPrice,
        averageEntry: trade.averageEntry,
        totalQuantity: trade.totalQuantity,
        finalExitPrice: trade.finalExitPrice,
        exitReason: trade.exitReason || "MANUAL",
        exitContext: trade.exitContext || null,
        riskPlan: {
          initialSl: rp.initialSl ?? null,
          initialTp: rp.initialTp ?? null,
          initialSlAddedAtMs: rp.initialSlAddedAtMs ?? null,
          initialTpAddedAtMs: rp.initialTpAddedAtMs ?? null,
          finalSl: rp.finalSl ?? null,
          finalTp: rp.finalTp ?? null,
          initialRiskPoints: rp.initialRiskPoints ?? null,
          initialRiskMoney: rp.initialRiskMoney ?? null,
          plannedRR: rp.plannedRR ?? null,
        },
        slModifications: trade.slModifications || [],
        tpModifications: trade.tpModifications || [],
        partials: trade.partials || [],
        partialsPnlTotal: trade.partialsPnlTotal ?? 0,
        remainderQuantity: trade.remainderQuantity ?? 0,
        remainderPnl: trade.remainderPnl ?? 0,
        scaleIns: trade.scaleIns || [],
        addedToPosition: Boolean(trade.addedToPosition),
        addedToPositionLabel: trade.addedToPositionLabel || null,
        timing: {
          timeInTradeMs: timing.timeInTradeMs ?? 0,
          timeToFirstSlMoveMs: timing.timeToFirstSlMoveMs ?? null,
          timeToFirstPartialMs: timing.timeToFirstPartialMs ?? null,
          timeBetweenActionsMs: timing.timeBetweenActionsMs || [],
          timeInProfitMs: timing.timeInProfitMs ?? 0,
          timeInDrawdownMs: timing.timeInDrawdownMs ?? 0,
          timeAtFlatMs: timing.timeAtFlatMs ?? 0,
          timeFromMfeToExitMs: timing.timeFromMfeToExitMs ?? null,
          msSinceMae: timing.msSinceMae ?? null,
        },
        result: {
          grossPnl: res.grossPnl ?? netPnl,
          fees: res.fees ?? 0,
          netPnl,
          rMultiple: res.rMultiple ?? null,
          mfe: res.mfe || { points: 0, money: 0, price: trade.averageEntry },
          mae: res.mae || { points: 0, money: 0, price: trade.averageEntry },
          plannedVsActualExit: res.plannedVsActualExit || null,
        },
        pricePath: Array.isArray(trade.pricePath) ? trade.pricePath.slice() : [],
        events: Array.isArray(trade.events) ? trade.events.slice() : [],
      },
      psychology: {
        verdict: psy.verdict || "Unclassified",
        disciplineScore: psy.disciplineScore !== undefined ? psy.disciplineScore : 75,
        tooShort: Boolean(psy.tooShort),
        factualItems: Array.isArray(psy.factualItems) ? psy.factualItems : [],
        factors: Array.isArray(psy.factors) ? psy.factors : [],
        tags: Array.isArray(psy.tags) ? psy.tags : [],
        reasons: Array.isArray(psy.reasons) ? psy.reasons : [],
        evidence: Array.isArray(psy.evidence) ? psy.evidence : [],
        primaryReason: psy.primaryReason || "",
        chokedTrade: Boolean(psy.chokedTrade),
        narrative: psy.narrative || "",
      },

      reconciliation: {
        status: "estimated",
        autoCorrected: false,
        checkedAt: nowIso,
        deltas: null,
        matchedRows: [],
      },

      ...(postExitTracking ? { postExitTracking } : {}),

      // Sync state tracked locally
      syncStatus: "pending",
    };
  }

  function createJournalWriter(deps) {
    const storage = deps.storage;
    const fetchFn = deps.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const proxyFetchFn = typeof deps.proxyFetch === "function" ? deps.proxyFetch : null;
    const refreshTokenFn = typeof deps.refreshToken === "function" ? deps.refreshToken : null;
    const onSyncedFn = typeof deps.onSynced === "function" ? deps.onSynced : null;
    const logger = deps.logger || { log: function () {} };
    const origin = deps.origin || EDGEBOOK_ORIGIN;

    let backoffAttempt = 0;
    let nextRetryAtMs = 0;
    let syncInFlight = null;

    async function loadTrades() {
      const res = await storage.get([STORAGE_KEY_TRADES]);
      return Array.isArray(res && res[STORAGE_KEY_TRADES]) ? res[STORAGE_KEY_TRADES] : [];
    }

    async function loadQueue() {
      const res = await storage.get([STORAGE_KEY_SYNC_QUEUE]);
      return Array.isArray(res && res[STORAGE_KEY_SYNC_QUEUE]) ? res[STORAGE_KEY_SYNC_QUEUE] : [];
    }

    async function loadBalanceRows() {
      const res = await storage.get([STORAGE_KEY_BALANCE_ROWS]);
      return Array.isArray(res && res[STORAGE_KEY_BALANCE_ROWS]) ? res[STORAGE_KEY_BALANCE_ROWS] : [];
    }

    async function getSyncMeta() {
      const res = await storage.get([
        STORAGE_KEY_AUTH_TOKEN,
        STORAGE_KEY_AUTH_USER,
        STORAGE_KEY_AUTH_SYNCED_AT,
        STORAGE_KEY_AUTH_EXPIRED,
        STORAGE_KEY_SYNC_ORIGIN,
        STORAGE_KEY_LAST_SYNC_AT,
        STORAGE_KEY_LAST_SYNC_ERROR,
      ]);
      const storedOrigin = res && typeof res[STORAGE_KEY_SYNC_ORIGIN] === "string" ? res[STORAGE_KEY_SYNC_ORIGIN] : "";
      return {
        hasAuthToken: Boolean(res && res[STORAGE_KEY_AUTH_TOKEN]),
        authUser: (res && res[STORAGE_KEY_AUTH_USER]) || null,
        authSyncedAt: (res && res[STORAGE_KEY_AUTH_SYNCED_AT]) || null,
        authExpired: Boolean(res && res[STORAGE_KEY_AUTH_EXPIRED]),
        syncOrigin: ALLOWED_ORIGIN_RE.test(storedOrigin) ? storedOrigin : origin,
        lastSyncAt: (res && res[STORAGE_KEY_LAST_SYNC_AT]) || null,
        lastSyncError: (res && res[STORAGE_KEY_LAST_SYNC_ERROR]) || null,
      };
    }

    let writeChain = Promise.resolve();

    function saveEntry(trade, psychology, postExitTracking) {
      const task = writeChain.then(async () => {
        let entry = toJournalEntry(trade, psychology, postExitTracking);
        const balanceRows = await loadBalanceRows();
        if (Reconciler && balanceRows.length > 0) {
          const rec = Reconciler.reconcileTradeEntry(entry, balanceRows);
          if (rec && rec.entry) entry = rec.entry;
        }

        const trades = await loadTrades();
        const idx = trades.findIndex((t) => t && t.id === entry.id);
        if (idx >= 0) {
          trades[idx] = entry;
        } else {
          trades.unshift(entry);
        }

        const queue = await loadQueue();
        if (!queue.includes(entry.id)) {
          queue.push(entry.id);
        }

        await storage.set({
          [STORAGE_KEY_TRADES]: trades,
          [STORAGE_KEY_SYNC_QUEUE]: queue,
        });

        logger.log("info", "journal-writer", `Saved closed trade ${entry.id} (${entry.instrument} ${entry.direction})`, {
          netPnl: entry.pnl,
          fees: entry.fees,
          reconciliation: entry.reconciliation && entry.reconciliation.status,
          disciplineScore: entry.psychology.disciplineScore,
        });

        syncPending().catch((err) => {
          logger.log("warn", "journal-writer", "Deferred Drive sync failed; queued for retry", {
            error: String(err && err.message ? err.message : err),
          });
        });

        return entry;
      });
      writeChain = task.catch(() => {});
      return task;
    }

    function recordBalanceRowsAndReconcile(rawRows) {
      const task = writeChain.then(async () => {
        if (!Reconciler || !Array.isArray(rawRows) || rawRows.length === 0) {
          return { reconciledCount: 0, addedRows: 0 };
        }
        const existing = await loadBalanceRows();
        const seenIds = new Set(existing.map((r) => r && r.rowId).filter(Boolean));
        let addedRows = 0;

        for (const r of rawRows) {
          const parsed = r && r.kind && r.rowId ? r : Reconciler.parseBalanceHistoryRow(r);
          if (!parsed) continue;
          if (seenIds.has(parsed.rowId)) continue;
          seenIds.add(parsed.rowId);
          existing.push(parsed);
          addedRows += 1;
        }

        const trimmed = existing.slice(-MAX_BALANCE_ROWS);
        const trades = await loadTrades();
        const queue = await loadQueue();
        let reconciledCount = 0;
        let autoCorrectedAny = false;

        const nextTrades = trades.map((t) => {
          if (!t) return t;
          const res = Reconciler.reconcileTradeEntry(t, trimmed);
          if (res.matched) {
            reconciledCount += 1;
            if (res.autoCorrected && !queue.includes(t.id)) {
              queue.push(t.id);
              autoCorrectedAny = true;
            }
            return res.entry;
          }
          return t;
        });

        await storage.set({
          [STORAGE_KEY_BALANCE_ROWS]: trimmed,
          [STORAGE_KEY_TRADES]: nextTrades,
          [STORAGE_KEY_SYNC_QUEUE]: queue,
        });

        if (autoCorrectedAny) {
          syncPending().catch(() => {});
        }

        return { reconciledCount, addedRows };
      });
      writeChain = task.catch(() => {});
      return task;
    }

    function updateTradeMeta(tradeId, patch) {
      const task = writeChain.then(async () => {
        const trades = await loadTrades();
        const idx = trades.findIndex((t) => t && t.id === tradeId);
        if (idx < 0) return null;
        const cur = trades[idx];
        const nextNotes = typeof patch.userNotes === "string" ? patch.userNotes : typeof patch.notes === "string" ? patch.notes : cur.userNotes || "";
        const next = Object.assign({}, cur, {
          userNotes: nextNotes,
          notes: nextNotes || cur.notes || "",
          emotionRating: patch.emotionRating !== undefined ? patch.emotionRating : cur.emotionRating ?? null,
          starred: typeof patch.starred === "boolean" ? patch.starred : Boolean(cur.starred),
          updatedAt: Date.now(),
        });
        trades[idx] = next;
        const queue = await loadQueue();
        if (!queue.includes(tradeId)) queue.push(tradeId);
        await storage.set({
          [STORAGE_KEY_TRADES]: trades,
          [STORAGE_KEY_SYNC_QUEUE]: queue,
        });
        syncPending().catch(() => {});
        return next;
      });
      writeChain = task.catch(() => {});
      return task;
    }

    function updateTradePostExit(tradeId, postExitTracking) {
      const task = writeChain.then(async () => {
        if (!tradeId || !postExitTracking) return null;
        const trades = await loadTrades();
        const idx = trades.findIndex((t) => t && t.id === tradeId);
        if (idx < 0) return null;
        const next = Object.assign({}, trades[idx], {
          postExitTracking,
          updatedAt: Date.now(),
        });
        trades[idx] = next;
        const queue = await loadQueue();
        if (!queue.includes(tradeId)) queue.push(tradeId);
        await storage.set({
          [STORAGE_KEY_TRADES]: trades,
          [STORAGE_KEY_SYNC_QUEUE]: queue,
        });
        syncPending().catch(() => {});
        return next;
      });
      writeChain = task.catch(() => {});
      return task;
    }

    function restoreTrade(entry) {
      const task = writeChain.then(async () => {
        if (!entry || !entry.id) return false;
        const trades = await loadTrades();
        if (!trades.some((t) => t && t.id === entry.id)) {
          trades.unshift(entry);
          trades.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        }
        const queue = await loadQueue();
        if (!queue.includes(entry.id)) queue.push(entry.id);
        await storage.set({
          [STORAGE_KEY_TRADES]: trades,
          [STORAGE_KEY_SYNC_QUEUE]: queue,
        });
        syncPending().catch(() => {});
        return true;
      });
      writeChain = task.catch(() => {});
      return task;
    }

    function resolveActiveChallengeId(settings) {
      if (!settings || typeof settings !== "object") return null;
      const primaryId = typeof settings.primaryChallengeId === "string" && settings.primaryChallengeId.trim()
        ? settings.primaryChallengeId.trim()
        : null;
      if (!primaryId) return null;
      const challenges = Array.isArray(settings.challenges) ? settings.challenges : [];
      if (challenges.length === 0) return primaryId;
      return challenges.some((c) => c && c.id === primaryId) ? primaryId : null;
    }

    async function performDrivePush(activeOrigin, token, pendingEntries) {
      const getInit = {
        method: "GET",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/json",
        },
      };
      let getResp = await fetchFn(`${activeOrigin}/api/drive/data`, getInit);
      if (getResp.status === 403 && proxyFetchFn) {
        const proxiedGet = await proxyFetchFn("/api/drive/data", getInit);
        if (proxiedGet && proxiedGet.status) getResp = proxiedGet;
      }
      if (getResp.status === 401) {
        return { unauthorized: true, status: 401 };
      }
      let data = null;
      if (getResp.status === 404) {
        data = { payload: null };
      } else if (!getResp.ok) {
        throw new Error(`GET /api/drive/data failed (${getResp.status})`);
      } else {
        data = await getResp.json();
      }
      const payload = (data && data.payload) || { entries: [], settings: {}, version: 2 };
      const activeChallengeId = resolveActiveChallengeId(payload.settings);
      const remoteEntries = Array.isArray(payload.entries) ? payload.entries.slice() : [];

      // Backfill previously auto-captured trades saved without challengeId or NY timezone normalization
      let backfilledCount = 0;
      for (let i = 0; i < remoteEntries.length; i++) {
        const e = remoteEntries[i];
        if (!e || !e.captureSource || !e.captureSource.capturedAutomatically) continue;
        const patch = {};
        if (activeChallengeId && !e.challengeId) {
          patch.challengeId = activeChallengeId;
        }
        const initSl = e.initialStopLoss != null ? e.initialStopLoss : (e.execution && e.execution.riskPlan && e.execution.riskPlan.initialSl != null ? e.execution.riskPlan.initialSl : null);
        if (initSl != null && e.stopLoss !== initSl) {
          patch.stopLoss = initSl;
          if (e.initialStopLoss == null) patch.initialStopLoss = initSl;
        }
        const initTp = e.execution && e.execution.riskPlan && e.execution.riskPlan.initialTp != null ? e.execution.riskPlan.initialTp : null;
        if (initTp != null && e.takeProfit !== initTp) {
          patch.takeProfit = initTp;
        }
        if (e.captureSource.timezone !== "America/New_York" && EventModel && typeof EventModel.makeTimestamps === "function") {
          const entryMs = Number(e.captureSource.entryTimeMs);
          const exitMs = Number(e.captureSource.exitTimeMs);
          const nextCs = Object.assign({}, e.captureSource, { timezone: "America/New_York" });
          if (Number.isFinite(entryMs)) {
            const eTs = EventModel.makeTimestamps(entryMs);
            patch.date = eTs.nyDate;
            patch.entryTime = eTs.nyTime;
            nextCs.entryTimeLocal = eTs.nyIso;
            nextCs.entryTimeNy = eTs.nyTimeSec;
          }
          if (Number.isFinite(exitMs)) {
            const xTs = EventModel.makeTimestamps(exitMs);
            patch.exitTime = xTs.nyTime;
            nextCs.exitTimeLocal = xTs.nyIso;
            nextCs.exitTimeNy = xTs.nyTimeSec;
          }
          patch.captureSource = nextCs;
        }
        if (Object.keys(patch).length > 0) {
          patch.updatedAt = Date.now();
          remoteEntries[i] = Object.assign({}, e, patch);
          backfilledCount += 1;
        }
      }

      for (const entry of pendingEntries) {
        const cleanEntry = Object.assign({}, entry, {
          syncStatus: "synced",
          ...(activeChallengeId && !entry.challengeId ? { challengeId: activeChallengeId } : {}),
        });
        const existingIdx = remoteEntries.findIndex(
          (e) =>
            e &&
            (e.id === cleanEntry.id ||
              (cleanEntry.brokerTradeId && e.brokerTradeId && e.brokerTradeId === cleanEntry.brokerTradeId))
        );
        if (existingIdx >= 0) {
          const prev = remoteEntries[existingIdx];
          remoteEntries[existingIdx] = Object.assign({}, cleanEntry, {
            challengeId: (prev && prev.challengeId) || cleanEntry.challengeId,
          });
        } else {
          remoteEntries.unshift(cleanEntry);
        }
      }

      if (pendingEntries.length === 0 && backfilledCount === 0) {
        return { unauthorized: false, ok: true, assignedChallengeId: activeChallengeId, noop: true };
      }

      const nextPayload = Object.assign({}, payload, {
        entries: remoteEntries,
        version: Math.max(Number(payload.version) || 2, 2),
        updatedAt: new Date().toISOString(),
      });

      const putInit = {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify(nextPayload),
      };
      let putResp = await fetchFn(`${activeOrigin}/api/drive/data`, putInit);
      if (putResp.status === 403 && proxyFetchFn) {
        const proxied = await proxyFetchFn("/api/drive/data", putInit);
        if (proxied && proxied.status) putResp = proxied;
      }
      if (putResp.status === 401) {
        return { unauthorized: true, status: 401 };
      }
      if (!putResp.ok) {
        throw new Error(`PUT /api/drive/data failed (${putResp.status})`);
      }
      return { unauthorized: false, ok: true, assignedChallengeId: activeChallengeId, backfilledCount };
    }

    async function syncPending(opts) {
      if (syncInFlight) {
        try {
          return await syncInFlight;
        } catch {
          // Prior in-flight sync failed; proceed with a fresh attempt.
        }
      }
      const run = (async () => {
        const force = Boolean(opts && opts.force);
        const respectBackoff = Boolean(opts && opts.respectBackoff) && !force;
        if (!fetchFn) return { synced: 0, pending: (await loadQueue()).length, skipped: "no-fetch" };
        const queue = await loadQueue();
        const trades = await loadTrades();
        const needsRepairLocal = (t) =>
          Boolean(t && (!t.challengeId || (t.captureSource && t.captureSource.timezone !== "America/New_York")));
        const hasRepairableLocalTrades = force && trades.some(needsRepairLocal);
        if (queue.length === 0 && !hasRepairableLocalTrades) {
          backoffAttempt = 0;
          nextRetryAtMs = 0;
          return { synced: 0, pending: 0 };
        }

        if (respectBackoff && nextRetryAtMs > Date.now()) {
          return { synced: 0, pending: queue.length, skipped: "backoff", nextRetryAtMs };
        }

        const authRes = await storage.get([STORAGE_KEY_AUTH_TOKEN, STORAGE_KEY_SYNC_ORIGIN]);
        let token = authRes && authRes[STORAGE_KEY_AUTH_TOKEN];
        let storedOrigin = authRes && typeof authRes[STORAGE_KEY_SYNC_ORIGIN] === "string" ? authRes[STORAGE_KEY_SYNC_ORIGIN] : "";
        let activeOrigin = ALLOWED_ORIGIN_RE.test(storedOrigin) ? storedOrigin : origin;

        // If no stored token yet, try silent first-party session cookie refresh before giving up
        if (!token && refreshTokenFn) {
          try {
            const refreshed = await refreshTokenFn(activeOrigin);
            if (refreshed && refreshed.token) {
              token = refreshed.token;
              if (refreshed.origin && ALLOWED_ORIGIN_RE.test(refreshed.origin)) {
                activeOrigin = refreshed.origin;
              }
            }
          } catch {
            /* ignore */
          }
        }

        if (!token) {
          return { synced: 0, pending: queue.length, skipped: "no-auth-token" };
        }

        const pendingEntries = (queue.length > 0
          ? trades.filter((t) => t && queue.includes(t.id))
          : trades.filter(needsRepairLocal)
        ).map((t) => {
          if (t && t.captureSource && t.captureSource.timezone !== "America/New_York" && EventModel && typeof EventModel.makeTimestamps === "function") {
            const entryMs = Number(t.captureSource.entryTimeMs);
            const exitMs = Number(t.captureSource.exitTimeMs);
            const nextCs = Object.assign({}, t.captureSource, { timezone: "America/New_York" });
            const patch = { captureSource: nextCs };
            if (Number.isFinite(entryMs)) {
              const eTs = EventModel.makeTimestamps(entryMs);
              patch.date = eTs.nyDate;
              patch.entryTime = eTs.nyTime;
              nextCs.entryTimeLocal = eTs.nyIso;
              nextCs.entryTimeNy = eTs.nyTimeSec;
            }
            if (Number.isFinite(exitMs)) {
              const xTs = EventModel.makeTimestamps(exitMs);
              patch.exitTime = xTs.nyTime;
              nextCs.exitTimeLocal = xTs.nyIso;
              nextCs.exitTimeNy = xTs.nyTimeSec;
            }
            return Object.assign({}, t, patch);
          }
          return t;
        });
        if (pendingEntries.length === 0) {
          await storage.set({ [STORAGE_KEY_SYNC_QUEUE]: [] });
          return { synced: 0, pending: 0 };
        }

        try {
          let pushRes = await performDrivePush(activeOrigin, token, pendingEntries);

          // Automatic 401 recovery: refresh sealed session token silently and retry once
          if (pushRes && pushRes.unauthorized && refreshTokenFn) {
            const refreshed = await refreshTokenFn(activeOrigin).catch(() => null);
            if (refreshed && refreshed.token) {
              token = refreshed.token;
              if (refreshed.origin && ALLOWED_ORIGIN_RE.test(refreshed.origin)) {
                activeOrigin = refreshed.origin;
              }
              pushRes = await performDrivePush(activeOrigin, token, pendingEntries);
            }
          }

          if (pushRes && pushRes.unauthorized) {
            await storage.set({
              [STORAGE_KEY_AUTH_EXPIRED]: true,
              [STORAGE_KEY_LAST_SYNC_ERROR]: "session_expired",
            });
            throw new Error("Drive session expired (401) — sign in once to reconnect");
          }

          const assignedChallengeId = pushRes && pushRes.assignedChallengeId ? pushRes.assignedChallengeId : null;
          const syncedSet = new Set(pendingEntries.map((e) => e.id));
          const syncedById = new Map(pendingEntries.map((e) => [e.id, e]));
          const updatedTrades = trades.map((t) => {
            if (!t) return t;
            const base = syncedById.get(t.id) || t;
            const patch = {};
            if (syncedSet.has(t.id)) patch.syncStatus = "synced";
            if (assignedChallengeId && !base.challengeId) patch.challengeId = assignedChallengeId;
            return Object.keys(patch).length > 0 ? Object.assign({}, base, patch) : base;
          });
          const remainingQueue = queue.filter((id) => !syncedSet.has(id));
          const syncedAt = Date.now();

          await storage.set({
            [STORAGE_KEY_TRADES]: updatedTrades,
            [STORAGE_KEY_SYNC_QUEUE]: remainingQueue,
            [STORAGE_KEY_LAST_SYNC_AT]: syncedAt,
            [STORAGE_KEY_LAST_SYNC_ERROR]: null,
            [STORAGE_KEY_AUTH_EXPIRED]: false,
          });

          backoffAttempt = 0;
          nextRetryAtMs = 0;
          const result = {
            synced: syncedSet.size,
            syncedIds: Array.from(syncedSet),
            assignedChallengeId,
            backfilledCount: (pushRes && pushRes.backfilledCount) || 0,
            pending: remainingQueue.length,
            origin: activeOrigin,
            syncedAt,
          };
          logger.log("info", "journal-writer", `Synced ${syncedSet.size} trade(s) to EdgeBook Google Drive journal`);
          if (onSyncedFn) {
            try {
              onSyncedFn(result);
            } catch {
              /* ignore */
            }
          }
          return result;
        } catch (err) {
          if (syncInFlight === run) syncInFlight = null;
          backoffAttempt = Math.min(backoffAttempt + 1, 6);
          const delayMs = Math.min(15_000 * Math.pow(2, backoffAttempt - 1), 300_000);
          nextRetryAtMs = Date.now() + delayMs;
          await storage
            .set({
              [STORAGE_KEY_LAST_SYNC_ERROR]: String(err && err.message ? err.message : err),
            })
            .catch(() => {});
          throw err;
        }
      })();
      syncInFlight = run;
      run.catch(() => {});
      try {
        return await run;
      } finally {
        if (syncInFlight === run) syncInFlight = null;
      }
    }

    function getBackoffState() {
      return { backoffAttempt, nextRetryAtMs };
    }

    return {
      saveEntry,
      recordBalanceRowsAndReconcile,
      updateTradeMeta,
      updateTradePostExit,
      restoreTrade,
      syncPending,
      loadTrades,
      loadQueue,
      loadBalanceRows,
      getSyncMeta,
      getBackoffState,
    };
  }

  return {
    STORAGE_KEY_TRADES,
    STORAGE_KEY_SYNC_QUEUE,
    STORAGE_KEY_AUTH_TOKEN,
    STORAGE_KEY_AUTH_USER,
    STORAGE_KEY_AUTH_SYNCED_AT,
    STORAGE_KEY_AUTH_EXPIRED,
    STORAGE_KEY_SYNC_ORIGIN,
    STORAGE_KEY_LAST_SYNC_AT,
    STORAGE_KEY_LAST_SYNC_ERROR,
    STORAGE_KEY_BALANCE_ROWS,
    EDGEBOOK_ORIGIN,
    toJournalEntry,
    createJournalWriter,
  };
});
