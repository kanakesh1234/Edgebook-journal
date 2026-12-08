import type { JournalEntry } from "./types";

/* ------------------------------------------------------------------ */
/*  Trading timezone utilities                                         */
/*                                                                      */
/*  EdgeBook communicates trading time in America/New_York (with       */
/*  proper DST handling). Imported broker timestamps are commonly      */
/*  IST — normalize them at the import seam, never inside MINATO.      */
/* ------------------------------------------------------------------ */

export const TRADING_TZ = "America/New_York";
export const IMPORT_SOURCE_TZ = "Asia/Kolkata"; // broker exports (IST, UTC+5:30)

type Parts = Record<string, string>;

function partsInTz(date: Date, tz: string): Parts {
  const dtf = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const out: Parts = {};
  for (const p of dtf.formatToParts(date)) {
    if (p.type !== "literal") out[p.type] = p.value;
  }
  return out;
}

/** Offset (minutes east of UTC) of a timezone at a given instant. */
function tzOffsetMinutes(date: Date, tz: string): number {
  const p = partsInTz(date, tz);
  const asUtc = Date.UTC(
    Number(p.year),
    Number(p.month) - 1,
    Number(p.day),
    Number(p.hour) % 24,
    Number(p.minute),
    Number(p.second),
  );
  return (asUtc - date.getTime()) / 60000;
}

/** Convert a wall-clock time in `sourceTz` to the true UTC instant. */
export function zonedToUtc(dateStr: string, timeStr: string, sourceTz: string): Date | null {
  const guess = new Date(`${dateStr}T${timeStr || "00:00:00"}Z`);
  if (Number.isNaN(guess.getTime())) return null;
  const offset = tzOffsetMinutes(guess, sourceTz);
  const utc = new Date(guess.getTime() - offset * 60000);
  // Second pass handles boundaries where the offset itself shifts.
  const offset2 = tzOffsetMinutes(utc, sourceTz);
  return offset2 === offset ? utc : new Date(guess.getTime() - offset2 * 60000);
}

/** YYYY-MM-DD of an instant as seen in New York. */
export function nyDateKey(ts: Date = new Date()): string {
  const p = partsInTz(ts, TRADING_TZ);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Numeric wall-clock parts in America/New_York (handles EST/EDT transitions cleanly). */
export function nyTimeParts(ts: Date | number = new Date()): {
  year: number;
  month: number; // 1..12
  day: number;
  hour: number; // 0..23
  minute: number;
  second: number;
  weekday: number; // 0=Sun..6=Sat
} {
  const d = typeof ts === "number" ? new Date(ts) : ts;
  const p = partsInTz(d, TRADING_TZ);
  const year = Number(p.year);
  const month = Number(p.month);
  const day = Number(p.day);
  const rawHour = Number(p.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const weekday = new Date(Date.UTC(year, month - 1, day, 12, 0, 0)).getUTCDay();
  return {
    year,
    month,
    day,
    hour,
    minute: Number(p.minute),
    second: Number(p.second),
    weekday,
  };
}

/** Current hour (0..23) in America/New_York. */
export function nyHour(ts: Date | number = new Date()): number {
  return nyTimeParts(ts).hour;
}

/** Current day of week (0=Sun..6=Sat) in America/New_York. */
export function nyWeekday(ts: Date | number = new Date()): number {
  return nyTimeParts(ts).weekday;
}

/** Current { year, month } (0-indexed month) in America/New_York. */
export function nyMonthYear(ts: Date | number = new Date()): { year: number; month: number } {
  const p = nyTimeParts(ts);
  return { year: p.year, month: p.month - 1 };
}

/**
 * Pure calendar UTC Date at noon for a YYYY-MM-DD date key.
 * Noon UTC ensures formatting or day math never shifts across local timezones or DST boundaries.
 */
export function calendarUtcDate(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1, 12, 0, 0));
}

/** Format an epoch timestamp or Date in America/New_York. */
export function formatNyDate(ts: number | Date, options: Intl.DateTimeFormatOptions): string {
  const d = typeof ts === "number" ? new Date(ts) : ts;
  return new Intl.DateTimeFormat("en-US", { ...options, timeZone: TRADING_TZ }).format(d);
}

/** Prop-account trading session clock boundary. */
export type SessionClock = "calendar" | "futures" | "cfd";

