"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import {
  computeExecutionMemoryAnalytics,
  formatDurationMs,
} from "@/lib/execution-memory";
import { formatMoney, formatPct, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  CardInfoButton,
  ClampedInfoPopover,
  MetricRing,
  OrderFlowCard,
  TINT_STYLE,
  useCountUp,
  type IconTint,
  type InfoPopoverPayload,
} from "@/components/progress/order-flow-primitives";

/* ------------------------------------------------------------------ */
/*  Helpers                                                            */
/* ------------------------------------------------------------------ */

function pnlTone(n: number): string {
  return n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted";
}

function scoreTone(score: number | null): string {
  if (score == null) return "text-muted";
  if (score >= 75) return "text-profit";
  if (score >= 55) return "text-gold";
  return "text-loss";
}

function formatAvgR(r: number | null | undefined): string {
  if (r == null || !Number.isFinite(r)) return "—";
  return `${r > 0 ? "+" : ""}${r.toFixed(2)}R`;
}

/* ------------------------------------------------------------------ */
/*  Icons (consistent 1.8 stroke language)                             */
/* ------------------------------------------------------------------ */

function IconShield({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9 4-.9 7-4.4 7-9V6l-7-3Z" />
      <path d="m9.2 12.2 2 2 3.8-4" />
    </svg>
  );
}

function IconLock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="5" y="11" width="14" height="10" rx="2.5" />
      <path d="M8 11V7.5a4 4 0 0 1 8 0V11" />
    </svg>
  );
}

