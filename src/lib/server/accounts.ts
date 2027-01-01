/* SERVER-ONLY module — import exclusively from route handlers (src/app/api/**). Never import from client components. */
import crypto from "node:crypto";
import { getGoogleConfig } from "./google-config";
import { decryptToken, encryptToken } from "./tokens";
import { readMetaJson, updateMetaJson } from "./admin-drive";

/* ------------------------------------------------------------------ */
/*  Edge Book account store — server-side, Drive-backed.               */
/*                                                                      */
/*  Persists each Google user's Drive authorization (encrypted refresh  */
/*  token + folder id) independently of browser sessions. Logout,       */
/*  browser restarts, and cookie loss do NOT remove it. Only an         */
/*  explicit disconnect (or Google-side revocation) removes it.         */
/*                                                                      */
/*  Storage: a single JSON file (accounts.json) inside an admin-owned   */
/*  Google Drive folder ("EdgeBook-Meta") — see admin-drive.ts. This    */
/*  survives Vercel's ephemeral/read-only filesystem, unlike the        */
/*  earlier .edgebook/accounts.json local-file approach.                */
/* ------------------------------------------------------------------ */

const STORE_FILE = "accounts.json";

export interface EdgeBookAccount {
  email: string;
  sub: string;
  name: string;
  /** Public unique handle for friend discovery — never the email. */
  handle: string;
  /** Deterministic virtual competition points (never money). */
  edgePoints: number;
  /** Root "EdgeBook" folder id in the user's Drive. */
  folderId: string | null;
  /** AES-GCM encrypted Google refresh token (key never leaves server env). */
  encRefreshToken: string | null;
  driveAuthorizedAt: number | null;
  /** When true (default), accepted @handle friends can view synced Drive trades/media and post comments. */
  shareJournalWithFriends?: boolean;
  createdAt: number;
  updatedAt: number;
}

/**
 * accounts.json lives in Google Drive, so every read costs ~3-4 Google round-trips (admin token,
 * meta folder, file lookup, download) and is hit by EVERY request (session check, journal load,
 * image load, friends…). Reads are served from a short per-instance cache with single-flight;
 * every mutation invalidates it. Mutations themselves (updateMetaJson) always read fresh from
 * Drive, so the cache can never cause a lost update — worst case a read is a few seconds stale.
 */
const ACCOUNTS_CACHE_TTL_MS = 30_000;
let accountsCache: { at: number; data: Record<string, EdgeBookAccount> } | null = null;
let accountsInflight: Promise<Record<string, EdgeBookAccount>> | null = null;

function invalidateAccountsCache(): void {
  accountsCache = null;
}

/** Every mutation goes through here: runs under the file lock, then drops the cache AFTER the write lands. */
async function updateAccounts<R>(
  fn: (current: Record<string, EdgeBookAccount>) => { next?: Record<string, EdgeBookAccount>; result: R } | Promise<{ next?: Record<string, EdgeBookAccount>; result: R }>,
): Promise<R> {
  try {
    return await updateMetaJson<Record<string, EdgeBookAccount>, R>(STORE_FILE, {}, fn);
  } finally {
    invalidateAccountsCache();
  }
}

async function readAll(): Promise<Record<string, EdgeBookAccount>> {
  if (accountsCache && Date.now() - accountsCache.at < ACCOUNTS_CACHE_TTL_MS) return accountsCache.data;
  if (accountsInflight) return accountsInflight;
  accountsInflight = readMetaJson<Record<string, EdgeBookAccount>>(STORE_FILE, {})
    .then((data) => { accountsCache = { at: Date.now(), data }; return data; })
    .finally(() => { accountsInflight = null; });
  return accountsInflight;
}

export async function listAccounts(): Promise<EdgeBookAccount[]> {
  return Object.values(await readAll());
}

function slugHandle(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 16);
  return `${base || "trader"}_${crypto.randomBytes(2).toString("hex")}`;
}

/** Ensure uniqueness — append a suffix if the handle is taken. */
function ensureHandle(handle: string, accounts: Record<string, EdgeBookAccount>): string {
  const taken = new Set(Object.values(accounts).map((a) => a.handle));
  if (!taken.has(handle)) return handle;
  let i = 2;
  while (taken.has(`${handle}_${i}`)) i += 1;
  return `${handle}_${i}`;
}

export async function findByHandle(handle: string): Promise<EdgeBookAccount | null> {
  const h = handle.toLowerCase().replace(/^@/, "");
  return Object.values(await readAll()).find((a) => a.handle.toLowerCase() === h) ?? null;
}

