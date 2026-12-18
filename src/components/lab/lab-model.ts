import type { Challenge, FeeLedgerEntry, JournalEntry, PlaybookRule, PlaybookSetup } from "@/lib/types";
import { setupRules } from "@/lib/types";
import { setupStats, tradesForSetup, type SetupStats } from "@/lib/setup-stats";
import { challengeProgress, type ChallengeProgress } from "@/lib/challenges";
import type { BacktestSessionSummary, BacktestStatus } from "@/lib/backtesting/types";
import { shortZoneCode } from "@/lib/backtesting/time-window";
import { calendarUtcDate, formatNyDate } from "@/lib/tz";
import type { Tone } from "./lab-ui";

/* ------------------------------------------------------------------ */
/*  Workspaces ↔ URL hash                                              */
/* ------------------------------------------------------------------ */

export type LabTab = "overview" | "accounts" | "fees" | "setups" | "pass-odds";

export const TABS: { id: LabTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "accounts", label: "Accounts" },
  { id: "fees", label: "Fee Tracker" },
  { id: "setups", label: "Playbook" },
  { id: "pass-odds", label: "Pass Odds" },
];

export const TAB_HASH: Record<LabTab, string> = {
  overview: "",
  accounts: "accounts",
  fees: "fee-tracker",
  setups: "setups",
  "pass-odds": "pass-odds",
};

const HASH_TAB: Record<string, LabTab> = {
  overview: "overview",
  accounts: "accounts",
  "accounts-new": "accounts",
  challenges: "accounts",
  fees: "fees",
  "fee-tracker": "fees",
  setups: "setups",
  playbook: "setups",
  "pass-odds": "pass-odds",
  passodds: "pass-odds",
};

