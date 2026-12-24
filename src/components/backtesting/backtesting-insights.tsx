"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  computeBacktestFailureBreakdown,
  computeBacktestTightestDays,
  computeMonthlyBacktestCadence,
  recommendBestPropFirm,
  type MonthPeriodGrade,
} from "@/lib/backtesting/firm-analytics";
import type { PersistedSession } from "@/lib/backtesting/persistence";
import { btnPrimary } from "@/components/lab/lab-ui";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Shared Apple-style colored vector icons (exported for reuse)       */
/* ------------------------------------------------------------------ */

export function IconWrap({ className, children }: { className?: string; children: ReactNode }) {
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

export const Trophy = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
    <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
    <path d="M4 22h16" />
    <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
    <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
    <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
  </IconWrap>
);

export const Flame = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
  </IconWrap>
);

export const Target = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="10" />
    <circle cx="12" cy="12" r="6" />
    <circle cx="12" cy="12" r="2" />
  </IconWrap>
);

export const Zap = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </IconWrap>
);

export const ShieldCheck = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    <path d="m9 12 2 2 4-4" />
  </IconWrap>
);

export const CalendarDays = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
    <line x1="16" x2="16" y1="2" y2="6" />
    <line x1="8" x2="8" y1="2" y2="6" />
    <line x1="3" x2="21" y1="10" y2="10" />
    <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
  </IconWrap>
);

export const Sparkles = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z" />
  </IconWrap>
);

export const ChevronRight = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m9 18 6-6-6-6" />
  </IconWrap>
);

export const AlertIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </IconWrap>
);

/* ------------------------------------------------------------------ */
/*  Shared Insights Design Primitives (reused by Insights & ROI)       */
/* ------------------------------------------------------------------ */

export type InsightTone = "gold" | "violet" | "blue" | "teal" | "emerald" | "loss" | "neutral";

export const ICON_CIRCLE_TONES: Record<InsightTone, string> = {
  gold: "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber)]",
  violet: "border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet)]",
  blue: "border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue)]",
  teal: "border-[var(--tone-teal-border)] bg-[var(--tone-teal-bg)] text-[var(--tone-teal)]",
  emerald: "border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald)]",
  loss: "border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]",
  neutral: "border-line bg-[var(--inset-bg)] text-muted",
};

export const CHIP_TONES: Record<InsightTone, string> = {
  gold: "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber)] dark:border-gold/25 dark:bg-gold/[0.09] dark:text-gold",
  violet: "border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet)]",
  blue: "border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue)]",
  teal: "border-[var(--tone-teal-border)] bg-[var(--tone-teal-bg)] text-[var(--tone-teal)]",
  emerald: "border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald)]",
  loss: "border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]",
  neutral: "border-line bg-[var(--inset-bg)] text-muted",
};

export const DOT_TONES: Record<InsightTone, string> = {
  gold: "bg-gold dark:shadow-[0_0_8px_rgba(216,179,106,0.65)]",
  violet: "bg-[var(--tone-violet)] dark:shadow-[0_0_8px_rgba(167,139,250,0.65)]",
  blue: "bg-[var(--tone-blue)] dark:shadow-[0_0_8px_rgba(56,189,248,0.55)]",
  teal: "bg-[var(--tone-teal)] dark:shadow-[0_0_8px_rgba(45,212,191,0.65)]",
  emerald: "bg-[var(--tone-emerald)] dark:shadow-[0_0_8px_rgba(52,211,153,0.65)]",
  loss: "bg-[var(--tone-rose)] dark:shadow-[0_0_8px_rgba(251,113,133,0.6)]",
  neutral: "bg-muted/50 dark:bg-white/35",
};