function addCalendarDays(key: string, days: number): string {
  const dt = calendarUtcDate(key);
  dt.setUTCDate(dt.getUTCDate() + days);
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
}

/**
 * Map a trade's NY date + NY wall-clock time ("HH:MM") to its prop-rule trading session date.
 * - "calendar": 00:00–23:59 NY (default for existing/legacy challenges)
 * - "futures":  6:00 PM ET → 5:00 PM ET next session (Fri >=18:00, Sat, Sun <18:00 map to Monday)
 * - "cfd":      5:00 PM ET → 5:00 PM ET next session
 */
export function sessionDateOf(
  dateKey: string,
  hhmm: string | null | undefined,
  clock: SessionClock = "calendar",
): string {
  if (clock === "calendar") return dateKey;
  const cleanTime = hhmm?.trim();
  if (!cleanTime || !/^\d{1,2}:\d{2}/.test(cleanTime)) return dateKey;
  const [hhStr, mmStr] = cleanTime.split(":");
  const mins = Number(hhStr) * 60 + Number(mmStr);
  if (!Number.isFinite(mins)) return dateKey;

  const dow = calendarUtcDate(dateKey).getUTCDay(); // 0=Sun..6=Sat

  if (clock === "futures") {
    const cutoff = 18 * 60; // 6:00 PM ET
    if (dow === 6) return addCalendarDays(dateKey, 2); // Saturday -> Monday
    if (dow === 0) return addCalendarDays(dateKey, 1); // Sunday (any time, incl. >=18:00) -> Monday
    if (dow === 5 && mins >= cutoff) return addCalendarDays(dateKey, 3); // Friday evening -> Monday
    if (mins >= cutoff) return addCalendarDays(dateKey, 1); // Mon-Thu >=18:00 -> next day
    return dateKey;
  }

  // CFD & Forex: 5:00 PM ET rollover
  const cutoff = 17 * 60;
  return mins >= cutoff ? addCalendarDays(dateKey, 1) : dateKey;
}

/** "9:34 AM" — New York wall-clock time (12-hour display). */
export function formatNyTime(ts: Date): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TRADING_TZ,
    hour: "numeric",
    minute: "2-digit",
  }).format(ts);
}

/** "09:40" — New York wall-clock time in 24-hour HH:MM format (for structured fields). */
export function formatNyTime24(ts: Date): string {
  const p = partsInTz(ts, TRADING_TZ);
  const h = p.hour === "24" ? "00" : p.hour;
  return `${h.padStart(2, "0")}:${p.minute}`;
}

/**
 * Normalize an imported timestamp (e.g. "08/05/2026 19:23:29" IST) into
 * the trading journal: NY date key + HH:MM NY clock time (24-hour).
 * Returns null when the input can't be parsed.
 */
export function normalizeImportedTimestamp(
  raw: string,
  sourceTz: string = IMPORT_SOURCE_TZ,
): { date: string; time: string } | null {
  const v = raw.trim();
  if (!v) return null;

  // MM/DD/YYYY HH:mm[:ss]
  let m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(v);
  // YYYY-MM-DD[ T]HH:mm[:ss]
  if (!m) m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(v);
  if (!m) return null;

  const [, a, b, y, hh = "0", mm = "0", ss = "0"] = m;
  // Detect whether the shape is ISO (year first) or US (month first)
  const iso = a.length === 4;
  const dateStr = iso ? `${a}-${b.padStart(2, "0")}-${y.padStart(2, "0")}` : `${y}-${a.padStart(2, "0")}-${b.padStart(2, "0")}`;
  const timeStr = `${hh.padStart(2, "0")}:${mm}:${ss}`;

  const utc = zonedToUtc(dateStr, timeStr, sourceTz);
  if (!utc) return null;
  return { date: nyDateKey(utc), time: formatNyTime24(utc) };
}

/** Does the cell carry a time-of-day component (vs a plain calendar date)? */
export function hasTimeComponent(raw: string): boolean {
  return /\d{1,2}:\d{2}/.test(raw);
}

/**
 * Historical dates shown to the trader use DD/MM/YYYY.
 */
export function formatHistoricalDate(dateKey: string): string {
  const [y, m, d] = dateKey.split("-");
  return `${d}/${m}/${y}`;
}

/** Most-recent-first copy of entries (helper for MINATO's history lookups). */
export function entriesNewestFirst(entries: JournalEntry[]): JournalEntry[] {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
}
