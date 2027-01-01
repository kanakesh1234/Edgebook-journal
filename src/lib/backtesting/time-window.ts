import { TRADING_TZ, zonedToUtc } from "../tz";
import type { CandleData } from "./data/types";
import type { BacktestConfig, DailyTimeWindow } from "./types";

export interface DailyTimeWindowPreset {
  id: string;
  label: string;
  shortLabel: string;
  startTime: string;
  endTime: string;
  timeZone: string;
  fullDay: boolean;
  isUserPreset?: boolean;
}

export interface TimeZoneOption {
  id: string;
  label: string;
  shortCode: string;
  city: string;
}

export const FULL_DAY_WINDOW: DailyTimeWindow = {
  presetId: "full_day",
  startTime: "08:30",
  endTime: "10:45",
  timeZone: TRADING_TZ,
  fullDay: true,
  flattenAtEnd: true,
  label: "Full day",
};

export const DEFAULT_DAILY_WINDOW: DailyTimeWindow = {
  presetId: "custom",
  startTime: "08:30",
  endTime: "10:45",
  timeZone: TRADING_TZ,
  fullDay: false,
  flattenAtEnd: true,
};

export const TIME_WINDOW_PRESETS: DailyTimeWindowPreset[] = [
  {
    id: "full_day",
    label: "Full day",
    shortLabel: "Full day",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: TRADING_TZ,
    fullDay: true,
  },
  {
    id: "ny_kz",
    label: "NY killzone",
    shortLabel: "NY killzone",
    startTime: "08:30",
    endTime: "11:30",
    timeZone: TRADING_TZ,
    fullDay: false,
  },
  {
    id: "london_kz",
    label: "London killzone",
    shortLabel: "London killzone",
    startTime: "02:00",
    endTime: "05:00",
    timeZone: TRADING_TZ,
    fullDay: false,
  },
  {
    id: "asia",
    label: "Asia",
    shortLabel: "Asia",
    startTime: "20:00",
    endTime: "00:00",
    timeZone: TRADING_TZ,
    fullDay: false,
  },
  {
    id: "ny_am",
    label: "NY AM",
    shortLabel: "NY AM",
    startTime: "09:30",
    endTime: "11:00",
    timeZone: TRADING_TZ,
    fullDay: false,
  },
  {
    id: "silver_bullet",
    label: "Silver Bullet",
    shortLabel: "Silver Bullet",
    startTime: "10:00",
    endTime: "11:00",
    timeZone: TRADING_TZ,
    fullDay: false,
  },
];

const BASE_TIMEZONES: TimeZoneOption[] = [
  { id: "America/New_York", label: "New York", shortCode: "NY", city: "America/New_York" },
  { id: "America/Chicago", label: "Chicago", shortCode: "CT", city: "America/Chicago" },
  { id: "Europe/London", label: "London", shortCode: "UK", city: "Europe/London" },
  { id: "Europe/Berlin", label: "Frankfurt", shortCode: "CET", city: "Europe/Berlin" },
  { id: "Asia/Tokyo", label: "Tokyo", shortCode: "JST", city: "Asia/Tokyo" },
  { id: "Australia/Sydney", label: "Sydney", shortCode: "AEST", city: "Australia/Sydney" },
  { id: "UTC", label: "UTC", shortCode: "UTC", city: "UTC" },
];

export function getTimeZoneOptions(): TimeZoneOption[] {
  let localTz = "";
  try {
    localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    localTz = "";
  }
  if (!localTz || BASE_TIMEZONES.some((z) => z.id === localTz)) {
    return BASE_TIMEZONES;
  }
  const shortPart = localTz.split("/").pop()?.replace(/_/g, " ") || "Local";
  return [
    ...BASE_TIMEZONES,
    { id: localTz, label: `${shortPart} (Local)`, shortCode: "Local", city: localTz },
  ];
}

export function shortZoneCode(timeZone: string): string {
  const hit = BASE_TIMEZONES.find((z) => z.id === timeZone);
  if (hit) return hit.shortCode;
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
    }).formatToParts(new Date());
    const name = parts.find((p) => p.type === "timeZoneName")?.value;
    if (name && name.length <= 6) return name;
  } catch {
    // ignore
  }
  return timeZone.split("/").pop()?.replace(/_/g, " ") || "NY";
}

