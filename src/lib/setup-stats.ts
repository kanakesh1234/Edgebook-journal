import { checklistItems, checklistScore, setupRules, type JournalEntry, type PlaybookSetup } from "./types";
import type { BacktestSessionSummary } from "./backtesting/types";

/* ------------------------------------------------------------------ */
/*  Setup-level statistics — one canonical calculation shared by the   */
/*  Playbook (Trading Lab), the Journal setup folders and MINATO.      */
/* ------------------------------------------------------------------ */

export interface SetupSweetSpots {
  bestSession: string | null;
  bestInstrument: string | null;
  bestWeekday: string | null;
}

export interface SetupStats {
  trades: number;
  totalPnl: number;
  winRate: number | null; // across decided trades
  avgR: number | null;
  bestTrade: number | null;
  worstTrade: number | null;
  /** Average P&L per trade in account currency. */
  expectancy: number | null;
  /** Average R multiple per trade (across trades with finite R). */
  expectancyR: number | null;
  /** grossProfit / grossLoss. Infinity when grossProfit > 0 and grossLoss === 0; null when no decided P&L. */
  profitFactor: number | null;
  /** Mean P&L of winning trades (> 0). */
  avgWin: number | null;
  /** Mean P&L of losing trades (< 0, signed negative). */
  avgLoss: number | null;
  /** Longest consecutive losing-trade streak in chronological order. */
  maxLossStreak: number;
  /** Average checklist confirmation ratio (0..1) across tagged trades that have preTradeChecklist or checklist. */
  adherencePct: number | null;
  /** Chronological cumulative P&L series (starts at 0 when trades > 0) for card mini-curves. */
  sparkline: number[];
  /** Auto-computed best session, instrument, and weekday (>= 2 samples and positive net P&L). */
  sweetSpots: SetupSweetSpots;
}

export interface RuleAdherence {
  ruleId: string;
  ruleText: string;
  followedCount: number;
  skippedCount: number;
  followedWinRate: number | null;
  skippedWinRate: number | null;
  followedAvgR: number | null;
  skippedAvgR: number | null;
}

export interface ReplayVsLiveSummary {
  replayCount: number;
  replayTrades: number;
  replayWinRate: number | null; // 0..1 weighted by trades
  replayNetPnl: number;
  liveTrades: number;
  liveWinRate: number | null;
  liveNetPnl: number;
}

export interface MissedImpactSummary {
  count: number;
  totalPotentialR: number;
  totalPotentialPnl: number;
}

/** Trades belonging to a setup — matched by setupId first, then by name (legacy). */
export function tradesForSetup(setup: Pick<PlaybookSetup, "id" | "name">, entries: JournalEntry[]): JournalEntry[] {
  const name = setup.name.trim().toLowerCase();
  return entries.filter(
    (e) => e.setupId === setup.id || (!!e.setup && !e.setupId && e.setup.trim().toLowerCase() === name),
  );
}

function chronologicalTrades(trades: JournalEntry[]): JournalEntry[] {
  return [...trades].sort((a, b) => {
    const d = a.date.localeCompare(b.date);
    if (d !== 0) return d;
    const ta = a.entryTime ?? "";
    const tb = b.entryTime ?? "";
    if (ta && tb && ta !== tb) return ta.localeCompare(tb);
    return (a.createdAt ?? 0) - (b.createdAt ?? 0);
  });
}

function sessionFromEntryTime(entryTime?: string): string | null {
  if (!entryTime) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(entryTime.trim());
  if (!m) return null;
  const mins = Number(m[1]) * 60 + Number(m[2]);
  if (!Number.isFinite(mins)) return null;
  if (mins >= 18 * 60 || mins < 3 * 60) return "Asia";
  if (mins < 8 * 60) return "London";
  if (mins < 9 * 60 + 30) return "Pre-market";
  if (mins < 11 * 60 + 30) return "NY open";
  if (mins < 13 * 60 + 30) return "Lunch";
  if (mins < 17 * 60) return "NY afternoon";
  return null;
}

const WEEKDAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

function weekdayFromDate(date: string): string | null {
  const key = date.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return null;
  const d = new Date(`${key}T12:00:00Z`);
  const idx = d.getUTCDay();
  return Number.isFinite(idx) ? WEEKDAY_NAMES[idx] ?? null : null;
}

function pickSweetSpot(buckets: Map<string, { count: number; netPnl: number; wins: number; decided: number }>): string | null {
  let bestKey: string | null = null;
  let bestPnl = 0;
  let bestWr = -1;
  for (const [key, b] of buckets) {
    if (b.count < 2 || b.netPnl <= 0) continue;
    const wr = b.decided > 0 ? b.wins / b.decided : 0;
    if (bestKey === null || b.netPnl > bestPnl || (b.netPnl === bestPnl && wr > bestWr)) {
      bestKey = key;
      bestPnl = b.netPnl;
      bestWr = wr;
    }
  }
  return bestKey;
}

