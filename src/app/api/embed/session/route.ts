import { NextResponse } from "next/server";
import { getGoogleConfig } from "@/lib/server/google-config";
import { APP_SESSION_COOKIE, openAppSession, readCookie, sealAppSession } from "@/lib/server/session";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

function corsHeaders(request: Request): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  const allowed =
    /^(chrome-extension|safari-web-extension|moz-extension):\/\/[a-z0-9-]+$/i.test(origin) ||
    origin === "https://edgebook-journal.vercel.app" ||
    /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  if (!allowed) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

export async function OPTIONS(request: Request) {
  return new NextResponse(null, {
    status: 204,
    headers: { "Cache-Control": "no-store", ...corsHeaders(request) },
  });
}

/**
 * Mints a short/standard HMAC-sealed Edgebook session token for the Safari
 * Quick Plan extension ONLY when the request carries a valid first-party
 * `edgebook.session` HttpOnly cookie.
 *
 * Why: Safari ITP / Brave Shields block cross-origin cookies inside third-party iframes on
 * tradingview.com. The extension background context calls this endpoint using
 * the user's first-party cookie and forwards the sealed session token
 * to `/embed/plan-trade` via `Authorization: Bearer <token>`.
 */
export async function GET(request: Request) {
  const cors = corsHeaders(request);
  if (rateLimited(`embed-session:${clientKey(request)}`, 60, 60_000)) return tooManyRequestsResponse(60, cors);

  const config = getGoogleConfig();
  if (!config) {
    return NextResponse.json(
      { configured: false, loggedIn: false, token: null },
      { status: 503, headers: { "Cache-Control": "no-store", ...cors } },
    );
  }

  const cookie = readCookie(request, APP_SESSION_COOKIE);
  const session = cookie ? openAppSession(cookie, config.tokenSecret) : null;
  if (!session) {
    return NextResponse.json(
      { configured: true, loggedIn: false, token: null },
      { status: 401, headers: { "Cache-Control": "no-store", ...cors } },
    );
  }

  const token = sealAppSession(
    { email: session.email, name: session.name, sub: session.sub },
    config.tokenSecret,
  );

  return NextResponse.json(
    {
      configured: true,
      loggedIn: true,
      token,
      user: { id: `g_${session.sub}`, name: session.name, email: session.email },
    },
    { headers: { "Cache-Control": "no-store", ...cors } },
  );
}
