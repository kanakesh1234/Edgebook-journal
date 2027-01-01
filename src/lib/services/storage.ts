import { get, set, del } from "idb-keyval";
import type {
  EntryImage,
  EntryVideo,
  JournalEntry,
  JournalSettings,
  NoTradeLog,
  PlanRuleState,
  SetupQuality,
  StopAdjustment,
  TradeDirection,
  TradePlan,
} from "../types";
import { VIDEO_CHUNK_BYTES } from "../videos";
import { hasDailyBiasContent, type DailyBiasAnalysis } from "../daily-bias";
import type { DailyNoteRecord } from "../daily-note";
import { mergeMacroCalendarEvents, type MacroCalendarStore } from "../macro-news";

/* ------------------------------------------------------------------ */
/*  Persistence layer (Offline-First + Google Drive Auto-Sync)         */
/*                                                                      */
/*  Every write is saved immediately to browser storage (IndexedDB +    */
/*  localStorage mirror) before syncing to Google Drive. If internet    */
/*  drops while planning or logging a trade, all text and chart blobs   */
/*  stay safe in the browser cache and auto-sync when back online.      */
/* ------------------------------------------------------------------ */

export interface JournalPayload {
  entries: JournalEntry[];
  settings: JournalSettings;
  /** Discipline records for days without trades. Optional for v1 payloads. */
  dayLogs?: NoTradeLog[];
  /** Pre-trade plans. Optional for backward compatibility. */
  plans?: TradePlan[];
  /** Daily plans keyed by NY trading date (YYYY-MM-DD) for same-day carry-forward. */
  dailyPlans?: Record<string, TradePlan>;
  /** Daily notes keyed by NY trading date (YYYY-MM-DD). */
  dailyNotes?: Record<string, DailyNoteRecord>;
  /** Persisted automatic macro economic calendar cache (historical + upcoming). */
  macroCalendar?: MacroCalendarStore;
  /** Payload schema version. v1 payloads simply omit it. */
  version?: number;
  exportedAt?: number;
  /** Server write marker, returned by Drive so a local recovery copy can be compared safely. */
  storedAt?: number;
  /** Tombstones for deleted entries (entryId -> deletedAt ms) so stale syncs never resurrect them. */
  deletedEntryIds?: Record<string, number>;
  /** Tombstones for deleted pre-trade plans (planId -> deletedAt ms). */
  deletedPlanIds?: Record<string, number>;
  /** Tombstones for deleted no-trade day logs (YYYY-MM-DD -> deletedAt ms). */
  deletedDayLogs?: Record<string, number>;
  /** Tombstones for deleted playbook setups (setupId -> deletedAt ms). */
  deletedSetupIds?: Record<string, number>;
  /** Tombstones for deleted challenges (challengeId -> deletedAt ms). */
  deletedChallengeIds?: Record<string, number>;
}

export interface DataStore {
  readonly kind: "local" | "cloud";
  loadJournal(userId: string, opts?: { skipPrefetch?: boolean; bypassPendingShortcut?: boolean }): Promise<JournalPayload | null>;
  saveJournal(userId: string, payload: JournalPayload): Promise<void>;
  putImage(imageId: string, blob: Blob): Promise<void>;
  getImage(imageId: string): Promise<Blob | undefined>;
  deleteImage(imageId: string): Promise<void>;
  putVideo(videoId: string, blob: Blob): Promise<void>;
  getVideo(videoId: string): Promise<Blob | undefined>;
  deleteVideo(videoId: string): Promise<void>;
  /** Best-effort total bytes used by this app (for storage meters). */
  estimateUsage(): Promise<number | null>;
}

/* ------------------------------ IndexedDB ------------------------------ */

const journalKey = (userId: string) => `journal:${userId}`;
const imageKey = (imageId: string) => `img:${imageId}`;
const videoKey = (videoId: string) => `vid:${videoId}`;
const pendingImagesKey = "edgebook:pending-drive-images";
const pendingVideosKey = "edgebook:pending-drive-videos";
const pendingDeletesKey = "edgebook:pending-drive-deletes";

export class IdbDataStore implements DataStore {
  readonly kind = "local" as const;

  async loadJournal(userId: string): Promise<JournalPayload | null> {
    const data = (await get<JournalPayload>(journalKey(userId))) ?? null;
    if (data?.storedAt) setLastKnownStoredAt(data.storedAt);
    return data;
  }

  async saveJournal(userId: string, payload: JournalPayload): Promise<void> {
    setSyncPhase("saving");
    await set(journalKey(userId), payload);
    setSyncPhase("saved", { pendingCount: 0, lastSyncedAt: Date.now(), message: null });
  }

  async putImage(imageId: string, blob: Blob): Promise<void> {
    await set(imageKey(imageId), blob);
  }

  async getImage(imageId: string): Promise<Blob | undefined> {
    return await get<Blob>(imageKey(imageId));
  }

  async deleteImage(imageId: string): Promise<void> {
    await del(imageKey(imageId));
  }

  async putVideo(videoId: string, blob: Blob): Promise<void> {
    await set(videoKey(videoId), blob);
  }

  async getVideo(videoId: string): Promise<Blob | undefined> {
    return await get<Blob>(videoKey(videoId));
  }

  async deleteVideo(videoId: string): Promise<void> {
    await del(videoKey(videoId));
  }

  async estimateUsage(): Promise<number | null> {
    try {
      if (typeof navigator !== "undefined" && navigator.storage?.estimate) {
        const { usage } = await navigator.storage.estimate();
        return usage ?? null;
      }
    } catch {
      /* ignore */
    }
    return null;
  }
}

/* -------------------- Live Sync & Offline State -------------------- */

export type SyncConnectionState = "synced" | "syncing" | "offline-cached" | "failed";
export type SyncPhase = "saving" | "saved" | "syncing" | "synced" | "failed";

export interface SyncStatusInfo {
  phase: SyncPhase;
  message: string | null;
  pendingCount: number;
  lastSyncedAt: number | null;
}

const SYNC_CHANNEL_NAME = "edgebook:journal-sync";
let _syncState: SyncConnectionState =
  typeof navigator !== "undefined" && navigator.onLine === false ? "offline-cached" : "synced";
let _syncInfo: SyncStatusInfo = {
  phase: typeof navigator !== "undefined" && navigator.onLine === false ? "saved" : "synced",
  message: null,
  pendingCount: 0,
  lastSyncedAt: null,
};
const _syncListeners = new Set<() => void>();
const _syncInfoListeners = new Set<() => void>();
const _authRequiredListeners = new Set<() => void>();
let _authSessionRefreshHandler: (() => Promise<boolean>) | null = null;
const _uploadedImageIds = new Set<string>();
let _lastKnownStoredAt: number | null = null;
let _pendingImagesCount = 0;

function emitSyncListeners() {
  _syncListeners.forEach((fn) => fn());
  _syncInfoListeners.forEach((fn) => fn());
}

function setSyncState(next: SyncConnectionState) {
  if (_syncState === next) return;
  _syncState = next;
}

