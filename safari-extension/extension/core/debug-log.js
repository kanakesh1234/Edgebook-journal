/* EdgeBook Silent Trade Capture — Internal-Only Debug Logger (OFF by default),
 * 200-event raw-to-normalized event mapping ring buffer, and dev-only sanitized
 * network/WebSocket frame recorder (strips auth tokens, cookies, and credentials).
 * Never injects or renders anything on trading pages.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  root.EdgeBookDebugLog = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STORAGE_KEY_ENABLED = "eb_debug_enabled_v1";
  const STORAGE_KEY_ENTRIES = "eb_debug_log_v1";
  const STORAGE_KEY_EVENT_TRACE = "eb_event_trace_v1";
  const STORAGE_KEY_RAW_FRAMES = "eb_raw_frames_v1";
  const MAX_ENTRIES = 250;
  const MAX_EVENT_TRACE = 200;
  const MAX_RAW_FRAMES = 200;

  const SENSITIVE_KEY_RE = /(auth|token|cookie|session|secret|password|passwd|apikey|api_key|bearer|jwt|credential|csrf|xsrf|signature|account_?id)/i;
  const SENSITIVE_URL_PARAM_RE = /([?&][^=&]*(?:auth|token|session|jwt|key|sig|secret|cookie|pass|csrf|account)[^=&]*=)[^&#]*/gi;
  const ACCOUNT_PATH_RE = /(\/trading\/[a-z_]+\/)\d{5,}/gi;
  const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
  const JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g;

  let enabled = false;
  let entries = [];
  let eventTrace = [];
  let rawFrames = [];
  let storageApi = null;

  function sanitizeString(str) {
    if (typeof str !== "string") return str;
    let s = str.replace(SENSITIVE_URL_PARAM_RE, "$1[REDACTED]");
    s = s.replace(ACCOUNT_PATH_RE, "$1[REDACTED_ACCOUNT]");
    s = s.replace(BEARER_RE, "Bearer [REDACTED]");
    s = s.replace(JWT_RE, "[REDACTED_JWT]");
    if (s.length > 4000) s = s.slice(0, 4000) + "...[TRUNCATED]";
    return s;
  }

  function sanitizePayload(value, depth) {
    const d = depth || 0;
    if (d > 6) return "[MAX_DEPTH]";
    if (value == null) return value;
    if (typeof value === "string") return sanitizeString(value);
    if (typeof value === "number" || typeof value === "boolean") return value;
    if (Array.isArray(value)) {
      return value.slice(0, 100).map((item) => sanitizePayload(item, d + 1));
    }
    if (typeof value === "object") {
      const out = {};
      const keys = Object.keys(value).slice(0, 80);
      for (const k of keys) {
        if (SENSITIVE_KEY_RE.test(k)) {
          out[k] = "[REDACTED]";
        } else {
          out[k] = sanitizePayload(value[k], d + 1);
        }
      }
      return out;
    }
    return String(value);
  }

  function init(storage) {
    storageApi = storage || null;
    if (!storageApi) return Promise.resolve();
    return Promise.resolve()
      .then(() =>
        storageApi.get([
          STORAGE_KEY_ENABLED,
          STORAGE_KEY_ENTRIES,
          STORAGE_KEY_EVENT_TRACE,
          STORAGE_KEY_RAW_FRAMES,
        ])
      )
      .then((res) => {
        enabled = Boolean(res && res[STORAGE_KEY_ENABLED]);
        entries = Array.isArray(res && res[STORAGE_KEY_ENTRIES])
          ? res[STORAGE_KEY_ENTRIES].slice(-MAX_ENTRIES)
          : [];
        eventTrace = Array.isArray(res && res[STORAGE_KEY_EVENT_TRACE])
          ? res[STORAGE_KEY_EVENT_TRACE].slice(-MAX_EVENT_TRACE)
          : [];
        rawFrames = Array.isArray(res && res[STORAGE_KEY_RAW_FRAMES])
          ? res[STORAGE_KEY_RAW_FRAMES].slice(-MAX_RAW_FRAMES)
          : [];
      })
      .catch(() => {});
  }

  function setEnabled(next) {
    enabled = Boolean(next);
    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_ENABLED]: enabled })).catch(() => {});
    }
    return enabled;
  }

  function isEnabled() {
    return enabled;
  }

  function log(level, scope, message, data) {
    const entry = {
      tsMs: Date.now(),
      tsUtc: new Date().toISOString(),
      level: level || "info",
      scope: scope || "core",
      message: String(message || ""),
      ...(data !== undefined ? { data: sanitizePayload(data) } : {}),
    };

    if (enabled || level === "error" || level === "warn") {
      entries.push(entry);
      if (entries.length > MAX_ENTRIES) entries = entries.slice(-MAX_ENTRIES);
      if (storageApi) {
        Promise.resolve(storageApi.set({ [STORAGE_KEY_ENTRIES]: entries })).catch(() => {});
      }
    }

    if (enabled || level === "error") {
      try {
        const fn = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
        if (data !== undefined) fn(`[EdgeBook:${entry.scope}] ${entry.message}`, entry.data);
        else fn(`[EdgeBook:${entry.scope}] ${entry.message}`);
      } catch {
        /* ignore */
      }
    }
    return entry;
  }

  function recordEventMapping({ platform, source, raw, normalized, outcome }) {
    const record = {
      tsMs: Date.now(),
      tsUtc: new Date().toISOString(),
      platform: platform || (normalized && normalized.platform) || "unknown",
      source: source || "unknown",
      outcome: outcome || "mapped",
      raw: raw !== undefined ? sanitizePayload(raw) : null,
      normalized: normalized !== undefined ? normalized : null,
    };

    eventTrace.push(record);
    if (eventTrace.length > MAX_EVENT_TRACE) {
      eventTrace = eventTrace.slice(-MAX_EVENT_TRACE);
    }

    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_EVENT_TRACE]: eventTrace })).catch(() => {});
    }

    return record;
  }

  function recordSanitizedFrame({ platform, transport, direction, url, headers, payload }) {
    const frame = {
      tsMs: Date.now(),
      tsUtc: new Date().toISOString(),
      platform: platform || "tradingview",
      transport: transport || "ws",
      direction: direction || "in",
      url: url ? sanitizeString(String(url)) : "",
      ...(headers ? { headers: sanitizePayload(headers) } : {}),
      payload: sanitizePayload(payload),
    };
    rawFrames.push(frame);
    if (rawFrames.length > MAX_RAW_FRAMES) {
      rawFrames = rawFrames.slice(-MAX_RAW_FRAMES);
    }
    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_RAW_FRAMES]: rawFrames })).catch(() => {});
    }
    return frame;
  }

  function getEventTrace(limit) {
    const max = typeof limit === "number" && limit > 0 ? Math.min(limit, MAX_EVENT_TRACE) : MAX_EVENT_TRACE;
    return eventTrace.slice(-max);
  }

  function clearEventTrace() {
    eventTrace = [];
    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_EVENT_TRACE]: [] })).catch(() => {});
    }
  }

  function getSanitizedFrames(limit) {
    const max = typeof limit === "number" && limit > 0 ? Math.min(limit, MAX_RAW_FRAMES) : MAX_RAW_FRAMES;
    return rawFrames.slice(-max);
  }

  function clearSanitizedFrames() {
    rawFrames = [];
    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_RAW_FRAMES]: [] })).catch(() => {});
    }
  }

  function getEntries() {
    return entries.slice();
  }

  function clear() {
    entries = [];
    if (storageApi) {
      Promise.resolve(storageApi.set({ [STORAGE_KEY_ENTRIES]: [] })).catch(() => {});
    }
  }

  return {
    STORAGE_KEY_ENABLED,
    STORAGE_KEY_ENTRIES,
    STORAGE_KEY_EVENT_TRACE,
    STORAGE_KEY_RAW_FRAMES,
    MAX_EVENT_TRACE,
    MAX_RAW_FRAMES,
    sanitizeString,
    sanitizePayload,
    init,
    setEnabled,
    isEnabled,
    log,
    recordEventMapping,
    recordSanitizedFrame,
    getEventTrace,
    clearEventTrace,
    getSanitizedFrames,
    clearSanitizedFrames,
    getEntries,
    clear,
  };
});
