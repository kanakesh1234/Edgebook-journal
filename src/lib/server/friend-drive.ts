/* SERVER-ONLY module — shared cached Google Drive access & journal snapshot reader for Friends. */

import { accountRefreshToken, findByHandle, getAccount, type EdgeBookAccount } from "./accounts";
import { sessionEmail } from "./auth";
import { ensureAppFolders, readJournalDoc, refreshAccessTokenDetailed, type EdgeBookFolders } from "./drive";
import { canSee } from "./friends";
import { getGoogleConfig } from "./google-config";
import type { Challenge, CurrencyCode, JournalEntry, PlaybookSetup, TradePlan } from "../types";

export interface FriendDriveJournalDoc {
  entries?: JournalEntry[];
  plans?: TradePlan[];
  settings?: {
    currency?: CurrencyCode;
    startingEquity?: number;
    targetEquity?: number;
    maxDrawdown?: number;
    playbook?: PlaybookSetup[];
    challenges?: Challenge[];
    primaryChallengeId?: string | null;
  };
}

const TOKEN_MARGIN_MS = 60_000;
const JOURNAL_FRESH_MS = 25_000;
const JOURNAL_STALE_MS = 4 * 60_000;

const tokenCache = new Map<string, { token: string; expiresAt: number }>();
const foldersCache = new Map<string, EdgeBookFolders>();
const docCache = new Map<string, { at: number; doc: FriendDriveJournalDoc | null }>();
const inflightDoc = new Map<string, Promise<FriendDriveJournalDoc | null>>();

export function invalidateFriendDriveCache(email?: string): void {
  if (email) {
    docCache.delete(email.toLowerCase());
  } else {
    docCache.clear();
  }
}

export async function resolveDriveAccessForAccount(
  account: EdgeBookAccount,
): Promise<{ accessToken: string; folders: EdgeBookFolders } | null> {
  if (!account.encRefreshToken || !account.folderId) return null;
  const config = getGoogleConfig();
  if (!config) return null;

  const key = account.email.toLowerCase();
  const secret = process.env.GOOGLE_TOKEN_SECRET ?? config.clientSecret;
  const refreshToken = accountRefreshToken(account, secret);
  if (!refreshToken) return null;

  let accessToken: string | null = null;
  const cachedTok = tokenCache.get(key);
  if (cachedTok && cachedTok.expiresAt > Date.now() + TOKEN_MARGIN_MS) {
    accessToken = cachedTok.token;
  } else {
    const refreshed = await refreshAccessTokenDetailed(refreshToken, config.clientId, config.clientSecret);
    if (refreshed.ok && refreshed.accessToken) {
      accessToken = refreshed.accessToken;
      tokenCache.set(key, {
        token: refreshed.accessToken,
        expiresAt: Date.now() + (refreshed.expiresIn ?? 3600) * 1000,
      });
    }
  }
  if (!accessToken) return null;

  let folders = foldersCache.get(key) ?? null;
  if (!folders) {
    folders = await ensureAppFolders(accessToken);
    if (folders) foldersCache.set(key, folders);
  }
  if (!folders) return null;
  return { accessToken, folders };
}

export async function readFriendJournalDoc(account: EdgeBookAccount): Promise<FriendDriveJournalDoc | null> {
  const key = account.email.toLowerCase();
  const cached = docCache.get(key);
  const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;
  if (cached && age < JOURNAL_FRESH_MS) return cached.doc;

  const fetchDoc = async (): Promise<FriendDriveJournalDoc | null> => {
    const existing = inflightDoc.get(key);
    if (existing) return existing;
    const p = (async () => {
      const access = await resolveDriveAccessForAccount(account);
      if (!access) return cached?.doc ?? null;
      const doc = (await readJournalDoc(access.accessToken, access.folders)) as FriendDriveJournalDoc | null;
      docCache.set(key, { at: Date.now(), doc });
      return doc;
    })()
      .catch(() => cached?.doc ?? null)
      .finally(() => inflightDoc.delete(key));
    inflightDoc.set(key, p);
    return p;
  };

  if (cached && age < JOURNAL_STALE_MS) {
    void fetchDoc();
    return cached.doc;
  }
  return fetchDoc();
}

export async function resolveFriendTargetByHandle(
  request: Request,
  rawHandle: string | null,
): Promise<
  | { ok: true; viewerEmail: string; target: EdgeBookAccount; isSelf: boolean }
  | { ok: false; status: number; error: string }
> {
  const viewerEmail = sessionEmail(request);
  if (!viewerEmail) return { ok: false, status: 401, error: "not_logged_in" };

  const handle = rawHandle?.trim().slice(0, 40) ?? "";
  if (!handle || !/^[a-zA-Z0-9_@]{2,40}$/.test(handle)) {
    return { ok: false, status: 400, error: "handle_required" };
  }

  const target = await findByHandle(handle);
  if (!target) return { ok: false, status: 404, error: "not_found" };

  const isSelf = target.email.toLowerCase() === viewerEmail.toLowerCase();
  if (!isSelf && !(await canSee(viewerEmail, target.email))) {
    return { ok: false, status: 403, error: "not_friends" };
  }
  if (!isSelf && target.shareJournalWithFriends === false) {
    return { ok: false, status: 403, error: "sharing_disabled" };
  }
  return { ok: true, viewerEmail, target, isSelf };
}

export async function authorizeFriendMedia(
  request: Request,
  handle: string | null,
  mediaKind: "image" | "video",
  mediaId: string,
): Promise<
  | { ok: true; accessToken: string; folders: EdgeBookFolders }
  | { ok: false; status: number; error: string }
> {
  const resolved = await resolveFriendTargetByHandle(request, handle);
  if (!resolved.ok) return resolved;

  const doc = await readFriendJournalDoc(resolved.target);
  const entries = doc?.entries ?? [];
  const allowed = entries.some((e) =>
    mediaKind === "image"
      ? e.images?.some((im) => im.id === mediaId) || e.compareImage?.id === mediaId
      : e.videos?.some((v) => v.id === mediaId),
  );
  if (!allowed) return { ok: false, status: 404, error: "not_found" };

  const access = await resolveDriveAccessForAccount(resolved.target);
  if (!access) return { ok: false, status: 404, error: "drive_unavailable" };
  return { ok: true, ...access };
}

export { getAccount };