export function setSyncPhase(
  phase: SyncPhase,
  opts?: { message?: string | null; pendingCount?: number; lastSyncedAt?: number | null },
): void {
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;
  const conn: SyncConnectionState =
    phase === "syncing" || phase === "saving"
      ? "syncing"
      : phase === "failed"
        ? isOffline
          ? "offline-cached"
          : "failed"
        : phase === "saved"
          ? isOffline || (opts?.pendingCount ?? _pendingImagesCount) > 0
            ? "offline-cached"
            : "synced"
          : isOffline
            ? "offline-cached"
            : "synced";

  const nextInfo: SyncStatusInfo = {
    phase,
    message: opts && "message" in opts ? opts.message ?? null : phase === "synced" ? null : _syncInfo.message,
    pendingCount: opts?.pendingCount ?? _pendingImagesCount,
    lastSyncedAt: opts?.lastSyncedAt !== undefined ? opts.lastSyncedAt : _syncInfo.lastSyncedAt,
  };

  const stateChanged = _syncState !== conn;
  const infoChanged =
    _syncInfo.phase !== nextInfo.phase ||
    _syncInfo.message !== nextInfo.message ||
    _syncInfo.pendingCount !== nextInfo.pendingCount ||
    _syncInfo.lastSyncedAt !== nextInfo.lastSyncedAt;

  if (!stateChanged && !infoChanged) return;
  _syncState = conn;
  _syncInfo = nextInfo;
  emitSyncListeners();
}

export function getSyncState(): SyncConnectionState {
  return _syncState;
}

export function getSyncStatus(): SyncStatusInfo {
  return _syncInfo;
}

export function subscribeSyncState(fn: () => void): () => void {
  _syncListeners.add(fn);
  return () => {
    _syncListeners.delete(fn);
  };
}

export function subscribeSyncStatus(fn: () => void): () => void {
  _syncInfoListeners.add(fn);
  return () => {
    _syncInfoListeners.delete(fn);
  };
}

export function registerAuthRefreshHandler(handler: (() => Promise<boolean>) | null): void {
  _authSessionRefreshHandler = handler;
}

export function subscribeDriveAuthFailure(fn: () => void): () => void {
  _authRequiredListeners.add(fn);
  return () => {
    _authRequiredListeners.delete(fn);
  };
}

export function getLastKnownStoredAt(): number | null {
  return _lastKnownStoredAt;
}

export function setLastKnownStoredAt(storedAt: number | null | undefined): void {
  if (typeof storedAt === "number" && Number.isFinite(storedAt)) {
    _lastKnownStoredAt = storedAt;
  }
}

export function isCloudWriteActive(): boolean {
  return journalWriteQueue.isBusy();
}

export function notifyCrossContextSync(detail?: { storedAt?: number | null }): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(new CustomEvent("edgebook:local-journal-saved", { detail }));
  } catch {
    /* ignore */
  }
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
      ch.postMessage({ type: "journal-synced", storedAt: detail?.storedAt ?? _lastKnownStoredAt ?? Date.now() });
      ch.close();
    }
  } catch {
    /* ignore */
  }
}

const mergeTombstones = (a?: Record<string, number>, b?: Record<string, number>): Record<string, number> => {
  const out: Record<string, number> = { ...(a ?? {}) };
  for (const [id, ts] of Object.entries(b ?? {})) {
    if (typeof ts === "number" && Number.isFinite(ts)) {
      out[id] = Math.max(out[id] ?? 0, ts);
    }
  }
  return out;
};