function tradeChecklistRatio(e: JournalEntry): number | null {
  if (e.preTradeChecklist && e.preTradeChecklist.length > 0) {
    const confirmed = e.preTradeChecklist.filter((i) => i.confirmed).length;
    return confirmed / e.preTradeChecklist.length;
  }
  if (e.checklist) {
    const sc = checklistScore(e.checklist);
    return sc.required > 0 ? sc.confirmed / sc.required : null;
  }
  return null;
}

function tradeRValue(e: JournalEntry): number | null {
  if (e.rr != null && Number.isFinite(e.rr)) return e.rr;
  if (e.rMultiple != null && Number.isFinite(e.rMultiple)) return e.rMultiple;
  return null;
}

export function setupStats(trades: JournalEntry[]): SetupStats {
  const ordered = chronologicalTrades(trades);
  const winTrades = ordered.filter((e) => e.pnl > 0);
  const lossTrades = ordered.filter((e) => e.pnl < 0);
  const wins = winTrades.length;
  const losses = lossTrades.length;
  const decided = wins + losses;

  const totalPnl = ordered.reduce((s, e) => s + e.pnl, 0);
  const grossProfit = winTrades.reduce((s, e) => s + e.pnl, 0);
  const grossLoss = Math.abs(lossTrades.reduce((s, e) => s + e.pnl, 0));

  const profitFactor =
    grossLoss > 0
      ? grossProfit / grossLoss
      : grossProfit > 0
        ? Infinity
        : null;

  const rValues = ordered.map(tradeRValue).filter((v): v is number => v !== null);
  const avgR = rValues.length > 0 ? rValues.reduce((s, v) => s + v, 0) / rValues.length : null;

  let maxLossStreak = 0;
  let curLossStreak = 0;
  const sparkline: number[] = ordered.length > 0 ? [0] : [];
  let running = 0;

  const sessionBuckets = new Map<string, { count: number; netPnl: number; wins: number; decided: number }>();
  const instrumentBuckets = new Map<string, { count: number; netPnl: number; wins: number; decided: number }>();
  const weekdayBuckets = new Map<string, { count: number; netPnl: number; wins: number; decided: number }>();

  const addBucket = (
    map: Map<string, { count: number; netPnl: number; wins: number; decided: number }>,
    key: string | null,
    pnl: number,
  ) => {
    if (!key) return;
    const prev = map.get(key) ?? { count: 0, netPnl: 0, wins: 0, decided: 0 };
    prev.count += 1;
    prev.netPnl += pnl;
    if (pnl > 0) {
      prev.wins += 1;
      prev.decided += 1;
    } else if (pnl < 0) {
      prev.decided += 1;
    }
    map.set(key, prev);
  };

  let adherenceSum = 0;
  let adherenceCount = 0;

  for (const e of ordered) {
    running += e.pnl;
    sparkline.push(Math.round(running * 100) / 100);

    if (e.pnl < 0) {
      curLossStreak += 1;
      if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
    } else if (e.pnl > 0) {
      curLossStreak = 0;
    }

    const ratio = tradeChecklistRatio(e);
    if (ratio !== null) {
      adherenceSum += ratio;
      adherenceCount += 1;
    }

    addBucket(sessionBuckets, sessionFromEntryTime(e.entryTime), e.pnl);
    const sym = e.instrument?.trim();
    addBucket(instrumentBuckets, sym && sym !== "—" ? sym : null, e.pnl);
    addBucket(weekdayBuckets, weekdayFromDate(e.date), e.pnl);
  }

  return {
    trades: ordered.length,
    totalPnl,
    winRate: decided > 0 ? wins / decided : null,
    avgR,
    bestTrade: ordered.length > 0 ? Math.max(...ordered.map((e) => e.pnl)) : null,
    worstTrade: ordered.length > 0 ? Math.min(...ordered.map((e) => e.pnl)) : null,
    expectancy: ordered.length > 0 ? totalPnl / ordered.length : null,
    expectancyR: avgR,
    profitFactor,
    avgWin: wins > 0 ? grossProfit / wins : null,
    avgLoss: losses > 0 ? -(grossLoss / losses) : null,
    maxLossStreak,
    adherencePct: adherenceCount > 0 ? adherenceSum / adherenceCount : null,
    sparkline,
    sweetSpots: {
      bestSession: pickSweetSpot(sessionBuckets),
      bestInstrument: pickSweetSpot(instrumentBuckets),
      bestWeekday: pickSweetSpot(weekdayBuckets),
    },
  };
}

