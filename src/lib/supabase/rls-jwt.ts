/* ------------------------------------------------------------------ */
/*  Server-Only ES256 User-Scoped RLS JWT Bridge & Health Check       */
/*  NEVER import this module from client components or browser code.  */
/* ------------------------------------------------------------------ */

import "server-only";
import crypto from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSupabasePublicConfig, type SupabasePublicConfig } from "./config";
import type { Database } from "./database.types";
import type { AppSession } from "@/lib/server/session";

const RLS_JWT_DEFAULT_TTL_SEC = 15 * 60; // 15 minutes
const RLS_JWT_MAX_TTL_SEC = 60 * 60; // 1 hour hard cap

// Fixed UUID namespace (DNS-style) used exclusively to derive deterministic
// RFC 4122 UUID v5 identifiers for Edgebook Google-authenticated users so
// Postgres `auth.uid()` (which returns uuid) works cleanly with RLS.
const EDGEBOOK_USER_NAMESPACE = "6ba7b810-9dad-11d1-80b4-00c04fd430c8";

export const USER_RLS_JWT_AUDIENCE = "authenticated" as const;
export const USER_RLS_JWT_USE = "user_rls" as const;

export interface SupabaseRlsJwtConfig extends SupabasePublicConfig {
  privateKeyPem: string;
  keyId: string;
}

export interface EdgebookRlsJwtClaims {
  iss: string;
  aud: typeof USER_RLS_JWT_AUDIENCE;
  role: "authenticated";
  token_use: typeof USER_RLS_JWT_USE;
  sub: string;
  email: string;
  app_user_id: string;
  iat: number;
  exp: number;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((input.length + 3) % 4);
  return Buffer.from(padded, "base64");
}

function normalizePem(raw: string): string {
  const trimmed = raw.trim().replace(/^["']|["']$/g, "");
  return trimmed.includes("\\n") ? trimmed.replace(/\\n/g, "\n") : trimmed;
}

function uuidToBytes(uuid: string): Buffer {
  return Buffer.from(uuid.replace(/-/g, ""), "hex");
}

function bytesToUuid(buf: Buffer): string {
  const hex = buf.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/**
 * Deterministically maps an Edgebook user identity (Google `sub` preferred,
 * falling back to normalized `email`) to a valid RFC 4122 UUID v5 string.
 * This allows Postgres RLS policies using `auth.uid()` to isolate rows per
 * Edgebook user without replacing Google OAuth.
 */
export function edgebookUserUuid(identity: { sub?: string | null; email: string }): string {
  const canonical = identity.sub?.trim()
    ? `edgebook:google:${identity.sub.trim()}`
    : `edgebook:email:${identity.email.trim().toLowerCase()}`;
  const hash = crypto
    .createHash("sha1")
    .update(uuidToBytes(EDGEBOOK_USER_NAMESPACE))
    .update(Buffer.from(canonical, "utf8"))
    .digest();
  const bytes = Buffer.from(hash.subarray(0, 16));
  bytes[6] = (bytes[6] & 0x0f) | 0x50; // version 5
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  return bytesToUuid(bytes);
}

/**
 * Reads server-side Supabase RLS JWT configuration from environment variables.
 * Returns `null` if any required variable is missing.
 */
export function getSupabaseRlsJwtConfig(
  env: Record<string, string | undefined> = process.env,
): SupabaseRlsJwtConfig | null {
  const pub = getSupabasePublicConfig(env);
  if (!pub) return null;

  const rawPrivateKey = (env.SUPABASE_RLS_JWT_PRIVATE_KEY ?? "").trim();
  const keyId = (env.SUPABASE_RLS_JWT_KEY_ID ?? "").trim();
  if (!rawPrivateKey || !keyId) return null;

  return {
    ...pub,
    privateKeyPem: normalizePem(rawPrivateKey),
    keyId,
  };
}

/**
 * Mints a short-lived ES256 user-scoped JWT for PostgREST RLS queries on
 * behalf of an authenticated Edgebook Google session.
 * Never carries `bt_channel`, `bt_role`, or `bt_token` claims so it cannot
 * join private backtesting sync channels.
 */
export function mintEdgebookRlsJwt(params: {
  session: Pick<AppSession, "email" | "sub">;
  ttlSeconds?: number;
  nowMs?: number;
  config?: SupabaseRlsJwtConfig | null;
}): { jwt: string; userId: string; expiresAt: number } {
  const cfg = params.config ?? getSupabaseRlsJwtConfig();
  if (!cfg) {
    throw new Error("Supabase RLS JWT configuration is missing on this server");
  }
  const email = params.session.email.trim().toLowerCase();
  if (!email) {
    throw new Error("Cannot mint RLS JWT without a verified user email");
  }

  const nowMs = params.nowMs ?? Date.now();
  const ttlSec = Math.max(
    30,
    Math.min(params.ttlSeconds ?? RLS_JWT_DEFAULT_TTL_SEC, RLS_JWT_MAX_TTL_SEC),
  );
  const iat = Math.floor(nowMs / 1000);
  const exp = iat + ttlSec;
  const userId = edgebookUserUuid({ sub: params.session.sub, email });
  const appUserId = params.session.sub ? `g_${params.session.sub}` : `e_${email}`;

  const header = {
    alg: "ES256",
    typ: "JWT",
    kid: cfg.keyId,
  };

  const claims: EdgebookRlsJwtClaims = {
    iss: `${cfg.url}/auth/v1`,
    aud: USER_RLS_JWT_AUDIENCE,
    role: "authenticated",
    token_use: USER_RLS_JWT_USE,
    sub: userId,
    email,
    app_user_id: appUserId,
    iat,
    exp,
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
  const signature = crypto.sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: cfg.privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });

  return {
    jwt: `${signingInput}.${base64UrlEncode(signature)}`,
    userId,
    expiresAt: exp * 1000,
  };
}

/**
 * Verifies an ES256 user-scoped Edgebook RLS JWT signature, expiry, purpose/audience
 * separation, valid UUID `sub`, and absence of backtesting channel claims.
 */
export function verifyEdgebookRlsJwt(params: {
  jwt: string;
  privateKeyPem: string;
  expectedUserId?: string;
  nowMs?: number;
}): { valid: true; claims: EdgebookRlsJwtClaims } | { valid: false; reason: string } {
  const parts = params.jwt.split(".");
  if (parts.length !== 3) return { valid: false, reason: "malformed_jwt" };

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString("utf8")) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== "ES256") return { valid: false, reason: "unsupported_alg" };

    const rawClaims = JSON.parse(base64UrlDecode(parts[1]).toString("utf8")) as Record<string, unknown>;
    const publicKey = crypto.createPublicKey(normalizePem(params.privateKeyPem));
    const ok = crypto.verify(
      "sha256",
      Buffer.from(`${parts[0]}.${parts[1]}`, "utf8"),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      base64UrlDecode(parts[2]),
    );
    if (!ok) return { valid: false, reason: "invalid_signature" };

    const exp = rawClaims.exp;
    const nowSec = Math.floor((params.nowMs ?? Date.now()) / 1000);
    if (typeof exp !== "number" || !Number.isFinite(exp) || exp <= nowSec) {
      return { valid: false, reason: "expired" };
    }
    if (rawClaims.aud !== USER_RLS_JWT_AUDIENCE || rawClaims.token_use !== USER_RLS_JWT_USE) {
      return { valid: false, reason: "wrong_token_purpose" };
    }
    if (rawClaims.role !== "authenticated") {
      return { valid: false, reason: "invalid_role" };
    }
    if ("bt_channel" in rawClaims || "bt_token" in rawClaims || "bt_role" in rawClaims) {
      return { valid: false, reason: "wrong_token_purpose" };
    }
    if (typeof rawClaims.sub !== "string" || !UUID_RE.test(rawClaims.sub)) {
      return { valid: false, reason: "missing_or_invalid_sub" };
    }
    if (params.expectedUserId && rawClaims.sub !== params.expectedUserId) {
      return { valid: false, reason: "user_scope_mismatch" };
    }
    return { valid: true, claims: rawClaims as unknown as EdgebookRlsJwtClaims };
  } catch {
    return { valid: false, reason: "verify_error" };
  }
}