/** Merge local pending edits with a newer cloud snapshot without losing records on either side. */
export function mergeJournalPayloads(local: JournalPayload, cloud: JournalPayload): JournalPayload {
  const byUpdated = <T extends { id: string; updatedAt?: number; createdAt?: number }>(
    cloudItems: T[] = [],
    localItems: T[] = [],
  ): T[] => {
    const map = new Map<string, T>();
    for (const item of cloudItems) {
      if (item?.id) map.set(item.id, item);
    }
    for (const item of localItems) {
      if (!item?.id) continue;
      const existing = map.get(item.id);
      if (!existing) {
        map.set(item.id, item);
      } else {
        const localTs = item.updatedAt ?? item.createdAt ?? 0;
        const cloudTs = existing.updatedAt ?? existing.createdAt ?? 0;
        map.set(item.id, localTs >= cloudTs ? item : existing);
      }
    }
    return [...map.values()];
  };

  const deletedMap = mergeTombstones(cloud.deletedEntryIds, local.deletedEntryIds);
  const deletedPlans = mergeTombstones(cloud.deletedPlanIds, local.deletedPlanIds);
  const deletedDays = mergeTombstones(cloud.deletedDayLogs, local.deletedDayLogs);
  const deletedSetups = mergeTombstones(cloud.deletedSetupIds, local.deletedSetupIds);
  const deletedChallenges = mergeTombstones(cloud.deletedChallengeIds, local.deletedChallengeIds);

  const notDeleted = (id: string, ts: number, map: Record<string, number>) => {
    const delAt = map[id];
    return typeof delAt !== "number" || ts > delAt;
  };

  const entries = byUpdated(cloud.entries, local.entries).filter((e) =>
    notDeleted(e.id, e.updatedAt ?? e.createdAt ?? 0, deletedMap),
  );
  const plans = byUpdated(cloud.plans ?? [], local.plans ?? []).filter((p) =>
    notDeleted(p.id, p.updatedAt ?? p.createdAt ?? 0, deletedPlans),
  );
  const dailyPlans: Record<string, TradePlan> = {};
  for (const [date, plan] of Object.entries(cloud.dailyPlans ?? {})) {
    if (plan && notDeleted(plan.id, plan.updatedAt ?? plan.createdAt ?? 0, deletedPlans)) {
      dailyPlans[date] = plan;
    }
  }
  for (const [date, plan] of Object.entries(local.dailyPlans ?? {})) {
    if (!plan || !notDeleted(plan.id, plan.updatedAt ?? plan.createdAt ?? 0, deletedPlans)) continue;
    const prev = dailyPlans[date];
    if (!prev || (plan.updatedAt ?? plan.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) {
      dailyPlans[date] = plan;
    }
  }
  const dayLogMap = new Map<string, NoTradeLog>();
  for (const d of cloud.dayLogs ?? []) if (d?.date) dayLogMap.set(d.date, d);
  for (const d of local.dayLogs ?? []) {
    if (!d?.date) continue;
    const prev = dayLogMap.get(d.date);
    if (!prev || (d.createdAt ?? 0) >= (prev.createdAt ?? 0)) dayLogMap.set(d.date, d);
  }
  const dayLogs = [...dayLogMap.values()].filter((d) => notDeleted(d.date, d.createdAt ?? 0, deletedDays));

  const playbook = byUpdated(cloud.settings?.playbook ?? [], local.settings?.playbook ?? []).filter((s) =>
    notDeleted(s.id, s.updatedAt ?? s.createdAt ?? 0, deletedSetups),
  );
  const challenges = byUpdated(
    (cloud.settings?.challenges ?? []).map((c) => ({ ...c, updatedAt: c.updatedAt ?? c.createdAt })),
    (local.settings?.challenges ?? []).map((c) => ({ ...c, updatedAt: c.updatedAt ?? c.createdAt })),
  )
    .filter((c) => notDeleted(c.id, c.updatedAt ?? c.createdAt ?? 0, deletedChallenges))
    .map((c) => c);

  const feeLedger = byUpdated(cloud.settings?.feeLedger ?? [], local.settings?.feeLedger ?? []);
  const dismissedRenewals = {
    ...(cloud.settings?.dismissedRenewals ?? {}),
    ...(local.settings?.dismissedRenewals ?? {}),
  };

  const dailyNotes: Record<string, DailyNoteRecord> = {};
  for (const [date, note] of Object.entries(cloud.dailyNotes ?? {})) {
    if (note) dailyNotes[date] = note;
  }
  for (const [date, note] of Object.entries(local.dailyNotes ?? {})) {
    if (!note) continue;
    const prev = dailyNotes[date];
    if (!prev || (note.updatedAt ?? note.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) {
      dailyNotes[date] = note;
    }
  }

  const cloudBiasCfg = cloud.settings?.dailyBiasConfig;
  const localBiasCfg = local.settings?.dailyBiasConfig;
  const dailyBiasConfig =
    cloudBiasCfg && localBiasCfg
      ? (localBiasCfg.updatedAt ?? 0) >= (cloudBiasCfg.updatedAt ?? 0)
        ? localBiasCfg
        : cloudBiasCfg
      : (localBiasCfg ?? cloudBiasCfg);

  const cloudNoteCfg = cloud.settings?.dailyNoteConfig;
  const localNoteCfg = local.settings?.dailyNoteConfig;
  const dailyNoteConfig =
    cloudNoteCfg && localNoteCfg
      ? (localNoteCfg.updatedAt ?? 0) >= (cloudNoteCfg.updatedAt ?? 0)
        ? localNoteCfg
        : cloudNoteCfg
      : (localNoteCfg ?? cloudNoteCfg);

  const mergedMacroEvents = mergeMacroCalendarEvents(
    cloud.macroCalendar?.events ?? [],
    local.macroCalendar?.events ?? [],
  );
  const macroCalendar: MacroCalendarStore | undefined =
    mergedMacroEvents.length > 0 || cloud.macroCalendar || local.macroCalendar
      ? {
          events: mergedMacroEvents,
          lastSyncedAt: Math.max(cloud.macroCalendar?.lastSyncedAt ?? 0, local.macroCalendar?.lastSyncedAt ?? 0) || undefined,
          lastStatus: local.macroCalendar?.lastStatus ?? cloud.macroCalendar?.lastStatus,
          lastError: local.macroCalendar?.lastError ?? cloud.macroCalendar?.lastError ?? null,
        }
      : undefined;

  const nextStoredAt = Math.max(cloud.storedAt ?? 0, local.storedAt ?? 0);

  return {
    ...cloud,
    ...local,
    entries,
    plans,
    ...(Object.keys(dailyPlans).length > 0 ? { dailyPlans } : {}),
    ...(Object.keys(dailyNotes).length > 0 ? { dailyNotes } : {}),
    dayLogs,
    ...(macroCalendar ? { macroCalendar } : {}),
    settings: {
      ...(cloud.settings ?? {}),
      ...(local.settings ?? {}),
      playbook,
      challenges,
      ...(feeLedger.length > 0 ? { feeLedger } : {}),
      ...(Object.keys(dismissedRenewals).length > 0 ? { dismissedRenewals } : {}),
      ...(dailyBiasConfig ? { dailyBiasConfig } : {}),
      ...(dailyNoteConfig ? { dailyNoteConfig } : {}),
    },
    ...(Object.keys(deletedMap).length > 0 ? { deletedEntryIds: deletedMap } : {}),
    ...(Object.keys(deletedPlans).length > 0 ? { deletedPlanIds: deletedPlans } : {}),
    ...(Object.keys(deletedDays).length > 0 ? { deletedDayLogs: deletedDays } : {}),
    ...(Object.keys(deletedSetups).length > 0 ? { deletedSetupIds: deletedSetups } : {}),
    ...(Object.keys(deletedChallenges).length > 0 ? { deletedChallengeIds: deletedChallenges } : {}),
    ...(nextStoredAt > 0 ? { storedAt: nextStoredAt } : {}),
    version: Math.max(cloud.version ?? 2, local.version ?? 2),
  };
}

/* -------------------- In-Progress Plan Trade Draft Cache -------------------- */

export interface CachedPlanDraft {
  date: string;
  updatedAt: number;
  step: "plan" | "setup" | "trade" | "chart";
  thesis: string;
  dailyBias?: DailyBiasAnalysis;
  setupQuality?: SetupQuality | null;
  emotion: string;
  emotionReason: string;
  newsAnswer: boolean | null;
  newsEvents: { id: string; name: string; time: string }[];
  thoughts?: { id: string; text: string }[];
  watch: string[];
  instrument: string;
  draw: string;
  playbookId: string;
  ruleStates: Record<string, PlanRuleState>;
  pnl: string;
  direction: TradeDirection | null;
  tradeDate: string;
  rr: string;
  entryTime: string;
  exitTime: string;
  entryPrice: string;
  exitPrice: string;
  stopLoss: string;
  takeProfit: string;
  quantity: string;
  images: EntryImage[];
  videos?: EntryVideo[];
  stopAdjustments?: StopAdjustment[];
  maxProfit?: string;
  maxProfitPrice?: string;
  maxLoss?: string;
  maxLossPrice?: string;
  exitReason?: JournalEntry["exitReason"];
  exitLinkedStopId?: string | null;
  profitLeftReasonKey?: JournalEntry["profitLeftReasonKey"];
  profitLeftReason?: string;
}

const PLAN_DRAFT_KEY = "edgebook:active-plan-draft:v1";

export function savePlanDraftCache(draft: CachedPlanDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PLAN_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore quota errors */
  }
}

export function loadPlanDraftCache(today: string): CachedPlanDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PLAN_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedPlanDraft;
    if (!parsed || parsed.date !== today) return null;
    const hasContent =
      Boolean(parsed.thesis?.trim()) ||
      Boolean(parsed.dailyBias && (hasDailyBiasContent(parsed.dailyBias.current) || parsed.dailyBias.initialSnapshot)) ||
      Boolean(parsed.emotion) ||
      Boolean(parsed.thoughts?.some((t) => t.text?.trim())) ||
      Boolean(parsed.pnl?.trim()) ||
      Boolean(parsed.images?.length) ||
      Boolean(parsed.videos?.length);
    return hasContent ? parsed : null;
  } catch {
    return null;
  }
}

