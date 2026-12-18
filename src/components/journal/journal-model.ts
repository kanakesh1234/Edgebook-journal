import type { JournalEntry, NoTradeLog, TradePlan } from "@/lib/types";
import { reviewStatusOf } from "@/lib/types";
import { addDays, formatDateMedium, monthName } from "@/lib/format";
import { calendarUtcDate } from "@/lib/tz";
import { mistakeSearchText, mistakesOfEntry } from "@/lib/review/mistakes";

/**
 * Pure view-model helpers. Everything here is derived from `useApp().entries` —
 * the Journal owns no data of its own, only a lens over the store.
 */
export type JournalSurfaceMode = "trades" | "days";
export type DayFilter = "all" | "planned" | "reviewed" | "to-review";
export type Outcome = "all" | "win" | "loss" | "flat";
export type SortKey = "newest" | "oldest" | "best" | "worst" | "rr" | "mistake";
/** "all" = no filter, "any" = has a mistake, "none" = clean, otherwise one mistake key. */
export type MistakeFilter = string;
export type ViewMode = "list" | "grid" | "folders";
export type Lens =
  | { kind: "all" } | { kind: "review" } | { kind: "replays" } | { kind: "setup"; id: string } | { kind: "lesson"; id: string }
  /** Trades carrying one classified recurring mistake (see lib/review/mistakes). */
  | { kind: "mistake"; key: string }
  /** An explicit set of trades, e.g. the evidence behind a review row. */
  | { kind: "ids"; ids: string[]; label: string }
  /** The Weekly / Monthly review workspace (not a trade list). */
  | { kind: "weekly" } | { kind: "monthly" };

export const isReviewLens = (l: Lens): l is { kind: "weekly" } | { kind: "monthly" } => l.kind === "weekly" || l.kind === "monthly";

/** Trades linked to one lesson. */
export const tradesForLesson = (lessonId: string, list: JournalEntry[]) => list.filter((e) => e.lessonIds?.includes(lessonId));

export const needsReview = (e: JournalEntry) => (e.reviewStatus ?? reviewStatusOf(e)) !== "reviewed";

