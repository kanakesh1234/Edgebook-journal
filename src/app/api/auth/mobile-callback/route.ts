import { NextResponse } from "next/server";
import { clientIp, rateLimited } from "@/lib/server/auth";
import { getGoogleConfig } from "@/lib/server/google-config";
import { consumeMobileAuthCode, MOBILE_AUTH_COOKIE } from "@/lib/server/mobile-auth";
import { APP_SESSION_COOKIE, getPublicOrigin, sealAppSession, sessionCookieOptions } from "@/lib/server/session";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

/**
 * Android WebView auth handoff endpoint.
 *
 * After Google OAuth completes in the external browser / Chrome Custom Tabs and
 * redirects to `edgebook://auth-callback?code=<ONE_TIME_CODE>`, the Android app
 * opens `/api/auth/mobile-callback?code=<ONE_TIME_CODE>` inside its WebView.
 *
 * This route validates and consumes the 60-second single-use exchange code,
 * sets the exact same HttpOnly `edgebook.session` cookie used by normal web
 * login inside the WebView's cookie jar, and redirects to the dashboard.
 */
export async function GET(request: Request) {
  if (rateLimited(`auth:mobile_callback:${clientIp(request)}`, 20, 60_000)) {
    return tooManyRequestsResponse(60);
  }

  const origin = getPublicOrigin(request);
  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.redirect(new URL("/login?drive=not_configured", origin));
  }

  const url = new URL(request.url);
  const code = url.searchParams.get("code")?.trim() ?? "";
  const consumed = consumeMobileAuthCode(code, config.tokenSecret);

  if (!consumed) {
    console.log("[AUTH] MOBILE_CALLBACK_REJECTED");
    const failRes = NextResponse.redirect(new URL("/login?drive=state_mismatch", origin));
    failRes.headers.set("Cache-Control", "no-store");
    return failRes;
  }

  const res = NextResponse.redirect(new URL(consumed.next, origin));
  res.headers.set("Cache-Control", "no-store");
  res.cookies.set(
    APP_SESSION_COOKIE,
    sealAppSession(consumed.session, config.tokenSecret),
    sessionCookieOptions(request),
  );
  res.cookies.set(MOBILE_AUTH_COOKIE, "", { ...sessionCookieOptions(request), maxAge: 0 });
  console.log("[AUTH] MOBILE_SESSION_COOKIE_SET");
  return res;
}
