/* ------------------------------------------------------------------ */
/*  Server-Only Supabase Clients (@supabase/ssr)                      */
/*  NEVER import this module from client components or browser code.  */
/* ------------------------------------------------------------------ */

import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./config";
import type { Database } from "./database.types";

export {
  checkSupabaseHealth,
  createSupabaseUserRlsClient,
  edgebookUserUuid,
  getSupabaseRlsJwtConfig,
  mintEdgebookRlsJwt,
  verifyEdgebookRlsJwt,
  type EdgebookRlsJwtClaims,
  type SupabaseHealthStatus,
  type SupabaseRlsJwtConfig,
} from "./rls-jwt";

/**
 * Standard `@supabase/ssr` server client wired to Next.js `cookies()`.
 * Suitable for Server Components, Route Handlers, and Server Actions.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient<Database> | null> {
  const cfg = getSupabasePublicConfig();
  if (!cfg) return null;

  const cookieStore = await cookies();
  return createServerClient<Database>(cfg.url, cfg.publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // Called from a Server Component where cookie mutation is disallowed;
          // middleware handles session refresh when Supabase Auth cookies exist.
        }
      },
    },
  });
}
