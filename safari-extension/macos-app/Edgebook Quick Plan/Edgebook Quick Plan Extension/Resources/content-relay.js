/* EdgeBook Silent Trade Capture — Isolated-World Event Relay.
 * ZERO DOM elements injected. Passively relays normalized events and sanitized raw frames
 * from MAIN-world adapters to the MV3 background service worker via a long-lived port
 * (auto-reconnecting on service worker sleep/wake) with checked-lastError sendMessage fallback,
 * initial handshake ping (EB_TAB_HELLO), and periodic heartbeat (EB_TAB_HEARTBEAT).
 */
(function () {
  "use strict";

  const api = typeof browser !== "undefined" ? browser : typeof chrome !== "undefined" ? chrome : null;
  if (!api || !api.runtime) return;

  // Idempotent guard for programmatic re-injection: trigger an immediate fresh handshake instead of duplicating listeners.
  if (window.__ebContentRelayLoaded) {
    try {
      window.dispatchEvent(new CustomEvent("eb-relay-recheck"));
    } catch {
      /* silent */
    }
    return;
  }
  window.__ebContentRelayLoaded = true;

  const MESSAGE_SOURCE = "edgebook-adapter-event";
  const RAW_FRAME_SOURCE = "edgebook-adapter-raw-frame";
  const PING_SOURCE = "edgebook-adapter-ping";
  const PONG_SOURCE = "edgebook-adapter-pong";
  const HEARTBEAT_INTERVAL_MS = 15_000;

  let mainWorldConfirmed = false;
  let port = null;
  let reconnectTimer = null;
  let reconnectDelayMs = 500;
  let contextInvalidated = false;
  const pendingQueue = [];

  function readLastError() {
    try {
      return api.runtime && api.runtime.lastError ? api.runtime.lastError.message || String(api.runtime.lastError) : null;
    } catch {
      return null;
    }
  }

  function isInvalidContextError(errMsg) {
    return typeof errMsg === "string" && /Extension context invalidated/i.test(errMsg);
  }

  function safeSendMessage(msg, onDone, attempt) {
    if (contextInvalidated || !api.runtime || typeof api.runtime.sendMessage !== "function") {
      if (typeof onDone === "function") onDone(null, "unavailable");
      return;
    }
    const tryNum = attempt || 0;
    try {
      api.runtime.sendMessage(msg, function (res) {
        const errMsg = readLastError();
        if (errMsg) {
          if (isInvalidContextError(errMsg)) {
            contextInvalidated = true;
            if (typeof onDone === "function") onDone(null, errMsg);
            return;
          }
          if (tryNum < 3 && /Receiving end does not exist|message port closed/i.test(errMsg)) {
            const delay = 200 * Math.pow(2, tryNum);
            setTimeout(function () {
              safeSendMessage(msg, onDone, tryNum + 1);
            }, delay);
            return;
          }
          if (typeof onDone === "function") onDone(null, errMsg);
          return;
        }
        if (typeof onDone === "function") onDone(res || null, null);
      });
    } catch (e) {
      const errStr = String(e && e.message ? e.message : e);
      if (isInvalidContextError(errStr)) contextInvalidated = true;
      if (typeof onDone === "function") onDone(null, errStr);
    }
  }

  function sendHandshake(type) {
    if (contextInvalidated) return;
    const payload = {
      type: type || "EB_TAB_HEARTBEAT",
      pageUrl: location.href,
      mainWorldConfirmed,
      tsMs: Date.now(),
    };
    if (port) {
      try {
        port.postMessage(payload);
        return;
      } catch {
        port = null;
      }
    }
    safeSendMessage(payload);
  }

  function connectPort() {
    if (contextInvalidated || port || typeof api.runtime.connect !== "function") return;
    try {
      const p = api.runtime.connect({ name: "eb-content-port" });
      port = p;
      reconnectDelayMs = 500;

      p.onDisconnect.addListener(function () {
        const errMsg = readLastError();
        port = null;
        if (isInvalidContextError(errMsg)) {
          contextInvalidated = true;
          return;
        }
        if (!reconnectTimer) {
          reconnectTimer = setTimeout(function () {
            reconnectTimer = null;
            reconnectDelayMs = Math.min(reconnectDelayMs * 2, 8000);
            connectPort();
          }, reconnectDelayMs);
        }
      });

      // Immediately announce tab presence on port connect
      try {
        p.postMessage({
          type: "EB_TAB_HELLO",
          pageUrl: location.href,
          mainWorldConfirmed,
          tsMs: Date.now(),
        });
      } catch {
        port = null;
        return;
      }

      while (pendingQueue.length > 0 && port) {
        const msg = pendingQueue.shift();
        try {
          port.postMessage(msg);
        } catch {
          port = null;
          pendingQueue.unshift(msg);
          break;
        }
      }
    } catch (e) {
      const errStr = String(e && e.message ? e.message : e);
      if (isInvalidContextError(errStr)) contextInvalidated = true;
      port = null;
    }
  }

  function postToBackground(msg) {
    if (contextInvalidated) return;
    if (port) {
      try {
        port.postMessage(msg);
        return;
      } catch {
        port = null;
      }
    }
    safeSendMessage(msg, function (_res, err) {
      if (err && pendingQueue.length < 100 && !isInvalidContextError(err)) {
        pendingQueue.push(msg);
      }
    });
    connectPort();
  }

  window.addEventListener("message", function (evt) {
    if (evt.source !== window) return;
    const data = evt.data;
    if (!data || typeof data !== "object") return;

    if (data.source === PONG_SOURCE) {
      const wasConfirmed = mainWorldConfirmed;
      mainWorldConfirmed = true;
      if (!wasConfirmed) {
        sendHandshake("EB_TAB_HEARTBEAT");
      }
      return;
    }

    if (data.source === RAW_FRAME_SOURCE && data.frame) {
      postToBackground({
        type: "EB_RAW_FRAME",
        frame: data.frame,
        pageUrl: location.href,
      });
      return;
    }

    if (data.source !== MESSAGE_SOURCE || !data.event) return;

    postToBackground({
      type: "EB_TRADE_EVENT",
      event: data.event,
      pageUrl: location.href,
    });
  });

  function verifyMainWorld() {
    try {
      window.postMessage({ source: PING_SOURCE }, "*");
    } catch {
      /* silent */
    }
    setTimeout(function () {
      if (mainWorldConfirmed || contextInvalidated) return;
      safeSendMessage(
        {
          type: "EB_ENSURE_MAIN_WORLD",
          pageUrl: location.href,
        },
        function (res) {
          if (res && res.ok) {
            try {
              window.postMessage({ source: PING_SOURCE }, "*");
            } catch {
              /* silent */
            }
          }
        }
      );
    }, 350);
  }

  window.addEventListener("eb-relay-recheck", function () {
    connectPort();
    verifyMainWorld();
    sendHandshake("EB_TAB_HELLO");
  });

  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") {
      connectPort();
      sendHandshake("EB_TAB_HEARTBEAT");
    }
  });

  setInterval(function () {
    if (contextInvalidated) return;
    sendHandshake("EB_TAB_HEARTBEAT");
  }, HEARTBEAT_INTERVAL_MS);

  connectPort();
  sendHandshake("EB_TAB_HELLO");
  verifyMainWorld();
})();
