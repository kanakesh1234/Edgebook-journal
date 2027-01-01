"use client";

/* ------------------------------------------------------------------ */
/*  Supabase Browser Client (@supabase/ssr)                           */
/*  Uses ONLY NEXT_PUBLIC_SUPABASE_URL and                            */
/*  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY. Never uses secret keys.     */
/*  Note: Backtesting Realtime QR sync continues using its dedicated  */
/*  channel-scoped adapter in src/lib/backtesting/sync-supabase.ts.   */
/* ------------------------------------------------------------------ */

import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig } from "./config";
import type { Database } from "./database.types";

let browserClient: SupabaseClient<Database> | null = null;

/**
 * Returns a singleton `@supabase/ssr` browser client configured with the
 * publishable key, or `null` if public Supabase env vars are absent.
 */
export function createSupabaseBrowserClient(): SupabaseClient<Database> | null {
  if (browserClient) return browserClient;
  const cfg = getSupabasePublicConfig({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  });
  if (!cfg) return null;

  browserClient = createBrowserClient<Database>(cfg.url, cfg.publishableKey);
  return browserClient;
}
