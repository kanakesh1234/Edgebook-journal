"use client";

import { create } from "zustand";
import type { Challenge, DisciplineRulesConfig, FeeLedgerEntry, JournalEntry, JournalSettings, NoTradeLog, PlaybookSetup, TradePlan, TradeReflection } from "./types";
import type { DailyNoteConfig, DailyNoteRecord } from "./daily-note";
import { normalizeDisciplineRules } from "./discipline-rules";
import { defaultSettings, reviewStatusOf } from "./types";
import {
  dataStore,
  DriveSyncError,
  getLastKnownStoredAt,
  getSyncStatus,
  hasPendingDriveSync,
  IdbDataStore,
  invalidatePrefetchJournal,
  isCloudWriteActive,
  loadJournalMirror,
  loadLocalJournalFallback,
  markPendingDriveSync,
  mergeJournalPayloads,
  saveJournalMirror,
  setActiveStore,
  setLastKnownStoredAt,
  setSyncPhase,
  type JournalPayload,
} from "./services/storage";
import { useUi } from "./ui-store";
import { auth, AuthError, type User } from "./services/auth";
import { dropImageUrl, primeImageUrl } from "./images";
import { dropVideoUrl, primeVideoUrl } from "./videos";
import { uid } from "./utils";
import { purgeTradeTraces } from "./cleanup";
import { syncAiBrainMemory } from "./ai-brain";
import { generateDemoEntries } from "./seed";
import {
  matchMacroEventsToTrade,
  mergeMacroCalendarEvents,
  type MacroCalendarEvent,
  type MacroCalendarStore,
} from "./macro-news";
import {
  computeTradeGapAndIndex,
  hydrateDailyPlansMap,
} from "./trade-timing";
import { migrateJournalEntries } from "./journal-migration";
import { toast } from "@/components/ui/toast";

export interface EntryDraft {
  date: string;
  pnl: number;
  rr: number | null;
  instrument: string;
  direction: "long" | "short" | null;
  setup: string;
  /** Canonical playbook setup reference. */
  setupId?: string;
  /** Optional setup quality grade (A+ / A / B / C). */
  setupQuality?: JournalEntry["setupQuality"];
  notes: string;
  images: JournalEntry["images"];
  videos?: JournalEntry["videos"];
  compareImage?: JournalEntry["compareImage"];
  challengeId?: string;
  tradeNumber?: 1 | 2 | null;
  entryTime?: string;
  exitTime?: string;
  entryPrice?: number | null;
  exitPrice?: number | null;
  stopLoss?: number | null;
  initialStopLoss?: number | null;
  stopAdjustments?: JournalEntry["stopAdjustments"];
  takeProfit?: number | null;
  maxProfit?: number | null;
  maxProfitPrice?: number | null;
  maxProfitAt?: number | null;
  maxLoss?: number | null;
  maxLossPrice?: number | null;
  maxLossAt?: number | null;
  exitReason?: JournalEntry["exitReason"];
  exitLinkedStopId?: string | null;
  profitLeftReasonKey?: JournalEntry["profitLeftReasonKey"];
  profitLeftReason?: string | null;
  quantity?: number | null;
  partialExits?: JournalEntry["partialExits"];
  linkedHedges?: JournalEntry["linkedHedges"];
  realizedPnl?: number | null;
  unrealizedPnl?: number | null;
  holdDuration?: string | null;
  holdMinutes?: number | null;
  holdTimeSource?: "auto" | "manual" | null;
  checklist?: JournalEntry["checklist"];
  /** Canonical pre-trade execution checklist — captured before recording. */
  preTradeChecklist?: JournalEntry["preTradeChecklist"];
  reflection?: JournalEntry["reflection"];
  review?: JournalEntry["review"];
  reviewStatus?: JournalEntry["reviewStatus"];
  planId?: string;
  /** NY trading date key referencing dailyPlans[planDate] (reactive carry-forward). */
  planDate?: string;
  /** Gap in ms since previous trade exit (or entry if exit missing). */
  gapFromPreviousMs?: number | null;
  /** 1-based index of this trade within the NY trading day. */
  tradeIndexOfDay?: number | null;
  /** True when logged without chart or autopsy details ("complete later"). */
  incomplete?: boolean;
  /** Stable broker order/position ID for capture deduplication. */
  brokerTradeId?: string;
  /** Origin of this trade record. */
  brokerSource?: JournalEntry["brokerSource"];
  /** Commissions / fees paid on this trade in account currency. */
  fees?: number | null;
  /** Lessons linked to this trade (references only). */
  lessonIds?: string[];
  /** Automatic macro economic calendar association (America/New_York, non-causal). */
  macroContext?: JournalEntry["macroContext"];
  tradeEvents?: JournalEntry["tradeEvents"];
  pricePath?: JournalEntry["pricePath"];
  postExitPath?: JournalEntry["postExitPath"];
  postExitWindowMinutes?: JournalEntry["postExitWindowMinutes"];
  lifecycleMetrics?: JournalEntry["lifecycleMetrics"];
}

interface AppState {
  status: "loading" | "authenticated" | "guest";
  user: User | null;
  entries: JournalEntry[];
  settings: JournalSettings;
  /** Explicit "no trade" day records (discipline system). */
  dayLogs: NoTradeLog[];
  /** Pre-trade plans — "what I intend to do if my setup appears". */
  plans: TradePlan[];
  /** Daily plans keyed by NY trading date (YYYY-MM-DD) for same-day carry-forward. */
  dailyPlans: Record<string, TradePlan>;
  /** Daily notes keyed by NY trading date (YYYY-MM-DD). */
  dailyNotes: Record<string, DailyNoteRecord>;
  /** Automatic background-synced macro economic calendar (historical + upcoming). */
  macroCalendar: MacroCalendarStore;
  upsertMacroCalendarEvents(
    incoming: MacroCalendarEvent[],
    meta?: { status?: "live" | "fallback" | "error"; error?: string | null },
  ): Promise<void>;

  init(externalUser?: User): Promise<void>;
  /** Local (dev) session lookup — used by the bootstrap for the email/password path. */
  localSession(): Promise<User | null>;
  signUp(name: string, email: string, password: string): Promise<void>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;

  createEntry(draft: EntryDraft, blobs?: Map<string, Blob>): Promise<JournalEntry>;
  updateEntry(id: string, draft: EntryDraft, blobs?: Map<string, Blob>): Promise<JournalEntry>;
  /**
   * Same as updateEntry, but returns as soon as the trade is updated on screen. Screenshots upload and the journal syncs in
   * the background (and stay safe in IndexedDB if offline until connectivity returns).
   */
  updateEntryFast(id: string, draft: EntryDraft, blobs?: Map<string, Blob>): Promise<JournalEntry>;
  deleteEntry(id: string): Promise<void>;
  deleteEntries(ids: string[]): Promise<number>;
  /** Re-file a trade under another challenge (or none) without touching its evidence, review or screenshots. */
  moveEntryToChallenge(entryId: string, challengeId: string | null): Promise<void>;

  saveReflection(entryId: string, reflection: TradeReflection): Promise<void>;
  setEntryLessons(entryId: string, lessonIds: string[]): Promise<void>;
  setLessonTrades(lessonId: string, tradeIds: string[]): Promise<void>;
  logNoTradeDay(date: string, reason?: string): Promise<void>;
  removeNoTradeDay(date: string): Promise<void>;

