"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { useBacktest } from "@/lib/backtesting/store";
import { useApp } from "@/lib/store";
import { scopeToPrimary } from "@/lib/challenges";
import { computeEdgeScore, type EdgeScoreTradeLike } from "@/lib/edge-score";
import { EdgeScoreCard, EdgeScoreMiniPill } from "@/components/analytics/edge-score-card";
import { drawdownTypeLabel, resolvePropMetaFromConfig } from "@/lib/backtesting/prop-challenge";
import { FirmLogo } from "@/components/lab/firm-logo";
import { FundedPayoutPanel } from "@/components/backtesting/funded-payout-panel";
import { btn, btnPrimary } from "@/components/lab/lab-ui";
import { presetById } from "@/lib/prop-presets";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SimTrade } from "@/lib/backtesting/engine/order-engine";

function simTradesToEdgeInput(trades: SimTrade[]): EdgeScoreTradeLike[] {
  return trades.map((t) => {
    const tsSec = t.exitTime ?? t.entryTime;
    const ms = Number.isFinite(tsSec) ? tsSec * 1000 : Date.now();
    return {
      pnl: t.netPnl,
      date: new Date(ms).toISOString().slice(0, 10),
      createdAt: ms,
    };
  });
}

type PropRailTab = "evaluation" | "funded";
type PersonalRailTab = "performance" | "trades";

