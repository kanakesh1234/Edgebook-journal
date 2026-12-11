/**
 * Trade Gap Tracking & Daily Plan Carry-Forward utilities (America/New_York).
 *
 * Pure, deterministic, backwards-compatible helpers shared across:
 *  - Plan & Record modal (same-day plan carry-forward, copy yesterday, gap chip)
 *  - Trade Autopsy (inherited plan chips, gap chip)
 *  - Journal (gap chip, incomplete badge)
 *  - Analytics (plan-derived stats, trade index of day, gap buckets, avg gap after win vs loss)
 *  - Broker extension capture pipeline (TradingView + Vest Markets)
 */

import type { JournalEntry, TradePlan } from "./types";
import { parseNyTimeToMinutes } from "./macro-news";

export type GapBucketId = "<5m" | "5-15m" | "15-60m" | "1h+";

export const GAP_BUCKET_ORDER: { id: GapBucketId; label: string }[] = [
  { id: "<5m", label: "< 5m" },
  { id: "5-15m", label: "5–15m" },
  { id: "15-60m", label: "15–60m" },
  { id: "1h+", label: "1h+" },
];

/**
 * Convert a NY trading date ("YYYY-MM-DD") + optional NY clock time ("HH:MM")
 * into a monotonic millisecond timestamp for accurate gap computation across
 * intraday trades and cross-session / cross-day boundaries.
 *
 * Uses UTC arithmetic on the NY wall-clock fields so DST shifts never produce
 * spurious negative gaps within the same trading day.
 */
export function nyWallClockMs(date: string, hhmm?: string | null): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((date ?? "").trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const mins = parseNyTimeToMinutes(hhmm);
  if (mins === null) return null;
  const hour = Math.floor(mins / 60);
  const minute = mins % 60;
  return Date.UTC(year, month, day, hour, minute, 0, 0);
}

/**
 * Resolve an entry's NY start timestamp (entry time) and end timestamp (exit time,
 * falling back to entry time if exit is missing, or createdAt if clock times are absent).
 * Handles trades that cross midnight (exitTime < entryTime -> +24h).
 */
export function entryTimestampsMs(
  entry: Pick<JournalEntry, "date" | "entryTime" | "exitTime"> & { createdAt?: number },
): { startMs: number | null; endMs: number | null } {
  const entryMs = nyWallClockMs(entry.date, entry.entryTime);
  let exitMs = nyWallClockMs(entry.date, entry.exitTime);

  if (entryMs !== null && exitMs !== null && exitMs < entryMs) {
    // Trade crossed midnight into the next calendar session
    exitMs += 24 * 60 * 60 * 1000;
  }

  if (entryMs !== null) {
    return { startMs: entryMs, endMs: exitMs ?? entryMs };
  }
  if (exitMs !== null) {
    return { startMs: exitMs, endMs: exitMs };
  }
  if (typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt)) {
    return { startMs: entry.createdAt, endMs: entry.createdAt };
  }
  return { startMs: null, endMs: null };
}

export interface TradeGapResult {
  gapFromPreviousMs: number | null;
  tradeIndexOfDay: number;
  previousEntryId: string | null;
  previousEntryPnl: number | null;
}

/**
 * Compute `gapFromPreviousMs` (time between previous trade's exit—or entry if exit
 * is missing—and this trade's entry) and 1-based `tradeIndexOfDay` on the NY date.
 *
 * Scopes to the same challenge when `challengeId` is provided so separate prop
 * accounts don't pollute each other's timing metrics.
 */
export function computeTradeGapAndIndex(
  existingEntries: JournalEntry[],
  candidate: {
    id?: string;
    date: string;
    entryTime?: string | null;
    exitTime?: string | null;
    createdAt?: number;
    challengeId?: string;
  },
): TradeGapResult {
  const scoped = existingEntries.filter((e) => {
    if (candidate.id && e.id === candidate.id) return false;
    if (candidate.challengeId && e.challengeId && e.challengeId !== candidate.challengeId) return false;
    return true;
  });

  const candTs = entryTimestampsMs({
    date: candidate.date,
    entryTime: candidate.entryTime ?? undefined,
    exitTime: candidate.exitTime ?? undefined,
    createdAt: candidate.createdAt ?? Date.now(),
  });

  // Sort prior trades chronologically
  const sameDayPrior: JournalEntry[] = [];
  let bestPrev: { entry: JournalEntry; endMs: number } | null = null;

  for (const e of scoped) {
    if (e.date === candidate.date) {
      const eTs = entryTimestampsMs(e);
      if (candTs.startMs !== null && eTs.startMs !== null) {
        if (eTs.startMs <= candTs.startMs) sameDayPrior.push(e);
      } else if ((e.createdAt ?? 0) <= (candidate.createdAt ?? Date.now())) {
        sameDayPrior.push(e);
      }
    }

    // Only consider trades on or before the candidate's date
    if (e.date > candidate.date) continue;
    const eTs = entryTimestampsMs(e);
    if (candTs.startMs === null || eTs.endMs === null) continue;

    // Must have ended (or started if no exit) at or before candidate's start
    if (eTs.endMs <= candTs.startMs) {
      if (!bestPrev || eTs.endMs > bestPrev.endMs) {
        bestPrev = { entry: e, endMs: eTs.endMs };
      }
    }
  }

  const tradeIndexOfDay = sameDayPrior.length + 1;
  if (!bestPrev || candTs.startMs === null) {
    return {
      gapFromPreviousMs: null,
      tradeIndexOfDay,
      previousEntryId: null,
      previousEntryPnl: null,
    };
  }

  const gapMs = Math.max(0, candTs.startMs - bestPrev.endMs);
  return {
    gapFromPreviousMs: gapMs,
    tradeIndexOfDay,
    previousEntryId: bestPrev.entry.id,
    previousEntryPnl: bestPrev.entry.pnl,
  };
}

