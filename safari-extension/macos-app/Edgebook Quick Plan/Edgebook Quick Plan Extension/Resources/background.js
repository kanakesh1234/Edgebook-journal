/* EdgeBook Silent Trade Capture — MV3 Background Service Worker (Phase 2.1).
 * Coordinates normalized event bus, persistent TradeBuilder state machine,
 * Broker Balance History reconciler, pure PsychologyEngine, instant JournalWriter + Drive auto-sync,
 * Connection Doctor (SW-tracked tab heartbeats + site-access detection + on-install/startup/on-demand
 * programmatic injection), long-lived ports (<500ms live tick streaming), chrome.storage.session + local
 * snapshot persistence, green-dot toolbar badge, and dev-only sanitized frame recorder.
 */
"use strict";

importScripts(
  "core/event-model.js",
  "core/debug-log.js",
  "core/reconciler.js",
  "core/trade-builder.js",
  "core/psychology-engine.js",
  "core/post-exit-tracker.js",
  "core/journal-writer.js",
  "core/connection-doctor.js"
);

const api = typeof browser !== "undefined" ? browser : chrome;
const EventModel = globalThis.EdgeBookEventModel;
const DebugLog = globalThis.EdgeBookDebugLog;
const Reconciler = globalThis.EdgeBookReconciler;
const TradeBuilder = globalThis.EdgeBookTradeBuilder;
const PsychologyEngine = globalThis.EdgeBookPsychologyEngine;
const PostExitTracker = globalThis.EdgeBookPostExitTracker;
const JournalWriter = globalThis.EdgeBookJournalWriter;
const ConnectionDoctor = globalThis.EdgeBookConnectionDoctor;

const STORAGE_KEY_BUILDER_STATE = "eb_builder_state_v1";
const STORAGE_KEY_TRACKED_TABS = "eb_tracked_tabs_v1";
const STORAGE_KEY_UI_SNAPSHOT = "eb_ui_snapshot_v1";
const SYNC_ALARM_NAME = "eb_drive_sync_retry";

function readLastError() {
  try {
    return api.runtime && api.runtime.lastError ? api.runtime.lastError.message || String(api.runtime.lastError) : null;
  } catch {
    return null;
  }
}

function wrapStorageArea(area) {
  if (!area) return null;
  return {
    get(keys) {
      return new Promise((resolve) => {
        try {
          area.get(keys, (res) => {
            void readLastError();
            resolve(res || {});
          });
        } catch {
          resolve({});
        }
      });
    },
    set(items) {
      return new Promise((resolve) => {
        try {
          area.set(items, () => {
            void readLastError();
            resolve();
          });
        } catch {
          resolve();
        }
      });
    },
  };
}

const storageLocal = wrapStorageArea(api.storage && api.storage.local);
const storageSession = wrapStorageArea(api.storage && api.storage.session);

let builder = null;
let writer = null;
let postExitTracker = null;
let readyPromise = null;

/** @type {Record<string, { url: string, platform: string, injectedAt: number, lastHeartbeatAt: number, mainWorldConfirmed: boolean, brokerEventCount: number, lastBrokerEventAt: number | null }>} */
let trackedTabs = {};

/** @type {Set<chrome.runtime.Port>} */
const uiPorts = new Set();
/** @type {Map<string, number>} */
const lastUiTickBroadcastAt = new Map();
const UI_TICK_THROTTLE_MS = 250; // 4/sec to UI

function safeQueryTabs(queryInfo) {
  return new Promise((resolve) => {
    if (!api.tabs || typeof api.tabs.query !== "function") {
      resolve([]);
      return;
    }
    try {
      api.tabs.query(queryInfo || {}, (tabs) => {
        void readLastError();
        resolve(Array.isArray(tabs) ? tabs : []);
      });
    } catch {
      resolve([]);
    }
  });
}

