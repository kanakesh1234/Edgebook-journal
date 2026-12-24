"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry, TradePlan } from "@/lib/types";
import type { StatUnit } from "@/lib/stats";
import {
  computeAllPlanDimensionSummaries,
  computeTradeGapSummary,
  type BiasAnalyticsDimension,
  type BiasReadSnapshotMode,
  type BiasSliceRow,
  type PlanDimensionCardSummary,
  type TradeGapSummary,
} from "@/lib/bias-analytics";
import {
  InsightChip,
  InsightHeroBadge,
  InsightIconCircle,
  InsightSectionCard,
} from "@/components/backtesting/backtesting-insights";
import { formatGapShort } from "@/lib/trade-timing";
import { formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Constants & Category Grouping                                      */
/* ------------------------------------------------------------------ */

const MIN_RELIABLE_TRADES = 20;

export type ContextTabId = "setup" | "timing" | "market" | "smt";

interface ContextTabMeta {
  id: ContextTabId;
  label: string;
}

const CONTEXT_TABS: ContextTabMeta[] = [
  { id: "setup", label: "Setup" },
  { id: "timing", label: "Timing" },
  { id: "market", label: "Market" },
  { id: "smt", label: "SMT" },
];

function classifyDimensionTab(id: BiasAnalyticsDimension): ContextTabId {
  if (id.startsWith("custom:")) return "setup";
  switch (id) {
    case "setup_quality":
    case "pd_array":
    case "liquidity_side":
    case "liquidity_ref":
    case "delivery":
    case "execution_state":
    case "first_pfvg":
      return "setup";

    case "trade_index_of_day":
    case "trade_gap_bucket":
    case "kill_zone":
    case "session_context":
    case "ny_manipulation":
    case "macro_timing":
      return "timing";

    case "smt_confluence":
    case "large_smt_presence":
    case "large_smt_direction":
    case "large_smt_timeframe":
    case "large_smt_pair":
    case "large_smt_validity":
    case "small_smt":
      return "smt";

    case "daily_bias":
    case "market_phase":
    case "htf_timeframes":
    case "market_structure":
    case "po3":
    case "macro_exposure":
    case "macro_impact":
    case "macro_family":
    default:
      return "market";
  }
}

/* ------------------------------------------------------------------ */
/*  Formatting Helpers                                                 */
/* ------------------------------------------------------------------ */

function formatSignedR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

function formatMetricValue(
  value: number,
  unit: StatUnit,
  currency: CurrencyCode,
  compact = true,
): string {
  if (unit === "r") return formatSignedR(value);
  return formatSignedMoney(value, currency, { compact });
}

function formatAvgPerTrade(
  row: BiasSliceRow,
  unit: StatUnit,
  currency: CurrencyCode,
): string {
  if (unit === "r") {
    return row.avgR != null ? `${formatSignedR(row.avgR)}/t` : "—";
  }
  return `${formatSignedMoney(row.avgPnl, currency, { compact: Math.abs(row.avgPnl) >= 1000 })}/t`;
}

/* ------------------------------------------------------------------ */
/*  Icons                                                              */
/* ------------------------------------------------------------------ */

function EdgeArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7 17 17 7" />
      <path d="M9 7h8v8" />
    </svg>
  );
}

function LeakArrowIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="m7 7 10 10" />
      <path d="M17 9v8H9" />
    </svg>
  );
}

function LowDataIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="6.25" strokeDasharray="2.4 2" />
      <path d="M8 5.2v3.3" />
      <circle cx="8" cy="10.9" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Animated Small Win-Rate Ring                                       */
/* ------------------------------------------------------------------ */

