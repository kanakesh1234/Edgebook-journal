"use client";

import { useMemo } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import type { CurrencyCode } from "@/lib/types";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { buildAccountEvaluation, type AccountEvaluation } from "@/lib/prop-rules";
import { cn } from "@/lib/utils";
import { EmptyState, pnlClass } from "@/components/ui/misc";
import {
  AlertTriangleIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  FlagIcon,
  PlusIcon,
  SlidersIcon,
} from "@/components/ui/icons";
import {
  MenuDivider,
  MenuHeading,
  Popover,
  StatusPill,
  btn,
  btnPrimary,
  plural,
} from "./lab-ui";
import { OrbGauge } from "./lab-oval";
import { OverviewEquityChart } from "./overview-equity-chart";
import {
  LAB_MODULES,
  useLabPrefs,
  type LabDensity,
  type LabModuleId,
  type LabTimeframe,
} from "./lab-prefs";
import {
  ago,
  fmtPct0,
  signedPct,
  type ChallengeInfo,
  type LabTab,
  type SetupInfo,
} from "./lab-model";
import { useLab } from "./lab-overlays";

const TIMEFRAME_OPTIONS: { id: LabTimeframe; label: string }[] = [
  { id: "1w", label: "1W" },
  { id: "1m", label: "1M" },
  { id: "all", label: "All" },
];

const MODULE_MAP = Object.fromEntries(LAB_MODULES.map((m) => [m.id, m])) as Record<
  LabModuleId,
  (typeof LAB_MODULES)[number]
>;

const HEALTH_PILL: Record<
  AccountEvaluation["health"],
  { label: string; tone: "profit" | "gold" | "loss" | "neutral" | "info" }
> = {
  healthy: { label: "Active", tone: "profit" },
  at_risk: { label: "At risk", tone: "gold" },
  paused: { label: "Paused today", tone: "gold" },
  consistency_blocked: { label: "Consistency gate", tone: "gold" },
  target_met: { label: "Target met", tone: "profit" },
  payout_ready: { label: "Payout ready", tone: "profit" },
  breached: { label: "Breached", tone: "loss" },
  passed: { label: "Passed", tone: "profit" },
  archived: { label: "Archived", tone: "neutral" },
};

