/* SERVER-ONLY module — import exclusively from route handlers (src/app/api/**). Never import from client components. */
import crypto from "node:crypto";
import { decryptToken, encryptToken, randomNonce } from "./tokens";
import { safeNextPath, type AppSession } from "./session";

export const ANDROID_USER_AGENT_TOKEN = "EdgebookAndroidApp";
export const MOBILE_AUTH_COOKIE = "edgebook_mobile_auth";
export const MOBILE_AUTH_DEEP_LINK_BASE = "edgebook://auth-callback";
export const MOBILE_CODE_TTL_MS = 60_000;

interface MobileAuthCodePayload {
  v: 1;
  purpose: "edgebook.mobile_auth";
  jti: string;
  email: string;
  name: string;
  sub: string;
  next: string;
  iat: number;
  exp: number;
}

export interface ConsumedMobileAuth {
  session: AppSession;
  next: string;
}

const CONSUMED_GLOBAL_KEY = "__edgebookConsumedMobileAuthCodes";
const MAX_CONSUMED_CACHE_SIZE = 2000;

function getConsumedStore(): Map<string, number> {
  const g = globalThis as typeof globalThis & { [CONSUMED_GLOBAL_KEY]?: Map<string, number> };
  if (!g[CONSUMED_GLOBAL_KEY]) {
    g[CONSUMED_GLOBAL_KEY] = new Map<string, number>();
  }
  return g[CONSUMED_GLOBAL_KEY];
}

function pruneConsumedStore(store: Map<string, number>, now: number): void {
  for (const [jti, exp] of store) {
    if (exp < now) store.delete(jti);
  }
}

function mobileCodeSecret(tokenSecret: string): string {
  return crypto.createHmac("sha256", tokenSecret).update("edgebook.mobile_auth.v1").digest("hex");
}

/**
 * Returns true when the login request originates from the Edgebook Android WebView
 * (User-Agent contains "EdgebookAndroidApp") or explicitly passes `?platform=android`.
 */
export function isAndroidAppRequest(request: Request): boolean {
  const ua = request.headers.get("user-agent") ?? "";
  if (ua.includes(ANDROID_USER_AGENT_TOKEN)) return true;
  try {
    const url = new URL(request.url);
    return url.searchParams.get("platform")?.trim().toLowerCase() === "android";
  } catch {
    return false;
  }
}

/**
 * Builds the `edgebook://auth-callback?code=<ONE_TIME_CODE>` redirect target.
 */
export function buildMobileAuthDeepLink(code: string): string {
  return `${MOBILE_AUTH_DEEP_LINK_BASE}?code=${encodeURIComponent(code)}`;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeJsonForScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Minimal HTML handoff page returned by `/api/auth/google/callback` for Android logins.
 * Attempts an immediate redirect to `edgebook://auth-callback?code=...` via both
 * meta-refresh and JS, while providing a tap-able "Return to Edgebook App" button
 * in case Chrome blocks automatic custom-scheme redirection.
 */
export function buildMobileAuthFallbackHtml(deepLink: string): string {
  const escapedHref = escapeHtmlAttr(deepLink);
  const scriptUrl = safeJsonForScript(deepLink);
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta http-equiv="refresh" content="0;url=${escapedHref}" />
  <title>Return to Edgebook</title>
  <style>
    :root { color-scheme: light dark; }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      padding: 24px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0b0b0e;
      color: #f4f2ee;
    }
    @media (prefers-color-scheme: light) {
      body { background: #f7f4ee; color: #161618; }
      .card { background: #ffffff; border-color: rgba(0, 0, 0, 0.08); }
      p { color: #5f5e62; }
    }
    .card {
      width: 100%;
      max-width: 380px;
      padding: 32px 24px;
      border-radius: 24px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: #141418;
      text-align: center;
    }
    h1 { margin: 0 0 8px; font-size: 20px; font-weight: 600; letter-spacing: -0.02em; }
    p { margin: 0 0 24px; font-size: 14px; line-height: 1.5; color: #a1a0a8; }
    a.btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 100%;
      min-height: 48px;
      padding: 12px 20px;
      border-radius: 999px;
      background: #c9a24b;
      color: #11100c;
      font-size: 15px;
      font-weight: 600;
      text-decoration: none;
    }
  </style>
</head>
<body>
  <main class="card">
    <h1>Sign-in complete</h1>
    <p>Returning to the Edgebook app. If it does not open automatically, tap the button below.</p>
    <a class="btn" href="${escapedHref}">Return to Edgebook App</a>
  </main>
  <script>window.location.replace(${scriptUrl});</script>
</body>
</html>`;
}

/**
 * Issues a 60-second, AEAD-encrypted, single-use exchange code bound to the
 * authenticated Google user session and sanitized post-login path.
 */
export function createMobileAuthCode(
  input: { email: string; name: string; sub: string; next?: string },
  tokenSecret: string,
  now = Date.now(),
): string {
  const payload: MobileAuthCodePayload = {
    v: 1,
    purpose: "edgebook.mobile_auth",
    jti: randomNonce(),
    email: input.email.toLowerCase(),
    name: input.name,
    sub: input.sub,
    next: safeNextPath(input.next, "/dashboard"),
    iat: now,
    exp: now + MOBILE_CODE_TTL_MS,
  };
  return encryptToken(JSON.stringify(payload), mobileCodeSecret(tokenSecret));
}

/**
 * Validates and atomically consumes a one-time mobile auth exchange code.
 * Returns null if the code is missing, tampered, expired (>60s), or already used.
 */
export function consumeMobileAuthCode(
  code: string | null | undefined,
  tokenSecret: string,
  now = Date.now(),
): ConsumedMobileAuth | null {
  if (!code || code.length > 4096) return null;

  const plaintext = decryptToken(code, mobileCodeSecret(tokenSecret));
  if (!plaintext) return null;

  let parsed: MobileAuthCodePayload;
  try {
    parsed = JSON.parse(plaintext) as MobileAuthCodePayload;
  } catch {
    return null;
  }

  if (
    parsed.v !== 1 ||
    parsed.purpose !== "edgebook.mobile_auth" ||
    typeof parsed.jti !== "string" ||
    !parsed.jti ||
    typeof parsed.email !== "string" ||
    !parsed.email ||
    typeof parsed.name !== "string" ||
    typeof parsed.sub !== "string" ||
    typeof parsed.iat !== "number" ||
    typeof parsed.exp !== "number"
  ) {
    return null;
  }

  if (now > parsed.exp || parsed.iat > now + 5_000) {
    return null;
  }

  const store = getConsumedStore();
  if (store.size > MAX_CONSUMED_CACHE_SIZE) {
    pruneConsumedStore(store, now);
  }
  if (store.has(parsed.jti)) {
    return null;
  }
  store.set(parsed.jti, parsed.exp);

  return {
    session: {
      email: parsed.email,
      name: parsed.name || parsed.email.split("@")[0],
      sub: parsed.sub,
    },
    next: safeNextPath(parsed.next, "/dashboard"),
  };
}

/** TEST-ONLY: clears the in-memory consumed code set between test runs. */
export function __resetMobileAuthCodesForTests(): void {
  getConsumedStore().clear();
}
