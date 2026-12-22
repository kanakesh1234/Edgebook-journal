"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { useApp } from "@/lib/store";
import { resolveReplayStrategy } from "@/lib/strategies";
import { ReplaySessionPills } from "@/components/backtesting/replay-session-pills";
import { fmtDay } from "@/components/lab/lab-model";
import {
  computeDisciplineStats,
  computeSlices,
  computeStrategySummaries,
  sortEntriesChronologically,
  type SliceKind,
  type StatUnit,
} from "@/lib/stats";
import { computeEdgeScore, type EdgeScoreResult } from "@/lib/edge-score";
import { EdgeScoreBadge, EdgeScoreCard } from "@/components/analytics/edge-score-card";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { EquityCurve, type CurvePoint } from "@/components/charts/equity-curve";
import { Sparkline } from "@/components/charts/sparkline";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

const STRATEGY_SLICES: { id: SliceKind; label: string }[] = [
  { id: "day", label: "Day" },
  { id: "time", label: "Time" },
  { id: "session", label: "Session" },
  { id: "hold", label: "Hold" },
  { id: "side", label: "Side" },
  { id: "symbol", label: "Instrument" },
];

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

export function StrategiesView({
  entries,
  sessions = [],
  unit,
  currency,
}: {
  entries: JournalEntry[];
  sessions?: BacktestSessionSummary[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const playbook = useApp((s) => s.settings.playbook ?? []);
  const startingEquity = useApp((s) => s.settings.startingEquity);
  const reduce = useReducedMotion();
  const [selectedSetup, setSelectedSetup] = useState<string | null>(null);
  const [sliceKind, setSliceKind] = useState<SliceKind>("day");
  const [sortBy, setSortBy] = useState<"net" | "edge">("net");

  const rawStrategies = useMemo(() => computeStrategySummaries(entries), [entries]);

  const strategyEdgeScores = useMemo(() => {
    const grouped = new Map<string, JournalEntry[]>();
    for (const e of entries) {
      const setup = e.setup.trim() || "Untagged setup";
      const list = grouped.get(setup);
      if (list) list.push(e);
      else grouped.set(setup, [e]);
    }
    const out = new Map<string, EdgeScoreResult>();
    for (const [setup, list] of grouped.entries()) {
      out.set(setup, computeEdgeScore(list, { startingBalance: startingEquity }));
    }
    return out;
  }, [entries, startingEquity]);

  const strategies = useMemo(() => {
    if (sortBy === "net") return rawStrategies;
    return [...rawStrategies].sort((a, b) => {
      const ea = strategyEdgeScores.get(a.setup);
      const eb = strategyEdgeScores.get(b.setup);
      const relA = ea?.isReliable ? 1 : 0;
      const relB = eb?.isReliable ? 1 : 0;
      if (relA !== relB) return relB - relA;
      const sa = ea?.score ?? 0;
      const sb = eb?.score ?? 0;
      if (sa !== sb) return sb - sa;
      return b.trades - a.trades;
    });
  }, [rawStrategies, sortBy, strategyEdgeScores]);

  const activeSetup = useMemo(() => {
    if (selectedSetup && strategies.some((s) => s.setup === selectedSetup)) {
      return selectedSetup;
    }
    return strategies[0]?.setup ?? null;
  }, [strategies, selectedSetup]);

  const activeEdgeScore = useMemo(
    () => (activeSetup ? strategyEdgeScores.get(activeSetup) ?? computeEdgeScore([]) : computeEdgeScore([])),
    [activeSetup, strategyEdgeScores],
  );

  const activeRow = useMemo(
    () => strategies.find((s) => s.setup === activeSetup) ?? null,
    [strategies, activeSetup],
  );

  // Build per-strategy R sparklines for the top strategy list
  const strategySparklines = useMemo(() => {
    const sorted = sortEntriesChronologically(entries);
    const map = new Map<string, number[]>();
    for (const e of sorted) {
      if (e.rr == null || !Number.isFinite(e.rr)) continue;
      const setup = e.setup.trim() || "Untagged setup";
      const arr = map.get(setup) ?? [0];
      arr.push(arr[arr.length - 1]! + e.rr);
      map.set(setup, arr);
    }
    return map;
  }, [entries]);

  const strategyEntries = useMemo(() => {
    if (!activeSetup) return [];
    const sorted = sortEntriesChronologically(entries);
    return sorted.filter((e) => (e.setup.trim() || "Untagged setup") === activeSetup);
  }, [entries, activeSetup]);

  const rCurvePoints = useMemo<CurvePoint[]>(() => {
    const validR = strategyEntries.filter((e) => e.rr != null && Number.isFinite(e.rr));
    if (validR.length === 0) return [];
    let running = 0;
    const pts: CurvePoint[] = [{ date: validR[0]!.date, equity: 0, pnl: 0, kind: "start" }];
    for (const e of validR) {
      const r = e.rr!;
      running += r;
      pts.push({ date: e.date, equity: running, pnl: r, kind: "day" });
    }
    return pts;
  }, [strategyEntries]);

  const sliceRows = useMemo(() => {
    const raw = computeSlices(strategyEntries, sliceKind);
    return [...raw].sort((a, b) => {
      const va = unit === "r" ? a.totalR : a.netPnl;
      const vb = unit === "r" ? b.totalR : b.netPnl;
      return vb - va;
    });
  }, [strategyEntries, sliceKind, unit]);

  const maxSliceAbs = useMemo(() => {
    if (sliceRows.length === 0) return 1;
    return Math.max(...sliceRows.map((r) => Math.abs(unit === "r" ? r.totalR : r.netPnl)), 1);
  }, [sliceRows, unit]);

  const discipline = useMemo(() => computeDisciplineStats(strategyEntries), [strategyEntries]);

  const recentTrades = useMemo(
    () => strategyEntries.slice(-6).reverse(),
    [strategyEntries],
  );

  const replayCards = sessions.length > 0 ? (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: 0.12, ease: IOS_EASE }}
      className="panel overflow-hidden lg:col-span-12"
      aria-label="Replay sessions"
    >
      <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Backtesting
          </p>
          <h3 className="mt-0.5 text-[15px] font-semibold tracking-[-0.012em] text-ink">
            Replay sessions
          </h3>
        </div>
        <Link
          href="/backtesting"
          className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
        >
          All replays ›
        </Link>
      </div>

      <div className="divide-y divide-line-soft">
        {sessions.map((sess) => {
          const st = resolveReplayStrategy(sess.strategyId, sess.strategyName, playbook);
          return (
            <Link
              key={sess.id}
              href={`/backtesting/session?id=${sess.id}`}
              className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13px] transition-colors hover:bg-well"
            >
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-ink">{sess.sessionName}</span>
                  <ReplaySessionPills session={sess} />
                  {st && (
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-well px-2 py-0.5 text-[11px] font-medium text-ink">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: st.color }} />
                      <span>{st.name}</span>
                    </span>
                  )}
                </div>
                <p className="num mt-0.5 text-[11.5px] text-faint">
                  {sess.instruments.join(" + ")} · {fmtDay(sess.dateRange.start)} · {sess.totalTrades}{" "}
                  {sess.totalTrades === 1 ? "trade" : "trades"} · {Math.round(sess.winRate)}% win
                  {sess.failureReason ? ` · ${sess.failureReason}` : ""}
                </p>
              </div>
              <span
                className={cn(
                  "num shrink-0 font-medium",
                  sess.netPnl > 0 ? "text-profit" : sess.netPnl < 0 ? "text-loss" : "text-muted",
                )}
              >
                {sess.netPnl === 0
                  ? formatMoney(0, currency)
                  : formatSignedMoney(sess.netPnl, currency, { compact: true })}
              </span>
            </Link>
          );
        })}
      </div>
    </motion.section>
  ) : null;

  if (strategies.length === 0 || !activeRow) {
    if (replayCards) {
      return <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">{replayCards}</div>;
    }
    return (
      <section className="panel px-6 py-12 text-center" aria-label="Strategies">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-gold">Strategies</p>
        <h2 className="mt-2 font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
          No strategies logged yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] text-muted">
          Tag trades with a setup to compare expectancy, R curves, and where each strategy works.
        </p>
      </section>
    );
  }

  const rCurveEnd = rCurvePoints.length > 0 ? rCurvePoints[rCurvePoints.length - 1]!.equity : 0;
  const validRCount = Math.max(0, rCurvePoints.length - 1);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* 1. Clickable Strategy List */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="Strategy list"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Playbook
            </p>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Strategies
            </h2>
          </div>
          <div className="flex items-center gap-3">
            <span className="num hidden text-[12px] text-faint sm:inline">
              {strategies.length} {strategies.length === 1 ? "strategy" : "strategies"}
            </span>
            <div
              role="group"
              aria-label="Sort strategies"
              className="inline-flex items-center rounded-full border border-line bg-well p-0.5 text-[11.5px]"
            >
              {(
                [
                  { id: "net", label: "Net" },
                  { id: "edge", label: "Edge Score" },
                ] as const
              ).map((opt) => {
                const active = sortBy === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      if (!active) haptic.selection();
                      setSortBy(opt.id);
                    }}
                    className={cn(
                      "rounded-full px-2.5 py-1 font-medium transition-colors",
                      active
                        ? "bg-gold-strong text-on-gold"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="divide-y divide-line-soft">
          <div className="grid grid-cols-[minmax(0,1.3fr)_68px_52px_84px] items-center gap-3 px-5 py-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint sm:grid-cols-[minmax(0,1.4fr)_104px_84px_56px_56px_76px_88px]">
            <span>Strategy</span>
            <span className="hidden text-center sm:inline">Every trade, in R</span>
            <span className="text-right">Edge</span>
            <span className="text-right">Trades</span>
            <span className="hidden text-right sm:inline">Win %</span>
            <span className="hidden text-right sm:inline">R/trade</span>
            <span className="text-right">Net</span>
          </div>

          {strategies.map((row) => {
            const selected = row.setup === activeRow.setup;
            const net = unit === "r" ? row.totalR : row.netPnl;
            const edge = strategyEdgeScores.get(row.setup) ?? computeEdgeScore([]);
            const spark = strategySparklines.get(row.setup) ?? [];
            const sparkTone =
              spark.length > 1
                ? spark[spark.length - 1]! > 0
                  ? "profit"
                  : spark[spark.length - 1]! < 0
                    ? "loss"
                    : "neutral"
                : "neutral";

            return (
              <button
                key={row.setup}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  if (!selected) haptic.selection();
                  setSelectedSetup(row.setup);
                }}
                className={cn(
                  "grid w-full grid-cols-[minmax(0,1.3fr)_68px_52px_84px] items-center gap-3 px-5 py-3 text-left text-[13.5px] transition-colors sm:grid-cols-[minmax(0,1.4fr)_104px_84px_56px_56px_76px_88px]",
                  selected ? "bg-raised/85" : "hover:bg-well",
                )}
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "h-2 w-2 shrink-0 rounded-full transition-colors",
                      selected ? "bg-gold-strong" : "bg-line-strong",
                    )}
                    aria-hidden
                  />
                  <span className={cn("truncate font-medium", selected ? "text-ink" : "text-muted")}>
                    {row.setup}
                  </span>
                </div>

                <div className="hidden justify-center sm:flex">
                  <Sparkline values={spark} tone={sparkTone} className="h-8 w-[92px]" />
                </div>

                <div className="flex justify-end">
                  <EdgeScoreBadge result={edge} size="xs" />
                </div>

                <span className="num text-right text-[13px] text-muted">{row.trades}</span>
                <span className="num hidden text-right text-[13px] text-muted sm:inline">
                  {Math.round(row.winRate * 100)}%
                </span>
                <span
                  className={cn(
                    "num hidden text-right text-[13px] sm:inline",
                    row.avgR == null
                      ? "text-faint"
                      : row.avgR > 0
                        ? "text-profit"
                        : row.avgR < 0
                          ? "text-loss"
                          : "text-muted",
                  )}
                >
                  {row.avgR == null ? "—" : fmtR(row.avgR)}
                </span>
                <span
                  className={cn(
                    "num text-right text-[13.5px] font-medium",
                    net > 0 ? "text-profit" : net < 0 ? "text-loss" : "text-muted",
                  )}
                >
                  {unit === "r"
                    ? fmtR(row.totalR)
                    : row.netPnl === 0
                      ? formatMoney(0, currency)
                      : formatSignedMoney(row.netPnl, currency, { compact: true })}
                </span>
              </button>
            );
          })}
        </div>
      </motion.section>

      {/* 2. Selected Strategy Summary (4 cols) + Every trade, in R (8 cols) */}
      <motion.aside
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.04, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-4"
        aria-label="Selected strategy summary"
      >
        <div className="p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Selected
          </p>
          <h3 className="mt-1 truncate font-display text-[22px] font-semibold tracking-[-0.02em] text-ink">
            {activeRow.setup}
          </h3>
          <p className="kpi num mt-2 text-[28px] leading-none text-ink">
            {unit === "r"
              ? fmtR(activeRow.totalR)
              : activeRow.netPnl === 0
                ? formatMoney(0, currency)
                : formatSignedMoney(activeRow.netPnl, currency)}
          </p>
          <p className="num mt-1.5 text-[12px] text-muted">
            {activeRow.avgR != null ? `${fmtR(activeRow.avgR)} / trade · ` : ""}
            {activeRow.wins} of {activeRow.trades} won
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-px border-t border-line-soft bg-line-soft">
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[10.5px] text-faint">Profit factor</dt>
            <dd className="num mt-1 text-[14px] font-medium text-ink">
              {activeRow.profitFactor == null
                ? "—"
                : Number.isFinite(activeRow.profitFactor)
                  ? activeRow.profitFactor.toFixed(2)
                  : "∞"}
            </dd>
          </div>
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[10.5px] text-faint">Win rate</dt>
            <dd className="num mt-1 text-[14px] font-medium text-ink">
              {Math.round(activeRow.winRate * 100)}%
            </dd>
          </div>
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[10.5px] text-faint">Avg hold</dt>
            <dd className="num mt-1 text-[14px] font-medium text-ink">
              {activeRow.avgHoldMin != null ? `${Math.round(activeRow.avgHoldMin)}m` : "—"}
            </dd>
          </div>
          <div className="bg-surface px-4 py-3.5">
            <dt className="text-[10.5px] text-faint">Trades</dt>
            <dd className="num mt-1 text-[14px] font-medium text-ink">{activeRow.trades}</dd>
          </div>
        </dl>
      </motion.aside>

      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.06, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-8"
        aria-label="Every trade, in R"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-5 pt-5 sm:px-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Cumulative R
            </p>
            <h3 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Every trade, in R
            </h3>
          </div>
          <span className="num text-[12.5px] text-muted">
            {validRCount > 0 ? `${fmtR(rCurveEnd)} · ${validRCount} trades` : "No R-multiples"}
          </span>
        </div>

        <div className="px-2 pb-3 pt-2 sm:px-4">
          <EquityCurve
            points={rCurvePoints}
            currency={currency}
            unit="r"
            tone={
              rCurvePoints.length < 2
                ? "neutral"
                : rCurveEnd > 0
                  ? "profit"
                  : rCurveEnd < 0
                    ? "loss"
                    : "neutral"
            }
            baselineLabel="0.0R"
            emptyLabel="Add R-multiples to this strategy's trades to plot cumulative R."
            rangeKey={`strat:${activeRow.setup}:${validRCount}`}
          />
        </div>
      </motion.section>

      {/* 2b. Selected Strategy Edge Score (12 cols) */}
      <div className="lg:col-span-12">
        <EdgeScoreCard
          compact
          eyebrow="Setup quality"
          title={`${activeRow.setup} · Edge Score`}
          result={activeEdgeScore}
        />
      </div>

      {/* 3. Where it works (6 cols) */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-6"
        aria-label="Where it works"
      >
        <div className="flex flex-col gap-3 border-b border-line-soft px-5 py-4">
          <div className="flex items-baseline justify-between">
            <h3 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
              Where it works
            </h3>
            <span className="text-[11.5px] text-faint">{activeRow.setup}</span>
          </div>

          <div
            role="tablist"
            aria-label="Strategy slice dimension"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
          >
            {STRATEGY_SLICES.map((opt) => {
              const active = sliceKind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (!active) haptic.selection();
                    setSliceKind(opt.id);
                  }}
                  className={cn(
                    "relative shrink-0 rounded-full px-3 py-1 text-[12px] font-medium transition-colors",
                    active ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="strategy-slice-pill"
                      transition={
                        reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }
                      }
                      className="absolute inset-0 -z-0 rounded-full border border-line-strong bg-raised shadow-xs"
                    />
                  )}
                  <span className="relative z-10">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {sliceRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            No data for this dimension.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {sliceRows.map((row) => {
              const val = unit === "r" ? row.totalR : row.netPnl;
              const pct = Math.min(100, Math.round((Math.abs(val) / maxSliceAbs) * 100));
              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[minmax(0,1.2fr)_56px_56px_84px] items-center gap-3 px-5 py-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{row.label}</p>
                    <div className="mt-1.5 h-[3px] w-full max-w-[160px] overflow-hidden rounded-full bg-line-soft">
                      <div
                        className={cn(
                          "h-full rounded-full",
                          val > 0 ? "bg-profit" : val < 0 ? "bg-loss" : "bg-line-strong",
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                  <span className="num text-right text-muted">{row.trades}t</span>
                  <span className="num text-right text-muted">
                    {Math.round(row.winRate * 100)}%
                  </span>
                  <span
                    className={cn(
                      "num text-right font-medium",
                      val > 0 ? "text-profit" : val < 0 ? "text-loss" : "text-muted",
                    )}
                  >
                    {unit === "r"
                      ? fmtR(row.totalR)
                      : row.netPnl === 0
                        ? formatMoney(0, currency)
                        : formatSignedMoney(row.netPnl, currency, { compact: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* 4. Checklist Impact + Recent Trades (6 cols) */}
      <div className="flex flex-col gap-5 lg:col-span-6">
        <motion.section
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.1, ease: IOS_EASE }}
          className="panel overflow-hidden"
          aria-label="Strategy checklist impact"
        >
          <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
            <h3 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
              Checklist
            </h3>
            <span className="text-[11.5px] text-faint">Followed vs skipped</span>
          </div>

          {discipline.checklistImpact.length === 0 ? (
            <div className="px-5 py-8 text-center text-[13px] text-faint">
              No checklist items recorded for {activeRow.setup}.
            </div>
          ) : (
            <div className="divide-y divide-line-soft">
              {discipline.checklistImpact.map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-[13px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{row.label}</p>
                    <p className="num mt-0.5 text-[11px] text-faint">
                      {row.followedCount}/{row.totalCount} ·{" "}
                      {Math.round(row.winWhenFollowed * 100)}% vs{" "}
                      {Math.round(row.winWhenSkipped * 100)}%
                    </p>
                  </div>
                  <span
                    className={cn(
                      "num shrink-0 rounded-full px-2.5 py-0.5 text-[11.5px] font-medium",
                      row.diffPct > 0
                        ? "bg-profit/12 text-profit"
                        : row.diffPct < 0
                          ? "bg-loss/12 text-loss"
                          : "bg-well text-muted",
                    )}
                  >
                    {row.diffPct > 0 ? `+${row.diffPct}%` : `${row.diffPct}%`}
                  </span>
                </div>
              ))}
            </div>
          )}
        </motion.section>

        <motion.section
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, delay: 0.12, ease: IOS_EASE }}
          className="panel overflow-hidden"
          aria-label="Recent strategy trades"
        >
          <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
            <h3 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
              Recent trades
            </h3>
            <Link
              href="/journal"
              className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
            >
              Trades ›
            </Link>
          </div>

          <div className="divide-y divide-line-soft">
            {recentTrades.map((t) => {
              const hasR = t.rr != null && Number.isFinite(t.rr);
              return (
                <Link
                  key={t.id}
                  href={`/journal?date=${t.date}`}
                  className="flex items-center justify-between gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-well"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">
                      {t.instrument} · <span className="capitalize">{t.direction}</span>
                    </p>
                    <p className="num mt-0.5 text-[11px] text-faint">
                      {t.date}
                      {t.entryTime ? ` · ${t.entryTime}` : ""}
                    </p>
                  </div>
                  <span
                    className={cn(
                      "num shrink-0 font-medium",
                      t.pnl > 0 ? "text-profit" : t.pnl < 0 ? "text-loss" : "text-muted",
                    )}
                  >
                    {unit === "r"
                      ? hasR
                        ? fmtR(t.rr!)
                        : "—"
                      : t.pnl === 0
                        ? formatMoney(0, currency)
                        : formatSignedMoney(t.pnl, currency, { compact: true })}
                  </span>
                </Link>
              );
            })}
          </div>
        </motion.section>
      </div>

      {replayCards}
    </div>
  );
}
