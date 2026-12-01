/* Edgebook Quick Plan — background service worker (MV3).
 * Runs on Safari (macOS) and Chromium browsers (Brave, Chrome, Edge).
 *
 * Design rules that keep it fast and reliable:
 *  - The hot path (toggle, theme, settings, session) never waits on the network.
 *    Everything is read from storage.local; the session is revalidated in the background.
 *  - Content scripts read/write storage.local directly and react to storage.onChanged,
 *    so syncing keeps working even while this service worker is asleep.
 *  - All listeners are registered synchronously at top level (required for MV3 wake-ups).
 *  - onMessage uses sendResponse + `return true`, which works in Safari AND Chromium
 *    (returning a Promise only works in Safari/Firefox).
 */
"use strict";

const EDGEBOOK_ORIGIN = "https://edgebook-journal.vercel.app";
const api = globalThis.browser ?? globalThis.chrome;

const K = {
  token: "eb_session_token",
  user: "eb_session_user",
  theme: "eb_theme",
  windowState: "eb_window_state",
  settings: "eb_settings",
  syncedAt: "eb_synced_at",
  ping: "eb_ping",
};

const REFRESH_ALARM = "eb-session-refresh";
const SESSION_MIN_GAP_MS = 15_000;
const SEND_TIMEOUT_MS = 1500;
const DEDUP_MS = 350;
const SYNC_WHITELIST = new Set([K.theme, K.token, K.user, K.syncedAt]);

/* ---------- small utilities ---------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const withTimeout = (p, ms) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

const storageGet = async (keys) => {
  try { return (await api.storage.local.get(keys)) || {}; } catch { return {}; }
};
const storageSet = async (patch) => {
  try { await api.storage.local.set(patch); return true; } catch { return false; }
};

function hostOf(url) {
  try { return new URL(url); } catch { return null; }
}
function isTradingViewUrl(url) {
  const u = hostOf(url);
  return Boolean(u && u.protocol === "https:" && (u.hostname === "tradingview.com" || u.hostname.endsWith(".tradingview.com")));
}
function isEdgebookUrl(url) {
  const u = hostOf(url);
  return Boolean(u && u.origin === EDGEBOOK_ORIGIN);
}

const lastCommandAt = new Map();
function shouldSkipDuplicate(tabId, name) {
  const key = `${tabId}:${name}`;
  const now = Date.now();
  if (now - (lastCommandAt.get(key) ?? 0) < DEDUP_MS) return true;
  lastCommandAt.set(key, now);
  return false;
}

async function getActiveTab() {
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

function sendToTab(tabId, message) {
  return withTimeout(Promise.resolve(api.tabs.sendMessage(tabId, message)), SEND_TIMEOUT_MS);
}

/* ---------- session (stale-while-revalidate) ---------- */

let sessionInflight = null;
let lastSessionAttempt = 0;

function refreshSession({ force = false } = {}) {
  if (sessionInflight) return sessionInflight;
  if (!force && Date.now() - lastSessionAttempt < SESSION_MIN_GAP_MS) {
    return Promise.resolve({ ok: true, skipped: true });
  }
  lastSessionAttempt = Date.now();
  sessionInflight = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch(`${EDGEBOOK_ORIGIN}/api/embed/session`, {
        method: "GET",
        credentials: "include",
        cache: "no-store",
        signal: ctrl.signal,
      });
      if (!res.ok) return { ok: false, status: res.status };
      const data = await res.json();
      if (data && data.loggedIn && data.token) {
        const cur = await storageGet([K.token]);
        const patch = { [K.syncedAt]: Date.now() };
        const changed = cur[K.token] !== data.token;
        if (changed) {
          patch[K.token] = data.token;
          patch[K.user] = data.user ?? null;
        }
        await storageSet(patch);
        return { ok: true, loggedIn: true, changed };
      }
      // A background fetch can lack cookies (ITP / Brave Shields), so a "logged out"
      // answer here is NOT proof of logout. Only the first-party site script may clear it.
      return { ok: true, loggedIn: false };
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    } finally {
      clearTimeout(timer);
      sessionInflight = null;
    }
  })();
  return sessionInflight;
}

async function getCommandDiagnostics() {
  try {
    const list = await api.commands.getAll();
    const byName = {};
    for (const c of list || []) {
      byName[c.name] = {
        shortcut: c.shortcut || "",
        description: c.description || "",
        accepted: Boolean(c.shortcut && c.shortcut.trim()),
      };
    }
    return byName;
  } catch {
    return {};
  }
}

/** Instant: storage only. Kicks off a background revalidation. */
async function getBootstrap() {
  const [stored, commands] = await Promise.all([
    storageGet([K.token, K.theme, K.windowState, K.settings, K.syncedAt]),
    getCommandDiagnostics(),
  ]);
  void refreshSession();
  return {
    token: stored[K.token] ?? null,
    theme: stored[K.theme] || "system",
    windowState: stored[K.windowState] || null,
    settings: stored[K.settings] || null,
    syncedAt: stored[K.syncedAt] || 0,
    commands,
  };
}