function WinRateRing({
  winRate,
  size = 42,
  stroke = 3.5,
  muted = false,
  tone,
}: {
  winRate: number;
  size?: number;
  stroke?: number;
  muted?: boolean;
  tone: "profit" | "loss" | "neutral";
}) {
  const reduce = useReducedMotion();
  const pct = Math.max(0, Math.min(100, Math.round(winRate * 100)));
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const targetOffset = c * (1 - pct / 100);

  const strokeColor = muted
    ? "var(--faint)"
    : tone === "profit"
      ? "var(--profit)"
      : tone === "loss"
        ? "var(--loss)"
        : "var(--gold)";

  return (
    <div
      className="relative grid shrink-0 place-items-center"
      style={{ width: size, height: size }}
      aria-label={`${pct}% win rate`}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden="true"
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track-bg)"
          strokeWidth={stroke}
        />
        <motion.circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={strokeColor}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? { strokeDashoffset: targetOffset } : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: targetOffset }}
          transition={
            reduce
              ? { duration: 0 }
              : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }
          }
        />
      </svg>
      <span className="num absolute text-[11px] font-semibold tracking-tight text-ink">
        {pct}%
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Hero Edge / Leaks Computation (avg P&L per trade, >= 20 trades)    */
/* ------------------------------------------------------------------ */

interface RankedCondition {
  id: string;
  dimensionId: BiasAnalyticsDimension;
  dimensionLabel: string;
  tab: ContextTabId;
  row: BiasSliceRow;
  rankMetric: number;
}

function buildEdgeAndLeaks(
  cards: PlanDimensionCardSummary[],
  unit: StatUnit,
): { edge: RankedCondition[]; leaks: RankedCondition[] } {
  const candidates: RankedCondition[] = [];

  for (const card of cards) {
    // Ignore 1-option constant categories (e.g. Kill Zone when all trades share one session)
    if (card.rows.length <= 1) continue;
    for (const row of card.rows) {
      if (row.trades < MIN_RELIABLE_TRADES) continue;
      const rankMetric = unit === "r" ? (row.avgR ?? 0) : row.avgPnl;
      candidates.push({
        id: `${card.meta.id}:${row.key}`,
        dimensionId: card.meta.id,
        dimensionLabel: card.meta.label,
        tab: classifyDimensionTab(card.meta.id),
        row,
        rankMetric,
      });
    }
  }

  const dedupeTop = (list: RankedCondition[], limit: number): RankedCondition[] => {
    const out: RankedCondition[] = [];
    const seenLabels = new Set<string>();
    const seenFootprints = new Set<string>();

    for (const item of list) {
      const normLabel = item.row.label.trim().toLowerCase();
      // Prevent identical macro/SMT mirror buckets (same label or identical trade/P&L slice)
      const footprint = `${item.row.trades}:${Math.round(item.row.netPnl)}:${item.row.wins}`;
      if (seenLabels.has(normLabel) || seenFootprints.has(footprint)) continue;
      seenLabels.add(normLabel);
      seenFootprints.add(footprint);
      out.push(item);
      if (out.length >= limit) break;
    }
    return out;
  };

  const byBest = [...candidates].sort(
    (a, b) => b.rankMetric - a.rankMetric || b.row.trades - a.row.trades,
  );
  const byWorst = [...candidates].sort(
    (a, b) => a.rankMetric - b.rankMetric || b.row.trades - a.row.trades,
  );

  const positiveOnly = byBest.filter((c) => c.rankMetric > 0);
  const edge = dedupeTop(positiveOnly.length > 0 ? positiveOnly : byBest, 3);

  const edgeIds = new Set(edge.map((e) => e.id));
  const negativeOnly = byWorst.filter((c) => c.rankMetric < 0 && !edgeIds.has(c.id));
  const worstPool =
    negativeOnly.length >= 3
      ? negativeOnly
      : [...negativeOnly, ...byWorst.filter((c) => c.rankMetric >= 0 && !edgeIds.has(c.id))];
  const leaks = dedupeTop(worstPool, 3);

  return { edge, leaks };
}

/* ------------------------------------------------------------------ */
/*  Hero Card (Backtesting Insights Style)                             */
/* ------------------------------------------------------------------ */