export function clearPlanDraftCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(PLAN_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export function clearAllDraftCaches(): void {
  clearPlanDraftCache();
  clearAddTradeDraftCache();
}

/* -------------------- In-Progress Add Trade Draft Cache (Local Only) -------------------- */

export interface CachedAddTradeDraft {
  updatedAt: number;
  step: "trade" | "thought" | "setup" | "chart" | "autopsy";
  date: string;
  pnl: string;
  instrument: string;
  direction: TradeDirection | null;
  entryTime: string;
  exitTime: string;
  entryPrice: string;
  exitPrice: string;
  stopLoss: string;
  takeProfit: string;
  levelsOpen: boolean;
  quantity: string;
  challengeId: string;
  thoughts: { id: string; text: string; kind?: "thought" | "idea" | "impulse" }[];
  watch: string[];
  draw: string;
  setupId: string;
  ruleStates: Record<string, PlanRuleState>;
  notes: string;
  images: EntryImage[];
}

const ADD_TRADE_DRAFT_KEY = "edgebook:active-add-trade-draft:v1";
const localDraftImageKey = (imageId: string) => `draft-img:${imageId}`;

export function saveAddTradeDraftCache(draft: CachedAddTradeDraft): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(ADD_TRADE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    /* ignore quota errors */
  }
}

export function loadAddTradeDraftCache(): CachedAddTradeDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ADD_TRADE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAddTradeDraft;
    if (!parsed) return null;
    const hasContent =
      Boolean(parsed.pnl?.trim()) ||
      Boolean(parsed.direction) ||
      Boolean(parsed.thoughts?.some((t) => t.text?.trim())) ||
      Boolean(parsed.images?.length);
    return hasContent ? parsed : null;
  } catch {
    return null;
  }
}

export function clearAddTradeDraftCache(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(ADD_TRADE_DRAFT_KEY);
  } catch {
    /* ignore */
  }
}

export async function putLocalDraftImage(imageId: string, blob: Blob): Promise<void> {
  await set(localDraftImageKey(imageId), blob).catch(() => undefined);
}

export async function getLocalDraftImage(imageId: string): Promise<Blob | undefined> {
  try {
    return await get<Blob>(localDraftImageKey(imageId));
  } catch {
    return undefined;
  }
}

export async function deleteLocalDraftImage(imageId: string): Promise<void> {
  await del(localDraftImageKey(imageId)).catch(() => undefined);
}

/* -------------------- Cloud persistence (Google Drive + Offline Queue) -------------------- */

let _prefetchedJournal: { at: number; promise: Promise<Response> } | null = null;
const _inflightImageUploads = new Map<string, Promise<void>>();
const _inflightVideoUploads = new Map<string, Promise<void>>();
const _uploadedVideoIds = new Set<string>();
const _deletedMediaIds = new Set<string>();

export function invalidatePrefetchJournal(): void {
  _prefetchedJournal = null;
}

export function prefetchJournal(): void {
  if (typeof window === "undefined" || _prefetchedJournal) return;
  const promise = fetch("/api/drive/data", {
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
  });
  promise.catch(() => undefined);
  _prefetchedJournal = { at: Date.now(), promise };
}

function takePrefetchedJournal(): Promise<Response> | null {
  const p = _prefetchedJournal;
  _prefetchedJournal = null;
  return p && Date.now() - p.at < 20_000 ? p.promise : null;
}

const PENDING_SYNC_PREFIX = "edgebook:pending-drive-sync:";
function pendingSyncKey(userId: string) {
  return `${PENDING_SYNC_PREFIX}${userId}`;
}

export function markPendingDriveSync(userId: string, pending: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (pending) {
      window.localStorage.setItem(pendingSyncKey(userId), String(Date.now()));
    } else {
      window.localStorage.removeItem(pendingSyncKey(userId));
    }
  } catch {
    /* ignore */
  }
}

export function hasPendingDriveSync(userId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Boolean(window.localStorage.getItem(pendingSyncKey(userId)));
  } catch {
    return false;
  }
}

async function readPendingImages(): Promise<string[]> {
  try {
    const existing = (await get<string[]>(pendingImagesKey)) ?? [];
    _pendingImagesCount = existing.length;
    return existing;
  } catch {
    return [];
  }
}

async function writePendingImages(ids: string[]): Promise<void> {
  _pendingImagesCount = ids.length;
  try {
    await set(pendingImagesKey, ids);
  } catch {
    /* ignore */
  }
}

async function queueOfflineImage(imageId: string): Promise<void> {
  const existing = await readPendingImages();
  if (!existing.includes(imageId)) {
    await writePendingImages([...existing, imageId]);
  }
}

async function removeQueuedOfflineImage(imageId: string): Promise<void> {
  const existing = await readPendingImages();
  if (existing.includes(imageId)) {
    await writePendingImages(existing.filter((x) => x !== imageId));
  }
}

async function uploadImageToDriveOnce(imageId: string, blob: Blob): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  try {
    const res = await fetchWithTimeout(`/api/drive/image/${encodeURIComponent(imageId)}`, {
      method: "PUT",
      headers: { "Content-Type": "image/jpeg" },
      body: blob,
    });
    if (res.ok) return { ok: true };
    if (res.status === 401 && _authSessionRefreshHandler) {
      const refreshed = await _authSessionRefreshHandler().catch(() => false);
      if (refreshed) {
        const retry = await fetchWithTimeout(`/api/drive/image/${encodeURIComponent(imageId)}`, {
          method: "PUT",
          headers: { "Content-Type": "image/jpeg" },
          body: blob,
        });
        if (retry.ok) return { ok: true };
        return { ok: false, status: retry.status, message: `Image sync failed (${retry.status})` };
      }
    }
    return { ok: false, status: res.status, message: `Image sync failed (${res.status})` };
  } catch (err) {
    return { ok: false, status: 0, message: err instanceof Error ? err.message : "Network error while uploading image" };
  }
}

export async function flushOfflineImages(): Promise<{ remaining: number; lastError: { status: number; message: string } | null }> {
  const pending = await readPendingImages();
  if (pending.length === 0) return { remaining: 0, lastError: null };
  const remaining: string[] = [];
  let lastError: { status: number; message: string } | null = null;
  for (const imageId of pending) {
    if (_uploadedImageIds.has(imageId)) continue;
    const blob = await get<Blob>(imageKey(imageId));
    if (!blob) continue;
    const result = await uploadImageToDriveOnce(imageId, blob);
    if (result.ok) {
      _uploadedImageIds.add(imageId);
    } else if (result.status === 400) {
      lastError = { status: result.status, message: result.message };
    } else {
      remaining.push(imageId);
      lastError = { status: result.status, message: result.message };
      if (result.status === 401) _authRequiredListeners.forEach((fn) => fn());
    }
  }
  await writePendingImages(remaining);
  return { remaining: remaining.length, lastError };
}

async function readPendingVideos(): Promise<string[]> {
  try {
    return (await get<string[]>(pendingVideosKey)) ?? [];
  } catch {
    return [];
  }
}

async function writePendingVideos(ids: string[]): Promise<void> {
  try {
    await set(pendingVideosKey, ids);
  } catch {
    /* ignore */
  }
}

