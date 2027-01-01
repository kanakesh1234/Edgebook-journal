/* EdgeBook Silent Trade Capture — EdgeBook Origin Session Token & Live Journal Bridge.
 * Runs only on https://edgebook-journal.vercel.app/* (and localhost in dev) with ZERO DOM injection.
 * 1. Captures the 30-day sealed session token + user identity from /api/embed/session after one login
 *    and forwards it to background.js so trades persist directly to Google Drive even after this tab closes.
 * 2. Listens for EB_DRIVE_SYNCED from background.js and immediately notifies the live EdgeBook web app
 *    via BroadcastChannel("edgebook:journal-sync") + CustomEvent("edgebook:external-sync") so newly
 *    captured trades reflect live in /journal with zero page reload.
 */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  if (!api || !api.runtime || typeof api.runtime.sendMessage !== "function") return;

  let lastCheckedAt = 0;

  function safeSendMessage(msg, attempt) {
    const tryNum = attempt || 0;
    try {
      api.runtime.sendMessage(msg, function () {
        const err = api.runtime && api.runtime.lastError ? api.runtime.lastError.message : null;
        if (err && tryNum < 2 && /Receiving end does not exist|message port closed/i.test(err)) {
          setTimeout(function () {
            safeSendMessage(msg, tryNum + 1);
          }, 250 * Math.pow(2, tryNum));
        }
      });
    } catch {
      /* silent */
    }
  }

  function notifyWebAppJournalRefresh(detail) {
    try {
      if (typeof BroadcastChannel !== "undefined") {
        const ch = new BroadcastChannel("edgebook:journal-sync");
        ch.postMessage(
          Object.assign({ source: "edgebook-extension", tsMs: Date.now() }, detail || {})
        );
        ch.close();
      }
    } catch {
      /* silent */
    }
    try {
      window.dispatchEvent(
        new CustomEvent("edgebook:external-sync", {
          detail: Object.assign({ source: "edgebook-extension", tsMs: Date.now() }, detail || {}),
        })
      );
    } catch {
      /* silent */
    }
  }

  async function syncSessionToken(force) {
    const now = Date.now();
    if (!force && now - lastCheckedAt < 10_000) return false;
    lastCheckedAt = now;
    try {
      const resp = await fetch("/api/embed/session", {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) return false;
      const data = await resp.json();
      if (data && typeof data.token === "string" && data.token.length > 10) {
        safeSendMessage({
          type: "EB_SET_AUTH_TOKEN",
          token: data.token,
          user: data.user || null,
          origin: window.location.origin,
        });
        return true;
      }
    } catch {
      /* silent */
    }
    return false;
  }

  // Capture token immediately on load; if OAuth cookie is still settling, retry once after 1.5s
  syncSessionToken(true).then(function (ok) {
    if (!ok) {
      setTimeout(function () {
        syncSessionToken(true);
      }, 1500);
    }
  });

  window.addEventListener("focus", function () {
    syncSessionToken(false);
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") syncSessionToken(false);
  });

  // Same-origin Drive sync relay + live journal refresh push from background.js
  if (api.runtime && api.runtime.onMessage && typeof api.runtime.onMessage.addListener === "function") {
    api.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
      if (!msg || typeof msg !== "object") return false;

      if (msg.type === "EB_DRIVE_SYNCED") {
        notifyWebAppJournalRefresh({
          syncedCount: msg.syncedCount || 0,
          syncedIds: Array.isArray(msg.syncedIds) ? msg.syncedIds : [],
          tsMs: msg.tsMs || Date.now(),
        });
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === "EB_REQUEST_SESSION_TOKEN") {
        syncSessionToken(true)
          .then(function (ok) {
            sendResponse({ ok: Boolean(ok) });
          })
          .catch(function () {
            sendResponse({ ok: false });
          });
        return true;
      }

      if (msg.type !== "EB_PROXY_DRIVE_FETCH") return false;
      const path = msg.path === "/api/drive/data" ? "/api/drive/data" : null;
      const method = msg.method === "GET" || msg.method === "PUT" ? msg.method : null;
      if (!path || !method) {
        sendResponse({ ok: false, status: 400, text: "invalid_proxy_request" });
        return false;
      }
      fetch(path, {
        method,
        credentials: "include",
        headers: msg.headers || { Accept: "application/json" },
        body: method === "PUT" ? msg.body : undefined,
      })
        .then(async function (resp) {
          const text = await resp.text().catch(() => "");
          sendResponse({ ok: resp.ok, status: resp.status, text });
        })
        .catch(function (err) {
          sendResponse({ ok: false, status: 0, text: String(err && err.message ? err.message : err) });
        });
      return true;
    });
  }
})();
