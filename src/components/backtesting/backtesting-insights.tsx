"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  computeMonthlyBacktestCadence,
  recommendBestPropFirm,
  type MonthPeriodGrade,
} from "@/lib/backtesting/firm-analytics";
import type { PersistedSession } from "@/lib/backtesting/persistence";
import { btnPrimary } from "@/components/lab/lab-ui";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/* Crisp Apple-style colored vector icons */
function IconWrap({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}
const Trophy = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </IconWrap>
);
const Flame = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  </IconWrap>
);
const Target = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="12" r="6" />
    <circle cx="12" cy="12" r="2" />
  </IconWrap>
);
const Zap = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </IconWrap>
);
const ShieldCheck = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </IconWrap>
);
const CalendarDays = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
    <line x1="16" x2="16" y1="2" y2="6" />
    <line x1="8" x2="8" y1="2" y2="6" />
    <line x1="3" x2="21" y1="10" y2="10" />
    <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
  </IconWrap>
);
const Sparkles = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
  </IconWrap>
);
const ChevronRight = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m9 18 6-6-6-6" />
  </IconWrap>
);

function fmtRatio(mult: number | null): string {
  if (mult == null) return "—";
  return `1 : ${mult.toFixed(1)}`;
}

function gradeStyle(grade: MonthPeriodGrade): {
  dot: string;
  pill: string;
  bar: string;
} {
  switch (grade) {
    case "Prime":
      return {
        dot: "bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.65)]",
        pill: "border-emerald-400/30 bg-emerald-400/12 text-emerald-300",
        bar: "bg-gradient-to-r from-emerald-400 to-gold",
      };
    case "Strong":
      return {
        dot: "bg-gold shadow-[0_0_8px_rgba(216,179,106,0.65)]",
        pill: "border-gold/30 bg-gold/12 text-gold",
        bar: "bg-gold",
      };
    case "Mixed":
      return {
        dot: "bg-sky-400",
        pill: "border-sky-400/25 bg-sky-400/10 text-sky-300",
        bar: "bg-sky-400/70",
      };
    default:
      return {
        dot: "bg-rose-400",
        pill: "border-rose-400/25 bg-rose-400/10 text-rose-300",
        bar: "bg-rose-400/70",
      };
  }
}

