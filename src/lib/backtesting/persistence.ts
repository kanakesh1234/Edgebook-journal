/* ------------------------------------------------------------------ */
/*  Backtesting session persistence                                     */
/*                                                                      */
/*  Two layers:                                                         */
/*   1. IndexedDB (edgebook-backtesting) — instant, offline, and the    */
/*      only copy a guest has. Kept separate from the journal payload   */
/*      so big sessions never slow the journal down.                    */
/*   2. Google Drive (EdgeBook/journals/backtests.json) — the SAME      */
/*      Drive the journal already uses, so sessions follow the trader   */
/*      to another browser/device and survive "clear site data".        */
/*      Reached through /api/drive/backtests; a guest (401) simply      */
/*      stays local.                                                    */
/*                                                                      */
/*  JOURNAL REPLAYS ARE EPHEMERAL. A session opened with "Replay this   */
/*  trade" (config.replayTrade) is scaffolding for watching ONE         */
/*  journal trade. It is never uploaded, never listed, and is deleted   */
/*  as soon as the trader leaves it (see discardReplaySession) — any    */
/*  leftover is swept by purgeReplaySessions().                         */
/* ------------------------------------------------------------------ */

import type { ChartLayoutId, ChartPaneConfig } from './layouts';
import type { BacktestSessionSummary, BacktestConfig, BacktestStatus, ChartSettings, DrawingLineStyle, DrawingObject, DrawingToolType, PersistedFundedState, PriceAlert } from './types';
import { shortZoneCode } from './time-window';
import type { SimOrder, SimPosition, SimTrade } from './engine/order-engine';
import type { AccountState } from './engine/account-tracker';
import { advanceAllRequestsByTimestamp } from './payout-simulator/lifecycle';
import { getDeductedGross, loadSessionRequests } from './payout-simulator/storage';

export type DrawingToolStyles = Partial<
  Record<DrawingToolType, { color?: string; lineWidth?: number; lineStyle?: DrawingLineStyle; fillOpacity?: number; fontSize?: number }>
>;

/** Full persisted session data. */
export interface PersistedSession {
  id: string;
  config: BacktestConfig;
  status: BacktestStatus;
  clockPosition: number; // UTC epoch seconds
  /** Furthest candle timestamp (UTC epoch seconds) ever revealed in this session — prevents rewind-and-trade hindsight. */
  maxSeenTime?: number;
  /** Number of blocked order attempts while rewound past maxSeenTime. */
  rewindBlockedAttempts?: number;
  activeInstrument: string;
  trades: SimTrade[];
  openPositions?: SimPosition[];
  pendingOrders?: SimOrder[];
  accountState: AccountState;
  /** Funded stage progression & withdrawal ledger (optional — older sessions omit this). */
  fundedStage?: PersistedFundedState;
  chartSettings: ChartSettings;
  drawings: Record<string, DrawingObject[]>; // per instrument
  toolStyles?: DrawingToolStyles;
  /** Price alerts (optional — older sessions don't have them). */
  alerts?: PriceAlert[];
  timeframe: string;
  playbackSpeed: number;
  /** Multi-chart layout & per-pane settings (optional — older sessions default to single chart). */
  layout?: ChartLayoutId;
  activePaneId?: string;
  panes?: ChartPaneConfig[];
  createdAt: number;
  updatedAt: number;
}

const DB_NAME = 'edgebook-backtesting';
const STORE_NAME = 'sessions';
const DB_VERSION = 1;

/* ------------------------------ helpers ------------------------------ */

/** A session created by "Replay this trade" / "Open day" in the journal. */
export function isJournalReplay(s: { config?: { replayTrade?: unknown; journalReplay?: boolean } | null } | null | undefined): boolean {
  return Boolean(s?.config?.journalReplay || s?.config?.replayTrade);
}

/** Replay ids that were discarded in this tab — a late auto-save must never bring them back. */
const discarded = new Set<string>();

let cachedDbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (cachedDbPromise) return cachedDbPromise;
  cachedDbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        cachedDbPromise = null;
      };
      db.onclose = () => {
        cachedDbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      cachedDbPromise = null;
      reject(req.error);
    };
  });
  return cachedDbPromise;
}

function idbPut(session: PersistedSession): Promise<void> {
  return openDb().then((db) => new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const req = tx.objectStore(STORE_NAME).put(session);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  }));
}

