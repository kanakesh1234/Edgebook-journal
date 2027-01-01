/* ------------------------------------------------------------------ */
/*  Fast America/New_York Wall-Clock Helpers                           */
/*  DST-safe via Intl.DateTimeFormat, cached per-minute/day for speed. */
/* ------------------------------------------------------------------ */

export interface NyWallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  /** Minutes since 00:00 ET (0..1439). */
  minutesOfDay: number;
  /** ISO date key in NY time, e.g. "2026-12-01". */
  dayKey: string;
  /** Short weekday name in NY time, e.g. "Mon", "Tue". */
  weekday: string;
  /** Day of week 0=Sun..6=Sat. */
  dow: number;
  /** ISO week key "YYYY-Www" based on NY Monday start. */
  weekKey: string;
}

const NY_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

const DOW_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const cache = new Map<number, NyWallClock>();

/** Convert Unix epoch seconds to America/New_York wall-clock components. */
export function toNyWallClock(unixSec: number): NyWallClock {
  const minuteBucket = Math.floor(unixSec / 60);
  const hit = cache.get(minuteBucket);
  if (hit) return hit;

  const parts = NY_FMT.formatToParts(new Date(minuteBucket * 60 * 1000));
  let year = 1970, month = 1, day = 1, hour = 0, minute = 0;
  let weekday = "Mon";
  for (const p of parts) {
    if (p.type === "year") year = Number(p.value);
    else if (p.type === "month") month = Number(p.value);
    else if (p.type === "day") day = Number(p.value);
    else if (p.type === "hour") hour = Number(p.value) % 24;
    else if (p.type === "minute") minute = Number(p.value);
    else if (p.type === "weekday") weekday = p.value;
  }

  const dow = DOW_MAP[weekday] ?? 1;
  const dayKey = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  // Compute Monday-anchored week key using pure calendar date math
  const utcDate = new Date(Date.UTC(year, month - 1, day));
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  utcDate.setUTCDate(utcDate.getUTCDate() + mondayOffset);
  const weekKey = `${utcDate.getUTCFullYear()}-${String(utcDate.getUTCMonth() + 1).padStart(2, "0")}-${String(utcDate.getUTCDate()).padStart(2, "0")}`;

  const res: NyWallClock = {
    year,
    month,
    day,
    hour,
    minute,
    minutesOfDay: hour * 60 + minute,
    dayKey,
    weekday,
    dow,
    weekKey,
  };

  if (cache.size > 16000) cache.clear();
  cache.set(minuteBucket, res);
  return res;
}

/**
 * Count weekday trading days elapsed between two Unix timestamps in NY time.
 * Same calendar day returns 0; Monday -> Thursday returns 3; Friday -> Monday returns 1.
 */
export function tradingDaysBetween(fromSec: number, toSec: number): number {
  if (toSec <= fromSec) return 0;
  const a = toNyWallClock(fromSec);
  const b = toNyWallClock(toSec);
  if (a.dayKey === b.dayKey) return 0;

  const cur = new Date(Date.UTC(a.year, a.month - 1, a.day));
  const end = new Date(Date.UTC(b.year, b.month - 1, b.day));
  let count = 0;
  while (cur < end && count < 365) {
    cur.setUTCDate(cur.getUTCDate() + 1);
    const d = cur.getUTCDay();
    if (d !== 0 && d !== 6) count++;
  }
  return count;
}

/** Format carry-forward age label per user spec: e.g. "Mon FPFVG, 3d old" or "Mon FPFVG". */
export function formatCarryAgeLabel(baseLabel: string, startSec: number, replaySec: number): {
  label: string;
  ageTradingDays: number;
} {
  const wc = toNyWallClock(startSec);
  const age = tradingDaysBetween(startSec, replaySec);
  if (age <= 0) {
    return { label: `${wc.weekday} ${baseLabel}`, ageTradingDays: 0 };
  }
  return { label: `${wc.weekday} ${baseLabel}, ${age}d old`, ageTradingDays: age };
}

export function tfDurationSec(tf: string): number {
  switch (tf) {
    case "1m": return 60;
    case "5m": return 300;
    case "15m": return 900;
    case "1h": return 3600;
    case "4h": return 14400;
    case "1D": return 86400;
    case "1W": return 604800;
    default: return 60;
  }
}
