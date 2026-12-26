import { NextResponse } from "next/server";
import { getGoogleConfig } from "@/lib/server/google-config";
import { clientKey, rateLimited, sessionOf } from "@/lib/server/auth";
import { verifyDriveConnection } from "@/lib/server/authed-drive";
import { logInfo, logWarn } from "@/lib/server/logger";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

/**
 * App session state for the client bootstrap.
 *
 * `drive.state` is explicit (never a collapsed boolean):
 *   connected               – server verified a working authorization
 *   auth_required           – Google definitively reports invalid_grant
 *   temporarily_unavailable – transient refresh/network failure; NOT a logout
 *   not_authorized          – no account/refresh token stored yet
 *
 * Verification uses the shared access-token cache: a real Google exchange
 * happens only when needed, so returning-user bootstrap stays fast.
 */
export async function GET(request: Request) {
  if (rateLimited(`auth:session:${clientKey(request)}`, 120, 60_000)) {
    return tooManyRequestsResponse(30);
  }
  const config = getGoogleConfig();
  const session = sessionOf(request);

  if (!session) {
    return NextResponse.json({
      configured: !!config,
      loggedIn: false,
      user: null,
      drive: { connected: false, state: "not_authorized", reason: "no_session" },
    });
  }

  logInfo("auth.session.check", { hasConfig: !!config });
  let state: "connected" | "auth_required" | "not_authorized" | "temporarily_unavailable" = "temporarily_unavailable";
  let reason = "account_store_unavailable";
  try {
    const verified = await verifyDriveConnection(session, config!);
    state = verified.state;
    reason = verified.reason;
  } catch (err) {
    logWarn("auth.session.verify_error", { message: err instanceof Error ? err.message : String(err) });
  }
  logInfo("auth.session.drive_state", { state, reason });

  return NextResponse.json({
    configured: !!config,
    loggedIn: true,
    user: { id: `g_${session.sub}`, name: session.name, email: session.email },
    drive: { connected: state === "connected", state, reason },
  });
}
