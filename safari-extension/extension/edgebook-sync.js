/* EdgeBook Silent Trade Capture — EdgeBook Origin Session Token Sync.
 * Runs only on https://edgebook-journal.vercel.app/* with ZERO DOM injection.
 * Fetches the sealed session token from /api/embed/session and passes it to background.js
 * so queued trades auto-sync silently to the user's Google Drive journal as soon as sign-in exists.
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

  async function syncSessionToken(force) {
    const now = Date.now();
    if (!force && now - lastCheckedAt < 15_000) return;
    lastCheckedAt = now;
    try {
      const resp = await fetch("/api/embed/session", {
        method: "GET",
        credentials: "include",
        headers: { Accept: "application/json" },
      });
      if (!resp.ok) return;
      const data = await resp.json();
      if (data && typeof data.token === "string" && data.token.length > 10) {
        safeSendMessage({
          type: "EB_SET_AUTH_TOKEN",
          token: data.token,
          origin: window.location.origin,
        });
      }
    } catch {
      /* silent */
    }
  }

  syncSessionToken(true);
  window.addEventListener("focus", function () {
    syncSessionToken(false);
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") syncSessionToken(false);
  });

  // Same-origin Drive sync relay for background.js when an EdgeBook tab is open
  if (api.runtime && api.runtime.onMessage && typeof api.runtime.onMessage.addListener === "function") {
    api.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
      if (!msg || msg.type !== "EB_PROXY_DRIVE_FETCH") return false;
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