export const tabFromHash = (hash: string): LabTab | null => HASH_TAB[hash.replace(/^#/, "").toLowerCase()] ?? null;

/* ------------------------------------------------------------------ */
/*  Search + formatting helpers                                        */
/* ------------------------------------------------------------------ */

export function matchesQuery(haystack: (string | undefined | null)[], query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = haystack.filter(Boolean).join(" ").toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export const signedPct = (n: number, digits = 2) => `${n > 0 ? "+" : ""}${n.toFixed(digits)}`;

export const fmtPct0 = (fraction: number | null | undefined) => (fraction == null ? "—" : `${Math.round(fraction * 100)}%`);

/** "Jan 4, 2026" from a YYYY-MM-DD (or ISO) string. */
export function fmtDay(iso: string): string {
  const key = iso.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return key;
  return calendarUtcDate(key).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

/** Compact relative time. Falls back to a NY date after a week. */
export function ago(t: number): string {
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return formatNyDate(t, { month: "short", day: "numeric" });
}

/* ------------------------------------------------------------------ */
/*  Setups                                                             */
/* ------------------------------------------------------------------ */

export interface SetupInfo {
  setup: PlaybookSetup;
  rules: PlaybookRule[];
  trades: JournalEntry[];
  stats: SetupStats;
}

export function buildSetupInfos(playbook: PlaybookSetup[], entries: JournalEntry[]): SetupInfo[] {
  return playbook.map((setup) => {
    const trades = tradesForSetup(setup, entries);
    return { setup, rules: setupRules(setup), trades, stats: setupStats(trades) };
  });
}

export type SetupSort = "playbook" | "pnl" | "winrate" | "trades" | "name";
export const SETUP_SORTS: { id: SetupSort; label: string }[] = [
  { id: "playbook", label: "Playbook order" },
  { id: "pnl", label: "Best P&L" },
  { id: "winrate", label: "Win rate" },
  { id: "trades", label: "Most trades" },
  { id: "name", label: "Name" },
];

export function filterSetups(list: SetupInfo[], query: string, sort: SetupSort): SetupInfo[] {
  const out = list.filter((i) =>
    matchesQuery(
      [i.setup.name, i.setup.strategy, i.setup.purpose, ...i.rules.map((r) => r.text), ...(i.setup.instruments ?? []), ...(i.setup.sessions ?? [])],
      query,
    ),
  );
  switch (sort) {
    case "pnl":
      return out.sort((a, b) => b.stats.totalPnl - a.stats.totalPnl);
    case "winrate":
      return out.sort((a, b) => (b.stats.winRate ?? -1) - (a.stats.winRate ?? -1) || b.stats.trades - a.stats.trades);
    case "trades":
      return out.sort((a, b) => b.stats.trades - a.stats.trades);
    case "name":
      return out.sort((a, b) => a.setup.name.localeCompare(b.setup.name));
    default:
      return out;
  }
}

/* ------------------------------------------------------------------ */
/*  Challenges                                                         */
/* ------------------------------------------------------------------ */

export type ChallengeStatus = "active" | "completed" | "breached";

export interface ChallengeInfo {
  challenge: Challenge;
  progress: ChallengeProgress;
  status: ChallengeStatus;
  primary: boolean;
}

export function buildChallengeInfos(
  challenges: Challenge[],
  entries: JournalEntry[],
  primaryId: string | null,
  feeLedger: FeeLedgerEntry[] = [],
): ChallengeInfo[] {
  return challenges.map((challenge) => {
    const progress = challengeProgress(challenge, entries, undefined, feeLedger);
    const status: ChallengeStatus =
      challenge.accountStatus === "passed" || progress.reachedTarget
        ? "completed"
        : challenge.accountStatus === "failed" || progress.breached
          ? "breached"
          : "active";
    return { challenge, progress, status, primary: primaryId === challenge.id };
  });
}

export const CHALLENGE_STATUS: Record<ChallengeStatus, { label: string; tone: Tone }> = {
  active: { label: "Active", tone: "gold" },
  completed: { label: "Completed", tone: "profit" },
  breached: { label: "Breached", tone: "loss" },
};

export type ChallengeSort = "default" | "progress" | "pnl" | "newest";
export const CHALLENGE_SORTS: { id: ChallengeSort; label: string }[] = [
  { id: "default", label: "Primary first" },
  { id: "progress", label: "Progress" },
  { id: "pnl", label: "P&L" },
  { id: "newest", label: "Newest" },
];
export type ChallengeFilter = "all" | ChallengeStatus;
export const CHALLENGE_FILTERS: { id: ChallengeFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "active", label: "Active" },
  { id: "completed", label: "Completed" },
  { id: "breached", label: "Breached" },
];

export function filterChallenges(list: ChallengeInfo[], query: string, sort: ChallengeSort, status: ChallengeFilter): ChallengeInfo[] {
  const out = list.filter(
    (i) =>
      (status === "all" || i.status === status) &&
      matchesQuery([i.challenge.name, i.challenge.notes, ...(i.challenge.instruments ?? [])], query),
  );
  switch (sort) {
    case "progress":
      return out.sort((a, b) => b.progress.progress - a.progress.progress);
    case "pnl":
      return out.sort((a, b) => b.progress.currentPnl - a.progress.currentPnl);
    case "newest":
      return out.sort((a, b) => b.challenge.createdAt - a.challenge.createdAt);
    default:
      return out.sort((a, b) => Number(b.primary) - Number(a.primary));
  }
}

export function ddLabel(mode: "static" | "dynamic", basis: "eod" | "live" | null): string {
  if (mode !== "dynamic") return "static";
  return basis === "eod" ? "dynamic · EOD" : "dynamic · live";
}

/* ------------------------------------------------------------------ */
/*  Backtests                                                          */
/* ------------------------------------------------------------------ */

export const BT_STATUS: Record<BacktestStatus, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "gold" },
  running: { label: "Running", tone: "info" },
  paused: { label: "Paused", tone: "gold" },
  completed: { label: "Completed", tone: "profit" },
  terminated: { label: "Stopped", tone: "loss" },
  breached: { label: "Breached", tone: "loss" },
  failed: { label: "Failed", tone: "loss" },
  passed: { label: "Passed", tone: "gold" },
};

export const btStatus = (s: string) => BT_STATUS[s as BacktestStatus] ?? BT_STATUS.ready;

/** Sessions you can still pick up where you left off. */
export const isResumable = (s: Pick<BacktestSessionSummary, "status">) => s.status === "ready" || s.status === "running" || s.status === "paused";

export type BtSort = "recent" | "pnl" | "winrate";
export const BT_SORTS: { id: BtSort; label: string }[] = [
  { id: "recent", label: "Recently opened" },
  { id: "pnl", label: "Best P&L" },
  { id: "winrate", label: "Win rate" },
];
export type BtFilter = "all" | "open" | "passed" | "failed" | "completed" | "stopped";
export const BT_FILTERS: { id: BtFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "open", label: "In progress" },
  { id: "passed", label: "Passed" },
  { id: "failed", label: "Failed" },
  { id: "completed", label: "Completed" },
  { id: "stopped", label: "Stopped" },
];

