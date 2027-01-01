/**
 * Two-way real-time Plan & Record draft sync between Edgebook tabs and the
 * Safari Quick Plan overlay iframe.
 *
 * Guarantees:
 * - Single source of truth keyed by NY trading date (YYYY-MM-DD).
 * - Per-field timestamps (Last-Write-Wins) with explicit conflict detection.
 * - Focus-lock: never overwrites a field the user is actively typing in;
 *   queues incoming remote edits and merges on blur.
 * - Offline idempotent queue persisted in localStorage, retried automatically
 *   on `online`, `visibilitychange`, and extension host reconnect.
 * - Dual transport: Extension storage/message relay (works across Safari ITP
 *   partitioned iframes) + BroadcastChannel/localStorage for same-context tabs.
 */

import type { DailyBiasAnalysis } from "./daily-bias";
import type { JournalEntry, PlanRuleState, ProfitLeftReason, SetupQuality, TradeDirection } from "./types";

export type LivePlanFieldKey =
  | "thesis"
  | "dailyBias"
  | "setupQuality"
  | "emotion"
  | "emotionReason"
  | "watch"
  | "instrument"
  | "draw"
  | "playbookId"
  | "ruleStates"
  | "pnl"
  | "direction"
  | "tradeDate"
  | "rr"
  | "entryTime"
  | "exitTime"
  | "entryPrice"
  | "exitPrice"
  | "stopLoss"
  | "takeProfit"
  | "quantity"
  | "maxProfit"
  | "maxLoss"
  | "exitReason"
  | "profitLeftReasonKey"
  | "profitLeftReason";

export interface LivePlanFieldMap {
  thesis: string;
  dailyBias: DailyBiasAnalysis;
  setupQuality: SetupQuality | null;
  emotion: string;
  emotionReason: string;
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
  maxProfit: string;
  maxLoss: string;
  exitReason: JournalEntry["exitReason"];
  profitLeftReasonKey: ProfitLeftReason | null;
  profitLeftReason: string;
}

export interface LiveDraftEnvelope {
  v: 1;
  opId: string;
  rev: number;
  date: string;
  sourceId: string;
  origin: "site" | "overlay";
  sentAt: number;
  fields: Partial<LivePlanFieldMap>;
  fieldTimestamps: Partial<Record<LivePlanFieldKey, number>>;
  fieldWriters: Partial<Record<LivePlanFieldKey, string>>;
}

export interface FieldConflict {
  field: LivePlanFieldKey;
  localValue: unknown;
  remoteValue: unknown;
  localTs: number;
  remoteTs: number;
  winner: "local" | "remote";
  detectedAt: number;
}

export interface PendingRemoteField {
  value: unknown;
  ts: number;
  writer: string;
}

export const LIVE_SYNC_CHANNEL = "edgebook:live-plan-sync:v1";
const LIVE_SYNC_STORAGE_KEY = "edgebook:live-plan-envelope:v1";
const LIVE_SYNC_QUEUE_KEY = "edgebook:live-plan-queue:v1";
const CONFLICT_WINDOW_MS = 3000;