/** Format a gap in milliseconds into a compact Apple-style chip label (e.g. "18m since last"). */
export function formatGapShort(ms: number | null | undefined, withSuffix = true): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  const totalMin = Math.round(ms / 60_000);
  const suffix = withSuffix ? " since last" : "";
  if (totalMin < 1) return `<1m${suffix}`;
  if (totalMin < 60) return `${totalMin}m${suffix}`;
  const hours = Math.floor(totalMin / 60);
  const remMin = totalMin % 60;
  if (hours < 24) {
    return remMin > 0 ? `${hours}h ${remMin}m${suffix}` : `${hours}h${suffix}`;
  }
  const days = Math.floor(hours / 24);
  return `${days}d${suffix}`;
}

/** Bucket a trade gap into the standard Analytics buckets (<5m, 5–15m, 15–60m, 1h+). */
export function gapBucketOf(ms: number | null | undefined): GapBucketId | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  const min = ms / 60_000;
  if (min < 5) return "<5m";
  if (min < 15) return "5-15m";
  if (min < 60) return "15-60m";
  return "1h+";
}

/**
 * Hydrate the `dailyPlans` map (`date -> TradePlan`) from both persisted `dailyPlans`
 * and legacy `plans[]` array so old records work seamlessly with zero migration friction.
 */
export function hydrateDailyPlansMap(
  plans: TradePlan[] = [],
  existing?: Record<string, TradePlan>,
): Record<string, TradePlan> {
  const map: Record<string, TradePlan> = {};
  for (const p of plans) {
    if (!p?.date) continue;
    const prev = map[p.date];
    if (!prev || (p.updatedAt ?? p.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) {
      map[p.date] = p;
    }
  }
  for (const [date, p] of Object.entries(existing ?? {})) {
    if (!date || !p) continue;
    const prev = map[date];
    if (!prev || (p.updatedAt ?? p.createdAt ?? 0) >= (prev.updatedAt ?? prev.createdAt ?? 0)) {
      map[date] = p;
    }
  }
  return map;
}

/**
 * Resolve the authoritative TradePlan for a trade (by reference, never a stale copy).
 * Lookup priority:
 *   1. `dailyPlans[entry.planDate]` (reactive daily plan reference)
 *   2. `plans` matching `entry.planId`
 *   3. `dailyPlans[entry.date]` (same-day plan carry-forward fallback)
 */
export function resolveTradePlan(
  entry: Pick<JournalEntry, "date" | "planId" | "planDate"> | null | undefined,
  plans: TradePlan[] = [],
  dailyPlans?: Record<string, TradePlan>,
): TradePlan | null {
  if (!entry) return null;
  if (entry.planDate && dailyPlans?.[entry.planDate]) {
    return dailyPlans[entry.planDate]!;
  }
  if (entry.planId) {
    const byId = plans.find((p) => p.id === entry.planId);
    if (byId) return byId;
  }
  if (dailyPlans?.[entry.date]) {
    return dailyPlans[entry.date]!;
  }
  const byDate = plans
    .filter((p) => p.date === entry.date)
    .sort((a, b) => (b.updatedAt ?? b.createdAt ?? 0) - (a.updatedAt ?? a.createdAt ?? 0))[0];
  return byDate ?? null;
}

/** Find the most recent previous trading day's plan (before `todayDate`) for one-tap "Copy yesterday". */
export function findPreviousDayPlan(
  todayDate: string,
  dailyPlans: Record<string, TradePlan> = {},
  plans: TradePlan[] = [],
): TradePlan | null {
  const merged = hydrateDailyPlansMap(plans, dailyPlans);
  const priorDates = Object.keys(merged)
    .filter((d) => d < todayDate)
    .sort((a, b) => b.localeCompare(a));
  if (priorDates.length === 0) return null;
  return merged[priorDates[0]!] ?? null;
}

/** Return the active ICT/NY Kill Zone label for a given Date (or null if outside kill zones). */
export function detectNyKillZone(now: Date = new Date()): string | null {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit",
    }).formatToParts(now);
    const h = Number(parts.find((p) => p.type === "hour")?.value ?? 0) % 24;
    const m = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
    const total = h * 60 + m;
    if (total >= 20 * 60 || total < 0) return "Asia Kill Zone";
    if (total >= 2 * 60 && total < 5 * 60) return "London Kill Zone";
    if (total >= 7 * 60 && total < 10 * 60) return "NY AM Kill Zone";
    if (total >= 10 * 60 && total < 11 * 60) return "NY Silver Bullet";
    if (total >= 13 * 60 + 30 && total < 16 * 60) return "NY PM Kill Zone";
    return null;
  } catch {
    return null;
  }
}

/** Derive Kill Zone label from an entry's NY clock time ("HH:MM") when plan.killZone isn't stored. */
export function detectKillZoneFromTime(hhmm?: string | null): string | null {
  const total = parseNyTimeToMinutes(hhmm);
  if (total === null) return null;
  if (total >= 20 * 60) return "Asia Kill Zone";
  if (total >= 2 * 60 && total < 5 * 60) return "London Kill Zone";
  if (total >= 7 * 60 && total < 10 * 60) return "NY AM Kill Zone";
  if (total >= 10 * 60 && total < 11 * 60) return "NY Silver Bullet";
  if (total >= 13 * 60 + 30 && total < 16 * 60) return "NY PM Kill Zone";
  return "Outside Kill Zone";
}