function idbGet(id: string): Promise<PersistedSession | null> {
  return openDb().then((db) => new Promise<PersistedSession | null>((resolve, reject) => {
    const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
    req.onsuccess = () => resolve((req.result as PersistedSession | undefined) ?? null);
    req.onerror = () => reject(req.error);
  }));
}

function idbAll(): Promise<PersistedSession[]> {
  return openDb().then((db) => new Promise<PersistedSession[]>((resolve, reject) => {
    const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve((req.result ?? []) as PersistedSession[]);
    req.onerror = () => reject(req.error);
  }));
}

function idbDelete(id: string): Promise<void> {
  return openDb().then((db) => new Promise<void>((resolve, reject) => {
    const req = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  }));
}

/* ------------------------------ cloud queue ------------------------------ */

const DIRTY_KEY = 'edgebook:bt-dirty';   // ids with local changes not yet confirmed in Drive
const DELETE_KEY = 'edgebook:bt-deleted'; // ids deleted locally, deletion not yet confirmed in Drive
const PUSH_DELAY_MS = 1500;
const CLOUD_TIMEOUT_MS = 20_000;

function readSet(key: string): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(key) || '[]') as string[]); } catch { return new Set(); }
}
function writeSet(key: string, s: Set<string>) {
  try { localStorage.setItem(key, JSON.stringify([...s])); } catch { /* storage full / private mode */ }
}

async function cloudFetch(init?: RequestInit): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), CLOUD_TIMEOUT_MS);
  try { return await fetch('/api/drive/backtests', { cache: 'no-store', ...init, signal: ctrl.signal }); }
  finally { clearTimeout(t); }
}

let pushTimer: ReturnType<typeof setTimeout> | null = null;
let pushing = false;
const saveQueues = new Map<string, Promise<void>>();

export interface BacktestSyncError {
  message: string;
  at: number;
}

let lastSyncError: BacktestSyncError | null = null;
const syncErrorListeners = new Set<(err: BacktestSyncError | null) => void>();

function setSyncError(err: BacktestSyncError | null) {
  lastSyncError = err;
  for (const fn of syncErrorListeners) {
    try { fn(err); } catch { /* ignore listener error */ }
  }
}

export function reportBacktestSyncError(message: string): void {
  setSyncError({ message, at: Date.now() });
}

export function getBacktestSyncError(): BacktestSyncError | null {
  return lastSyncError;
}

export function clearBacktestSyncError(): void {
  setSyncError(null);
}

export function subscribeBacktestSyncError(fn: (err: BacktestSyncError | null) => void): () => void {
  syncErrorListeners.add(fn);
  fn(lastSyncError);
  return () => { syncErrorListeners.delete(fn); };
}

export async function retryBacktestCloudSync(): Promise<boolean> {
  clearBacktestSyncError();
  return flushBacktestsToCloud();
}

/** Wait for any in-flight local IndexedDB writes (~5ms) before reading back. */
export async function awaitPendingLocalSaves(): Promise<void> {
  if (saveQueues.size === 0) return;
  await Promise.allSettled([...saveQueues.values()]);
}

/** Strip temporary drawings (e.g., measure tool) before persisting. */
export function sanitizeDrawingsForSave(
  drawings: Record<string, DrawingObject[]> | undefined,
): Record<string, DrawingObject[]> {
  if (!drawings) return {};
  const out: Record<string, DrawingObject[]> = {};
  for (const [sym, list] of Object.entries(drawings)) {
    if (!Array.isArray(list)) continue;
    out[sym] = list.filter((d) => d && !d.temp);
  }
  return out;
}