export function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === "object") {
    try {
      return JSON.stringify(a) === JSON.stringify(b);
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Pure per-field merge with focus-lock and conflict detection.
 * Never overwrites `focusedField`; stores deferred remote values in `pendingRemote`.
 */
export function mergeLiveDraftEnvelope(params: {
  localFields: LivePlanFieldMap;
  localTimestamps: Partial<Record<LivePlanFieldKey, number>>;
  localWriters: Partial<Record<LivePlanFieldKey, string>>;
  localSourceId: string;
  focusedField: LivePlanFieldKey | null;
  pendingRemote: Partial<Record<LivePlanFieldKey, PendingRemoteField>>;
  incoming: LiveDraftEnvelope;
}): {
  patch: Partial<LivePlanFieldMap>;
  nextTimestamps: Partial<Record<LivePlanFieldKey, number>>;
  nextWriters: Partial<Record<LivePlanFieldKey, string>>;
  nextPending: Partial<Record<LivePlanFieldKey, PendingRemoteField>>;
  conflicts: FieldConflict[];
} {
  const {
    localFields,
    localTimestamps,
    localWriters,
    localSourceId,
    focusedField,
    pendingRemote,
    incoming,
  } = params;

  const patch: Partial<LivePlanFieldMap> = {};
  const nextTimestamps: Partial<Record<LivePlanFieldKey, number>> = { ...localTimestamps };
  const nextWriters: Partial<Record<LivePlanFieldKey, string>> = { ...localWriters };
  const nextPending: Partial<Record<LivePlanFieldKey, PendingRemoteField>> = { ...pendingRemote };
  const conflicts: FieldConflict[] = [];

  if (!incoming || incoming.sourceId === localSourceId) {
    return { patch, nextTimestamps, nextWriters, nextPending, conflicts };
  }

  for (const key of Object.keys(incoming.fields) as LivePlanFieldKey[]) {
    const remoteVal = incoming.fields[key];
    if (remoteVal === undefined) continue;
    const remoteTs = incoming.fieldTimestamps[key] ?? incoming.sentAt ?? Date.now();
    const remoteWriter = incoming.fieldWriters[key] ?? incoming.sourceId;
    const localVal = localFields[key];
    const localTs = localTimestamps[key] ?? 0;
    const localWriter = localWriters[key] ?? localSourceId;

    if (valuesEqual(localVal, remoteVal)) {
      if (remoteTs > localTs) {
        nextTimestamps[key] = remoteTs;
        nextWriters[key] = remoteWriter;
      }
      delete nextPending[key];
      continue;
    }

    // Focus-lock: NEVER overwrite the field the user is currently typing into.
    if (focusedField === key) {
      const prevPending = nextPending[key];
      if (!prevPending || remoteTs >= prevPending.ts) {
        nextPending[key] = { value: remoteVal, ts: remoteTs, writer: remoteWriter };
      }
      continue;
    }

    const isConcurrent =
      localTs > 0 &&
      localWriter !== remoteWriter &&
      Math.abs(remoteTs - localTs) <= CONFLICT_WINDOW_MS;

    const remoteWins =
      remoteTs > localTs ||
      (remoteTs === localTs && remoteWriter > localWriter);

    if (isConcurrent) {
      conflicts.push({
        field: key,
        localValue: localVal,
        remoteValue: remoteVal,
        localTs,
        remoteTs,
        winner: remoteWins ? "remote" : "local",
        detectedAt: Date.now(),
      });
    }

    if (remoteWins) {
      (patch as Record<string, unknown>)[key] = remoteVal;
      nextTimestamps[key] = remoteTs;
      nextWriters[key] = remoteWriter;
      delete nextPending[key];
    }
  }

  return { patch, nextTimestamps, nextWriters, nextPending, conflicts };
}

/**
 * Merge a deferred remote field edit when the user blurs the focused input.
 */
export function resolvePendingOnBlur(params: {
  field: LivePlanFieldKey;
  localValue: unknown;
  localTs: number;
  localWriter: string;
  pending: PendingRemoteField | undefined;
}): {
  applyValue?: unknown;
  nextTs?: number;
  nextWriter?: string;
  conflict?: FieldConflict;
} {
  const { field, localValue, localTs, localWriter, pending } = params;
  if (!pending) return {};
  if (valuesEqual(localValue, pending.value)) {
    return { nextTs: Math.max(localTs, pending.ts), nextWriter: pending.ts >= localTs ? pending.writer : localWriter };
  }
  const remoteWins =
    pending.ts > localTs ||
    (pending.ts === localTs && pending.writer > localWriter);

  const conflict: FieldConflict = {
    field,
    localValue,
    remoteValue: pending.value,
    localTs,
    remoteTs: pending.ts,
    winner: remoteWins ? "remote" : "local",
    detectedAt: Date.now(),
  };

  if (remoteWins) {
    return {
      applyValue: pending.value,
      nextTs: pending.ts,
      nextWriter: pending.writer,
      conflict,
    };
  }
  return { conflict };
}

/* ---------------- Offline idempotent queue + transport ---------------- */

export function readQueuedEnvelopes(): LiveDraftEnvelope[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(LIVE_SYNC_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LiveDraftEnvelope[]) : [];
  } catch {
    return [];
  }
}

export function writeQueuedEnvelopes(items: LiveDraftEnvelope[]): void {
  if (typeof window === "undefined") return;
  try {
    if (items.length === 0) window.localStorage.removeItem(LIVE_SYNC_QUEUE_KEY);
    else window.localStorage.setItem(LIVE_SYNC_QUEUE_KEY, JSON.stringify(items.slice(-20)));
  } catch {
    /* ignore */
  }
}

export function enqueueOfflineEnvelope(env: LiveDraftEnvelope): void {
  const existing = readQueuedEnvelopes();
  if (existing.some((x) => x.opId === env.opId)) return;
  // Coalesce by date + sourceId keeping latest rev while preserving opId idempotency
  const filtered = existing.filter((x) => !(x.date === env.date && x.sourceId === env.sourceId));
  filtered.push(env);
  writeQueuedEnvelopes(filtered);
}

export function readStoredLiveEnvelope(today: string): LiveDraftEnvelope | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LIVE_SYNC_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LiveDraftEnvelope;
    if (!parsed || parsed.v !== 1 || parsed.date !== today) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function publishLiveDraftEnvelope(
  env: LiveDraftEnvelope,
  opts: { embedded: boolean; postToHost?: (type: string, detail?: Record<string, unknown>) => void },
): boolean {
  if (typeof window === "undefined") return false;
  const isOffline = typeof navigator !== "undefined" && navigator.onLine === false;

  // Always persist latest local envelope
  try {
    window.localStorage.setItem(LIVE_SYNC_STORAGE_KEY, JSON.stringify(env));
  } catch {
    /* ignore */
  }

  if (isOffline) {
    enqueueOfflineEnvelope(env);
    return false;
  }

  // 1. BroadcastChannel (instant same-origin sync)
  try {
    if ("BroadcastChannel" in window) {
      const ch = new BroadcastChannel(LIVE_SYNC_CHANNEL);
      ch.postMessage(env);
      ch.close();
    }
  } catch {
    /* ignore */
  }

  // 2. Extension relay (works across Safari partitioned iframe <-> top-level tab)
  try {
    if (opts.embedded && opts.postToHost) {
      opts.postToHost("edgebook:live-draft-push", { envelope: env });
    } else {
      window.dispatchEvent(new CustomEvent("edgebook:live-draft-push", { detail: { envelope: env } }));
    }
  } catch {
    enqueueOfflineEnvelope(env);
    return false;
  }

  return true;
}

export function flushQueuedLiveEnvelopes(opts: {
  embedded: boolean;
  postToHost?: (type: string, detail?: Record<string, unknown>) => void;
}): number {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return readQueuedEnvelopes().length;
  const queued = readQueuedEnvelopes();
  if (queued.length === 0) return 0;
  const remaining: LiveDraftEnvelope[] = [];
  for (const env of queued) {
    const ok = publishLiveDraftEnvelope(env, opts);
    if (!ok) remaining.push(env);
  }
  writeQueuedEnvelopes(remaining);
  return remaining.length;
}
