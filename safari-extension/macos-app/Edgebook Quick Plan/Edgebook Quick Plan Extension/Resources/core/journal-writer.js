/* EdgeBook Silent Trade Capture — Journal Writer, Reconciliation & Resilient Auto-Sync.
 * Maps a completed trade + psychology analysis into an EdgeBook JournalEntry,
 * writes instantly to chrome.storage.local, cross-checks against Broker Balance History,
 * supports user edits (notes/emotion/star) + Undo delete, and retries Drive sync with backoff.
 */
(function (root, factory) {
  const Reconciler =
    typeof module === "object" && module.exports
      ? require("./reconciler.js")
      : root.EdgeBookReconciler;
  const api = factory(Reconciler);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookJournalWriter = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (Reconciler) {
  "use strict";

  const STORAGE_KEY_TRADES = "eb_journal_trades_v1";
  const STORAGE_KEY_SYNC_QUEUE = "eb_sync_queue_v1";
  const STORAGE_KEY_AUTH_TOKEN = "eb_auth_token_v1";
  const STORAGE_KEY_SYNC_ORIGIN = "eb_sync_origin_v1";
  const STORAGE_KEY_BALANCE_ROWS = "eb_balance_rows_v1";
  const EDGEBOOK_ORIGIN = "https://edgebook-journal.vercel.app";
  const MAX_BALANCE_ROWS = 300;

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
  function toJournalEntry(trade, psychology) {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const res = trade.result || {};
    const rp = trade.riskPlan || {};
    const timing = trade.timing || {};
    const psy = psychology || {};

    const entryId = trade.id || `eb_${trade.platform || "auto"}_${nowMs}`;
    const netPnl = typeof res.netPnl === "number" ? res.netPnl : 0;
    const outcome = mapOutcome(netPnl);
    const exitReasonLower =
      trade.exitReason === "TP" ? "tp" : trade.exitReason === "SL" ? "sl" : "manual";

    return {
      // Standard EdgeBook JournalEntry fields (compatible with src/lib/types.ts)
      id: entryId,
      schemaVersion: 3,
      createdAt: trade.exitTimeMs || nowMs,
      updatedAt: nowMs,
      date: trade.entryNyDate || (trade.entryTimeUtc ? trade.entryTimeUtc.slice(0, 10) : nowIso.slice(0, 10)),
      entryTime: trade.entryNyTime || "",
      exitTime: trade.exitNyTime || "",
      instrument: trade.symbol || "",
      direction: mapDirection(trade.side),
      entryPrice: trade.averageEntry,
      exitPrice: trade.finalExitPrice,
      stopLoss: rp.finalSl != null ? rp.finalSl : rp.initialSl != null ? rp.initialSl : null,
      initialStopLoss: rp.initialSl != null ? rp.initialSl : null,
      takeProfit: rp.finalTp != null ? rp.finalTp : rp.initialTp != null ? rp.initialTp : null,
      quantity: trade.totalQuantity,
      size: trade.totalQuantity,
      pnl: netPnl,
      rr: res.rMultiple != null ? res.rMultiple : null,
      rMultiple: res.rMultiple != null ? res.rMultiple : undefined,
      fees: res.fees != null ? res.fees : 0,
      exitReason: exitReasonLower,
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

      // Extended silent-capture schema (v3)
      captureSource: {
        platform: trade.platform || "unknown",
        rawSymbol: trade.rawSymbol || trade.symbol || "",
        pointValue: trade.pointValue || 1,
        capturedAutomatically: true,
        entryTimeMs: trade.entryTimeMs,
        entryTimeUtc: trade.entryTimeUtc,
        entryTimeLocal: trade.entryTimeLocal,
        exitTimeMs: trade.exitTimeMs,
        exitTimeUtc: trade.exitTimeUtc,
        exitTimeLocal: trade.exitTimeLocal,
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

      // Sync state tracked locally
      syncStatus: "pending",
    };
  }

  function createJournalWriter(deps) {
    const storage = deps.storage;
    const fetchFn = deps.fetch || (typeof fetch === "function" ? fetch.bind(globalThis) : null);
    const proxyFetchFn = typeof deps.proxyFetch === "function" ? deps.proxyFetch : null;
    const logger = deps.logger || { log: function () {} };
    const origin = deps.origin || EDGEBOOK_ORIGIN;

    let backoffAttempt = 0;
    let nextRetryAtMs = 0;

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

    let writeChain = Promise.resolve();

    function saveEntry(trade, psychology) {
      const task = writeChain.then(async () => {
        let entry = toJournalEntry(trade, psychology);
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

        const nextTrades = trades.map((t) => {
          if (!t) return t;
          const res = Reconciler.reconcileTradeEntry(t, trimmed);
          if (res.matched) {
            reconciledCount += 1;
            if (res.autoCorrected && !queue.includes(t.id)) {
              queue.push(t.id);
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
        await storage.set({ [STORAGE_KEY_TRADES]: trades });
        return true;
      });
      writeChain = task.catch(() => {});
      return task;
    }

    async function syncPending(opts) {
      const respectBackoff = Boolean(opts && opts.respectBackoff) && !(opts && opts.force);
      if (!fetchFn) return { synced: 0, pending: (await loadQueue()).length, skipped: "no-fetch" };
      const queue = await loadQueue();
      if (queue.length === 0) {
        backoffAttempt = 0;
        nextRetryAtMs = 0;
        return { synced: 0, pending: 0 };
      }

      if (respectBackoff && nextRetryAtMs > Date.now()) {
        return { synced: 0, pending: queue.length, skipped: "backoff", nextRetryAtMs };
      }

      const authRes = await storage.get([STORAGE_KEY_AUTH_TOKEN, STORAGE_KEY_SYNC_ORIGIN]);
      const token = authRes && authRes[STORAGE_KEY_AUTH_TOKEN];
      if (!token) {
        return { synced: 0, pending: queue.length, skipped: "no-auth-token" };
      }
      const storedOrigin = authRes && typeof authRes[STORAGE_KEY_SYNC_ORIGIN] === "string" ? authRes[STORAGE_KEY_SYNC_ORIGIN] : "";
      const activeOrigin = /^https:\/\/edgebook-journal\.vercel\.app$|^http:\/\/localhost:\d+$/.test(storedOrigin)
        ? storedOrigin
        : origin;

      const trades = await loadTrades();
      const pendingEntries = trades.filter((t) => t && queue.includes(t.id));
      if (pendingEntries.length === 0) {
        await storage.set({ [STORAGE_KEY_SYNC_QUEUE]: [] });
        return { synced: 0, pending: 0 };
      }

      try {
        const getResp = await fetchFn(`${activeOrigin}/api/drive/data`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
          },
        });
        let data = null;
        if (getResp.status === 404) {
          data = { payload: null };
        } else if (!getResp.ok) {
          throw new Error(`GET /api/drive/data failed (${getResp.status})`);
        } else {
          data = await getResp.json();
        }
        const payload = (data && data.payload) || { entries: [], settings: {}, version: 3 };
        const remoteEntries = Array.isArray(payload.entries) ? payload.entries.slice() : [];

        for (const entry of pendingEntries) {
          const cleanEntry = Object.assign({}, entry, { syncStatus: "synced" });
          const existingIdx = remoteEntries.findIndex((e) => e && e.id === cleanEntry.id);
          if (existingIdx >= 0) remoteEntries[existingIdx] = cleanEntry;
          else remoteEntries.unshift(cleanEntry);
        }

        const nextPayload = Object.assign({}, payload, {
          entries: remoteEntries,
          version: Math.max(Number(payload.version) || 1, 3),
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
        if (!putResp.ok) {
          throw new Error(`PUT /api/drive/data failed (${putResp.status})`);
        }

        const syncedSet = new Set(pendingEntries.map((e) => e.id));
        const updatedTrades = trades.map((t) =>
          t && syncedSet.has(t.id) ? Object.assign({}, t, { syncStatus: "synced" }) : t
        );
        const remainingQueue = queue.filter((id) => !syncedSet.has(id));

        await storage.set({
          [STORAGE_KEY_TRADES]: updatedTrades,
          [STORAGE_KEY_SYNC_QUEUE]: remainingQueue,
        });

        backoffAttempt = 0;
        nextRetryAtMs = 0;
        logger.log("info", "journal-writer", `Synced ${syncedSet.size} trade(s) to EdgeBook Google Drive journal`);
        return { synced: syncedSet.size, pending: remainingQueue.length };
      } catch (err) {
        backoffAttempt = Math.min(backoffAttempt + 1, 6);
        const delayMs = Math.min(15_000 * Math.pow(2, backoffAttempt - 1), 300_000);
        nextRetryAtMs = Date.now() + delayMs;
        throw err;
      }
    }

    function getBackoffState() {
      return { backoffAttempt, nextRetryAtMs };
    }

    return {
      saveEntry,
      recordBalanceRowsAndReconcile,
      updateTradeMeta,
      restoreTrade,
      syncPending,
      loadTrades,
      loadQueue,
      loadBalanceRows,
      getBackoffState,
    };
  }

  return {
    STORAGE_KEY_TRADES,
    STORAGE_KEY_SYNC_QUEUE,
    STORAGE_KEY_AUTH_TOKEN,
    STORAGE_KEY_SYNC_ORIGIN,
    STORAGE_KEY_BALANCE_ROWS,
    EDGEBOOK_ORIGIN,
    toJournalEntry,
    createJournalWriter,
  };
});