/** Send every pending change to Drive. Safe to call any time; failures stay queued for next time. */
export async function flushBacktestsToCloud(opts?: { keepalive?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined' || pushing) return false;
  await awaitPendingLocalSaves();
  const dirty = readSet(DIRTY_KEY);
  const deletes = readSet(DELETE_KEY);
  if (dirty.size === 0 && deletes.size === 0) {
    if (lastSyncError) setSyncError(null);
    return true;
  }
  pushing = true;
  try {
    const upserts: PersistedSession[] = [];
    const uploadedVersions = new Map<string, number>();
    for (const id of dirty) {
      const s = await idbGet(id);
      if (s && !isJournalReplay(s)) {
        upserts.push(s);
        uploadedVersions.set(id, s.updatedAt);
      }
    }
    const deletedIds = [...deletes];
    const res = await cloudFetch({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ upserts, deletes: deletedIds }),
      ...(opts?.keepalive ? { keepalive: true } : {}),
    });
    if (res.status === 401) return false; // guest / Drive not connected — stay local, keep the queue
    if (!res.ok) {
      setSyncError({
        message: 'Could not sync your latest session to cloud. Your trades and replay position are safely stored on this device.',
        at: Date.now(),
      });
      return false;
    }

    // Only clear IDs that were uploaded/deleted at their current version — preserve edits made mid-flight.
    const nextDirty = readSet(DIRTY_KEY);
    for (const [id, ver] of uploadedVersions) {
      const latest = await idbGet(id).catch(() => null);
      if (!latest || latest.updatedAt <= ver) nextDirty.delete(id);
    }
    const nextDeletes = readSet(DELETE_KEY);
    for (const id of deletedIds) nextDeletes.delete(id);
    writeSet(DIRTY_KEY, nextDirty);
    writeSet(DELETE_KEY, nextDeletes);
    setSyncError(null);
    if (nextDirty.size > 0 || nextDeletes.size > 0) schedulePush();
    return true;
  } catch {
    setSyncError({
      message: 'Could not sync your latest session to cloud. Your trades and replay position are safely stored on this device.',
      at: Date.now(),
    });
    return false;
  } finally {
    pushing = false;
  }
}

function schedulePush() {
  if (typeof window === 'undefined') return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => { pushTimer = null; void flushBacktestsToCloud(); }, PUSH_DELAY_MS);
}

const CLOUD_SYNC_COOLDOWN_MS = 15_000;
let cloudSyncInFlight: Promise<boolean> | null = null;
let lastCloudSyncAt = 0;

/**
 * Pull Drive's copy and merge it into IndexedDB (newest `updatedAt` wins, Drive deletions are honoured),
 * then upload anything that only exists locally (this is how sessions made before this fix reach Drive).
 * Deduplicates overlapping calls and throttles bursts so focus/tab events never jam clicks.
 * Resolves true when the local list changed.
 */
export function syncBacktestsWithCloud(opts?: { force?: boolean }): Promise<boolean> {
  if (typeof window === 'undefined') return Promise.resolve(false);
  if (cloudSyncInFlight) return cloudSyncInFlight;
  if (!opts?.force && lastCloudSyncAt > 0 && Date.now() - lastCloudSyncAt < CLOUD_SYNC_COOLDOWN_MS) {
    return Promise.resolve(false);
  }
  cloudSyncInFlight = (async () => {
    try {
      const res = await cloudFetch();
      if (!res.ok) return false; // 401 (guest) / 5xx — local only
      lastCloudSyncAt = Date.now();
      const data = (await res.json()) as { sessions?: PersistedSession[]; deleted?: Record<string, number> };
      const cloud = (data.sessions ?? []).filter((s) => s && s.id && s.config && !isJournalReplay(s));
      const tomb = data.deleted ?? {};
      const pendingDeletes = readSet(DELETE_KEY);
      const dirty = readSet(DIRTY_KEY);

      const local = await idbAll();
      const localById = new Map(local.map((s) => [s.id, s]));
      let changed = false;

      // Drive → local
      for (const c of cloud) {
        if (pendingDeletes.has(c.id)) continue; // we are deleting it; don't resurrect
        const l = localById.get(c.id);
        if (!l || (c.updatedAt ?? 0) > (l.updatedAt ?? 0)) {
          await idbPut(c);
          dirty.delete(c.id);
          changed = true;
        }
      }
      // Deleted on another device
      for (const [id, ts] of Object.entries(tomb)) {
        const l = localById.get(id);
        if (l && !dirty.has(id) && (l.updatedAt ?? 0) <= ts + 60_000) { await idbDelete(id); changed = true; }
      }
      // Strip any legacy journal replays that ever reached Drive before journalReplay flag existed
      for (const s of data.sessions ?? []) {
        if (s?.id && isJournalReplay(s)) pendingDeletes.add(s.id);
      }
      // local → Drive (never-uploaded sessions, or newer local edits)
      const cloudById = new Map(cloud.map((s) => [s.id, s]));
      for (const l of local) {
        if (isJournalReplay(l)) { void idbDelete(l.id).catch(() => undefined); continue; }
        if (pendingDeletes.has(l.id) || (tomb[l.id] != null && (tomb[l.id] ?? 0) + 60_000 >= (l.updatedAt ?? 0))) continue;
        const c = cloudById.get(l.id);
        if (!c || (l.updatedAt ?? 0) > (c.updatedAt ?? 0)) dirty.add(l.id);
      }
      writeSet(DIRTY_KEY, dirty);
      writeSet(DELETE_KEY, pendingDeletes);
      if (dirty.size || pendingDeletes.size) void flushBacktestsToCloud();
      return changed;
    } catch {
      return false;
    } finally {
      cloudSyncInFlight = null;
    }
  })();
  return cloudSyncInFlight;
}


