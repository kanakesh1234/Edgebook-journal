/* First-party sync running on https://edgebook-journal.vercel.app/*.
 *
 * Mirrors the Edgebook theme + session token into extension storage so Quick Plan on
 * TradingView stays signed in and theme-synced.
 *
 * Speed/reliability notes:
 *  - Writes storage.local directly (no service-worker round trip). Overlays on every
 *    TradingView tab react through storage.onChanged immediately.
 *  - Only writes when something actually changed (no storage churn, no iframe reloads).
 *  - Re-checks on focus / visibility / reconnect and every 45 s while the tab is visible,
 *    so a login or logout done inside the app is picked up quickly.
 */
(() => {
  "use strict";
  if (window.__edgebookSyncInjected) return;
  window.__edgebookSyncInjected = true;

  const api = globalThis.browser ?? globalThis.chrome;
  if (!api?.runtime?.id) return;

  const K = {
    token: "eb_session_token",
    user: "eb_session_user",
    theme: "eb_theme",
    syncedAt: "eb_synced_at",
    ping: "eb_ping",
  };
  const POLL_MS = 45_000;

  let lastTheme;
  let lastToken;
  let inflight = null;
  let pollTimer = 0;
  let lastPingId = "";

  const alive = () => {
    try { return Boolean(api.runtime?.id); } catch { return false; }
  };

  function readTheme() {
    try {
      const raw = window.localStorage.getItem("edgebook.theme");
      return raw === "light" || raw === "dark" ? raw : "system";
    } catch {
      return "system";
    }
  }

  async function commit(patch) {
    if (!alive()) return;
    try {
      await api.storage.local.set(patch);
    } catch {
      try { await api.runtime.sendMessage({ type: "EDGEBOOK_SYNC_FROM_SITE", patch }); } catch { /* extension reloading */ }
    }
  }

  async function fetchSession() {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch("/api/embed/session", { credentials: "include", cache: "no-store", signal: ctrl.signal });
      if (res.ok) {
        const data = await res.json();
        if (data?.loggedIn && data?.token) return { ok: true, token: data.token, user: data.user ?? null };
        return { ok: true, loggedOut: true };
      }
      if (res.status === 401 || res.status === 403) return { ok: true, loggedOut: true };
    } catch {
      /* offline / transient: keep whatever session we already have */
    } finally {
      clearTimeout(timer);
    }
    return { ok: false };
  }

  function syncState() {
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const patch = {};
        const theme = readTheme();
        if (theme !== lastTheme) {
          lastTheme = theme;
          patch[K.theme] = theme;
        }
        const s = await fetchSession();
        if (s.token && s.token !== lastToken) {
          lastToken = s.token;
          patch[K.token] = s.token;
          patch[K.user] = s.user;
        } else if (s.loggedOut && lastToken !== null) {
          lastToken = null;
          patch[K.token] = null;
          patch[K.user] = null;
        }
        if (s.ok) patch[K.syncedAt] = Date.now();
        if (Object.keys(patch).length) await commit(patch);
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  }

  function pushThemeOnly() {
    const theme = readTheme();
    if (theme === lastTheme) return;
    lastTheme = theme;
    void commit({ [K.theme]: theme });
  }

  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = setTimeout(() => {
      if (document.visibilityState === "visible") void syncState();
      schedulePoll();
    }, POLL_MS);
  }

  /* ----- journal ping (site -> overlay) ----- */

  function pingOverlays() {
    const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
    lastPingId = id;
    void commit({ [K.ping]: { id, origin: "site", t: Date.now() } });
    try { api.runtime.sendMessage({ type: "EDGEBOOK_JOURNAL_CHANGED", origin: "site", id }).catch(() => {}); } catch { /* ignore */ }
  }

  function handleRefresh(id) {
    if (id && id === lastPingId) return;
    if (id) lastPingId = id;
    window.dispatchEvent(new CustomEvent("edgebook:external-sync"));
  }

  /* ----- wiring ----- */

  new MutationObserver(pushThemeOnly).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class"],
  });
  window.addEventListener("storage", (e) => {
    if (e.key === "edgebook.theme") pushThemeOnly();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void syncState();
  });
  window.addEventListener("focus", () => void syncState());
  window.addEventListener("online", () => void syncState());
  window.addEventListener("edgebook:local-journal-saved", pingOverlays);

  api.storage.onChanged?.addListener((changes, area) => {
    if (area !== "local" || !changes[K.ping]) return;
    const v = changes[K.ping].newValue;
    if (v && v.origin === "quick-plan") handleRefresh(v.id);
  });

  api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== "object") return false;
    if (msg.type === "EDGEBOOK_SYNC_REQUEST") {
      syncState().finally(() => sendResponse({ ok: true }));
      return true;
    }
    if (msg.type === "EDGEBOOK_REFRESH_JOURNAL" && msg.source === "quick-plan") {
      handleRefresh(msg.id);
    }
    return false;
  });

  (async () => {
    try {
      const cur = await api.storage.local.get([K.token, K.theme]);
      lastToken = cur[K.token];
      lastTheme = cur[K.theme];
    } catch { /* ignore */ }
    void syncState();
    schedulePoll();
  })();
})();