function StatBox({
  label,
  value,
  sub,
  tone = "neutral",
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "good" | "bad" | "gold";
}) {
  return (
    <div className="rounded-[14px] border border-line-soft bg-white/[0.03] p-3.5 in-[[data-theme='light']]:bg-black/[0.03]">
      <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">
        {label}
      </span>
      <p
        className={cn(
          "mt-1 text-[16px] font-semibold leading-snug tabular-nums",
          tone === "good"
            ? "text-profit"
            : tone === "bad"
              ? "text-loss"
              : tone === "gold"
                ? "text-gold"
                : "text-ink",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11.5px] text-muted">{sub}</p>}
    </div>
  );
}

function fmtDateRange(start?: string, end?: string): string {
  if (!start || !end) return "";
  const f = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  return `${f.format(new Date(start))} – ${f.format(new Date(end))}`;
}

function summarizeTradeSlice(trades: SimTrade[], startingBalance: number) {
  let netPnl = 0;
  let grossWins = 0;
  let grossLosses = 0;
  let wins = 0;
  let losses = 0;
  let peak = startingBalance;
  let maxDD = 0;
  let running = startingBalance;
  for (const t of trades) {
    netPnl += t.netPnl;
    running += t.netPnl;
    peak = Math.max(peak, running);
    maxDD = Math.max(maxDD, peak - running);
    if (t.netPnl > 0) {
      wins++;
      grossWins += t.grossPnl;
    } else {
      losses++;
      grossLosses += Math.abs(t.grossPnl);
    }
  }
  const winRate = trades.length > 0 ? wins / trades.length : 0;
  const profitFactor =
    grossLosses > 0 ? grossWins / grossLosses : grossWins > 0 ? Infinity : 0;
  return {
    balance: startingBalance + netPnl,
    netPnl,
    winRate,
    wins,
    losses,
    totalTrades: trades.length,
    maxDrawdown: maxDD,
    profitFactor,
  };
}

function TradesTable({
  trades,
  emptyText,
  onInspectCharts,
}: {
  trades: SimTrade[];
  emptyText: string;
  onInspectCharts: () => void;
}) {
  return (
    <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-[15px] font-semibold tracking-tight text-ink">
          Trades ({trades.length})
        </h2>
        {trades.length > 0 && (
          <button
            type="button"
            onClick={onInspectCharts}
            className="text-[12.5px] font-medium text-gold hover:underline"
          >
            Inspect on charts
          </button>
        )}
      </div>
      {trades.length === 0 ? (
        <p className="mt-3 text-[13px] text-muted">{emptyText}</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[12.5px] tabular-nums">
            <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-faint">
              <tr>
                <th className="py-2 pr-3 font-medium">Symbol</th>
                <th className="py-2 pr-3 font-medium">Side</th>
                <th className="py-2 pr-3 font-medium">Qty</th>
                <th className="py-2 pr-3 font-medium">Entry</th>
                <th className="py-2 pr-3 font-medium">Exit</th>
                <th className="py-2 font-medium text-right">Net P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {trades.slice(-50).reverse().map((t) => (
                <tr key={t.id || `${t.orderId}-${t.entryTime}`}>
                  <td className="py-2 pr-3 font-medium text-ink">{t.symbol}</td>
                  <td className={cn("py-2 pr-3", t.side === "buy" ? "text-profit" : "text-loss")}>
                    {t.side === "buy" ? "Long" : "Short"}
                  </td>
                  <td className="py-2 pr-3 text-muted">{t.quantity}</td>
                  <td className="py-2 pr-3 text-ink">{t.entryPrice.toFixed(2)}</td>
                  <td className="py-2 pr-3 text-ink">
                    {t.exitPrice != null ? t.exitPrice.toFixed(2) : "—"}
                  </td>
                  <td
                    className={cn(
                      "py-2 text-right font-semibold",
                      t.netPnl >= 0 ? "text-profit" : "text-loss",
                    )}
                  >
                    {t.netPnl >= 0 ? "+" : "−"}
                    {formatMoney(Math.abs(t.netPnl))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function BacktestDetailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("id");
  const reduce = useReducedMotion();

  const config = useBacktest((s) => s.config);
  const storeSessionId = useBacktest((s) => s.sessionId);
  const status = useBacktest((s) => s.status);
  const account = useBacktest((s) => s.accountState);
  const closedTrades = useBacktest((s) => s.closedTrades);
  const fundedStage = useBacktest((s) => s.fundedStage);
  const loadSession = useBacktest((s) => s.loadSession);
  const restartSession = useBacktest((s) => s.restartSession);
  const promoteToFunded = useBacktest((s) => s.promoteToFunded);
  const allLiveEntries = useApp((s) => s.entries);
  const rawSettings = useApp((s) => s.settings);

  const liveEdgeScore = useMemo(() => {
    const scoped = scopeToPrimary(rawSettings, allLiveEntries);
    return computeEdgeScore(scoped.entries, {
      startingBalance: scoped.settings.startingEquity,
    });
  }, [rawSettings, allLiveEntries]);

  const [propTab, setPropTab] = useState<PropRailTab | null>(null);
  const [personalTab, setPersonalTab] = useState<PersonalRailTab>("performance");
  const [promoting, setPromoting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (!sessionId) {
      setLoading(false);
      setNotFound(true);
      return;
    }
    let alive = true;
    setLoading(true);
    setNotFound(false);
    setPropTab(null);
    void (async () => {
      if (useBacktest.getState().sessionId !== sessionId) {
        await loadSession(sessionId);
      }
      if (!alive) return;
      const loaded =
        useBacktest.getState().sessionId === sessionId && Boolean(useBacktest.getState().config);
      setNotFound(!loaded);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [sessionId, loadSession]);

  const propMeta = useMemo(() => resolvePropMetaFromConfig(config), [config]);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="h-9 w-56 animate-pulse rounded-full bg-white/[0.06]" />
        <div className="mt-6 h-44 animate-pulse rounded-[20px] bg-white/[0.04]" />
      </div>
    );
  }

  if (notFound || !config || !storeSessionId || !account) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-[20px] font-semibold text-ink">Session not found</h1>
        <p className="mt-2 text-[13.5px] text-muted">
          This backtest session could not be loaded or may have been deleted.
        </p>
        <Link href="/backtesting" className={cn(btnPrimary, "mt-6 px-6")}>
          Back to Backtesting
        </Link>
      </div>
    );
  }

  const isProp = config.accountType === "prop" && Boolean(propMeta);
  const isFailed = status === "failed" || status === "breached" || account.breached;
  const isFunded = Boolean(fundedStage?.promoted) || account.stage === "funded";
  const isPassed = !isFailed && !isFunded && (status === "passed" || account.passed);
  const preset = presetById(config.propRules?.presetId);
  const isInstantFunded =
    isFunded &&
    ((fundedStage?.promotedTradeIndex ?? 0) === 0 &&
      fundedStage?.promotedAt == null &&
      preset?.accountKind === "funded");

  const activePropTab: PropRailTab =
    isInstantFunded ? "funded" : propTab ?? (isFunded ? "funded" : "evaluation");

  const propRailItems: { id: PropRailTab; label: string }[] = isInstantFunded
    ? [{ id: "funded", label: "Funded & Payouts" }]
    : [
        { id: "evaluation", label: "Evaluation" },
        { id: "funded", label: "Funded & Payouts" },
      ];

  const personalRailItems: { id: PersonalRailTab; label: string }[] = [
    { id: "performance", label: "Performance" },
    { id: "trades", label: `Trades (${closedTrades.length})` },
  ];

  const stageLabel = isFailed
    ? "Breached"
    : isFunded
      ? "Funded Stage"
      : isPassed
        ? "Evaluation Passed"
        : isProp
          ? "Evaluation"
          : "Personal";

  const stageCls = isFailed
    ? "border border-loss/30 bg-loss/[0.10] text-loss"
    : isFunded || isPassed
      ? "border border-gold/35 bg-gold/[0.12] text-gold"
      : "border border-line bg-white/[0.05] text-ink in-[[data-theme='light']]:bg-black/[0.05]";

  const promoIdx = fundedStage?.promotedTradeIndex ?? closedTrades.length;
  const evalTrades = isFunded ? closedTrades.slice(0, promoIdx) : closedTrades;
  const fundedTrades = isFunded ? closedTrades.slice(promoIdx) : [];

  const evalEdgeScore = computeEdgeScore(simTradesToEdgeInput(evalTrades), {
    startingBalance: account.startingBalance,
  });
  const fundedEdgeScore = computeEdgeScore(simTradesToEdgeInput(fundedTrades), {
    startingBalance: account.startingBalance,
  });
  const personalEdgeScore = computeEdgeScore(simTradesToEdgeInput(closedTrades), {
    startingBalance: account.startingBalance,
  });
  const compareNote = (replayScore: ReturnType<typeof computeEdgeScore>) =>
    replayScore.isReliable && liveEdgeScore.isReliable
      ? `Replay ${Math.round(replayScore.score)} vs Live ${Math.round(liveEdgeScore.score)}`
      : undefined;

  const evalStats = isFunded
    ? summarizeTradeSlice(evalTrades, account.startingBalance)
    : {
        balance: account.balance,
        netPnl: account.netPnl,
        winRate: account.winRate,
        wins: account.winCount,
        losses: account.lossCount,
        totalTrades: account.totalTrades,
        maxDrawdown: account.maxDrawdown,
        profitFactor: account.profitFactor,
      };

  const instruments = config.instruments?.length ? config.instruments : [config.instrumentSymbol];
  const openCharts = () => router.push(`/backtesting/session?id=${storeSessionId}`);

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 pb-20 pt-2 sm:px-6">
      {/* Logical Stage-Based Apple Top Rail (no redundant Overview tab) */}
      {(isProp && propRailItems.length > 1) || !isProp ? (
        <div className="apple pt-1">
          <nav
            aria-label={isProp ? "Prop account stages" : "Session sections"}
            className="ap-dock ap-glass no-scrollbar"
          >
            {isProp
              ? propRailItems.map((t) => {
                  const active = activePropTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => setPropTab(t.id)}
                      className={cn(active ? "text-on-gold" : "text-muted hover:text-ink")}
                    >
                      {active && (
                        <motion.span
                          layoutId="backtest-stage-rail-pill"
                          transition={
                            reduce
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 500, damping: 36 }
                          }
                          className="ap-thumb"
                        />
                      )}
                      <span className="relative z-10">{t.label}</span>
                    </button>
                  );
                })
              : personalRailItems.map((t) => {
                  const active = personalTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-current={active ? "page" : undefined}
                      onClick={() => setPersonalTab(t.id)}
                      className={cn(active ? "text-on-gold" : "text-muted hover:text-ink")}
                    >
                      {active && (
                        <motion.span
                          layoutId="backtest-stage-rail-pill"
                          transition={
                            reduce
                              ? { duration: 0 }
                              : { type: "spring", stiffness: 500, damping: 36 }
                          }
                          className="ap-thumb"
                        />
                      )}
                      <span className="relative z-10">{t.label}</span>
                    </button>
                  );
                })}
          </nav>
        </div>
      ) : null}

      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="min-w-0">
          <Link
            href="/backtesting"
            className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted transition hover:text-ink"
          >
            <span aria-hidden>←</span>
            Backtesting
          </Link>
          <div className="mt-2 flex flex-wrap items-center gap-2.5">
            {propMeta && <FirmLogo firm={propMeta.firm} fallbackMonogram="PF" size="sm" />}
            <h1 className="text-[22px] font-semibold tracking-tight text-ink">
              {config.sessionName || "Untitled Session"}
            </h1>
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", stageCls)}>
              {stageLabel}
            </span>
          </div>
          <p className="mt-1 text-[13px] text-muted">
            {[
              propMeta
                ? [propMeta.firmName, propMeta.planName, propMeta.sizeLabel].filter(Boolean).join(" · ")
                : `Personal · ${formatMoney(account.startingBalance)}`,
              `${instruments.join(" + ")} · ${config.timeframe}`,
              fmtDateRange(config.periodStartUtc, config.periodEndUtc),
            ]
              .filter(Boolean)
              .join("  •  ")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isFailed && (
            <button type="button" onClick={restartSession} className={btn}>
              Reset &amp; Retry
            </button>
          )}
          <button
            type="button"
            onClick={openCharts}
            className={cn(isProp && activePropTab === "funded" ? btn : btnPrimary, "px-5")}
          >
            {isFunded ? "Open Funded Charts" : "Open Charts"}
          </button>
        </div>
      </div>

      {/* PROP: Stage 1 — Evaluation */}
      {isProp && propMeta && activePropTab === "evaluation" && (
        <div className="space-y-4">
          {isPassed && (
            <section className="rounded-[20px] border border-gold/30 bg-gold/[0.06] p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.12] px-3 py-1 text-[11.5px] font-semibold text-gold">
                    Evaluation Passed
                  </span>
                  <h2 className="mt-2 text-[17px] font-semibold tracking-tight text-ink">
                    Ready to Promote to {propMeta.firmName} Funded Stage
                  </h2>
                  <p className="mt-1 text-[13px] text-muted">
                    Start your {propMeta.sizeLabel ?? ""} funded account at{" "}
                    {formatMoney(account.startingBalance)} and track payouts under official rules.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPropTab("funded")}
                    className={btn}
                  >
                    Compare Funded Rules
                  </button>
                  <button
                    type="button"
                    disabled={promoting}
                    onClick={async () => {
                      setPromoting(true);
                      try {
                        await promoteToFunded();
                        setPropTab("funded");
                      } finally {
                        setPromoting(false);
                      }
                    }}
                    className={cn(btnPrimary, "h-11 px-6")}
                  >
                    {promoting ? "Promoting…" : "Promote to Funded"}
                  </button>
                </div>
              </div>
            </section>
          )}

          {!isFunded &&
            propMeta.rules.profitTarget != null &&
            propMeta.rules.profitTarget > 0 &&
            account.netPnl >= propMeta.rules.profitTarget &&
            account.consistencyViolated && (
              <section className="rounded-[20px] border border-gold/35 bg-gold/[0.06] p-5 sm:p-6">
                <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold/[0.12] px-3 py-1 text-[11.5px] font-semibold text-gold">
                      Target Met · Consistency Required
                    </span>
                    <h2 className="mt-2 text-[16.5px] font-semibold tracking-tight text-ink">
                      {propMeta.rules.consistencyRule?.maxDailyProfitPct}% Consistency Rule Blocking Pass
                    </h2>
                    <p className="mt-1 text-[13px] text-muted">
                      Profit target ({formatMoney(propMeta.rules.profitTarget)}) cleared with{" "}
                      <b className="text-ink">
                        +{formatMoney(Math.abs(account.netPnl))}
                      </b>
                      , but best day is{" "}
                      <b className="text-gold">{account.consistencyPct?.toFixed(1)}%</b>.{" "}
                      {account.consistencyMoreProfitNeeded && account.consistencyMoreProfitNeeded > 0
                        ? `Earn ${formatMoney(account.consistencyMoreProfitNeeded)} more on separate day(s) to clear Evaluation.`
                        : "Trade another day to satisfy consistency."}
                    </p>
                  </div>
                  <button type="button" onClick={openCharts} className={cn(btnPrimary, "min-h-[44px] w-full sm:min-h-0 sm:w-auto")}>
                    Continue on Charts
                  </button>
                </div>
              </section>
            )}

          {isFunded && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[16px] border border-gold/25 bg-gold/[0.05] px-4 py-3 text-[13px]">
              <span className="text-ink">
                Evaluation completed — currently active in{" "}
                <button
                  type="button"
                  onClick={() => setPropTab("funded")}
                  className="font-semibold text-gold underline-offset-2 hover:underline"
                >
                  Funded &amp; Payouts
                </button>
                .
              </span>
            </div>
          )}

          {/* Evaluation KPIs & Rules */}
          <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                Evaluation summary
              </p>
              <EdgeScoreMiniPill
                score={evalEdgeScore.score}
                tier={evalEdgeScore.tier}
                tradeCount={evalEdgeScore.tradeCount}
                isReliable={evalEdgeScore.isReliable}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <StatBox
                label="Balance"
                value={formatMoney(evalStats.balance)}
                sub={`Start ${formatMoney(account.startingBalance)}`}
              />
              <StatBox
                label="Eval Net P&L"
                value={`${evalStats.netPnl >= 0 ? "+" : "−"}${formatMoney(Math.abs(evalStats.netPnl))}`}
                tone={evalStats.netPnl > 0 ? "good" : evalStats.netPnl < 0 ? "bad" : "neutral"}
              />
              <StatBox
                label="Win Rate"
                value={`${Math.round(evalStats.winRate * 100)}%`}
                sub={`${evalStats.wins}W / ${evalStats.losses}L`}
              />
              <StatBox
                label="Trades"
                value={String(evalStats.totalTrades)}
                sub={
                  !isFunded
                    ? `${account.tradingDays} trading day${account.tradingDays === 1 ? "" : "s"}`
                    : "Evaluation record"
                }
              />
              <StatBox
                label="Max Drawdown"
                value={formatMoney(evalStats.maxDrawdown)}
                sub={
                  !isFunded && account.drawdownRemaining != null
                    ? `${formatMoney(account.drawdownRemaining)} left`
                    : undefined
                }
              />
              <StatBox
                label="Profit Factor"
                value={
                  Number.isFinite(evalStats.profitFactor)
                    ? evalStats.profitFactor.toFixed(2)
                    : evalStats.wins > 0
                      ? "∞"
                      : "0.00"
                }
              />
            </div>

            {!isFunded && (
              <div className="mt-5">
                <p className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-faint">
                  Evaluation Rules
                </p>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {propMeta.rules.profitTarget != null && propMeta.rules.profitTarget > 0 && (
                    <StatBox
                      label="Profit Target"
                      value={formatMoney(propMeta.rules.profitTarget)}
                      sub={
                        account.targetProgressPct != null
                          ? `${Math.min(100, Math.round(account.targetProgressPct))}% reached`
                          : undefined
                      }
                    />
                  )}
                  <StatBox
                    label="Max Drawdown"
                    value={formatMoney(propMeta.rules.maxDrawdown)}
                    sub={drawdownTypeLabel(propMeta.rules)}
                  />
                  <StatBox
                    label="Daily Loss Limit"
                    value={
                      propMeta.rules.dailyLossLimit && propMeta.rules.dailyLossLimit > 0
                        ? formatMoney(propMeta.rules.dailyLossLimit)
                        : "None"
                    }
                    sub={
                      propMeta.rules.dailyLossLimit
                        ? propMeta.rules.dailyLossMode === "hard"
                          ? "Hard breach"
                          : "Soft pause"
                        : undefined
                    }
                  />
                  <StatBox
                    label="Consistency"
                    value={
                      propMeta.rules.consistencyRule?.enabled
                        ? `${propMeta.rules.consistencyRule.maxDailyProfitPct}%`
                        : "None"
                    }
                    sub={
                      account.consistencyPct != null
                        ? `Current ${account.consistencyPct.toFixed(1)}%`
                        : undefined
                    }
                  />
                  <StatBox
                    label="Max Contracts"
                    value={
                      propMeta.rules.maxContractsRaw ??
                      (propMeta.rules.maxContracts ? String(propMeta.rules.maxContracts) : "Unlimited")
                    }
                  />
                </div>
              </div>
            )}
          </section>

          <EdgeScoreCard
            compact
            requireReliable
            eyebrow="Replay quality"
            title="Replay Edge Score"
            subtitle={compareNote(evalEdgeScore)}
            result={evalEdgeScore}
            surfaceClassName="rounded-[20px] border border-line bg-surface/65"
          />

          <TradesTable
            trades={evalTrades}
            emptyText={
              !isFunded && account.totalTrades > 0
                ? `${account.totalTrades} trade recorded in account summary.`
                : "No closed evaluation trades yet. Open charts to start trading."
            }
            onInspectCharts={openCharts}
          />
        </div>
      )}

      {/* PROP: Stage 2 — Funded & Payouts */}
      {isProp && activePropTab === "funded" && (
        <div className="space-y-4">
          <FundedPayoutPanel sessionId={storeSessionId} onOpenCharts={openCharts} />
          {isFunded && (
            <EdgeScoreCard
              compact
              requireReliable
              eyebrow="Funded replay quality"
              title="Funded Edge Score"
              subtitle={compareNote(fundedEdgeScore)}
              result={fundedEdgeScore}
              surfaceClassName="rounded-[20px] border border-line bg-surface/65"
            />
          )}
          {isFunded && (
            <TradesTable
              trades={fundedTrades}
              emptyText="No closed funded trades yet. Open Funded Charts to build your buffer and qualifying days."
              onInspectCharts={openCharts}
            />
          )}
        </div>
      )}

      {/* PERSONAL: Performance vs Trades */}
      {!isProp && personalTab === "performance" && (
        <div className="space-y-4">
          <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                Session summary
              </p>
              <EdgeScoreMiniPill
                score={personalEdgeScore.score}
                tier={personalEdgeScore.tier}
                tradeCount={personalEdgeScore.tradeCount}
                isReliable={personalEdgeScore.isReliable}
              />
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <StatBox
              label="Balance"
              value={formatMoney(account.balance)}
              sub={`Start ${formatMoney(account.startingBalance)}`}
            />
            <StatBox
              label="Net P&L"
              value={`${account.netPnl >= 0 ? "+" : "−"}${formatMoney(Math.abs(account.netPnl))}`}
              tone={account.netPnl > 0 ? "good" : account.netPnl < 0 ? "bad" : "neutral"}
            />
            <StatBox
              label="Win Rate"
              value={`${Math.round(account.winRate * 100)}%`}
              sub={`${account.winCount}W / ${account.lossCount}L`}
            />
            <StatBox
              label="Trades"
              value={String(account.totalTrades)}
              sub={`${account.tradingDays} trading day${account.tradingDays === 1 ? "" : "s"}`}
            />
            <StatBox label="Max Drawdown" value={formatMoney(account.maxDrawdown)} />
            <StatBox
              label="Profit Factor"
              value={
                Number.isFinite(account.profitFactor)
                  ? account.profitFactor.toFixed(2)
                  : account.winCount > 0
                    ? "∞"
                    : "0.00"
              }
            />
            </div>
          </section>

          <EdgeScoreCard
            compact
            requireReliable
            eyebrow="Replay quality"
            title="Replay Edge Score"
            subtitle={compareNote(personalEdgeScore)}
            result={personalEdgeScore}
            surfaceClassName="rounded-[20px] border border-line bg-surface/65"
          />
        </div>
      )}

      {!isProp && personalTab === "trades" && (
        <TradesTable
          trades={closedTrades}
          emptyText="No closed trades yet. Open charts to start trading or continue the replay."
          onInspectCharts={openCharts}
        />
      )}
    </div>
  );
}

export default function BacktestDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-10">
          <div className="h-9 w-56 animate-pulse rounded-full bg-white/[0.06]" />
        </div>
      }
    >
      <BacktestDetailInner />
    </Suspense>
  );
}