  savePlan(plan: TradePlan): Promise<void>;
  /** Save or update the canonical daily plan for `plan.date` (YYYY-MM-DD NY). */
  saveDailyPlan(plan: TradePlan): Promise<void>;
  /** Save or update a Daily Note for `note.date` (YYYY-MM-DD NY). Resolves true once persisted. */
  saveDailyNote(note: DailyNoteRecord): Promise<boolean>;
  /** Save editable Daily Note rules & mistake presets. */
  updateDailyNoteConfig(config: DailyNoteConfig): Promise<void>;
  /** Store an optional missed-setup chart image in IndexedDB + Drive. */
  saveMissedSetupImage(imageId: string, blob: Blob): Promise<void>;
  deletePlan(id: string): Promise<void>;
  linkPlanToTrade(planId: string, tradeId: string): Promise<void>;
  saveChallenge(challenge: Challenge): Promise<void>;
  deleteChallenge(id: string): Promise<number>;
  setPrimaryChallenge(id: string | null): Promise<void>;
  saveFeeEntry(entry: FeeLedgerEntry): Promise<void>;
  deleteFeeEntry(id: string): Promise<void>;
  dismissRenewal(challengeId: string, monthKey: string): Promise<void>;
  confirmRenewal(challenge: Challenge, date: string): Promise<FeeLedgerEntry>;
  saveSetup(setup: PlaybookSetup): Promise<void>;
  deleteSetup(id: string): Promise<void>;
  createEntries(drafts: EntryDraft[]): Promise<JournalEntry[]>;
  saveTradeReview(entryId: string, patch: { review?: JournalEntry["review"]; checklist?: JournalEntry["checklist"]; reflection?: JournalEntry["reflection"]; reviewStatus?: JournalEntry["reviewStatus"]; setupQuality?: JournalEntry["setupQuality"] }): Promise<void>;
  updateEntryLifecycle(
    entryId: string,
    patch: {
      tradeEvents?: JournalEntry["tradeEvents"];
      pricePath?: JournalEntry["pricePath"];
      postExitPath?: JournalEntry["postExitPath"];
      postExitWindowMinutes?: JournalEntry["postExitWindowMinutes"];
      lifecycleMetrics?: JournalEntry["lifecycleMetrics"];
    },
  ): Promise<void>;
  updateSettings(patch: Partial<JournalSettings>): Promise<void>;
  updateDisciplineRules(rules: DisciplineRulesConfig): Promise<void>;
  toggleManualRuleCheck(date: string, ruleId: string, value?: boolean): Promise<void>;
  setDayLimit(date: string, amount: number): Promise<boolean>;
  replaceJournal(payload: JournalPayload): Promise<void>;
  exportPayload(): JournalPayload;
  loadDemoData(): Promise<void>;
  refreshFromCloud(opts?: { silent?: boolean; force?: boolean }): Promise<boolean>;
  retryDriveSync(opts?: { silent?: boolean }): Promise<boolean>;
  backfillEntryTimesFromNotes(): Promise<number>;
}

let _persistFailedAt = 0;
let _lastPersistStatus = 0;
let _loadFailed = false;
let _lastFailureToastAt = 0;

function isPermanentClientRejection(status: number): boolean {
  return status >= 400 && status < 500 && status !== 408 && status !== 429;
}
let _retryTimer: number | null = null;
let _retryAttempt = 0;
let _refreshInFlight: Promise<boolean> | null = null;

/** True on the login/OAuth screens — data-layer toasts must never appear there. */
function onAuthScreen(): boolean {
  return typeof window !== "undefined" && window.location.pathname.startsWith("/login");
}

/** True when a persistence (Drive sync) failure happened at or after `since`. */
export function persistFailedSince(since: number): boolean {
  return _persistFailedAt >= since;
}

/**
 * True while the cloud journal could not be loaded AND no local browser cache mirror exists.
 */
export function hasLoadFailed(): boolean {
  return _loadFailed;
}

function clearRetrySchedule(): void {
  if (_retryTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(_retryTimer);
    _retryTimer = null;
  }
  _retryAttempt = 0;
}

function scheduleDriveRetry(): void {
  if (typeof window === "undefined" || _retryTimer !== null) return;
  const delay = Math.min(30_000, 4_000 * 2 ** _retryAttempt);
  _retryAttempt = Math.min(4, _retryAttempt + 1);
  _retryTimer = window.setTimeout(() => {
    _retryTimer = null;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const { user, status } = useApp.getState();
    if (status !== "authenticated" || !user) return;
    if (!hasPendingDriveSync(user.id) && _persistFailedAt === 0) return;
    void useApp.getState().retryDriveSync({ silent: true });
  }, delay);
}

type PersistArgs = [
  userId: string,
  entries: JournalEntry[],
  settings: JournalSettings,
  dayLogs: NoTradeLog[],
  plans: TradePlan[],
  opts?: { silent?: boolean },
];
type PersistWaiter = { resolve: () => void; reject: (err: unknown) => void };
let _writeChain: Promise<void> = Promise.resolve();
let _pendingWrite: { args: PersistArgs; waiters: PersistWaiter[] } | null = null;

async function runPendingWrite(): Promise<void> {
  const job = _pendingWrite;
  _pendingWrite = null;
  if (!job) return;
  try {
    await persistNow(...job.args);
    job.waiters.forEach((w) => w.resolve());
  } catch (err) {
    job.waiters.forEach((w) => w.reject(err));
  }
}

function persist(
  userId: string,
  entries: JournalEntry[],
  settings: JournalSettings,
  dayLogs: NoTradeLog[],
  plans: TradePlan[],
  opts?: { silent?: boolean },
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const args: PersistArgs = [userId, entries, settings, dayLogs, plans, opts];
    if (_pendingWrite) {
      _pendingWrite.args = args;
      _pendingWrite.waiters.push({ resolve, reject });
      return;
    }
    _pendingWrite = { args, waiters: [{ resolve, reject }] };
    _writeChain = _writeChain.then(runPendingWrite, runPendingWrite);
  });
}

const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
let _deletedEntryIds: Record<string, number> = {};
let _deletedPlanIds: Record<string, number> = {};
let _deletedDayLogs: Record<string, number> = {};
let _deletedSetupIds: Record<string, number> = {};
let _deletedChallengeIds: Record<string, number> = {};
function pruneTombstones(raw?: Record<string, number>): Record<string, number> {
  const cutoff = Date.now() - TOMBSTONE_TTL_MS;
  const out: Record<string, number> = {};
  for (const [id, ts] of Object.entries(raw ?? {})) {
    if (typeof ts === "number" && Number.isFinite(ts) && ts >= cutoff) out[id] = ts;
  }
  return out;
}
function tombstoneFields(): Pick<
  JournalPayload,
  "deletedEntryIds" | "deletedPlanIds" | "deletedDayLogs" | "deletedSetupIds" | "deletedChallengeIds"
> {
  const entries = pruneTombstones(_deletedEntryIds);
  const plans = pruneTombstones(_deletedPlanIds);
  const days = pruneTombstones(_deletedDayLogs);
  const setups = pruneTombstones(_deletedSetupIds);
  const challenges = pruneTombstones(_deletedChallengeIds);
  _deletedEntryIds = entries;
  _deletedPlanIds = plans;
  _deletedDayLogs = days;
  _deletedSetupIds = setups;
  _deletedChallengeIds = challenges;
  return {
    ...(Object.keys(entries).length > 0 ? { deletedEntryIds: entries } : {}),
    ...(Object.keys(plans).length > 0 ? { deletedPlanIds: plans } : {}),
    ...(Object.keys(days).length > 0 ? { deletedDayLogs: days } : {}),
    ...(Object.keys(setups).length > 0 ? { deletedSetupIds: setups } : {}),
    ...(Object.keys(challenges).length > 0 ? { deletedChallengeIds: challenges } : {}),
  };
}

function recordDriveFailure(userId: string, description: string, silent?: boolean): void {
  _persistFailedAt = Date.now();
  markPendingDriveSync(userId, true);
  scheduleDriveRetry();
  const now = Date.now();
  if (!silent && !onAuthScreen() && now - _lastFailureToastAt > 25_000) {
    _lastFailureToastAt = now;
    toast.error(
      "Saved locally — sync failed",
      description,
      { label: "Retry now", onClick: () => { void useApp.getState().retryDriveSync(); } },
    );
  }
}