const parts = (date: string) => date.split("-").map(Number) as [number, number, number];
export const dayShort = (date: string) => calendarUtcDate(date).toLocaleDateString("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
export const dayLong = (date: string) => calendarUtcDate(date).toLocaleDateString("en-US", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const monthLabel = (ym: string) => { const [y, m] = parts(ym + "-01"); return `${monthName(m - 1)} ${y}`; };

/** Human name for a path: "" | "2026" | "2026-08" | "2026-08-12". */
export function pathLabel(path: string): string {
  if (path.length === 4) return path;
  if (path.length === 7) return monthLabel(path);
  if (path.length === 10) return dayShort(path);
  return "";
}
export const parentPath = (path: string) => (path.length >= 10 ? path.slice(0, 7) : path.length >= 7 ? path.slice(0, 4) : "");

export type Summary = { count: number; wins: number; net: number; avgR: number | null };
export function summarize(list: JournalEntry[]): Summary {
  let wins = 0, net = 0, rSum = 0, rN = 0;
  for (const e of list) {
    if (e.pnl > 0) wins++;
    net += e.pnl;
    if (e.rr != null) { rSum += e.rr; rN++; }
  }
  return { count: list.length, wins, net, avgR: rN ? rSum / rN : null };
}

export type Node = { key: string; count: number; wins: number; net: number };
export type MonthNode = Node & { days: Node[] };
export type YearNode = Node & { months: MonthNode[] };

export function buildTree(list: JournalEntry[], asc = false): YearNode[] {
  const years = new Map<string, YearNode>();
  const months = new Map<string, MonthNode>();
  const days = new Map<string, Node>();
  const bump = (n: Node, e: JournalEntry) => { n.count++; n.net += e.pnl; if (e.pnl > 0) n.wins++; };
  for (const e of list) {
    const y = e.date.slice(0, 4), m = e.date.slice(0, 7);
    let yn = years.get(y);
    if (!yn) { yn = { key: y, count: 0, wins: 0, net: 0, months: [] }; years.set(y, yn); }
    let mn = months.get(m);
    if (!mn) { mn = { key: m, count: 0, wins: 0, net: 0, days: [] }; months.set(m, mn); yn.months.push(mn); }
    let dn = days.get(e.date);
    if (!dn) { dn = { key: e.date, count: 0, wins: 0, net: 0 }; days.set(e.date, dn); mn.days.push(dn); }
    bump(yn, e); bump(mn, e); bump(dn, e);
  }
  const cmp = (a: Node, b: Node) => (asc ? a.key.localeCompare(b.key) : b.key.localeCompare(a.key));
  const out = [...years.values()].sort(cmp);
  for (const y of out) { y.months.sort(cmp); for (const m of y.months) m.days.sort(cmp); }
  return out;
}

export function childrenOf(tree: YearNode[], path: string): Node[] {
  if (!path) return tree;
  const y = tree.find((t) => t.key === path.slice(0, 4));
  if (path.length === 4) return y?.months ?? [];
  const m = y?.months.find((t) => t.key === path.slice(0, 7));
  if (path.length === 7) return m?.days ?? [];
  return [];
}

export function filterEntries(list: JournalEntry[], f: { outcome: Outcome; instrument: string; query: string }): JournalEntry[] {
  let out = list;
  if (f.outcome === "win") out = out.filter((e) => e.pnl > 0);
  else if (f.outcome === "loss") out = out.filter((e) => e.pnl < 0);
  else if (f.outcome === "flat") out = out.filter((e) => e.pnl === 0);
  if (f.instrument !== "all") out = out.filter((e) => e.instrument === f.instrument);
  const q = f.query.trim().toLowerCase();
  if (q) {
    out = out.filter((e) =>
      [e.notes ?? "", e.instrument, e.setup ?? "", e.date, formatDateMedium(e.date), dayLong(e.date), e.reflection?.lesson ?? "", e.review?.psychology?.emotionBefore ?? "", mistakeSearchText(e)].some((s) => s.toLowerCase().includes(q)),
    );
  }
  return out;
}

export function sortEntries(list: JournalEntry[], sort: SortKey): JournalEntry[] {
  return [...list].sort((a, b) => {
    switch (sort) {
      case "oldest": return a.date.localeCompare(b.date) || a.createdAt - b.createdAt;
      case "best": return b.pnl - a.pnl;
      case "worst": return a.pnl - b.pnl;
      case "rr": return (b.rr ?? -Infinity) - (a.rr ?? -Infinity) || b.date.localeCompare(a.date);
      case "mistake": {
        // Trades with a mistake first, grouped by mistake name, newest first inside a group.
        const ma = mistakesOfEntry(a)[0]?.label ?? "\uffff";
        const mb = mistakesOfEntry(b)[0]?.label ?? "\uffff";
        return ma.localeCompare(mb) || b.date.localeCompare(a.date) || b.createdAt - a.createdAt;
      }
      default: return b.date.localeCompare(a.date) || b.createdAt - a.createdAt;
    }
  });
}

export type DayGroup = { date: string; net: number; items: JournalEntry[] };
export type MonthGroup = { key: string; summary: Summary; days: DayGroup[] };
/** Groups an already-sorted chronological list into Month → Day. */
export function groupMonthDay(list: JournalEntry[]): MonthGroup[] {
  const out: MonthGroup[] = [];
  for (const e of list) {
    const mk = e.date.slice(0, 7);
    let g = out[out.length - 1];
    if (!g || g.key !== mk) { g = { key: mk, summary: { count: 0, wins: 0, net: 0, avgR: null }, days: [] }; out.push(g); }
    let d = g.days[g.days.length - 1];
    if (!d || d.date !== e.date) { d = { date: e.date, net: 0, items: [] }; g.days.push(d); }
    d.items.push(e); d.net += e.pnl; g.summary.count++; g.summary.net += e.pnl; if (e.pnl > 0) g.summary.wins++;
  }
  return out;
}

export const tradeTitle = (e: JournalEntry) =>
  [e.instrument !== "—" ? e.instrument : null, e.direction].filter(Boolean).join(" ") || "Trade";
export const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

/* ───────── Instrument helpers ───────── */

const QUARTER_CODES: Record<number, string> = { 2: "H", 5: "M", 8: "U", 11: "Z" }; // Mar, Jun, Sep, Dec (0-indexed months)

/** Third Friday of a month (CME quarterly expiry day). */
function thirdFriday(year: number, month: number): Date {
  const first = new Date(year, month, 1);
  const offset = (5 - first.getDay() + 7) % 7; // days until first Friday
  return new Date(year, month, 1 + offset + 14);
}

/**
 * Front-month MNQ contract symbol for a trade date, e.g. "MNQZ6".
 * Rolls to the next quarterly contract 8 days before expiry (third Friday),
 * which is when volume typically migrates.
 */
export function defaultMnqSymbol(date: string): string {
  const [y, m, d] = parts(date);
  const day = new Date(y, m - 1, d);
  for (let year = y; year <= y + 1; year++) {
    for (const month of [2, 5, 8, 11]) {
      const roll = thirdFriday(year, month);
      roll.setDate(roll.getDate() - 8);
      if (day < roll) return `MNQ${QUARTER_CODES[month]}${year % 10}`;
    }
  }
  return `MNQZ${(y + 1) % 10}`;
}

/** Uppercased instrument as typed, or MNQ when blank. */
export function resolveInstrument(instrument: string, date?: string): string {
  const v = instrument.trim().toUpperCase();
  return v && v !== "—" ? v : "MNQ";
}

/* ───────── Day-first Plan -> Trade -> Review helpers ───────── */

export interface DayRecord {
  date: string;
  trades: JournalEntry[];
  plans: TradePlan[];
  noTrade: NoTradeLog | null;
  net: number;
  wins: number;
  avgR: number | null;
  hasPlan: boolean;
  reviewedCount: number;
  unreviewedCount: number;
  reviewState: "reviewed" | "to-review" | "no-trade" | "empty";
}

/** Build day-first records keyed by NY YYYY-MM-DD, newest first. */
export function buildDayRecords(
  entries: JournalEntry[],
  plans: TradePlan[],
  dayLogs: NoTradeLog[],
): DayRecord[] {
  const tradeMap = new Map<string, JournalEntry[]>();
  const planMap = new Map<string, TradePlan[]>();
  const noTradeMap = new Map<string, NoTradeLog>();
  const dates = new Set<string>();

  for (const e of entries) {
    dates.add(e.date);
    const list = tradeMap.get(e.date);
    if (list) list.push(e);
    else tradeMap.set(e.date, [e]);
  }
  for (const p of plans) {
    if (!p.date) continue;
    dates.add(p.date);
    const list = planMap.get(p.date);
    if (list) list.push(p);
    else planMap.set(p.date, [p]);
  }
  for (const l of dayLogs) {
    if (!l.date) continue;
    dates.add(l.date);
    noTradeMap.set(l.date, l);
  }

  return [...dates]
    .sort((a, b) => b.localeCompare(a))
    .map((date) => {
      const trades = (tradeMap.get(date) ?? []).sort((a, b) => a.createdAt - b.createdAt);
      const dayPlans = (planMap.get(date) ?? []).sort((a, b) => b.updatedAt - a.updatedAt);
      const noTrade = noTradeMap.get(date) ?? null;

      let net = 0;
      let wins = 0;
      let rSum = 0;
      let rN = 0;
      let reviewedCount = 0;
      let unreviewedCount = 0;

      for (const t of trades) {
        net += t.pnl;
        if (t.pnl > 0) wins++;
        if (t.rr != null) {
          rSum += t.rr;
          rN++;
        }
        if ((t.reviewStatus ?? reviewStatusOf(t)) === "reviewed") reviewedCount++;
        else unreviewedCount++;
      }

      const reviewState: DayRecord["reviewState"] =
        trades.length > 0
          ? unreviewedCount === 0
            ? "reviewed"
            : "to-review"
          : noTrade != null
            ? "no-trade"
            : "empty";

      return {
        date,
        trades,
        plans: dayPlans,
        noTrade,
        net,
        wins,
        avgR: rN > 0 ? rSum / rN : null,
        hasPlan: dayPlans.length > 0,
        reviewedCount,
        unreviewedCount,
        reviewState,
      };
    });
}

export function filterDayRecords(records: DayRecord[], filter: DayFilter): DayRecord[] {
  switch (filter) {
    case "planned":
      return records.filter((r) => r.hasPlan);
    case "reviewed":
      return records.filter((r) => r.reviewState === "reviewed" || r.reviewState === "no-trade");
    case "to-review":
      return records.filter((r) => r.reviewState === "to-review");
    default:
      return records;
  }
}

/**
 * Consecutive Mon–Fri streak of disciplined journal days (planned, no-trade logged,
 * or all trades reviewed) ending at `today` (or the prior weekday if today has no activity yet).
 */
export function computeJournalStreak(
  recordsByDate: Map<string, DayRecord>,
  today: string,
): number {
  const isDisciplined = (d: string) => {
    const r = recordsByDate.get(d);
    if (!r) return false;
    return r.hasPlan || r.reviewState === "reviewed" || r.reviewState === "no-trade";
  };

  const prevWeekday = (d: string): string => {
    let cur = addDays(d, -1);
    while (true) {
      const dow = calendarUtcDate(cur).getUTCDay();
      if (dow !== 0 && dow !== 6) return cur;
      cur = addDays(cur, -1);
    }
  };

  let cursor = today;
  const todayDow = calendarUtcDate(cursor).getUTCDay();
  if (todayDow === 0 || todayDow === 6) {
    cursor = prevWeekday(cursor);
  } else if (!isDisciplined(cursor)) {
    cursor = prevWeekday(cursor);
  }

  let streak = 0;
  for (let i = 0; i < 260; i++) {
    if (!isDisciplined(cursor)) break;
    streak++;
    cursor = prevWeekday(cursor);
  }
  return streak;
}

