import { NextResponse } from "next/server";
import { clientIp, rateLimited } from "@/lib/server/auth";
import { getGoogleConfig, googleAuthUrl } from "@/lib/server/google-config";
import { signState, randomNonce } from "@/lib/server/tokens";
import { OAUTH_STATE_COOKIE, safeNextPath, sessionCookieOptions } from "@/lib/server/session";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

/**
 * Begin Google authentication: Edge Book sign-in/sign-up AND first-time
 * Drive authorization in a single consent. `?next=/path` is carried
 * through the state cookie and honored by the callback.
 */
export async function GET(request: Request) {
  if (rateLimited(`auth:start:${clientIp(request)}`, 20, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.json(
      {
        error: "google_not_configured",
        message:
          "Google OAuth is not configured on this server. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET (and optionally GOOGLE_REDIRECT_URI) in .env.local.",
      },
      { status: 503 },
    );
  }

  const reqUrl = new URL(request.url);
  const next = safeNextPath(reqUrl.searchParams.get("next"));
  const forceConsent = reqUrl.searchParams.get("reconnect") === "1" || reqUrl.searchParams.get("prompt") === "consent";
  const nonce = randomNonce();
  const state = signState(config.tokenSecret, nonce);

  console.log(`[AUTH-TRACE] stage=OAUTH_START_ENTERED origin=${reqUrl.origin} next=${next} forceConsent=${forceConsent}`);
  if (!config.redirectUri.startsWith(reqUrl.origin)) {
    console.warn(`[AUTH-TRACE] ORIGIN_MISMATCH appOrigin=${reqUrl.origin} redirectUri=${config.redirectUri} → Google will redirect to a DIFFERENT origin than the one serving this page`);
  }
  console.log(`[AUTH-TRACE] stage=OAUTH_PROVIDER_REDIRECT target=accounts.google.com stateCookieSet=true`);

  const res = NextResponse.redirect(googleAuthUrl(config, state, { forceConsent }));
  res.cookies.set(
    OAUTH_STATE_COOKIE,
    JSON.stringify({ nonce, next }),
    { ...sessionCookieOptions(request), maxAge: 600 }, // 10 minutes to complete consent
  );
  return res;
}