async function persistNow(
  userId: string,
  entries: JournalEntry[],
  settings: JournalSettings,
  dayLogs: NoTradeLog[],
  plans: TradePlan[],
  opts?: { silent?: boolean },
) {
  if (_loadFailed && dataStore.kind === "cloud") {
    if (!onAuthScreen()) {
      toast.error(
        "Save blocked — journal not loaded",
        "Google Drive data hasn't been loaded in this tab, so writing is disabled to protect your trades. Reload the page.",
      );
    }
    return;
  }

  let syncedSettings = settings;
  try {
    syncedSettings = {
      ...settings,
      aiBrain: syncAiBrainMemory(entries, plans, settings.playbook ?? [], settings.aiBrain),
    };
  } catch {
    syncedSettings = settings;
  }

  const { macroCalendar, dailyPlans, dailyNotes } = useApp.getState();
  const payload: JournalPayload = {
    entries,
    settings: syncedSettings,
    dayLogs,
    plans,
    ...(Object.keys(dailyPlans).length > 0 ? { dailyPlans } : {}),
    ...(Object.keys(dailyNotes).length > 0 ? { dailyNotes } : {}),
    ...(macroCalendar.events.length > 0 || macroCalendar.lastSyncedAt ? { macroCalendar } : {}),
    version: 2,
    ...tombstoneFields(),
  };
  // Always save immediately to local mirror so browser cache is up-to-date even before network calls start
  saveJournalMirror(userId, payload);

  try {
    await dataStore.saveJournal(userId, payload);
    _persistFailedAt = 0;
    _lastPersistStatus = 0;
    _lastFailureToastAt = 0;
    clearRetrySchedule();
  } catch (err) {
    const syncError = err instanceof DriveSyncError ? err : null;
    _lastPersistStatus = syncError?.status ?? 0;
    const status = syncError?.status || (err instanceof Error && err.message.includes(":") ? err.message.split(":")[1] : "");
    const detailMsg = syncError?.message || (err instanceof Error ? err.message : "");
    recordDriveFailure(
      userId,
      detailMsg
        ? `${detailMsg}. Pending write is preserved locally and will retry automatically.`
        : status
          ? `Drive error ${status}. Pending write is preserved locally and will retry automatically.`
          : "Saved safely in browser cache. Drive sync will retry automatically.",
      opts?.silent,
    );
  }
}

async function dropEntryImages(list: JournalEntry[]) {
  const imgs = list.flatMap((e) => [...e.images, ...(e.compareImage ? [e.compareImage] : [])]);
  const vids = list.flatMap((e) => e.videos ?? []);
  await Promise.all([
    ...imgs.map(async (img) => {
      try { await dataStore.deleteImage(img.id); } catch { /* orphaned blob is harmless */ }
      dropImageUrl(img.id);
    }),
    ...vids.map(async (vid) => {
      try { await dataStore.deleteVideo(vid.id); } catch { /* orphaned blob is harmless */ }
      dropVideoUrl(vid.id);
    }),
  ]);
}

function isVideoBlob(id: string, blob: Blob, draft: EntryDraft): boolean {
  return Boolean(draft.videos?.some((v) => v.id === id)) || blob.type.startsWith("video/") || id.startsWith("vid_");
}