function EdgeLeakHeroCard({
  variant,
  items,
  unit,
  currency,
  onSelectCondition,
}: {
  variant: "edge" | "leaks";
  items: RankedCondition[];
  unit: StatUnit;
  currency: CurrencyCode;
  onSelectCondition: (item: RankedCondition) => void;
}) {
  const reduce = useReducedMotion();
  const isEdge = variant === "edge";

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        reduce
          ? { duration: 0 }
          : { duration: 0.36, delay: isEdge ? 0 : 0.06, ease: [0.22, 1, 0.36, 1] }
      }
      aria-label={isEdge ? "Your edge" : "Your leaks"}
      className={cn(
        "relative overflow-hidden rounded-[24px] border p-5 shadow-[var(--hero-shadow)] backdrop-blur-2xl sm:p-6",
        isEdge
          ? "border-[var(--tone-emerald-border)] [background:var(--hero-bg)] dark:border-emerald-400/25 dark:bg-gradient-to-br dark:from-emerald-500/[0.08] dark:via-surface/90 dark:to-surface/80"
          : "border-[var(--tone-rose-border)] [background:var(--hero-bg)] dark:border-rose-400/25 dark:bg-gradient-to-br dark:from-rose-500/[0.08] dark:via-surface/90 dark:to-surface/80",
      )}
    >
      {/* Ambient corner glow */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full blur-3xl",
          isEdge ? "bg-emerald-500/[0.11]" : "bg-rose-500/[0.11]",
        )}
      />

      <div className="relative">
        <div className="flex items-center justify-between gap-2">
          {isEdge ? (
            <InsightHeroBadge
              icon={<EdgeArrowIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />}
              label="Your edge"
              meta="Avg / trade"
            />
          ) : (
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--tone-rose)]">
              <LeakArrowIcon className="h-3.5 w-3.5" />
              <span>Your leaks</span>
              <span className="opacity-60">·</span>
              <span className="tabular-nums">Avg / trade</span>
            </div>
          )}

          <span className="num text-[11px] font-medium text-faint">
            {MIN_RELIABLE_TRADES}+ trades
          </span>
        </div>

        {items.length === 0 ? (
          <p className="mt-4 rounded-[16px] border border-dashed border-line px-4 py-5 text-center text-[13px] text-muted">
            Log at least {MIN_RELIABLE_TRADES} trades in a condition to rank.
          </p>
        ) : (
          <div className="mt-3.5 space-y-2">
            {items.map((item, idx) => {
              const avgTone =
                item.rankMetric > 0
                  ? "text-profit"
                  : item.rankMetric < 0
                    ? "text-loss"
                    : "text-muted";
              const netVal = unit === "r" ? item.row.totalR : item.row.netPnl;

              return (
                <motion.button
                  key={item.id}
                  type="button"
                  initial={reduce ? false : { opacity: 0, x: isEdge ? -6 : 6 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={
                    reduce
                      ? { duration: 0 }
                      : {
                          duration: 0.28,
                          delay: 0.08 + idx * 0.05,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                  onClick={() => onSelectCondition(item)}
                  className="group flex w-full items-center justify-between gap-3 rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 text-left transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "num grid h-6 w-6 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                        isEdge
                          ? "border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald)]"
                          : "border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]",
                      )}
                    >
                      {idx + 1}
                    </span>

                    <div className="min-w-0">
                      <p className="truncate text-[14px] font-semibold tracking-[-0.015em] text-ink">
                        {item.row.label}
                      </p>
                      <p className="num truncate text-[11.5px] text-muted">
                        {item.dimensionLabel} · {Math.round(item.row.winRate * 100)}% ·{" "}
                        {item.row.trades}T
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right tabular-nums">
                    <p className={cn("num text-[14.5px] font-semibold", avgTone)}>
                      {formatAvgPerTrade(item.row, unit, currency)}
                    </p>
                    <p className="num text-[11px] text-faint">
                      {formatMetricValue(netVal, unit, currency, true)}
                    </p>
                  </div>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>
    </motion.section>
  );
}

/* ------------------------------------------------------------------ */
/*  Portaled Tile Popover (Hover on Desktop, Tap on Mobile)            */
/* ------------------------------------------------------------------ */

interface TilePopoverState {
  tileId: string;
  dimensionLabel: string;
  row: BiasSliceRow;
  rect: DOMRect;
  pinned: boolean;
}

const TILE_POPOVER_WIDTH = 224;

function TileDetailPopover({
  state,
  unit,
  currency,
  onClose,
}: {
  state: TilePopoverState | null;
  unit: StatUnit;
  currency: CurrencyCode;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) return null;

  const computePos = (rect: DOMRect) => {
    const vw = window.innerWidth;
    const centerX = rect.left + rect.width / 2;
    const left = Math.max(12, Math.min(vw - TILE_POPOVER_WIDTH - 12, centerX - TILE_POPOVER_WIDTH / 2));
    const showBelow = rect.top < 190;
    const top = showBelow ? rect.bottom + 10 : rect.top - 10;
    return { left, top, showBelow };
  };

  return createPortal(
    <AnimatePresence>
      {state && (() => {
        const pos = computePos(state.rect);
        const lowData = state.row.trades < MIN_RELIABLE_TRADES;
        const avgVal = unit === "r" ? (state.row.avgR ?? 0) : state.row.avgPnl;
        const avgTone =
          avgVal > 0 ? "text-profit" : avgVal < 0 ? "text-loss" : "text-muted";

        return (
          <div
            key={state.tileId}
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              width: TILE_POPOVER_WIDTH,
              zIndex: 95,
              transform: pos.showBelow ? undefined : "translateY(-100%)",
            }}
            className="pointer-events-none"
          >
          <motion.div
            role="tooltip"
            initial={
              reduce
                ? { opacity: 0 }
                : { opacity: 0, y: pos.showBelow ? -4 : 4, scale: 0.96 }
            }
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
            style={{
              background: "var(--popover-bg)",
              backdropFilter: "blur(24px) saturate(180%)",
              WebkitBackdropFilter: "blur(24px) saturate(180%)",
              boxShadow:
                "var(--popover-shadow), 0 0 0 0.5px var(--line-strong), inset 0 1px 0 var(--edge-top)",
            }}
            className="pointer-events-auto rounded-2xl p-3.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[13px] font-semibold text-ink">
                  {state.row.label}
                </p>
                <p className="truncate text-[11px] text-faint">
                  {state.dimensionLabel}
                </p>
              </div>
              {lowData && (
                <InsightChip tone="gold" className="shrink-0 px-2 py-0.5 text-[10px]">
                  Low data
                </InsightChip>
              )}
            </div>

            <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-line-soft pt-2.5 text-[12px] tabular-nums">
              <div>
                <dt className="text-[10.5px] text-faint">Trades</dt>
                <dd className="num mt-0.5 font-semibold text-ink">
                  {state.row.trades}
                  <span className="ml-1 text-[10.5px] font-normal text-muted">
                    ({state.row.wins}W·{state.row.losses}L)
                  </span>
                </dd>
              </div>
              <div className="text-right">
                <dt className="text-[10.5px] text-faint">Avg / trade</dt>
                <dd className={cn("num mt-0.5 font-semibold", avgTone)}>
                  {formatAvgPerTrade(state.row, unit, currency)}
                </dd>
              </div>
            </dl>

            {state.row.avgR != null && unit !== "r" && (
              <div className="mt-2 flex items-center justify-between border-t border-line-soft/70 pt-2 text-[11px] tabular-nums">
                <span className="text-faint">Avg R</span>
                <span
                  className={cn(
                    "num font-semibold",
                    state.row.avgR > 0
                      ? "text-profit"
                      : state.row.avgR < 0
                        ? "text-loss"
                        : "text-muted",
                  )}
                >
                  {formatSignedR(state.row.avgR)}
                </span>
              </div>
            )}

            {state.pinned && (
              <button
                type="button"
                onClick={onClose}
                className="sr-only"
              >
                Close details
              </button>
            )}
          </motion.div>
          </div>
        );
      })()}
    </AnimatePresence>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/*  Option Tile inside a Category Card                                 */
/* ------------------------------------------------------------------ */

function OptionTile({
  tileId,
  dimensionLabel,
  row,
  maxAbsAvg,
  unit,
  currency,
  isOpen,
  onTogglePin,
}: {
  tileId: string;
  dimensionLabel: string;
  row: BiasSliceRow;
  maxAbsAvg: number;
  unit: StatUnit;
  currency: CurrencyCode;
  isOpen: boolean;
  onTogglePin: (tileId: string, dimensionLabel: string, row: BiasSliceRow, el: HTMLElement) => void;
}) {
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const lowData = row.trades < MIN_RELIABLE_TRADES;
  const avgVal = unit === "r" ? (row.avgR ?? 0) : row.avgPnl;
  const netVal = unit === "r" ? row.totalR : row.netPnl;

  const tone: "profit" | "loss" | "neutral" =
    avgVal > 0 ? "profit" : avgVal < 0 ? "loss" : "neutral";

  // Stronger tint = stronger average P&L result (clamped cleanly for readability)
  const strength =
    maxAbsAvg > 0 && !lowData ? Math.min(1, Math.abs(avgVal) / maxAbsAvg) : 0;
  const bgPct = tone === "neutral" || lowData ? 0 : Math.round(5 + strength * 13);
  const borderPct = tone === "neutral" || lowData ? 0 : Math.round(14 + strength * 24);

  const tintStyle: React.CSSProperties =
    bgPct > 0
      ? {
          background:
            tone === "profit"
              ? `color-mix(in srgb, var(--profit) ${bgPct}%, var(--inset-bg))`
              : `color-mix(in srgb, var(--loss) ${bgPct}%, var(--inset-bg))`,
          borderColor:
            tone === "profit"
              ? `color-mix(in srgb, var(--profit) ${borderPct}%, var(--inset-border))`
              : `color-mix(in srgb, var(--loss) ${borderPct}%, var(--inset-border))`,
        }
      : {};

  return (
    <button
      ref={btnRef}
      type="button"
      aria-expanded={isOpen}
      onClick={(e) => {
        e.stopPropagation();
        haptic.selection();
        if (btnRef.current) onTogglePin(tileId, dimensionLabel, row, btnRef.current);
      }}
      style={tintStyle}
      className={cn(
        "of-tile group relative flex min-h-[108px] flex-col justify-between p-3 text-left",
        lowData ? "border-dashed opacity-70" : "",
        isOpen && "border-[var(--gold)]",
      )}
    >
      {/* Top row: Name + low-data icon */}
      <div className="flex items-start justify-between gap-1.5">
        <span className="line-clamp-2 text-[13px] font-semibold leading-snug tracking-[-0.012em] text-ink">
          {row.label}
        </span>
        {lowData && (
          <span
            aria-label={`Low data (${row.trades} trades — under ${MIN_RELIABLE_TRADES})`}
            className="mt-0.5 shrink-0 text-faint"
          >
            <LowDataIcon className="h-3.5 w-3.5" />
          </span>
        )}
      </div>

      {/* Bottom row: Small Win-Rate Ring + Net P&L */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <WinRateRing
          winRate={row.winRate}
          size={40}
          stroke={3.4}
          muted={lowData}
          tone={tone}
        />
        <span
          className={cn(
            "num truncate text-[14px] font-semibold tracking-tight",
            lowData
              ? "text-muted"
              : netVal > 0
                ? "text-profit"
                : netVal < 0
                  ? "text-loss"
                  : "text-muted",
          )}
        >
          {formatMetricValue(netVal, unit, currency, true)}
        </span>
      </div>
    </button>
  );
}

/* ------------------------------------------------------------------ */
/*  Compact Category Card                                              */
/* ------------------------------------------------------------------ */

function CategoryTileCard({
  card,
  index,
  unit,
  currency,
  gapSummary,
  highlighted,
  openTileId,
  onTogglePin,
}: {
  card: PlanDimensionCardSummary;
  index: number;
  unit: StatUnit;
  currency: CurrencyCode;
  gapSummary: TradeGapSummary;
  highlighted: boolean;
  openTileId: string | null;
  onTogglePin: (tileId: string, dimensionLabel: string, row: BiasSliceRow, el: HTMLElement) => void;
}) {
  const reduce = useReducedMotion();

  const maxAbsAvg = useMemo(() => {
    let max = 0;
    for (const r of card.rows) {
      if (r.trades < MIN_RELIABLE_TRADES) continue;
      const v = Math.abs(unit === "r" ? (r.avgR ?? 0) : r.avgPnl);
      if (v > max) max = v;
    }
    return max;
  }, [card.rows, unit]);

  // Options as tiles in a row (2 or 3) or 2x2 grid (4), or compact 2/3-col grid (5+)
  const gridCols =
    card.rows.length === 2
      ? "grid-cols-2"
      : card.rows.length === 3
        ? "grid-cols-2 sm:grid-cols-3"
        : card.rows.length === 4
          ? "grid-cols-2"
          : "grid-cols-2 sm:grid-cols-3";

  const showGapPacing = card.meta.id === "trade_gap_bucket" && gapSummary.sampleCount > 0;

  return (
    <motion.div
      id={`ctx-card-${card.meta.id}`}
      initial={reduce ? false : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        reduce
          ? { duration: 0 }
          : { duration: 0.3, delay: Math.min(index * 0.045, 0.27), ease: [0.22, 1, 0.36, 1] }
      }
    >
      <InsightSectionCard
        className={cn(
          "transition-colors duration-300",
          highlighted && "border-gold/55 ring-1 ring-gold/30",
        )}
      >
        <div className="mb-3 flex items-baseline justify-between gap-2 px-0.5">
          <h3 className="truncate text-[15px] font-semibold tracking-[-0.018em] text-ink">
            {card.meta.label}
          </h3>
          <span className="num shrink-0 text-[11.5px] text-faint">
            {card.totalTrades}T
          </span>
        </div>

        {/* Preserve Trade Gap timing metrics compactly without a separate giant bar card */}
        {showGapPacing && (
          <div className="mb-3 flex flex-wrap items-center gap-x-3.5 gap-y-1 rounded-[12px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-1.5 text-[11.5px] tabular-nums">
            <span className="text-muted">
              Avg{" "}
              <strong className="font-semibold text-ink">
                {formatGapShort(gapSummary.avgGapMs, false) ?? "—"}
              </strong>
            </span>
            <span className="text-muted">
              After win{" "}
              <strong className="font-semibold text-profit">
                {formatGapShort(gapSummary.avgGapAfterWinMs, false) ?? "—"}
              </strong>
            </span>
            <span className="text-muted">
              After loss{" "}
              <strong className="font-semibold text-loss">
                {formatGapShort(gapSummary.avgGapAfterLossMs, false) ?? "—"}
              </strong>
            </span>
          </div>
        )}

        <div className={cn("grid gap-2.5", gridCols)}>
          {card.rows.map((row) => {
            const tileId = `${card.meta.id}:${row.key}`;
            return (
              <OptionTile
                key={tileId}
                tileId={tileId}
                dimensionLabel={card.meta.label}
                row={row}
                maxAbsAvg={maxAbsAvg}
                unit={unit}
                currency={currency}
                isOpen={openTileId === tileId}
                onTogglePin={onTogglePin}
              />
            );
          })}
        </div>
      </InsightSectionCard>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Main MarketContextView                                             */
/* ------------------------------------------------------------------ */

export function MarketContextView({
  entries,
  plans,
  dailyPlans,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  plans: TradePlan[];
  dailyPlans?: Record<string, TradePlan>;
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const mode: BiasReadSnapshotMode = "current";

  const [activeTab, setActiveTab] = useState<ContextTabId>("setup");
  const [highlightedDim, setHighlightedDim] = useState<BiasAnalyticsDimension | null>(null);
  const [popover, setPopover] = useState<TilePopoverState | null>(null);
  const lastTouchRef = useRef<number>(0);

  const summary = useMemo(
    () => computeAllPlanDimensionSummaries(entries, plans, dailyPlans, mode),
    [entries, plans, dailyPlans, mode],
  );

  const gapSummary = useMemo(() => computeTradeGapSummary(entries), [entries]);

  const { cards } = summary;

  // Group cards into the 4 tabs, separating multi-option cards from single-option constants
  const grouped = useMemo(() => {
    const map: Record<
      ContextTabId,
      { multi: PlanDimensionCardSummary[]; single: PlanDimensionCardSummary[] }
    > = {
      setup: { multi: [], single: [] },
      timing: { multi: [], single: [] },
      market: { multi: [], single: [] },
      smt: { multi: [], single: [] },
    };

    for (const card of cards) {
      const tab = classifyDimensionTab(card.meta.id);
      if (card.rows.length <= 1) {
        map[tab].single.push(card);
      } else {
        map[tab].multi.push(card);
      }
    }
    return map;
  }, [cards]);

  // Hero "Your edge" & "Your leaks" ranked by average P&L per trade (>= 20 trades)
  const { edge, leaks } = useMemo(() => buildEdgeAndLeaks(cards, unit), [cards, unit]);

  // Ensure activeTab falls back if empty
  useEffect(() => {
    const curr = grouped[activeTab];
    if (curr.multi.length > 0 || curr.single.length > 0) return;
    const firstNonEmpty = CONTEXT_TABS.find(
      (t) => grouped[t.id].multi.length > 0 || grouped[t.id].single.length > 0,
    );
    if (firstNonEmpty && firstNonEmpty.id !== activeTab) {
      setActiveTab(firstNonEmpty.id);
    }
  }, [grouped, activeTab]);

  // Close popover on scroll, resize, Escape, or outside click
  useEffect(() => {
    if (!popover) return;
    const close = () => setPopover(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("scroll", close, { passive: true });
    window.addEventListener("resize", close, { passive: true });
    window.addEventListener("keydown", onKey);
    document.addEventListener("click", close);
    return () => {
      window.removeEventListener("scroll", close);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("click", close);
    };
  }, [popover]);

  // Track touch so hover handlers don't double-fire on mobile taps
  useEffect(() => {
    const onTouch = () => {
      lastTouchRef.current = Date.now();
    };
    window.addEventListener("touchstart", onTouch, { passive: true });
    return () => window.removeEventListener("touchstart", onTouch);
  }, []);



  const handleTogglePin = useCallback(
    (tileId: string, dimensionLabel: string, row: BiasSliceRow, el: HTMLElement) => {
      setPopover((prev) => {
        if (prev?.tileId === tileId && prev.pinned) return null;
        return {
          tileId,
          dimensionLabel,
          row,
          rect: el.getBoundingClientRect(),
          pinned: true,
        };
      });
    },
    [],
  );

  const handleSelectCondition = useCallback((item: RankedCondition) => {
    haptic.selection();
    setPopover(null);
    setActiveTab(item.tab);
    setHighlightedDim(item.dimensionId);
    setTimeout(() => {
      const el = document.getElementById(`ctx-card-${item.dimensionId}`);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 120);
    setTimeout(() => {
      setHighlightedDim((curr) => (curr === item.dimensionId ? null : curr));
    }, 2000);
  }, []);

  const hasAnyData = cards.length > 0 || gapSummary.sampleCount > 0;
  const activeGroup = grouped[activeTab];

  const springTab = reduce
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 500, damping: 36 };

  return (
    <div className="space-y-5">
      {!hasAnyData ? (
        <section className="panel px-6 py-12 text-center sm:px-10">
          <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-gold/15 text-gold-deep dark:text-gold">
            <InsightIconCircle tone="gold">
              <EdgeArrowIcon className="h-4 w-4" />
            </InsightIconCircle>
          </div>
          <h3 className="mt-3.5 text-[17px] font-semibold tracking-[-0.02em] text-ink">
            No plan context yet
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">
            Log trades with a Daily Plan, Setup Quality, or entry time to see automated breakdowns.
          </p>
        </section>
      ) : (
        <>
          {/* TOP: Two Hero Cards — "Your edge" & "Your leaks" */}
          <div className="grid gap-4 lg:grid-cols-2">
            <EdgeLeakHeroCard
              variant="edge"
              items={edge}
              unit={unit}
              currency={currency}
              onSelectCondition={handleSelectCondition}
            />
            <EdgeLeakHeroCard
              variant="leaks"
              items={leaks}
              unit={unit}
              currency={currency}
              onSelectCondition={handleSelectCondition}
            />
          </div>

          {/* CATEGORY TABS: Setup · Timing · Market · SMT */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label="Context breakdown categories"
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-line bg-[var(--card-bg)] p-1 shadow-[var(--shadow-rest)] backdrop-blur-xl"
            >
              {CONTEXT_TABS.map((t) => {
                const count = grouped[t.id].multi.length;
                const hasData = count > 0 || grouped[t.id].single.length > 0;
                const selected = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    disabled={!hasData}
                    onClick={() => {
                      if (!selected) haptic.selection();
                      setPopover(null);
                      setActiveTab(t.id);
                    }}
                    className={cn(
                      "relative isolate inline-flex min-h-[38px] items-center gap-1.5 rounded-full px-4 text-[13px] font-medium tracking-[-0.01em] whitespace-nowrap transition-colors sm:min-h-[34px]",
                      selected
                        ? "text-on-gold font-semibold"
                        : hasData
                          ? "text-muted hover:text-ink"
                          : "cursor-not-allowed text-faint opacity-45",
                    )}
                  >
                    {selected && (
                      <motion.span
                        layoutId="context-group-tab-pill"
                        transition={springTab}
                        className="ap-thumb"
                      />
                    )}
                    <span className="relative z-10">{t.label}</span>
                  </button>
                );
              })}
            </div>

            <span className="hidden items-center gap-1.5 text-[11.5px] text-faint sm:inline-flex">
              <LowDataIcon className="h-3.5 w-3.5" />
              <span>Under {MIN_RELIABLE_TRADES} trades</span>
            </span>
          </div>

          {/* BELOW: Compact Category Cards with Option Tiles */}
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeTab}
              initial={reduce ? false : { opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: -10 }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-4"
            >
              {activeGroup.multi.length > 0 ? (
                <div className="grid items-start gap-4 md:grid-cols-2">
                  {activeGroup.multi.map((card, i) => (
                    <CategoryTileCard
                      key={card.meta.id}
                      card={card}
                      index={i}
                      unit={unit}
                      currency={currency}
                      gapSummary={gapSummary}
                      highlighted={highlightedDim === card.meta.id}
                      openTileId={popover?.tileId ?? null}
                      onTogglePin={handleTogglePin}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-[20px] border border-dashed border-line px-5 py-8 text-center text-[13px] text-muted">
                  No multi-option breakdowns in {CONTEXT_TABS.find((t) => t.id === activeTab)?.label} yet.
                </div>
              )}

              {/* Single-option categories tucked into one small quiet line */}
              {activeGroup.single.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-[14px] border border-line-soft/80 bg-[var(--inset-bg)] px-4 py-2.5 text-[12px] text-muted">
                  <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-faint">
                    Single option
                  </span>
                  {activeGroup.single.map((card) => {
                    const row = card.rows[0]!;
                    const netVal = unit === "r" ? row.totalR : row.netPnl;
                    return (
                      <span
                        key={card.meta.id}
                        className="num inline-flex items-center gap-1.5"
                      >
                        <span className="text-faint">{card.meta.label}:</span>
                        <span className="font-medium text-ink">{row.label}</span>
                        <span className="text-faint">
                          ({row.trades}T · {Math.round(row.winRate * 100)}% ·{" "}
                          {formatMetricValue(netVal, unit, currency, true)})
                        </span>
                      </span>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </AnimatePresence>

          {/* Portaled hover / tap detail popover */}
          <TileDetailPopover
            state={popover}
            unit={unit}
            currency={currency}
            onClose={() => setPopover(null)}
          />
        </>
      )}
    </div>
  );
}