/* ---------- content-script injection (Chromium doesn't inject into already-open tabs) ---------- */

async function isOverlayAlive(tabId) {
  try {
    const r = await sendToTab(tabId, { type: "EDGEBOOK_PING" });
    return Boolean(r?.ok);
  } catch {
    return false;
  }
}

async function ensureOverlay(tab) {
  if (!tab?.id) return false;
  if (await isOverlayAlive(tab.id)) return true;
  if (!api.scripting) return false;
  try {
    try {
      await api.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", files: ["tv-page-bridge.js"] });
    } catch { /* fallback handled by content script */ }
    await api.scripting.insertCSS({ target: { tabId: tab.id }, files: ["tradingview-overlay.css"] });
    await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["tradingview-overlay.js"] });
    await sleep(40);
    return await isOverlayAlive(tab.id);
  } catch {
    return false;
  }
}

async function injectIntoExistingTabs() {
  if (!api.scripting || !api.tabs?.query) return;
  try {
    const tabs = await api.tabs.query({ url: ["https://*.tradingview.com/*", `${EDGEBOOK_ORIGIN}/*`] });
    for (const tab of tabs) {
      if (!tab.id) continue;
      try {
        if (isTradingViewUrl(tab.url)) {
          if (await isOverlayAlive(tab.id)) continue;
          try {
            await api.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", files: ["tv-page-bridge.js"] });
          } catch { /* ignore */ }
          await api.scripting.insertCSS({ target: { tabId: tab.id }, files: ["tradingview-overlay.css"] });
          await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["tradingview-overlay.js"] });
        } else if (isEdgebookUrl(tab.url)) {
          await api.scripting.executeScript({ target: { tabId: tab.id }, files: ["edgebook-sync.js"] });
        }
      } catch { /* tab not scriptable */ }
    }
  } catch { /* ignore */ }
}

/* ---------- actions ---------- */

async function openEdgebook(path = "/dashboard") {
  try {
    const tabs = await api.tabs.query({ url: [`${EDGEBOOK_ORIGIN}/*`] });
    if (tabs[0]?.id) {
      await api.tabs.update(tabs[0].id, { active: true });
      if (tabs[0].windowId != null) await api.windows?.update(tabs[0].windowId, { focused: true });
      return;
    }
  } catch { /* fall through */ }
  await api.tabs.create({ url: `${EDGEBOOK_ORIGIN}${path}` });
}

async function toggleOnTab(tab) {
  if (!tab?.id || !isTradingViewUrl(tab.url)) {
    await openEdgebook("/dashboard");
    return;
  }
  if (!(await ensureOverlay(tab))) return;
  try {
    await sendToTab(tab.id, { type: "EDGEBOOK_TOGGLE" });
  } catch { /* tab navigating */ }
}

const capturing = new Set();
let activeTabRecTabId = null;

async function ensureOffscreenDoc() {
  if (!api.offscreen?.createDocument) return false;
  try {
    if (typeof api.runtime.getContexts === "function") {
      const contexts = await api.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] });
      if (contexts.length > 0) return true;
    }
    await api.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["USER_MEDIA"],
      justification: "Record active TradingView tab and microphone voice cleanly without the sharing banner.",
    });
    return true;
  } catch (err) {
    return /single offscreen/i.test(String(err?.message || err));
  }
}

async function startTabCaptureForTab(tab) {
  if (!tab?.id || !isTradingViewUrl(tab.url)) return { ok: false, error: "not_tradingview" };
  if (!api.tabCapture?.getMediaStreamId || !api.offscreen?.createDocument) {
    return { ok: false, error: "unsupported" };
  }
  try {
    const streamId = await api.tabCapture.getMediaStreamId({ targetTabId: tab.id });
    if (!streamId) return { ok: false, error: "no_stream_id" };
    if (!(await ensureOffscreenDoc())) return { ok: false, error: "no_offscreen" };
    activeTabRecTabId = tab.id;
    const res = await api.runtime.sendMessage({ type: "EDGEBOOK_OFFSCREEN_START", streamId });
    if (!res?.ok) {
      activeTabRecTabId = null;
      return { ok: false, error: res?.error || "offscreen_start_failed" };
    }
    return { ok: true, mode: "tabCapture", hasMic: Boolean(res.hasMic) };
  } catch (err) {
    activeTabRecTabId = null;
    return { ok: false, error: String(err?.message || err) };
  }
}