function normalizeRuleKey(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Computes per-rule followed vs skipped performance across tagged trades
 * with `preTradeChecklist` or legacy `checklist` data.
 */
export function computeRuleAdherence(
  setup: Pick<PlaybookSetup, "rules" | "entryConditions">,
  trades: JournalEntry[],
): RuleAdherence[] {
  const rules = setupRules(setup);
  return rules.map((rule) => {
    const normText = normalizeRuleKey(rule.text);
    const followedTrades: JournalEntry[] = [];
    const skippedTrades: JournalEntry[] = [];

    for (const trade of trades) {
      let answer: boolean | null = null;

      if (trade.preTradeChecklist && trade.preTradeChecklist.length > 0) {
        const match = trade.preTradeChecklist.find((item) => {
          const itemRuleId = (item as { ruleId?: string }).ruleId;
          if (itemRuleId && itemRuleId === rule.id) return true;
          return normalizeRuleKey(item.label) === normText;
        });
        if (match) answer = match.confirmed;
      } else if (trade.checklist) {
        const items = checklistItems(trade.checklist);
        const match = items.find(
          (i) => i.id === rule.id || normalizeRuleKey(i.label) === normText,
        );
        if (match && match.item.answer != null) answer = match.item.answer;
      }

      if (answer === true) followedTrades.push(trade);
      else if (answer === false) skippedTrades.push(trade);
    }

    const summarizeGroup = (group: JournalEntry[]) => {
      const wins = group.filter((t) => t.pnl > 0).length;
      const losses = group.filter((t) => t.pnl < 0).length;
      const decided = wins + losses;
      const rs = group.map(tradeRValue).filter((v): v is number => v !== null);
      return {
        winRate: decided > 0 ? wins / decided : null,
        avgR: rs.length > 0 ? rs.reduce((s, v) => s + v, 0) / rs.length : null,
      };
    };

    const f = summarizeGroup(followedTrades);
    const sk = summarizeGroup(skippedTrades);

    return {
      ruleId: rule.id,
      ruleText: rule.text,
      followedCount: followedTrades.length,
      skippedCount: skippedTrades.length,
      followedWinRate: f.winRate,
      skippedWinRate: sk.winRate,
      followedAvgR: f.avgR,
      skippedAvgR: sk.avgR,
    };
  });
}

/**
 * Matches backtesting replay sessions linked to this setup by `strategyId` or
 * normalized `strategyName` and compares Replay vs Live performance.
 */
export function computeReplayVsLive(
  setup: Pick<PlaybookSetup, "id" | "name">,
  trades: JournalEntry[],
  replaySessions: BacktestSessionSummary[],
): ReplayVsLiveSummary {
  const normName = setup.name.trim().toLowerCase();
  const matched = replaySessions.filter(
    (s) =>
      s.strategyId === setup.id ||
      (!!s.strategyName && s.strategyName.trim().toLowerCase() === normName),
  );

  let replayTrades = 0;
  let replayNetPnl = 0;
  let weightedWins = 0;

  for (const s of matched) {
    const t = Math.max(0, s.totalTrades || 0);
    replayTrades += t;
    replayNetPnl += s.netPnl || 0;
    if (t > 0 && Number.isFinite(s.winRate)) {
      const wr = s.winRate > 1 ? s.winRate / 100 : s.winRate;
      weightedWins += wr * t;
    }
  }

  const live = setupStats(trades);

  return {
    replayCount: matched.length,
    replayTrades,
    replayWinRate: replayTrades > 0 ? weightedWins / replayTrades : null,
    replayNetPnl,
    liveTrades: live.trades,
    liveWinRate: live.winRate,
    liveNetPnl: live.totalPnl,
  };
}

/** Aggregates Edgewonk-style missed A+ ("left on table") ghost trades for a setup. */
export function computeMissedImpact(
  setup: Pick<PlaybookSetup, "missedTrades">,
): MissedImpactSummary {
  const list = setup.missedTrades ?? [];
  let totalPotentialR = 0;
  let totalPotentialPnl = 0;
  for (const m of list) {
    if (m.potentialR != null && Number.isFinite(m.potentialR)) totalPotentialR += m.potentialR;
    if (m.potentialPnl != null && Number.isFinite(m.potentialPnl)) totalPotentialPnl += m.potentialPnl;
  }
  return {
    count: list.length,
    totalPotentialR: Math.round(totalPotentialR * 100) / 100,
    totalPotentialPnl: Math.round(totalPotentialPnl * 100) / 100,
  };
}
