import { addDays } from "./format";
import { calendarUtcDate } from "./tz";
import type { JournalEntry, NoTradeLog, StreakFreezeState, TradePlan } from "./types";

export const MAX_STREAK_FREEZES = 3;

const MONTH_FULL = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

export interface StreakFreezeSummary {
  /** Normalized state to persist when `changed` is true. */
  nextState: StreakFreezeState;
  /** Whether `nextState` differs from the input `state`. */
  changed: boolean;
  /** Consecutive Mon-Fri active days kept intact (frozen weekdays preserve the chain without inflating count). */
  streak: number;
  /** Stored freezes remaining (0..3). */
  stored: number;
  maxStored: number;
  /** Full name of `today`'s calendar month (e.g. "December"). */
  monthName: string;
  /** True when this month's freeze token has been credited. */
  grantedThisMonth: boolean;
  /** Most recent frozen weekday inside the active chain, if any. */
  lastFrozenDate: string | null;
  /** Whether the trader already has activity logged on `today`. */
  doneToday: boolean;
}

function isWeekday(isoDate: string): boolean {
  const dow = calendarUtcDate(isoDate).getUTCDay();
  return dow >= 1 && dow <= 5;
}

function prevWeekday(isoDate: string): string {
  let cur = addDays(isoDate, -1);
  for (let i = 0; i < 7; i++) {
    if (isWeekday(cur)) return cur;
    cur = addDays(cur, -1);
  }
  return cur;
}

function clampStored(n: unknown): number {
  if (typeof n !== "number" || !Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(MAX_STREAK_FREEZES, Math.floor(n)));
}

function monthNameOf(isoDate: string): string {
  const m = Number(isoDate.slice(5, 7));
  if (!Number.isInteger(m) || m < 1 || m > 12) return "This month";
  return MONTH_FULL[m - 1] ?? "This month";
}

/**
 * Evaluate monthly Streak Freeze state ("1/month, up to 3 stored; covers a missed weekday")
 * and compute the protected Mon-Fri disciplined trading streak.
 */
export function computeStreakFreezeSummary(
  state: StreakFreezeState | undefined,
  entries: readonly Pick<JournalEntry, "date">[],
  dayLogs: readonly Pick<NoTradeLog, "date">[],
  today: string,
  plans: readonly Pick<TradePlan, "date">[] = [],
  extraActiveDates: readonly string[] = [],
): StreakFreezeSummary {
  const currentMonth = today.slice(0, 7);
  const activeDates = new Set<string>();
  for (const e of entries) if (e.date && e.date <= today) activeDates.add(e.date);
  for (const d of dayLogs) if (d.date && d.date <= today) activeDates.add(d.date);
  for (const p of plans) if (p.date && p.date <= today) activeDates.add(p.date);
  for (const d of extraActiveDates) if (d && d <= today) activeDates.add(d);

  // 1. Grant 1 monthly freeze on first initialization or when a new calendar month begins (capped at 3).
  let stored: number;
  let lastGrantedMonth = state?.lastGrantedMonth;
  if (!lastGrantedMonth) {
    stored = clampStored(state?.stored ?? 1);
    lastGrantedMonth = currentMonth;
  } else if (lastGrantedMonth < currentMonth) {
    stored = Math.min(MAX_STREAK_FREEZES, clampStored(state?.stored ?? 0) + 1);
    lastGrantedMonth = currentMonth;
  } else {
    stored = clampStored(state?.stored ?? 0);
  }

  const frozenSet = new Set<string>(
    (state?.frozenDates ?? []).filter((d) => typeof d === "string" && d <= today && isWeekday(d)),
  );

  // Walk backwards across Mon-Fri weekdays to verify continuity & cover small gaps when freezes remain.
  const doneToday = isWeekday(today) && activeDates.has(today);
  let cursor = doneToday ? today : prevWeekday(today);

  if (activeDates.size > 0) {
    // Track how many freezes are left while stepping backwards across up to ~260 weekdays (1 trading year).
    for (let step = 0; step < 260; step++) {
      if (activeDates.has(cursor) || frozenSet.has(cursor)) {
        cursor = prevWeekday(cursor);
        continue;
      }

      if (stored <= 0) break;

      // Only consume freeze(s) if bridging <= `stored` missed weekdays reconnects to an active or frozen day.
      let probe = prevWeekday(cursor);
      let bridgeLen = 1;
      let reconnected = false;
      while (bridgeLen <= stored) {
        if (activeDates.has(probe) || frozenSet.has(probe)) {
          reconnected = true;
          break;
        }
        probe = prevWeekday(probe);
        bridgeLen++;
      }

      if (!reconnected) break;

      // Cover the missed gap from `cursor` back to `probe` (exclusive).
      let fill = cursor;
      for (let k = 0; k < bridgeLen && stored > 0; k++) {
        frozenSet.add(fill);
        stored = Math.max(0, stored - 1);
        fill = prevWeekday(fill);
      }
      cursor = prevWeekday(fill);
    }
  }

  // Recompute the continuous protected streak count (counting active days; frozen weekdays bridge the gap).
  let streak = 0;
  let lastFrozenDate: string | null = null;
  if (activeDates.size > 0) {
    let walk = doneToday ? today : prevWeekday(today);
    for (let step = 0; step < 260; step++) {
      if (activeDates.has(walk)) {
        streak++;
        walk = prevWeekday(walk);
      } else if (frozenSet.has(walk)) {
        if (!lastFrozenDate) lastFrozenDate = walk;
        walk = prevWeekday(walk);
      } else {
        break;
      }
    }
    // Avoid counting leading frozen days with 0 active days behind them.
    if (streak === 0) lastFrozenDate = null;
  }

  const nextFrozen = Array.from(frozenSet).sort().slice(-90);
  const nextState: StreakFreezeState = {
    stored,
    lastGrantedMonth,
    frozenDates: nextFrozen,
  };

  const prevFrozen = state?.frozenDates ?? [];
  const changed =
    state?.stored !== nextState.stored ||
    state?.lastGrantedMonth !== nextState.lastGrantedMonth ||
    prevFrozen.length !== nextFrozen.length ||
    prevFrozen.some((d, i) => d !== nextFrozen[i]);

  return {
    nextState,
    changed,
    streak,
    stored,
    maxStored: MAX_STREAK_FREEZES,
    monthName: monthNameOf(today),
    grantedThisMonth: lastGrantedMonth === currentMonth,
    lastFrozenDate,
    doneToday,
  };
}
