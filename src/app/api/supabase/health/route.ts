import { NextResponse } from "next/server";
import { clientKey, rateLimited, requiresAuth, sessionOf } from "@/lib/server/auth";
import { getGoogleConfig } from "@/lib/server/google-config";
import { checkSupabaseHealth } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/supabase/health
 * Safe, secret-free health check for Edgebook's hosted Supabase integration.
 * Verifies public config, RLS JWT config, live Auth/JWKS reachability, and
 * whether the configured ES256 signing key is registered in Supabase JWKS.
 */
export async function GET(request: Request) {
  const session = sessionOf(request);
  if (requiresAuth() && !session) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  if (rateLimited(`supabase-health:${clientKey(request, session?.email)}`, 20, 60_000)) {
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  }

  const health = await checkSupabaseHealth();
  return NextResponse.json({
    ok: health.configured && health.authReachable,
    supabase: health,
    googleDrivePreserved: Boolean(getGoogleConfig()),
  });
}
