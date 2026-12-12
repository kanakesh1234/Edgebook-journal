/* First-party sync running on https://edgebook-journal.vercel.app/*.
 *
 * Mirrors the Edgebook theme + session token + live Plan & Record draft envelope into
 * extension storage so Quick Plan on TradingView stays signed in, theme-synced, and
 * auto-synced two-way within < 2 seconds without page reload.
 *
 * Speed/reliability notes:
 *  - Writes storage.local directly (no service-worker round trip). Overlays on every
 *    TradingView tab react through storage.onChanged immediately.
 *  - Only writes when something actually changed (no storage churn, no iframe reloads).
 *  - Re-checks on focus / visibility / reconnect and every 45 s while the tab is visible,
 *    plus a lightweight 1.5 s live-draft poll fallback in case Safari drops a storage event.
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
    liveDraft: "eb_live_plan_draft_v1",
  };
  const POLL_MS = 45_000;
  const DRAFT_POLL_MS = 1_500;

  let lastTheme;
  let lastToken;
  let inflight = null;
  let pollTimer = 0;
  let draftPollTimer = 0;
  let lastPingId = "";
  let lastDraftOpId = "";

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

  /* ----- live Plan & Record draft sync (site <-> overlay) ----- */

  function dispatchRemoteLiveDraft(env) {
    if (!env || typeof env !== "object") return;
    if (env.origin === "site") return;
    const opId = typeof env.opId === "string" ? env.opId : "";
    if (opId && opId === lastDraftOpId) return;
    if (opId) lastDraftOpId = opId;
    window.dispatchEvent(new CustomEvent("edgebook:live-draft-remote", { detail: { envelope: env } }));
  }

  async function pollLiveDraft() {
    if (!alive() || document.visibilityState !== "visible") return;
    try {
      const stored = await api.storage.local.get([K.liveDraft]);
      const env = stored?.[K.liveDraft];
      if (env && env.origin !== "site") dispatchRemoteLiveDraft(env);
    } catch { /* ignore */ }
  }

  function scheduleDraftPoll() {
    clearTimeout(draftPollTimer);
    draftPollTimer = setTimeout(() => {
      void pollLiveDraft().finally(scheduleDraftPoll);
    }, DRAFT_POLL_MS);
  }

  window.addEventListener("edgebook:live-draft-push", (e) => {
    const env = e?.detail?.envelope;
    if (!env || typeof env !== "object") return;
    const stamped = { ...env, origin: "site" };
    if (typeof stamped.opId === "string" && stamped.opId) lastDraftOpId = stamped.opId;
    void commit({ [K.liveDraft]: stamped });
    try {
      api.runtime.sendMessage({ type: "EDGEBOOK_LIVE_DRAFT_UPDATE", envelope: stamped }).catch(() => {});
    } catch { /* ignore */ }
  });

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
    if (document.visibilityState === "visible") {
      void syncState();
      void pollLiveDraft();
    }
  });
  window.addEventListener("focus", () => {
    void syncState();
    void pollLiveDraft();
  });
  window.addEventListener("online", () => {
    void syncState();
    void pollLiveDraft();
  });
  window.addEventListener("edgebook:local-journal-saved", pingOverlays);

  api.storage.onChanged?.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes[K.ping]) {
      const v = changes[K.ping].newValue;
      if (v && v.origin === "quick-plan") handleRefresh(v.id);
    }
    if (changes[K.liveDraft]) {
      const env = changes[K.liveDraft].newValue;
      if (env && env.origin !== "site") dispatchRemoteLiveDraft(env);
    }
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
    if (msg.type === "EDGEBOOK_LIVE_DRAFT_UPDATE" && msg.envelope) {
      dispatchRemoteLiveDraft(msg.envelope);
    }
    return false;
  });

  (async () => {
    try {
      const cur = await api.storage.local.get([K.token, K.theme, K.liveDraft]);
      lastToken = cur[K.token];
      lastTheme = cur[K.theme];
      if (cur[K.liveDraft] && cur[K.liveDraft].origin !== "site") {
        dispatchRemoteLiveDraft(cur[K.liveDraft]);
      }
    } catch { /* ignore */ }
    void syncState();
    schedulePoll();
    scheduleDraftPoll();
  })();
})();
