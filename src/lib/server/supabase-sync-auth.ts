/* ------------------------------------------------------------------ */
/*  Server-Only Supabase Realtime Channel-Scoped ES256 JWT Authority  */
/*  NEVER import this module from client components or browser code.  */
/*  Uses Node's built-in node:crypto (zero extra dependencies).       */
/*                                                                    */
/*  KEY SEPARATION GUARANTEES:                                        */
/*  - Distinct audience: `aud = "edgebook:bt-sync"` (not authenticated)*/
/*  - Explicit purpose:  `token_use = "backtesting_sync"`             */
/*  - NO `sub` claim:    Postgres `auth.uid()` evaluates to NULL so   */
/*    backtesting tokens can NEVER satisfy any `auth.uid()` RLS rule. */
/*  - Strict channel binding: `bt_channel = "bt-sync:<token>"`        */
/* ------------------------------------------------------------------ */

import crypto from "node:crypto";
import { SYNC_SESSION_TTL_MS, isValidSyncId, isValidSyncToken } from "@/lib/backtesting/sync-protocol";

export const BT_SYNC_JWT_AUDIENCE = "edgebook:bt-sync" as const;
export const BT_SYNC_JWT_USE = "backtesting_sync" as const;

export interface SupabaseSyncServerConfig {
  url: string;
  publishableKey: string;
  privateKeyPem: string;
  keyId: string;
  privateChannel: boolean;
}

export interface MintedChannelToken {
  jwt: string;
  channel: string;
  expiresAt: number;
  url: string;
  publishableKey: string;
  privateChannel: boolean;
}

export interface SyncChannelJwtClaims {
  iss: string;
  aud: typeof BT_SYNC_JWT_AUDIENCE;
  role: "authenticated";
  token_use: typeof BT_SYNC_JWT_USE;
  iat: number;
  exp: number;
  bt_channel: string;
  bt_role: "host" | "client";
  bt_token: string;
  bt_client_id?: string;
}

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

export function channelTopicForToken(token: string): string {
  return `bt-sync:${token}`;
}

/**
 * Reads server-side Supabase Realtime configuration from environment variables.
 * Returns null if any required variable is missing so callers fall back cleanly.
 */
export function getSupabaseSyncConfig(env: NodeJS.ProcessEnv = process.env): SupabaseSyncServerConfig | null {
  const url = (env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const publishableKey = (env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "").trim();
  const rawPrivateKey = (env.SUPABASE_RLS_JWT_PRIVATE_KEY ?? "").trim();
  const keyId = (env.SUPABASE_RLS_JWT_KEY_ID ?? "").trim();

  if (!url.startsWith("https://") || !publishableKey || !rawPrivateKey || !keyId) {
    return null;
  }

  return {
    url,
    publishableKey,
    privateKeyPem: normalizePem(rawPrivateKey),
    keyId,
    privateChannel: env.SUPABASE_SYNC_PRIVATE_CHANNEL === "true",
  };
}

export function isSupabaseSyncConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  return getSupabaseSyncConfig(env) !== null;
}

/**
 * Mints a short-lived (max 4h), channel-scoped ES256 JWT for a single QR sync session.
 * Intentionally omits `sub` and uses `aud = "edgebook:bt-sync"` so it can NEVER satisfy
 * any `auth.uid()`-based Postgres RLS table policy.
 */
export function mintSupabaseSyncJwt(params: {
  token: string;
  role: "host" | "client";
  clientId?: string;
  expiresAt: number;
  now?: number;
  config?: SupabaseSyncServerConfig | null;
}): MintedChannelToken {
  const cfg = params.config ?? getSupabaseSyncConfig();
  if (!cfg) {
    throw new Error("Supabase sync is not configured on this server");
  }
  if (!isValidSyncToken(params.token)) {
    throw new Error("Invalid sync session token");
  }

  const nowMs = params.now ?? Date.now();
  const maxExpiresAt = nowMs + SYNC_SESSION_TTL_MS;
  const clampedExpiresAt = Math.min(params.expiresAt, maxExpiresAt);
  if (!Number.isFinite(clampedExpiresAt) || clampedExpiresAt <= nowMs) {
    throw new Error("Sync session already expired");
  }

  const channel = channelTopicForToken(params.token);
  const safeClientId = params.clientId && isValidSyncId(params.clientId) ? params.clientId : undefined;

  const header = {
    alg: "ES256",
    typ: "JWT",
    kid: cfg.keyId,
  };

  const claims: SyncChannelJwtClaims = {
    iss: `${cfg.url}/auth/v1`,
    aud: BT_SYNC_JWT_AUDIENCE,
    role: "authenticated",
    token_use: BT_SYNC_JWT_USE,
    iat: Math.floor(nowMs / 1000),
    exp: Math.floor(clampedExpiresAt / 1000),
    bt_channel: channel,
    bt_role: params.role,
    bt_token: params.token,
    ...(params.role === "client" && safeClientId ? { bt_client_id: safeClientId } : {}),
  };

  const signingInput = `${base64UrlEncode(JSON.stringify(header))}.${base64UrlEncode(JSON.stringify(claims))}`;
  const signature = crypto.sign("sha256", Buffer.from(signingInput, "utf8"), {
    key: cfg.privateKeyPem,
    dsaEncoding: "ieee-p1363",
  });

  return {
    jwt: `${signingInput}.${base64UrlEncode(signature)}`,
    channel,
    expiresAt: clampedExpiresAt,
    url: cfg.url,
    publishableKey: cfg.publishableKey,
    privateChannel: cfg.privateChannel,
  };
}

/**
 * Verifies an ES256 channel-scoped JWT signature, expiry, purpose/audience separation,
 * absence of `sub`, and exact channel scope. Rejects user RLS tokens.
 */
export function verifySupabaseSyncJwt(params: {
  jwt: string;
  expectedChannel: string;
  privateKeyPem: string;
  now?: number;
}): { valid: true; claims: SyncChannelJwtClaims } | { valid: false; reason: string } {
  const parts = params.jwt.split(".");
  if (parts.length !== 3) return { valid: false, reason: "malformed_jwt" };

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString("utf8")) as { alg?: string; kid?: string };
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
    const nowSec = Math.floor((params.now ?? Date.now()) / 1000);
    if (typeof exp !== "number" || !Number.isFinite(exp) || exp <= nowSec) {
      return { valid: false, reason: "expired" };
    }
    if (rawClaims.aud !== BT_SYNC_JWT_AUDIENCE || rawClaims.token_use !== BT_SYNC_JWT_USE) {
      return { valid: false, reason: "wrong_token_purpose" };
    }
    if ("sub" in rawClaims && rawClaims.sub !== undefined) {
      return { valid: false, reason: "unexpected_sub_claim" };
    }
    if (rawClaims.bt_channel !== params.expectedChannel) {
      return { valid: false, reason: "channel_scope_mismatch" };
    }
    return { valid: true, claims: rawClaims as unknown as SyncChannelJwtClaims };
  } catch {
    return { valid: false, reason: "verify_error" };
  }
}
