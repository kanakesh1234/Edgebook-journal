/* ------------------------------------------------------------------ */
/*  Supabase Middleware Helpers (@supabase/ssr)                       */
/*  Refreshes Supabase Auth cookies ONLY when an `sb-*` auth cookie   */
/*  is present so Google-OAuth-only requests incur zero extra latency.*/
/* ------------------------------------------------------------------ */

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { getSupabasePublicConfig } from "./config";

function hasSupabaseAuthCookie(request: NextRequest): boolean {
  return request.cookies.getAll().some((c) => c.name.startsWith("sb-"));
}

/**
 * Refreshes an active Supabase Auth session cookie if present on the request.
 * Leaves Google OAuth cookies and all existing Edgebook auth headers untouched.
 */
export async function refreshSupabaseSessionIfPresent(
  request: NextRequest,
  response: NextResponse,
): Promise<NextResponse> {
  if (!hasSupabaseAuthCookie(request)) return response;
  const cfg = getSupabasePublicConfig();
  if (!cfg) return response;

  let nextResponse = response;
  const supabase = createServerClient(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        for (const { name, value, options } of cookiesToSet) {
          nextResponse.cookies.set(name, value, options);
        }
      },
    },
  });

  try {
    await supabase.auth.getUser();
  } catch {
    // Non-fatal: never block page or API rendering if Supabase is transiently unreachable.
  }

  return nextResponse;
}