function friendlyCaptureError(err) {
  const m = String(err?.message || err || "");
  if (/MAX_CAPTURE|quota/i.test(m)) return "Capturing too fast — try again in a second";
  if (/permission|activeTab|cannot access/i.test(m)) return "Allow Quick Plan on TradingView in your browser";
  return "Couldn’t capture the chart";
}

async function runCleanCaptureOnTab(tab) {
  if (!tab?.id || !isTradingViewUrl(tab.url)) return { ok: false, error: "not_tradingview" };
  if (capturing.has(tab.id)) return { ok: true, busy: true };
  capturing.add(tab.id);
  let wasVisible = false;
  try {
    if (!(await ensureOverlay(tab))) return { ok: false, error: "overlay_unavailable" };
    const ack = await sendToTab(tab.id, { type: "EDGEBOOK_HIDE_FOR_CAPTURE" });
    wasVisible = Boolean(ack?.wasVisible);
    await sleep(50); // let the compositor commit the hidden frame
    const dataUrl = await api.tabs.captureVisibleTab(tab.windowId, { format: "png" });
    await withTimeout(Promise.resolve(api.tabs.sendMessage(tab.id, { type: "EDGEBOOK_RESTORE_WITH_CAPTURE", dataUrl })), 8000);
    return { ok: true };
  } catch (err) {
    try {
      await sendToTab(tab.id, { type: "EDGEBOOK_RESTORE_AFTER_ERROR", wasVisible, message: friendlyCaptureError(err) });
    } catch { /* ignore */ }
    return { ok: false, error: String(err?.message || err) };
  } finally {
    capturing.delete(tab.id);
  }
}

/* ---------- broadcasts (fallback path; content scripts also listen to storage.onChanged) ---------- */

async function broadcast(urlPatterns, message) {
  try {
    const tabs = await api.tabs.query({ url: urlPatterns });
    await Promise.allSettled(tabs.filter((t) => t.id).map((t) => api.tabs.sendMessage(t.id, message)));
  } catch { /* ignore */ }
}
const toTradingView = (m) => broadcast(["https://*.tradingview.com/*"], m);
const toEdgebook = (m) => broadcast([`${EDGEBOOK_ORIGIN}/*`], m);

api.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes[K.theme]) void toTradingView({ type: "EDGEBOOK_THEME_UPDATE", theme: changes[K.theme].newValue || "system" });
  if (changes[K.token]) void toTradingView({ type: "EDGEBOOK_SESSION_UPDATE", token: changes[K.token].newValue ?? null });
  if (changes[K.settings]) void toTradingView({ type: "EDGEBOOK_SETTINGS_UPDATE", settings: changes[K.settings].newValue ?? null });
});

/* ---------- alarms: keep the session warm without any open tab doing work ---------- */

async function ensureAlarm() {
  try {
    if (!api.alarms) return;
    const existing = await api.alarms.get(REFRESH_ALARM);
    if (!existing) api.alarms.create(REFRESH_ALARM, { periodInMinutes: 15 });
  } catch { /* ignore */ }
}
api.alarms?.onAlarm.addListener((alarm) => {
  if (alarm.name === REFRESH_ALARM) void refreshSession({ force: true });
});
void ensureAlarm();

api.runtime.onInstalled.addListener(() => {
  void ensureAlarm();
  void injectIntoExistingTabs();
  void refreshSession({ force: true });
});
api.runtime.onStartup?.addListener(() => {
  void ensureAlarm();
  void refreshSession({ force: true });
});

api.tabs?.onUpdated?.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status !== "loading" && changeInfo.status !== "complete") return;
  if (!isTradingViewUrl(tab?.url) || !api.scripting) return;
  api.scripting.executeScript({ target: { tabId }, world: "MAIN", files: ["tv-page-bridge.js"] }).catch(() => {});
});

/* ---------- toolbar + keyboard commands ---------- */

api.action.onClicked.addListener((tab) => {
  void toggleOnTab(tab);
});

if (api.commands?.onCommand) {
  api.commands.onCommand.addListener(async (command, tab) => {
    const target = tab?.id ? tab : await getActiveTab();
    if (!target?.id) return;
    if (shouldSkipDuplicate(target.id, command)) return;
    if (command === "toggle-quick-plan") await toggleOnTab(target);
    else if (command === "capture-clean-chart") await runCleanCaptureOnTab(target);
    else if (command === "toggle-screen-recording") {
      if (await ensureOverlay(target)) {
        try { await sendToTab(target.id, { type: "EDGEBOOK_TOGGLE_RECORDING" }); } catch { /* ignore */ }
      }
    }
  });
}

/* ---------- messages ---------- */