export function InsightIconCircle({
  tone = "gold",
  size = "md",
  className,
  children,
}: {
  tone?: InsightTone;
  size?: "sm" | "md" | "lg";
  className?: string;
  children: ReactNode;
}) {
  const dim =
    size === "sm"
      ? "h-6 w-6"
      : size === "lg"
        ? "h-9 w-9"
        : "h-7 w-7";
  return (
    <span
      className={cn(
        "grid shrink-0 place-items-center rounded-full border",
        dim,
        ICON_CIRCLE_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function InsightHeroCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-[24px] border border-[var(--hero-border)] [background:var(--hero-bg)] p-5 shadow-[var(--hero-shadow)] backdrop-blur-2xl dark:border-gold/30 dark:bg-gradient-to-br dark:from-gold/[0.09] dark:via-surface/85 dark:to-surface/75 dark:shadow-[0_18px_48px_rgba(0,0,0,0.28)] sm:p-6",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-16 -top-16 h-52 w-52 rounded-full bg-gold/[0.08] blur-3xl"
      />
      <div className="relative">{children}</div>
    </section>
  );
}

export function InsightHeroBadge({
  icon,
  label,
  meta,
}: {
  icon: ReactNode;
  label: string;
  meta?: string;
}) {
  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold/12 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-gold">
      {icon}
      <span>{label}</span>
      {meta && (
        <>
          <span className="text-gold/60">·</span>
          <span className="tabular-nums">{meta}</span>
        </>
      )}
    </div>
  );
}

export function InsightChip({
  tone = "gold",
  className,
  children,
}: {
  tone?: InsightTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tabular-nums",
        CHIP_TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function InsightHeroStatBox({
  label,
  value,
  icon,
  iconTone,
  highlight = false,
  valueTone = "neutral",
  className,
  ...rest
}: {
  label: string;
  value: string;
  icon?: ReactNode;
  iconTone?: InsightTone;
  highlight?: boolean;
  valueTone?: "neutral" | "gold" | "good" | "bad";
  className?: string;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "group rounded-[16px] border px-3.5 py-2.5 transition-all duration-200",
        highlight
          ? "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] dark:border-gold/30 dark:bg-gold/[0.10]"
          : "border-[var(--inset-border)] bg-[var(--inset-bg)]",
        rest.onClick || rest.tabIndex === 0
          ? "cursor-pointer outline-none hover:-translate-y-0.5 hover:border-gold focus-visible:border-gold"
          : "hover:-translate-y-0.5 hover:border-gold",
        className,
      )}
    >
      {icon ? (
        <div className="flex items-center justify-between gap-2">
          <span
            className={cn(
              "text-[10px] font-medium uppercase tracking-[0.06em]",
              highlight ? "text-gold" : "text-muted dark:text-faint",
            )}
          >
            {label}
          </span>
          <InsightIconCircle tone={iconTone ?? "gold"} size="sm">
            {icon}
          </InsightIconCircle>
        </div>
      ) : (
        <span
          className={cn(
            "block text-center text-[10px] font-medium uppercase tracking-[0.06em]",
            highlight ? "text-gold" : "text-muted dark:text-faint",
          )}
        >
          {label}
        </span>
      )}
      <p
        className={cn(
          "mt-1 font-semibold tabular-nums",
          icon ? "text-[19px] tracking-tight" : "text-center text-[20px]",
          valueTone === "gold"
            ? "text-gold"
            : valueTone === "good"
              ? "text-profit"
              : valueTone === "bad"
                ? "text-loss"
                : "text-ink",
        )}
      >
        {value}
      </p>
    </div>
  );
}

export function InsightSectionCard({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <section
      className={cn(
        "rounded-[24px] border border-line bg-[var(--card-bg)] p-4 shadow-[var(--shadow-rest)] backdrop-blur-xl sm:p-5",
        className,
      )}
    >
      {children}
    </section>
  );
}

export function InsightSectionHeader({
  icon,
  iconTone = "gold",
  title,
  right,
}: {
  icon: ReactNode;
  iconTone?: InsightTone;
  title: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-center justify-between px-1">
      <div className="flex items-center gap-2.5">
        <InsightIconCircle tone={iconTone}>{icon}</InsightIconCircle>
        <h3 className="text-[15px] font-semibold tracking-tight text-ink">{title}</h3>
      </div>
      {right && <div className="text-[11.5px] font-medium text-faint tabular-nums">{right}</div>}
    </div>
  );
}

export function InsightSubCard({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "group rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-4 transition-[transform,border-color,box-shadow] duration-[180ms] hover:-translate-y-0.5 hover:border-gold hover:shadow-[var(--card-shadow-hover)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function InsightRowShell({
  active = false,
  className,
  children,
  ...rest
}: {
  active?: boolean;
  className?: string;
  children: ReactNode;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "group rounded-[18px] border transition-[transform,border-color,box-shadow] duration-[180ms]",
        active
          ? "border-gold bg-[var(--inset-bg)]"
          : "border-[var(--inset-border)] bg-[var(--inset-bg)] hover:-translate-y-0.5 hover:border-gold",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function InsightStatusDot({
  tone,
  className,
}: {
  tone: InsightTone;
  className?: string;
}) {
  return <span className={cn("h-2 w-2 shrink-0 rounded-full", DOT_TONES[tone], className)} />;
}

export function InsightProgressBar({
  pct,
  barClassName = "bg-gradient-to-r from-emerald-400 to-gold",
  heightClass = "h-1.5",
  zeroDashed = false,
  animate = true,
}: {
  pct: number;
  barClassName?: string;
  heightClass?: string;
  zeroDashed?: boolean;
  animate?: boolean;
}) {
  const reduce = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, pct));

  return (
    <div
      className={cn(
        "relative flex-1 overflow-hidden rounded-full bg-[var(--track-bg)]",
        heightClass,
      )}
    >
      {clamped > 0 ? (
        <motion.div
          initial={animate && !reduce ? { width: 0 } : { width: `${clamped}%` }}
          animate={{ width: `${clamped}%` }}
          transition={
            animate && !reduce
              ? { duration: 0.55, ease: [0.22, 1, 0.36, 1] }
              : { duration: 0 }
          }
          className={cn("h-full rounded-full", barClassName)}
        />
      ) : zeroDashed ? (
        <div
          aria-hidden="true"
          className="h-full w-full rounded-full opacity-65 dark:opacity-45"
          style={{
            backgroundImage:
              "repeating-linear-gradient(90deg, var(--ring-dash) 0 6px, transparent 6px 12px)",
          }}
        />
      ) : null}
    </div>
  );
}

function fmtRatio(mult: number | null): string {
  if (mult == null) return "—";
  return `1 : ${mult.toFixed(1)}`;
}

function gradeStyle(grade: MonthPeriodGrade): {
  dotTone: InsightTone;
  pillTone: InsightTone;
  bar: string;
} {
  switch (grade) {
    case "Prime":
      return {
        dotTone: "emerald",
        pillTone: "emerald",
        bar: "bg-gradient-to-r from-emerald-400 to-gold",
      };
    case "Strong":
      return {
        dotTone: "gold",
        pillTone: "gold",
        bar: "bg-gold",
      };
    case "Mixed":
      return {
        dotTone: "blue",
        pillTone: "blue",
        bar: "bg-sky-400/70",
      };
    default:
      return {
        dotTone: "loss",
        pillTone: "loss",
        bar: "bg-rose-400/70",
      };
  }
}

function MetricTile({
  icon,
  iconTone,
  label,
  value,
  sub,
  tone = "neutral",
}: {
  icon: ReactNode;
  iconTone: InsightTone;
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "gold" | "good" | "bad";
}) {
  return (
    <div className="group rounded-[20px] border border-line bg-[var(--card-bg)] p-4 shadow-[var(--shadow-rest)] backdrop-blur-xl transition-[transform,border-color,box-shadow] duration-[180ms] hover:-translate-y-0.5 hover:border-gold hover:shadow-[var(--card-shadow-hover)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
          {label}
        </span>
        <InsightIconCircle tone={iconTone}>{icon}</InsightIconCircle>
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
  const tightestDays = useMemo(() => computeBacktestTightestDays(sessions, 4), [sessions]);
  const failureBreakdown = useMemo(() => computeBacktestFailureBreakdown(sessions), [sessions]);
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
  const worstDay = tightestDays[0] ?? null;
  const fmtSigned = (v: number) =>
    Math.abs(v) < 0.005 ? "$0" : `${v > 0 ? "+" : "−"}${formatMoney(Math.abs(v))}`;

  return (
    <div className="space-y-5">
      {/* 1. Best-Fit Prop Firm Hero */}
      {firmRec && (
        <InsightHeroCard>
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div className="min-w-0 flex-1">
              <InsightHeroBadge
                icon={<Trophy className="h-3.5 w-3.5 text-[var(--tone-amber)]" />}
                label="Best Fit"
                meta={`${firmRec.sessionsAnalyzed} evals`}
              />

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
                  <InsightChip key={tag} tone="gold" className="font-medium">
                    {tag}
                  </InsightChip>
                ))}
                <InsightChip tone="violet" className="font-medium">
                  Honest {firmRec.integrity.cleanSessions}/{firmRec.integrity.totalSessions}
                </InsightChip>
              </div>
            </div>

            {/* Compact KPI Cluster */}
            <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4">
              <InsightHeroStatBox
                label="Fit"
                value={String(firmRec.topPick.fitScore)}
                highlight
                valueTone="gold"
              />
              <InsightHeroStatBox
                label="Pass"
                value={`${Math.round(firmRec.topPick.passRatePct)}%`}
                valueTone="good"
              />
              <InsightHeroStatBox
                label="Survive"
                value={`${Math.round(firmRec.topPick.survivalRatePct)}%`}
              />
              <InsightHeroStatBox
                label="Spend:Gain"
                value={fmtRatio(firmRec.topPick.avgSpendToGain)}
                valueTone="gold"
              />
            </div>
          </div>

          {/* Runners-Up Strip */}
          {firmRec.runnersUp.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-line-soft pt-4 sm:grid-cols-3">
              {firmRec.runnersUp.map((r, i) => (
                <div
                  key={r.presetId}
                  className="flex items-center justify-between gap-2 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold"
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
                    <span className="rounded-full border border-line bg-[var(--card-bg)] px-2 py-0.5 text-[11px] font-semibold text-gold">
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
        </InsightHeroCard>
      )}

      {/* 2. Cadence & Survival 4-Tile Strip (matching Prop Insights) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          icon={<Flame className="h-3.5 w-3.5" />}
          iconTone="gold"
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
          icon={<Target className="h-3.5 w-3.5" />}
          iconTone="emerald"
          label="Good / Month"
          value={cadence.monthsActive > 0 ? cadence.avgGoodSetupsPerMonth.toFixed(1) : "—"}
          sub={`${cadence.totalGoodSetups} of ${cadence.totalTrades} trades`}
          tone="good"
        />
        <MetricTile
          icon={<Zap className="h-3.5 w-3.5" />}
          iconTone="blue"
          label="Good / Week"
          value={cadence.monthsActive > 0 ? cadence.avgGoodSetupsPerWeek.toFixed(1) : "—"}
          sub={`${cadence.monthsActive} ${cadence.monthsActive === 1 ? "mo" : "mos"} tracked`}
        />
        <MetricTile
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          iconTone={worstDay && worstDay.pnl < 0 ? "loss" : "violet"}
          label="Tightest Day"
          value={worstDay ? fmtSigned(worstDay.pnl) : "—"}
          sub={worstDay ? `${worstDay.date} · ${worstDay.trades}t` : "Clean record"}
          tone={worstDay && worstDay.pnl < 0 ? "bad" : "neutral"}
        />
      </div>

      {/* 2b. Tightest Days + What Ends Your Accounts (Prop Insights Parity) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<Zap className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Tightest Days"
            right="Worst sessions"
          />

          {tightestDays.length === 0 ? (
            <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-4 py-8 text-center text-[13px] text-faint">
              No closed trades recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {tightestDays.map((d) => (
                <InsightRowShell key={d.date} className="overflow-hidden">
                  <Link
                    href={`/backtesting/detail?id=${encodeURIComponent(d.sessionId)}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <InsightStatusDot
                        tone={d.pnl < 0 ? "loss" : d.pnl > 0 ? "emerald" : "neutral"}
                      />
                      <span className="font-semibold text-ink tabular-nums">{d.date}</span>
                    </div>
                    <InsightChip tone="neutral" className="px-2 py-0 text-[10.5px] font-medium">
                      {d.trades} {d.trades === 1 ? "trade" : "trades"}
                    </InsightChip>
                    <span
                      className={cn(
                        "min-w-[78px] text-right font-semibold tabular-nums",
                        d.pnl > 0 ? "text-profit" : d.pnl < 0 ? "text-loss" : "text-muted",
                      )}
                    >
                      {fmtSigned(d.pnl)}
                    </span>
                  </Link>
                </InsightRowShell>
              ))}
            </div>
          )}
        </InsightSectionCard>

        <InsightSectionCard>
          <InsightSectionHeader
            icon={<AlertIcon className="h-3.5 w-3.5" />}
            iconTone="loss"
            title="What Ends Your Accounts"
            right={`${failureBreakdown.total} ${failureBreakdown.total === 1 ? "failure" : "failures"}`}
          />

          {failureBreakdown.total === 0 ? (
            <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-4 py-8 text-center text-[13px] text-faint">
              No failed accounts recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {failureBreakdown.rows.map((r) => {
                const pct = Math.round((r.count / failureBreakdown.total) * 100);
                return (
                  <InsightRowShell key={r.label} className="px-4 py-3">
                    <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
                      <div className="flex items-center gap-2">
                        <InsightStatusDot tone={r.tone} />
                        <span className="font-medium text-ink">{r.label}</span>
                      </div>
                      <span className="text-[12px] font-semibold text-muted tabular-nums">
                        {r.count} of {failureBreakdown.total}
                      </span>
                    </div>
                    <InsightProgressBar
                      pct={pct}
                      barClassName={
                        r.tone === "loss"
                          ? "bg-gradient-to-r from-rose-400 to-amber-400"
                          : r.tone === "gold"
                            ? "bg-gold"
                            : "bg-muted/60"
                      }
                      zeroDashed
                    />
                  </InsightRowShell>
                );
              })}
            </div>
          )}
        </InsightSectionCard>
      </div>

      {/* 3. Month-by-Month & Weekly Setup Breakdown */}
      {cadence.months.length > 0 && (
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<CalendarDays className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Monthly & Weekly Setups"
            right={`${cadence.months.length} ${cadence.months.length === 1 ? "month" : "months"}`}
          />

          <div className="space-y-2">
            {cadence.months.map((m) => {
              const isOpen = expandedMonth === m.monthKey;
              const gs = gradeStyle(m.grade);
              const barPct = Math.max(8, Math.round((m.goodSetups / maxGoodSetups) * 100));
              const isBest = m.monthKey === bestKey && cadence.months.length > 1;
              const isLast = m.monthKey === lastKey && m.monthKey !== bestKey;

              return (
                <InsightRowShell key={m.monthKey} active={isOpen} className="overflow-hidden">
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
                      <InsightStatusDot tone={gs.dotTone} />
                      <span className="text-[14px] font-semibold text-ink tabular-nums">
                        {m.label}
                      </span>
                      {isBest && (
                        <InsightChip tone="gold" className="px-2 text-[10px]">
                          Best
                        </InsightChip>
                      )}
                      {isLast && (
                        <InsightChip tone="neutral" className="px-2 text-[10px] font-medium">
                          Latest
                        </InsightChip>
                      )}
                    </div>

                    {/* Setup Bar */}
                    <div className="hidden flex-1 items-center gap-2.5 md:flex">
                      <InsightProgressBar pct={barPct} barClassName={gs.bar} animate={false} />
                      <InsightChip tone={gs.pillTone} className="px-2 text-[10.5px]">
                        {m.grade}
                      </InsightChip>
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
                              className="rounded-[14px] border border-line-soft bg-surface/65 p-3 transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold"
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
                </InsightRowShell>
              );
            })}
          </div>
        </InsightSectionCard>
      )}
    </div>
  );
}
