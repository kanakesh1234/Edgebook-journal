"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import type { FeeEntryKind } from "@/lib/types";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { buildAccountEvaluation, sortAccountsByProximity, type AccountEvaluation } from "@/lib/prop-rules";
import { cn } from "@/lib/utils";
import { EmptyState, pnlClass } from "@/components/ui/misc";
import {
  CheckCircleIcon,
  CheckIcon,
  FlagIcon,
  PencilIcon,
  PlusIcon,
  StarIcon,
  TrashIcon,
} from "@/components/ui/icons";
import {
  CardMotion,
  KebabMenu,
  Progress,
  ResultsLine,
  SearchField,
  StatusPill,
  btn,
  btnPrimary,
  plural,
  type KebabItem,
} from "./lab-ui";
import { matchesQuery, type ChallengeInfo } from "./lab-model";
import { useLab } from "./lab-overlays";
import { FirmBadge } from "@/components/ui/firm-badge";

export type AccountListFilter = "all" | "funded" | "eval" | "at_risk" | "breached" | "archived";
export type AccountListSort = "proximity" | "newest" | "balance" | "pnl";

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

const SORT_OPTIONS: { id: AccountListSort; label: string }[] = [
  { id: "proximity", label: "Closest to fail" },
  { id: "newest", label: "Newest" },
  { id: "balance", label: "Balance" },
  { id: "pnl", label: "P&L" },
];

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

