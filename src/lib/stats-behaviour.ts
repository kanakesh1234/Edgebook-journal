import type { JournalEntry } from "./types";

/* ------------------------------------------------------------------ */
/*  Pure behavioural & slice analytics — no React, fully testable      */
/* ------------------------------------------------------------------ */

export type StatUnit = "currency" | "r";

export type SliceKind =
  | "day"
  | "session"
  | "time"
  | "symbol"
  | "frequency"
  | "hold"
  | "size"
  | "month"
  | "weekOfMonth"
  | "side";

export interface SliceRow {
  key: string;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  totalR: number;
  avgR: number | null;
  avgPnl: number;
}

export interface AnalyticsInsight {
  id: string;
  headline: string;
  detail: string;
  tone: "profit" | "loss" | "neutral";
}

const WEEKDAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Parse "HH:MM" into minutes since midnight, or null when invalid. */
export function parseClockMinutes(hhmm?: string | null): number | null {
  if (!hhmm) return null;
  const m = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/** Derive hold duration in minutes from explicit holdMinutes, entry/exit clock times, or holdDuration text. */
export function parseHoldMinutes(entry: JournalEntry): number | null {
  if (typeof entry.holdMinutes === "number" && Number.isFinite(entry.holdMinutes) && entry.holdMinutes >= 0) {
    return entry.holdMinutes;
  }
  const start = parseClockMinutes(entry.entryTime);
  const end = parseClockMinutes(entry.exitTime);
  if (start !== null && end !== null) {
    const diff = end >= start ? end - start : end + 1440 - start;
    return diff;
  }
  const text = entry.holdDuration?.trim().toLowerCase();
  if (!text) return null;
  const secMatch = /(\d+(?:\.\d+)?)\s*s/.exec(text);
  const minMatch = /(\d+(?:\.\d+)?)\s*m/.exec(text);
  const hrMatch = /(\d+(?:\.\d+)?)\s*h/.exec(text);
  if (!secMatch && !minMatch && !hrMatch) return null;
  const hrs = hrMatch ? Number(hrMatch[1]) : 0;
  const mins = minMatch ? Number(minMatch[1]) : 0;
  const secs = secMatch ? Number(secMatch[1]) : 0;
  return hrs * 60 + mins + secs / 60;
}

/** Sort entries chronologically by date, entryTime, then createdAt. */
export function sortEntriesChronologically(entries: JournalEntry[]): JournalEntry[] {
  return [...entries].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    const ta = parseClockMinutes(a.entryTime);
    const tb = parseClockMinutes(b.entryTime);
    if (ta !== null && tb !== null && ta !== tb) return ta - tb;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return a.createdAt - b.createdAt;
  });
}

function classifySession(mins: number | null): string {
  if (mins === null) return "Untimed";
  if (mins < 570) return "Pre-market (<9:30)";
  if (mins < 720) return "NY AM (9:30–12:00)";
  if (mins < 810) return "Lunch (12:00–13:30)";
  if (mins < 960) return "NY PM (13:30–16:00)";
  return "After hours";
}

function classifyHold(mins: number | null): string {
  if (mins === null) return "Unknown";
  if (mins < 2) return "<2 min";
  if (mins < 10) return "2–10 min";
  if (mins < 30) return "10–30 min";
  if (mins < 60) return "30–60 min";
  return "60+ min";
}

function dayCountsMap(entries: JournalEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.date, (counts.get(e.date) ?? 0) + 1);
  return counts;
}

function sliceKeyAndLabel(
  entry: JournalEntry,
  kind: SliceKind,
  dayCounts: Map<string, number>,
): { key: string; label: string } {
  switch (kind) {
    case "day": {
      const dt = new Date(`${entry.date}T12:00:00Z`);
      const idx = Number.isNaN(dt.getTime()) ? -1 : dt.getUTCDay();
      return idx >= 0
        ? { key: `day:${idx}`, label: WEEKDAY_NAMES[idx] }
        : { key: "day:unknown", label: "Unknown" };
    }
    case "session": {
      const label = classifySession(parseClockMinutes(entry.entryTime));
      return { key: `session:${label}`, label };
    }
    case "time": {
      const mins = parseClockMinutes(entry.entryTime);
      if (mins === null) return { key: "time:unknown", label: "Untimed" };
      const hr = Math.floor(mins / 60);
      const label = `${String(hr).padStart(2, "0")}:00`;
      return { key: `time:${hr}`, label };
    }
    case "symbol": {
      const sym = entry.instrument.trim() || "Unknown";
      return { key: `symbol:${sym}`, label: sym };
    }
    case "frequency": {
      const n = dayCounts.get(entry.date) ?? 1;
      const label = n === 1 ? "1 trade/day" : n === 2 ? "2 trades/day" : n <= 4 ? "3–4 trades/day" : "5+ trades/day";
      return { key: `freq:${label}`, label };
    }
    case "hold": {
      const label = classifyHold(parseHoldMinutes(entry));
      return { key: `hold:${label}`, label };
    }
    case "size": {
      const q = entry.quantity;
      if (q == null || !Number.isFinite(q) || q <= 0) return { key: "size:unknown", label: "Unspecified" };
      const label = q <= 1 ? "1 unit" : q <= 3 ? "2–3 units" : "4+ units";
      return { key: `size:${label}`, label };
    }
    case "month": {
      const m = Number(entry.date.slice(5, 7));
      if (!Number.isFinite(m) || m < 1 || m > 12) return { key: "month:unknown", label: "Unknown" };
      const label = `${MONTH_NAMES[m - 1]} ${entry.date.slice(0, 4)}`;
      return { key: `month:${entry.date.slice(0, 7)}`, label };
    }
    case "weekOfMonth": {
      const d = Number(entry.date.slice(8, 10));
      if (!Number.isFinite(d) || d < 1) return { key: "wom:unknown", label: "Unknown" };
      const w = Math.min(5, Math.ceil(d / 7));
      return { key: `wom:${w}`, label: `Week ${w}` };
    }
    case "side": {
      const label = entry.direction === "long" ? "Long" : entry.direction === "short" ? "Short" : "Unspecified";
      return { key: `side:${label}`, label };
    }
  }
}

