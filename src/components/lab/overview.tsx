"use client";

import { useMemo, useRef } from "react";
import Link from "next/link";
import { motion, useReducedMotion, useScroll, useTransform } from "motion/react";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import { computeFeeLedgerSummary, computeUpcomingRenewals } from "@/lib/fee-ledger";
import { firmMetaById } from "@/lib/prop-presets";
import { buildAccountEvaluation, sortAccountsByProximity } from "@/lib/prop-rules";
import { formatMoney, formatSignedMoney, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { EmptyState, pnlClass } from "@/components/ui/misc";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CandlestickIcon,
  CheckCircleIcon,
  ChevronRightIcon,
  FlagIcon,
  FlaskIcon,
  PlusIcon,
  SparklesIcon,
} from "@/components/ui/icons";
import { StatusPill, btnPrimary, plural } from "./lab-ui";
import { CountUp, OrbGauge } from "./lab-oval";
import { ago, fmtPct0, isResumable, type ChallengeInfo, type LabTab, type SetupInfo } from "./lab-model";
import { useLab } from "./lab-overlays";

/**
 * Trading Lab Overview — Apple-inspired full-viewport Command Centre.
 * Scrolls naturally with smooth blur/opacity transition into Workspaces below.
 */
export function Overview({
  setups,
  challenges,
  sessions,
  showEmpty,
  onTab,
}: {
  setups: SetupInfo[];
  challenges: ChallengeInfo[];
  sessions: BacktestSessionSummary[];
  showEmpty: boolean;
  onTab: (t: LabTab) => void;
}) {
  const lab = useLab();
  const reduce = useReducedMotion();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const openNewEntry = useUi((s) => s.openNewEntry);
  const hideBalances = useUi((s) => s.hideBalances);
  const currency = settings.currency;
  const money = (v: number) => formatMoney(v, currency, { masked: hideBalances });
  const signedMoney = (v: number) => formatSignedMoney(v, currency, { masked: hideBalances });
  const rawChallenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);
  const feeLedger = useMemo(() => settings.feeLedger ?? [], [settings.feeLedger]);
  const primaryId = settings.primaryChallengeId ?? null;

  const heroRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ["start start", "end start"],
  });
  const heroOpacity = useTransform(scrollYProgress, [0, 0.25, 0.9], [1, 1, 0.14]);
  const heroScale = useTransform(scrollYProgress, [0, 0.9], [1, 0.975]);
  const heroBlur = useTransform(scrollYProgress, [0.18, 0.88], ["blur(0px)", "blur(9px)"]);

  const evaluations = useMemo(
    () =>
      sortAccountsByProximity(
        rawChallenges.map((c) => buildAccountEvaluation(c, entries, feeLedger)),
      ),
    [rawChallenges, entries, feeLedger],
  );
  const activeEval = useMemo(
    () => (primaryId ? evaluations.find((e) => e.challenge.id === primaryId) ?? null : null),
    [evaluations, primaryId],
  );
  const activeFirm = activeEval ? firmMetaById(activeEval.challenge.firmId) : undefined;
  const primaryChallengeInfo = useMemo(
    () => challenges.find((c) => c.primary) ?? null,
    [challenges],
  );

  const feeSummary = useMemo(
    () => computeFeeLedgerSummary(feeLedger, rawChallenges),
    [feeLedger, rawChallenges],
  );
  const renewals = useMemo(
    () => computeUpcomingRenewals(rawChallenges, feeLedger, settings.dismissedRenewals ?? {}, todayKey()),
    [rawChallenges, feeLedger, settings.dismissedRenewals],
  );

  const needsYou = useMemo(() => {
    const alerts: Array<{
      id: string;
      title: string;
      detail: string;
      tone: "loss" | "gold" | "profit";
      onClick: () => void;
    }> = [];

    for (const ev of evaluations) {
      if (ev.needsAttention) {
        alerts.push({
          id: `acc-${ev.challenge.id}`,
          title: ev.challenge.name,
          detail: ev.needsAttention.reason,
          tone: ev.needsAttention.severity,
          onClick: () => lab.openChallenge(ev.challenge.id),
        });
      }
    }
    for (const r of renewals) {
      if (r.daysUntil <= 1 || r.isDeadAccount) {
        alerts.push({
          id: `ren-${r.challenge.id}`,
          title: r.challenge.name,
          detail: r.isDeadAccount
            ? "Archived account renewal still active"
            : `Renewal ${r.daysUntil <= 0 ? "due today" : "tomorrow"} · ${formatMoney(r.amount, currency)}`,
          tone: r.isDeadAccount ? "loss" : "gold",
          onClick: () => onTab("fees"),
        });
      }
    }
    return alerts.slice(0, 4);
  }, [evaluations, renewals, currency, lab, onTab]);

  const topSetups = useMemo(
    () =>
      [...setups]
        .sort((a, b) => Number(b.stats.trades > 0) - Number(a.stats.trades > 0) || b.stats.totalPnl - a.stats.totalPnl)
        .slice(0, 3),
    [setups],
  );

  const recentTrades = useMemo(() => {
    const list = primaryId ? entries.filter((e) => e.challengeId === primaryId) : entries;
    return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt).slice(0, 4);
  }, [entries, primaryId]);

  const resumeSession = useMemo(
    () =>
      [...sessions]
        .sort((a, b) => (b.lastModified || b.createdAt) - (a.lastModified || a.createdAt))
        .find(isResumable) ?? null,
    [sessions],
  );

  const activeAccountsCount = evaluations.filter(
    (e) => e.accountStatus !== "archived" && e.accountStatus !== "passed",
  ).length;
  const fundedCount = evaluations.filter(
    (e) => e.accountKind === "funded" && e.accountStatus !== "archived",
  ).length;

  const pctReturn =
    activeEval && activeEval.startingBalance > 0
      ? ((activeEval.tradingPnl + activeEval.priorPnl) / activeEval.startingBalance) * 100
      : 0;

  const hasTarget =
    !!activeEval &&
    activeEval.accountKind === "evaluation" &&
    !!activeEval.profitTargetAmount &&
    activeEval.profitTargetAmount > 0;
  const hasDrawdown = !!activeEval && !!activeEval.challenge.maxDrawdown && activeEval.challenge.maxDrawdown > 0;
  const ringValue = !activeEval ? 0 : hasTarget ? activeEval.targetProgress : hasDrawdown ? 1 - activeEval.drawdown.budgetUsed : 0;
  const ringTone: "loss" | "profit" | undefined = !activeEval
    ? undefined
    : activeEval.health === "breached"
      ? "loss"
      : hasTarget && activeEval.reachedTarget
        ? "profit"
        : undefined;

  return (
    <div className="space-y-16 pb-12">
      {/* ===================================================================
          STAGE 1: Full-Viewport Overview Command Centre
          =================================================================== */}
      <motion.section
        ref={heroRef}
        style={
          reduce
            ? { opacity: heroOpacity }
            : { opacity: heroOpacity, scale: heroScale, filter: heroBlur }
        }
        aria-label="Trading Lab Overview"
        className="flex min-h-[calc(100dvh-7.5rem)] flex-col justify-between gap-7 pt-1 origin-top will-change-transform"
      >
        <div className="space-y-6">
          {/* Header Command Bar — uncluttered, zero standalone Fee button */}
          <header className="flex flex-wrap items-end justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold">
                  Trading Lab
                </span>
                {activeEval && (
                  <>
                    <span className="text-faint" aria-hidden>·</span>
                    <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                      {activeEval.challenge.sessionClock === "futures"
                        ? "6pm ET Futures"
                        : activeEval.challenge.sessionClock === "cfd"
                          ? "5pm ET CFD"
                          : "NY Calendar"}
                    </span>
                  </>
                )}
              </div>
              <div className="mt-1.5 flex items-center gap-3">
                {activeFirm && (
                  <span
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full border bg-raised font-mono text-[12px] font-bold text-ink"
                    style={{ borderColor: `${activeFirm.accent}55` }}
                  >
                    {activeFirm.monogram}
                  </span>
                )}
                <h1 className="truncate font-display text-[30px] font-semibold tracking-[-0.03em] text-ink sm:text-[44px]">
                  {activeEval ? activeEval.challenge.name : "All Accounts"}
                </h1>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={lab.newSetup}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 text-[13px] font-medium text-ink transition-all hover:border-line-strong active:scale-95"
              >
                <PlusIcon className="h-3.5 w-3.5" />
                New setup
              </button>
              <button
                type="button"
                onClick={lab.newChallenge}
                className={cn(btnPrimary, "h-9 rounded-full px-4")}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                New account
              </button>
            </div>
          </header>

          {showEmpty && rawChallenges.length === 0 && (
            <EmptyState
              className="py-12"
              icon={<FlaskIcon className="h-7 w-7" />}
              title="Ready to track"
              body="Add a prop account or setup, or load sample trades to preview telemetry."
              action={
                <>
                  <Button variant="gold" onClick={lab.newChallenge}>
                    <PlusIcon className="h-4 w-4" />
                    New account
                  </Button>
                  <Button variant="outline" onClick={openNewEntry}>
                    Log trade
                  </Button>
                  <Button variant="outline" onClick={() => void useApp.getState().loadDemoData()}>
                    <SparklesIcon className="h-4 w-4" />
                    Load demo data
                  </Button>
                </>
              }
            />
          )}

          {/* Needs You Triage Strip — strictly actionable alerts */}
          {needsYou.length > 0 && (
            <div className="lab-hero-surface p-3.5">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.11em] text-muted">
                  <AlertTriangleIcon className="h-3.5 w-3.5 text-gold" />
                  Needs you · {needsYou.length}
                </span>
                <button
                  type="button"
                  onClick={() => onTab("accounts")}
                  className="text-[12px] font-medium text-gold hover:underline"
                >
                  All accounts →
                </button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {needsYou.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={a.onClick}
                    className={cn(
                      "flex items-center justify-between gap-3 rounded-[26px] border px-4 py-2.5 text-left transition-colors",
                      a.tone === "loss"
                        ? "border-loss/30 bg-loss/[0.06] hover:border-loss/45"
                        : a.tone === "profit"
                          ? "border-profit/30 bg-profit/[0.06] hover:border-profit/45"
                          : "border-gold/30 bg-gold/[0.06] hover:border-gold/45",
                    )}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-semibold text-ink">{a.title}</p>
                      <p className="truncate text-[12px] text-muted">{a.detail}</p>
                    </div>
                    <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Main Command Grid: 7-col Account Health + 5-col Fee/Playbook/Activity */}
          <div className="grid gap-5 lg:grid-cols-12">
            <div className="lg:col-span-7">
              {activeEval && primaryChallengeInfo ? (
                <div className="lab-stage h-full">
                  <div className="relative">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <StatusPill
                          tone={
                            activeEval.health === "breached"
                              ? "loss"
                              : activeEval.health === "at_risk" || activeEval.health === "paused"
                                ? "gold"
                                : "profit"
                          }
                        >
                          {activeEval.health === "breached"
                            ? "Breached"
                            : activeEval.health === "at_risk"
                              ? "At risk"
                              : activeEval.health === "paused"
                                ? "Paused"
                                : activeEval.health === "target_met"
                                  ? "Target met"
                                  : "Active"}
                        </StatusPill>
                        {activeEval.challenge.planName && (
                          <StatusPill tone="neutral">{activeEval.challenge.planName}</StatusPill>
                        )}
                        {activeEval.consistency.configured && (
                          <StatusPill tone={activeEval.consistency.status === "over" ? "gold" : "neutral"}>
                            Consistency {activeEval.consistency.ratioPct != null ? `${activeEval.consistency.ratioPct.toFixed(1)}%` : "—"} / {activeEval.consistency.limitPct}%
                          </StatusPill>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => lab.openChallenge(activeEval.challenge.id)}
                        className="text-[12.5px] font-medium text-gold hover:underline"
                      >
                        Rules &amp; telemetry →
                      </button>
                    </div>
                  </div>

                  <div className="relative mt-8 grid items-center gap-8 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-12">
                    <div>
                      <OrbGauge
                        value={ringValue}
                        tone={ringTone}
                        label={hasTarget ? `${activeEval.targetProgressPct}% to target` : "Drawdown room remaining"}
                      >
                        <p className="text-[11px] font-medium uppercase tracking-[0.11em] text-faint">Balance</p>
                        <p className="kpi mt-1 text-[clamp(24px,6vw,34px)] font-semibold tracking-[-0.03em] text-ink tabular-nums">
                          <CountUp value={activeEval.currentBalance} format={money} />
                        </p>
                        <p className="num mt-1 text-[12px] text-muted">
                          {hasTarget
                            ? `${activeEval.targetProgressPct}% to target`
                            : hasDrawdown
                              ? `${Math.round((1 - activeEval.drawdown.budgetUsed) * 100)}% room left`
                              : ""}
                        </p>
                      </OrbGauge>
                      {hasTarget && (
                        <p className="num mt-3 text-center text-[12.5px] text-faint">
                          {activeEval.reachedTarget
                            ? "Target reached"
                            : `${formatMoney(activeEval.distanceToTarget, currency)} left`}
                        </p>
                      )}
                    </div>

                    <div className="space-y-5">
                      <div className="flex flex-wrap items-end gap-x-6 gap-y-1">
                        <div>
                          <p className="text-[11px] font-medium uppercase tracking-[0.11em] text-faint">Net P&amp;L</p>
                          <p className={cn("kpi mt-1 text-[40px] font-semibold tracking-[-0.03em] tabular-nums sm:text-[52px]", pnlClass(activeEval.tradingPnl + activeEval.priorPnl))}>
                            <CountUp value={activeEval.tradingPnl + activeEval.priorPnl} format={signedMoney} />
                          </p>
                        </div>
                        <p className="num pb-2 text-[14px] text-muted">
                          {pctReturn >= 0 ? "+" : ""}{pctReturn.toFixed(2)}%
                        </p>
                      </div>

                      <div className="ov-caps grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
                        <div className="ov-cap">
                          <p className="ov-cap-label">Room to fail</p>
                          <p
                            className={cn(
                              "ov-cap-value",
                              activeEval.health === "breached"
                                ? "text-loss"
                                : activeEval.drawdown.budgetUsed >= 0.8
                                  ? "text-gold"
                                  : "text-profit",
                            )}
                          >
                            {activeEval.challenge.maxDrawdown && activeEval.challenge.maxDrawdown > 0
                              ? `${!hideBalances && activeEval.drawdown.isEstimate ? "≤ " : ""}${money(Math.floor(activeEval.roomToFail))}`
                              : "—"}
                          </p>
                        </div>
                        <div className="ov-cap">
                          <p className="ov-cap-label">{activeEval.drawdown.floorLocked ? "Locked floor" : "Floor"}</p>
                          <p className="ov-cap-value">
                            {activeEval.challenge.maxDrawdown && activeEval.challenge.maxDrawdown > 0
                              ? money(activeEval.drawdown.threshold)
                              : "—"}
                          </p>
                        </div>
                        <div className="ov-cap">
                          <p className="ov-cap-label">Daily loss left</p>
                          <p className="ov-cap-value">
                            {activeEval.dailyLoss.configured && activeEval.dailyLoss.remaining != null
                              ? money(activeEval.dailyLoss.remaining)
                              : "—"}
                          </p>
                        </div>
                        <div className="ov-cap">
                          <p className="ov-cap-label">Win rate</p>
                          <p className="ov-cap-value">{fmtPct0(activeEval.winRate)}</p>
                        </div>
                      </div>

                      {activeEval.accountKind === "funded" && activeEval.sessionDays.configured && (
                      <div className="ov-cap !flex-row items-center justify-between gap-3 text-[13px]">
                        <span className="text-muted">Payout cycle</span>
                        <span className="num font-semibold text-ink">{activeEval.sessionDays.label}</span>
                      </div>
                    )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="lab-hero-surface flex h-full flex-col justify-between p-6 sm:p-7">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">
                          Portfolio Health
                        </h2>
                        <span className="num rounded-full border border-line-soft bg-raised px-2 py-0.5 text-[11px] text-muted">
                          {activeAccountsCount} active · {fundedCount} funded
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onTab("accounts")}
                        className="text-[12.5px] font-medium text-gold hover:underline"
                      >
                        Manage all →
                      </button>
                    </div>

                    {evaluations.length === 0 ? (
                      <div className="mt-8 rounded-[32px] border border-dashed border-line-strong p-8 text-center">
                        <p className="text-[14px] text-muted">No accounts yet</p>
                        <button
                          type="button"
                          onClick={lab.newChallenge}
                          className="mt-3 text-[13px] font-semibold text-gold hover:underline"
                        >
                          + Add firm preset
                        </button>
                      </div>
                    ) : (
                      <div className="mt-5 space-y-2.5">
                        {evaluations.slice(0, 5).map((ev) => {
                          const f = firmMetaById(ev.challenge.firmId);
                          return (
                            <button
                              key={ev.challenge.id}
                              type="button"
                              onClick={() => lab.openChallenge(ev.challenge.id)}
                              className="flex w-full items-center justify-between gap-3 ov-row border border-line bg-raised/65 px-5 py-3 text-left transition-all hover:border-line-strong hover:bg-raised"
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-3">
                                <span
                                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full border bg-surface font-mono text-[10.5px] font-bold text-ink"
                                  style={f ? { borderColor: `${f.accent}55` } : undefined}
                                >
                                  {f?.monogram ?? ev.challenge.name.slice(0, 2).toUpperCase()}
                                </span>
                                <div className="min-w-0">
                                  <p className="truncate text-[13.5px] font-semibold text-ink">
                                    {ev.challenge.name}
                                  </p>
                                  <p className="num mt-0.5 truncate text-[12px] text-faint">
                                    {formatMoney(ev.currentBalance, currency)}
                                    {ev.challenge.firmName ? ` · ${ev.challenge.firmName}` : ""}
                                  </p>
                                </div>
                              </div>
                              <div className="shrink-0 text-right">
                                <p
                                  className={cn(
                                    "num text-[13px] font-semibold",
                                    ev.health === "breached"
                                      ? "text-loss"
                                      : ev.drawdown.budgetUsed >= 0.8
                                        ? "text-gold"
                                        : "text-profit",
                                  )}
                                >
                                  {Number.isFinite(ev.roomToFail)
                                    ? `${ev.drawdown.isEstimate ? "≤ " : ""}${formatMoney(Math.floor(ev.roomToFail), currency)} left`
                                    : "Active"}
                                </p>
                                <p className={cn("num text-[11.5px]", pnlClass(ev.tradingPnl))}>
                                  {formatSignedMoney(ev.tradingPnl, currency)}
                                </p>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Prop Net + Playbook + Recent */}
            <div className="flex flex-col gap-4 lg:col-span-5">
              <button
                type="button"
                onClick={() => onTab("fees")}
                data-shape="oval" className="lab-hero-surface group flex items-center justify-between gap-4 py-5 text-left transition-colors hover:border-line-strong"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                    Prop Net
                  </p>
                  <p className={cn("kpi mt-1 text-[28px] font-semibold tracking-[-0.02em] tabular-nums", pnlClass(feeSummary.propNet))}>
                    {signedMoney(feeSummary.propNet)}
                  </p>
                  <p className="num mt-0.5 text-[12px] text-muted">
                    {feeSummary.roiMultiplier != null
                      ? `${feeSummary.roiMultiplier.toFixed(2)}× ROI · ${money(feeSummary.paidOut)} paid`
                      : `${money(feeSummary.spent)} spent · ${money(feeSummary.paidOut)} paid`}
                  </p>
                </div>
                <ArrowRightIcon className="h-4 w-4 shrink-0 text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-gold" />
              </button>

              <div className="lab-hero-surface p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                    Playbook
                  </p>
                  <button
                    type="button"
                    onClick={() => onTab("setups")}
                    className="text-[12px] font-medium text-gold hover:underline"
                  >
                    All ({setups.length}) →
                  </button>
                </div>

                {topSetups.length === 0 ? (
                  <p className="mt-3 text-[13px] text-faint">No setups defined</p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {topSetups.map((s) => (
                      <button
                        key={s.setup.id}
                        type="button"
                        onClick={() => lab.openSetup(s.setup.id)}
                        className="flex w-full items-center justify-between gap-2 rounded-full border border-line-soft bg-raised/60 px-4 py-2.5 text-left transition-colors hover:border-line-strong"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[13px] font-medium text-ink">{s.setup.name}</p>
                          <p className="num text-[11px] text-faint">
                            {plural(s.stats.trades, "trade")} · {fmtPct0(s.stats.winRate)}
                          </p>
                        </div>
                        <span className={cn("num shrink-0 text-[13px] font-semibold", pnlClass(s.stats.totalPnl))}>
                          {formatSignedMoney(s.stats.totalPnl, currency)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="lab-hero-surface p-5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                    Recent Trades
                  </p>
                  <Link href="/journal" className="text-[12px] font-medium text-gold hover:underline">
                    Journal →
                  </Link>
                </div>
                {recentTrades.length === 0 ? (
                  <p className="mt-3 text-[13px] text-faint">No trades logged</p>
                ) : (
                  <div className="mt-2.5 divide-y divide-line-soft">
                    {recentTrades.map((t) => (
                      <div key={t.id} className="flex items-center justify-between py-2 text-[12.5px]">
                        <span className="truncate text-ink">
                          {t.instrument} {t.direction ?? ""}{" "}
                          <span className="num text-faint">· {t.date}</span>
                        </span>
                        <span className={cn("num font-semibold", pnlClass(t.pnl))}>
                          {formatSignedMoney(t.pnl, currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </motion.section>

      {/* ===================================================================
          STAGE 2: Dedicated Lab Workspaces
          =================================================================== */}
      <section aria-label="Trading Lab Workspaces" className="space-y-5">
        <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
          Workspaces
        </h2>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onTab("accounts");
            }}
            className="lab-portal p-6 text-left"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-raised text-gold">
                  <FlagIcon className="h-5 w-5" />
                </span>
                <StatusPill tone="neutral">{activeAccountsCount} active</StatusPill>
              </div>
              <h3 className="mt-6 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                Accounts
              </h3>
              <p className="mt-1 text-[13px] text-muted">
                Drawdown floors, daily stops, and firm rules.
              </p>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-line-soft pt-3 text-[12.5px]">
              <span className="num text-faint">{fundedCount} funded</span>
              <span className="inline-flex items-center gap-1 font-semibold text-gold">
                Open <ArrowRightIcon className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onTab("fees");
            }}
            className="lab-portal p-6 text-left"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-raised text-profit">
                  <CheckCircleIcon className="h-5 w-5" />
                </span>
                <StatusPill tone={feeSummary.propNet >= 0 ? "profit" : "neutral"}>
                  {signedMoney(feeSummary.propNet)}
                </StatusPill>
              </div>
              <h3 className="mt-6 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                Fee Tracker
              </h3>
              <p className="mt-1 text-[13px] text-muted">
                Eval fees, resets, renewals, and payouts.
              </p>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-line-soft pt-3 text-[12.5px]">
              <span className="num text-faint">
                {feeSummary.roiMultiplier != null
                  ? `${feeSummary.roiMultiplier.toFixed(2)}× ROI`
                  : `${feeLedger.length} entries`}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-gold">
                Open <ArrowRightIcon className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onTab("setups");
            }}
            className="lab-portal p-6 text-left"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-raised text-gold">
                  <FlaskIcon className="h-5 w-5" />
                </span>
                <StatusPill tone="neutral">{plural(setups.length, "setup")}</StatusPill>
              </div>
              <h3 className="mt-6 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                Playbook
              </h3>
              <p className="mt-1 text-[13px] text-muted">
                Edge setups, checklists, and stats.
              </p>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-line-soft pt-3 text-[12.5px]">
              <span className="truncate text-faint">
                {topSetups[0] ? topSetups[0].setup.name : "No setups"}
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-gold">
                Open <ArrowRightIcon className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onTab("pass-odds");
            }}
            className="lab-portal p-6 text-left"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="grid h-11 w-11 place-items-center rounded-full border border-line-strong bg-raised text-profit">
                  <SparklesIcon className="h-5 w-5" />
                </span>
                <StatusPill tone="neutral">1,000 runs</StatusPill>
              </div>
              <h3 className="mt-6 font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
                Pass Odds
              </h3>
              <p className="mt-1 text-[13px] text-muted">
                Monte Carlo eval simulator by firm rules.
              </p>
            </div>
            <div className="mt-6 flex items-center justify-between border-t border-line-soft pt-3 text-[12.5px]">
              <span className="num text-faint">EOD · Live · Static</span>
              <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-gold">
                Open <ArrowRightIcon className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        </div>

        {/* Independent Backtesting Destination Link */}
        <div className="flex flex-wrap items-center justify-between gap-4 lab-hero-surface !rounded-[999px] px-7 py-4">
          <div className="flex items-center gap-3.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[12px] border border-line bg-raised text-gold">
              <CandlestickIcon className="h-5 w-5" />
            </span>
            <div>
              <p className="text-[14px] font-semibold text-ink">
                {resumeSession ? resumeSession.sessionName : "Backtesting"}
              </p>
              <p className="text-[12.5px] text-muted">
                {resumeSession
                  ? `Active ${ago(resumeSession.lastModified || resumeSession.createdAt)}`
                  : "Market replay"}
              </p>
            </div>
          </div>
          <Link
            href={resumeSession ? `/backtesting/session?id=${resumeSession.id}` : "/backtesting"}
            className="inline-flex items-center gap-1.5 rounded-full border border-line-strong bg-raised px-4 py-2 text-[13px] font-medium text-ink transition-[border-color,transform] hover:border-gold/50 active:scale-95"
          >
            <span>{resumeSession ? "Resume replay" : "Open Backtesting"}</span>
            <ArrowRightIcon className="h-3.5 w-3.5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