export function AccountsView({
  infos,
  query,
  onQueryChange,
  searchRef,
  onClear,
  onLogFee,
}: {
  infos: ChallengeInfo[];
  query: string;
  onQueryChange?: (v: string) => void;
  searchRef?: RefObject<HTMLInputElement | null>;
  onClear: () => void;
  onLogFee: (kind: FeeEntryKind, challengeId: string) => void;
}) {
  const fallbackSearchRef = useRef<HTMLInputElement>(null);
  const resolvedSearchRef = searchRef ?? fallbackSearchRef;
  const lab = useLab();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const challenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);
  const feeLedger = useMemo(() => settings.feeLedger ?? [], [settings.feeLedger]);
  const primaryId = settings.primaryChallengeId ?? null;
  const currency = settings.currency;

  const reduce = useReducedMotion();
  const [filter, setFilter] = useState<AccountListFilter>("all");
  const [sort, setSort] = useState<AccountListSort>("proximity");
  const [sortOpen, setSortOpen] = useState(false);
  const sortRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!sortOpen) return;
    const onDown = (e: MouseEvent) => {
      if (sortRef.current && !sortRef.current.contains(e.target as Node)) setSortOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSortOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [sortOpen]);

  const evaluations = useMemo(
    () =>
      sortAccountsByProximity(
        challenges.map((c) => buildAccountEvaluation(c, entries, feeLedger)),
      ),
    [challenges, entries, feeLedger],
  );

  const counts = useMemo(() => {
    const active = evaluations.filter(
      (e) => e.accountStatus !== "archived" && e.accountStatus !== "passed",
    );
    return {
      all: active.length,
      funded: active.filter((e) => e.accountKind === "funded").length,
      eval: active.filter((e) => e.accountKind === "evaluation").length,
      at_risk: active.filter((e) => e.health === "at_risk" || e.health === "paused").length,
      breached: evaluations.filter((e) => e.health === "breached").length,
      archived: evaluations.filter(
        (e) => e.accountStatus === "archived" || e.accountStatus === "passed",
      ).length,
    };
  }, [evaluations]);

  const filtered = useMemo(() => {
    const list = evaluations.filter((ev) => {
      const inactive = ev.accountStatus === "archived" || ev.accountStatus === "passed";
      if (filter === "all" && inactive) return false;
      if (filter === "funded" && (inactive || ev.accountKind !== "funded")) return false;
      if (filter === "eval" && (inactive || ev.accountKind !== "evaluation")) return false;
      if (filter === "at_risk" && ev.health !== "at_risk" && ev.health !== "paused") return false;
      if (filter === "breached" && ev.health !== "breached") return false;
      if (filter === "archived" && !inactive) return false;
      return matchesQuery(
        [
          ev.challenge.name,
          ev.challenge.firmName,
          ev.challenge.planName,
          ev.challenge.accountNumber,
          ev.challenge.notes,
        ],
        query,
      );
    });

    if (sort === "newest") return [...list].sort((a, b) => b.challenge.createdAt - a.challenge.createdAt);
    if (sort === "balance") return [...list].sort((a, b) => b.currentBalance - a.currentBalance);
    if (sort === "pnl") return [...list].sort((a, b) => b.tradingPnl - a.tradingPnl);
    return list; // proximity
  }, [evaluations, filter, query, sort]);

  if (infos.length === 0) {
    return (
      <EmptyState
        className="py-14"
        icon={<FlagIcon className="h-7 w-7" />}
        title="No accounts yet"
        body="Create a prop firm evaluation, funded account, or personal trading account — choose from 22 verified firm presets or configure custom rules."
        action={
          <button type="button" className={btnPrimary} onClick={lab.newChallenge}>
            <PlusIcon className="h-4 w-4" />
            New account
          </button>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-[26px] font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Accounts
          </h2>
          <p className="mt-1 text-[14px] text-muted">
            {counts.all} active · {counts.funded} funded · {counts.eval} in evaluation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onQueryChange && (
            <div className="w-full sm:w-56">
              <SearchField
                inputRef={resolvedSearchRef}
                pill
                value={query}
                onChange={onQueryChange}
                placeholder="Search accounts or firms"
              />
            </div>
          )}
          {/* Apple-style Pill Sort Dropdown */}
          <div ref={sortRef} className="relative">
            <motion.button
              type="button"
              aria-haspopup="listbox"
              aria-expanded={sortOpen}
              whileTap={reduce ? undefined : { scale: 0.96 }}
              onClick={() => setSortOpen((v) => !v)}
              className={cn(
                "inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13px] font-medium transition-colors",
                sortOpen
                  ? "border-gold/55 bg-gold/[0.1] text-ink"
                  : "border-line bg-surface text-ink/90 hover:border-line-strong hover:bg-raised",
              )}
            >
              <span className="text-muted">Sort</span>
              <span>{SORT_OPTIONS.find((o) => o.id === sort)?.label}</span>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className={cn("h-3.5 w-3.5 text-faint transition-transform duration-200", sortOpen && "rotate-180")}
                aria-hidden
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </motion.button>

            <AnimatePresence>
              {sortOpen && (
                <motion.div
                  role="listbox"
                  aria-label="Sort accounts"
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
                  animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.18, ease: EASE_IOS }}
                  className="absolute right-0 top-[calc(100%+6px)] z-30 min-w-[196px] overflow-hidden rounded-[20px] border border-line bg-overlay/95 p-1.5 shadow-[var(--shadow-overlay)] backdrop-blur-xl"
                >
                  {SORT_OPTIONS.map((opt) => {
                    const active = sort === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => {
                          setSort(opt.id);
                          setSortOpen(false);
                        }}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 rounded-[14px] px-3 py-2 text-left text-[13px] font-medium transition-colors",
                          active
                            ? "bg-gold/[0.14] text-gold-deep dark:text-gold"
                            : "text-ink/85 hover:bg-ink/[0.06] hover:text-ink",
                        )}
                      >
                        <span>{opt.label}</span>
                        {active && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-gold" />}
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          <button type="button" onClick={lab.newChallenge} className={cn(btnPrimary, "h-9 rounded-full px-4")}>
            <PlusIcon className="h-4 w-4" />
            New account
          </button>
        </div>
      </div>

      {/* Filter pills */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Account status filters">
        {(
          [
            { id: "all", label: "All", count: counts.all },
            { id: "funded", label: "Funded", count: counts.funded },
            { id: "eval", label: "Eval", count: counts.eval },
            { id: "at_risk", label: "At risk", count: counts.at_risk },
            { id: "breached", label: "Breached", count: counts.breached },
            { id: "archived", label: "Archived", count: counts.archived },
          ] as { id: AccountListFilter; label: string; count: number }[]
        ).map((f) => {
          const active = filter === f.id;
          return (
            <motion.button
              key={f.id}
              type="button"
              role="tab"
              aria-selected={active}
              whileTap={reduce ? undefined : { scale: 0.96 }}
              onClick={() => setFilter(f.id)}
              className={cn(
                "relative isolate inline-flex h-8 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
                active
                  ? "border-gold-strong text-on-gold"
                  : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              {active && (
                <motion.span
                  layoutId="acct-filter-pill"
                  className="absolute inset-0 -z-10 rounded-full bg-gold-strong shadow-[0_1px_2px_rgb(0_0_0/0.12)]"
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }}
                />
              )}
              <span>{f.label}</span>
              <span className={cn("num text-[11px]", active ? "text-on-gold/80" : "text-faint")}>{f.count}</span>
            </motion.button>
          );
        })}
      </div>

      <ResultsLine>
        {query.trim()
          ? `${plural(filtered.length, "result")} for “${query.trim()}”`
          : plural(filtered.length, "account")}
      </ResultsLine>

      {filtered.length === 0 ? (
        <EmptyState
          className="py-12"
          icon={<FlagIcon className="h-7 w-7" />}
          title="No accounts match"
          body="Try another status filter or clear your search."
          action={
            <button
              type="button"
              className={btn}
              onClick={() => {
                setFilter("all");
                onClear();
              }}
            >
              Show all active accounts
            </button>
          }
        />
      ) : (
        <div className="lb-grid">
          <AnimatePresence initial={false} mode="popLayout">
            {filtered.map((ev, i) => (
              <CardMotion key={ev.challenge.id} index={i}>
                <AccountCard
                  ev={ev}
                  isPrimary={primaryId === ev.challenge.id}
                  currency={currency}
                  onLogFee={onLogFee}
                />
              </CardMotion>
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function AccountCard({
  ev,
  isPrimary,
  currency,
  onLogFee,
}: {
  ev: AccountEvaluation;
  isPrimary: boolean;
  currency: Parameters<typeof formatMoney>[1];
  onLogFee: (kind: FeeEntryKind, challengeId: string) => void;
}) {
  const lab = useLab();
  const hideBalances = useUi((s) => s.hideBalances);
  const c = ev.challenge;
  const hp = HEALTH_PILL[ev.health];
  const pctReturn =
    ev.startingBalance > 0 ? ((ev.tradingPnl + ev.priorPnl) / ev.startingBalance) * 100 : 0;

  const items: KebabItem[] = [
    ...(isPrimary ? [] : [{ label: "Set as active", icon: <StarIcon />, onClick: () => void lab.makePrimary(c.id) } as KebabItem]),
    ...(ev.accountKind === "funded"
      ? [{ label: "Record payout", icon: <CheckCircleIcon />, onClick: () => onLogFee("payout", c.id) } as KebabItem]
      : []),
    { label: "Log fee / reset", icon: <PlusIcon />, onClick: () => onLogFee("eval_fee", c.id) },
    { label: "Edit rules", icon: <PencilIcon />, onClick: () => lab.editChallenge(c) },
    "divider",
    {
      label: ev.accountStatus === "archived" ? "Restore active" : "Archive account",
      onClick: () =>
        void useApp
          .getState()
          .saveChallenge({ ...c, accountStatus: ev.accountStatus === "archived" ? "active" : "archived" }),
    },
    { label: "Delete account", icon: <TrashIcon />, danger: true, onClick: () => lab.deleteChallenge(c) },
  ];

  const roomText =
    ev.challenge.maxDrawdown && ev.challenge.maxDrawdown > 0
      ? ev.health === "breached"
        ? "Breached"
        : `${ev.drawdown.isEstimate ? "≤ " : ""}${formatMoney(Math.floor(ev.roomToFail), currency, { masked: hideBalances })} · ${
            c.drawdownMode === "dynamic" ? (c.trailingBasis === "eod" ? "EOD" : "Intraday") : "Static"
          }`
      : "No max loss";

  return (
    <article className="lb-card" data-primary={isPrimary ? "true" : undefined}>
      <div className="lb-card-body">
        {/* Top row */}
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <FirmBadge source={c} size="md" />
            <div className="min-w-0 flex-1">
              <h3 className="lb-title truncate">
                <button
                  type="button"
                  className="lb-hit block max-w-full truncate text-left"
                  onClick={() => lab.openChallenge(c.id)}
                >
                  {c.name}
                </button>
              </h3>
              <p className="lb-meta truncate">
                {c.firmName ?? (ev.accountKind === "funded" ? "Funded" : ev.accountKind === "personal" ? "Personal" : "Evaluation")}
                {c.accountNumber ? ` · #${c.accountNumber}` : ""}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <StatusPill tone={hp.tone}>{hp.label}</StatusPill>
            <KebabMenu className="lb-kebab-wrap" label={`Actions for ${c.name}`} items={items} />
          </div>
        </div>

        {/* Balance + Return */}
        <div className="mt-4 flex items-baseline justify-between gap-2">
          <p className="kpi text-[28px] font-semibold tracking-[-0.02em] text-ink tabular-nums">
            {formatMoney(ev.currentBalance, currency, { masked: hideBalances })}
          </p>
          <span
            className={cn(
              "num rounded-full border border-line-soft bg-raised px-2.5 py-0.5 text-[11.5px] font-medium",
              pnlClass(ev.tradingPnl + ev.priorPnl),
            )}
          >
            {formatSignedMoney(ev.tradingPnl + ev.priorPnl, currency, { masked: hideBalances })} · {pctReturn >= 0 ? "+" : ""}
            {pctReturn.toFixed(1)}%
          </span>
        </div>

        {/* Rule template badge */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <span className="inline-flex max-w-full items-center truncate rounded-lg border border-line-soft bg-canvas/70 px-2.5 py-1 text-[11.5px] text-muted">
            {c.planName ? `${c.firmName ?? ""} · ${c.planName}` : "Custom rules"}
          </span>
          {c.maxContracts && (
            <span className="num inline-flex items-center rounded-lg border border-line-soft bg-canvas/70 px-2 py-1 text-[11px] text-faint">
              Max {c.maxContracts}
            </span>
          )}
          {c.overriddenFields && c.overriddenFields.length > 0 && (
            <span className="inline-flex items-center rounded-lg bg-gold/15 px-2 py-1 text-[10.5px] font-medium text-gold">
              Edited
            </span>
          )}
        </div>

        {/* Rule telemetry rows */}
        <div className="mt-4 space-y-2 text-[12.5px]">
          <div className="flex items-center justify-between">
            <span className="text-faint">Room to fail</span>
            <span
              className={cn(
                "num font-semibold",
                ev.health === "breached"
                  ? "text-loss"
                  : ev.drawdown.budgetUsed >= 0.8
                    ? "text-gold"
                    : "text-ink",
              )}
            >
              {roomText}
            </span>
          </div>

          {ev.dailyLoss.configured && (
            <div className="flex items-center justify-between">
              <span className="text-faint">Daily loss ({ev.dailyLoss.mode})</span>
              <span
                className={cn(
                  "num font-medium",
                  ev.dailyLoss.status === "breached"
                    ? "text-loss"
                    : ev.dailyLoss.status === "paused" || ev.dailyLoss.status === "near"
                      ? "text-gold"
                      : "text-ink",
                )}
              >
                {ev.dailyLoss.status === "paused"
                  ? "Paused today"
                  : ev.dailyLoss.status === "breached"
                    ? "Limit breached"
                    : `${formatMoney(ev.dailyLoss.remaining ?? 0, currency, { masked: hideBalances })} left`}
              </span>
            </div>
          )}

          {ev.consistency.configured && (
            <div className="flex items-center justify-between">
              <span className="text-faint">Consistency ({ev.consistency.limitPct}%)</span>
              <span
                className={cn(
                  "num font-medium",
                  ev.consistency.status === "over" ? "text-gold" : "text-ink",
                )}
              >
                {ev.consistency.ratioPct != null
                  ? `${ev.consistency.ratioPct.toFixed(1)}%`
                  : "—"}
              </span>
            </div>
          )}
        </div>

        {/* Progress block */}
        {ev.accountKind === "evaluation" && ev.profitTargetAmount && ev.profitTargetAmount > 0 ? (
          <div className="mt-4 space-y-1.5 rounded-[12px] border border-line-soft bg-canvas/55 p-3">
            <div className="flex items-center justify-between text-[12px]">
              <span className="text-muted">
                Target {formatMoney(Math.max(0, ev.tradingPnl + ev.priorPnl), currency, { decimals: 0, masked: hideBalances })} of{" "}
                {formatMoney(ev.profitTargetAmount, currency, { decimals: 0, masked: hideBalances })}
              </span>
              <span className="num font-semibold text-ink">{ev.targetProgressPct}%</span>
            </div>
            <Progress
              value={ev.targetProgress}
              tone={ev.reachedTarget ? "profit" : ev.health === "breached" ? "loss" : undefined}
              label={`${ev.targetProgressPct}% of target`}
            />
          </div>
        ) : ev.sessionDays.configured ? (
          <div className="mt-4 rounded-[12px] border border-line-soft bg-canvas/55 px-3 py-2 text-[12px] text-muted">
            {ev.sessionDays.label}
          </div>
        ) : null}
      </div>

      {/* Footer: Fees / Payouts / Account net */}
      <dl className="lb-foot">
        <div>
          <dt>Fees</dt>
          <dd className={ev.feesTotal > 0 ? "text-muted" : "text-faint"}>
            {ev.feesTotal > 0 ? `−${formatMoney(ev.feesTotal, currency, { masked: hideBalances })}` : formatMoney(0, currency, { masked: hideBalances })}
          </dd>
        </div>
        <div>
          <dt>Payouts</dt>
          <dd className={ev.payoutsTotal > 0 ? "text-profit" : "text-faint"}>
            {formatMoney(ev.payoutsTotal, currency, { masked: hideBalances })}
          </dd>
        </div>
        <div>
          <dt>Account net</dt>
          <dd className={pnlClass(ev.accountNet)}>
            {formatSignedMoney(ev.accountNet, currency, { masked: hideBalances })}
          </dd>
        </div>
      </dl>
    </article>
  );
}