export function Overview({
  setups,
  challenges,
  sessions,
  onTab,
}: {
  setups: SetupInfo[];
  challenges: ChallengeInfo[];
  sessions: BacktestSessionSummary[];
  showEmpty?: boolean;
  onTab: (tab: LabTab) => void;
}) {
  const lab = useLab();
  const reduce = useReducedMotion();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const setPrimaryChallenge = useApp((s) => s.setPrimaryChallenge);
  const hideBalances = useUi((s) => s.hideBalances);

  const feeLedger = useMemo(() => settings.feeLedger ?? [], [settings.feeLedger]);
  const currency = settings.currency;
  const primaryId = settings.primaryChallengeId ?? null;

  const {
    prefs,
    setTimeframe,
    setDensity,
    toggleModule,
    moveModule,
    resetPrefs,
    isCustomized,
  } = useLabPrefs();

  const { timeframe, density, moduleOrder, hiddenModules } = prefs;
  const hiddenSet = useMemo(() => new Set(hiddenModules), [hiddenModules]);
  const isVisible = (id: LabModuleId) => !hiddenSet.has(id);

  const evaluations = useMemo(
    () => challenges.map((ci) => ({ info: ci, ev: buildAccountEvaluation(ci.challenge, entries, feeLedger) })),
    [challenges, entries, feeLedger],
  );

  const activeAccounts = useMemo(
    () => evaluations.filter((x) => x.ev.accountStatus !== "archived" && x.ev.accountStatus !== "passed"),
    [evaluations],
  );

  const focusPair = useMemo(() => {
    if (primaryId) {
      const found = evaluations.find((x) => x.info.challenge.id === primaryId);
      if (found) return found;
    }
    return activeAccounts[0] ?? evaluations[0] ?? null;
  }, [evaluations, activeAccounts, primaryId]);

  const atRisk = useMemo(
    () => activeAccounts.filter((x) => x.ev.health === "at_risk" || x.ev.health === "paused" || x.ev.health === "breached"),
    [activeAccounts],
  );

  const propSummary = useMemo(() => {
    let spent = 0;
    let paidOut = 0;
    for (const f of feeLedger) {
      if (f.kind === "payout") paidOut += f.amount;
      else spent += f.amount;
    }
    const fundedCount = activeAccounts.filter((a) => a.ev.accountKind === "funded").length;
    return { spent, paidOut, net: paidOut - spent, fundedCount };
  }, [feeLedger, activeAccounts]);

  const recentSession = useMemo(() => {
    if (sessions.length === 0) return null;
    return [...sessions].sort((a, b) => (b.lastModified || b.createdAt) - (a.lastModified || a.createdAt))[0] ?? null;
  }, [sessions]);

  const focusTrades = useMemo(() => {
    if (!focusPair) return entries;
    return focusPair.info.progress.tradesList;
  }, [focusPair, entries]);

  const recentTrades = useMemo(
    () =>
      [...focusTrades]
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
        .slice(0, density === "compact" ? 3 : 4),
    [focusTrades, density],
  );

  const topSetups = useMemo(() => setups.slice(0, density === "compact" ? 2 : 3), [setups, density]);

  if (!focusPair) {
    return (
      <div className="lab-hero-surface p-8 sm:p-12">
        <EmptyState
          className="py-8"
          icon={<FlagIcon className="h-7 w-7" />}
          title="Add your first prop account"
          body="Track live drawdown floors, daily loss caps, fee ROI, and pass probabilities from one calm workspace."
          action={
            <button type="button" className={btnPrimary} onClick={lab.newChallenge}>
              <PlusIcon className="h-4 w-4" />
              New account
            </button>
          }
        />
      </div>
    );
  }

  const primaryOrder = moduleOrder.filter(
    (id): id is "health" | "equity" => (id === "health" || id === "equity") && isVisible(id),
  );
  const secondaryOrder = moduleOrder.filter(
    (id): id is "propNet" | "playbook" | "recentTrades" =>
      (id === "propNet" || id === "playbook" || id === "recentTrades") && isVisible(id),
  );
  const showAlerts = isVisible("alerts") && atRisk.length > 0;
  const showBacktesting = isVisible("backtesting") && recentSession !== null;
  const nothingVisible =
    primaryOrder.length === 0 && secondaryOrder.length === 0 && !showAlerts && !showBacktesting;

  const stackGap = density === "compact" ? "space-y-3.5" : "space-y-5";
  const gridGap = density === "compact" ? "gap-3.5" : "gap-5";

  return (
    <div className={stackGap}>
      {/* Workspace Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Inline Account Switcher */}
          {activeAccounts.length > 0 && (
            <Popover
              align="left"
              width={284}
              trigger={({ open, toggle }) => (
                <button
                  type="button"
                  onClick={toggle}
                  aria-haspopup="menu"
                  aria-expanded={open}
                  className={cn(
                    "inline-flex h-10 items-center gap-2.5 rounded-full border bg-surface/90 pl-3.5 pr-3 text-[13.5px] font-semibold text-ink transition-colors hover:border-line-strong",
                    open ? "border-gold/55" : "border-line",
                  )}
                >
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full",
                      focusPair.ev.health === "breached"
                        ? "bg-loss"
                        : focusPair.ev.health === "at_risk" || focusPair.ev.health === "paused"
                          ? "bg-gold-strong"
                          : "bg-profit",
                    )}
                  />
                  <span className="max-w-[160px] truncate">{focusPair.info.challenge.name}</span>
                  <span className="text-[12px] font-medium text-faint tabular">
                    {formatMoney(focusPair.ev.currentBalance, currency, { masked: hideBalances })}
                  </span>
                  <ChevronDownIcon className={cn("h-3.5 w-3.5 text-faint transition-transform", open && "rotate-180")} />
                </button>
              )}
            >
              {(close) => (
                <>
                  <MenuHeading>Switch active account</MenuHeading>
                  <div className="max-h-64 overflow-y-auto">
                    {activeAccounts.map(({ info, ev }) => {
                      const selected = info.challenge.id === focusPair.info.challenge.id;
                      return (
                        <button
                          key={info.challenge.id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={selected}
                          onClick={() => {
                            void setPrimaryChallenge(info.challenge.id);
                            close();
                          }}
                          className={cn(
                            "flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left text-[13.5px] transition-colors",
                            selected ? "bg-gold/[0.12] text-ink" : "text-ink hover:bg-ink/[0.06]",
                          )}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span className="grid h-4 w-4 shrink-0 place-items-center">
                              {selected && <CheckIcon className="h-3.5 w-3.5 text-gold" />}
                            </span>
                            <span className="min-w-0">
                              <span className="block truncate font-medium">{info.challenge.name}</span>
                              <span className="block truncate text-[11.5px] text-faint">
                                {info.challenge.firmName ?? HEALTH_PILL[ev.health].label}
                              </span>
                            </span>
                          </span>
                          <span className="shrink-0 text-[12.5px] font-semibold tabular text-muted">
                            {formatMoney(ev.currentBalance, currency, { masked: hideBalances })}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </Popover>
          )}

          {/* Timeframe Segmented Pill */}
          <div role="radiogroup" aria-label="Equity timeframe" className="ap-seg">
            {TIMEFRAME_OPTIONS.map((opt) => {
              const active = timeframe === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setTimeframe(opt.id)}
                  className={cn(
                    "relative isolate !h-8 !min-w-[2.5rem] !px-3.5 !text-[13px]",
                    active ? "text-on-gold" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="lab-tf-pill"
                      className="ap-thumb"
                      transition={
                        reduce
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 460, damping: 36 }
                      }
                    />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Customize Popover */}
          <Popover
            align="left"
            width={320}
            trigger={({ open, toggle }) => (
              <button
                type="button"
                onClick={toggle}
                aria-haspopup="menu"
                aria-expanded={open}
                className={cn(
                  "relative inline-flex h-10 items-center gap-2 rounded-full border bg-surface/90 px-3.5 text-[13.5px] font-medium transition-colors hover:text-ink",
                  open || isCustomized
                    ? "border-gold/50 text-gold-deep dark:text-gold"
                    : "border-line text-muted hover:border-line-strong",
                )}
              >
                <SlidersIcon className="h-4 w-4" />
                <span>Customize</span>
                {isCustomized && (
                  <span className="h-2 w-2 rounded-full bg-gold-strong" aria-hidden />
                )}
              </button>
            )}
          >
            {(close) => (
              <div className="p-1">
                <div className="flex items-center justify-between px-2 pb-2 pt-1">
                  <span className="text-[12px] font-semibold text-faint">Layout density</span>
                  <div className="inline-flex rounded-full bg-ink/[0.06] p-0.5">
                    {(["comfortable", "compact"] as LabDensity[]).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDensity(d)}
                        className={cn(
                          "rounded-full px-2.5 py-1 text-[11.5px] font-semibold capitalize transition-colors",
                          density === d
                            ? "bg-gold-strong text-on-gold"
                            : "text-muted hover:text-ink",
                        )}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>

                <MenuDivider />
                <MenuHeading>Overview modules</MenuHeading>

                <div className="space-y-0.5 px-0.5">
                  {moduleOrder.map((id, idx) => {
                    const meta = MODULE_MAP[id];
                    const visible = isVisible(id);
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between gap-2 rounded-[10px] px-2 py-1.5 hover:bg-ink/[0.05]"
                      >
                        <button
                          type="button"
                          onClick={() => toggleModule(id)}
                          className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                        >
                          <span
                            className={cn(
                              "grid h-4 w-4 shrink-0 place-items-center rounded-[5px] border transition-colors",
                              visible
                                ? "border-gold-strong bg-gold-strong text-on-gold"
                                : "border-line-strong bg-transparent",
                            )}
                          >
                            {visible && <CheckIcon className="h-3 w-3" />}
                          </span>
                          <span className={cn("truncate text-[13px] font-medium", visible ? "text-ink" : "text-faint")}>
                            {meta.label}
                          </span>
                        </button>

                        <div className="flex shrink-0 items-center gap-0.5">
                          <button
                            type="button"
                            aria-label={`Move ${meta.label} up`}
                            disabled={idx === 0}
                            onClick={() => moveModule(id, -1)}
                            className="grid h-6 w-6 place-items-center rounded-full text-[11px] text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink disabled:opacity-30"
                          >
                            ↑
                          </button>
                          <button
                            type="button"
                            aria-label={`Move ${meta.label} down`}
                            disabled={idx === moduleOrder.length - 1}
                            onClick={() => moveModule(id, 1)}
                            className="grid h-6 w-6 place-items-center rounded-full text-[11px] text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink disabled:opacity-30"
                          >
                            ↓
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {isCustomized && (
                  <>
                    <MenuDivider />
                    <button
                      type="button"
                      onClick={() => {
                        resetPrefs();
                        close();
                      }}
                      className="flex h-8 w-full items-center justify-center rounded-full text-[12.5px] font-semibold text-gold-deep transition-colors hover:bg-gold/10 dark:text-gold"
                    >
                      Reset to defaults
                    </button>
                  </>
                )}
              </div>
            )}
          </Popover>
        </div>

        {/* Quick Actions */}
        <div className="flex items-center gap-2">
          <button type="button" className={cn(btn, "h-9 px-3.5 text-[13px]")} onClick={() => lab.newSetup()}>
            <PlusIcon className="h-3.5 w-3.5" />
            New setup
          </button>
          <button type="button" className={cn(btnPrimary, "h-9 px-3.5 text-[13px]")} onClick={lab.newChallenge}>
            <PlusIcon className="h-3.5 w-3.5" />
            New account
          </button>
        </div>
      </div>

      {/* Empty Layout Recovery */}
      {nothingVisible && (
        <div className="lab-hero-surface p-10 text-center">
          <p className="text-[15px] font-semibold text-ink">All Overview modules are hidden</p>
          <p className="mt-1 text-[13px] text-muted">Restore the default layout to bring your trading command canvas back.</p>
          <button type="button" className={cn(btnPrimary, "mt-4")} onClick={resetPrefs}>
            Reset layout
          </button>
        </div>
      )}

      {/* Compact At-Risk Alert Strip */}
      {showAlerts && (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-gold/30 bg-gold/[0.07] px-4 py-2.5 sm:rounded-full">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-gold-deep dark:text-gold">
              <AlertTriangleIcon className="h-3.5 w-3.5" />
              Needs attention
            </span>
            <span className="hidden h-3.5 w-px bg-line-strong sm:block" aria-hidden />
            <div className="flex flex-wrap items-center gap-2">
              {atRisk.slice(0, 3).map(({ info, ev }) => {
                const reason =
                  ev.health === "breached"
                    ? "Breached"
                    : ev.challenge.maxDrawdown && ev.challenge.maxDrawdown > 0
                      ? `${Math.round(ev.drawdown.budgetUsed * 100)}% max loss used (${formatMoney(Math.max(0, Math.floor(ev.roomToFail)), currency, { decimals: 0, masked: hideBalances })} left)`
                      : "Near limit";
                return (
                  <button
                    key={info.challenge.id}
                    type="button"
                    onClick={() => lab.openChallenge(info.challenge.id)}
                    className="inline-flex items-center gap-2 rounded-full border border-line bg-surface/90 px-3 py-1 text-[12.5px] font-medium text-ink transition-colors hover:border-gold/45"
                  >
                    <span className="font-semibold">{info.challenge.name}</span>
                    <span className="text-muted tabular">{reason}</span>
                    <ArrowRightIcon className="h-3 w-3 text-faint" />
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onTab("accounts")}
            className="inline-flex items-center gap-1 text-[12px] font-semibold text-gold-deep hover:underline dark:text-gold"
          >
            All accounts
            <ArrowRightIcon className="h-3 w-3" />
          </button>
        </section>
      )}

      {/* Primary Row — Account Health + Equity Curve */}
      {primaryOrder.length > 0 && (
        <div className={cn("grid grid-cols-1 lg:grid-cols-12", gridGap)}>
          {primaryOrder.map((id) => {
            if (id === "health") {
              const spanClass = primaryOrder.length === 1 ? "lg:col-span-12" : "lg:col-span-7";
              return (
                <div key="health" className={spanClass}>
                  <AccountHealthHero
                    info={focusPair.info}
                    ev={focusPair.ev}
                    currency={currency}
                    density={density}
                    masked={hideBalances}
                  />
                </div>
              );
            }
            const spanClass = primaryOrder.length === 1 ? "lg:col-span-12" : "lg:col-span-5";
            return (
              <div key="equity" className={spanClass}>
                <OverviewEquityChart
                  accountName={focusPair.info.challenge.name}
                  startBalance={focusPair.ev.startingBalance}
                  priorPnl={focusPair.ev.priorPnl}
                  trades={focusTrades}
                  currency={currency}
                  timeframe={timeframe}
                  density={density}
                />
              </div>
            );
          })}
        </div>
      )}

      {/* Secondary Row — Prop Net, Playbook, Recent Trades */}
      {secondaryOrder.length > 0 && (
        <div
          className={cn(
            "grid grid-cols-1",
            secondaryOrder.length === 3
              ? "md:grid-cols-3"
              : secondaryOrder.length === 2
                ? "md:grid-cols-2"
                : "md:grid-cols-1",
            gridGap,
          )}
        >
          {secondaryOrder.map((id) => {
            if (id === "propNet") {
              return (
                <button
                  key="propNet"
                  type="button"
                  onClick={() => onTab("fees")}
                  className={cn(
                    "lab-hero-surface group flex h-full flex-col justify-between text-left transition-colors hover:border-gold/40",
                    density === "compact" ? "p-4 sm:p-5" : "p-5 sm:p-6",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                      Prop net
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-gold-deep dark:text-gold">
                      Fee Tracker
                      <ArrowRightIcon className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>

                  <div className="mt-3">
                    <p
                      className={cn(
                        "text-[30px] font-semibold tracking-[-0.03em] tabular",
                        propSummary.net !== 0 ? pnlClass(propSummary.net) : "text-ink",
                      )}
                    >
                      {propSummary.net === 0
                        ? formatMoney(0, currency, { decimals: 0, masked: hideBalances })
                        : formatSignedMoney(propSummary.net, currency, { masked: hideBalances })}
                    </p>
                    <p className="mt-1.5 text-[12.5px] text-muted tabular">
                      {formatMoney(propSummary.spent, currency, { decimals: 0, masked: hideBalances })} spent · {formatMoney(propSummary.paidOut, currency, { decimals: 0, masked: hideBalances })} paid out
                    </p>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-line-soft pt-3 text-[12px] text-faint tabular">
                    <span>{plural(feeLedger.length, "entry", "entries")}</span>
                    <span>{propSummary.fundedCount > 0 ? `${propSummary.fundedCount} funded` : "All firms"}</span>
                  </div>
                </button>
              );
            }

            if (id === "playbook") {
              return (
                <section
                  key="playbook"
                  className={cn(
                    "lab-hero-surface flex h-full flex-col justify-between",
                    density === "compact" ? "p-4 sm:p-5" : "p-5 sm:p-6",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                      Playbook
                    </span>
                    <button
                      type="button"
                      onClick={() => onTab("setups")}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-gold-deep hover:underline dark:text-gold"
                    >
                      All ({setups.length})
                      <ArrowRightIcon className="h-3 w-3" />
                    </button>
                  </div>

                  {topSetups.length === 0 ? (
                    <div className="mt-4 flex flex-1 flex-col items-start justify-center">
                      <p className="text-[13.5px] text-muted">No setups defined yet.</p>
                      <button
                        type="button"
                        onClick={() => lab.newSetup()}
                        className="mt-2 inline-flex items-center gap-1 text-[12.5px] font-semibold text-gold-deep hover:underline dark:text-gold"
                      >
                        <PlusIcon className="h-3.5 w-3.5" />
                        Create first setup
                      </button>
                    </div>
                  ) : (
                    <div className="mt-3 flex-1 space-y-2">
                      {topSetups.map((info) => (
                        <button
                          key={info.setup.id}
                          type="button"
                          onClick={() => lab.openSetup(info.setup.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-line-soft bg-raised/70 px-3.5 py-2.5 text-left transition-colors hover:border-gold/40"
                        >
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-ink">
                              {info.setup.name}
                            </p>
                            <p className="text-[11.5px] text-faint tabular">
                              {plural(info.stats.trades, "trade")} · {fmtPct0(info.stats.winRate)}
                            </p>
                          </div>
                          <span
                            className={cn(
                              "shrink-0 text-[13.5px] font-semibold tabular",
                              info.stats.trades > 0 ? pnlClass(info.stats.totalPnl) : "text-muted",
                            )}
                          >
                            {info.stats.trades > 0 ? formatSignedMoney(info.stats.totalPnl, currency, { masked: hideBalances }) : "—"}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </section>
              );
            }

            return (
              <section
                key="recentTrades"
                className={cn(
                  "lab-hero-surface flex h-full flex-col justify-between",
                  density === "compact" ? "p-4 sm:p-5" : "p-5 sm:p-6",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                    Recent trades
                  </span>
                  <Link
                    href="/journal"
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-gold-deep hover:underline dark:text-gold"
                  >
                    Journal
                    <ArrowRightIcon className="h-3 w-3" />
                  </Link>
                </div>

                {recentTrades.length === 0 ? (
                  <p className="mt-4 flex-1 text-[13.5px] text-muted">
                    No trades logged on {focusPair.info.challenge.name} yet.
                  </p>
                ) : (
                  <div className="mt-3 flex-1 divide-y divide-line-soft">
                    {recentTrades.map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-3 py-2 text-[13px]">
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="font-semibold text-ink">{t.instrument || "Trade"}</span>
                          {t.direction && <span className="text-muted capitalize">{t.direction}</span>}
                          <span className="truncate text-[11.5px] text-faint tabular">{t.date}</span>
                        </div>
                        <span className={cn("shrink-0 font-semibold tabular", pnlClass(t.pnl))}>
                          {formatSignedMoney(t.pnl, currency, { masked: hideBalances })}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}

      {/* Compact Backtesting Quick-Resume Pill */}
      {showBacktesting && recentSession && (
        <Link
          href={`/backtesting/${recentSession.id}`}
          className="lb-continue group flex items-center justify-between gap-4"
        >
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-gold/25 bg-gold/[0.1] text-gold">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className="h-4.5 w-4.5" aria-hidden>
                <path d="M7 5v14M17 5v14M12 8v11" />
                <rect x="5" y="8" width="4" height="6" rx="1" />
                <rect x="15" y="10" width="4" height="6" rx="1" />
              </svg>
            </span>
            <div className="min-w-0">
              <p className="truncate text-[14px] font-semibold text-ink">
                {recentSession.sessionName || recentSession.instruments.join(", ")}
              </p>
              <p className="text-[12px] text-faint">
                Backtesting replay · Active {ago(recentSession.lastModified || recentSession.createdAt)}
              </p>
            </div>
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-raised px-3.5 py-1.5 text-[12.5px] font-medium text-ink transition-colors group-hover:border-gold/45">
            Resume replay
            <ArrowRightIcon className="h-3.5 w-3.5 text-gold transition-transform group-hover:translate-x-0.5" />
          </span>
        </Link>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Account Health Hero — crisp ring + readable 2×2 stat grid          */
/* ------------------------------------------------------------------ */

function AccountHealthHero({
  info,
  ev,
  currency,
  density,
  masked,
}: {
  info: ChallengeInfo;
  ev: AccountEvaluation;
  currency: CurrencyCode;
  density: LabDensity;
  masked: boolean;
}) {
  const lab = useLab();
  const c = info.challenge;
  const p = info.progress;
  const hp = HEALTH_PILL[ev.health];
  const totalPnl = ev.tradingPnl + ev.priorPnl;
  const returnPct = ev.startingBalance > 0 ? (totalPnl / ev.startingBalance) * 100 : 0;
  const hasTarget = ev.accountKind === "evaluation" && (ev.profitTargetAmount ?? 0) > 0;
  const ringValue = hasTarget ? ev.targetProgress : Math.max(0, 1 - ev.drawdown.budgetUsed);
  const ringTone = ev.health === "breached" ? "loss" : ev.reachedTarget || ev.accountKind === "funded" ? "profit" : undefined;

  const ddSub =
    c.drawdownMode === "dynamic"
      ? c.trailingBasis === "eod"
        ? "EOD trailing"
        : "Intraday trailing"
      : "Static";

  return (
    <section
      className={cn(
        "lab-hero-surface relative flex h-full flex-col justify-between overflow-hidden",
        density === "compact" ? "p-5" : "p-6 sm:p-7",
      )}
    >
      {/* Top row: status + firm + Rules & telemetry link */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill tone={hp.tone}>{hp.label}</StatusPill>
          {c.firmName || c.planName ? (
            <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-raised/80 px-2.5 text-[11.5px] font-medium text-muted">
              {[c.firmName, c.planName].filter(Boolean).join(" · ")}
            </span>
          ) : (
            <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-raised/80 px-2.5 text-[11.5px] font-medium text-muted">
              {ev.accountKind === "funded" ? "Funded" : ev.accountKind === "personal" ? "Personal" : "Evaluation"}
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => lab.openChallenge(c.id)}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-semibold text-gold-deep transition-colors hover:bg-gold/10 dark:text-gold"
        >
          Rules &amp; telemetry
          <ArrowRightIcon className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Main content: balanced Orb on left + Net P&L and 2×2 stat pills on right */}
      <div
        className={cn(
          "mt-5 grid flex-1 grid-cols-1 items-center gap-6 sm:grid-cols-[200px_minmax(0,1fr)] xl:grid-cols-[216px_minmax(0,1fr)]",
          density === "compact" && "mt-4 gap-5",
        )}
      >
        {/* Balance Ring */}
        <div className="flex flex-col items-center">
          <OrbGauge
            value={ringValue}
            tone={ringTone}
            label={`${c.name} progress`}
            className="w-[196px] sm:w-[200px] xl:w-[216px]"
          >
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-faint">
              Balance
            </span>
            <span className="mt-1 text-[24px] font-semibold tracking-[-0.03em] text-ink tabular sm:text-[26px]">
              {formatMoney(ev.currentBalance, currency, { masked })}
            </span>
            <span className="mt-1 text-[12px] font-medium text-muted tabular">
              {hasTarget
                ? `${ev.targetProgressPct}% to target`
                : `${Math.round(ev.drawdown.budgetUsed * 100)}% DD used`}
            </span>
          </OrbGauge>
          {hasTarget && p.distanceToTarget > 0 && (
            <p className="mt-2.5 text-[12px] font-medium text-faint tabular">
              {formatMoney(p.distanceToTarget, currency, { masked })} left to target
            </p>
          )}
        </div>

        {/* Right side: Net P&L + spacious 2×2 stat grid */}
        <div className="min-w-0">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Net P&amp;L</p>
          <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
            <span
              className={cn(
                "text-[34px] font-semibold leading-none tracking-[-0.035em] tabular sm:text-[40px]",
                totalPnl !== 0 ? pnlClass(totalPnl) : "text-ink",
              )}
            >
              {totalPnl === 0
                ? formatMoney(0, currency, { decimals: 0, masked })
                : formatSignedMoney(totalPnl, currency, { masked })}
            </span>
            <span className="inline-flex h-6 items-center rounded-full border border-line bg-raised px-2.5 text-[12px] font-semibold text-muted tabular">
              {signedPct(returnPct)}%
            </span>
          </div>

          <div className={cn("mt-5 grid grid-cols-2", density === "compact" ? "gap-2" : "gap-2.5")}>
            <StatTile
              label="Room to fail"
              value={
                c.maxDrawdown && c.maxDrawdown > 0
                  ? ev.health === "breached"
                    ? "Breached"
                    : `${ev.drawdown.isEstimate ? "≤ " : ""}${formatMoney(Math.floor(ev.roomToFail), currency, { decimals: 0, masked })}`
                  : "—"
              }
              sub={c.maxDrawdown && c.maxDrawdown > 0 ? ddSub : "No max loss"}
              tone={ev.health === "breached" ? "loss" : undefined}
              compact={density === "compact"}
            />
            <StatTile
              label="Drawdown floor"
              value={c.maxDrawdown && c.maxDrawdown > 0 ? formatMoney(p.drawdownThreshold, currency, { decimals: 0, masked }) : "—"}
              sub={c.maxDrawdown && c.maxDrawdown > 0 ? `Max DD ${formatMoney(c.maxDrawdown, currency, { decimals: 0, masked })}` : undefined}
              compact={density === "compact"}
            />
            <StatTile
              label="Daily loss left"
              value={
                ev.dailyLoss.configured
                  ? ev.dailyLoss.status === "breached"
                    ? "Breached"
                    : ev.dailyLoss.status === "paused"
                      ? "Paused"
                      : formatMoney(ev.dailyLoss.remaining ?? 0, currency, { decimals: 0, masked })
                  : "—"
              }
              sub={
                ev.dailyLoss.configured
                  ? `${ev.dailyLoss.mode} · limit ${formatMoney(c.dailyLossLimit ?? 0, currency, { decimals: 0, masked })}`
                  : "No daily cap"
              }
              tone={ev.dailyLoss.status === "breached" ? "loss" : undefined}
              compact={density === "compact"}
            />
            <StatTile
              label="Win rate"
              value={fmtPct0(p.winRate)}
              sub={plural(p.trades, "trade")}
              compact={density === "compact"}
            />
          </div>
        </div>
      </div>
    </section>
  );
}

function StatTile({
  label,
  value,
  sub,
  tone,
  compact,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "loss" | "profit";
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-[18px] border border-line-soft bg-raised/75 transition-colors hover:border-line-strong",
        compact ? "px-3.5 py-2.5" : "px-4 py-3",
      )}
    >
      <p className="truncate text-[11.5px] font-medium text-faint">{label}</p>
      <p
        className={cn(
          "mt-0.5 truncate text-[16px] font-semibold tracking-[-0.015em] tabular sm:text-[17px]",
          tone === "loss" ? "text-loss" : tone === "profit" ? "text-profit" : "text-ink",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 truncate text-[11px] text-faint tabular">{sub}</p>}
    </div>
  );
}