/** Fetch ONE session from Drive (another device opened a link to a session this browser hasn't synced yet). */
async function fetchSessionFromCloud(id: string): Promise<PersistedSession | null> {
  try {
    const res = await cloudFetch();
    if (!res.ok) return null;
    const data = (await res.json()) as { sessions?: PersistedSession[] };
    const hit = (data.sessions ?? []).find((s) => s.id === id) ?? null;
    if (hit) await idbPut(hit);
    return hit;
  } catch { return null; }
}

/* ------------------------------ public API ------------------------------ */

export async function saveBacktestSession(session: PersistedSession): Promise<void> {
  if (isJournalReplay(session) || typeof indexedDB === 'undefined') return; // journal replays and Node/SSR are never persisted locally
  const prevQueue = saveQueues.get(session.id) ?? Promise.resolve();
  const next = prevQueue.catch(() => undefined).then(async () => {
    // The store stamps createdAt = now on every save; keep the original so "created" never drifts.
    const prev = await idbGet(session.id).catch(() => null);
    const updatedAt = Math.max(Date.now(), (prev?.updatedAt ?? 0) + 1);
    const stamped: PersistedSession = {
      ...session,
      drawings: sanitizeDrawingsForSave(session.drawings),
      createdAt: prev?.createdAt ?? session.createdAt,
      updatedAt,
    };
    await idbPut(stamped);
    const dirty = readSet(DIRTY_KEY);
    dirty.add(stamped.id);
    writeSet(DIRTY_KEY, dirty);
    schedulePush();
  });
  saveQueues.set(session.id, next);
  try {
    await next;
  } finally {
    if (saveQueues.get(session.id) === next) saveQueues.delete(session.id);
  }
}

export async function loadBacktestSession(id: string): Promise<PersistedSession | null> {
  if (discarded.has(id) || readSet(DELETE_KEY).has(id)) return null;
  await awaitPendingLocalSaves();
  const local = await idbGet(id);
  if (local) {
    if (isJournalReplay(local)) { void idbDelete(id).catch(() => undefined); return null; }
    return local;
  }
  const cloud = await fetchSessionFromCloud(id);
  if (cloud && isJournalReplay(cloud)) return null;
  return cloud;
}

/** Local sessions, newest first. Journal replays are never returned (and are cleaned out on the way). */
export async function listBacktestSessions(): Promise<PersistedSession[]> {
  await awaitPendingLocalSaves();
  const all = await idbAll();
  const keep: PersistedSession[] = [];
  for (const s of all) {
    if (isJournalReplay(s)) { discarded.add(s.id); void idbDelete(s.id).catch(() => undefined); continue; }
    keep.push(s);
  }
  keep.sort((a, b) => b.updatedAt - a.updatedAt);
  return keep;
}

export async function deleteBacktestSession(id: string): Promise<void> {
  await deleteBacktestSessions([id]);
}

export async function deleteBacktestSessions(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const dirty = readSet(DIRTY_KEY);
  const del = readSet(DELETE_KEY);
  for (const id of ids) {
    const existing = await idbGet(id).catch(() => null);
    if (isJournalReplay(existing)) discarded.add(id);
    await idbDelete(id);
    dirty.delete(id);
    del.add(id);
  }
  writeSet(DIRTY_KEY, dirty);
  writeSet(DELETE_KEY, del);
  // Flush deletions to Google Drive immediately so closing/reloading never leaves a trace.
  if (pushTimer) { clearTimeout(pushTimer); pushTimer = null; }
  await flushBacktestsToCloud();
}

/** The trader left a journal replay: it has done its job. */
export async function discardReplaySession(id: string | null | undefined): Promise<void> {
  if (!id) return;
  discarded.add(id);
  try { await idbDelete(id); } catch { /* best effort — the next sweep removes it */ }
}

/** Sweep every leftover journal replay (browser closed mid-replay, back button, crash). Returns how many were removed. */
export async function purgeReplaySessions(exceptId?: string | null): Promise<number> {
  try {
    const all = await idbAll();
    let n = 0;
    for (const s of all) {
      if (!isJournalReplay(s) || s.id === exceptId) continue;
      discarded.add(s.id);
      await idbDelete(s.id);
      n++;
    }
    return n;
  } catch { return 0; }
}

