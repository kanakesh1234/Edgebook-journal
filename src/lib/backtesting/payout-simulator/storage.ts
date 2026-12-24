import { mergePayoutRequestLists } from "./lifecycle";
import type { SessionPayoutRequest } from "./types";

const KEY = "edgebook:payout-requests:v3";

/** In-memory mirror so a storage quota error never drops a session's requests mid-tab. */
const memoryMirror: Record<string, SessionPayoutRequest[]> = {};

function safeReadAll(): Record<string, SessionPayoutRequest[]> {
  if (typeof window === "undefined") return { ...memoryMirror };
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return { ...memoryMirror };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return { ...memoryMirror };
    return parsed as Record<string, SessionPayoutRequest[]>;
  } catch {
    return { ...memoryMirror };
  }
}

function safeWriteAll(data: Record<string, SessionPayoutRequest[]>): { ok: boolean; error?: string } {
  for (const [sid, list] of Object.entries(data)) {
    memoryMirror[sid] = list;
  }
  if (typeof window === "undefined") return { ok: true };
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to save payout request to local storage.",
    };
  }
}

export function loadSessionRequests(
  sessionId: string,
  persistedFromSession?: SessionPayoutRequest[],
): SessionPayoutRequest[] {
  if (!sessionId) return [];
  const all = safeReadAll();
  const local = Array.isArray(all[sessionId]) ? all[sessionId]! : [];
  if (!persistedFromSession || persistedFromSession.length === 0) {
    return local;
  }
  const merged = mergePayoutRequestLists(local, persistedFromSession);
  if (merged.length !== local.length) {
    all[sessionId] = merged;
    safeWriteAll(all);
  }
  return merged;
}

export function saveSessionRequest(req: SessionPayoutRequest): SessionPayoutRequest[] {
  const all = safeReadAll();
  const prev = Array.isArray(all[req.sessionId]) ? all[req.sessionId]! : [];
  const next = mergePayoutRequestLists([req], prev.filter((r) => r.id !== req.id));
  all[req.sessionId] = next;
  safeWriteAll(all);
  return next;
}

export function saveSessionRequestWithStatus(
  req: SessionPayoutRequest,
): { ok: boolean; error?: string; requests: SessionPayoutRequest[] } {
  const all = safeReadAll();
  const prev = Array.isArray(all[req.sessionId]) ? all[req.sessionId]! : [];
  const next = mergePayoutRequestLists([req], prev.filter((r) => r.id !== req.id));
  all[req.sessionId] = next;
  const writeRes = safeWriteAll(all);
  return { ok: writeRes.ok, error: writeRes.error, requests: next };
}

export function saveSessionRequestsBulk(
  sessionId: string,
  requests: SessionPayoutRequest[],
): SessionPayoutRequest[] {
  if (!sessionId) return [];
  const all = safeReadAll();
  const prev = Array.isArray(all[sessionId]) ? all[sessionId]! : [];
  const next = mergePayoutRequestLists(requests, prev);
  all[sessionId] = next;
  safeWriteAll(all);
  return next;
}

export function clearSessionRequests(sessionId: string): void {
  const all = safeReadAll();
  delete all[sessionId];
  delete memoryMirror[sessionId];
  safeWriteAll(all);
}

/**
 * Total gross amount reserved or paid out across all unique non-denied requests.
 * Both `active` (in-flight) and `paid` requests immediately deduct from balance
 * exactly once; a `denied` request automatically releases its gross amount.
 */
export function getDeductedGross(requests: SessionPayoutRequest[]): number {
  const seen = new Set<string>();
  let total = 0;
  for (const r of requests) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    if (r.outcome === "denied") continue;
    if (Number.isFinite(r.grossAmount) && r.grossAmount > 0) {
      total += r.grossAmount;
    }
  }
  return Math.round(total * 100) / 100;
}

export function getActiveOrPaidCount(requests: SessionPayoutRequest[]): number {
  const seen = new Set<string>();
  let count = 0;
  for (const r of requests) {
    if (!r || !r.id || seen.has(r.id)) continue;
    seen.add(r.id);
    if (r.outcome !== "denied") count += 1;
  }
  return count;
}

export function hasSimulatedFloorLock(requests: SessionPayoutRequest[]): boolean {
  return requests.some((r) => r.outcome !== "denied" && r.mllAfter > r.mllBefore);
}