/**
 * Server-only Supabase client scoped strictly to the authenticated Edgebook
 * user via an ES256 RLS JWT. Enforces Postgres Row Level Security (`auth.uid()`)
 * without ever using a service role key or bypassing RLS.
 */
export function createSupabaseUserRlsClient(
  session: Pick<AppSession, "email" | "sub">,
  config?: SupabaseRlsJwtConfig | null,
): { client: SupabaseClient<Database>; userId: string } | null {
  const cfg = config ?? getSupabaseRlsJwtConfig();
  if (!cfg) return null;

  const minted = mintEdgebookRlsJwt({ session, config: cfg });
  const client = createClient<Database>(cfg.url, cfg.publishableKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${minted.jwt}`,
      },
    },
  });

  return { client, userId: minted.userId };
}

export interface SupabaseHealthStatus {
  configured: boolean;
  rlsJwtConfigured: boolean;
  host: string | null;
  authReachable: boolean;
  jwksReachable: boolean;
  jwksKeyRegistered: boolean;
  jwksPublicKeyMatches: boolean;
}

/**
 * Safe, read-only connectivity and signing-key check against hosted Supabase.
 * Never returns or logs secrets.
 */
export async function checkSupabaseHealth(
  env: Record<string, string | undefined> = process.env,
): Promise<SupabaseHealthStatus> {
  const pub = getSupabasePublicConfig(env);
  const rlsCfg = getSupabaseRlsJwtConfig(env);

  if (!pub) {
    return {
      configured: false,
      rlsJwtConfigured: false,
      host: null,
      authReachable: false,
      jwksReachable: false,
      jwksKeyRegistered: false,
      jwksPublicKeyMatches: false,
    };
  }

  const host = new URL(pub.url).host;
  let authReachable = false;
  let jwksReachable = false;
  let jwksKeyRegistered = false;
  let jwksPublicKeyMatches = false;

  try {
    const healthRes = await fetch(`${pub.url}/auth/v1/health`, {
      headers: { apikey: pub.publishableKey },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    authReachable = healthRes.ok;
  } catch {
    authReachable = false;
  }

  try {
    const jwksRes = await fetch(`${pub.url}/auth/v1/.well-known/jwks.json`, {
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
    if (jwksRes.ok) {
      jwksReachable = true;
      const body = (await jwksRes.json()) as {
        keys?: Array<{ kid?: string; x?: string; y?: string }>;
      };
      const keys = Array.isArray(body.keys) ? body.keys : [];
      if (rlsCfg) {
        const localPub = crypto.createPublicKey(rlsCfg.privateKeyPem).export({ format: "jwk" }) as {
          x?: string;
          y?: string;
        };
        const matchedByKid = keys.find((k) => k.kid === rlsCfg.keyId);
        jwksKeyRegistered = Boolean(matchedByKid);
        jwksPublicKeyMatches = keys.some(
          (k) => Boolean(localPub.x && localPub.y && k.x === localPub.x && k.y === localPub.y),
        );
      }
    }
  } catch {
    jwksReachable = false;
  }

  return {
    configured: true,
    rlsJwtConfigured: Boolean(rlsCfg),
    host,
    authReachable,
    jwksReachable,
    jwksKeyRegistered,
    jwksPublicKeyMatches,
  };
}