export async function addEdgePoints(email: string, points: number): Promise<EdgeBookAccount | null> {
  const key = email.toLowerCase();
  return updateAccounts<EdgeBookAccount | null>((accounts) => {
    const existing = accounts[key];
    if (!existing) return { result: null };
    const updated = { ...existing, edgePoints: Math.max(0, (existing.edgePoints ?? 0) + points), updatedAt: Date.now() };
    return { next: { ...accounts, [key]: updated }, result: updated };
  });
}

/** Atomically give `email` the handle (unique check + write happen under one lock). */
export async function claimHandle(email: string, handle: string): Promise<"ok" | "taken" | "missing"> {
  const key = email.toLowerCase();
  const h = handle.toLowerCase();
  return updateAccounts<"ok" | "taken" | "missing">((accounts) => {
    const me = accounts[key];
    if (!me) return { result: "missing" };
    if (Object.values(accounts).some((a) => a.email !== key && a.handle.toLowerCase() === h)) return { result: "taken" };
    return { next: { ...accounts, [key]: { ...me, handle: h, updatedAt: Date.now() } }, result: "ok" };
  });
}

/** Atomically toggle whether accepted friends can view Drive-synced journal data. */
export async function setJournalSharing(email: string, enabled: boolean): Promise<boolean | null> {
  const key = email.toLowerCase();
  return updateAccounts<boolean | null>((accounts) => {
    const me = accounts[key];
    if (!me) return { result: null };
    return {
      next: { ...accounts, [key]: { ...me, shareJournalWithFriends: enabled, updatedAt: Date.now() } },
      result: enabled,
    };
  });
}

export async function getAccount(email: string): Promise<EdgeBookAccount | null> {
  return (await readAll())[email.toLowerCase()] ?? null;
}

export async function upsertAccount(patch: {
  email: string;
  sub?: string;
  name?: string;
  handle?: string;
  folderId?: string | null;
  refreshToken?: string | null; // plaintext in, encrypted at rest
  edgePoints?: number;
}): Promise<EdgeBookAccount> {
  const key = patch.email.toLowerCase();
  return updateAccounts<EdgeBookAccount>((accounts) => {
    const existing = accounts[key];
    const now = Date.now();
    const account: EdgeBookAccount = {
      email: key,
      sub: patch.sub ?? existing?.sub ?? "",
      name: patch.name ?? existing?.name ?? key.split("@")[0],
      handle: existing?.handle ?? ensureHandle(patch.handle ?? slugHandle(patch.name ?? key.split("@")[0]), accounts),
      edgePoints: patch.edgePoints != null ? patch.edgePoints : existing?.edgePoints ?? 0,
      folderId: patch.folderId ?? existing?.folderId ?? null,
      encRefreshToken:
        patch.refreshToken != null ? encryptToken(patch.refreshToken, tokenSecretFor(key)) : existing?.encRefreshToken ?? null,
      driveAuthorizedAt: patch.refreshToken != null ? now : existing?.driveAuthorizedAt ?? null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };
    return { next: { ...accounts, [key]: account }, result: account };
  });
}

/** Explicit disconnect: revoke happened at Google; drop the stored authorization. */
export async function clearDriveAuth(email: string): Promise<void> {
  const key = email.toLowerCase();
  await updateAccounts<null>((accounts) => {
    const existing = accounts[key];
    if (!existing) return { result: null };
    return { next: { ...accounts, [key]: { ...existing, encRefreshToken: null, driveAuthorizedAt: null, folderId: null, updatedAt: Date.now() } }, result: null };
  });
}

/** Decrypt the stored refresh token (server-side only). */
export function accountRefreshToken(account: EdgeBookAccount, secret: string): string | null {
  if (!account.encRefreshToken) return null;
  const scopedSecret = cryptoHash(`${secret}:${account.email.toLowerCase()}`);
  return decryptToken(account.encRefreshToken, scopedSecret);
}

/**
 * Per-user token encryption secret derivation input. Uses the global env
 * secret (see tokens.ts) — namespaced by email so a leaked ciphertext for
 * one user is useless for another.
 */
function tokenSecretFor(email: string): string {
  const base = getGoogleConfig()?.tokenSecret ?? (process.env.GOOGLE_TOKEN_SECRET?.trim() || process.env.GOOGLE_CLIENT_SECRET?.trim() || "");
  return cryptoHash(`${base}:${email.toLowerCase()}`);
}

function cryptoHash(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}