async function queueOfflineVideo(videoId: string): Promise<void> {
  const existing = await readPendingVideos();
  if (!existing.includes(videoId)) await writePendingVideos([...existing, videoId]);
}

async function removeQueuedOfflineVideo(videoId: string): Promise<void> {
  const existing = await readPendingVideos();
  if (existing.includes(videoId)) await writePendingVideos(existing.filter((x) => x !== videoId));
}

type PendingDeleteItem = { kind: "image" | "video"; id: string };

async function readPendingDeletes(): Promise<PendingDeleteItem[]> {
  try {
    return (await get<PendingDeleteItem[]>(pendingDeletesKey)) ?? [];
  } catch {
    return [];
  }
}

async function writePendingDeletes(items: PendingDeleteItem[]): Promise<void> {
  try {
    await set(pendingDeletesKey, items);
  } catch {
    /* ignore */
  }
}

async function queuePendingDelete(kind: "image" | "video", id: string): Promise<void> {
  const existing = await readPendingDeletes();
  if (!existing.some((x) => x.kind === kind && x.id === id)) {
    await writePendingDeletes([...existing, { kind, id }]);
  }
}

async function deleteMediaFromDrive(kind: "image" | "video", id: string): Promise<{ ok: boolean; status: number }> {
  const path = kind === "image" ? `/api/drive/image/${encodeURIComponent(id)}` : `/api/drive/video/${encodeURIComponent(id)}`;
  try {
    const res = await fetchWithAuthRetry(path, { method: "DELETE" });
    if (res.ok || res.status === 404) return { ok: true, status: res.status };
    return { ok: false, status: res.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

export async function flushPendingDeletes(): Promise<{ remaining: number; lastStatus: number }> {
  const pending = await readPendingDeletes();
  if (pending.length === 0) return { remaining: 0, lastStatus: 0 };
  const remaining: PendingDeleteItem[] = [];
  let lastStatus = 0;
  for (const item of pending) {
    const res = await deleteMediaFromDrive(item.kind, item.id);
    if (!res.ok && res.status !== 400) {
      remaining.push(item);
      lastStatus = res.status;
      if (res.status === 401) _authRequiredListeners.forEach((fn) => fn());
    }
  }
  await writePendingDeletes(remaining);
  return { remaining: remaining.length, lastStatus };
}

async function fetchWithAuthRetry(input: string, init: RequestInit): Promise<Response> {
  let res = await fetchWithTimeout(input, init);
  if (res.status === 401 && _authSessionRefreshHandler) {
    const refreshed = await _authSessionRefreshHandler().catch(() => false);
    if (refreshed) res = await fetchWithTimeout(input, init);
  }
  return res;
}

async function uploadVideoToDriveOnce(videoId: string, blob: Blob): Promise<{ ok: true } | { ok: false; status: number; message: string }> {
  if (!blob || blob.size <= 0) {
    return { ok: false, status: 400, message: "Recording file is empty" };
  }
  const rawMime = (blob.type || "video/webm").split(";")[0]!.trim().toLowerCase();
  const mimeType = /^video\/(webm|mp4|quicktime|x-matroska)$/.test(rawMime) ? rawMime : "video/webm";
  try {
    if (blob.size <= VIDEO_CHUNK_BYTES) {
      const res = await fetchWithAuthRetry(`/api/drive/video/${encodeURIComponent(videoId)}`, {
        method: "PUT",
        headers: { "Content-Type": mimeType, "x-video-mime": mimeType },
        body: blob,
      });
      if (res.ok) return { ok: true };
      return { ok: false, status: res.status, message: `Recording sync failed (${res.status})` };
    }

    // Multi-chunk Google Drive resumable upload (bypasses Vercel's 4.5 MB body limit)
    const initRes = await fetchWithAuthRetry(`/api/drive/video/${encodeURIComponent(videoId)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mimeType, size: blob.size }),
    });
    if (!initRes.ok) {
      return { ok: false, status: initRes.status, message: `Recording init failed (${initRes.status})` };
    }
    const { uploadUri } = (await initRes.json()) as { uploadUri?: string };
    if (!uploadUri) return { ok: false, status: 502, message: "Missing Drive resumable session" };

    for (let start = 0; start < blob.size; start += VIDEO_CHUNK_BYTES) {
      const end = Math.min(blob.size - 1, start + VIDEO_CHUNK_BYTES - 1);
      const chunk = blob.slice(start, end + 1);
      const putRes = await fetchWithAuthRetry(`/api/drive/video/${encodeURIComponent(videoId)}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/octet-stream",
          "x-upload-uri": uploadUri,
          "x-content-range": `bytes ${start}-${end}/${blob.size}`,
          "x-video-mime": mimeType,
        },
        body: chunk,
      });
      if (!putRes.ok) {
        return { ok: false, status: putRes.status, message: `Recording chunk failed (${putRes.status})` };
      }
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, status: 0, message: err instanceof Error ? err.message : "Network error while uploading recording" };
  }
}

export async function flushOfflineVideos(): Promise<{ remaining: number; lastError: { status: number; message: string } | null }> {
  const pending = await readPendingVideos();
  if (pending.length === 0) return { remaining: 0, lastError: null };
  const remaining: string[] = [];
  let lastError: { status: number; message: string } | null = null;
  for (const videoId of pending) {
    if (_uploadedVideoIds.has(videoId)) continue;
    const blob = await get<Blob>(videoKey(videoId));
    if (!blob) continue;
    const result = await uploadVideoToDriveOnce(videoId, blob);
    if (result.ok) {
      _uploadedVideoIds.add(videoId);
    } else if (result.status === 400) {
      lastError = { status: result.status, message: result.message };
    } else {
      remaining.push(videoId);
      lastError = { status: result.status, message: result.message };
      if (result.status === 401) _authRequiredListeners.forEach((fn) => fn());
    }
  }
  await writePendingVideos(remaining);
  return { remaining: remaining.length, lastError };
}

export class GoogleDriveDataStore implements DataStore {
  readonly kind = "cloud" as const;

