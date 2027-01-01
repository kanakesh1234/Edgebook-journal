/* SERVER-ONLY module — import exclusively from route handlers (src/app/api/**). Never import from client components. */
import {
  deleteFile,
  driveFetch,
  ensureFolder,
  findFolder,
  getFile,
  putFile,
  readJournalDoc,
  writeJournalDoc,
  type EdgeBookFolders,
} from "./drive";

export const BACKUPS_FOLDER = "backups";
export const MAX_DAILY_BACKUPS = 7;
export const DAILY_BACKUP_NAME_RE = /^journal-backup-(\d{4}-\d{2}-\d{2})\.json$/;
const PRE_RESTORE_NAME_RE = /^journal-pre-restore-[\w-]+\.json$/;

export interface DriveBackupEntry {
  id: string;
  name: string;
  date: string;
  modifiedTime: string | null;
  size: number | null;
}

export interface ValidatedBackupPayload {
  entries: unknown[];
  settings: Record<string, unknown>;
  dayLogs?: unknown[];
  plans?: unknown[];
  storedAt?: number;
  version?: number;
  [key: string]: unknown;
}

/** UTC YYYY-MM-DD key for daily backup rotation. */
export function backupDateKey(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function backupFileName(dateKey: string): string {
  return `journal-backup-${dateKey}.json`;
}

export function isAllowedBackupFileName(name: string): boolean {
  return DAILY_BACKUP_NAME_RE.test(name) || PRE_RESTORE_NAME_RE.test(name);
}

/** Sort backups newest-first and return those exceeding the retention window. */
export function selectExpiredBackups(
  backups: DriveBackupEntry[],
  keepCount: number = MAX_DAILY_BACKUPS,
): DriveBackupEntry[] {
  const dailyOnly = backups.filter((b) => DAILY_BACKUP_NAME_RE.test(b.name));
  const sorted = [...dailyOnly].sort((a, b) => b.date.localeCompare(a.date));
  return sorted.slice(Math.max(1, keepCount));
}

/** Strict runtime check so a corrupt or truncated backup can never overwrite journal.json. */
export function validateBackupPayload(
  raw: unknown,
): { ok: true; payload: ValidatedBackupPayload } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Backup payload must be a JSON object." };
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.entries)) {
    return { ok: false, error: "Backup payload is missing an entries array." };
  }
  if (!obj.settings || typeof obj.settings !== "object" || Array.isArray(obj.settings)) {
    return { ok: false, error: "Backup payload is missing a valid settings object." };
  }
  if (obj.dayLogs != null && !Array.isArray(obj.dayLogs)) {
    return { ok: false, error: "Backup payload has invalid dayLogs." };
  }
  if (obj.plans != null && !Array.isArray(obj.plans)) {
    return { ok: false, error: "Backup payload has invalid plans." };
  }
  return { ok: true, payload: obj as ValidatedBackupPayload };
}

export interface ConcurrencyCheckInput {
  existing: { storedAt?: number; entries?: unknown[] } | null;
  incoming: { entries?: unknown[] };
  expectedStoredAt: number | null;
  forceOverwrite?: boolean;
}

export type ConcurrencyCheckResult =
  | { ok: true }
  | {
      ok: false;
      reason: "journal_conflict" | "empty_overwrite_blocked";
      currentStoredAt: number | null;
      message: string;
    };

/**
 * Optimistic concurrency guard for PUT /api/drive/data.
 * - Rejects stale writes when `x-expected-stored-at` does not match the current Drive `storedAt`.
 * - Rejects accidental empty-tab wipes of a non-empty journal when no expected version is provided.
 */
export function checkJournalConcurrency(input: ConcurrencyCheckInput): ConcurrencyCheckResult {
  const { existing, incoming, expectedStoredAt, forceOverwrite } = input;
  if (!existing) return { ok: true };

  const currentStoredAt =
    typeof existing.storedAt === "number" && Number.isFinite(existing.storedAt)
      ? existing.storedAt
      : null;

  if (!forceOverwrite && expectedStoredAt !== null && currentStoredAt !== null && currentStoredAt !== expectedStoredAt) {
    return {
      ok: false,
      reason: "journal_conflict",
      currentStoredAt,
      message: "Journal was updated by another session. Merge the latest Drive copy and retry.",
    };
  }

  const existingCount = Array.isArray(existing.entries) ? existing.entries.length : 0;
  const incomingCount = Array.isArray(incoming.entries) ? incoming.entries.length : 0;
  if (!forceOverwrite && expectedStoredAt === null && existingCount > 0 && incomingCount === 0) {
    return {
      ok: false,
      reason: "empty_overwrite_blocked",
      currentStoredAt,
      message: "Refusing to overwrite a non-empty journal with an empty payload without a matching version.",
    };
  }

  return { ok: true };
}