async function handle(msg, sender) {
  switch (msg.type) {
    case "EDGEBOOK_GET_BOOTSTRAP":
      return getBootstrap();

    case "EDGEBOOK_SYNC_NOW": {
      try {
        const sites = await api.tabs.query({ url: [`${EDGEBOOK_ORIGIN}/*`] });
        await Promise.allSettled(sites.filter((t) => t.id).map((t) => sendToTab(t.id, { type: "EDGEBOOK_SYNC_REQUEST" })));
      } catch { /* ignore */ }
      const r = await refreshSession({ force: true });
      const stored = await storageGet([K.token]);
      return { ok: true, loggedIn: Boolean(stored[K.token]), result: r };
    }

    case "EDGEBOOK_SYNC_FROM_SITE": {
      // Fallback path for contexts where the content script can't write storage itself.
      const senderUrl = sender?.url || sender?.tab?.url;
      if (!isEdgebookUrl(senderUrl)) return { ok: false, error: "forbidden" };
      const patch = {};
      for (const [k, v] of Object.entries(msg.patch || {})) if (SYNC_WHITELIST.has(k)) patch[k] = v;
      await storageSet(patch);
      return { ok: true };
    }

    case "EDGEBOOK_CAPTURE_REQUEST": {
      const tab = sender?.tab;
      if (tab?.id && shouldSkipDuplicate(tab.id, "capture-clean-chart")) return { ok: true, deduped: true };
      return runCleanCaptureOnTab(tab?.id ? tab : await getActiveTab());
    }

    case "EDGEBOOK_ENSURE_PAGE_BRIDGE": {
      const tab = sender?.tab;
      if (!tab?.id || !isTradingViewUrl(tab.url) || !api.scripting) return { ok: false };
      try {
        await api.scripting.executeScript({ target: { tabId: tab.id }, world: "MAIN", files: ["tv-page-bridge.js"] });
        return { ok: true };
      } catch {
        return { ok: false };
      }
    }

    case "EDGEBOOK_PAGE_HOTKEY": {
      const tab = sender?.tab;
      if (!tab?.id) return { ok: false };
      if (shouldSkipDuplicate(tab.id, msg.action)) return { ok: true, deduped: true };
      if (msg.action === "toggle-quick-plan") { await toggleOnTab(tab); return { ok: true }; }
      if (msg.action === "capture-clean-chart") return runCleanCaptureOnTab(tab);
      if (msg.action === "toggle-screen-recording") {
        if (!(await ensureOverlay(tab))) return { ok: false };
        try { await sendToTab(tab.id, { type: "EDGEBOOK_TOGGLE_RECORDING" }); return { ok: true }; } catch { return { ok: false }; }
      }
      return { ok: false };
    }

    case "EDGEBOOK_JOURNAL_CHANGED": {
      const out = { type: "EDGEBOOK_REFRESH_JOURNAL", source: msg.origin, id: msg.id };
      if (msg.origin === "quick-plan") await toEdgebook(out);
      else if (msg.origin === "site") await toTradingView(out);
      return { ok: true };
    }

    case "EDGEBOOK_OPEN_EDGEBOOK":
      await openEdgebook(typeof msg.path === "string" && msg.path.startsWith("/") ? msg.path : "/dashboard");
      return { ok: true };

    case "EDGEBOOK_OPEN_SHORTCUTS":
      try {
        await api.tabs.create({ url: "chrome://extensions/shortcuts" });
        return { ok: true };
      } catch {
        return { ok: false };
      }

    case "EDGEBOOK_TAB_CAPTURE_START": {
      const tab = sender?.tab?.id ? sender.tab : await getActiveTab();
      return startTabCaptureForTab(tab);
    }

    case "EDGEBOOK_TAB_CAPTURE_STOP":
      try {
        await api.runtime.sendMessage({ type: "EDGEBOOK_OFFSCREEN_STOP" });
        return { ok: true };
      } catch {
        activeTabRecTabId = null;
        return { ok: false };
      }

    case "EDGEBOOK_TAB_REC_STATE":
      if (activeTabRecTabId) {
        api.tabs.sendMessage(activeTabRecTabId, msg).catch(() => {});
      }
      return { ok: true };

    case "EDGEBOOK_TAB_REC_CHUNK":
      if (activeTabRecTabId) {
        await api.tabs.sendMessage(activeTabRecTabId, msg).catch(() => {});
      }
      return { ok: true };

    case "EDGEBOOK_TAB_REC_DONE": {
      const tid = activeTabRecTabId;
      activeTabRecTabId = null;
      if (tid) {
        await api.tabs.sendMessage(tid, msg).catch(() => {});
      }
      return { ok: true };
    }

    default:
      return undefined;
  }
}

api.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string" || !msg.type.startsWith("EDGEBOOK_")) return false;
  Promise.resolve()
    .then(() => handle(msg, sender))
    .then(
      (out) => sendResponse(out === undefined ? { ok: true } : out),
      (err) => sendResponse({ ok: false, error: String(err?.message || err) }),
    );
  return true; // keep the channel open for the async response (Safari + Chromium)
});
