import { NextResponse } from "next/server";
import { clientIp, rateLimited } from "@/lib/server/auth";
import { APP_SESSION_COOKIE, sessionCookieOptions } from "@/lib/server/session";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

/**
 * Sign out of Edge Book: ends the app session only.
 * The Google Drive authorization stays securely stored server-side and is
 * restored automatically on the next Google sign-in.
 */
export async function POST(request: Request) {
  if (rateLimited(`auth:signout:${clientIp(request)}`, 20, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(APP_SESSION_COOKIE, "", { ...sessionCookieOptions(request), maxAge: 0 });
  return res;
}
