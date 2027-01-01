/* SERVER-ONLY structured JSON logger with automatic PII & secret stripping. */

const REDACTED_KEYS = new Set([
  "email",
  "handle",
  "useremail",
  "owneremail",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "cookie",
  "password",
  "secret",
  "apikey",
  "pnl",
  "notes",
  "thesis",
  "entryprice",
  "exitprice",
]);

export function sanitizeLogFields(fields?: Record<string, unknown>): Record<string, unknown> {
  if (!fields) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) continue;
    if (typeof v === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) continue;
    out[k] = v;
  }
  return out;
}

function emit(level: "info" | "warn" | "error", event: string, fields?: Record<string, unknown>): void {
  const payload = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitizeLogFields(fields),
  };
  const line = JSON.stringify(payload);
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export function logInfo(event: string, fields?: Record<string, unknown>): void {
  emit("info", event, fields);
}

export function logWarn(event: string, fields?: Record<string, unknown>): void {
  emit("warn", event, fields);
}

export function logError(event: string, fields?: Record<string, unknown>): void {
  emit("error", event, fields);
}

/** Format an RFC 9293 Server-Timing header value from name -> durationMs pairs. */
export function serverTimingHeader(metrics: Record<string, number>): string {
  return Object.entries(metrics)
    .filter(([, dur]) => Number.isFinite(dur) && dur >= 0)
    .map(([name, dur]) => `${name.replace(/[^a-zA-Z0-9_-]/g, "_")};dur=${dur.toFixed(1)}`)
    .join(", ");
}