/** Aggregate trades into any of the 10 Ink-style analytical slices. */
export function computeSlices(entries: JournalEntry[], kind: SliceKind): SliceRow[] {
  const dayCounts = dayCountsMap(entries);
  const buckets = new Map<
    string,
    { key: string; label: string; trades: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }
  >();

  for (const e of entries) {
    const { key, label } = sliceKeyAndLabel(e, kind, dayCounts);
    let b = buckets.get(key);
    if (!b) {
      b = { key, label, trades: 0, wins: 0, losses: 0, netPnl: 0, rSum: 0, rCount: 0 };
      buckets.set(key, b);
    }
    b.trades += 1;
    b.netPnl += e.pnl;
    if (e.pnl > 0) b.wins += 1;
    else if (e.pnl < 0) b.losses += 1;
    if (e.rr != null && Number.isFinite(e.rr)) {
      b.rSum += e.rr;
      b.rCount += 1;
    }
  }

  return [...buckets.values()].map((b) => {
    const decided = b.wins + b.losses;
    return {
      key: b.key,
      label: b.label,
      trades: b.trades,
      wins: b.wins,
      losses: b.losses,
      winRate: decided > 0 ? b.wins / decided : 0,
      netPnl: b.netPnl,
      totalR: b.rSum,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
      avgPnl: b.trades > 0 ? b.netPnl / b.trades : 0,
    };
  });
}

export interface WaitBucketRow {
  bucket: "<5 min" | "5–15 min" | "15–60 min" | "60+ min";
  trades: number;
  winRate: number;
  netPnl: number;
  avgPnl: number;
  avgR: number | null;
}

/** Measure expectancy of re-entries after a losing trade on the same day. */
export function computePostLossWait(entries: JournalEntry[]): WaitBucketRow[] {
  const order: WaitBucketRow["bucket"][] = ["<5 min", "5–15 min", "15–60 min", "60+ min"];
  const map = new Map<WaitBucketRow["bucket"], { trades: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }>();
  for (const k of order) map.set(k, { trades: 0, wins: 0, losses: 0, netPnl: 0, rSum: 0, rCount: 0 });

  const sorted = sortEntriesChronologically(entries);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    if (prev.date !== curr.date || prev.pnl >= 0) continue;
    const prevExit = parseClockMinutes(prev.exitTime) ?? parseClockMinutes(prev.entryTime);
    const currEntry = parseClockMinutes(curr.entryTime);
    if (prevExit === null || currEntry === null || currEntry < prevExit) continue;

    const gap = currEntry - prevExit;
    const bucket: WaitBucketRow["bucket"] =
      gap < 5 ? "<5 min" : gap <= 15 ? "5–15 min" : gap <= 60 ? "15–60 min" : "60+ min";
    const b = map.get(bucket)!;
    b.trades += 1;
    b.netPnl += curr.pnl;
    if (curr.pnl > 0) b.wins += 1;
    else if (curr.pnl < 0) b.losses += 1;
    if (curr.rr != null && Number.isFinite(curr.rr)) {
      b.rSum += curr.rr;
      b.rCount += 1;
    }
  }

  return order.map((bucket) => {
    const b = map.get(bucket)!;
    const decided = b.wins + b.losses;
    return {
      bucket,
      trades: b.trades,
      winRate: decided > 0 ? b.wins / decided : 0,
      netPnl: b.netPnl,
      avgPnl: b.trades > 0 ? b.netPnl / b.trades : 0,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
    };
  });
}

export interface TradeOrdinalRow {
  ordinalLabel: string;
  trades: number;
  winRate: number;
  netPnl: number;
  avgPnl: number;
  avgR: number | null;
}

