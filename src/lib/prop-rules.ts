import type {
  AccountKind,
  AccountSessionClock,
  AccountStatus,
  Challenge,
  ConsistencyBasis,
  DailyLossMode,
  FeeLedgerEntry,
  JournalEntry,
} from "./types";
import { computeDrawdown, currentSessionKey, type DrawdownResult } from "./drawdown";
import { sessionDateOf } from "./tz";

/* ------------------------------------------------------------------ */
/*  Prop Firm Rules Engine                                             */
/*  Evaluates drawdown, daily loss (soft/hard + dynamic tiers),        */
/*  consistency ratio + gap, trading/payout days, and account triage.  */
/* ------------------------------------------------------------------ */

export interface SessionSummary {
  session: string;
  pnl: number;
  trades: number;
}

export function payoutsForChallenge(
  challengeId: string,
  feeLedger: FeeLedgerEntry[] = [],
): { date: string; amount: number }[] {
  return feeLedger
    .filter((f) => f.kind === "payout" && f.challengeId === challengeId && f.amount > 0)
    .map((f) => ({ date: f.date, amount: f.amount }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function feesForChallenge(challengeId: string, feeLedger: FeeLedgerEntry[] = []): number {
  let spent = 0;
  for (const f of feeLedger) {
    if (f.challengeId !== challengeId) continue;
    if (f.kind === "payout") continue;
    if (f.kind === "other_refund") spent -= f.amount;
    else spent += f.amount;
  }
  return Math.round(spent * 100) / 100;
}

export function groupTradesBySession(
  trades: JournalEntry[],
  clock: AccountSessionClock = "calendar",
): SessionSummary[] {
  const map = new Map<string, SessionSummary>();
  for (const t of trades) {
    const session = sessionDateOf(t.date, t.exitTime ?? t.entryTime, clock);
    const prev = map.get(session);
    if (prev) {
      prev.pnl += t.pnl;
      prev.trades += 1;
    } else {
      map.set(session, { session, pnl: t.pnl, trades: 1 });
    }
  }
  return [...map.values()].sort((a, b) => a.session.localeCompare(b.session));
}

/* ------------------------------ Daily Loss ------------------------------ */

export interface DailyLossStatus {
  configured: boolean;
  limit: number | null;
  used: number;
  remaining: number | null;
  ratio: number;
  sessionNet: number;
  sessionTrades: number;
  sessionDate: string;
  mode: DailyLossMode;
  status: "unconfigured" | "removed" | "ok" | "near" | "paused" | "breached";
  note: string | null;
}

export function computeDailyLossStatus(
  challenge: Challenge,
  trades: JournalEntry[],
  payouts: { date: string; amount: number }[],
  drawdown: DrawdownResult,
  asOfSession?: string,
): DailyLossStatus {
  const clock: AccountSessionClock = challenge.sessionClock ?? "calendar";
  const currentSession = asOfSession ?? currentSessionKey(clock);
  const start = challenge.startingBalance ?? 0;
  const prior = challenge.priorPnl ?? 0;
  const mode: DailyLossMode = challenge.dailyLossMode ?? "soft";
  const sessions = groupTradesBySession(trades, clock);

  const cur = sessions.find((s) => s.session === currentSession);
  const sessionNet = cur?.pnl ?? 0;
  const sessionTrades = cur?.trades ?? 0;

  // Base limit (static dollar limit or % of day-start balance)
  let limit = challenge.dailyLossLimit && challenge.dailyLossLimit > 0 ? challenge.dailyLossLimit : null;
  let note: string | null = null;

  // Day-start balance for percentage-based DLL (e.g. The5ers 5% of day-start balance)
  if (challenge.dailyLossPctOfDayStart && challenge.dailyLossPctOfDayStart > 0 && start > 0) {
    const priorTradesPnl = sessions
      .filter((s) => s.session < currentSession)
      .reduce((sum, s) => sum + s.pnl, 0);
    const payoutsBefore = payouts
      .filter((p) => p.date < currentSession)
      .reduce((sum, p) => sum + p.amount, 0);
    const dayStartBalance = Math.max(0, start + prior + priorTradesPnl - payoutsBefore);
    limit = Math.floor(dayStartBalance * (challenge.dailyLossPctOfDayStart / 100) * 100) / 100;
  }

  // Evaluate dynamic DLL growth steps (Tradeify +6%, LucidScale 60%, Bulenox lock removal)
  const steps = challenge.dailyLossSteps ?? [];
  if (steps.length > 0 && start > 0) {
    // Reconstruct closed-session balances prior to currentSession
    let runningBal = start + prior;
    let bestEodProfit = prior;
    const lastPayoutDate = payouts.length > 0 ? payouts[payouts.length - 1]!.date : null;
    let stepActive = false;
    let removed = false;
    let lucidScaledLimit: number | null = null;

    // Build chronological session+payout checkpoints strictly before currentSession
    const pastSessions = sessions.filter((s) => s.session < currentSession);
    const pastPayouts = payouts.filter((p) => p.date < currentSession);
    const allDates = Array.from(
      new Set([...pastSessions.map((s) => s.session), ...pastPayouts.map((p) => p.date)]),
    ).sort();

    // Also include priorPnl as an initial close if joined with opening balance
    if (prior !== 0) {
      for (const st of steps) {
        if (st.kind === "balance_delta" && st.triggerProfit != null && prior >= st.triggerProfit) {
          stepActive = true;
          if (st.newLimit) limit = st.newLimit;
        }
        if (st.kind === "lucid_scale" && st.triggerCloseAbove != null && st.pctOfBestClose != null && prior > st.triggerCloseAbove) {
          lucidScaledLimit = Math.floor(prior * (st.pctOfBestClose / 100) * 100) / 100;
        }
      }
    }

    for (const d of allDates) {
      const s = pastSessions.find((x) => x.session === d);
      if (s) {
        runningBal += s.pnl;
        const eodProfit = runningBal - start;
        bestEodProfit = Math.max(bestEodProfit, eodProfit);

        for (const st of steps) {
          if (st.kind === "balance_delta" && st.triggerProfit != null && eodProfit >= st.triggerProfit) {
            stepActive = true;
          }
          if (
            st.kind === "lucid_scale" &&
            st.triggerCloseAbove != null &&
            st.pctOfBestClose != null &&
            eodProfit > st.triggerCloseAbove
          ) {
            lucidScaledLimit = Math.floor(bestEodProfit * (st.pctOfBestClose / 100) * 100) / 100;
          }
        }
      }

      const payoutsOnD = pastPayouts.filter((p) => p.date === d).reduce((sum, p) => sum + p.amount, 0);
      if (payoutsOnD > 0) {
        runningBal -= payoutsOnD;
        for (const st of steps) {
          if (st.kind === "balance_delta" && st.resetsOnPayout) {
            const profitAfterPayout = runningBal - start;
            if (st.triggerProfit == null || profitAfterPayout < st.triggerProfit) {
              stepActive = false;
            }
          }
        }
      }
    }

    for (const st of steps) {
      if (st.kind === "remove_on_lock" && drawdown.floorLocked) {
        removed = true;
      } else if (st.kind === "balance_delta" && stepActive && st.newLimit != null) {
        limit = st.newLimit;
        note = lastPayoutDate && st.resetsOnPayout
          ? `Raised to $${limit.toLocaleString()} (above +$${st.triggerProfit?.toLocaleString()})`
          : `Raised to $${limit.toLocaleString()} from prior session`;
      } else if (st.kind === "lucid_scale" && lucidScaledLimit != null && lucidScaledLimit > 0) {
        limit = lucidScaledLimit;
        note = `Scaling: ${st.pctOfBestClose}% of best close (+$${Math.round(bestEodProfit).toLocaleString()})`;
      }
    }

    if (removed) {
      return {
        configured: false,
        limit: null,
        used: 0,
        remaining: null,
        ratio: 0,
        sessionNet,
        sessionTrades,
        sessionDate: currentSession,
        mode,
        status: "removed",
        note: "Removed once EOD floor locked",
      };
    }

    // Hint if next step isn't reached yet
    if (!note && steps[0]?.kind === "balance_delta" && steps[0].triggerProfit != null && steps[0].newLimit != null) {
      const targetBal = start + steps[0].triggerProfit;
      note = `Rises to $${steps[0].newLimit.toLocaleString()} at $${targetBal.toLocaleString()} (+$${steps[0].triggerProfit.toLocaleString()}), next session`;
    }
  }

  if (limit == null || limit <= 0) {
    return {
      configured: false,
      limit: null,
      used: 0,
      remaining: null,
      ratio: 0,
      sessionNet,
      sessionTrades,
      sessionDate: currentSession,
      mode,
      status: "unconfigured",
      note,
    };
  }

  const used = sessionNet < 0 ? Math.abs(sessionNet) : 0;
  const remaining = Math.max(0, limit - used);
  const ratio = used / limit;
  const hit = sessionNet <= -limit;

  let status: DailyLossStatus["status"] = "ok";
  if (hit) status = mode === "hard" ? "breached" : "paused";
  else if (ratio >= 0.8) status = "near";

  return {
    configured: true,
    limit,
    used,
    remaining,
    ratio,
    sessionNet,
    sessionTrades,
    sessionDate: currentSession,
    mode,
    status,
    note,
  };
}

/* ------------------------------ Consistency ------------------------------ */

export interface ConsistencyStatus {
  configured: boolean;
  limitPct: number | null;
  ratioPct: number | null;
  bestSessionDate: string | null;
  bestSessionProfit: number;
  totalProfit: number;
  basis: ConsistencyBasis;
  scope: "pass" | "payout";
  exactIsOver: boolean;
  warningOnly: boolean;
  status: "unconfigured" | "no_profit" | "within" | "over";
  moreProfitNeeded: number;
  minMoreDaysNeeded: number;
  verdict: string;
}

export function computeConsistency(
  challenge: Challenge,
  trades: JournalEntry[],
  payouts: { date: string; amount: number }[],
): ConsistencyStatus {
  const limitPct = challenge.consistencyLimitPct ?? null;
  const basis: ConsistencyBasis = challenge.consistencyBasis ?? "total_profit";
  const scope = challenge.consistencyScope ?? (challenge.accountKind === "funded" ? "payout" : "pass");
  const exactIsOver = Boolean(challenge.consistencyExactIsOver);
  const warningOnly = challenge.consistencyWarningOnly !== false;

  if (limitPct == null || limitPct <= 0) {
    return {
      configured: false,
      limitPct: null,
      ratioPct: null,
      bestSessionDate: null,
      bestSessionProfit: 0,
      totalProfit: 0,
      basis,
      scope,
      exactIsOver,
      warningOnly,
      status: "unconfigured",
      moreProfitNeeded: 0,
      minMoreDaysNeeded: 0,
      verdict: "No consistency rule",
    };
  }

  const clock: AccountSessionClock = challenge.sessionClock ?? "calendar";
  const lastPayoutDate = payouts.length > 0 ? payouts[payouts.length - 1]!.date : null;

  const scopedTrades =
    basis === "since_last_payout" && lastPayoutDate
      ? trades.filter((t) => sessionDateOf(t.date, t.exitTime ?? t.entryTime, clock) > lastPayoutDate)
      : trades;

  const sessions = groupTradesBySession(scopedTrades, clock);
  const totalProfit = sessions.reduce((s, d) => s + d.pnl, 0);

  let bestSession: SessionSummary | null = null;
  for (const s of sessions) {
    if (!bestSession || s.pnl > bestSession.pnl) bestSession = s;
  }
  const bestSessionProfit = bestSession && bestSession.pnl > 0 ? bestSession.pnl : 0;

  const targetGain =
    challenge.targetBalance != null && challenge.startingBalance != null
      ? Math.max(0, challenge.targetBalance - challenge.startingBalance)
      : 0;

  const denominator = basis === "profit_target" ? targetGain : totalProfit;

  if (denominator <= 0 || bestSessionProfit <= 0) {
    return {
      configured: true,
      limitPct,
      ratioPct: null,
      bestSessionDate: bestSession?.session ?? null,
      bestSessionProfit,
      totalProfit,
      basis,
      scope,
      exactIsOver,
      warningOnly,
      status: "no_profit",
      moreProfitNeeded: 0,
      minMoreDaysNeeded: 0,
      verdict: basis === "since_last_payout" && lastPayoutDate ? "No profit yet in this cycle" : "No profit yet to measure against",
    };
  }

  const ratioPct = (bestSessionProfit / denominator) * 100;
  const isOver = exactIsOver ? ratioPct >= limitPct - 1e-9 : ratioPct > limitPct + 1e-9;

  if (!isOver) {
    return {
      configured: true,
      limitPct,
      ratioPct,
      bestSessionDate: bestSession?.session ?? null,
      bestSessionProfit,
      totalProfit,
      basis,
      scope,
      exactIsOver,
      warningOnly,
      status: "within",
      moreProfitNeeded: 0,
      minMoreDaysNeeded: 0,
      verdict: "Within the limit",
    };
  }

  // How much more total profit is needed before bestSessionProfit <= limitPct% of total
  const requiredTotal = bestSessionProfit / (limitPct / 100);
  const rawGap = Math.max(0, requiredTotal - denominator);
  const moreProfitNeeded = Math.ceil(rawGap * 100) / 100;
  const minMoreDaysNeeded = bestSessionProfit > 0 ? Math.max(1, Math.ceil(moreProfitNeeded / bestSessionProfit)) : 1;

  const verdict =
    basis === "profit_target"
      ? `Best day exceeds ${limitPct}% of target · target scales to $${Math.ceil(requiredTotal).toLocaleString()}`
      : scope === "payout"
        ? `Not yet payout-eligible · needs $${moreProfitNeeded.toLocaleString("en-US", { maximumFractionDigits: 0 })} more over ${minMoreDaysNeeded}+ day${minMoreDaysNeeded > 1 ? "s" : ""}`
        : `Not yet eligible to pass · needs $${moreProfitNeeded.toLocaleString("en-US", { maximumFractionDigits: 0 })} more over ${minMoreDaysNeeded}+ day${minMoreDaysNeeded > 1 ? "s" : ""}`;

  return {
    configured: true,
    limitPct,
    ratioPct,
    bestSessionDate: bestSession?.session ?? null,
    bestSessionProfit,
    totalProfit,
    basis,
    scope,
    exactIsOver,
    warningOnly,
    status: "over",
    moreProfitNeeded,
    minMoreDaysNeeded,
    verdict,
  };
}

/* ------------------------------ Trading / Payout Days ------------------------------ */

export interface SessionDaysProgress {
  configured: boolean;
  kind: "evaluation" | "funded";
  completedDays: number;
  requiredDays: number;
  remainingDays: number;
  minDayProfit: number | null;
  eligible: boolean;
  isMinimumEstimate: boolean;
  label: string;
}

export function computeSessionDaysProgress(
  challenge: Challenge,
  trades: JournalEntry[],
  payouts: { date: string; amount: number }[],
): SessionDaysProgress {
  const accountKind: AccountKind = challenge.accountKind ?? "evaluation";
  const requiredDays = challenge.minTradingDays ?? 0;
  const minDayProfit = challenge.minDayProfit ?? null;
  const clock: AccountSessionClock = challenge.sessionClock ?? "calendar";

  if (accountKind === "personal" || requiredDays <= 0) {
    return {
      configured: false,
      kind: accountKind === "funded" ? "funded" : "evaluation",
      completedDays: 0,
      requiredDays: 0,
      remainingDays: 0,
      minDayProfit,
      eligible: true,
      isMinimumEstimate: false,
      label: "",
    };
  }

  const lastPayoutDate = payouts.length > 0 ? payouts[payouts.length - 1]!.date : null;
  const scopedTrades =
    accountKind === "funded" && lastPayoutDate
      ? trades.filter((t) => sessionDateOf(t.date, t.exitTime ?? t.entryTime, clock) > lastPayoutDate)
      : trades;

  const sessions = groupTradesBySession(scopedTrades, clock);
  let completedDays = 0;

  if (accountKind === "funded") {
    for (const s of sessions) {
      if (minDayProfit != null && minDayProfit > 0) {
        if (s.pnl >= minDayProfit) completedDays += 1;
      } else if (s.pnl > 0) {
        completedDays += 1;
      }
    }
  } else {
    completedDays = sessions.length;
  }

  const remainingDays = Math.max(0, requiredDays - completedDays);
  const eligible = completedDays >= requiredDays;
  const isMinimumEstimate = Boolean((challenge.priorPnl ?? 0) !== 0 && !lastPayoutDate && accountKind === "funded");
  const prefix = isMinimumEstimate ? "≥ " : "";
  const label =
    accountKind === "funded"
      ? `${prefix}${completedDays} of ${requiredDays} payout days${minDayProfit ? ` ($${minDayProfit}+)` : ""}`
      : `${completedDays} of ${requiredDays} trading days`;

  return {
    configured: true,
    kind: accountKind === "funded" ? "funded" : "evaluation",
    completedDays,
    requiredDays,
    remainingDays,
    minDayProfit,
    eligible,
    isMinimumEstimate,
    label,
  };
}

/* ------------------------------ Account Health & Triage ------------------------------ */

export type AccountHealthState =
  | "breached"
  | "at_risk"
  | "paused"
  | "target_met"
  | "payout_ready"
  | "consistency_blocked"
  | "healthy"
  | "passed"
  | "archived";

export interface AccountEvaluation {
  challenge: Challenge;
  accountKind: AccountKind;
  accountStatus: AccountStatus;
  startingBalance: number;
  currentBalance: number;
  tradingPnl: number;
  priorPnl: number;
  targetBalance: number | null;
  profitTargetAmount: number | null;
  targetProgress: number; // 0..1
  targetProgressPct: number;
  distanceToTarget: number;
  reachedTarget: boolean;
  drawdown: DrawdownResult;
  dailyLoss: DailyLossStatus;
  consistency: ConsistencyStatus;
  sessionDays: SessionDaysProgress;
  /** Room to fail line (`Infinity` when no maxDD configured). */
  roomToFail: number;
  feesTotal: number;
  payoutsTotal: number;
  accountNet: number;
  tradesCount: number;
  wins: number;
  losses: number;
  winRate: number | null;
  health: AccountHealthState;
  needsAttention: { reason: string; severity: "loss" | "gold" | "profit" } | null;
}

export function buildAccountEvaluation(
  challenge: Challenge,
  allEntries: JournalEntry[],
  feeLedger: FeeLedgerEntry[] = [],
  asOfSession?: string,
): AccountEvaluation {
  const accountKind: AccountKind = challenge.accountKind ?? "evaluation";
  const accountStatus: AccountStatus = challenge.accountStatus ?? "active";
  const clock: AccountSessionClock = challenge.sessionClock ?? "calendar";

  const trades = allEntries
    .filter((e) => e.challengeId === challenge.id)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  const payouts = payoutsForChallenge(challenge.id, feeLedger);
  const payoutsTotal = payouts.reduce((s, p) => s + p.amount, 0);
  const feesTotal = feesForChallenge(challenge.id, feeLedger);

  const startingBalance = challenge.startingBalance ?? 0;
  const priorPnl = challenge.priorPnl ?? 0;
  const tradingPnl = trades.reduce((s, e) => s + e.pnl, 0);

  const maxDD = challenge.maxDrawdown ?? 0;
  const lockLevel =
    challenge.drawdownMode === "dynamic" && challenge.lockLevelDelta != null
      ? startingBalance + challenge.lockLevelDelta
      : null;

  const drawdown = computeDrawdown({
    startingBalance,
    maxDrawdown: maxDD,
    mode: challenge.drawdownMode ?? "static",
    basis: challenge.trailingBasis,
    floor: challenge.drawdownFloor ?? null,
    lockLevel,
    priorPnl,
    initialFloor: challenge.initialFloor ?? null,
    sessionClock: clock,
    payouts,
    payoutLocksFloor: challenge.payoutLocksFloor,
    payoutsLowerDrawdownBalance: challenge.payoutsLowerDrawdownBalance,
    trades,
    asOf: asOfSession,
  });

  const currentBalance = drawdown.currentEquity;
  const targetBalance =
    accountKind === "evaluation" && challenge.targetBalance != null
      ? challenge.targetBalance
      : null;
  const profitTargetAmount =
    targetBalance != null && targetBalance > startingBalance
      ? targetBalance - startingBalance
      : null;

  const profitTowardTarget = priorPnl + tradingPnl;
  const targetProgress =
    profitTargetAmount && profitTargetAmount > 0
      ? Math.min(1, Math.max(0, profitTowardTarget / profitTargetAmount))
      : 0;
  const targetProgressPct = Math.round(targetProgress * 100);
  const distanceToTarget =
    profitTargetAmount != null ? Math.max(0, profitTargetAmount - profitTowardTarget) : 0;
  const reachedTarget = profitTargetAmount != null && profitTowardTarget >= profitTargetAmount;

  const dailyLoss = computeDailyLossStatus(challenge, trades, payouts, drawdown, asOfSession);
  const consistency = computeConsistency(challenge, trades, payouts);
  const sessionDays = computeSessionDaysProgress(challenge, trades, payouts);

  const roomToFail = maxDD > 0 ? drawdown.remaining : Infinity;

  const wins = trades.filter((e) => e.pnl > 0).length;
  const losses = trades.filter((e) => e.pnl < 0).length;
  const decided = wins + losses;
  const winRate = decided > 0 ? wins / decided : null;

  let health: AccountHealthState = "healthy";
  let needsAttention: AccountEvaluation["needsAttention"] = null;

  if (accountStatus === "archived") {
    health = "archived";
  } else if (accountStatus === "passed") {
    health = "passed";
  } else if (accountStatus === "failed" || drawdown.breached || dailyLoss.status === "breached") {
    health = "breached";
    needsAttention = {
      reason: dailyLoss.status === "breached" ? "Daily loss limit breached" : "Max loss floor breached",
      severity: "loss",
    };
  } else if (dailyLoss.status === "paused") {
    health = "paused";
    needsAttention = {
      reason: "Daily loss hit · paused for session",
      severity: "gold",
    };
  } else if ((maxDD > 0 && drawdown.budgetUsed >= 0.8) || dailyLoss.status === "near") {
    health = "at_risk";
    needsAttention = {
      reason:
        maxDD > 0 && drawdown.budgetUsed >= 0.8
          ? `${Math.round(drawdown.budgetUsed * 100)}% of max loss used ($${Math.floor(drawdown.remaining).toLocaleString()} left)`
          : `Near daily loss limit ($${Math.floor(dailyLoss.remaining ?? 0).toLocaleString()} left)`,
      severity: "gold",
    };
  } else if (accountKind === "evaluation" && reachedTarget) {
    if (consistency.status === "over" && !consistency.warningOnly) {
      health = "consistency_blocked";
      needsAttention = { reason: "Target met · consistency is the blocker", severity: "gold" };
    } else if (!sessionDays.eligible) {
      health = "consistency_blocked";
      needsAttention = {
        reason: `Target met · ${sessionDays.remainingDays} more trading day${sessionDays.remainingDays > 1 ? "s" : ""} needed`,
        severity: "gold",
      };
    } else {
      health = "target_met";
      needsAttention = { reason: "Profit target reached · ready to mark Passed", severity: "profit" };
    }
  } else if (accountKind === "funded" && sessionDays.configured && sessionDays.eligible) {
    if (consistency.status === "over") {
      health = "consistency_blocked";
      needsAttention = { reason: "Payout days done · consistency blocks payout", severity: "gold" };
    } else {
      health = "payout_ready";
      needsAttention = { reason: "Payout eligible · record payout when requested", severity: "profit" };
    }
  }

  return {
    challenge,
    accountKind,
    accountStatus,
    startingBalance,
    currentBalance,
    tradingPnl,
    priorPnl,
    targetBalance,
    profitTargetAmount,
    targetProgress,
    targetProgressPct,
    distanceToTarget,
    reachedTarget,
    drawdown,
    dailyLoss,
    consistency,
    sessionDays,
    roomToFail,
    feesTotal,
    payoutsTotal,
    accountNet: Math.round((payoutsTotal - feesTotal) * 100) / 100,
    tradesCount: trades.length,
    wins,
    losses,
    winRate,
    health,
    needsAttention,
  };
}

/** Sort active accounts closest-to-failing first (breached/smallest headroom first). */
export function sortAccountsByProximity(list: AccountEvaluation[]): AccountEvaluation[] {
  return [...list].sort((a, b) => {
    const aInactive = a.accountStatus === "archived" || a.accountStatus === "passed" ? 1 : 0;
    const bInactive = b.accountStatus === "archived" || b.accountStatus === "passed" ? 1 : 0;
    if (aInactive !== bInactive) return aInactive - bInactive;

    const aHasDD = Number.isFinite(a.roomToFail);
    const bHasDD = Number.isFinite(b.roomToFail);
    if (aHasDD !== bHasDD) return aHasDD ? -1 : 1;
    if (aHasDD && bHasDD && a.roomToFail !== b.roomToFail) return a.roomToFail - b.roomToFail;
    return a.challenge.createdAt - b.challenge.createdAt;
  });
}
