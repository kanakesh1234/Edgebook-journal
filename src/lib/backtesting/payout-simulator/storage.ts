import type { SessionPayoutRequest } from "./types";

const KEY = "edgebook:payout-requests:v3";

function safeReadAll(): Record<string, SessionPayoutRequest[]> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, SessionPayoutRequest[]>;
  } catch {
    return {};
  }
}

function safeWriteAll(data: Record<string, SessionPayoutRequest[]>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSessionRequests(sessionId: string): SessionPayoutRequest[] {
  if (!sessionId) return [];
  const all = safeReadAll();
  return Array.isArray(all[sessionId]) ? all[sessionId]! : [];
}

export function saveSessionRequest(req: SessionPayoutRequest): SessionPayoutRequest[] {
  const all = safeReadAll();
  const prev = Array.isArray(all[req.sessionId]) ? all[req.sessionId]! : [];
  const next = [req, ...prev.filter((r) => r.id !== req.id)].slice(0, 50);
  all[req.sessionId] = next;
  safeWriteAll(all);
  return next;
}

export function clearSessionRequests(sessionId: string): void {
  const all = safeReadAll();
  delete all[sessionId];
  safeWriteAll(all);
}

/**
 * Total gross amount reserved or paid out across all non-denied simulated requests.
 * Both `active` (in-flight) and `paid` requests immediately deduct from balance
 * and available profit; a `denied` request automatically releases its gross amount.
 */
export function getDeductedGross(requests: SessionPayoutRequest[]): number {
  const total = requests
    .filter((r) => r.outcome !== "denied")
    .reduce((sum, r) => sum + (Number.isFinite(r.grossAmount) ? r.grossAmount : 0), 0);
  return Math.round(total * 100) / 100;
}

export function getActiveOrPaidCount(requests: SessionPayoutRequest[]): number {
  return requests.filter((r) => r.outcome !== "denied").length;
}

export function hasSimulatedFloorLock(requests: SessionPayoutRequest[]): boolean {
  return requests.some((r) => r.outcome !== "denied" && r.mllAfter > r.mllBefore);
}