  async loadJournal(
    userId: string,
    opts?: { skipPrefetch?: boolean; bypassPendingShortcut?: boolean },
  ): Promise<JournalPayload | null> {
    const localMirror = loadJournalMirror(userId) ?? (await get<JournalPayload>(journalKey(userId))) ?? null;
    if (!opts?.bypassPendingShortcut && hasPendingDriveSync(userId) && localMirror) {
      setSyncPhase("saved", { pendingCount: Math.max(1, _pendingImagesCount), message: "Local changes waiting to sync" });
      return localMirror;
    }

    let res: Response | null = null;
    const early = opts?.skipPrefetch ? null : takePrefetchedJournal();
    if (early) {
      try {
        const r = await early;
        if (r.ok || r.status === 404) res = r;
      } catch {
        /* fall through */
      }
    }
    if (!res) res = await fetchWithTimeout("/api/drive/data", { cache: "no-store" });
    if (res.status === 401 && _authSessionRefreshHandler) {
      const refreshed = await _authSessionRefreshHandler().catch(() => false);
      if (refreshed) {
        res = await fetchWithTimeout("/api/drive/data", { cache: "no-store" });
      }
    }
    if (res.ok) {
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        void flushPendingDeletes();
        void flushOfflineImages();
      }
      const json = (await res.json()) as { payload: JournalPayload | null };
      const payload = json.payload ?? null;
      if (payload) {
        setLastKnownStoredAt(payload.storedAt);
        if (!hasPendingDriveSync(userId)) {
          saveJournalMirror(userId, payload);
          void set(journalKey(userId), payload).catch(() => undefined);
        }
      }
      if (!hasPendingDriveSync(userId) && _pendingImagesCount === 0) {
        setSyncPhase("synced", { pendingCount: 0, message: null, lastSyncedAt: Date.now() });
      }
      return payload;
    }
    if (res.status === 404) return null;
    if (res.status === 401) _authRequiredListeners.forEach((fn) => fn());
    throw new Error(`drive_read_failed:${res.status}`);
  }

  async saveJournal(userId: string, payload: JournalPayload): Promise<void> {
    assertJsonSafe(payload);
    // 1. Always save immediately to browser cache (localStorage + IndexedDB) and mark pending before network calls
    setSyncPhase("saving", { message: null });
    saveJournalMirror(userId, payload);
    await set(journalKey(userId), payload).catch(() => undefined);
    markPendingDriveSync(userId, true);

    // 2. If browser is explicitly offline, keep safely cached locally for reconnect auto-sync
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setSyncPhase("saved", { pendingCount: 1 + _pendingImagesCount, message: "Saved locally (offline)" });
      return;
    }

    setSyncPhase("syncing", { pendingCount: 1 + _pendingImagesCount, message: null });
    let docError: unknown = null;
    let imageError: { status: number; message: string } | null = null;
    try {
      if (_inflightImageUploads.size > 0) {
        await Promise.allSettled([..._inflightImageUploads.values()]);
      }
      const delResult = await flushPendingDeletes();
      const imgResult = await flushOfflineImages();
      imageError = imgResult.lastError;
      const storedAt = await journalWriteQueue.enqueue(userId, payload);
      setLastKnownStoredAt(storedAt);

      if (imgResult.remaining > 0) {
        const msg = imageError?.message ?? "Pending chart media upload failed";
        setSyncPhase("failed", { pendingCount: imgResult.remaining, message: msg });
        throw new DriveSyncError(imageError?.status ?? 502, msg, "image_upload_failed");
      }
      if (delResult.remaining > 0) {
        const msg = delResult.lastStatus ? `Drive file delete failed (${delResult.lastStatus})` : "Drive file delete failed";
        setSyncPhase("failed", { pendingCount: delResult.remaining, message: msg });
        throw new DriveSyncError(delResult.lastStatus || 502, msg, "drive_delete_failed");
      }

      markPendingDriveSync(userId, false);
      setSyncPhase("synced", { pendingCount: 0, message: null, lastSyncedAt: Date.now() });
      notifyCrossContextSync({ storedAt: storedAt ?? _lastKnownStoredAt });
    } catch (err) {
      docError = err;
      const syncErr = err instanceof DriveSyncError ? err : null;
      const msg = syncErr?.message ?? (err instanceof Error ? err.message : "Google Drive sync failed");
      if (syncErr?.status === 401) _authRequiredListeners.forEach((fn) => fn());
      markPendingDriveSync(userId, true);
      setSyncPhase("failed", { pendingCount: 1 + _pendingImagesCount, message: msg });
      throw docError;
    }
  }

  async putImage(imageId: string, blob: Blob): Promise<void> {
    if (_deletedMediaIds.has(imageId)) return;
    // 1. Always store image binary in local IndexedDB first so it is safe offline and renders immediately
    await set(imageKey(imageId), blob).catch(() => undefined);
    if (_deletedMediaIds.has(imageId)) {
      await del(imageKey(imageId)).catch(() => undefined);
      return;
    }

    if (_uploadedImageIds.has(imageId)) return;

    const existingUpload = _inflightImageUploads.get(imageId);
    if (existingUpload) return existingUpload;

    const task = (async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!_deletedMediaIds.has(imageId)) {
          await queueOfflineImage(imageId);
          setSyncPhase("saved", { pendingCount: Math.max(1, _pendingImagesCount), message: "Chart cached locally (offline)" });
        }
        return;
      }

      let lastStatus = 0;
      let lastMessage = "Image sync failed";
      for (let attempt = 0; attempt < 3; attempt++) {
        if (_deletedMediaIds.has(imageId)) return;
        if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * attempt));
        if (_deletedMediaIds.has(imageId)) return;
        const res = await uploadImageToDriveOnce(imageId, blob);
        if (res.ok) {
          if (_deletedMediaIds.has(imageId)) {
            void deleteMediaFromDrive("image", imageId);
            return;
          }
          _uploadedImageIds.add(imageId);
          await removeQueuedOfflineImage(imageId);
          return;
        }
        lastStatus = res.status;
        lastMessage = res.message;
        if (!RETRYABLE_STATUSES.has(res.status)) break;
      }

      if (_deletedMediaIds.has(imageId)) return;
      if (lastStatus === 400) {
        throw new DriveSyncError(400, lastMessage, "invalid_image");
      }

      // Network / transient / auth failure: keep safely queued in IndexedDB for automatic retry
      await queueOfflineImage(imageId);
      if (lastStatus === 401) _authRequiredListeners.forEach((fn) => fn());
      setSyncPhase("failed", { pendingCount: Math.max(1, _pendingImagesCount), message: lastMessage });
    })().finally(() => {
      _inflightImageUploads.delete(imageId);
    });

    _inflightImageUploads.set(imageId, task);
    return task;
  }

  async getImage(imageId: string): Promise<Blob | undefined> {
    if (_deletedMediaIds.has(imageId)) return undefined;
    // 1. Serve from local IndexedDB cache first (instant & works offline)
    try {
      const cached = await get<Blob>(imageKey(imageId));
      if (cached) return cached;
      const draftCached = await get<Blob>(localDraftImageKey(imageId));
      if (draftCached) {
        void this.putImage(imageId, draftCached).catch(() => undefined);
        return draftCached;
      }
    } catch {
      /* fall through */
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return undefined;
    let res = await fetchWithTimeout(`/api/drive/image/${encodeURIComponent(imageId)}`);
    if (res.status === 401 && _authSessionRefreshHandler) {
      const refreshed = await _authSessionRefreshHandler().catch(() => false);
      if (refreshed) {
        res = await fetchWithTimeout(`/api/drive/image/${encodeURIComponent(imageId)}`);
      }
    }
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!_deletedMediaIds.has(imageId)) {
      void set(imageKey(imageId), blob).catch(() => undefined);
    }
    return blob;
  }

  async deleteImage(imageId: string): Promise<void> {
    _deletedMediaIds.add(imageId);
    _uploadedImageIds.delete(imageId);
    await removeQueuedOfflineImage(imageId);
    await del(imageKey(imageId)).catch(() => undefined);
    const inflight = _inflightImageUploads.get(imageId);
    if (inflight) await inflight.catch(() => undefined);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      await queuePendingDelete("image", imageId);
      return;
    }
    const res = await deleteMediaFromDrive("image", imageId);
    if (!res.ok) {
      await queuePendingDelete("image", imageId);
      if (res.status === 401) _authRequiredListeners.forEach((fn) => fn());
      setSyncPhase("failed", { pendingCount: 1, message: res.status ? `Screenshot delete failed (${res.status})` : "Screenshot delete failed" });
    }
  }

  async putVideo(videoId: string, blob: Blob): Promise<void> {
    if (_deletedMediaIds.has(videoId)) return;
    if (!blob || blob.size <= 0) {
      throw new DriveSyncError(400, "Recording file is empty", "invalid_video");
    }
    await set(videoKey(videoId), blob).catch(() => undefined);
    if (_deletedMediaIds.has(videoId)) {
      await del(videoKey(videoId)).catch(() => undefined);
      return;
    }
    if (_uploadedVideoIds.has(videoId)) return;
    const existing = _inflightVideoUploads.get(videoId);
    if (existing) return existing;

    const task = (async () => {
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        if (!_deletedMediaIds.has(videoId)) {
          await queueOfflineVideo(videoId);
          setSyncPhase("saved", { pendingCount: Math.max(1, _pendingImagesCount), message: "Recording cached locally (offline)" });
        }
        return;
      }
      let lastStatus = 0;
      let lastMessage = "Recording sync failed";
      for (let attempt = 0; attempt < 3; attempt++) {
        if (_deletedMediaIds.has(videoId)) return;
        if (attempt > 0) await new Promise((r) => setTimeout(r, 600 * 2 ** (attempt - 1)));
        if (_deletedMediaIds.has(videoId)) return;
        const res = await uploadVideoToDriveOnce(videoId, blob);
        if (res.ok) {
          if (_deletedMediaIds.has(videoId)) {
            void deleteMediaFromDrive("video", videoId);
            return;
          }
          _uploadedVideoIds.add(videoId);
          await removeQueuedOfflineVideo(videoId);
          return;
        }
        lastStatus = res.status;
        lastMessage = res.message;
        if (!RETRYABLE_STATUSES.has(res.status)) break;
      }
      if (_deletedMediaIds.has(videoId)) return;
      if (lastStatus === 400) {
        throw new DriveSyncError(400, lastMessage, "invalid_video");
      }
      await queueOfflineVideo(videoId);
      if (lastStatus === 401) _authRequiredListeners.forEach((fn) => fn());
      setSyncPhase("failed", { pendingCount: Math.max(1, _pendingImagesCount), message: lastMessage });
    })().finally(() => {
      _inflightVideoUploads.delete(videoId);
    });

    _inflightVideoUploads.set(videoId, task);
    return task;
  }

  async getVideo(videoId: string): Promise<Blob | undefined> {
    if (_deletedMediaIds.has(videoId)) return undefined;
    try {
      const cached = await get<Blob>(videoKey(videoId));
      if (cached) return cached;
    } catch {
      /* fall through */
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return undefined;
    const res = await fetchWithAuthRetry(`/api/drive/video/${encodeURIComponent(videoId)}`, {});
    if (!res.ok) return undefined;
    const blob = await res.blob();
    if (!_deletedMediaIds.has(videoId)) {
      void set(videoKey(videoId), blob).catch(() => undefined);
    }
    return blob;
  }

  async deleteVideo(videoId: string): Promise<void> {
    _deletedMediaIds.add(videoId);
    _uploadedVideoIds.delete(videoId);
    await removeQueuedOfflineVideo(videoId);
    await del(videoKey(videoId)).catch(() => undefined);
    const inflight = _inflightVideoUploads.get(videoId);
    if (inflight) await inflight.catch(() => undefined);
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      await queuePendingDelete("video", videoId);
      return;
    }
    const res = await deleteMediaFromDrive("video", videoId);
    if (!res.ok) {
      await queuePendingDelete("video", videoId);
      if (res.status === 401) _authRequiredListeners.forEach((fn) => fn());
      setSyncPhase("failed", { pendingCount: 1, message: res.status ? `Recording delete failed (${res.status})` : "Recording delete failed" });
    }
  }

  async estimateUsage(): Promise<number | null> {
    return null;
  }
}