const btBucket = (s: BacktestSessionSummary): Exclude<BtFilter, "all"> => {
  if (isResumable(s)) return "open";
  if (s.status === "passed") return "passed";
  if (s.status === "failed" || s.status === "breached") return "failed";
  if (s.status === "completed") return "completed";
  return "stopped";
};

export function buildFirmFilterOptions(
  list: ReadonlyArray<{ accountType?: string; firmId?: string | null; firmName?: string | null }>,
): { id: string; label: string }[] {
  const firms = new Map<string, string>();
  let hasReal = false;
  for (const s of list) {
    const isProp = s.accountType === "prop" || Boolean(s.firmId || s.firmName);
    if (!isProp) {
      hasReal = true;
      continue;
    }
    const id = s.firmId ?? s.firmName;
    const label = s.firmName ?? s.firmId;
    if (id && label && !firms.has(id)) firms.set(id, label);
  }
  const sorted = [...firms.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, label]) => ({ id, label }));
  return [
    { id: "all", label: "All firms" },
    ...sorted,
    ...(hasReal ? [{ id: "real", label: "Real / Paper" }] : []),
  ];
}

export function buildWindowFilterOptions(
  list: ReadonlyArray<Pick<BacktestSessionSummary, "windowLabel" | "sessionWindow">>,
): { id: string; label: string }[] {
  const windows = new Map<string, string>();
  let hasFullDay = false;
  for (const s of list) {
    const label =
      s.windowLabel ??
      (s.sessionWindow?.fullDay === false
        ? `${s.sessionWindow.startTime}–${s.sessionWindow.endTime} ${shortZoneCode(s.sessionWindow.timeZone || "America/New_York")}`
        : "Full day");
    if (label === "Full day") {
      hasFullDay = true;
    } else if (!windows.has(label)) {
      windows.set(label, label);
    }
  }
  const custom = [...windows.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([id, label]) => ({ id, label }));
  return [
    { id: "all", label: "All windows" },
    ...(hasFullDay ? [{ id: "Full day", label: "Full day" }] : []),
    ...custom,
  ];
}

export function filterSessions(
  list: BacktestSessionSummary[],
  query: string,
  sort: BtSort,
  status: BtFilter,
  strategy = "all",
  firm = "all",
  windowFilter = "all",
): BacktestSessionSummary[] {
  const out = list.filter((s) => {
    if (status !== "all" && btBucket(s) !== status) return false;
    if (strategy === "none") {
      if (s.strategyId || s.strategyName) return false;
    } else if (strategy !== "all") {
      if (s.strategyId !== strategy && s.strategyName !== strategy) return false;
    }
    if (firm === "real") {
      if (s.accountType === "prop" || s.firmId || s.firmName) return false;
    } else if (firm !== "all") {
      if (s.firmId !== firm && s.firmName !== firm) return false;
    }
    if (windowFilter !== "all") {
      const wLabel =
        s.windowLabel ??
        (s.sessionWindow?.fullDay === false
          ? `${s.sessionWindow.startTime}–${s.sessionWindow.endTime} ${shortZoneCode(s.sessionWindow.timeZone || "America/New_York")}`
          : "Full day");
      if (wLabel !== windowFilter) return false;
    }
    return matchesQuery(
      [
        s.sessionName,
        s.strategyName ?? "",
        s.firmName ?? "",
        s.planName ?? "",
        s.sizeLabel ?? "",
        s.failureReason ?? "",
        s.windowLabel ?? "",
        s.timeframe,
        ...s.instruments,
      ],
      query,
    );
  });
  switch (sort) {
    case "pnl":
      return out.sort((a, b) => b.netPnl - a.netPnl);
    case "winrate":
      return out.sort((a, b) => (b.totalTrades > 0 ? b.winRate : -1) - (a.totalTrades > 0 ? a.winRate : -1));
    default:
      return out.sort((a, b) => (b.lastModified || b.createdAt) - (a.lastModified || a.createdAt));
  }
}

export const fmtProfitFactor = (pf: number) => (!Number.isFinite(pf) ? "∞" : pf.toFixed(2));
