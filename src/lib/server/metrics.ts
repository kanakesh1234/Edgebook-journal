/* SERVER-ONLY module — import exclusively from route handlers. */

/* ------------------------------------------------------------------ */
/*  Competition metrics — aggregate, friendship-gated, privacy-safe.   */
/*  Deterministic process score from lib/competence.ts. No P&L-only    */
/*  ranking; no private data exposure.                                 */
/* ------------------------------------------------------------------ */

import { getAccount } from "./accounts";
import { invalidateFriendDriveCache, readFriendJournalDoc } from "./friend-drive";
import { getGoogleConfig } from "./google-config";
import { computeStats } from "../stats";
import { processScore } from "../competence";

export interface PublicMetrics {
  handle: string;
  displayName: string;
  trades: number;
  totalPnl: number;
  returnPct: number;
  winRate: number | null;
  processScore: number;
  challengeProgressPct: number | null;
  edgePoints: number;
}

const METRICS_FRESH_MS = 45_000;
const METRICS_STALE_MS = 5 * 60_000;

const metricsCache = new Map<string, { at: number; data: PublicMetrics }>();
const inflightMetrics = new Map<string, Promise<PublicMetrics | null>>();

export function invalidateMetricsCache(email?: string): void {
  invalidateFriendDriveCache(email);
  if (email) {
    metricsCache.delete(email.toLowerCase());
  } else {
    metricsCache.clear();
  }
}

async function computeFreshMetrics(email: string): Promise<PublicMetrics | null> {
  const key = email.toLowerCase();
  const config = getGoogleConfig();
  if (!config) return null;
  const account = await getAccount(key);
  if (!account) return null;

  const fallbackName = account.name?.trim().split(" ")[0] || account.handle || "Trader";
  const baseMetrics: PublicMetrics = {
    handle: account.handle,
    displayName: fallbackName,
    trades: 0,
    totalPnl: 0,
    returnPct: 0,
    winRate: null,
    processScore: 0,
    challengeProgressPct: null,
    edgePoints: account.edgePoints ?? 0,
  };

  if (!account.encRefreshToken || !account.folderId) {
    return baseMetrics;
  }

  const doc = await readFriendJournalDoc(account);
  const entries = doc?.entries ?? [];
  const plans = doc?.plans ?? [];
  const startingEquity = doc?.settings?.startingEquity ?? 10000;

  const stats = computeStats(entries, {
    traderName: account.name,
    startingEquity,
    targetEquity: startingEquity * 2,
    maxDrawdown: 1000,
    currency: "USD",
  });
  const proc = processScore(entries, plans);

  const result: PublicMetrics = {
    handle: account.handle,
    displayName: fallbackName,
    trades: stats.tradingDays,
    totalPnl: Math.round(stats.totalPnl),
    returnPct: startingEquity > 0 ? Math.round((stats.totalPnl / startingEquity) * 1000) / 10 : 0,
    winRate: entries.length > 0 ? Math.round(stats.winRate * 100) : null,
    processScore: proc.score,
    challengeProgressPct: null,
    edgePoints: account.edgePoints ?? 0,
  };

  metricsCache.set(key, { at: Date.now(), data: result });
  return result;
}

function fetchSingleFlight(email: string): Promise<PublicMetrics | null> {
  const key = email.toLowerCase();
  const existing = inflightMetrics.get(key);
  if (existing) return existing;
  const promise = computeFreshMetrics(key)
    .catch(() => metricsCache.get(key)?.data ?? null)
    .finally(() => {
      inflightMetrics.delete(key);
    });
  inflightMetrics.set(key, promise);
  return promise;
}

export async function publicMetricsFor(email: string): Promise<PublicMetrics | null> {
  const key = email.toLowerCase();
  const cached = metricsCache.get(key);
  const age = cached ? Date.now() - cached.at : Number.POSITIVE_INFINITY;

  if (cached && age < METRICS_FRESH_MS) {
    return cached.data;
  }
  if (cached && age < METRICS_STALE_MS) {
    // Serve immediately and revalidate in the background so Friends never blocks on Drive
    void fetchSingleFlight(key);
    return cached.data;
  }
  return fetchSingleFlight(key);
}