/* ------------------ Drive journal write/recovery queue ------------------ */

const MIRROR_PREFIX = "edgebook:drive-journal:";
const MAX_JOURNAL_BYTES = 4 * 1024 * 1024;
const RETRYABLE_STATUSES = new Set([403, 429, 500, 501, 502, 503, 504]);
const DRIVE_REQUEST_TIMEOUT_MS = 25_000;
const JOURNAL_FLUSH_DELAY_MS = 30;

async function fetchWithTimeout(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  init?.signal?.addEventListener("abort", onAbort, { once: true });
  const timeout = window.setTimeout(() => controller.abort(), DRIVE_REQUEST_TIMEOUT_MS);
  try {
    return await fetch(input, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
    init?.signal?.removeEventListener("abort", onAbort);
  }
}

export class DriveSyncError extends Error {
  readonly status: number;
  readonly reason?: string;

  constructor(status: number, message: string, reason?: string) {
    super(message);
    this.name = "DriveSyncError";
    this.status = status;
    this.reason = reason;
  }
}

type PendingWrite = {
  userId: string;
  payload: JournalPayload;
  waiters: Array<{ resolve: (storedAt: number | null) => void; reject: (error: unknown) => void }>;
};

function mirrorKey(userId: string) {
  return `${MIRROR_PREFIX}${userId}`;
}

/** A browser-only safety copy. It is written before every network attempt. */
export function saveJournalMirror(userId: string, payload: JournalPayload): void {
  if (typeof window === "undefined") return;
  try {
    const serialized = JSON.stringify({ savedAt: Date.now(), payload });
    if (serialized.length > 1_800_000) {
      // Keep localStorage under quota so sync flags remain writable; IndexedDB stores the full payload
      window.localStorage.removeItem(mirrorKey(userId));
      return;
    }
    window.localStorage.setItem(mirrorKey(userId), serialized);
  } catch (err) {
    try {
      window.localStorage.removeItem(mirrorKey(userId));
    } catch {
      /* ignore */
    }
    console.warn("[DRIVE] local journal mirror skipped (storage quota)", err);
  }
}

export async function loadLocalJournalFallback(userId: string): Promise<JournalPayload | null> {
  const mirror = loadJournalMirror(userId);
  if (mirror) return mirror;
  try {
    return (await get<JournalPayload>(journalKey(userId))) ?? null;
  } catch {
    return null;
  }
}

/** Used for safe offline recovery when Drive cannot be reached. */
export function loadJournalMirror(userId: string): JournalPayload | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(mirrorKey(userId));
    if (!raw) return null;
    const value = JSON.parse(raw) as { payload?: JournalPayload };
    return value.payload && Array.isArray(value.payload.entries) && typeof value.payload.settings === "object"
      ? value.payload
      : null;
  } catch (err) {
    console.warn("[DRIVE] local journal mirror could not be read", err);
    return null;
  }
}