export const useApp = create<AppState>((set, get) => ({
  status: "loading",
  user: null,
  entries: [],
  settings: defaultSettings(),
  dayLogs: [],
  plans: [],
  dailyPlans: {},
  dailyNotes: {},
  macroCalendar: { events: [] },

  async upsertMacroCalendarEvents(incoming, meta) {
    const { user, entries, settings, dayLogs, plans, macroCalendar } = get();
    const now = Date.now();
    const mergedEvents = incoming.length > 0
      ? mergeMacroCalendarEvents(macroCalendar.events, incoming)
      : macroCalendar.events;
    const nextCal: MacroCalendarStore = {
      events: mergedEvents,
      lastSyncedAt: meta?.status === "live" ? now : macroCalendar.lastSyncedAt,
      lastStatus: meta?.status ?? macroCalendar.lastStatus,
      lastError: meta?.error !== undefined ? meta.error : macroCalendar.lastError ?? null,
    };
    set({ macroCalendar: nextCal });
    // Only persist to IndexedDB/Drive when live events were merged or updated
    if (user && incoming.length > 0 && meta?.status === "live") {
      await persist(user.id, entries, settings, dayLogs, plans, { silent: true });
    }
  },

  async init(externalUser?: User) {
    const user = externalUser ?? (await auth.getSession());
    if (!user) {
      set({ status: "guest", user: null, entries: [], settings: defaultSettings(), dayLogs: [], plans: [], dailyPlans: {}, dailyNotes: {}, macroCalendar: { events: [] } });
      return;
    }
    let payload: JournalPayload | null = null;
    try {
      payload = await dataStore.loadJournal(user.id);
      _loadFailed = false;
    } catch {
      const mirror = await loadLocalJournalFallback(user.id);
      if (mirror) {
        // Offline or Drive temporarily unreachable, but we have the browser cache mirror!
        // Allow full offline operation using the local cache mirror and auto-sync when online.
        payload = mirror;
        _loadFailed = false;
        if (!onAuthScreen()) {
          toast.info(
            "Working offline from browser cache",
            "Your journal is loaded from local cache. Any new plans or trades will sync to Google Drive automatically when internet returns.",
          );
        }
      } else {
        _loadFailed = true;
        if (!onAuthScreen()) {
          toast.error(
            "Google Drive could not be read",
            "Showing an empty view for safety — changes are disabled until your journal loads. Reload to retry.",
          );
        }
      }
    }

    _deletedEntryIds = pruneTombstones(payload?.deletedEntryIds);
    _deletedPlanIds = pruneTombstones(payload?.deletedPlanIds);
    _deletedDayLogs = pruneTombstones(payload?.deletedDayLogs);
    _deletedSetupIds = pruneTombstones(payload?.deletedSetupIds);
    _deletedChallengeIds = pruneTombstones(payload?.deletedChallengeIds);

    const loadedEntries = migrateJournalEntries(payload?.entries);
    const loadedPlans = payload?.plans ?? [];
    const loadedDailyPlans = hydrateDailyPlansMap(loadedPlans, payload?.dailyPlans);
    const baseSettings = { ...defaultSettings(), ...(payload?.settings ?? {}) };
    const syncedSettings: JournalSettings = {
      ...baseSettings,
      aiBrain: syncAiBrainMemory(loadedEntries, loadedPlans, baseSettings.playbook ?? [], baseSettings.aiBrain),
    };
    set({
      status: "authenticated",
      user,
      entries: loadedEntries,
      settings: syncedSettings,
      dayLogs: payload?.dayLogs ?? [],
      plans: loadedPlans,
      dailyPlans: loadedDailyPlans,
      dailyNotes: payload?.dailyNotes ?? {},
      macroCalendar: payload?.macroCalendar ?? { events: [] },
    });
    if (dataStore.kind === "cloud" && hasPendingDriveSync(user.id)) {
      void get().refreshFromCloud({ silent: true, force: true });
    }
  },

  async localSession() {
    return auth.getSession();
  },

  async signUp(name, email, password) {
    try {
      const user = await auth.signUp(name, email, password);
      setActiveStore(new IdbDataStore());
      _loadFailed = false;
      _persistFailedAt = 0;
      clearRetrySchedule();
      const initialSettings = { ...defaultSettings(), traderName: user.name };
      await persist(user.id, [], initialSettings, [], []);
      set({
        status: "authenticated",
        user,
        entries: [],
        settings: initialSettings,
        dayLogs: [],
        plans: [],
        dailyPlans: {},
        dailyNotes: {},
        macroCalendar: { events: [] },
      });
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError("storage", "Could not create the account on this device.");
    }
  },

  async signIn(email, password) {
    const user = await auth.signIn(email, password);
    setActiveStore(new IdbDataStore());
    _loadFailed = false;
    _persistFailedAt = 0;
    clearRetrySchedule();
    const payload = (await dataStore.loadJournal(user.id)) ?? { entries: [], settings: defaultSettings() };
    const loadedEntries = migrateJournalEntries(payload.entries);
    const loadedPlans = payload.plans ?? [];
    const loadedDailyPlans = hydrateDailyPlansMap(loadedPlans, payload.dailyPlans);
    const baseSettings = { ...defaultSettings(), ...(payload.settings ?? {}) };
    const syncedSettings: JournalSettings = {
      ...baseSettings,
      aiBrain: syncAiBrainMemory(loadedEntries, loadedPlans, baseSettings.playbook ?? [], baseSettings.aiBrain),
    };
    set({
      status: "authenticated",
      user,
      entries: loadedEntries,
      settings: syncedSettings,
      dayLogs: payload.dayLogs ?? [],
      plans: loadedPlans,
      dailyPlans: loadedDailyPlans,
      dailyNotes: payload.dailyNotes ?? {},
      macroCalendar: payload.macroCalendar ?? { events: [] },
    });
  },

  async signOut() {
    await auth.signOut();
    try {
      await fetch("/api/auth/google/signout", { method: "POST" });
    } catch {
      /* offline */
    }
    _loadFailed = false;
    _persistFailedAt = 0;
    clearRetrySchedule();
    _deletedEntryIds = {};
    _deletedPlanIds = {};
    _deletedDayLogs = {};
    _deletedSetupIds = {};
    _deletedChallengeIds = {};
    invalidatePrefetchJournal();
    setActiveStore(new IdbDataStore());
    useUi.getState().setDriveStatus("connecting");
    set({
      status: "guest",
      user: null,
      entries: [],
      settings: defaultSettings(),
      dayLogs: [],
      plans: [],
      dailyPlans: {},
      dailyNotes: {},
      macroCalendar: { events: [] },
    });
  },

  async createEntry(draft, blobs) {
    const { user } = get();
    if (!user) throw new Error("Not signed in");
    if (blobs && blobs.size > 0) {
      for (const [id, blob] of blobs) {
        if (isVideoBlob(id, blob, draft)) primeVideoUrl(id, blob);
        else primeImageUrl(id, blob);
      }
      await Promise.all(
        [...blobs].map(async ([id, blob]) => {
          try {
            if (isVideoBlob(id, blob, draft)) await dataStore.putVideo(id, blob);
            else await dataStore.putImage(id, blob);
          } catch (err) {
            if (err instanceof DriveSyncError && err.status === 400) throw err;
          }
        }),
      );
    }

    const { entries, settings, dayLogs, plans, dailyPlans, macroCalendar } = get();
    if (draft.brokerTradeId) {
      const existingByBroker = entries.find((e) => e.brokerTradeId === draft.brokerTradeId);
      if (existingByBroker) {
        const updated: JournalEntry = { ...existingByBroker, ...draft, updatedAt: Date.now() };
        const next = entries.map((e) => (e.id === existingByBroker.id ? updated : e));
        set({ entries: next });
        await persist(user.id, next, settings, dayLogs, plans);
        return updated;
      }
    }
    const autoMacroContext =
      draft.macroContext !== undefined
        ? draft.macroContext
        : matchMacroEventsToTrade({
            date: draft.date,
            entryTime: draft.entryTime,
            exitTime: draft.exitTime,
            instrument: draft.instrument,
            events: macroCalendar.events,
          });
    const dayPlan = dailyPlans[draft.date];
    const now = Date.now();
    const timing = computeTradeGapAndIndex(entries, {
      date: draft.date,
      entryTime: draft.entryTime,
      createdAt: now,
    });
    const enrichedDraft: EntryDraft = {
      ...draft,
      planDate: draft.planDate ?? (dayPlan ? draft.date : undefined),
      planId: draft.planId ?? dayPlan?.id,
      gapFromPreviousMs: draft.gapFromPreviousMs !== undefined ? draft.gapFromPreviousMs : timing.gapFromPreviousMs,
      tradeIndexOfDay: draft.tradeIndexOfDay !== undefined ? draft.tradeIndexOfDay : timing.tradeIndexOfDay,
      ...(autoMacroContext ? { macroContext: autoMacroContext } : {}),
    };
    const isSharedDailyPlan = Boolean(dayPlan && enrichedDraft.planId === dayPlan.id);
    const existingByPlan = !isSharedDailyPlan && enrichedDraft.planId
      ? entries.find((e) => e.planId === enrichedDraft.planId)
      : undefined;
    if (existingByPlan) {
      const updated: JournalEntry = { ...existingByPlan, ...enrichedDraft, updatedAt: now };
      const next = entries.map((e) => (e.id === existingByPlan.id ? updated : e));
      set({ entries: next });
      await persist(user.id, next, settings, dayLogs, plans);
      return updated;
    }

    const entry: JournalEntry = {
      id: uid("e"),
      ...enrichedDraft,
      reviewStatus: enrichedDraft.reviewStatus ?? "not_reviewed",
      createdAt: now,
      updatedAt: now,
    };
    const next = [...entries, entry];
    let plansNext = plans;
    if (draft.planId) {
      plansNext = plans.map((p) =>
        p.id === draft.planId ? { ...p, status: "executed" as const, linkedTradeId: entry.id, updatedAt: Date.now() } : p,
      );
    }

    const nextDayLogs = dayLogs.some((d) => d.date === draft.date)
      ? dayLogs.filter((d) => d.date !== draft.date)
      : dayLogs;
    set({
      entries: next,
      ...(plansNext !== plans ? { plans: plansNext } : {}),
      ...(nextDayLogs !== dayLogs ? { dayLogs: nextDayLogs } : {}),
    });
    await persist(user.id, next, settings, nextDayLogs, plansNext);
    return entry;
  },

  async updateEntry(id, draft, blobs) {
    const { user } = get();
    if (!user) throw new Error("Not signed in");

    const before = get().entries.find((e) => e.id === id);
    if (!before) throw new Error("Entry not found");

    if (blobs && blobs.size > 0) {
      for (const [mediaId, blob] of blobs) {
        if (isVideoBlob(mediaId, blob, draft)) primeVideoUrl(mediaId, blob);
        else primeImageUrl(mediaId, blob);
      }
      await Promise.all(
        [...blobs].map(async ([mediaId, blob]) => {
          try {
            if (isVideoBlob(mediaId, blob, draft)) await dataStore.putVideo(mediaId, blob);
            else await dataStore.putImage(mediaId, blob);
          } catch (err) {
            if (err instanceof DriveSyncError && err.status === 400) throw err;
          }
        }),
      );
    }

    const detached = [...before.images, ...(before.compareImage ? [before.compareImage] : [])]
      .filter((img) => !draft.images.some((i) => i.id === img.id) && draft.compareImage?.id !== img.id);
    const detachedVideos = (before.videos ?? []).filter((v) => !(draft.videos ?? []).some((x) => x.id === v.id));
    await Promise.all([
      ...detached.map(async (img) => {
        try { await dataStore.deleteImage(img.id); } catch { /* ignore */ }
        dropImageUrl(img.id);
      }),
      ...detachedVideos.map(async (vid) => {
        try { await dataStore.deleteVideo(vid.id); } catch { /* ignore */ }
        dropVideoUrl(vid.id);
      }),
    ]);

    const { entries, settings, dayLogs, plans, macroCalendar } = get();
    const prev = entries.find((e) => e.id === id);
    if (!prev) throw new Error("Entry not found");
    const autoMacroContext =
      draft.macroContext !== undefined
        ? draft.macroContext
        : matchMacroEventsToTrade({
            date: draft.date,
            entryTime: draft.entryTime,
            exitTime: draft.exitTime,
            instrument: draft.instrument,
            events: macroCalendar.events,
          });
    const updated: JournalEntry = {
      ...prev,
      ...draft,
      ...(autoMacroContext ? { macroContext: autoMacroContext } : { macroContext: prev.macroContext }),
      updatedAt: Date.now(),
    };
    const next = entries.map((e) => (e.id === id ? updated : e));
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, plans);
    return updated;
  },

  async updateEntryFast(id, draft, blobs) {
    const { user } = get();
    if (!user) throw new Error("Not signed in");
    const before = get().entries.find((e) => e.id === id);
    if (!before) throw new Error("Entry not found");

    if (blobs) {
      for (const [mediaId, blob] of blobs) {
        if (isVideoBlob(mediaId, blob, draft)) primeVideoUrl(mediaId, blob);
        else primeImageUrl(mediaId, blob);
      }
    }
    const apply = (e: JournalEntry): JournalEntry => ({ ...e, ...draft, updatedAt: Date.now() });
    const updated = apply(before);
    set({ entries: get().entries.map((e) => (e.id === id ? apply(e) : e)) });

    await (async () => {
      const invalid = new Set<string>();
      if (blobs) {
        await Promise.all(
          [...blobs].map(async ([mediaId, blob]) => {
            try {
              if (isVideoBlob(mediaId, blob, draft)) await dataStore.putVideo(mediaId, blob);
              else await dataStore.putImage(mediaId, blob);
            } catch (err) {
              if (err instanceof DriveSyncError && err.status === 400) invalid.add(mediaId);
            }
          }),
        );
      }
      const detached = [...before.images, ...(before.compareImage ? [before.compareImage] : [])]
        .filter((img) => !draft.images.some((i) => i.id === img.id) && draft.compareImage?.id !== img.id);
      const detachedVideos = (before.videos ?? []).filter((v) => !(draft.videos ?? []).some((x) => x.id === v.id));
      await Promise.all([
        ...detached.map(async (img) => { try { await dataStore.deleteImage(img.id); } catch { /* ignore */ } dropImageUrl(img.id); }),
        ...detachedVideos.map(async (vid) => { try { await dataStore.deleteVideo(vid.id); } catch { /* ignore */ } dropVideoUrl(vid.id); }),
      ]);
      if (invalid.size > 0) {
        set({ entries: get().entries.map((e) => (e.id === id ? { ...e, images: e.images.filter((i) => !invalid.has(i.id)) } : e)) });
        toast.error("Invalid chart image", "One of the files could not be saved as JPEG.");
      }
      const { entries, settings, dayLogs, plans } = get();
      await persist(user.id, entries, settings, dayLogs, plans);
    })();
    return updated;
  },

  async deleteEntry(id) {
    await get().deleteEntries([id]);
  },

  async deleteEntries(ids) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const idSet = new Set(ids);
    const targets = entries.filter((e) => idSet.has(e.id));
    if (targets.length === 0) return 0;
    await dropEntryImages(targets);
    const deletedAt = Date.now();
    const nextTombstones = pruneTombstones(_deletedEntryIds);
    for (const id of idSet) nextTombstones[id] = deletedAt;
    _deletedEntryIds = nextTombstones;
    const nextEntries = entries.filter((e) => !idSet.has(e.id));
    const cleaned = purgeTradeTraces(idSet, settings, plans);
    set({ entries: nextEntries, settings: cleaned.settings, plans: cleaned.plans });
    await persist(user.id, nextEntries, cleaned.settings, dayLogs, cleaned.plans);
    return targets.length;
  },

  async saveReflection(entryId, reflection) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const prev = entries.find((e) => e.id === entryId);
    if (!prev) throw new Error("Entry not found");
    const updated: JournalEntry = { ...prev, reflection, reviewStatus: reviewStatusOf({ ...prev, reflection }), updatedAt: Date.now() };
    const next = entries.map((e) => (e.id === entryId ? updated : e));
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, get().plans);
  },

  async setEntryLessons(entryId, lessonIds) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const prev = entries.find((e) => e.id === entryId);
    if (!prev) throw new Error("Entry not found");
    const snapshotEntries = entries;
    const clean = [...new Set(lessonIds.filter((x) => typeof x === "string" && x))].slice(0, 20);
    const { lessonIds: _old, ...rest } = prev;
    void _old;
    const updated: JournalEntry = { ...rest, ...(clean.length ? { lessonIds: clean } : {}), updatedAt: Date.now() };
    const next = entries.map((e) => (e.id === entryId ? updated : e));
    const before = Date.now();
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, plans);
    if (persistFailedSince(before) && isPermanentClientRejection(_lastPersistStatus)) {
      set({ entries: snapshotEntries });
    }
  },

  async setLessonTrades(lessonId, tradeIds) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const want = new Set(tradeIds);
    let changed = false;
    const next = entries.map((e) => {
      const has = !!e.lessonIds?.includes(lessonId);
      if (has === want.has(e.id)) return e;
      changed = true;
      const rest = (e.lessonIds ?? []).filter((x) => x !== lessonId);
      const ids = has ? rest : [...rest, lessonId].slice(0, 20);
      const { lessonIds: _old, ...base } = e;
      void _old;
      return { ...base, ...(ids.length ? { lessonIds: ids } : {}), updatedAt: Date.now() } as JournalEntry;
    });
    if (!changed) return;
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, plans);
  },

  async logNoTradeDay(date, reason) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    if (entries.some((e) => e.date === date)) return;
    if (dayLogs.some((d) => d.date === date)) return;
    delete _deletedDayLogs[date];
    const next = [...dayLogs, { date, reason: reason?.trim() || undefined, createdAt: Date.now() }];
    set({ dayLogs: next });
    await persist(user.id, entries, settings, next, plans);
  },

  async removeNoTradeDay(date) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    _deletedDayLogs[date] = Date.now();
    const next = dayLogs.filter((d) => d.date !== date);
    set({ dayLogs: next });
    await persist(user.id, entries, settings, next, plans);
  },

  async savePlan(plan) {
    const { user, entries, settings, dayLogs, plans, dailyPlans } = get();
    if (!user) throw new Error("Not signed in");
    delete _deletedPlanIds[plan.id];
    const exists = plans.some((p) => p.id === plan.id);
    const next = exists ? plans.map((p) => (p.id === plan.id ? plan : p)) : [...plans, plan];
    const nextDailyPlans = plan.date ? { ...dailyPlans, [plan.date]: plan } : dailyPlans;
    set({ plans: next, dailyPlans: nextDailyPlans });
    await persist(user.id, entries, settings, dayLogs, next);
  },

  async saveDailyPlan(plan) {
    const { user, entries, settings, dayLogs, plans, dailyPlans } = get();
    if (!user) throw new Error("Not signed in");
    delete _deletedPlanIds[plan.id];
    const stamped: TradePlan = { ...plan, updatedAt: Date.now() };
    const exists = plans.some((p) => p.id === stamped.id);
    const nextPlans = exists ? plans.map((p) => (p.id === stamped.id ? stamped : p)) : [...plans, stamped];
    const nextDailyPlans = { ...dailyPlans, [stamped.date]: stamped };
    set({ plans: nextPlans, dailyPlans: nextDailyPlans });
    await persist(user.id, entries, settings, dayLogs, nextPlans);
  },

  async saveDailyNote(note) {
    const { user, entries, settings, dayLogs, plans, dailyNotes } = get();
    const stamped: DailyNoteRecord = { ...note, updatedAt: Date.now() };
    const nextNotes = { ...dailyNotes, [stamped.date]: stamped };
    set({ dailyNotes: nextNotes });
    if (!user) return false;
    const before = Date.now();
    await persist(user.id, entries, settings, dayLogs, plans, { silent: true });
    // Succeeds if local write completed (offline or synced to Drive)
    return !persistFailedSince(before) || (typeof navigator !== "undefined" && navigator.onLine === false);
  },

  async updateDailyNoteConfig(config) {
    const { user, entries, settings, dayLogs, plans } = get();
    const stamped: DailyNoteConfig = { ...config, updatedAt: Date.now() };
    const next = { ...settings, dailyNoteConfig: stamped };
    set({ settings: next });
    if (!user) return;
    await persist(user.id, entries, next, dayLogs, plans, { silent: true });
  },

  async saveMissedSetupImage(imageId, blob) {
    primeImageUrl(imageId, blob);
    try {
      await dataStore.putImage(imageId, blob);
    } catch (err) {
      if (err instanceof DriveSyncError && err.status === 400) throw err;
    }
  },

  async deletePlan(id) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    _deletedPlanIds[id] = Date.now();
    const next = plans.filter((p) => p.id !== id);
    const nextEntries = entries.some((e) => e.planId === id)
      ? entries.map((e) => (e.planId === id ? { ...e, planId: undefined, updatedAt: Date.now() } : e))
      : entries;
    set({ plans: next, ...(nextEntries !== entries ? { entries: nextEntries } : {}) });
    await persist(user.id, nextEntries, settings, dayLogs, next);
  },

  async linkPlanToTrade(planId, tradeId) {
    const { user, plans, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const next = plans.map((p) => (p.id === planId ? { ...p, status: "executed" as const, linkedTradeId: tradeId, updatedAt: Date.now() } : p));
    set({ plans: next });
    const entry = entries.find((e) => e.id === tradeId);
    if (entry) {
      const nextEntries = entries.map((e) => (e.id === tradeId ? { ...e, planId } : e));
      set({ entries: nextEntries });
      await persist(user.id, nextEntries, settings, dayLogs, next);
    } else {
      await persist(user.id, entries, settings, dayLogs, next);
    }
  },

  async moveEntryToChallenge(entryId, challengeId) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const prev = entries.find((e) => e.id === entryId);
    if (!prev) throw new Error("Entry not found");
    if ((prev.challengeId ?? null) === challengeId) return; // already filed there

    const nextEntries = entries.map((e) =>
      e.id === entryId ? { ...e, challengeId: challengeId ?? undefined, updatedAt: Date.now() } : e,
    );

    // Keep the executed plan in step with its trade: move the linked plan only when it
    // shared the trade's old challenge (they were created together in the same scope).
    let nextPlans = plans;
    if (prev.planId) {
      const plan = plans.find((p) => p.id === prev.planId);
      if (plan && (plan.challengeId ?? null) === (prev.challengeId ?? null)) {
        nextPlans = plans.map((p) =>
          p.id === plan.id ? { ...p, challengeId: challengeId ?? undefined, updatedAt: Date.now() } : p,
        );
      }
    }

    set({ entries: nextEntries, plans: nextPlans });
    await persist(user.id, nextEntries, settings, dayLogs, nextPlans);
  },

  async saveChallenge(challenge) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    delete _deletedChallengeIds[challenge.id];
    const stamped: Challenge = { ...challenge, updatedAt: Date.now() };
    const existing = settings.challenges ?? [];
    const challenges = existing.some((c) => c.id === challenge.id)
      ? existing.map((c) => (c.id === challenge.id ? stamped : c))
      : [...existing, stamped];
    const next = { ...settings, challenges };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async deleteChallenge(id) {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const doomed = entries.filter((e) => e.challengeId === id);
    const doomedIds = new Set(doomed.map((e) => e.id));
    await dropEntryImages(doomed);
    const deletedAt = Date.now();
    _deletedChallengeIds[id] = deletedAt;
    for (const eid of doomedIds) _deletedEntryIds[eid] = deletedAt;
    for (const p of plans) {
      if (p.challengeId === id) _deletedPlanIds[p.id] = deletedAt;
    }
    const nextEntries = entries.filter((e) => !doomedIds.has(e.id));
    const cleaned = purgeTradeTraces(doomedIds, settings, plans);
    const nextPlans = cleaned.plans.filter((p) => p.challengeId !== id);
    const nextFeeLedger = (settings.feeLedger ?? []).filter((f) => f.challengeId !== id);
    const next = {
      ...cleaned.settings,
      challenges: (settings.challenges ?? []).filter((c) => c.id !== id),
      feeLedger: nextFeeLedger,
      primaryChallengeId: settings.primaryChallengeId === id ? null : settings.primaryChallengeId,
    };
    set({ entries: nextEntries, settings: next, plans: nextPlans });
    await persist(user.id, nextEntries, next, dayLogs, nextPlans);
    return doomed.length;
  },

  async setPrimaryChallenge(id) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) return;
    const next = { ...settings, primaryChallengeId: id };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async saveFeeEntry(entry) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const stamped: FeeLedgerEntry = { ...entry, updatedAt: Date.now() };
    const existing = settings.feeLedger ?? [];
    const feeLedger = existing.some((f) => f.id === entry.id)
      ? existing.map((f) => (f.id === entry.id ? stamped : f))
      : [...existing, stamped];
    const next = { ...settings, feeLedger };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async deleteFeeEntry(id) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const feeLedger = (settings.feeLedger ?? []).filter((f) => f.id !== id);
    const next = { ...settings, feeLedger };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async dismissRenewal(challengeId, monthKey) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) return;
    const dismissedRenewals = {
      ...(settings.dismissedRenewals ?? {}),
      [`${challengeId}:${monthKey}`]: monthKey,
    };
    const next = { ...settings, dismissedRenewals };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async confirmRenewal(challenge, date) {
    const now = Date.now();
    const entry: FeeLedgerEntry = {
      id: uid(`fee_${now.toString(36)}`),
      kind: "subscription",
      amount: challenge.billingAmount && challenge.billingAmount > 0 ? challenge.billingAmount : 0,
      date,
      challengeId: challenge.id,
      firmName: challenge.firmName ?? challenge.name,
      note: `Monthly renewal · ${challenge.name}`,
      autoSource: "renewal",
      createdAt: now,
      updatedAt: now,
    };
    await get().saveFeeEntry(entry);
    return entry;
  },

  async saveSetup(setup) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    delete _deletedSetupIds[setup.id];
    const playbook = settings.playbook ?? [];
    const exists = playbook.some((s) => s.id === setup.id);
    const saved: PlaybookSetup = {
      ...setup,
      version: exists ? (setup.version ?? 1) + 1 : setup.version ?? 1,
      updatedAt: Date.now(),
      createdAt: setup.createdAt ?? Date.now(),
    };
    const nextPlaybook = exists ? playbook.map((s) => (s.id === setup.id ? saved : s)) : [...playbook, saved];
    const next = { ...settings, playbook: nextPlaybook };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async deleteSetup(id) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    _deletedSetupIds[id] = Date.now();
    const playbook = (settings.playbook ?? []).filter((s) => s.id !== id);
    const next = { ...settings, playbook };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async createEntries(drafts) {
    const { user, entries, settings, dayLogs, plans, dailyPlans } = get();
    if (!user) throw new Error("Not signed in");
    if (drafts.length === 0) return [];
    const now = Date.now();
    const seenBrokerIds = new Set(entries.map((e) => e.brokerTradeId).filter(Boolean));
    const running = [...entries];
    const created: JournalEntry[] = [];
    drafts.forEach((draft, i) => {
      if (draft.brokerTradeId && seenBrokerIds.has(draft.brokerTradeId)) return;
      if (draft.brokerTradeId) seenBrokerIds.add(draft.brokerTradeId);
      const dayPlan = dailyPlans[draft.date];
      const timing = computeTradeGapAndIndex(running, {
        date: draft.date,
        entryTime: draft.entryTime,
        createdAt: now + i,
      });
      const entry: JournalEntry = {
        id: uid(`e${now.toString(36)}-${i}`),
        ...draft,
        planDate: draft.planDate ?? (dayPlan ? draft.date : undefined),
        planId: draft.planId ?? dayPlan?.id,
        gapFromPreviousMs: draft.gapFromPreviousMs !== undefined ? draft.gapFromPreviousMs : timing.gapFromPreviousMs,
        tradeIndexOfDay: draft.tradeIndexOfDay !== undefined ? draft.tradeIndexOfDay : timing.tradeIndexOfDay,
        reviewStatus: draft.reviewStatus ?? "not_reviewed",
        createdAt: now + i,
        updatedAt: now + i,
      };
      running.push(entry);
      created.push(entry);
    });
    if (created.length === 0) return [];
    const next = running;
    const tradedDays = new Set(created.map((c) => c.date));
    const nextDayLogs = dayLogs.some((d) => tradedDays.has(d.date))
      ? dayLogs.filter((d) => !tradedDays.has(d.date))
      : dayLogs;
    set({ entries: next, ...(nextDayLogs !== dayLogs ? { dayLogs: nextDayLogs } : {}) });
    await persist(user.id, next, settings, nextDayLogs, plans);
    return created;
  },

  async backfillEntryTimesFromNotes() {
    const { user, entries, settings, dayLogs, plans } = get();
    if (!user) throw new Error("Not signed in");
    const pattern = /entry\s+(\d{1,2}):(\d{2})\s*(AM|PM)\s*NY/i;
    let changed = 0;
    const next = entries.map((e) => {
      if (e.entryTime || !e.notes) return e;
      const m = pattern.exec(e.notes);
      if (!m) return e;
      let h = Number(m[1]);
      const mm = m[2];
      const ampm = m[3].toUpperCase();
      if (ampm === "PM" && h < 12) h += 12;
      if (ampm === "AM" && h === 12) h = 0;
      changed++;
      return { ...e, entryTime: `${String(h).padStart(2, "0")}:${mm}`, updatedAt: Date.now() };
    });
    if (changed > 0) {
      set({ entries: next });
      await persist(user.id, next, settings, dayLogs, plans);
    }
    return changed;
  },

  async saveTradeReview(entryId, patch) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const prev = entries.find((e) => e.id === entryId);
    if (!prev) throw new Error("Entry not found");
    const nextReview = patch.review ? { ...prev.review, ...patch.review } : prev.review;
    const updated: JournalEntry = {
      ...prev,
      ...(patch.setupQuality !== undefined ? { setupQuality: patch.setupQuality } : {}),
      incomplete: false,
      review: nextReview,
      checklist: patch.checklist ?? prev.checklist,
      reflection: patch.reflection ?? prev.reflection,
      reviewStatus: patch.reviewStatus ?? reviewStatusOf({
        review: nextReview,
        reflection: patch.reflection ?? prev.reflection,
        images: prev.images,
        checklist: patch.checklist ?? prev.checklist,
      }),
      updatedAt: Date.now(),
    };
    const next = entries.map((e) => (e.id === entryId ? updated : e));
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, get().plans);
  },

  async updateEntryLifecycle(entryId, patch) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) throw new Error("Not signed in");
    const prev = entries.find((e) => e.id === entryId);
    if (!prev) throw new Error("Entry not found");
    const updated: JournalEntry = {
      ...prev,
      ...(patch.tradeEvents !== undefined ? { tradeEvents: patch.tradeEvents } : {}),
      ...(patch.pricePath !== undefined ? { pricePath: patch.pricePath } : {}),
      ...(patch.postExitPath !== undefined ? { postExitPath: patch.postExitPath } : {}),
      ...(patch.postExitWindowMinutes !== undefined ? { postExitWindowMinutes: patch.postExitWindowMinutes } : {}),
      ...(patch.lifecycleMetrics !== undefined ? { lifecycleMetrics: patch.lifecycleMetrics } : {}),
      updatedAt: Date.now(),
    };
    const next = entries.map((e) => (e.id === entryId ? updated : e));
    set({ entries: next });
    await persist(user.id, next, settings, dayLogs, get().plans);
  },

  async setDayLimit(date, amount) {
    const { user, entries, settings, dayLogs } = get();
    if (!user || !(Number.isFinite(amount) && amount > 0)) return false;
    if (settings.dayLimits?.[date]) return false;
    const next = { ...settings, dayLimits: { ...(settings.dayLimits ?? {}), [date]: Math.round(amount * 100) / 100 } };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
    return true;
  },

  async updateSettings(patch) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) return;
    const next = { ...settings, ...patch };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async updateDisciplineRules(rules) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) return;
    const normalized = normalizeDisciplineRules(rules);
    const next = { ...settings, disciplineRules: normalized };
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
  },

  async toggleManualRuleCheck(date, ruleId, value) {
    const { user, entries, settings, dayLogs } = get();
    if (!user) return;
    const snapshotSettings = settings;
    const current = normalizeDisciplineRules(settings.disciplineRules);
    const dayMap = { ...(current.manualRuleChecks[date] ?? {}) };
    const nextVal = value !== undefined ? value : !dayMap[ruleId];
    const nextChecks = { ...current.manualRuleChecks };
    if (nextVal) {
      dayMap[ruleId] = true;
      nextChecks[date] = dayMap;
    } else {
      delete dayMap[ruleId];
      if (Object.keys(dayMap).length > 0) nextChecks[date] = dayMap;
      else delete nextChecks[date];
    }
    const nextRules: DisciplineRulesConfig = {
      ...current,
      manualRuleChecks: nextChecks,
    };
    const next = { ...settings, disciplineRules: nextRules };
    const before = Date.now();
    set({ settings: next });
    await persist(user.id, entries, next, dayLogs, get().plans);
    if (persistFailedSince(before) && isPermanentClientRejection(_lastPersistStatus)) {
      set({ settings: snapshotSettings });
    }
  },

  async replaceJournal(payload) {
    const { user } = get();
    if (!user) throw new Error("Not signed in");
    const settings = { ...defaultSettings(), ...payload.settings };
    const dayLogs = payload.dayLogs ?? [];
    const plans = payload.plans ?? get().plans;
    const dailyPlans = hydrateDailyPlansMap(plans, payload.dailyPlans);
    const dailyNotes = payload.dailyNotes ?? {};
    const macroCalendar = payload.macroCalendar ?? get().macroCalendar;
    set({ entries: payload.entries ?? [], settings, dayLogs, plans, dailyPlans, dailyNotes, macroCalendar });
    await persist(user.id, payload.entries ?? [], settings, dayLogs, plans);
  },

  exportPayload() {
    const { entries, settings, dayLogs, plans, dailyPlans, dailyNotes, macroCalendar } = get();
    return {
      entries,
      settings,
      dayLogs,
      plans,
      ...(Object.keys(dailyPlans).length > 0 ? { dailyPlans } : {}),
      ...(Object.keys(dailyNotes).length > 0 ? { dailyNotes } : {}),
      ...(macroCalendar.events.length > 0 ? { macroCalendar } : {}),
      version: 2,
      exportedAt: Date.now(),
    };
  },

  async loadDemoData() {
    const { user, settings, dayLogs } = get();
    if (!user) return;
    const demo = generateDemoEntries();
    set({ entries: demo, settings: { ...settings, startingEquity: 10000, targetEquity: 20000, maxDrawdown: 1500 } });
    await persist(user.id, demo, get().settings, dayLogs, get().plans);
  },

  async retryDriveSync(opts) {
    const { status, user } = get();
    if (status !== "authenticated" || !user || dataStore.kind !== "cloud") return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    if (hasPendingDriveSync(user.id) || _persistFailedAt > 0) {
      if (_refreshInFlight) await _refreshInFlight.catch(() => false);
      const cur = get();
      if (cur.user?.id !== user.id) return false;
      if (!hasPendingDriveSync(user.id) && _persistFailedAt === 0) return true;
      return get().refreshFromCloud({ silent: opts?.silent ?? false, force: true });
    }
    const { entries, settings, dayLogs, plans } = get();
    const before = Date.now();
    await persist(user.id, entries, settings, dayLogs, plans, { silent: opts?.silent });
    return !persistFailedSince(before) && !hasPendingDriveSync(user.id);
  },

  async refreshFromCloud(opts) {
    if (_refreshInFlight) return _refreshInFlight;
    const { status, user } = get();
    if (status !== "authenticated" || !user || dataStore.kind !== "cloud") return false;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return false;
    if (!opts?.force && isCloudWriteActive()) return false;

    const task = (async () => {
      const pendingBefore = hasPendingDriveSync(user.id) || _persistFailedAt > 0;
      if (pendingBefore) setSyncPhase("syncing", { message: null });
      try {
        const prevStoredAt = getLastKnownStoredAt();
        const cloud = await dataStore.loadJournal(user.id, { skipPrefetch: true, bypassPendingShortcut: true });

        const st = get();
        if (st.user?.id !== user.id) return false;

        // If we currently have unsynced local changes, merge external cloud updates (if any) and flush upstream
        if (hasPendingDriveSync(user.id) || _persistFailedAt > 0) {
          const before = Date.now();
          const cloudStoredAt = cloud?.storedAt ?? null;
          const cloudChanged =
            cloud !== null && (prevStoredAt === null || cloudStoredAt === null || cloudStoredAt !== prevStoredAt);
          if (cloud && cloudChanged) {
            const local: JournalPayload = {
              entries: st.entries,
              settings: st.settings,
              dayLogs: st.dayLogs,
              plans: st.plans,
              ...(Object.keys(st.dailyPlans).length > 0 ? { dailyPlans: st.dailyPlans } : {}),
              ...(Object.keys(st.dailyNotes).length > 0 ? { dailyNotes: st.dailyNotes } : {}),
              ...(st.macroCalendar.events.length > 0 ? { macroCalendar: st.macroCalendar } : {}),
              version: 2,
              ...tombstoneFields(),
            };
            const merged = mergeJournalPayloads(local, cloud);
            _deletedEntryIds = pruneTombstones(merged.deletedEntryIds);
            _deletedPlanIds = pruneTombstones(merged.deletedPlanIds);
            _deletedDayLogs = pruneTombstones(merged.deletedDayLogs);
            _deletedSetupIds = pruneTombstones(merged.deletedSetupIds);
            _deletedChallengeIds = pruneTombstones(merged.deletedChallengeIds);
            const mergedSettings = { ...defaultSettings(), ...merged.settings };
            const mergedPlans = merged.plans ?? [];
            const mergedDailyPlans = hydrateDailyPlansMap(mergedPlans, merged.dailyPlans);
            set({
              entries: merged.entries ?? [],
              settings: mergedSettings,
              dayLogs: merged.dayLogs ?? [],
              plans: mergedPlans,
              dailyPlans: mergedDailyPlans,
              dailyNotes: merged.dailyNotes ?? {},
              macroCalendar: merged.macroCalendar ?? st.macroCalendar,
            });
            await persist(user.id, merged.entries ?? [], mergedSettings, merged.dayLogs ?? [], merged.plans ?? [], {
              silent: opts?.silent ?? true,
            });
          } else {
            await persist(user.id, st.entries, st.settings, st.dayLogs, st.plans, {
              silent: opts?.silent ?? true,
            });
          }
          return !persistFailedSince(before) && !hasPendingDriveSync(user.id);
        }

        if (!cloud) return false;

        const cloudStoredAt = cloud.storedAt ?? null;
        if (!opts?.force && cloudStoredAt !== null && prevStoredAt === cloudStoredAt) {
          return false;
        }

        const nextEntries = cloud.entries ?? [];
        const nextPlans = cloud.plans ?? [];
        const nextDailyPlans = hydrateDailyPlansMap(nextPlans, cloud.dailyPlans);
        const nextDayLogs = cloud.dayLogs ?? [];
        const nextMacroCalendar = cloud.macroCalendar
          ? {
              ...cloud.macroCalendar,
              events: mergeMacroCalendarEvents(st.macroCalendar.events, cloud.macroCalendar.events),
            }
          : st.macroCalendar;
        _deletedEntryIds = pruneTombstones(cloud.deletedEntryIds);
        _deletedPlanIds = pruneTombstones(cloud.deletedPlanIds);
        _deletedDayLogs = pruneTombstones(cloud.deletedDayLogs);
        _deletedSetupIds = pruneTombstones(cloud.deletedSetupIds);
        _deletedChallengeIds = pruneTombstones(cloud.deletedChallengeIds);
        const baseSettings = { ...defaultSettings(), ...(cloud.settings ?? {}) };
        const syncedSettings: JournalSettings = {
          ...baseSettings,
          aiBrain: syncAiBrainMemory(nextEntries, nextPlans, baseSettings.playbook ?? [], baseSettings.aiBrain),
        };
        setLastKnownStoredAt(cloudStoredAt);
        saveJournalMirror(user.id, {
          entries: nextEntries,
          settings: syncedSettings,
          dayLogs: nextDayLogs,
          plans: nextPlans,
          ...(Object.keys(nextDailyPlans).length > 0 ? { dailyPlans: nextDailyPlans } : {}),
          ...(cloud.dailyNotes && Object.keys(cloud.dailyNotes).length > 0 ? { dailyNotes: cloud.dailyNotes } : {}),
          ...(nextMacroCalendar.events.length > 0 ? { macroCalendar: nextMacroCalendar } : {}),
          version: 2,
          ...tombstoneFields(),
          storedAt: cloudStoredAt ?? undefined,
        });
        set({
          entries: nextEntries,
          settings: syncedSettings,
          dayLogs: nextDayLogs,
          plans: nextPlans,
          dailyPlans: nextDailyPlans,
          dailyNotes: cloud.dailyNotes ?? {},
          macroCalendar: nextMacroCalendar,
        });
        setSyncPhase("synced", { pendingCount: 0, message: null, lastSyncedAt: Date.now() });
        return true;
      } catch (err) {
        if (pendingBefore || hasPendingDriveSync(user.id) || _persistFailedAt > 0) {
          const msg = err instanceof Error ? err.message : "Google Drive sync failed";
          setSyncPhase("failed", { message: msg });
          recordDriveFailure(
            user.id,
            "Could not reach Google Drive to merge & sync. Pending write is preserved locally and will retry automatically.",
            opts?.silent ?? true,
          );
        }
        return false;
      }
    })().finally(() => {
      _refreshInFlight = null;
      if (getSyncStatus().phase === "syncing" && !isCloudWriteActive()) {
        setSyncPhase(hasPendingDriveSync(user.id) ? "saved" : "synced");
      }
    });

    _refreshInFlight = task;
    return task;
  },
}));