function IconAlert({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3 2.8 19a1.2 1.2 0 0 0 1 1.8h16.4a1.2 1.2 0 0 0 1-1.8L12 3Z" />
      <path d="M12 9.5v4.5" />
      <circle cx="12" cy="17" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconPie({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M21 12A9 9 0 1 1 12 3v9h9Z" />
      <path d="M15 3.6A9 9 0 0 1 20.4 9H15V3.6Z" />
    </svg>
  );
}

function IconScale({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 4v16" />
      <path d="M5 8h14" />
      <path d="m7 8-2.5 6h5L7 8Z" />
      <path d="m17 8-2.5 6h5L17 8Z" />
    </svg>
  );
}

function IconTarget({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="4.5" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconWave({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  );
}

function IconSpark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m12 3-1.8 5.2a2 2 0 0 1-1.4 1.4L3.6 11.4l5.2 1.8a2 2 0 0 1 1.4 1.4L12 19.8l1.8-5.2a2 2 0 0 1 1.4-1.4l5.2-1.8-5.2-1.8a2 2 0 0 1-1.4-1.4L12 3Z" />
    </svg>
  );
}

function IconTrendUp({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m3 17 6-6 4 4 8-8" />
      <path d="M15 7h6v6" />
    </svg>
  );
}

function IconTrendDown({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m3 7 6 6 4-4 8 8" />
      <path d="M15 17h6v-6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Partial Exits Donut (zero hover popovers, zero sibling dimming)    */
/* ------------------------------------------------------------------ */

interface DonutSlice {
  id: "planned" | "neutral" | "fear";
  label: string;
  count: number;
  pnl: number;
  avgPnl: number;
  avgR: number | null;
  color: string;
  tint: IconTint;
}

function PartialsDonut({
  slices,
  total,
  visible,
  currency,
}: {
  slices: DonutSlice[];
  total: number;
  visible: boolean;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const shownTotal = useCountUp(total, visible, 480);

  const size = 148;
  const stroke = 18;
  const r = (size - stroke) / 2 - 6;
  const c = 2 * Math.PI * r;
  const gap = 4;

  const nonZero = slices.filter((s) => s.count > 0);
  let cursor = 0;
  const segments = nonZero.map((s) => {
    const frac = total > 0 ? s.count / total : 0;
    const rawLen = frac * c;
    const len = Math.max(0, rawLen - (nonZero.length > 1 ? gap : 0));
    const offset = -cursor;
    cursor += rawLen;
    return { ...s, len, offset };
  });

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-center">
      <div className="relative flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="overflow-visible -rotate-90" aria-hidden="true">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            strokeWidth={stroke}
            className="ap-ring-track"
          />
          {segments.map((seg) => (
            <circle
              key={seg.id}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={`${visible ? seg.len : 0} ${c}`}
              strokeDashoffset={seg.offset}
              style={{
                transition: reduce
                  ? undefined
                  : "stroke-dasharray 600ms cubic-bezier(0.2, 0.8, 0.2, 1)",
              }}
            />
          ))}
        </svg>

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="num text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
            {Math.round(shownTotal)}
          </span>
          <span className="mt-1 text-[11px] font-medium text-muted">Partials</span>
        </div>
      </div>

      <div className="grid w-full flex-1 grid-cols-1 gap-2">
        {slices.map((s) => (
          <div
            key={s.id}
            tabIndex={0}
            className="of-tile flex items-center justify-between gap-3 px-3.5 py-2.5 text-left"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ background: s.color }}
              />
              <span className="text-[13px] font-medium text-ink">{s.label}</span>
            </div>
            <div className="flex items-baseline gap-2.5">
              <span className="num text-[14px] font-semibold text-ink">{s.count}</span>
              <span className={cn("num text-[12px] font-semibold", s.count > 0 ? pnlTone(s.pnl) : "text-faint")}>
                {s.count > 0 ? formatSignedMoney(s.pnl, currency) : "—"}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main Reference Screen: Execution > Order Flow                      */
/* ------------------------------------------------------------------ */

export function ExecutionMemoryView({
  entries,
  currency,
}: {
  entries: JournalEntry[];
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const data = useMemo(() => computeExecutionMemoryAnalytics(entries), [entries]);

  const [slMode, setSlMode] = useState<"discipline" | "moves">("discipline");
  const [infoPopover, setInfoPopover] = useState<InfoPopoverPayload | null>(null);

  const closePopover = useCallback(() => setInfoPopover(null), []);

  // Order SL Discipline tiles as: Trailed/BE, Untouched, Widened
  const slDisciplineTiles = useMemo(() => {
    const byLabel = new Map(data.slBehaviorBuckets.map((b) => [b.label, b]));
    const trailed = byLabel.get("Trailed / BE only") ?? {
      label: "Trailed / BE only",
      count: 0,
      wins: 0,
      winRate: 0,
      totalPnl: 0,
      avgPnl: 0,
      avgR: null,
    };
    const untouched = byLabel.get("Untouched SL") ?? {
      label: "Untouched SL",
      count: 0,
      wins: 0,
      winRate: 0,
      totalPnl: 0,
      avgPnl: 0,
      avgR: null,
    };
    const widened = byLabel.get("Widened SL") ?? {
      label: "Widened SL",
      count: 0,
      wins: 0,
      winRate: 0,
      totalPnl: 0,
      avgPnl: 0,
      avgR: null,
    };
    return [
      { id: "trailed", shortLabel: "Trailed / BE", bucket: trailed, tint: "emerald" as IconTint, ringColor: "var(--profit)", icon: "shield" as const },
      { id: "untouched", shortLabel: "Untouched", bucket: untouched, tint: "blue" as IconTint, ringColor: "var(--gold)", icon: "lock" as const },
      { id: "widened", shortLabel: "Widened", bucket: widened, tint: "rose" as IconTint, ringColor: "var(--loss)", icon: "alert" as const },
    ];
  }, [data.slBehaviorBuckets]);

  const slMoveTiles = useMemo(() => {
    const tints: IconTint[] = ["blue", "emerald", "gold"];
    const colors = ["var(--gold)", "var(--profit)", "var(--info)"];
    return data.slFrequencyBuckets.map((bucket, idx) => ({
      id: `moves-${idx}`,
      shortLabel: bucket.label,
      bucket,
      tint: tints[idx] ?? "gold",
      ringColor: colors[idx] ?? "var(--gold)",
      icon: idx === 1 ? ("shield" as const) : idx === 0 ? ("lock" as const) : ("alert" as const),
    }));
  }, [data.slFrequencyBuckets]);

  const activeSlTiles = slMode === "discipline" ? slDisciplineTiles : slMoveTiles;

  const partialSlices: DonutSlice[] = useMemo(() => {
    const ps = data.partialsSummary;
    return [
      {
        id: "planned",
        label: "Planned",
        count: ps.plannedCount,
        pnl: ps.plannedPnl,
        avgPnl: ps.plannedCount > 0 ? ps.plannedPnl / ps.plannedCount : 0,
        avgR: ps.plannedAvgR,
        color: "var(--profit)",
        tint: "emerald",
      },
      {
        id: "neutral",
        label: "Neutral",
        count: ps.neutralCount,
        pnl: ps.neutralPnl,
        avgPnl: ps.neutralCount > 0 ? ps.neutralPnl / ps.neutralCount : 0,
        avgR: ps.neutralAvgR,
        color: "var(--gold)",
        tint: "gold",
      },
      {
        id: "fear",
        label: "Fear",
        count: ps.fearCount,
        pnl: ps.fearPnl,
        avgPnl: ps.fearCount > 0 ? ps.fearPnl / ps.fearCount : 0,
        avgR: ps.fearAvgR,
        color: "var(--loss)",
        tint: "rose",
      },
    ];
  }, [data.partialsSummary]);

  if (data.trackedCount === 0) {
    return (
      <OrderFlowCard index={0} className="flex flex-col items-center px-8 py-14 text-center">
        {() => (
          <>
            <div
              className="of-card-icon flex h-12 w-12 items-center justify-center rounded-2xl"
              style={TINT_STYLE.gold}
            >
              <IconWave className="h-5 w-5" />
            </div>
            <p className="mt-4 text-[17px] font-semibold tracking-[-0.02em] text-ink">
              No execution memory yet
            </p>
            <p className="mt-2 max-w-[44ch] text-[13.5px] leading-relaxed text-muted">
              Trades synced from EdgeBook automatically record stop moves, partials, scaling, and MFE/MAE in New York time.
            </p>
            <Link
              href="/journal"
              className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-gold-strong px-5 py-2 text-[13px] font-semibold text-on-gold transition hover:opacity-90"
            >
              Open Journal
              <span aria-hidden className="text-[13px] leading-none">↗</span>
            </Link>
          </>
        )}
      </OrderFlowCard>
    );
  }

  // Runner saved vs left on table gauge percentages
  const runnerTotal = data.partialsSummary.runnerSavedCount + data.partialsSummary.runnerLeftCount;
  const runnerSavedPct = runnerTotal > 0 ? (data.partialsSummary.runnerSavedCount / runnerTotal) * 100 : 50;
  const runnerLeftPct = runnerTotal > 0 ? (data.partialsSummary.runnerLeftCount / runnerTotal) * 100 : 50;

  // Scaling balance percentages
  const scaleTotal = data.scaleInSummary.convictionCount + data.scaleInSummary.averagingCount;
  const profitAddPct = scaleTotal > 0 ? (data.scaleInSummary.convictionCount / scaleTotal) * 100 : 50;
  const ddAddPct = scaleTotal > 0 ? (data.scaleInSummary.averagingCount / scaleTotal) * 100 : 50;

  // Excursion diverging gauge percentages
  const absMae = Math.abs(data.excursionSummary.avgMaeMoney ?? 0);
  const absMfe = Math.abs(data.excursionSummary.avgMfeMoney ?? 0);
  const excMax = Math.max(absMae, absMfe, 1);
  const maeBarPct = Math.min(100, (absMae / excMax) * 100);
  const mfeBarPct = Math.min(100, (absMfe / excMax) * 100);

  return (
    <div className="space-y-5">
      <ClampedInfoPopover payload={infoPopover} onClose={closePopover} />

      {/* Top 4 KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <KpiOrderFlowCard
          index={0}
          label="Tracked trades"
          value={data.trackedCount}
          format={(n) => `${Math.round(n)}`}
          tint="blue"
          icon={<IconWave className="h-4 w-4" />}
          infoTitle="Tracked executions"
          infoDesc={`${data.autoCapturedCount} auto-captured out of ${data.totalEntries} trades in your active filter scope.`}
          activeInfoId={infoPopover?.id ?? null}
          onToggleInfo={setInfoPopover}
        />
        <KpiOrderFlowCard
          index={1}
          label="SL moves / trade"
          value={data.avgSlMovesPerTrade}
          format={(n) => n.toFixed(2)}
          tint="gold"
          icon={<IconShield className="h-4 w-4" />}
          infoTitle="Stop-loss activity"
          infoDesc={`${data.totalSlMoves} total stop moves · avg gap ${formatDurationMs(data.avgSlMoveGapMs)} · ${data.widenedSlTradeCount} widened.`}
          activeInfoId={infoPopover?.id ?? null}
          onToggleInfo={setInfoPopover}
        />
        <KpiOrderFlowCard
          index={2}
          label="Partials / adds"
          value={data.partialsSummary.totalPartials}
          format={(n) => `${Math.round(n)} / ${data.scaleInSummary.totalScaleIns}`}
          tint="teal"
          icon={<IconPie className="h-4 w-4" />}
          infoTitle="Partials & scale-ins"
          infoDesc={`${data.partialsSummary.plannedCount} planned & ${data.partialsSummary.fearCount} fear partials · ${data.scaleInSummary.convictionCount} adds in profit.`}
          activeInfoId={infoPopover?.id ?? null}
          onToggleInfo={setInfoPopover}
        />
        <KpiOrderFlowCard
          index={3}
          label="Execution score"
          value={data.disciplineSummary.avgScore ?? 0}
          format={(n) => (data.disciplineSummary.avgScore != null ? `${Math.round(n)}/100` : "—")}
          valueClassName={scoreTone(data.disciplineSummary.avgScore)}
          tint="violet"
          icon={<IconSpark className="h-4 w-4" />}
          infoTitle="Average execution discipline"
          infoDesc={`${data.disciplineSummary.ruleBrokenCount} rule breaks and ${data.disciplineSummary.chokedTradeCount} choked trades across ${data.disciplineSummary.scoredCount} scored executions.`}
          activeInfoId={infoPopover?.id ?? null}
          onToggleInfo={setInfoPopover}
        />
      </div>

      {/* CARD 1: Merged Stop Loss (Discipline + Moves toggle) */}
      <OrderFlowCard index={4} aria-label="Stop loss management" className="p-5 sm:p-6">
        {(visible) => (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={TINT_STYLE.emerald}
                >
                  <IconShield className="h-[18px] w-[18px]" />
                </div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                    Stop loss
                  </h2>
                  <CardInfoButton
                    id="info-sl"
                    title="Stop loss discipline & moves"
                    description={`1st move avg ${formatDurationMs(data.avgTimeToFirstSlMs)} · avg gap ${formatDurationMs(data.avgSlMoveGapMs)}. Untouched SL collects fast stop-outs before a trail occurs, so treat win rates here as descriptive rather than causal.`}
                    rows={activeSlTiles.map((t) => ({
                      label: `${t.shortLabel} (${t.bucket.count}T)`,
                      value:
                        t.bucket.count > 0
                          ? `${formatSignedMoney(t.bucket.avgPnl, currency)}/t · ${formatAvgR(t.bucket.avgR)}`
                          : "—",
                      tone:
                        t.bucket.avgPnl > 0
                          ? "profit"
                          : t.bucket.avgPnl < 0
                            ? "loss"
                            : "neutral",
                    }))}
                    activeId={infoPopover?.id ?? null}
                    onToggle={setInfoPopover}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2.5">
                <span className="num hidden rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted sm:inline-flex">
                  1st move {formatDurationMs(data.avgTimeToFirstSlMs)}
                </span>

                {/* Sliding segmented toggle: Discipline | Moves */}
                <div
                  role="tablist"
                  aria-label="Stop loss view mode"
                  className="inline-flex items-center rounded-full bg-ink/[0.055] p-1"
                >
                  {(
                    [
                      { id: "discipline", label: "Discipline" },
                      { id: "moves", label: "Moves" },
                    ] as const
                  ).map((tab) => {
                    const selected = slMode === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => {
                          setSlMode(tab.id);
                          closePopover();
                        }}
                        className={cn(
                          "relative isolate rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                          selected ? "text-on-gold" : "text-muted hover:text-ink",
                        )}
                      >
                        {selected ? (
                          <motion.span
                            layoutId="of-sl-mode-pill"
                            transition={
                              reduce
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 500, damping: 34 }
                            }
                            className="ap-thumb"
                          />
                        ) : null}
                        <span className="relative z-10">{tab.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={slMode}
                initial={reduce ? false : { opacity: 0, x: slMode === "moves" ? 10 : -10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, x: slMode === "moves" ? -10 : 10 }}
                transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
                className="grid grid-cols-1 gap-3.5 md:grid-cols-3"
              >
                {activeSlTiles.map((tile) => {
                  const b = tile.bucket;
                  const lowData = b.count > 0 && b.count < 20;

                  return (
                    <div
                      key={tile.id}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex flex-col justify-between gap-4 p-4 text-left",
                        lowData && "border-dashed",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                            style={TINT_STYLE[tile.tint]}
                          >
                            {tile.icon === "shield" ? (
                              <IconShield className="h-4 w-4" />
                            ) : tile.icon === "lock" ? (
                              <IconLock className="h-4 w-4" />
                            ) : (
                              <IconAlert className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-[13.5px] font-semibold text-ink">
                              {tile.shortLabel}
                            </p>
                            <p className="num text-[11px] text-faint">
                              {b.count} trade{b.count === 1 ? "" : "s"}
                              {lowData ? " · low data" : ""}
                            </p>
                          </div>
                        </div>

                        <MetricRing
                          pct={b.count > 0 ? b.winRate * 100 : 0}
                          size={48}
                          stroke={4}
                          color={tile.ringColor}
                          visible={visible}
                        />
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p
                          className={cn(
                            "num text-[24px] font-semibold leading-none tracking-[-0.03em]",
                            b.count > 0 ? pnlTone(b.totalPnl) : "text-faint",
                          )}
                        >
                          {b.count > 0 ? formatSignedMoney(b.totalPnl, currency) : "—"}
                        </p>
                        {b.count > 0 ? (
                          <span className="num text-[11.5px] font-medium text-faint">
                            {formatSignedMoney(b.avgPnl, currency)}/t
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </motion.div>
            </AnimatePresence>
          </>
        )}
      </OrderFlowCard>

      {/* CARD 2 (Partial exits) & CARD 3 (Scaling) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CARD 2: Partial exits */}
        <OrderFlowCard index={5} aria-label="Partial exits" className="flex flex-col justify-between p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.teal}
                  >
                    <IconPie className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Partial exits
                    </h2>
                    <CardInfoButton
                      id="info-partials"
                      title="Partial exits"
                      description={`Planned target partials vs neutral and fear partials. 1st partial avg: ${formatDurationMs(data.partialsSummary.avgTimeToFirstPartialMs)}.`}
                      rows={partialSlices.map((s) => ({
                        label: `${s.label} (${s.count})`,
                        value:
                          s.count > 0
                            ? `${formatSignedMoney(s.avgPnl, currency)}/t · ${formatAvgR(s.avgR)}`
                            : "—",
                        tone: s.avgPnl > 0 ? "profit" : s.avgPnl < 0 ? "loss" : "neutral",
                      }))}
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  {data.partialsSummary.tradesWithPartials} trades
                </span>
              </div>

              {data.partialsSummary.totalPartials === 0 ? (
                <p className="py-8 text-center text-[13px] text-muted">
                  No partial exits recorded yet.
                </p>
              ) : (
                <div className="space-y-5">
                  <PartialsDonut
                    slices={partialSlices}
                    total={data.partialsSummary.totalPartials}
                    visible={visible}
                    currency={currency}
                  />

                  {/* Runner saved vs left on table — two-sided gauge */}
                  <div className="rounded-2xl bg-ink/[0.03] p-3.5">
                    <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                      <span className="font-medium text-profit">
                        Runner saved <span className="num font-semibold">{data.partialsSummary.runnerSavedCount}</span>
                      </span>
                      <span className="num text-[11px] text-faint">
                        1st avg {formatDurationMs(data.partialsSummary.avgTimeToFirstPartialMs)}
                      </span>
                      <span className="font-medium text-gold">
                        <span className="num font-semibold">{data.partialsSummary.runnerLeftCount}</span> left on table
                      </span>
                    </div>

                    <div className="flex h-2.5 w-full items-center gap-1.5 overflow-hidden rounded-full bg-ink/[0.05] p-0.5">
                      <div
                        className="h-full rounded-l-full bg-profit"
                        style={{
                          width: `${runnerSavedPct}%`,
                          transformOrigin: "left center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 520ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                      <div
                        className="h-full rounded-r-full bg-gold-strong"
                        style={{
                          width: `${runnerLeftPct}%`,
                          transformOrigin: "right center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 520ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </OrderFlowCard>

        {/* CARD 3: Scaling (Two facing panels + center balance bar) */}
        <OrderFlowCard index={6} aria-label="Quantity adding and scaling" className="flex flex-col justify-between p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.violet}
                  >
                    <IconScale className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Scaling
                    </h2>
                    <CardInfoButton
                      id="info-scaling"
                      title="Scaling behavior"
                      description="Compares conviction adds taken in profit against averaging adds taken in drawdown."
                      rows={[
                        {
                          label: `In profit (${data.scaleInSummary.convictionTradeCount}T · ${Math.round(data.scaleInSummary.convictionWinRate * 100)}%)`,
                          value: `${formatAvgR(data.scaleInSummary.convictionAvgR)}`,
                          tone: (data.scaleInSummary.convictionAvgR ?? 0) >= 0 ? "profit" : "loss",
                        },
                        {
                          label: `In drawdown (${data.scaleInSummary.averagingTradeCount}T · ${Math.round(data.scaleInSummary.averagingWinRate * 100)}%)`,
                          value: `${formatAvgR(data.scaleInSummary.averagingAvgR)}`,
                          tone: (data.scaleInSummary.averagingAvgR ?? 0) >= 0 ? "profit" : "loss",
                        },
                      ]}
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  {data.scaleInSummary.tradesWithScaleIns} trades
                </span>
              </div>

              {data.scaleInSummary.totalScaleIns === 0 ? (
                <p className="py-8 text-center text-[13px] text-muted">
                  No quantity adds recorded yet.
                </p>
              ) : (
                <div className="flex flex-1 flex-col justify-between gap-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div
                      tabIndex={0}
                      className="of-tile flex flex-col justify-between gap-4 p-4 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-ink">Adds in profit</span>
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-full"
                          style={TINT_STYLE.emerald}
                        >
                          <IconTrendUp className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <div>
                        <p className="num text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
                          {data.scaleInSummary.convictionCount}
                        </p>
                        <p className={cn("num mt-2 text-[15px] font-semibold", pnlTone(data.scaleInSummary.convictionTradesPnl))}>
                          {formatSignedMoney(data.scaleInSummary.convictionTradesPnl, currency)}
                        </p>
                      </div>
                    </div>

                    <div
                      tabIndex={0}
                      className="of-tile flex flex-col justify-between gap-4 p-4 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12.5px] font-semibold text-ink">Adds in drawdown</span>
                        <span
                          className="flex h-7 w-7 items-center justify-center rounded-full"
                          style={TINT_STYLE.rose}
                        >
                          <IconTrendDown className="h-3.5 w-3.5" />
                        </span>
                      </div>
                      <div>
                        <p className="num text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
                          {data.scaleInSummary.averagingCount}
                        </p>
                        <p className={cn("num mt-2 text-[15px] font-semibold", pnlTone(data.scaleInSummary.averagingTradesPnl))}>
                          {formatSignedMoney(data.scaleInSummary.averagingTradesPnl, currency)}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Center balance bar */}
                  <div className="rounded-2xl bg-ink/[0.03] p-3.5">
                    <div className="mb-2 flex items-center justify-between text-[12px]">
                      <span className="num font-semibold text-profit">{Math.round(profitAddPct)}% profit</span>
                      <span className="num text-[11px] text-muted">
                        Scaled <strong className="text-ink">{formatPct(data.scaleInSummary.scaledWinRate, 0)}</strong> · Single{" "}
                        <strong className="text-ink">{formatPct(data.scaleInSummary.unscaledWinRate, 0)}</strong>
                      </span>
                      <span className="num font-semibold text-loss">{Math.round(ddAddPct)}% drawdown</span>
                    </div>
                    <div className="flex h-2.5 w-full items-center gap-1.5 overflow-hidden rounded-full bg-ink/[0.05] p-0.5">
                      <div
                        className="h-full rounded-l-full bg-profit"
                        style={{
                          width: `${profitAddPct}%`,
                          transformOrigin: "left center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 520ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                      <div
                        className="h-full rounded-r-full bg-loss"
                        style={{
                          width: `${ddAddPct}%`,
                          transformOrigin: "right center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 520ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </OrderFlowCard>
      </div>

      {/* CARD 4 (TP changes) & CARD 5 (Excursion) */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CARD 4: TP changes */}
        <OrderFlowCard index={7} aria-label="Take profit changes" className="flex flex-col justify-between p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.gold}
                  >
                    <IconTarget className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      TP changes
                    </h2>
                    <CardInfoButton
                      id="info-tp"
                      title="Take-profit modifications"
                      description="Compares trades where you adjusted your target against trades left at the original TP."
                      rows={[
                        {
                          label: `TP modified (${data.tpSummary.tradesWithTpMoves}T)`,
                          value: `${formatSignedMoney(data.tpSummary.movedTpAvgPnl, currency)}/t · ${formatAvgR(data.tpSummary.movedTpAvgR)}`,
                          tone: data.tpSummary.movedTpAvgPnl >= 0 ? "profit" : "loss",
                        },
                        {
                          label: `TP untouched (${data.tpSummary.untouchedTpCount}T)`,
                          value: `${formatSignedMoney(data.tpSummary.untouchedTpAvgPnl, currency)}/t · ${formatAvgR(data.tpSummary.untouchedTpAvgR)}`,
                          tone: data.tpSummary.untouchedTpAvgPnl >= 0 ? "profit" : "loss",
                        },
                      ]}
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  {data.tpSummary.totalTpMoves} moves
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      id: "moved" as const,
                      label: "TP modified",
                      count: data.tpSummary.tradesWithTpMoves,
                      pnl: data.tpSummary.movedTpPnl,
                      avgPnl: data.tpSummary.movedTpAvgPnl,
                      winRate: data.tpSummary.movedTpWinRate,
                      ringColor: "var(--gold)",
                    },
                    {
                      id: "untouched" as const,
                      label: "TP untouched",
                      count: data.tpSummary.untouchedTpCount,
                      pnl: data.tpSummary.untouchedTpPnl,
                      avgPnl: data.tpSummary.untouchedTpAvgPnl,
                      winRate: data.tpSummary.untouchedTpWinRate,
                      ringColor: "var(--profit)",
                    },
                  ] as const
                ).map((item) => {
                  const lowData = item.count > 0 && item.count < 20;

                  return (
                    <div
                      key={item.id}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex flex-col justify-between gap-4 p-4 text-left",
                        lowData && "border-dashed",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-ink">{item.label}</p>
                          <p className="num mt-0.5 text-[11px] text-faint">
                            {item.count} trades{lowData ? " · low data" : ""}
                          </p>
                        </div>
                        <MetricRing
                          pct={item.count > 0 ? item.winRate * 100 : 0}
                          size={50}
                          stroke={4.2}
                          color={item.ringColor}
                          visible={visible}
                        />
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className={cn("num text-[24px] font-semibold leading-none tracking-[-0.03em]", item.count > 0 ? pnlTone(item.pnl) : "text-faint")}>
                          {item.count > 0 ? formatSignedMoney(item.pnl, currency) : "—"}
                        </p>
                        {item.count > 0 ? (
                          <span className="num text-[11.5px] font-medium text-faint">
                            {formatSignedMoney(item.avgPnl, currency)}/t
                          </span>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </OrderFlowCard>

        {/* CARD 5: Excursion (Diverging MAE <-> MFE gauge + Capture & Time-in-profit rings) */}
        <OrderFlowCard index={8} aria-label="Excursion and profit capture" className="flex flex-col justify-between p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.blue}
                  >
                    <IconWave className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Excursion
                    </h2>
                    <CardInfoButton
                      id="info-excursion"
                      title="MAE ↔ MFE & profit capture"
                      description={`Capture efficiency is dollar-weighted across ${data.excursionSummary.winnerExcursionCount} winning trades (sum of realized profit ÷ sum of peak MFE), bounded 0–100%.`}
                      rows={[
                        {
                          label: "Avg MAE (Drawdown)",
                          value: data.excursionSummary.avgMaeMoney != null ? `-${formatMoney(absMae, currency)}` : "—",
                          tone: "loss",
                        },
                        {
                          label: "Avg MFE (Peak)",
                          value: data.excursionSummary.avgMfeMoney != null ? `+${formatMoney(absMfe, currency)}` : "—",
                          tone: "profit",
                        },
                        {
                          label: "Tracked trades",
                          value: `${data.excursionSummary.tradesWithExcursion}`,
                        },
                      ]}
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                {data.excursionSummary.avgGivebackMoney != null ? (
                  <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                    Giveback {formatMoney(data.excursionSummary.avgGivebackMoney, currency)}
                  </span>
                ) : null}
              </div>

              <div className="space-y-4">
                {/* Diverging MAE <-> MFE Gauge */}
                <div className="rounded-2xl bg-ink/[0.03] p-4">
                  <div className="mb-2.5 flex items-baseline justify-between gap-2">
                    <div className="text-left">
                      <span className="block text-[10.5px] font-medium text-faint">Avg MAE</span>
                      <span className="num text-[18px] font-semibold text-loss">
                        {data.excursionSummary.avgMaeMoney != null
                          ? `-${formatMoney(absMae, currency)}`
                          : "—"}
                      </span>
                    </div>

                    <span className="num text-[10.5px] font-medium text-faint">0</span>

                    <div className="text-right">
                      <span className="block text-[10.5px] font-medium text-faint">Avg MFE</span>
                      <span className="num text-[18px] font-semibold text-profit">
                        {data.excursionSummary.avgMfeMoney != null
                          ? `+${formatMoney(absMfe, currency)}`
                          : "—"}
                      </span>
                    </div>
                  </div>

                  {/* Center-anchored diverging track */}
                  <div className="grid grid-cols-[1fr_2px_1fr] items-center gap-1.5">
                    <div className="flex h-3 justify-end overflow-hidden rounded-l-full bg-ink/[0.05]">
                      <div
                        className="h-full rounded-l-full bg-loss"
                        style={{
                          width: `${maeBarPct}%`,
                          transformOrigin: "right center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 540ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                    </div>
                    <div className="h-5 w-[2px] rounded-full bg-gold/60" />
                    <div className="flex h-3 justify-start overflow-hidden rounded-r-full bg-ink/[0.05]">
                      <div
                        className="h-full rounded-r-full bg-profit"
                        style={{
                          width: `${mfeBarPct}%`,
                          transformOrigin: "left center",
                          transform: visible ? "scaleX(1)" : "scaleX(0)",
                          transition: reduce
                            ? undefined
                            : "transform 540ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                        }}
                      />
                    </div>
                  </div>
                </div>

                {/* Capture efficiency & Time in profit as rings */}
                <div className="grid grid-cols-2 gap-3">
                  <div tabIndex={0} className="of-tile flex items-center gap-3.5 px-4 py-3">
                    <MetricRing
                      pct={data.excursionSummary.avgCaptureEfficiencyPct ?? 0}
                      size={52}
                      stroke={4.5}
                      color="var(--profit)"
                      visible={visible}
                    />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-ink">Capture</p>
                      <p className="num mt-0.5 text-[11px] text-faint">
                        {data.excursionSummary.winnerExcursionCount} winners
                      </p>
                    </div>
                  </div>

                  <div tabIndex={0} className="of-tile flex items-center gap-3.5 px-4 py-3">
                    <MetricRing
                      pct={data.excursionSummary.avgTimeInProfitPct ?? 0}
                      size={52}
                      stroke={4.5}
                      color="var(--gold)"
                      visible={visible}
                    />
                    <div className="min-w-0">
                      <p className="text-[12.5px] font-semibold text-ink">Time in profit</p>
                      <p className="num mt-0.5 text-[11px] text-faint">
                        {data.excursionSummary.tradesWithExcursion} tracked
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </OrderFlowCard>
      </div>

      {/* Detected Execution Patterns */}
      {data.disciplineSummary.tagBreakdown.length > 0 ? (
        <OrderFlowCard index={9} aria-label="Detected execution patterns" className="p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.gold}
                  >
                    <IconSpark className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Detected patterns
                    </h2>
                    <CardInfoButton
                      id="info-patterns"
                      title="Detected execution patterns"
                      description="Behavioral signals automatically tagged from your live order flow."
                      rows={data.disciplineSummary.tagBreakdown.slice(0, 5).map((r) => ({
                        label: `${r.label} (${r.count}T)`,
                        value: `${formatSignedMoney(r.avgPnl, currency)}/t · ${formatAvgR(r.avgR)}`,
                        tone: r.avgPnl > 0 ? "profit" : r.avgPnl < 0 ? "loss" : "neutral",
                      }))}
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>
                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  {data.disciplineSummary.tagBreakdown.length} signals
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {data.disciplineSummary.tagBreakdown.map((row) => {
                  const lowData = row.count < 20;

                  return (
                    <div
                      key={row.tag}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex items-center justify-between gap-3 px-4 py-3.5 text-left",
                        lowData && "border-dashed",
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13.5px] font-semibold text-ink">{row.label}</p>
                        <p className={cn("num mt-1 text-[17px] font-semibold leading-none", pnlTone(row.totalPnl))}>
                          {formatSignedMoney(row.totalPnl, currency)}
                        </p>
                        <p className="num mt-1 text-[11px] text-faint">
                          {row.count}T{lowData ? " · low data" : ""}
                        </p>
                      </div>
                      <MetricRing
                        pct={row.winRate * 100}
                        size={46}
                        stroke={3.8}
                        color={row.totalPnl >= 0 ? "var(--profit)" : "var(--loss)"}
                        visible={visible}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </OrderFlowCard>
      ) : null}

    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Compact Top KPI OrderFlow Card                                     */
/* ------------------------------------------------------------------ */

function KpiOrderFlowCard({
  index,
  label,
  value,
  format,
  valueClassName,
  tint,
  icon,
  infoTitle,
  infoDesc,
  activeInfoId,
  onToggleInfo,
}: {
  index: number;
  label: string;
  value: number;
  format: (n: number) => string;
  valueClassName?: string;
  tint: IconTint;
  icon: ReactNode;
  infoTitle: string;
  infoDesc: string;
  activeInfoId: string | null;
  onToggleInfo: (p: InfoPopoverPayload | null) => void;
}) {
  return (
    <OrderFlowCard index={index} className="p-4 sm:p-5">
      {(visible) => (
        <div className="flex flex-col justify-between gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <span
                className="of-card-icon flex h-7 w-7 shrink-0 items-center justify-center rounded-lg"
                style={TINT_STYLE[tint]}
              >
                {icon}
              </span>
              <span className="truncate text-[12px] font-medium text-muted">{label}</span>
            </div>
            <CardInfoButton
              id={`kpi-info-${index}`}
              title={infoTitle}
              description={infoDesc}
              activeId={activeInfoId}
              onToggle={onToggleInfo}
            />
          </div>

          <KpiCountValue
            value={value}
            visible={visible}
            format={format}
            className={valueClassName}
          />
        </div>
      )}
    </OrderFlowCard>
  );
}

function KpiCountValue({
  value,
  visible,
  format,
  className,
}: {
  value: number;
  visible: boolean;
  format: (n: number) => string;
  className?: string;
}) {
  const shown = useCountUp(value, visible, 500);
  return (
    <p
      className={cn(
        "num text-[26px] font-semibold leading-none tracking-[-0.03em] text-ink sm:text-[28px]",
        className,
      )}
    >
      {format(shown)}
    </p>
  );
}
