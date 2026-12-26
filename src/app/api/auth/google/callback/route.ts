import { NextResponse } from "next/server";
import { clientIp, rateLimited } from "@/lib/server/auth";
import { getGoogleConfig } from "@/lib/server/google-config";
import { verifyState } from "@/lib/server/tokens";
import { APP_SESSION_COOKIE, OAUTH_STATE_COOKIE, readCookie, safeNextPath, sealAppSession, sessionCookieOptions } from "@/lib/server/session";
import { upsertAccount } from "@/lib/server/accounts";
import { ensureAppFolders, exchangeCode } from "@/lib/server/drive";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

const LOG = (event: string, detail?: Record<string, unknown>) => {
  const safe = detail ? JSON.stringify(detail) : "";
  console.log(`[AUTH] ${event}${safe ? " " + safe : ""}`);
};

/**
 * OAuth callback — the single entry point that:
 *   1. validates the CSRF state
 *   2. exchanges the code for tokens
 *   3. verifies the Google account (allowlist — private two-user phase)
 *   4. provisions (or reuses) the user's EdgeBook Drive folder tree
 *   5. persists the Drive authorization SERVER-SIDE per Edge Book user
 *   6. creates the Edge Book app session (identity-only cookie)
 *
 * Returning users: Google auto-approves (no re-consent); the stored
 * refresh token is kept when Google doesn't issue a new one.
 */
function getPublicOrigin(request: Request): string {
  const url = new URL(request.url);
  const forwardedHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim();
  const host = forwardedHost || request.headers.get("host")?.trim();
  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  const proto = forwardedProto || url.protocol.replace(":", "") || "http";
  if (host && !host.startsWith("0.0.0.0")) {
    return `${proto}://${host}`;
  }
  if (url.hostname === "0.0.0.0") {
    return `${proto}://localhost${url.port ? `:${url.port}` : ""}`;
  }
  return url.origin;
}

export async function GET(request: Request) {
  if (rateLimited(`auth:callback:${clientIp(request)}`, 20, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  const origin = getPublicOrigin(request);
  console.log(`[AUTH-TRACE] stage=OAUTH_CALLBACK_ENTERED origin=${origin} stateCookiePresent=${request.headers.get("cookie")?.includes(OAUTH_STATE_COOKIE) ? "yes" : "no"}`);
  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(new URL("/login?drive=not_configured", origin));
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const error = url.searchParams.get("error");
  const stateCookie = readCookie(request, OAUTH_STATE_COOKIE);

  const fail = (reason: string) => NextResponse.redirect(new URL(`/login?drive=${encodeURIComponent(reason)}`, origin));

  if (error) { LOG("GOOGLE_CONSENT_DENIED", { error }); return fail(error); }
  if (!code || !state || !stateCookie) {
    LOG("STATE_VALIDATION_FAILED", { hasCode: !!code, hasState: !!state, hasCookie: !!stateCookie });
    return fail("state_mismatch");
  }

  let nonce = "";
  let next = "/dashboard";
  try {
    const parsed = JSON.parse(stateCookie) as { nonce: string; next?: string };
    nonce = parsed.nonce;
    next = safeNextPath(parsed.next); // blocks //evil.com style open redirects
  } catch {
    return fail("state_mismatch");
  }
  if (verifyState(config.tokenSecret, state) !== nonce) {
    LOG("STATE_VALIDATION_FAILED", { reason: "hmac_mismatch" });
    return fail("state_mismatch");
  }
  LOG("STATE_VALIDATED");
  console.log(`[AUTH-TRACE] stage=STATE_VALIDATION result=ok`);

  const tokens = await exchangeCode({
    code,
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri,
  });
  if (!tokens) {
    LOG("CODE_EXCHANGE_FAILED");
    return fail("token_exchange_failed");
  }
  LOG("CODE_EXCHANGE_SUCCESS", { hasRefreshToken: !!tokens.refreshToken });
  console.log(`[AUTH-TRACE] stage=CODE_EXCHANGE result=ok hasRefreshToken=${!!tokens.refreshToken}`);

  // Identify the user from the id_token claims (obtained directly from the
  // TLS-protected token endpoint — no client involvement).
  let email = "";
  let sub = "";
  let name = "";
  try {
    const claims = JSON.parse(Buffer.from(tokens.idToken.split(".")[1], "base64url").toString("utf8")) as {
      email?: string;
      sub?: string;
      name?: string;
      email_verified?: boolean;
      aud?: string;
      iss?: string;
      exp?: number;
    };
    // Tokens come straight from Google over TLS, but still make sure this one was issued to OUR client and hasn't expired.
    if (claims.aud !== config.clientId || (claims.exp && claims.exp * 1000 < Date.now()) || (claims.iss && !/^(https:\/\/)?accounts\.google\.com$/.test(claims.iss))) {
      LOG("ID_TOKEN_REJECTED");
      return fail("invalid_token");
    }
    email = (claims.email ?? "").toLowerCase();
    sub = claims.sub ?? "";
    name = claims.name ?? "";
    if (claims.email_verified === false) email = "";
  } catch {
    /* fallthrough */
  }

  if (!email) {
    LOG("GOOGLE_IDENTITY_RESOLVED", { email: false });
    return fail("no_email");
  }
  LOG("GOOGLE_IDENTITY_RESOLVED", { email_domain: email.split("@")[1] });

  // Persist the Drive authorization server-side per Edge Book user.
  // Returning users keep their stored refresh token when Google doesn't
  // issue a new one (Google only sends it on first consent).
  // NOTE: Folder provisioning is deferred to first data access (lazy) via
  // getAuthedDrive() → ensureAppFolders(). This keeps the OAuth callback
  // fast — the user is redirected immediately after authentication.
  LOG("ACCOUNT_UPSERT_START");
  try {
    await upsertAccount({
      email,
      sub,
      name: name || undefined,
      refreshToken: tokens.refreshToken ?? undefined,
    });
  } catch (err) {
    LOG("ACCOUNT_UPSERT_FAILED", { message: String(err) });
    return fail("account_store_unavailable");
  }

  LOG("ACCOUNT_STORED");
  console.log(`[AUTH-TRACE] stage=ACCOUNT_UPSERT result=ok`);
  // Edge Book app session — identity only, no tokens.
  const res = NextResponse.redirect(new URL(next, origin));
  LOG("SESSION_COOKIE_SET", { next });
  console.log(`[AUTH-TRACE] stage=SESSION_CREATED result=ok`);
  res.cookies.set(
    APP_SESSION_COOKIE,
    sealAppSession({ email, name: name || email.split("@")[0], sub }, config.tokenSecret),
    sessionCookieOptions(request),
  );
  res.cookies.set(OAUTH_STATE_COOKIE, "", { ...sessionCookieOptions(request), maxAge: 0 });
  return res;
}