export function parseHHMMToMinutes(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec((hhmm || "").trim());
  if (!m) return 0;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

export function minutesToHHMM(mins: number): string {
  const wrapped = ((Math.round(mins) % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function windowDurationMinutes(startTime: string, endTime: string): number {
  const start = parseHHMMToMinutes(startTime);
  const end = parseHHMMToMinutes(endTime);
  if (start === end) return 0;
  return end > start ? end - start : 1440 - start + end;
}

export function isOvernightWindow(startTime: string, endTime: string): boolean {
  const start = parseHHMMToMinutes(startTime);
  const end = parseHHMMToMinutes(endTime);
  return end <= start;
}

export function validateDailyWindow(w: Pick<DailyTimeWindow, "fullDay" | "startTime" | "endTime">): string | null {
  if (w.fullDay) return null;
  const mins = windowDurationMinutes(w.startTime, w.endTime);
  if (mins === 0) return "Start and end times cannot be identical.";
  if (mins < 5) return "Time window must be at least 5 minutes.";
  return null;
}

export function formatWindowDurationLabel(minutes: number): string {
  if (minutes <= 0) return "0 m";
  const hrs = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hrs > 0 && rem > 0) return `${hrs} h ${rem} m`;
  if (hrs > 0) return `${hrs} h`;
  return `${rem} m`;
}

export function formatTimeWindowCompact(w: DailyTimeWindow | null | undefined): string {
  if (!w || w.fullDay) return "Full day";
  return `${w.startTime} – ${w.endTime} ${shortZoneCode(w.timeZone)}`;
}

export function formatTimeWindowFooter(w: DailyTimeWindow | null | undefined): string | null {
  if (!w || w.fullDay) return null;
  return `${w.startTime}–${w.endTime} ${shortZoneCode(w.timeZone)}`;
}

export function countTradingDaysInclusive(fromYmd: string, toYmd: string): number {
  if (!fromYmd || !toYmd) return 0;
  const start = new Date(`${fromYmd}T12:00:00Z`);
  const end = new Date(`${toYmd}T12:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
  let count = 0;
  const cur = new Date(start);
  while (cur <= end) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) count += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return count;
}

export function resolveWindowFromConfig(
  cfg: Pick<BacktestConfig, "dailyWindow" | "sessionId" | "customSession"> | null | undefined,
): DailyTimeWindow {
  if (cfg?.dailyWindow) {
    return {
      ...DEFAULT_DAILY_WINDOW,
      ...cfg.dailyWindow,
      flattenAtEnd: cfg.dailyWindow.flattenAtEnd ?? true,
    };
  }
  // Journal trade replay or explicit custom legacy session preserves its custom window
  if (cfg?.sessionId === "custom" && cfg.customSession) {
    return {
      presetId: "custom",
      startTime: cfg.customSession.startTime,
      endTime: cfg.customSession.endTime,
      timeZone: cfg.customSession.timezone || TRADING_TZ,
      fullDay: false,
      flattenAtEnd: true,
    };
  }
  // Migration: legacy Market-only sessions (or unset) open cleanly as Full day.
  return { ...FULL_DAY_WINDOW };
}

/**
 * Resolve UTC ISO period bounds for loading bars across [fromDate, toDate].
 * Full days are loaded in the window's IANA timezone (expanding past midnight on overnight windows).
 */
export function resolvePeriodForWindowUtc(
  fromDate: string,
  toDate: string,
  window: DailyTimeWindow,
): { startUtc: string; endUtc: string } | null {
  const tz = window.timeZone || TRADING_TZ;
  const start = zonedToUtc(fromDate, "00:00:00", tz);
  let endDate = toDate;
  if (!window.fullDay && isOvernightWindow(window.startTime, window.endTime)) {
    const next = new Date(`${toDate}T12:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    endDate = next.toISOString().slice(0, 10);
    const end = zonedToUtc(endDate, `${window.endTime}:00`, tz);
    if (!start || !end) return null;
    return { startUtc: start.toISOString(), endUtc: end.toISOString() };
  }
  const end = zonedToUtc(endDate, "23:59:59", tz);
  if (!start || !end) return null;
  return { startUtc: start.toISOString(), endUtc: end.toISOString() };
}

const hmFmtCache = new Map<string, Intl.DateTimeFormat>();
const ymdFmtCache = new Map<string, Intl.DateTimeFormat>();
const dayLabelFmtCache = new Map<string, Intl.DateTimeFormat>();

function hmFmt(tz: string): Intl.DateTimeFormat {
  let fmt = hmFmtCache.get(tz);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: TRADING_TZ,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    }
    hmFmtCache.set(tz, fmt);
  }
  return fmt;
}

function ymdFmt(tz: string): Intl.DateTimeFormat {
  let fmt = ymdFmtCache.get(tz);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: TRADING_TZ,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      });
    }
    ymdFmtCache.set(tz, fmt);
  }
  return fmt;
}

