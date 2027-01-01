/* ------------------------------------------------------------------ */
/*  Supabase Public Configuration (Safe for Browser & Server)         */
/*  Reads ONLY NEXT_PUBLIC_* variables. Never imports or exposes      */
/*  private signing keys or secret API keys.                          */
/* ------------------------------------------------------------------ */

export interface SupabasePublicConfig {
  url: string;
  publishableKey: string;
}

export function getSupabasePublicConfig(
  env: Record<string, string | undefined> = process.env,
): SupabasePublicConfig | null {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const publishableKey = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();

  if (!url.startsWith("https://") || !publishableKey) {
    return null;
  }

  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "https:") return null;
  } catch {
    return null;
  }

  return { url, publishableKey };
}

export function isSupabasePublicConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return getSupabasePublicConfig(env) !== null;
}

/**
 * Returns the HTTPS and WSS origins for the configured Supabase project so
 * Next.js CSP `connect-src` permits browser PostgREST, Auth, and Realtime
 * WebSocket traffic in production without opening arbitrary external hosts.
 */
export function getSupabaseConnectOrigins(
  env: Record<string, string | undefined> = process.env,
): string[] {
  const cfg = getSupabasePublicConfig(env);
  if (!cfg) return [];
  try {
    const parsed = new URL(cfg.url);
    const httpsOrigin = `https://${parsed.host}`;
    const wssOrigin = `wss://${parsed.host}`;
    return [httpsOrigin, wssOrigin];
  } catch {
    return [];
  }
}