function safeCreateTab(createProperties) {
  return new Promise((resolve) => {
    if (!api.tabs || typeof api.tabs.create !== "function") {
      resolve(null);
      return;
    }
    try {
      api.tabs.create(createProperties, (tab) => {
        void readLastError();
        resolve(tab || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function safeUpdateTab(tabId, updateProperties) {
  return new Promise((resolve) => {
    if (!api.tabs || typeof api.tabs.update !== "function") {
      resolve(null);
      return;
    }
    try {
      api.tabs.update(tabId, updateProperties, (tab) => {
        void readLastError();
        resolve(tab || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function safeUpdateWindow(windowId, updateInfo) {
  return new Promise((resolve) => {
    if (!api.windows || typeof api.windows.update !== "function") {
      resolve(null);
      return;
    }
    try {
      api.windows.update(windowId, updateInfo, (win) => {
        void readLastError();
        resolve(win || null);
      });
    } catch {
      resolve(null);
    }
  });
}

function checkSiteAccessLimited() {
  return new Promise((resolve) => {
    if (!api.permissions || typeof api.permissions.contains !== "function") {
      resolve(false);
      return;
    }
    try {
      api.permissions.contains(
        { origins: ConnectionDoctor.REQUIRED_HOST_ORIGINS },
        (granted) => {
          const err = readLastError();
          if (err) {
            resolve(false);
            return;
          }
          resolve(!granted);
        }
      );
    } catch {
      resolve(false);
    }
  });
}

async function persistTrackedTabs() {
  const payload = { [STORAGE_KEY_TRACKED_TABS]: trackedTabs };
  const writes = [];
  if (storageSession) writes.push(storageSession.set(payload));
  if (storageLocal) writes.push(storageLocal.set(payload));
  await Promise.all(writes);
}

function recordTabHeartbeat(tabId, pageUrl, mainWorldConfirmed, isBrokerEvent) {
  if (tabId == null) return;
  const key = String(tabId);
  const now = Date.now();
  const prev = trackedTabs[key] || {
    url: pageUrl || "",
    platform: ConnectionDoctor.platformForUrl(pageUrl || "") || "tradingview",
    injectedAt: now,
    lastHeartbeatAt: now,
    mainWorldConfirmed: false,
    brokerEventCount: 0,
    lastBrokerEventAt: null,
  };
  const nextUrl = pageUrl || prev.url;
  const nextPlatform = ConnectionDoctor.platformForUrl(nextUrl) || prev.platform;
  trackedTabs[key] = {
    url: nextUrl,
    platform: nextPlatform,
    injectedAt: prev.injectedAt || now,
    lastHeartbeatAt: now,
    mainWorldConfirmed: Boolean(prev.mainWorldConfirmed || mainWorldConfirmed || isBrokerEvent),
    brokerEventCount: isBrokerEvent ? (prev.brokerEventCount || 0) + 1 : prev.brokerEventCount || 0,
    lastBrokerEventAt: isBrokerEvent ? now : prev.lastBrokerEventAt || null,
  };
  persistTrackedTabs().catch(() => {});
}

async function injectIntoTab(tabId, pageUrl) {
  if (tabId == null || !api.scripting || typeof api.scripting.executeScript !== "function") {
    return { ok: false, reason: "scripting_unavailable" };
  }
  const platform = ConnectionDoctor.platformForUrl(pageUrl || "");
  const isVest = platform === "vest" || /vestmarkets\.com/i.test(String(pageUrl || ""));
  const mainFiles = isVest
    ? ["core/event-model.js", "adapters/config-vestmarkets.js", "adapters/vestmarkets-adapter.js"]
    : ["core/event-model.js", "adapters/config-tradingview.js", "adapters/tradingview-adapter.js"];

  try {
    await api.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      injectImmediately: true,
      files: mainFiles,
    });
  } catch (err) {
    DebugLog.log("warn", "background", "MAIN-world injection failed", { tabId, error: String(err) });
    return { ok: false, error: String(err) };
  }

  try {
    await api.scripting.executeScript({
      target: { tabId },
      world: "ISOLATED",
      injectImmediately: true,
      files: ["content-relay.js"],
    });
  } catch (err) {
    DebugLog.log("warn", "background", "ISOLATED relay injection failed", { tabId, error: String(err) });
    return { ok: false, error: String(err) };
  }

  recordTabHeartbeat(tabId, pageUrl, true, false);
  DebugLog.log("info", "background", "Programmatic tab injection succeeded", { tabId, mainFiles });
  return { ok: true, injected: true, tabId };
}

async function injectAllOpenTradingTabs() {
  await ensureInitialized();
  const allTabs = await safeQueryTabs({});
  const matching = allTabs.filter((t) => t && t.id != null && ConnectionDoctor.isTradingUrl(t.url || ""));
  const results = [];
  for (const tab of matching) {
    const res = await injectIntoTab(tab.id, tab.url);
    results.push({ tabId: tab.id, url: tab.url, ok: Boolean(res && res.ok) });
  }
  return results;
}

function updateActionBadge() {
  if (!api.action || !builder) return;
  const openCount = builder.getOpenTrades().length;
  try {
    if (openCount > 0) {
      api.action.setBadgeText({ text: "●" });
      if (typeof api.action.setBadgeBackgroundColor === "function") {
        api.action.setBadgeBackgroundColor({ color: "#30D158" });
      }
      if (typeof api.action.setBadgeTextColor === "function") {
        api.action.setBadgeTextColor({ color: "#FFFFFF" });
      }
    } else {
      api.action.setBadgeText({ text: "" });
    }
  } catch {
    /* ignore */
  }
}

function broadcastToUi(msg) {
  if (uiPorts.size === 0) return;
  for (const p of Array.from(uiPorts)) {
    try {
      p.postMessage(msg);
    } catch {
      uiPorts.delete(p);
    }
  }
}

async function computeConnectionDoctor() {
  const [tabs, siteAccessLimited] = await Promise.all([
    safeQueryTabs({}),
    checkSiteAccessLimited(),
  ]);

  // Prune trackedTabs entries for tabs that no longer exist
  const liveIds = new Set(tabs.map((t) => String(t.id)));
  let pruned = false;
  for (const key of Object.keys(trackedTabs)) {
    if (!liveIds.has(key)) {
      delete trackedTabs[key];
      pruned = true;
    }
  }
  if (pruned) {
    persistTrackedTabs().catch(() => {});
  }

  return ConnectionDoctor.deriveConnectionDoctorState({
    tabs,
    trackedTabs,
    siteAccessLimited,
    extensionId: (api.runtime && api.runtime.id) || "",
    nowMs: Date.now(),
  });
}

const ALLOWED_EDGEBOOK_ORIGIN_RE = /^https:\/\/edgebook-journal\.vercel\.app$|^http:\/\/localhost:\d+$/;
const EDGEBOOK_TAB_URL_RE = /^https:\/\/edgebook-journal\.vercel\.app\/|^http:\/\/localhost:\d+\//;

async function resolveActiveEdgeBookOrigin(preferredOrigin) {
  if (typeof preferredOrigin === "string" && ALLOWED_EDGEBOOK_ORIGIN_RE.test(preferredOrigin)) {
    return preferredOrigin;
  }
  const tabs = await safeQueryTabs({});
  const ebTab =
    tabs.find((t) => t && t.active && typeof t.url === "string" && EDGEBOOK_TAB_URL_RE.test(t.url)) ||
    tabs.find((t) => t && typeof t.url === "string" && EDGEBOOK_TAB_URL_RE.test(t.url));
  if (ebTab) {
    try {
      const u = new URL(ebTab.url);
      if (ALLOWED_EDGEBOOK_ORIGIN_RE.test(u.origin)) return u.origin;
    } catch {
      /* ignore */
    }
  }
  const stored = await storageLocal.get([JournalWriter.STORAGE_KEY_SYNC_ORIGIN]);
  const savedOrigin = stored && typeof stored[JournalWriter.STORAGE_KEY_SYNC_ORIGIN] === "string" ? stored[JournalWriter.STORAGE_KEY_SYNC_ORIGIN] : "";
  if (ALLOWED_EDGEBOOK_ORIGIN_RE.test(savedOrigin)) return savedOrigin;
  return JournalWriter.EDGEBOOK_ORIGIN;
}

async function refreshAuthTokenSilently(preferredOrigin) {
  const primary = await resolveActiveEdgeBookOrigin(preferredOrigin);
  const candidates = primary === JournalWriter.EDGEBOOK_ORIGIN
    ? [primary]
    : [primary, JournalWriter.EDGEBOOK_ORIGIN];

  for (const originCandidate of candidates) {
    try {
      const resp = await fetch(`${originCandidate}/api/embed/session`, {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) continue;
      const data = await resp.json().catch(() => null);
      if (data && typeof data.token === "string" && data.token.length > 10) {
        const patch = {
          [JournalWriter.STORAGE_KEY_AUTH_TOKEN]: data.token,
          [JournalWriter.STORAGE_KEY_SYNC_ORIGIN]: originCandidate,
          [JournalWriter.STORAGE_KEY_AUTH_SYNCED_AT]: Date.now(),
          [JournalWriter.STORAGE_KEY_AUTH_EXPIRED]: false,
          [JournalWriter.STORAGE_KEY_LAST_SYNC_ERROR]: null,
        };
        if (data.user && typeof data.user === "object") {
          patch[JournalWriter.STORAGE_KEY_AUTH_USER] = {
            name: data.user.name || "",
            email: data.user.email || "",
          };
        }
        await storageLocal.set(patch);
        DebugLog.log("info", "auth", "Silently refreshed EdgeBook Drive session token", { origin: originCandidate });
        return { token: data.token, origin: originCandidate, user: patch[JournalWriter.STORAGE_KEY_AUTH_USER] || null };
      }
    } catch {
      /* ignore network/offline errors */
    }
  }
  return null;
}

async function notifyEdgeBookTabsDriveSynced(info) {
  const tabs = await safeQueryTabs({});
  const ebTabs = tabs.filter((t) => t && t.id != null && typeof t.url === "string" && EDGEBOOK_TAB_URL_RE.test(t.url));
  for (const tab of ebTabs) {
    try {
      api.tabs.sendMessage(
        tab.id,
        {
          type: "EB_DRIVE_SYNCED",
          syncedCount: (info && info.synced) || 0,
          syncedIds: (info && info.syncedIds) || [],
          tsMs: (info && info.syncedAt) || Date.now(),
        },
        () => {
          void readLastError();
        }
      );
    } catch {
      /* ignore */
    }
  }
}

async function openOrFocusEdgeBookUrl(targetUrl, origin) {
  const tabs = await safeQueryTabs({});
  const matching = tabs.find((t) => t && t.id != null && typeof t.url === "string" && (origin ? t.url.startsWith(origin) : EDGEBOOK_TAB_URL_RE.test(t.url)));
  if (matching) {
    const updateProps = { active: true };
    if (matching.url !== targetUrl) updateProps.url = targetUrl;
    await safeUpdateTab(matching.id, updateProps);
    if (matching.windowId != null) {
      await safeUpdateWindow(matching.windowId, { focused: true });
    }
    return matching;
  }
  return safeCreateTab({ url: targetUrl });
}

async function startEdgeBookLogin() {
  await ensureInitialized();
  const origin = await resolveActiveEdgeBookOrigin();
  const refreshed = await refreshAuthTokenSilently(origin);
  if (refreshed && refreshed.token) {
    await writer.syncPending({ force: true }).catch(() => null);
    await broadcastFullState();
    const journalUrl = `${refreshed.origin}/journal`;
    await openOrFocusEdgeBookUrl(journalUrl, refreshed.origin);
    return { ok: true, alreadySignedIn: true, url: journalUrl, user: refreshed.user || null };
  }
  const loginUrl = `${origin}/login?next=%2Fjournal`;
  await openOrFocusEdgeBookUrl(loginUrl, origin);
  return { ok: true, alreadySignedIn: false, url: loginUrl };
}

async function persistUiSnapshot(state) {
  const compact = {
    ok: true,
    openTrades: state.openTrades || [],
    trades: Array.isArray(state.trades) ? state.trades.slice(0, 25) : [],
    pendingSyncCount: state.pendingSyncCount || 0,
    hasAuthToken: Boolean(state.hasAuthToken),
    authUser: state.authUser || null,
    authExpired: Boolean(state.authExpired),
    lastSyncAt: state.lastSyncAt || null,
    lastSyncError: state.lastSyncError || null,
    syncOrigin: state.syncOrigin || JournalWriter.EDGEBOOK_ORIGIN,
    connectionDoctor: state.connectionDoctor || null,
    updatedAt: Date.now(),
  };
  const payload = { [STORAGE_KEY_UI_SNAPSHOT]: compact };
  const writes = [];
  if (storageSession) writes.push(storageSession.set(payload));
  if (storageLocal) writes.push(storageLocal.set(payload));
  await Promise.all(writes);
}

async function buildDashboardState() {
  await ensureInitialized();
  const [trades, queue, syncMeta, connectionDoctor] = await Promise.all([
    writer.loadTrades(),
    writer.loadQueue(),
    writer.getSyncMeta(),
    computeConnectionDoctor(),
  ]);
  const eventTrace = DebugLog.getEventTrace(200);
  const rawFrames = DebugLog.getSanitizedFrames(200);
  const state = {
    ok: true,
    trades,
    openTrades: builder.getOpenTrades(),
    pendingSyncCount: queue.length,
    hasAuthToken: Boolean(syncMeta && syncMeta.hasAuthToken),
    authUser: (syncMeta && syncMeta.authUser) || null,
    authExpired: Boolean(syncMeta && syncMeta.authExpired),
    lastSyncAt: (syncMeta && syncMeta.lastSyncAt) || null,
    lastSyncError: (syncMeta && syncMeta.lastSyncError) || null,
    syncOrigin: (syncMeta && syncMeta.syncOrigin) || JournalWriter.EDGEBOOK_ORIGIN,
    debugEnabled: DebugLog.isEnabled(),
    debugEntries: DebugLog.getEntries(),
    eventTraceCount: eventTrace.length,
    eventTrace,
    rawFramesCount: rawFrames.length,
    backoff: writer.getBackoffState(),
    connectionDoctor,
  };
  persistUiSnapshot(state).catch(() => {});
  return state;
}

async function broadcastFullState() {
  const state = await buildDashboardState();
  if (uiPorts.size > 0) {
    broadcastToUi({ type: "STATE_UPDATE", state });
  }
}

function ensureInitialized() {
  if (readyPromise) return readyPromise;
  readyPromise = (async () => {
    await DebugLog.init(storageLocal);
    let savedState = null;
    function mergeTrackedTabMaps(savedMap, currentMap) {
      const merged = Object.assign({}, savedMap || {});
      for (const [k, cur] of Object.entries(currentMap || {})) {
        const prev = merged[k];
        if (!prev) {
          merged[k] = cur;
        } else {
          merged[k] = {
            url: cur.url || prev.url,
            platform: cur.platform || prev.platform,
            injectedAt: prev.injectedAt || cur.injectedAt,
            lastHeartbeatAt: Math.max(prev.lastHeartbeatAt || 0, cur.lastHeartbeatAt || 0),
            mainWorldConfirmed: Boolean(prev.mainWorldConfirmed || cur.mainWorldConfirmed),
            brokerEventCount: Math.max(prev.brokerEventCount || 0, cur.brokerEventCount || 0),
            lastBrokerEventAt: Math.max(prev.lastBrokerEventAt || 0, cur.lastBrokerEventAt || 0) || null,
          };
        }
      }
      return merged;
    }
    if (storageSession) {
      const sess = await storageSession.get([STORAGE_KEY_BUILDER_STATE, STORAGE_KEY_TRACKED_TABS]);
      if (sess && sess[STORAGE_KEY_BUILDER_STATE]) {
        savedState = sess[STORAGE_KEY_BUILDER_STATE];
      }
      if (sess && sess[STORAGE_KEY_TRACKED_TABS] && typeof sess[STORAGE_KEY_TRACKED_TABS] === "object") {
        trackedTabs = mergeTrackedTabMaps(sess[STORAGE_KEY_TRACKED_TABS], trackedTabs);
      }
    }
    if (!savedState) {
      const loc = await storageLocal.get([STORAGE_KEY_BUILDER_STATE, STORAGE_KEY_TRACKED_TABS]);
      if (loc && loc[STORAGE_KEY_BUILDER_STATE]) {
        savedState = loc[STORAGE_KEY_BUILDER_STATE];
      }
      if (loc && loc[STORAGE_KEY_TRACKED_TABS] && typeof loc[STORAGE_KEY_TRACKED_TABS] === "object") {
        trackedTabs = mergeTrackedTabMaps(loc[STORAGE_KEY_TRACKED_TABS], trackedTabs);
      }
    }
    async function proxyDriveFetch(path, init) {
      const tabs = await safeQueryTabs({});
      const ebTab = tabs.find(
        (t) =>
          t &&
          t.id != null &&
          typeof t.url === "string" &&
          /^https:\/\/edgebook-journal\.vercel\.app\/|^http:\/\/localhost:\d+\//.test(t.url)
      );
      if (!ebTab) return null;
      return new Promise((resolve) => {
        try {
          api.tabs.sendMessage(
            ebTab.id,
            {
              type: "EB_PROXY_DRIVE_FETCH",
              path,
              method: (init && init.method) || "GET",
              headers: (init && init.headers) || {},
              body: init && init.body,
            },
            (resp) => {
              const err = readLastError();
              if (err || !resp) {
                resolve(null);
                return;
              }
              resolve({
                ok: Boolean(resp.ok),
                status: Number(resp.status) || 0,
                json: async () => JSON.parse(resp.text || "{}"),
                text: async () => resp.text || "",
              });
            }
          );
        } catch {
          resolve(null);
        }
      });
    }

    const postExitLoc = await storageLocal.get([PostExitTracker.STORAGE_KEY_POST_EXIT_TRACKERS]);
    const savedPostExit = postExitLoc && postExitLoc[PostExitTracker.STORAGE_KEY_POST_EXIT_TRACKERS] ? postExitLoc[PostExitTracker.STORAGE_KEY_POST_EXIT_TRACKERS] : null;
    postExitTracker = PostExitTracker.createPostExitTracker(savedPostExit);
    builder = TradeBuilder.createTradeBuilder(savedState || null);
    writer = JournalWriter.createJournalWriter({
      storage: storageLocal,
      logger: DebugLog,
      origin: JournalWriter.EDGEBOOK_ORIGIN,
      proxyFetch: proxyDriveFetch,
      refreshToken: refreshAuthTokenSilently,
      onSynced: (info) => {
        notifyEdgeBookTabsDriveSynced(info).catch(() => {});
      },
    });
    updateActionBadge();
    DebugLog.log("info", "background", "EdgeBook Silent Trade Capture initialized", {
      restoredOpenTrades: builder.getOpenTrades().length,
      trackedTabsCount: Object.keys(trackedTabs).length,
    });
    // Silently pick up or refresh an existing 30-day EdgeBook session cookie & flush any queued trades
    writer.getSyncMeta().then(async (meta) => {
      const tokenAgeMs = meta && meta.authSyncedAt ? Date.now() - meta.authSyncedAt : Infinity;
      if (!meta || !meta.hasAuthToken || meta.authExpired || tokenAgeMs > 12 * 60 * 60 * 1000) {
        const refreshed = await refreshAuthTokenSilently();
        if (refreshed && refreshed.token) {
          await writer.syncPending({ force: true }).catch(() => null);
          broadcastFullState().catch(() => {});
        }
      } else {
        const [queue, trades] = await Promise.all([writer.loadQueue(), writer.loadTrades()]);
        const needsRepair = trades.some(
          (t) => t && (!t.challengeId || (t.captureSource && t.captureSource.timezone !== "America/New_York"))
        );
        if (queue.length > 0 || needsRepair) {
          await writer.syncPending({ force: needsRepair, respectBackoff: !needsRepair }).catch(() => null);
          broadcastFullState().catch(() => {});
        }
      }
    }).catch(() => {});
  })();
  return readyPromise;
}

async function persistBuilderState() {
  if (!builder) return;
  const snap = builder.exportState();
  const writes = [storageLocal.set({ [STORAGE_KEY_BUILDER_STATE]: snap })];
  if (storageSession) {
    writes.push(storageSession.set({ [STORAGE_KEY_BUILDER_STATE]: snap }));
  }
  await Promise.all(writes);
}

async function persistPostExitState() {
  if (!postExitTracker) return;
  const snap = postExitTracker.exportState();
  await storageLocal.set({ [PostExitTracker.STORAGE_KEY_POST_EXIT_TRACKERS]: snap });
}

async function applyPostExitTransitions(transitions) {
  if (!Array.isArray(transitions) || transitions.length === 0) return;
  await persistPostExitState();
  for (const tr of transitions) {
    await writer.updateTradePostExit(tr.tradeId, tr.summary);
  }
  broadcastFullState().catch(() => {});
}

async function openDashboardTab() {
  const url = api.runtime.getURL("dashboard.html");
  const existing = await safeQueryTabs({ url });
  if (existing && existing.length > 0 && existing[0].id != null) {
    await safeUpdateTab(existing[0].id, { active: true });
    if (existing[0].windowId != null) {
      await safeUpdateWindow(existing[0].windowId, { focused: true });
    }
    return;
  }
  await safeCreateTab({ url });
}

const BROKER_ACTIVITY_TYPES = new Set([
  "BROKER_NET_SEEN",
  EventModel.EVENT_TYPES.POSITION_OPENED,
  EventModel.EVENT_TYPES.POSITION_CLOSED,
  EventModel.EVENT_TYPES.PARTIAL_CLOSE,
  EventModel.EVENT_TYPES.SCALE_IN,
  EventModel.EVENT_TYPES.SL_SET,
  EventModel.EVENT_TYPES.SL_MODIFIED,
  EventModel.EVENT_TYPES.SL_CANCELLED,
  EventModel.EVENT_TYPES.TP_SET,
  EventModel.EVENT_TYPES.TP_MODIFIED,
  EventModel.EVENT_TYPES.TP_CANCELLED,
  EventModel.EVENT_TYPES.ENTRY_MODIFIED,
  EventModel.EVENT_TYPES.COMMISSION,
  EventModel.EVENT_TYPES.BALANCE_HISTORY_ROW,
  EventModel.EVENT_TYPES.PRICE_TICK,
]);

let dragFlushTimer = null;

function scheduleDragFlush() {
  if (dragFlushTimer) clearTimeout(dragFlushTimer);
  if (!builder || typeof builder.hasPendingDrags !== "function" || !builder.hasPendingDrags()) {
    dragFlushTimer = null;
    return;
  }
  const waitMs = (TradeBuilder.DEFAULT_DRAG_DEBOUNCE_MS || 1500) + 60;
  dragFlushTimer = setTimeout(async () => {
    dragFlushTimer = null;
    if (!builder || typeof builder.flushPendingDrags !== "function") return;
    const committed = builder.flushPendingDrags(Date.now(), { force: false });
    if (committed && committed.length > 0) {
      for (const c of committed) {
        const rec = c.record || c;
        DebugLog.log("info", "drag-coalescer", `Committed ${c.kind} drag (${rec.fromPrice} -> ${rec.toPrice}, ${rec.rawStepCount} steps, ${rec.dragDuration}ms)`, rec);
      }
      await persistBuilderState();
      broadcastFullState().catch(() => {});
    } else if (builder.hasPendingDrags()) {
      scheduleDragFlush();
    } else {
      broadcastToUi({
        type: "LIVE_TICK",
        openTrades: builder.getOpenTrades(),
        tsMs: Date.now(),
      });
    }
  }, waitMs);
}

async function handleTradeEvent(rawEvent, senderTab) {
  await ensureInitialized();

  const rawTrace = rawEvent && rawEvent.meta && rawEvent.meta._rawTrace ? rawEvent.meta._rawTrace : null;
  const traceSource = (rawTrace && rawTrace.source) || "adapter";
  const traceRaw = rawTrace && rawTrace.raw !== undefined ? rawTrace.raw : rawEvent;

  let cleanEvent = rawEvent;
  if (rawEvent && rawEvent.meta && rawEvent.meta._rawTrace) {
    const cleanMeta = Object.assign({}, rawEvent.meta);
    delete cleanMeta._rawTrace;
    cleanEvent = Object.assign({}, rawEvent, { meta: cleanMeta });
  }

  // Record tab heartbeat + broker-data receipt for Connection Doctor
  if (senderTab && senderTab.id != null) {
    const isBrokerActivity = Boolean(cleanEvent && BROKER_ACTIVITY_TYPES.has(cleanEvent.type));
    const prevRec = trackedTabs[String(senderTab.id)];
    const hadBrokerBefore = Boolean(prevRec && prevRec.brokerEventCount > 0);
    recordTabHeartbeat(senderTab.id, senderTab.url || "", true, isBrokerActivity);
    if (isBrokerActivity && !hadBrokerBefore) {
      broadcastFullState().catch(() => {});
    }
  }

  const DIAGNOSTIC_TYPES = new Set([
    EventModel.EVENT_TYPES.SELECTOR_MISS,
    "ADAPTER_BOOT",
    "TOAST_CONTAINER_ATTACHED",
    "BROKER_NET_SEEN",
    "UNMATCHED_TOAST",
  ]);

  if (cleanEvent && DIAGNOSTIC_TYPES.has(cleanEvent.type)) {
    DebugLog.recordEventMapping({
      platform: cleanEvent.platform || "adapter",
      source: traceSource,
      raw: traceRaw,
      normalized: cleanEvent,
      outcome: cleanEvent.type === EventModel.EVENT_TYPES.SELECTOR_MISS ? "selector_miss" : "diagnostic",
    });
    return { ok: true, diagnostic: true };
  }

  // Balance History rows -> parse & reconcile saved trades immediately
  if (cleanEvent && cleanEvent.type === EventModel.EVENT_TYPES.BALANCE_HISTORY_ROW) {
    const rowPayload = (cleanEvent.meta && cleanEvent.meta.balanceRow) || traceRaw;
    const parsed = Reconciler.parseBalanceHistoryRow(rowPayload);
    DebugLog.recordEventMapping({
      platform: cleanEvent.platform || "tradingview",
      source: traceSource,
      raw: traceRaw,
      normalized: cleanEvent,
      outcome: parsed ? "balance_reconcile" : "balance_unparsed",
    });
    if (parsed) {
      const recRes = await writer.recordBalanceRowsAndReconcile([parsed]);
      if (recRes && (recRes.reconciledCount > 0 || recRes.addedRows > 0)) {
        broadcastFullState().catch(() => {});
      }
      return { ok: true, reconciled: recRes };
    }
    return { ok: true };
  }

  const outcome = builder.processEvent(cleanEvent);
  if (outcome.deduped) {
    DebugLog.recordEventMapping({
      platform: cleanEvent && cleanEvent.platform,
      source: traceSource,
      raw: traceRaw,
      normalized: cleanEvent,
      outcome: "deduped",
    });
    return { ok: true, deduped: true };
  }

  // Intermediate SL/TP/Entry drag step -> debug log only, broadcast live "Adjusting..." state, schedule debounce commit
  if (outcome.dragPending || outcome.intermediateDragStep) {
    DebugLog.recordEventMapping({
      platform: cleanEvent && cleanEvent.platform,
      source: traceSource,
      raw: traceRaw,
      normalized: cleanEvent,
      outcome: "drag_intermediate",
    });
    broadcastToUi({
      type: "LIVE_TICK",
      openTrades: builder.getOpenTrades(),
      tsMs: Date.now(),
    });
    scheduleDragFlush();
    return { ok: true, dragPending: true, openCount: builder.getOpenTrades().length };
  }

  // Fast path for PRICE_TICK: throttle UI broadcast at 4/sec, light session mirror, + feed post-exit trackers
  if (outcome.isTick) {
    if (postExitTracker && cleanEvent && cleanEvent.price != null) {
      const transitions = postExitTracker.processTick({
        platform: cleanEvent.platform,
        symbol: cleanEvent.symbol,
        rawSymbol: cleanEvent.rawSymbol || cleanEvent.symbol,
        price: cleanEvent.price,
        tsMs: cleanEvent.tsMs || Date.now(),
      });
      if (transitions.length > 0) {
        await applyPostExitTransitions(transitions);
      }
    }
    const symKey = cleanEvent ? `${cleanEvent.platform}:${cleanEvent.symbol}` : "tick";
    const now = Date.now();
    const lastSent = lastUiTickBroadcastAt.get(symKey) || 0;
    if (outcome.activeTrade && now - lastSent >= UI_TICK_THROTTLE_MS) {
      lastUiTickBroadcastAt.set(symKey, now);
      broadcastToUi({
        type: "LIVE_TICK",
        openTrades: builder.getOpenTrades(),
        tsMs: now,
      });
      if (storageSession) {
        storageSession.set({ [STORAGE_KEY_BUILDER_STATE]: builder.exportState() }).catch(() => {});
      }
    }
    if (outcome.committedDrags && outcome.committedDrags.length > 0) {
      await persistBuilderState();
      broadcastFullState().catch(() => {});
    }
    return { ok: true, tick: true, openCount: builder.getOpenTrades().length };
  }

  DebugLog.recordEventMapping({
    platform: cleanEvent && cleanEvent.platform,
    source: traceSource,
    raw: traceRaw,
    normalized: cleanEvent,
    outcome: outcome.closedTrades && outcome.closedTrades.length > 0 ? "closed_and_saved" : "accepted",
  });

  await persistBuilderState();
  updateActionBadge();

  const savedEntries = [];
  for (const closedTrade of outcome.closedTrades) {
    const psychology = PsychologyEngine.analyzeTrade(closedTrade);
    const postExitSummary = postExitTracker ? postExitTracker.registerClosedTrade(closedTrade) : null;
    if (postExitSummary) {
      await persistPostExitState();
    }
    const entry = await writer.saveEntry(closedTrade, psychology, postExitSummary);
    savedEntries.push(entry);
  }

  broadcastFullState().catch(() => {});

  return {
    ok: true,
    openCount: builder.getOpenTrades().length,
    closedCount: savedEntries.length,
    savedIds: savedEntries.map((e) => e.id),
  };
}

// Always-on programmatic injection on install & browser startup
if (api.runtime && api.runtime.onInstalled) {
  api.runtime.onInstalled.addListener(() => {
    injectAllOpenTradingTabs()
      .then(() => broadcastFullState())
      .catch(() => {});
  });
}

if (api.runtime && api.runtime.onStartup) {
  api.runtime.onStartup.addListener(() => {
    injectAllOpenTradingTabs()
      .then(() => broadcastFullState())
      .catch(() => {});
  });
}

// Keep Connection Doctor accurate when trading tabs close or navigate
if (api.tabs && api.tabs.onRemoved) {
  api.tabs.onRemoved.addListener((tabId) => {
    const key = String(tabId);
    if (trackedTabs[key]) {
      delete trackedTabs[key];
      persistTrackedTabs().catch(() => {});
      broadcastFullState().catch(() => {});
    }
  });
}

if (api.tabs && api.tabs.onUpdated) {
  api.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo && changeInfo.status === "complete" && tab && ConnectionDoctor.isTradingUrl(tab.url || "")) {
      broadcastFullState().catch(() => {});
    }
  });
}

// Long-lived ports for content scripts (SW keep-alive + low latency) & UI (dashboard/popup)
if (api.runtime && api.runtime.onConnect) {
  api.runtime.onConnect.addListener((port) => {
    if (!port) return;

    if (port.name === "eb-dashboard-port" || port.name === "eb-popup-port") {
      uiPorts.add(port);
      buildDashboardState()
        .then((state) => {
          try {
            port.postMessage({ type: "STATE_UPDATE", state });
          } catch {
            uiPorts.delete(port);
          }
        })
        .catch(() => {});
      port.onDisconnect.addListener(() => {
        void readLastError();
        uiPorts.delete(port);
      });
      return;
    }

    if (port.name === "eb-content-port") {
      const senderTab = port.sender && port.sender.tab ? port.sender.tab : null;
      port.onDisconnect.addListener(() => {
        void readLastError();
      });
      port.onMessage.addListener((msg) => {
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "EB_TAB_HELLO" || msg.type === "EB_TAB_HEARTBEAT") {
          const tabId = senderTab && senderTab.id != null ? senderTab.id : null;
          if (tabId != null) {
            ensureInitialized()
              .then(() => {
                const hadRec = Boolean(trackedTabs[String(tabId)] && trackedTabs[String(tabId)].mainWorldConfirmed);
                recordTabHeartbeat(tabId, msg.pageUrl || (senderTab && senderTab.url) || "", Boolean(msg.mainWorldConfirmed), false);
                if (!hadRec || msg.type === "EB_TAB_HELLO") {
                  broadcastFullState().catch(() => {});
                }
              })
              .catch(() => {});
          }
          return;
        }
        if (msg.type === "EB_TRADE_EVENT" && msg.event) {
          handleTradeEvent(msg.event, senderTab).catch((err) => {
            DebugLog.log("error", "background", "Port event error", { error: String(err) });
          });
        } else if (msg.type === "EB_RAW_FRAME" && msg.frame) {
          ensureInitialized()
            .then(() => {
              DebugLog.recordSanitizedFrame(msg.frame);
            })
            .catch(() => {});
        }
      });
    }
  });
}

// Periodic retry alarm for Drive sync queue & silent session refresh (respects exponential backoff)
if (api.alarms) {
  api.alarms.create(SYNC_ALARM_NAME, { periodInMinutes: 1 });
  api.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm && alarm.name === SYNC_ALARM_NAME) {
      await ensureInitialized();
      if (postExitTracker) {
        const expired = postExitTracker.sweepExpired(Date.now());
        if (expired.length > 0) {
          await applyPostExitTransitions(expired);
        }
        postExitTracker.pruneCompleted();
      }
      const meta = await writer.getSyncMeta().catch(() => null);
      const tokenAgeMs = meta && meta.authSyncedAt ? Date.now() - meta.authSyncedAt : Infinity;
      if (!meta || !meta.hasAuthToken || meta.authExpired || tokenAgeMs > 12 * 60 * 60 * 1000) {
        await refreshAuthTokenSilently().catch(() => null);
      }
      writer
        .syncPending({ respectBackoff: true })
        .then((res) => {
          if (res && res.synced > 0) broadcastFullState().catch(() => {});
        })
        .catch(() => {});
    }
  });
}

function safeReply(sendResponse, payload) {
  try {
    sendResponse(payload);
  } catch {
    /* channel already closed */
  }
}

// Message bus (adapters, edgebook-sync, dashboard, popup)
// HARD RULE: Every path MUST call sendResponse (even errors and unknown types) so Chrome never
// logs "The message port closed before a response was received."
api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object") {
    safeReply(sendResponse, { ok: false, error: "invalid_message" });
    return false;
  }

  if (msg.type === "EB_PING") {
    safeReply(sendResponse, { ok: true, tsMs: Date.now() });
    return false;
  }

  if (msg.type === "EB_TAB_HELLO" || msg.type === "EB_TAB_HEARTBEAT") {
    const tabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : null;
    const pageUrl = String(msg.pageUrl || (sender && sender.tab && sender.tab.url) || "");
    ensureInitialized()
      .then(() => {
        if (tabId != null) {
          recordTabHeartbeat(tabId, pageUrl, Boolean(msg.mainWorldConfirmed), false);
          if (msg.type === "EB_TAB_HELLO") {
            broadcastFullState().catch(() => {});
          }
        }
        safeReply(sendResponse, { ok: true, tabId });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_OPEN_DASHBOARD") {
    openDashboardTab()
      .then(() => safeReply(sendResponse, { ok: true }))
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_OPEN_URL") {
    const targetUrl = typeof msg.url === "string" ? msg.url : "";
    if (!targetUrl) {
      safeReply(sendResponse, { ok: false, error: "missing_url" });
      return false;
    }
    safeCreateTab({ url: targetUrl })
      .then((tab) => safeReply(sendResponse, { ok: Boolean(tab), tabId: tab ? tab.id : null }))
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_REINJECT_TRADING_TABS") {
    injectAllOpenTradingTabs()
      .then(async (results) => {
        const state = await buildDashboardState();
        broadcastToUi({ type: "STATE_UPDATE", state });
        safeReply(sendResponse, { ok: true, results, state });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_ENSURE_MAIN_WORLD") {
    const tabId = sender && sender.tab && sender.tab.id != null ? sender.tab.id : null;
    const pageUrl = String(msg.pageUrl || (sender && sender.tab && sender.tab.url) || "");
    if (tabId == null || !api.scripting || typeof api.scripting.executeScript !== "function") {
      safeReply(sendResponse, { ok: false, reason: "scripting_unavailable" });
      return false;
    }
    injectIntoTab(tabId, pageUrl)
      .then((res) => {
        broadcastFullState().catch(() => {});
        safeReply(sendResponse, res);
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_TRADE_EVENT") {
    const senderTab = sender && sender.tab ? sender.tab : null;
    handleTradeEvent(msg.event, senderTab)
      .then((res) => safeReply(sendResponse, res))
      .catch((err) => {
        DebugLog.log("error", "background", "Error processing trade event", { error: String(err) });
        safeReply(sendResponse, { ok: false, error: String(err) });
      });
    return true;
  }

  if (msg.type === "EB_RAW_FRAME" && msg.frame) {
    ensureInitialized()
      .then(() => {
        DebugLog.recordSanitizedFrame(msg.frame);
        safeReply(sendResponse, { ok: true });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_START_LOGIN") {
    startEdgeBookLogin()
      .then((res) => safeReply(sendResponse, res))
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_OPEN_WEB_JOURNAL") {
    ensureInitialized()
      .then(async () => {
        await writer.syncPending({ force: true }).catch(() => null);
        broadcastFullState().catch(() => {});
        const origin = await resolveActiveEdgeBookOrigin();
        const tab = await openOrFocusEdgeBookUrl(`${origin}/journal`, origin);
        safeReply(sendResponse, { ok: Boolean(tab), tabId: tab ? tab.id : null });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_SET_AUTH_TOKEN") {
    ensureInitialized()
      .then(async () => {
        if (typeof msg.token === "string" && msg.token.length > 10) {
          const patch = {
            [JournalWriter.STORAGE_KEY_AUTH_TOKEN]: msg.token,
            [JournalWriter.STORAGE_KEY_AUTH_SYNCED_AT]: Date.now(),
            [JournalWriter.STORAGE_KEY_AUTH_EXPIRED]: false,
            [JournalWriter.STORAGE_KEY_LAST_SYNC_ERROR]: null,
          };
          if (typeof msg.origin === "string" && ALLOWED_EDGEBOOK_ORIGIN_RE.test(msg.origin)) {
            patch[JournalWriter.STORAGE_KEY_SYNC_ORIGIN] = msg.origin;
          }
          if (msg.user && typeof msg.user === "object") {
            patch[JournalWriter.STORAGE_KEY_AUTH_USER] = {
              name: msg.user.name || "",
              email: msg.user.email || "",
            };
          }
          await storageLocal.set(patch);
          DebugLog.log("info", "auth", "Updated EdgeBook Drive sync token", { origin: patch[JournalWriter.STORAGE_KEY_SYNC_ORIGIN] || JournalWriter.EDGEBOOK_ORIGIN });
          const syncRes = await writer.syncPending({ force: true }).catch(() => null);
          broadcastFullState().catch(() => {});
          safeReply(sendResponse, { ok: true, syncRes });
        } else {
          safeReply(sendResponse, { ok: false, error: "invalid_token" });
        }
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_GET_DASHBOARD_STATE") {
    buildDashboardState()
      .then((state) => safeReply(sendResponse, state))
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_DUMP_EVENT_TRACE") {
    ensureInitialized()
      .then(() => {
        const events = DebugLog.getEventTrace(200);
        safeReply(sendResponse, {
          ok: true,
          exportedAt: new Date().toISOString(),
          count: events.length,
          events,
        });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_DUMP_SANITIZED_FRAMES") {
    ensureInitialized()
      .then(() => {
        const frames = DebugLog.getSanitizedFrames(200);
        safeReply(sendResponse, {
          ok: true,
          exportedAt: new Date().toISOString(),
          count: frames.length,
          sanitized: true,
          frames,
        });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_CLEAR_EVENT_TRACE") {
    ensureInitialized()
      .then(() => {
        DebugLog.clearEventTrace();
        DebugLog.clearSanitizedFrames();
        safeReply(sendResponse, { ok: true });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_SYNC_NOW") {
    ensureInitialized()
      .then(() => writer.syncPending({ force: true }))
      .then((res) => {
        broadcastFullState().catch(() => {});
        safeReply(sendResponse, { ok: true, result: res });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err && err.message ? err.message : err) }));
    return true;
  }

  if (msg.type === "EB_TOGGLE_DEBUG") {
    ensureInitialized()
      .then(() => {
        const next = DebugLog.setEnabled(Boolean(msg.enabled));
        safeReply(sendResponse, { ok: true, debugEnabled: next });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_CLEAR_DEBUG") {
    ensureInitialized()
      .then(() => {
        DebugLog.clear();
        DebugLog.clearEventTrace();
        DebugLog.clearSanitizedFrames();
        safeReply(sendResponse, { ok: true });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_POST_EXIT_BACKFILL") {
    ensureInitialized()
      .then(async () => {
        if (!postExitTracker) {
          safeReply(sendResponse, { ok: false, error: "tracker_unavailable" });
          return;
        }
        const transitions = postExitTracker.processBars({
          platform: msg.platform,
          symbol: msg.symbol,
          rawSymbol: msg.rawSymbol,
          bars: Array.isArray(msg.bars) ? msg.bars : [],
        });
        if (transitions.length > 0) {
          await applyPostExitTransitions(transitions);
        } else {
          await persistPostExitState();
        }
        safeReply(sendResponse, { ok: true, transitionsCount: transitions.length });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_GET_POST_EXIT_BACKFILL_REQUESTS") {
    ensureInitialized()
      .then(() => {
        const requests = postExitTracker ? postExitTracker.getBackfillRequests(Date.now()) : [];
        safeReply(sendResponse, { ok: true, requests });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_UPDATE_TRADE_META") {
    ensureInitialized()
      .then(async () => {
        const updated = await writer.updateTradeMeta(msg.id, msg.patch || {});
        broadcastFullState().catch(() => {});
        safeReply(sendResponse, { ok: Boolean(updated), trade: updated });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_DELETE_TRADE") {
    ensureInitialized()
      .then(async () => {
        const trades = await writer.loadTrades();
        const deleted = trades.find((t) => t && t.id === msg.id) || null;
        const nextTrades = trades.filter((t) => t && t.id !== msg.id);
        const queue = await writer.loadQueue();
        const nextQueue = queue.filter((id) => id !== msg.id);
        await storageLocal.set({
          [JournalWriter.STORAGE_KEY_TRADES]: nextTrades,
          [JournalWriter.STORAGE_KEY_SYNC_QUEUE]: nextQueue,
        });
        broadcastFullState().catch(() => {});
        safeReply(sendResponse, { ok: true, deleted });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  if (msg.type === "EB_RESTORE_TRADE") {
    ensureInitialized()
      .then(async () => {
        const ok = await writer.restoreTrade(msg.entry);
        broadcastFullState().catch(() => {});
        safeReply(sendResponse, { ok });
      })
      .catch((err) => safeReply(sendResponse, { ok: false, error: String(err) }));
    return true;
  }

  // Always respond to unknown message types so the channel never closes without a response.
  safeReply(sendResponse, { ok: false, error: "unknown_message_type", type: String(msg.type || "") });
  return false;
});

ensureInitialized()
  .then(() => buildDashboardState())
  .catch(() => {});