/** List daily backup files in EdgeBook/backups, newest first. */
export async function listDailyDriveBackups(
  accessToken: string,
  folders: EdgeBookFolders,
  fetchImpl?: typeof fetch,
): Promise<DriveBackupEntry[]> {
  const backupFolderId = await findFolder(accessToken, BACKUPS_FOLDER, folders.root, fetchImpl);
  if (!backupFolderId) return [];

  const clauses = ["trashed = false", `'${backupFolderId}' in parents`];
  const res = await driveFetch(
    accessToken,
    `/files?q=${encodeURIComponent(clauses.join(" and "))}&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime,size)&pageSize=50`,
    undefined,
    fetchImpl,
  );
  if (!res.ok) return [];

  const json = (await res.json()) as {
    files?: Array<{ id?: string; name?: string; modifiedTime?: string; size?: string }>;
  };

  const entries: DriveBackupEntry[] = [];
  for (const f of json.files ?? []) {
    if (!f.id || !f.name) continue;
    const match = DAILY_BACKUP_NAME_RE.exec(f.name);
    if (!match) continue;
    entries.push({
      id: f.id,
      name: f.name,
      date: match[1]!,
      modifiedTime: f.modifiedTime ?? null,
      size: f.size != null && Number.isFinite(Number(f.size)) ? Number(f.size) : null,
    });
  }

  return entries.sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * Create today's rolling daily backup in EdgeBook/backups/journal-backup-YYYY-MM-DD.json
 * if it does not already exist (or when `force: true`), and prune backups older than 7 days.
 */
export async function ensureDailyDriveBackup(
  accessToken: string,
  folders: EdgeBookFolders,
  payload: unknown,
  opts?: { force?: boolean; nowMs?: number; keepCount?: number; fetchImpl?: typeof fetch },
): Promise<{ created: boolean; fileName: string; pruned: number }> {
  const valid = validateBackupPayload(payload);
  if (!valid.ok) {
    throw new Error(valid.error);
  }

  const nowMs = opts?.nowMs ?? Date.now();
  const dateKey = backupDateKey(nowMs);
  const fileName = backupFileName(dateKey);
  const fetchImpl = opts?.fetchImpl;

  const backupFolderId = await ensureFolder(accessToken, BACKUPS_FOLDER, folders.root, fetchImpl);
  const existing = await listDailyDriveBackups(accessToken, folders, fetchImpl);

  if (!opts?.force && existing.some((b) => b.name === fileName)) {
    return { created: false, fileName, pruned: 0 };
  }

  const body = Buffer.from(JSON.stringify(valid.payload, null, 2), "utf8");
  await putFile(accessToken, backupFolderId, fileName, body, "application/json", fetchImpl);

  // Re-list (or include the new entry) and prune older than keepCount
  const afterList = existing.some((b) => b.name === fileName)
    ? existing
    : [{ id: "new", name: fileName, date: dateKey, modifiedTime: new Date(nowMs).toISOString(), size: body.byteLength }, ...existing];
  const expired = selectExpiredBackups(afterList, opts?.keepCount ?? MAX_DAILY_BACKUPS);

  let pruned = 0;
  for (const old of expired) {
    try {
      await deleteFile(accessToken, backupFolderId, old.name, fetchImpl);
      pruned += 1;
    } catch {
      /* best-effort prune; do not fail backup creation */
    }
  }

  return { created: true, fileName, pruned };
}

/** Read and validate a specific backup file from EdgeBook/backups. */
export async function readDailyDriveBackup(
  accessToken: string,
  folders: EdgeBookFolders,
  fileName: string,
  fetchImpl?: typeof fetch,
): Promise<ValidatedBackupPayload | null> {
  if (!isAllowedBackupFileName(fileName)) {
    throw new Error("Invalid backup file name.");
  }
  const backupFolderId = await findFolder(accessToken, BACKUPS_FOLDER, folders.root, fetchImpl);
  if (!backupFolderId) return null;

  const blob = await getFile(accessToken, backupFolderId, fileName, fetchImpl);
  if (!blob) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(await blob.text());
  } catch {
    throw new Error(`Backup ${fileName} is not valid JSON.`);
  }
  const checked = validateBackupPayload(parsed);
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  return checked.payload;
}

/**
 * Restore a validated daily backup into EdgeBook/journals/journal.json.
 * Takes a pre-restore safety snapshot of the current journal first and confirms read-back.
 */
export async function restoreDailyDriveBackup(
  accessToken: string,
  folders: EdgeBookFolders,
  fileName: string,
  opts?: { nowMs?: number; fetchImpl?: typeof fetch },
): Promise<{
  ok: true;
  fileName: string;
  restoredStoredAt: number;
  tradeCount: number;
  safetySnapshotName: string | null;
}> {
  const fetchImpl = opts?.fetchImpl;
  const nowMs = opts?.nowMs ?? Date.now();
  const backup = await readDailyDriveBackup(accessToken, folders, fileName, fetchImpl);
  if (!backup) {
    throw new Error(`Backup "${fileName}" was not found.`);
  }

  const current = (await readJournalDoc(accessToken, folders, fetchImpl)) as
    | { storedAt?: number; entries?: unknown[] }
    | null;

  let safetySnapshotName: string | null = null;
  if (current) {
    const backupFolderId = await ensureFolder(accessToken, BACKUPS_FOLDER, folders.root, fetchImpl);
    const stamp = new Date(nowMs).toISOString().replace(/[:.]/g, "-").slice(0, 19);
    safetySnapshotName = `journal-pre-restore-${stamp}.json`;
    await putFile(
      accessToken,
      backupFolderId,
      safetySnapshotName,
      Buffer.from(JSON.stringify(current, null, 2), "utf8"),
      "application/json",
      fetchImpl,
    );
  }

  const prevStoredAt = typeof current?.storedAt === "number" && Number.isFinite(current.storedAt) ? current.storedAt : 0;
  const restoredStoredAt = Math.max(nowMs, prevStoredAt + 1);
  const restoredPayload: ValidatedBackupPayload = {
    ...backup,
    storedAt: restoredStoredAt,
    restoredFromBackup: fileName,
    restoredAt: restoredStoredAt,
  };

  await writeJournalDoc(accessToken, folders, restoredPayload, fetchImpl);

  const readBack = (await readJournalDoc(accessToken, folders, fetchImpl)) as { storedAt?: number } | null;
  if (!readBack || readBack.storedAt !== restoredStoredAt) {
    throw new Error("Drive accepted restore write but read-back did not confirm it.");
  }

  return {
    ok: true,
    fileName,
    restoredStoredAt,
    tradeCount: restoredPayload.entries.length,
    safetySnapshotName,
  };
}