function MetricTile({
  icon,
  iconBg,
  label,
  value,
  sub,
  tone = "neutral",
}: {
  icon: React.ReactNode;
  iconBg: string;
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "gold" | "good" | "bad";
}) {
  return (
    <div className="group rounded-[20px] border border-line-soft bg-surface/70 p-4 backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/30 hover:shadow-[0_12px_32px_rgba(0,0,0,0.28)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
          {label}
        </span>
        <span
          className={cn(
            "grid h-7 w-7 place-items-center rounded-full border transition-transform duration-200 group-hover:scale-105",
            iconBg,
          )}
        >
          {icon}
        </span>
      </div>
      <p
        className={cn(
          "mt-2.5 text-[22px] font-semibold tracking-tight tabular-nums",
          tone === "gold"
            ? "text-gold"
            : tone === "good"
              ? "text-profit"
              : tone === "bad"
                ? "text-loss"
                : "text-ink",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 text-[11.5px] text-muted tabular-nums">{sub}</p>}
    </div>
  );
}

export function BacktestingInsightsView({
  sessions,
  onNewSession,
}: {
  sessions: PersistedSession[];
  onNewSession: () => void;
}) {
  const reduce = useReducedMotion();
  const firmRec = useMemo(() => recommendBestPropFirm(sessions), [sessions]);
  const cadence = useMemo(() => computeMonthlyBacktestCadence(sessions), [sessions]);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(
    () => cadence.months[0]?.monthKey ?? null,
  );

  if (!firmRec && cadence.totalTrades === 0) {
    return (
      <div className="rounded-[24px] border border-line bg-surface/70 p-10 text-center backdrop-blur-xl">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-gold/30 bg-gold/10 text-gold">
          <Sparkles className="h-5 w-5" />
        </div>
        <h2 className="mt-4 text-[18px] font-semibold tracking-tight text-ink">
          No trades logged yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-muted">
          Run a backtest session to unlock your best-fit firm and monthly setup cadence.
        </p>
        <button type="button" onClick={onNewSession} className={cn(btnPrimary, "mt-5 rounded-full px-6")}>
          New Session
        </button>
      </div>
    );
  }

  const maxGoodSetups = Math.max(1, ...cadence.months.map((m) => m.goodSetups));
  const bestKey = cadence.bestMonth?.monthKey ?? null;
  const lastKey = cadence.lastMonth?.monthKey ?? null;

  return (
    <div className="space-y-5">
      {/* 1. Best-Fit Prop Firm Hero */}
      {firmRec && (
        <section className="relative overflow-hidden rounded-[24px] border border-gold/30 bg-gradient-to-br from-gold/[0.09] via-surface/85 to-surface/75 p-5 shadow-[0_18px_48px_rgba(0,0,0,0.28)] backdrop-blur-2xl sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0 flex-1">
              <div className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">
                <Trophy className="h-3.5 w-3.5 text-amber-300" />
                <span>Best Fit</span>
                <span className="text-gold/60">·</span>
                <span className="tabular-nums">{firmRec.sessionsAnalyzed} evals</span>
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-2.5">
                <h2 className="font-display text-[24px] font-semibold tracking-[-0.02em] text-ink sm:text-[26px]">
                  {firmRec.topPick.firmName}
                </h2>
                <span className="text-[14px] font-medium text-muted">
                  {firmRec.topPick.planName} · {firmRec.topPick.sizeLabel}
                </span>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {firmRec.topPick.tags.map((tag) => (
                  <span
                    key={tag}
                    className="rounded-full border border-gold/25 bg-gold/[0.09] px-2.5 py-0.5 text-[11px] font-medium text-gold"
                  >
                    {tag}
                  </span>
                ))}
              </div>
            </div>

            {/* Compact KPI Cluster */}
            <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-[16px] border border-gold/30 bg-gold/[0.10] px-3.5 py-2.5 text-center">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-gold/80">
                  Fit
                </span>
                <p className="mt-0.5 text-[20px] font-semibold text-gold tabular-nums">
                  {firmRec.topPick.fitScore}
                </p>
              </div>
              <div className="rounded-[16px] border border-line-soft bg-white/[0.03] px-3.5 py-2.5 text-center in-[data-theme='light']:bg-black/[0.03]">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                  Pass
                </span>
                <p className="mt-0.5 text-[20px] font-semibold text-profit tabular-nums">
                  {Math.round(firmRec.topPick.passRatePct)}%
                </p>
              </div>
              <div className="rounded-[16px] border border-line-soft bg-white/[0.03] px-3.5 py-2.5 text-center in-[data-theme='light']:bg-black/[0.03]">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                  Survive
                </span>
                <p className="mt-0.5 text-[20px] font-semibold text-ink tabular-nums">
                  {Math.round(firmRec.topPick.survivalRatePct)}%
                </p>
              </div>
              <div className="rounded-[16px] border border-line-soft bg-white/[0.03] px-3.5 py-2.5 text-center in-[data-theme='light']:bg-black/[0.03]">
                <span className="text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                  Spend:Gain
                </span>
                <p className="mt-0.5 text-[18px] font-semibold text-gold tabular-nums">
                  {fmtRatio(firmRec.topPick.avgSpendToGain)}
                </p>
              </div>
            </div>
          </div>

          {/* Runners-Up Strip */}
          {firmRec.runnersUp.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-line-soft pt-4 sm:grid-cols-3">
              {firmRec.runnersUp.map((r, i) => (
                <div
                  key={r.presetId}
                  className="flex items-center justify-between gap-2 rounded-[14px] border border-line-soft bg-white/[0.025] px-3.5 py-2.5 transition-colors hover:border-gold/25 hover:bg-white/[0.045] in-[data-theme='light']:bg-black/[0.02]"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-semibold text-faint tabular-nums">
                        #{i + 2}
                      </span>
                      <span className="truncate text-[13px] font-semibold text-ink">
                        {r.firmName}
                      </span>
                    </div>
                    <p className="truncate text-[11px] text-muted">
                      {r.planName} · {r.fundedSplitPct}%
                    </p>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <span className="rounded-full border border-line bg-white/[0.04] px-2 py-0.5 text-[11px] font-semibold text-gold">
                      {r.fitScore}
                    </span>
                    <p className="mt-0.5 text-[10.5px] text-faint">
                      {Math.round(r.passRatePct)}% pass
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 2. Cadence & Integrity Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          icon={<Flame className="h-3.5 w-3.5 text-amber-300" />}
          iconBg="border-amber-400/30 bg-amber-400/12"
          label="Best Month"
          value={cadence.bestMonth ? cadence.bestMonth.label : "—"}
          sub={
            cadence.bestMonth
              ? `${cadence.bestMonth.goodSetups} setups · ${cadence.bestMonth.netPnlUsd >= 0 ? "+" : "−"}${formatMoney(Math.abs(cadence.bestMonth.netPnlUsd))}`
              : undefined
          }
          tone="gold"
        />
        <MetricTile
          icon={<Target className="h-3.5 w-3.5 text-emerald-300" />}
          iconBg="border-emerald-400/30 bg-emerald-400/12"
          label="Good / Month"
          value={cadence.monthsActive > 0 ? cadence.avgGoodSetupsPerMonth.toFixed(1) : "—"}
          sub={`${cadence.totalGoodSetups} of ${cadence.totalTrades} trades`}
          tone="good"
        />
        <MetricTile
          icon={<Zap className="h-3.5 w-3.5 text-sky-300" />}
          iconBg="border-sky-400/30 bg-sky-400/12"
          label="Good / Week"
          value={cadence.monthsActive > 0 ? cadence.avgGoodSetupsPerWeek.toFixed(1) : "—"}
          sub={`${cadence.monthsActive} mo tracked`}
        />
        <MetricTile
          icon={<ShieldCheck className="h-3.5 w-3.5 text-violet-300" />}
          iconBg="border-violet-400/30 bg-violet-400/12"
          label="Honest Replay"
          value={
            firmRec
              ? `${firmRec.integrity.cleanSessions}/${firmRec.integrity.totalSessions}`
              : `${sessions.length}/${sessions.length}`
          }
          sub={
            firmRec && firmRec.integrity.rewindBlockedTotal > 0
              ? `${firmRec.integrity.rewindBlockedTotal} rewind blocked`
              : "Zero hindsight"
          }
        />
      </div>

      {/* 3. Month-by-Month & Weekly Setup Breakdown */}
      {cadence.months.length > 0 && (
        <section className="rounded-[24px] border border-line bg-surface/70 p-4 backdrop-blur-xl sm:p-5">
          <div className="mb-3 flex items-center justify-between px-1">
            <div className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-full border border-gold/30 bg-gold/12 text-gold">
                <CalendarDays className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-[15px] font-semibold tracking-tight text-ink">
                Monthly &amp; Weekly Setups
              </h3>
            </div>
            <span className="text-[11.5px] font-medium text-faint tabular-nums">
              {cadence.months.length} {cadence.months.length === 1 ? "month" : "months"}
            </span>
          </div>

          <div className="space-y-2">
            {cadence.months.map((m) => {
              const isOpen = expandedMonth === m.monthKey;
              const gs = gradeStyle(m.grade);
              const barPct = Math.max(8, Math.round((m.goodSetups / maxGoodSetups) * 100));
              const isBest = m.monthKey === bestKey && cadence.months.length > 1;
              const isLast = m.monthKey === lastKey && m.monthKey !== bestKey;

              return (
                <div
                  key={m.monthKey}
                  className={cn(
                    "overflow-hidden rounded-[18px] border transition-all duration-200",
                    isOpen
                      ? "border-gold/30 bg-white/[0.035] in-[data-theme='light']:bg-black/[0.025]"
                      : "border-line-soft bg-white/[0.015] hover:border-line hover:bg-white/[0.03] in-[data-theme='light']:bg-black/[0.015]",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedMonth(isOpen ? null : m.monthKey)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left"
                  >
                    <ChevronRight
                      className={cn(
                        "h-4 w-4 shrink-0 text-faint transition-transform duration-200",
                        isOpen && "rotate-90 text-gold",
                      )}
                    />

                    {/* Month + Grade */}
                    <div className="flex min-w-[130px] items-center gap-2">
                      <span className={cn("h-2 w-2 shrink-0 rounded-full", gs.dot)} />
                      <span className="text-[14px] font-semibold text-ink tabular-nums">
                        {m.label}
                      </span>
                      {isBest && (
                        <span className="rounded-full border border-gold/35 bg-gold/15 px-2 py-0.5 text-[10px] font-semibold text-gold">
                          Best
                        </span>
                      )}
                      {isLast && (
                        <span className="rounded-full border border-line bg-white/[0.05] px-2 py-0.5 text-[10px] font-medium text-muted">
                          Latest
                        </span>
                      )}
                    </div>

                    {/* Setup Bar */}
                    <div className="hidden flex-1 items-center gap-2.5 md:flex">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06] in-[data-theme='light']:bg-black/[0.06]">
                        <div
                          className={cn("h-full rounded-full transition-all duration-300", gs.bar)}
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                      <span
                        className={cn(
                          "rounded-full border px-2 py-0.5 text-[10.5px] font-semibold",
                          gs.pill,
                        )}
                      >
                        {m.grade}
                      </span>
                    </div>

                    {/* Compact Numeric Metrics */}
                    <div className="ml-auto flex items-center gap-4 text-[12.5px] tabular-nums sm:gap-6">
                      <div className="text-right">
                        <span className="font-semibold text-ink">{m.goodSetups}</span>
                        <span className="ml-1 text-[11px] text-faint">setups</span>
                      </div>
                      <div className="hidden text-right sm:block">
                        <span className="font-semibold text-gold">
                          {m.goodSetupsPerWeek.toFixed(1)}
                        </span>
                        <span className="ml-1 text-[11px] text-faint">/wk</span>
                      </div>
                      <div className="hidden text-right sm:block">
                        <span className="font-medium text-muted">
                          {Math.round(m.winRatePct)}%
                        </span>
                      </div>
                      <div
                        className={cn(
                          "min-w-[78px] text-right font-semibold",
                          m.netPnlUsd > 0
                            ? "text-profit"
                            : m.netPnlUsd < 0
                              ? "text-loss"
                              : "text-muted",
                        )}
                      >
                        {m.netPnlUsd >= 0 ? "+" : "−"}
                        {formatMoney(Math.abs(m.netPnlUsd))}
                      </div>
                    </div>
                  </button>

                  {/* Expandable Week-by-Week Grid */}
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div
                        initial={reduce ? false : { height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={reduce ? undefined : { height: 0, opacity: 0 }}
                        transition={{ duration: 0.2, ease: "easeOut" }}
                        className="overflow-hidden border-t border-line-soft"
                      >
                        <div className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-3 lg:grid-cols-5">
                          {m.weeks.map((w) => (
                            <div
                              key={w.weekIndex}
                              className="rounded-[14px] border border-line-soft bg-surface/65 p-3 transition-colors hover:border-gold/25"
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-semibold text-gold">
                                  {w.label}
                                </span>
                                <span className="text-[10.5px] text-faint tabular-nums">
                                  {w.dateRange}
                                </span>
                              </div>
                              <div className="mt-2 flex items-baseline justify-between tabular-nums">
                                <span className="text-[18px] font-semibold text-ink">
                                  {w.goodSetups}
                                  <span className="ml-1 text-[10.5px] font-normal text-faint">
                                    good
                                  </span>
                                </span>
                                <span className="text-[11px] text-muted">
                                  {w.totalTrades}t · {Math.round(w.winRatePct)}%
                                </span>
                              </div>
                              <p
                                className={cn(
                                  "mt-1 text-[12px] font-semibold tabular-nums",
                                  w.netPnlUsd > 0
                                    ? "text-profit"
                                    : w.netPnlUsd < 0
                                      ? "text-loss"
                                      : "text-muted",
                                )}
                              >
                                {w.netPnlUsd >= 0 ? "+" : "−"}
                                {formatMoney(Math.abs(w.netPnlUsd))}
                              </p>
                            </div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