function assertJsonSafe(value: unknown, path = "payload", seen = new WeakSet<object>()): void {
  if (value === undefined || value === null || typeof value === "string" || typeof value === "boolean") return;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new DriveSyncError(400, `${path} contains a non-finite number`, "invalid_payload");
    return;
  }
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    throw new DriveSyncError(400, `${path} contains a non-JSON value`, "invalid_payload");
  }
  if (!(typeof value === "object")) return;
  if (value instanceof Date || value instanceof Set || value instanceof Map) {
    throw new DriveSyncError(400, `${path} contains ${value.constructor.name}, which cannot be saved as journal JSON`, "invalid_payload");
  }
  if (seen.has(value)) throw new DriveSyncError(400, `${path} contains a circular reference`, "invalid_payload");
  seen.add(value);
  if (Array.isArray(value)) value.forEach((item, index) => assertJsonSafe(item, `${path}[${index}]`, seen));
  else Object.entries(value).forEach(([key, item]) => assertJsonSafe(item, `${path}.${key}`, seen));
  seen.delete(value);
}

class JournalWriteQueue {
  private pending: PendingWrite | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing = false;

  isBusy(): boolean {
    return this.writing || this.pending !== null;
  }

  enqueue(userId: string, payload: JournalPayload): Promise<number | null> {
    assertJsonSafe(payload);
    return new Promise((resolve, reject) => {
      if (this.pending && this.pending.userId === userId) {
        this.pending.payload = payload;
        this.pending.waiters.push({ resolve, reject });
      } else {
        if (this.pending) {
          this.pending.waiters.forEach((w) => w.reject(new Error("Superseded by a different user write")));
        }
        this.pending = { userId, payload, waiters: [{ resolve, reject }] };
      }
      if (!this.writing) {
        if (this.timer) clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          void this.flush();
        }, JOURNAL_FLUSH_DELAY_MS);
      }
    });
  }

  private async flush(): Promise<void> {
    this.timer = null;
    if (this.writing || !this.pending) return;
    this.writing = true;
    const job = this.pending;
    this.pending = null;
    try {
      const storedAt = await this.writeWithRetry(job.userId, job.payload);
      job.waiters.forEach(({ resolve }) => resolve(storedAt));
    } catch (err) {
      job.waiters.forEach(({ reject }) => reject(err));
    } finally {
      this.writing = false;
      if (this.pending && !this.timer)
        this.timer = setTimeout(() => {
          void this.flush();
        }, JOURNAL_FLUSH_DELAY_MS);
    }
  }

  private async writeWithRetry(userId: string, payload: JournalPayload): Promise<number | null> {
    let activePayload = payload;
    let mergedAfterConflict = false;
    let last: DriveSyncError | null = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      const body = JSON.stringify(activePayload);
      const bytes = new TextEncoder().encode(body).byteLength;
      if (bytes > MAX_JOURNAL_BYTES)
        throw new DriveSyncError(413, `Journal payload is ${(bytes / 1024 / 1024).toFixed(2)} MB; the 4 MB sync limit was exceeded`, "payload_too_large");

      const headers: Record<string, string> = { "Content-Type": "application/json" };
      const expected = _lastKnownStoredAt ?? activePayload.storedAt ?? null;
      if (typeof expected === "number" && Number.isFinite(expected) && expected > 0) {
        headers["x-expected-stored-at"] = String(expected);
      }

      try {
        let res = await fetchWithTimeout("/api/drive/data", { method: "PUT", headers, body });
        if (res.status === 401 && _authSessionRefreshHandler) {
          const refreshed = await _authSessionRefreshHandler().catch(() => false);
          if (refreshed) {
            res = await fetchWithTimeout("/api/drive/data", { method: "PUT", headers, body });
          }
        }
        if (res.ok) {
          const json = (await res.json().catch(() => ({}))) as { storedAt?: number };
          if (json.storedAt) setLastKnownStoredAt(json.storedAt);
          return json.storedAt ?? null;
        }
        const detail = (await res.json().catch(() => ({}))) as {
          message?: string;
          detail?: string;
          error?: string;
          googleStatus?: number;
          currentStoredAt?: number | null;
          currentPayload?: JournalPayload | null;
        };

        // Optimistic concurrency conflict: merge latest Drive payload once and retry with fresh storedAt
        if (res.status === 409 && !mergedAfterConflict && detail.currentPayload) {
          mergedAfterConflict = true;
          activePayload = mergeJournalPayloads(activePayload, detail.currentPayload);
          const nextStoredAt = detail.currentStoredAt ?? detail.currentPayload.storedAt ?? null;
          if (nextStoredAt) {
            setLastKnownStoredAt(nextStoredAt);
            activePayload = { ...activePayload, storedAt: nextStoredAt };
          }
          saveJournalMirror(userId, activePayload);
          await set(journalKey(userId), activePayload).catch(() => undefined);
          continue;
        }

        const status = detail.googleStatus ?? res.status;
        last = new DriveSyncError(status, detail.message ?? `Drive write failed (${status})`, detail.detail ?? detail.error);
      } catch (err) {
        last = new DriveSyncError(0, err instanceof Error ? err.message : "Network error while saving to Drive", "network_error");
      }
      if (!last || (!RETRYABLE_STATUSES.has(last.status) && last.status !== 0) || attempt === 2) throw last;
      const delay = Math.min(2_500, 400 * 2 ** attempt) + Math.round(Math.random() * 150);
      await new Promise<void>((resolve) => setTimeout(resolve, delay));
    }
    throw last ?? new DriveSyncError(0, "Drive write failed", "unknown");
  }
}

const journalWriteQueue = new JournalWriteQueue();

/* ------------------------------ store switch ------------------------------ */

let impl: DataStore = new IdbDataStore();

export function setActiveStore(store: DataStore): void {
  impl = store;
}

export function getActiveStore(): DataStore {
  return impl;
}

export function resolveStore(): DataStore {
  return new IdbDataStore();
}

export const dataStore: DataStore = {
  get kind() {
    return impl.kind;
  },
  loadJournal: (userId, opts) => impl.loadJournal(userId, opts),
  saveJournal: (userId, payload) => impl.saveJournal(userId, payload),
  putImage: (imageId, blob) => impl.putImage(imageId, blob),
  getImage: (imageId) => impl.getImage(imageId),
  deleteImage: (imageId) => impl.deleteImage(imageId),
  putVideo: (videoId, blob) => impl.putVideo(videoId, blob),
  getVideo: (videoId) => impl.getVideo(videoId),
  deleteVideo: (videoId) => impl.deleteVideo(videoId),
  estimateUsage: () => impl.estimateUsage(),
};