/** Convert a persisted session to a summary for the session list. */
export function sessionToSummary(session: PersistedSession): BacktestSessionSummary {
  const acc = session.accountState;
  const prop = session.config.propRules;
  const challengeOutcome =
    session.status === 'passed'
      ? 'passed'
      : session.status === 'failed' || session.status === 'breached'
        ? 'failed'
        : null;
  const mergedRequests = loadSessionRequests(session.id, session.fundedStage?.payoutRequests);
  const effectiveRequests = advanceAllRequestsByTimestamp(mergedRequests, Date.now()).requests;
  const simDeductedGross = getDeductedGross(effectiveRequests);
  const simPaidNet = effectiveRequests
    .filter((r) => r.outcome === 'paid')
    .reduce((s, r) => s + r.traderNetUsd, 0);
  const simActiveOrPaidCount = effectiveRequests.filter(
    (r) => r.outcome === 'paid' || r.outcome === 'active',
  ).length;
  const formalPayoutsGross =
    session.fundedStage?.payouts?.reduce((s, p) => s + p.grossAmount, 0) ?? 0;
  const alreadyDeductedSimGross = Math.max(
    0,
    Math.round(((acc.totalWithdrawnGross ?? 0) - formalPayoutsGross) * 100) / 100,
  );
  const unappliedSimGross = Math.max(
    0,
    Math.round((simDeductedGross - alreadyDeductedSimGross) * 100) / 100,
  );
  const endingBalance = Math.round((acc.balance - unappliedSimGross) * 100) / 100;
  const netPnl = Math.round((acc.netPnl - unappliedSimGross) * 100) / 100;
  return {
    id: session.id,
    sessionName: session.config.sessionName || 'Untitled Session',
    strategyId: session.config.strategyId ?? null,
    strategyName: session.config.strategyName ?? null,
    firmId: prop?.firmId ?? null,
    firmName: prop?.firmName ?? null,
    planName: prop?.planName ?? null,
    sizeLabel: prop?.sizeLabel ?? null,
    failureReason: acc.breachInfo?.reason ?? null,
    challengeOutcome,
    instruments: session.config.instruments || [session.config.instrumentSymbol],
    dateRange: {
      start: session.config.periodStartUtc,
      end: session.config.periodEndUtc,
    },
    sessionWindow: session.config.dailyWindow && !session.config.dailyWindow.fullDay
      ? {
          startTime: session.config.dailyWindow.startTime,
          endTime: session.config.dailyWindow.endTime,
          timeZone: session.config.dailyWindow.timeZone,
          fullDay: false,
        }
      : {
          startTime: session.config.customSession?.startTime || '09:30',
          endTime: session.config.customSession?.endTime || '16:00',
          timeZone: session.config.customSession?.timezone || 'America/New_York',
          fullDay: !session.config.dailyWindow ? true : Boolean(session.config.dailyWindow.fullDay),
        },
    windowLabel: session.config.dailyWindow
      ? session.config.dailyWindow.fullDay
        ? 'Full day'
        : `${session.config.dailyWindow.startTime}–${session.config.dailyWindow.endTime} ${shortZoneCode(session.config.dailyWindow.timeZone || 'America/New_York')}`
      : session.config.customSession
        ? `${session.config.customSession.startTime}–${session.config.customSession.endTime} ${shortZoneCode(session.config.customSession.timezone || 'America/New_York')}`
        : 'Full day',
    windowPresetId: session.config.dailyWindow?.presetId ?? 'full_day',
    startingBalance: acc.startingBalance,
    endingBalance,
    netPnl,
    winRate: acc.winRate,
    totalTrades: acc.totalTrades,
    profitFactor: acc.profitFactor,
    maxDrawdown: acc.maxDrawdown,
    maxDailyLoss: 0, // TODO: compute from daily records
    accountType: session.config.accountType,
    status: session.status,
    stage: session.fundedStage?.promoted || acc.stage === 'funded' ? 'funded' : 'evaluation',
    payoutCount:
      (session.fundedStage?.payouts?.length ?? acc.payouts?.length ?? 0) +
      simActiveOrPaidCount,
    totalWithdrawnNet: Math.round(
      ((acc.totalWithdrawnNet ?? (session.fundedStage?.payouts?.reduce((s, p) => s + p.netPayout, 0) ?? 0)) +
        simPaidNet) *
        100,
    ) / 100,
    timeframe: session.config.timeframe,
    lastModified: session.updatedAt,
    createdAt: session.createdAt,
  };
}
