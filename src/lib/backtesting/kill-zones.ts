/* ------------------------------------------------------------------ */
/*  Backtesting Kill Zones                                            */
/*  ICT-standard New York windows + custom timezone-aware windows.    */
/*  Skips non-kill-zone bars, weekends, and holidays automatically    */
/*  using the actual loaded candle timeline.                          */
/* ------------------------------------------------------------------ */

import type { CandleData } from "./data/types";

export type KillZoneId = "off" | "asia" | "london" | "ny_am" | "ny_pm" | "custom";

export interface KillZoneConfig {
  id: KillZoneId;
  /** Start time in 24h HH:MM in `timeZone`. */
  startHHMM: string;
  /** End time in 24h HH:MM in `timeZone`. */
  endHHMM: string;
  /** IANA timezone string, default America/New_York. */
  timeZone: string;
}

export interface KillZonePreset {
  id: Exclude<KillZoneId, "off" | "custom">;
  label: string;
  shortLabel: string;
  startHHMM: string;
  endHHMM: string;
  timeZone: string;
  color: string;
}

export const KILL_ZONE_PRESETS: KillZonePreset[] = [
  {
    id: "asia",
    label: "Asia",
    shortLabel: "Asia",
    startHHMM: "20:00",
    endHHMM: "00:00",
    timeZone: "America/New_York",
    color: "#A78BFA",
  },
  {
    id: "london",
    label: "London",
    shortLabel: "London",
    startHHMM: "02:00",
    endHHMM: "05:00",
    timeZone: "America/New_York",
    color: "#38BDF8",
  },
  {
    id: "ny_am",
    label: "New York AM",
    shortLabel: "NY AM",
    startHHMM: "09:30",
    endHHMM: "11:30",
    timeZone: "America/New_York",
    color: "#34D399",
  },
  {
    id: "ny_pm",
    label: "New York PM",
    shortLabel: "NY PM",
    startHHMM: "13:30",
    endHHMM: "16:00",
    timeZone: "America/New_York",
    color: "#F59E0B",
  },
];

export const KILL_ZONE_TIMEZONES: Array<{ id: string; label: string }> = [
  { id: "America/New_York", label: "New York (NY)" },
  { id: "Europe/London", label: "London (GMT/BST)" },
  { id: "Asia/Tokyo", label: "Tokyo (JST)" },
  { id: "UTC", label: "UTC" },
];

export const DEFAULT_KILL_ZONE: KillZoneConfig = {
  id: "off",
  startHHMM: "09:30",
  endHHMM: "11:30",
  timeZone: "America/New_York",
};

export function presetForKillZone(id: KillZoneId): KillZonePreset | null {
  return KILL_ZONE_PRESETS.find((p) => p.id === id) ?? null;
}

export function getKillZoneLabel(cfg: KillZoneConfig): string {
  if (cfg.id === "off") return "Kill Zone";
  const preset = presetForKillZone(cfg.id);
  if (preset) return preset.shortLabel;
  return `${cfg.startHHMM}–${cfg.endHHMM}`;
}

export function getKillZoneColor(cfg: KillZoneConfig): string {
  if (cfg.id === "off") return "rgba(255,255,255,0.45)";
  return presetForKillZone(cfg.id)?.color ?? "#EAB308";
}

export function parseHHMM(hhmm: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return 0;
  const h = Math.max(0, Math.min(23, Number(m[1])));
  const min = Math.max(0, Math.min(59, Number(m[2])));
  return h * 60 + min;
}

const hmFmtCache = new Map<string, Intl.DateTimeFormat>();
const dayFmtCache = new Map<string, Intl.DateTimeFormat>();

function getHmFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = hmFmtCache.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    }
    hmFmtCache.set(timeZone, fmt);
  }
  return fmt;
}

function getDayFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = dayFmtCache.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone,
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    } catch {
      fmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    }
    dayFmtCache.set(timeZone, fmt);
  }
  return fmt;
}

/** Minutes since midnight (0..1439) for a UTC epoch second in the given IANA timezone. */
export function getMinutesInTimeZone(utcSec: number, timeZone: string): number {
  const parts = getHmFormatter(timeZone).formatToParts(new Date(utcSec * 1000));
  let h = 0;
  let m = 0;
  for (const p of parts) {
    if (p.type === "hour") h = Number(p.value) % 24;
    else if (p.type === "minute") m = Number(p.value);
  }
  return h * 60 + m;
}

/** True if `utcSec` falls inside the configured kill zone window (handles overnight wrap like 20:00–00:00). */
export function isUtcInKillZone(utcSec: number, cfg: KillZoneConfig): boolean {
  if (cfg.id === "off") return true;
  const startMin = parseHHMM(cfg.startHHMM);
  const rawEnd = parseHHMM(cfg.endHHMM);
  if (startMin === rawEnd) return true;

  const mins = getMinutesInTimeZone(utcSec, cfg.timeZone);
  // Special case: e.g. 20:00 to 00:00 means 20:00..23:59 (end at midnight = 1440)
  if (rawEnd === 0 && startMin > 0) {
    return mins >= startMin && mins < 1440;
  }
  if (rawEnd > startMin) {
    return mins >= startMin && mins < rawEnd;
  }
  // Overnight wrap (e.g. 20:00 to 02:00)
  return mins >= startMin || mins < rawEnd;
}

/**
 * Find the first loaded candle strictly after `afterUtc` that falls inside `cfg`.
 * Automatically skips weekends and market holidays because it scans actual candle timestamps.
 */
export function findNextKillZoneStartUtc(
  candles: readonly CandleData[],
  afterUtc: number,
  cfg: KillZoneConfig,
): number | null {
  if (cfg.id === "off" || candles.length === 0) return null;
  // Binary search for first candle with time > afterUtc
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
    if (isUtcInKillZone(candles[i].time, cfg)) {
      return candles[i].time;
    }
  }
  return null;
}

/** Short day + kill zone label for the transition pill, e.g. "Tue, Mar 18 · NY AM". */
export function formatKillZoneDayLabel(utcSec: number, cfg: KillZoneConfig): string {
  const day = getDayFormatter(cfg.timeZone).format(new Date(utcSec * 1000));
  return `${day} · ${getKillZoneLabel(cfg)}`;
}