/** Measure performance by trade number within the trading day (1st, 2nd, 3rd, 4th, 5th+). */
export function computeTradeOrdinalStats(entries: JournalEntry[]): TradeOrdinalRow[] {
  const labels = ["1st", "2nd", "3rd", "4th", "5th+"];
  const buckets = new Map<string, { trades: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }>();
  for (const l of labels) buckets.set(l, { trades: 0, wins: 0, losses: 0, netPnl: 0, rSum: 0, rCount: 0 });

  const sorted = sortEntriesChronologically(entries);
  let currentDate = "";
  let idxInDay = 0;

  for (const e of sorted) {
    if (e.date !== currentDate) {
      currentDate = e.date;
      idxInDay = 1;
    } else {
      idxInDay += 1;
    }
    const label = labels[Math.min(idxInDay - 1, labels.length - 1)];
    const b = buckets.get(label)!;
    b.trades += 1;
    b.netPnl += e.pnl;
    if (e.pnl > 0) b.wins += 1;
    else if (e.pnl < 0) b.losses += 1;
    if (e.rr != null && Number.isFinite(e.rr)) {
      b.rSum += e.rr;
      b.rCount += 1;
    }
  }

  return labels.map((ordinalLabel) => {
    const b = buckets.get(ordinalLabel)!;
    const decided = b.wins + b.losses;
    return {
      ordinalLabel,
      trades: b.trades,
      winRate: decided > 0 ? b.wins / decided : 0,
      netPnl: b.netPnl,
      avgPnl: b.trades > 0 ? b.netPnl / b.trades : 0,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
    };
  });
}

export interface StrongestWeekdayInfo {
  /** 0 = Sunday .. 6 = Saturday */
  dayIndex: number;
  label: string;
  shortLabel: string;
  trades: number;
  winRate: number;
  netPnl: number;
  totalR: number;
}

/** Identify the highest-performing weekday (requires at least 2 days with >=2 trades each). */
export function computeStrongestWeekday(
  entries: JournalEntry[],
  unit: StatUnit = "currency",
): StrongestWeekdayInfo | null {
  if (entries.length < 3) return null;
  const days = computeSlices(entries, "day").filter((d) => d.trades >= 2 && d.key.startsWith("day:"));
  if (days.length < 2) return null;

  const sorted = [...days].sort((a, b) => {
    const va = unit === "r" ? a.totalR : a.netPnl;
    const vb = unit === "r" ? b.totalR : b.netPnl;
    return vb - va;
  });
  const best = sorted[0];
  if (!best) return null;
  const metricVal = unit === "r" ? best.totalR : best.netPnl;
  if (metricVal <= 0) return null;

  const idx = Number(best.key.slice(4));
  if (!Number.isInteger(idx) || idx < 0 || idx > 6) return null;

  return {
    dayIndex: idx,
    label: best.label,
    shortLabel: best.label.slice(0, 3),
    trades: best.trades,
    winRate: best.winRate,
    netPnl: best.netPnl,
    totalR: best.totalR,
  };
}

/** Generate up to 4 plain-English behavioural insights ("What edgebook noticed"). */
export function computeInsights(entries: JournalEntry[]): AnalyticsInsight[] {
  if (entries.length < 3) return [];
  const insights: AnalyticsInsight[] = [];

  const days = computeSlices(entries, "day").filter((d) => d.trades >= 2);
  if (days.length >= 2) {
    const best = [...days].sort((a, b) => b.netPnl - a.netPnl)[0];
    const worst = [...days].sort((a, b) => a.netPnl - b.netPnl)[0];
    if (best.netPnl > 0) {
      insights.push({
        id: "best-day",
        headline: `${best.label} is your strongest day`,
        detail: `${best.trades} trades · ${Math.round(best.winRate * 100)}% win rate · +$${Math.round(best.netPnl).toLocaleString()}`,
        tone: "profit",
      });
    }
    if (worst.netPnl < 0 && worst.key !== best.key) {
      insights.push({
        id: "worst-day",
        headline: `${worst.label} drags your curve`,
        detail: `${worst.trades} trades · ${Math.round(worst.winRate * 100)}% win rate · -$${Math.abs(Math.round(worst.netPnl)).toLocaleString()}`,
        tone: "loss",
      });
    }
  }

  const fastReentry = computePostLossWait(entries).find((b) => b.bucket === "<5 min");
  if (fastReentry && fastReentry.trades >= 2 && fastReentry.avgPnl < 0) {
    insights.push({
      id: "revenge-reentry",
      headline: `Re-entering under 5 min after a loss costs $${Math.abs(Math.round(fastReentry.avgPnl))} per trade`,
      detail: `${fastReentry.trades} quick re-entries · ${Math.round(fastReentry.winRate * 100)}% win rate`,
      tone: "loss",
    });
  }

  const ordinals = computeTradeOrdinalStats(entries).filter((o) => o.trades >= 2);
  const laterTrades = ordinals.filter((o) => o.ordinalLabel === "4th" || o.ordinalLabel === "5th+");
  const negativeLate = laterTrades.find((o) => o.netPnl < 0);
  if (negativeLate) {
    insights.push({
      id: "late-trades",
      headline: `${negativeLate.ordinalLabel} trade of the day averages -$${Math.abs(Math.round(negativeLate.avgPnl))}`,
      detail: `${negativeLate.trades} trades · consider capping daily count`,
      tone: "loss",
    });
  }

  return insights.slice(0, 4);
}
