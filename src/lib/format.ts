import { CURRENCY_SYMBOLS, type CurrencyCode } from "./types";
import { calendarUtcDate, nyDateKey } from "./tz";

/* ------------------------------ currency ------------------------------ */

export const MASKED_BALANCE = "••••";

export function currencySymbol(code: CurrencyCode): string {
  return CURRENCY_SYMBOLS[code] ?? "$";
}

export function formatMoney(
  value: number,
  code: CurrencyCode = "USD",
  opts?: { compact?: boolean; decimals?: number; masked?: boolean },
): string {
  if (opts?.masked) return MASKED_BALANCE;
  const sym = currencySymbol(code);
  const abs = Math.abs(value);
  let body: string;
  if (opts?.compact && abs >= 1_000_000) {
    body = `${(abs / 1_000_000).toFixed(abs >= 10_000_000 ? 0 : 1)}M`;
  } else if (opts?.compact && abs >= 10_000) {
    body = `${(abs / 1000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  } else if (opts?.decimals === 0 || (opts?.decimals === undefined && Number.isInteger(value))) {
    body = abs.toLocaleString("en-US", { maximumFractionDigits: 0 });
  } else {
    body = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  const sign = value < 0 ? "\u2212" : "";
  return `${sign}${sym}${body}`;
}

export function formatSignedMoney(
  value: number,
  code: CurrencyCode = "USD",
  opts?: { compact?: boolean; masked?: boolean },
): string {
  if (opts?.masked) return MASKED_BALANCE;
  const base = formatMoney(Math.abs(value), code, opts);
  if (value > 0) return `+${base}`;
  if (value < 0) return `\u2212${base}`;
  return base;
}

export function formatPct(fraction: number, decimals = 1): string {
  return `${(fraction * 100).toFixed(decimals)}%`;
}

/* -------------------------------- dates -------------------------------- */

/** Local calendar date key `YYYY-MM-DD`. */
export function dateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d);
}

/** Today's calendar date key `YYYY-MM-DD` in America/New_York trading time. */
export function todayKey(): string {
  return nyDateKey(new Date());
}

const NY_TIME_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Extract 24h `{ hh, mm, ss }` clock parts in America/New_York trading time. */
export function formatNyParts(ts: number | Date = Date.now()): { hh: string; mm: string; ss: string } {
  const parts = NY_TIME_FMT.formatToParts(typeof ts === "number" ? new Date(ts) : ts);
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? "00";
  let hh = get("hour");
  if (hh === "24") hh = "00";
  return {
    hh: hh.padStart(2, "0"),
    mm: get("minute").padStart(2, "0"),
    ss: get("second").padStart(2, "0"),
  };
}

/** Format timestamp as `"HH:MM"` in America/New_York trading time. */
export function nyHhmm(ts: number | Date = Date.now()): string {
  const { hh, mm } = formatNyParts(ts);
  return `${hh}:${mm}`;
}

/** Format timestamp as `"HH:MM:SS"` in America/New_York trading time. */
export function nyHhmmss(ts: number | Date = Date.now()): string {
  const { hh, mm, ss } = formatNyParts(ts);
  return `${hh}:${mm}:${ss}`;
}

const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const WEEKDAYS_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function weekdayLong(key: string): string {
  return WEEKDAYS_LONG[calendarUtcDate(key).getUTCDay()];
}
export function weekdayShort(key: string): string {
  return WEEKDAYS_SHORT[calendarUtcDate(key).getUTCDay()];
}
export function monthName(index: number): string {
  return MONTHS_LONG[((index % 12) + 12) % 12];
}

/** "Mon 12 May" */
export function formatDateMedium(key: string): string {
  const d = calendarUtcDate(key);
  return `${WEEKDAYS_SHORT[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()].slice(0, 3)}`;
}

/** "Monday, 12 May 2025" */
export function formatDateFull(key: string): string {
  const d = calendarUtcDate(key);
  return `${WEEKDAYS_LONG[d.getUTCDay()]}, ${d.getUTCDate()} ${MONTHS_LONG[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

export function relativeDayLabel(key: string): string | null {
  const t = todayKey();
  if (key === t) return "Today";
  if (key === addDays(t, -1)) return "Yesterday";
  return null;
}

export function addDays(key: string, days: number): string {
  const d = calendarUtcDate(key);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

export function monthLabel(year: number, monthIndex0: number): string {
  return `${MONTHS_LONG[monthIndex0]} ${year}`;
}

export function bytesToSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