function dayLabelFmt(tz: string): Intl.DateTimeFormat {
  let fmt = dayLabelFmtCache.get(tz);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        month: "short",
        day: "numeric",
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: TRADING_TZ,
        month: "short",
        day: "numeric",
      });
    }
    dayLabelFmtCache.set(tz, fmt);
  }
  return fmt;
}

export function getMinutesInZone(utcSec: number, timeZone: string): number {
  const parts = hmFmt(timeZone).formatToParts(new Date(utcSec * 1000));
  let h = 0;
  let m = 0;
  for (const p of parts) {
    if (p.type === "hour") h = Number(p.value) % 24;
    else if (p.type === "minute") m = Number(p.value);
  }
  return h * 60 + m;
}

export function getDateKeyInZone(utcSec: number, timeZone: string): string {
  const parts = ymdFmt(timeZone).formatToParts(new Date(utcSec * 1000));
  let y = "1970";
  let mo = "01";
  let d = "01";
  for (const p of parts) {
    if (p.type === "year") y = p.value;
    else if (p.type === "month") mo = p.value;
    else if (p.type === "day") d = p.value;
  }
  return `${y}-${mo}-${d}`;
}

export function isUtcInDailyWindow(utcSec: number, w: DailyTimeWindow | null | undefined): boolean {
  if (!w || w.fullDay) return true;
  const startMin = parseHHMMToMinutes(w.startTime);
  const rawEnd = parseHHMMToMinutes(w.endTime);
  if (startMin === rawEnd) return true;

  const mins = getMinutesInZone(utcSec, w.timeZone || TRADING_TZ);
  if (rawEnd === 0 && startMin > 0) {
    return mins >= startMin && mins < 1440;
  }
  if (rawEnd > startMin) {
    return mins >= startMin && mins < rawEnd;
  }
  return mins >= startMin || mins < rawEnd;
}

/**
 * Compute logical trading-session date key for grouping bars into windows.
 * For overnight windows (e.g. 20:00 -> 02:00), bars after midnight still belong
 * to the session that started the evening before.
 */
export function getWindowSessionKey(utcSec: number, w: DailyTimeWindow | null | undefined): string {
  const tz = w?.timeZone || TRADING_TZ;
  if (!w || w.fullDay) return getDateKeyInZone(utcSec, tz);
  const startMin = parseHHMMToMinutes(w.startTime);
  const rawEnd = parseHHMMToMinutes(w.endTime);
  if (rawEnd <= startMin) {
    const mins = getMinutesInZone(utcSec, tz);
    if (mins < startMin) {
      // Shift back 24h so 00:00..02:00 attaches to the previous evening's session key
      return getDateKeyInZone(utcSec - 86400, tz);
    }
  }
  return getDateKeyInZone(utcSec, tz);
}

export function findFirstWindowBar(candles: readonly CandleData[], w: DailyTimeWindow): number | null {
  if (candles.length === 0) return null;
  if (w.fullDay) return candles[0].time;
  for (let i = 0; i < candles.length; i++) {
    if (isUtcInDailyWindow(candles[i].time, w)) return candles[i].time;
  }
  return null;
}

export function findNextWindowBar(
  candles: readonly CandleData[],
  afterUtc: number,
  w: DailyTimeWindow,
): number | null {
  if (candles.length === 0) return null;
  let lo = 0;
  let hi = candles.length - 1;
  let startIdx = candles.length;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time > afterUtc) {
      startIdx = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  for (let i = startIdx; i < candles.length; i++) {
    if (isUtcInDailyWindow(candles[i].time, w)) return candles[i].time;
  }
  return null;
}