/* -------------------- Auto-Resync & Cross-Context Refresh -------------------- */

if (typeof window !== "undefined") {
  let lastFocusRefresh = 0;

  const syncOnReturnOrNetwork = (source: "online" | "visible" | "focus" | "broadcast") => {
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const { user, status } = useApp.getState();
    if (status !== "authenticated" || !user) return;
    if (hasPendingDriveSync(user.id) || _persistFailedAt > 0) {
      const wasFailed = _persistFailedAt > 0 || hasPendingDriveSync(user.id);
      void useApp.getState().retryDriveSync({ silent: source !== "online" }).then((ok) => {
        if (ok && wasFailed && !onAuthScreen()) {
          toast.success("Synced to Google Drive", "Your changes have been backed up.");
        }
      });
      return;
    }
    const now = Date.now();
    if (source === "broadcast" || source === "visible" || now - lastFocusRefresh > 1_200) {
      lastFocusRefresh = now;
      void useApp.getState().refreshFromCloud({ silent: true, force: source === "broadcast" });
    }
  };

  window.addEventListener("online", () => syncOnReturnOrNetwork("online"));
  window.addEventListener("focus", () => syncOnReturnOrNetwork("focus"));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncOnReturnOrNetwork("visible");
  });
  window.addEventListener("edgebook:external-sync", () => syncOnReturnOrNetwork("broadcast"));

  if ("BroadcastChannel" in window) {
    try {
      const channel = new BroadcastChannel("edgebook:journal-sync");
      channel.addEventListener("message", () => {
        syncOnReturnOrNetwork("broadcast");
      });
    } catch {
      /* ignore */
    }
  }
}

/* ------------------------------ helpers ------------------------------ */

export function sortEntriesNewestFirst(entries: JournalEntry[]): JournalEntry[] {
  return [...entries].sort(
    (a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt,
  );
}
