/**
 * Pure date helpers for the New Replay calendar and typed FROM/TO inputs.
 * All dates are handled as UTC YYYY-MM-DD keys so browser timezones never shift a day.
 */

export const DEFAULT_MIN_DATE = "2010-01-01";

export const SHORT_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export const FULL_MONTHS = [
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

const pad2 = (n: number) => String(n).padStart(2, "0");

export function formatYmd(year: number, monthIdx: number, day: number): string {
  return `${year}-${pad2(monthIdx + 1)}-${pad2(day)}`;
}

export function parseYmdParts(key: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const monthIdx = Number(m[2]) - 1;
  const d = Number(m[3]);
  if (monthIdx < 0 || monthIdx > 11 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, monthIdx, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== monthIdx ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m: monthIdx, d };
}

export function isWeekendYmd(key: string): boolean {
  const parts = parseYmdParts(key);
  if (!parts) return false;
  const dow = new Date(Date.UTC(parts.y, parts.m, parts.d)).getUTCDay();
  return dow === 0 || dow === 6;
}

export function addDaysYmd(key: string, delta: number): string | null {
  const parts = parseYmdParts(key);
  if (!parts) return null;
  const dt = new Date(Date.UTC(parts.y, parts.m, parts.d + delta));
  return dt.toISOString().slice(0, 10);
}

/**
 * Clamp a year/month view into [minDate, maxDate].
 */
export function clampYearMonth(
  year: number,
  monthIdx: number,
  minDate: string,
  maxDate: string,
): { y: number; m: number } {
  const minP = parseYmdParts(minDate) ?? { y: 2010, m: 0, d: 1 };
  const maxP = parseYmdParts(maxDate) ?? { y: 2026, m: 11, d: 31 };

  const targetTotal = year * 12 + monthIdx;
  const minTotal = minP.y * 12 + minP.m;
  const maxTotal = maxP.y * 12 + maxP.m;

  const clamped = Math.min(maxTotal, Math.max(minTotal, targetTotal));
  return { y: Math.floor(clamped / 12), m: clamped % 12 };
}

/**
 * Starting year of a 12-year decade grid page aligned to multiples of 12 (e.g. 2016..2027).
 */
export function decadePageStart(year: number, baseYear = 2016): number {
  const offset = year - baseYear;
  return baseYear + Math.floor(offset / 12) * 12;
}

export type TypedDateResult =
  | { ok: true; key: string }
  | { ok: false; reason: "incomplete" | "format" | "invalid" | "before-min" | "after-max" | "weekend" };

/**
 * Parse user-typed DD/MM/YYYY or YYYY-MM-DD input and validate against trading bounds [minDate, maxDate].
 */
export function parseTypedReplayDate(
  raw: string,
  minDate: string,
  maxDate: string,
): TypedDateResult {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, reason: "incomplete" };

  let year: number;
  let month: number;
  let day: number;

  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  const dmyMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(trimmed);

  if (isoMatch) {
    year = Number(isoMatch[1]);
    month = Number(isoMatch[2]);
    day = Number(isoMatch[3]);
  } else if (dmyMatch) {
    day = Number(dmyMatch[1]);
    month = Number(dmyMatch[2]);
    year = Number(dmyMatch[3]);
  } else {
    // Detect clearly non-date junk or partial entry still being typed.
    if (/^[\d/\-\s]{0,9}$/.test(trimmed)) {
      return { ok: false, reason: "incomplete" };
    }
    return { ok: false, reason: "format" };
  }

  const key = formatYmd(year, month - 1, day);
  if (!parseYmdParts(key)) {
    return { ok: false, reason: "invalid" };
  }
  if (key < minDate) {
    return { ok: false, reason: "before-min" };
  }
  if (key > maxDate) {
    return { ok: false, reason: "after-max" };
  }
  if (isWeekendYmd(key)) {
    return { ok: false, reason: "weekend" };
  }
  return { ok: true, key };
}

export function typedDateErrorMessage(
  reason: Exclude<TypedDateResult, { ok: true }>["reason"],
  minDate: string,
): string | null {
  switch (reason) {
    case "incomplete":
      return null;
    case "format":
      return "Use YYYY-MM-DD or DD/MM/YYYY";
    case "invalid":
      return "Enter a valid calendar date";
    case "before-min":
      return `Earliest available date is ${minDate}`;
    case "after-max":
      return "Future dates are not available";
    case "weekend":
      return "Pick a weekday (Mon–Fri)";
  }
}

/**
 * Step a date during keyboard navigation, skipping disabled weekends and clamping inside [minDate, maxDate].
 */
export function stepCalendarDay(
  startKey: string,
  dayDelta: number,
  minDate: string,
  maxDate: string,
): string | null {
  let cursor = startKey;
  const stepSign = dayDelta >= 0 ? 1 : -1;

  // First try stepping directly by dayDelta.
  let candidate = addDaysYmd(cursor, dayDelta);
  if (!candidate) return null;

  if (candidate < minDate) candidate = minDate;
  if (candidate > maxDate) candidate = maxDate;

  // If the target lands on a weekend, step in the direction of movement (or reverse if hitting bounds).
  let guard = 0;
  cursor = candidate;
  while (isWeekendYmd(cursor) && guard < 10) {
    guard += 1;
    const next = addDaysYmd(cursor, stepSign);
    if (!next || next < minDate || next > maxDate) break;
    cursor = next;
  }
  if (!isWeekendYmd(cursor) && cursor >= minDate && cursor <= maxDate) {
    return cursor;
  }

  // Fallback walk inward from bound if edge fell on a weekend.
  guard = 0;
  cursor = candidate;
  while (isWeekendYmd(cursor) && guard < 10) {
    guard += 1;
    const next = addDaysYmd(cursor, -stepSign);
    if (!next || next < minDate || next > maxDate) break;
    cursor = next;
  }
  return !isWeekendYmd(cursor) && cursor >= minDate && cursor <= maxDate ? cursor : null;
}

/**
 * Shift a date by months/years (used by PageUp/PageDown and Shift+PageUp/PageDown),
 * preserving the day number when possible and landing on a valid trading day in [minDate, maxDate].
 */
export function shiftDateByMonths(
  currentKey: string,
  monthDelta: number,
  minDate: string,
  maxDate: string,
): string | null {
  const parts = parseYmdParts(currentKey);
  if (!parts) return null;
  const clamped = clampYearMonth(parts.y, parts.m + monthDelta, minDate, maxDate);
  const daysInTarget = new Date(Date.UTC(clamped.y, clamped.m + 1, 0)).getUTCDate();
  const targetDay = Math.min(parts.d, daysInTarget);
  const raw = formatYmd(clamped.y, clamped.m, targetDay);
  const clampedKey = raw < minDate ? minDate : raw > maxDate ? maxDate : raw;
  if (!isWeekendYmd(clampedKey)) return clampedKey;
  return stepCalendarDay(clampedKey, 0, minDate, maxDate) ?? stepCalendarDay(clampedKey, -1, minDate, maxDate) ?? stepCalendarDay(clampedKey, 1, minDate, maxDate);
}