export function findPrevWindowBar(
  candles: readonly CandleData[],
  beforeUtc: number,
  w: DailyTimeWindow,
): number | null {
  if (candles.length === 0) return null;
  let lo = 0;
  let hi = candles.length - 1;
  let endIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (candles[mid].time < beforeUtc) {
      endIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  for (let i = endIdx; i >= 0; i--) {
    if (isUtcInDailyWindow(candles[i].time, w)) return candles[i].time;
  }
  return null;
}

export function findAdjacentWindowSessionStart(
  candles: readonly CandleData[],
  currentTime: number,
  dir: 1 | -1,
  w: DailyTimeWindow,
): number | null {
  if (candles.length === 0) return null;
  const curKey = getWindowSessionKey(currentTime, w);
  if (dir === 1) {
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i];
      if (c.time <= currentTime) continue;
      if (!isUtcInDailyWindow(c.time, w)) continue;
      if (getWindowSessionKey(c.time, w) !== curKey) {
        return c.time;
      }
    }
    return null;
  }

  let prevKey: string | null = null;
  let sessionStart: number | null = null;
  for (let i = candles.length - 1; i >= 0; i--) {
    const c = candles[i];
    if (c.time >= currentTime) continue;
    if (!isUtcInDailyWindow(c.time, w)) continue;
    const key = getWindowSessionKey(c.time, w);
    if (prevKey === null) {
      if (key === curKey) continue;
      prevKey = key;
      sessionStart = c.time;
    } else if (key === prevKey) {
      sessionStart = c.time;
    } else {
      break;
    }
  }
  return sessionStart;
}

export function countMissingTradingDaysBetween(fromSec: number, toSec: number, timeZone: string): number {
  const fromKey = getDateKeyInZone(fromSec, timeZone);
  const toKey = getDateKeyInZone(toSec, timeZone);
  const cur = new Date(`${fromKey}T12:00:00Z`);
  const end = new Date(`${toKey}T12:00:00Z`);
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime())) return 0;
  cur.setUTCDate(cur.getUTCDate() + 1);
  let missed = 0;
  while (cur < end) {
    const dow = cur.getUTCDay();
    if (dow !== 0 && dow !== 6) missed += 1;
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return missed;
}

export function formatWindowTransitionToast(nextBarUtc: number, w: DailyTimeWindow): string {
  const tz = w.timeZone || TRADING_TZ;
  const day = dayLabelFmt(tz).format(new Date(nextBarUtc * 1000));
  const time = hmFmt(tz).format(new Date(nextBarUtc * 1000));
  return `Window closed · next session ${day}, ${time} ${shortZoneCode(tz)}`;
}

const DRAFT_WINDOW_KEY = "edgebook:bt-draft-window:v2";

export function loadDraftDailyWindow(): DailyTimeWindow {
  if (typeof window === "undefined") return { ...DEFAULT_DAILY_WINDOW };
  try {
    const raw = window.sessionStorage.getItem(DRAFT_WINDOW_KEY);
    if (!raw) return { ...DEFAULT_DAILY_WINDOW };
    const parsed = JSON.parse(raw) as Partial<DailyTimeWindow>;
    if (typeof parsed.startTime === "string" && typeof parsed.endTime === "string") {
      return {
        ...DEFAULT_DAILY_WINDOW,
        ...parsed,
        timeZone: parsed.timeZone || TRADING_TZ,
        fullDay: Boolean(parsed.fullDay),
        flattenAtEnd: parsed.flattenAtEnd ?? true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_DAILY_WINDOW };
}

export function saveDraftDailyWindow(w: DailyTimeWindow): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(DRAFT_WINDOW_KEY, JSON.stringify(w));
  } catch {
    // ignore storage errors
  }
}

const CUSTOM_PRESETS_KEY = "edgebook:bt-window-presets:v1";

export function loadCustomTimeWindowPresets(): DailyTimeWindowPreset[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is DailyTimeWindowPreset =>
        Boolean(p && typeof p.id === "string" && typeof p.label === "string" && typeof p.startTime === "string" && typeof p.endTime === "string"),
    );
  } catch {
    return [];
  }
}

export function saveCustomTimeWindowPreset(preset: DailyTimeWindowPreset): DailyTimeWindowPreset[] {
  const current = loadCustomTimeWindowPresets().filter((p) => p.id !== preset.id);
  const next = [...current, { ...preset, isUserPreset: true }];
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}

export function deleteCustomTimeWindowPreset(id: string): DailyTimeWindowPreset[] {
  const next = loadCustomTimeWindowPresets().filter((p) => p.id !== id);
  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }
  return next;
}
