"use client";

import { useCallback, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import {
  computeAfterStreakStats,
  computeDayAfterTradeStats,
  computeDrawdownEpisodes,
  computePostLossWait,
  computeSlices,
  computeStreakAndHoldStats,
  computeTradeOrdinalStats,
  type DayAfterTradeBucket,
  type StatUnit,
} from "@/lib/stats";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import {
  CardInfoButton,
  ClampedInfoPopover,
  MetricRing,
  OrderFlowCard,
  TINT_STYLE,
  type IconTint,
  type InfoPopoverPayload,
} from "@/components/progress/order-flow-primitives";

const MIN_RELIABLE_TRADES = 20;

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

function pnlTone(v: number): string {
  return v > 0 ? "text-profit" : v < 0 ? "text-loss" : "text-muted";
}

function fmtMetric(v: number, unit: StatUnit, currency: CurrencyCode): string {
  if (unit === "r") return fmtR(v);
  if (v === 0) return formatMoney(0, currency);
  return formatSignedMoney(v, currency, { compact: Math.abs(v) >= 1000 });
}

/* ------------------------------------------------------------------ */
/*  Icons (consistent 1.8 stroke language matching Order Flow)         */
/* ------------------------------------------------------------------ */

function IconClock({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  );
}

function IconFlame({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 3c.6 3.2-1.8 5-1.8 7.5 0 1.4 1 2.5 2.3 2.5 1.8 0 2.7-1.6 2.5-3.5 2.5 1.7 4 4.2 4 6.8A7 7 0 0 1 5 16.3c0-3.3 2.2-6 4.5-8.3.9-.9 1.9-2.8 2.5-5Z" />
    </svg>
  );
}

function IconPause({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1.2" />
      <rect x="14" y="5" width="4" height="14" rx="1.2" />
    </svg>
  );
}

function IconCheckCircle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.8 12.2 2.2 2.2 4.3-4.6" />
    </svg>
  );
}

function IconSteps({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 18h4v-4h4v-4h4V6h4" />
    </svg>
  );
}

function IconHourglass({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M6 3h12M6 21h12" />
      <path d="M7 3v3.5a5 5 0 0 0 2.5 4.3L12 12l2.5-1.2A5 5 0 0 0 17 6.5V3" />
      <path d="M7 21v-3.5a5 5 0 0 1 2.5-4.3L12 12l2.5 1.2a5 5 0 0 1 2.5 4.3V21" />
    </svg>
  );
}

function IconArc({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M3 17a9 9 0 0 1 18 0" />
      <path d="M12 17V9" />
      <circle cx="12" cy="17" r="1.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconDrawdown({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m3 7 6 6 4-4 8 8" />
      <path d="M15 17h6v-6" />
    </svg>
  );
}

function IconBars({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M5 20v-7M10 20V9M15 20v-5M20 20V5" />
    </svg>
  );
}

function IconMomentum({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M4 12h16" />
      <path d="m14 6 6 6-6 6" />
    </svg>
  );
}

function IconLayers({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 12 9 5 9-5" />
      <path d="m3 16.5 9 5 9-5" />
    </svg>
  );
}

function IconChevronRight({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="m6 4 4 4-4 4" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Main View: Mindset > Patterns                                      */
/* ------------------------------------------------------------------ */

export function BehaviourView({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [ordinal, setOrdinal] = useState<1 | 2 | 3 | 4>(1);
  const [infoPopover, setInfoPopover] = useState<InfoPopoverPayload | null>(null);

  const closePopover = useCallback(() => setInfoPopover(null), []);

  const waitRows = useMemo(() => computePostLossWait(entries), [entries]);
  const ordinalRows = useMemo(() => computeTradeOrdinalStats(entries), [entries]);
  const holdRows = useMemo(
    () => computeSlices(entries, "hold").filter((r) => r.label !== "Unknown"),
    [entries],
  );
  const drawdown = useMemo(() => computeDrawdownEpisodes(entries), [entries]);
  const dayAfter = useMemo(
    () => computeDayAfterTradeStats(entries, ordinal),
    [entries, ordinal],
  );
  const afterStreaks = useMemo(() => computeAfterStreakStats(entries), [entries]);
  const streakHold = useMemo(() => computeStreakAndHoldStats(entries), [entries]);
  const sizeRows = useMemo(() => computeSlices(entries, "size"), [entries]);

  const maxHistCount = useMemo(
    () => Math.max(1, ...streakHold.rHistogram.map((b) => b.count)),
    [streakHold.rHistogram],
  );

  // Best cooldown tile: highest avg/trade among buckets with >= 20 trades only
  const bestWaitBucket = useMemo(() => {
    const eligible = waitRows.filter((w) => {
      const v = unit === "r" ? w.avgR : w.avgPnl;
      return w.trades >= MIN_RELIABLE_TRADES && v != null;
    });
    if (eligible.length === 0) return null;
    return eligible.reduce((best, cur) => {
      const bv = (unit === "r" ? best.avgR : best.avgPnl) ?? -Infinity;
      const cv = (unit === "r" ? cur.avgR : cur.avgPnl) ?? -Infinity;
      return cv > bv ? cur : best;
    }).bucket;
  }, [waitRows, unit]);

  // Max abs avg across Trade-of-the-day steps for diverging mini bar scaling
  const maxOrdinalAbs = useMemo(() => {
    const vals = ordinalRows.map((o) => {
      const v = unit === "r" ? o.avgR : o.avgPnl;
      return o.trades > 0 && v != null ? Math.abs(v) : 0;
    });
    return Math.max(...vals, 1);
  }, [ordinalRows, unit]);

  // Best Trade-of-the-day step (>= 20 trades only)
  const bestOrdinalLabel = useMemo(() => {
    const eligible = ordinalRows.filter((o) => {
      const v = unit === "r" ? o.avgR : o.avgPnl;
      return o.trades >= MIN_RELIABLE_TRADES && v != null;
    });
    if (eligible.length === 0) return null;
    return eligible.reduce((best, cur) => {
      const bv = (unit === "r" ? best.avgR : best.avgPnl) ?? -Infinity;
      const cv = (unit === "r" ? cur.avgR : cur.avgPnl) ?? -Infinity;
      return cv > bv ? cur : best;
    }).ordinalLabel;
  }, [ordinalRows, unit]);

  const hasWaitData = waitRows.some((w) => w.trades > 0);
  const hasOrdinalData = ordinalRows.some((o) => o.trades > 0);

  const waitTileMeta: Array<{ tint: IconTint; icon: "flame" | "clock" | "pause" | "check" }> = [
    { tint: "rose", icon: "flame" },
    { tint: "gold", icon: "clock" },
    { tint: "blue", icon: "pause" },
    { tint: "emerald", icon: "check" },
  ];

  return (
    <div className="space-y-5">
      <ClampedInfoPopover payload={infoPopover} onClose={closePopover} />

      {/* CARD 1: After a loss — 4 tiles on a timeline (no chart, no repeated table) */}
      <OrderFlowCard index={0} aria-label="After a loss" className="p-5 sm:p-6">
        {() => (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={TINT_STYLE.gold}
                >
                  <IconClock className="h-[18px] w-[18px]" />
                </div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                    After a loss
                  </h2>
                  <CardInfoButton
                    id="pat-info-wait"
                    title="Post-loss cooldown"
                    description="Average P&L per trade grouped by how long you waited after a losing trade on the same day. Groups under 20 trades are marked low data and excluded from Best."
                    rows={waitRows.map((w) => {
                      const v = unit === "r" ? w.avgR : w.avgPnl;
                      return {
                        label: `${w.bucket} (${w.trades}T · ${Math.round(w.winRate * 100)}%)`,
                        value: w.trades > 0 && v != null ? fmtMetric(v, unit, currency) : "—",
                        tone: v != null && v > 0 ? "profit" : v != null && v < 0 ? "loss" : "neutral",
                      };
                    })}
                    activeId={infoPopover?.id ?? null}
                    onToggle={setInfoPopover}
                  />
                </div>
              </div>

              <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                Avg / trade
              </span>
            </div>

            {!hasWaitData ? (
              <p className="py-8 text-center text-[13px] text-faint">
                Log entry &amp; exit times on same-day trades to measure post-loss cooldown.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3.5 md:grid-cols-4">
                  {waitRows.map((w, idx) => {
                    const val = unit === "r" ? w.avgR : w.avgPnl;
                    const lowData = w.trades > 0 && w.trades < MIN_RELIABLE_TRADES;
                    const isBest = !lowData && w.bucket === bestWaitBucket;
                    const meta = waitTileMeta[idx] ?? { tint: "blue" as IconTint, icon: "clock" as const };

                    return (
                      <div
                        key={w.bucket}
                        tabIndex={0}
                        className={cn(
                          "of-tile relative flex flex-col justify-between gap-4 p-4 text-left",
                          lowData && "border-dashed",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                              style={TINT_STYLE[meta.tint]}
                            >
                              {meta.icon === "flame" ? (
                                <IconFlame className="h-4 w-4" />
                              ) : meta.icon === "clock" ? (
                                <IconClock className="h-4 w-4" />
                              ) : meta.icon === "pause" ? (
                                <IconPause className="h-4 w-4" />
                              ) : (
                                <IconCheckCircle className="h-4 w-4" />
                              )}
                            </span>
                            <span className="truncate text-[13px] font-semibold text-ink">
                              {w.bucket}
                            </span>
                          </div>

                          {isBest ? (
                            <span className="shrink-0 rounded-full bg-profit/15 px-2 py-0.5 text-[10.5px] font-semibold text-profit">
                              Best
                            </span>
                          ) : null}
                        </div>

                        <div>
                          <p
                            className={cn(
                              "num text-[24px] font-semibold leading-none tracking-[-0.03em]",
                              w.trades === 0 || val == null ? "text-faint" : pnlTone(val),
                            )}
                          >
                            {w.trades === 0 || val == null ? "—" : fmtMetric(val, unit, currency)}
                          </p>
                          <p className="num mt-2 text-[11.5px] text-faint">
                            {w.trades} {w.trades === 1 ? "trade" : "trades"}
                            {lowData ? " · low data" : ""}
                          </p>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </>
        )}
      </OrderFlowCard>

      {/* CARD 2: Trade of the day — 1st > 5th+ step row with diverging mini bar inside each tile */}
      <OrderFlowCard index={1} aria-label="Trade of the day" className="p-5 sm:p-6">
        {(visible) => (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={TINT_STYLE.blue}
                >
                  <IconSteps className="h-[18px] w-[18px]" />
                </div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                    Trade of the day
                  </h2>
                  <CardInfoButton
                    id="pat-info-ordinal"
                    title="Session fatigue by trade #"
                    description="Average P&L per trade from your 1st trade of the day through your 5th+. The center-anchored bar compares each step against your largest magnitude step."
                    rows={ordinalRows.map((o) => {
                      const v = unit === "r" ? o.avgR : o.avgPnl;
                      return {
                        label: `${o.ordinalLabel} (${o.trades}T · ${Math.round(o.winRate * 100)}%)`,
                        value: o.trades > 0 && v != null ? fmtMetric(v, unit, currency) : "—",
                        tone: v != null && v > 0 ? "profit" : v != null && v < 0 ? "loss" : "neutral",
                      };
                    })}
                    activeId={infoPopover?.id ?? null}
                    onToggle={setInfoPopover}
                  />
                </div>
              </div>

              <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                1st → 5th+
              </span>
            </div>

            {!hasOrdinalData ? (
              <p className="py-8 text-center text-[13px] text-faint">
                Log multiple trades in a session to see performance by trade number.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                {ordinalRows.map((o, idx) => {
                  const val = unit === "r" ? o.avgR : o.avgPnl;
                  const lowData = o.trades > 0 && o.trades < MIN_RELIABLE_TRADES;
                  const isBest = !lowData && o.ordinalLabel === bestOrdinalLabel;
                  const barPct =
                    o.trades > 0 && val != null
                      ? Math.min(100, Math.max(8, (Math.abs(val) / maxOrdinalAbs) * 100))
                      : 0;
                  const isPos = val != null && val > 0;
                  const isNeg = val != null && val < 0;

                  return (
                    <div key={o.ordinalLabel} className="relative flex items-stretch">
                      <div
                        tabIndex={0}
                        className={cn(
                          "of-tile flex w-full flex-col justify-between gap-3.5 p-4 text-left",
                          lowData && "border-dashed opacity-80",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="num text-[13px] font-semibold text-ink">
                            {o.ordinalLabel}
                          </span>
                          {isBest ? (
                            <span className="rounded-full bg-profit/15 px-2 py-0.5 text-[10px] font-semibold text-profit">
                              Best
                            </span>
                          ) : idx < ordinalRows.length - 1 ? (
                            <IconChevronRight className="hidden h-3.5 w-3.5 text-faint/60 lg:block" />
                          ) : null}
                        </div>

                        <div>
                          <p
                            className={cn(
                              "num text-[22px] font-semibold leading-none tracking-[-0.03em]",
                              o.trades === 0 || val == null ? "text-faint" : pnlTone(val),
                            )}
                          >
                            {o.trades === 0 || val == null ? "—" : fmtMetric(val, unit, currency)}
                          </p>
                          <p className="num mt-1.5 text-[11px] text-faint">
                            {o.trades} {o.trades === 1 ? "trade" : "trades"}
                            {lowData ? " · low data" : ""}
                          </p>
                        </div>

                        {/* Small diverging mini bar anchored at center 0 */}
                        <div className="grid grid-cols-[1fr_2px_1fr] items-center gap-1 pt-0.5">
                          <div className="flex h-2 justify-end overflow-hidden rounded-l-full bg-ink/[0.05]">
                            {isNeg ? (
                              <div
                                className="h-full rounded-l-full bg-loss"
                                style={{
                                  width: `${barPct}%`,
                                  transformOrigin: "right center",
                                  transform: visible ? "scaleX(1)" : "scaleX(0)",
                                  transition: reduce
                                    ? undefined
                                    : "transform 480ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                                }}
                              />
                            ) : null}
                          </div>
                          <div className="h-3.5 w-[2px] rounded-full bg-line-strong/80" />
                          <div className="flex h-2 justify-start overflow-hidden rounded-r-full bg-ink/[0.05]">
                            {isPos ? (
                              <div
                                className="h-full rounded-r-full bg-profit"
                                style={{
                                  width: `${barPct}%`,
                                  transformOrigin: "left center",
                                  transform: visible ? "scaleX(1)" : "scaleX(0)",
                                  transition: reduce
                                    ? undefined
                                    : "transform 480ms cubic-bezier(0.2, 0.8, 0.2, 1)",
                                }}
                              />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </OrderFlowCard>

      {/* CARD 3: Hold duration — tile grid with win-rate ring, net (big), and average */}
      <OrderFlowCard index={2} aria-label="Hold duration" className="p-5 sm:p-6">
        {(visible) => (
          <>
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={TINT_STYLE.teal}
                >
                  <IconHourglass className="h-[18px] w-[18px]" />
                </div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                    Hold duration
                  </h2>
                  <CardInfoButton
                    id="pat-info-hold"
                    title="Hold duration expectancy"
                    description="Compares quick scalps against longer holds by win rate, net result, and average per trade. Buckets under 20 trades are marked low data."
                    rows={holdRows.map((row) => {
                      const avg = unit === "r" ? (row.avgR ?? 0) : row.avgPnl;
                      return {
                        label: `${row.label} (${row.trades}T · ${Math.round(row.winRate * 100)}%)`,
                        value: `${fmtMetric(avg, unit, currency)}/t`,
                        tone: avg > 0 ? "profit" : avg < 0 ? "loss" : "neutral",
                      };
                    })}
                    activeId={infoPopover?.id ?? null}
                    onToggle={setInfoPopover}
                  />
                </div>
              </div>

              <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                Net &amp; avg
              </span>
            </div>

            {holdRows.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-faint">
                Add entry &amp; exit times (or hold duration) to compare quick scalps vs. runners.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {holdRows.map((row) => {
                  const avg = unit === "r" ? (row.avgR ?? 0) : row.avgPnl;
                  const net = unit === "r" ? row.totalR : row.netPnl;
                  const lowData = row.trades < MIN_RELIABLE_TRADES;
                  const ringColor =
                    net > 0 ? "var(--profit)" : net < 0 ? "var(--loss)" : "var(--gold)";

                  return (
                    <div
                      key={row.key}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex flex-col justify-between gap-4 p-4 text-left",
                        lowData && "border-dashed opacity-80",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-ink">
                            {row.label}
                          </p>
                          <p className="num mt-0.5 text-[11px] text-faint">
                            {row.trades} {row.trades === 1 ? "trade" : "trades"}
                            {lowData ? " · low data" : ""}
                          </p>
                        </div>
                        <MetricRing
                          pct={row.winRate * 100}
                          size={48}
                          stroke={4}
                          color={ringColor}
                          visible={visible}
                        />
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className={cn("num text-[24px] font-semibold leading-none tracking-[-0.03em]", pnlTone(net))}>
                          {fmtMetric(net, unit, currency)}
                        </p>
                        <span className={cn("num text-[11.5px] font-medium", pnlTone(avg))}>
                          {fmtMetric(avg, unit, currency)}/t
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </OrderFlowCard>

      {/* ROW: Day after trade # + Drawdown from high */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CARD 4: Day after trade # */}
        <OrderFlowCard index={3} aria-label="How did the day end after trade number" className="flex flex-col justify-between p-5 sm:p-6">
          {() => (
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.violet}
                  >
                    <IconArc className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Day after trade #
                    </h2>
                    <CardInfoButton
                      id="pat-info-day-after"
                      title="Rest-of-day session arc"
                      description="Tracks how the rest of your session finished after winning or losing your 1st, 2nd, 3rd, or 4th trade."
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                <div
                  role="radiogroup"
                  aria-label="Trade ordinal"
                  className="inline-flex items-center rounded-full bg-ink/[0.055] p-1"
                >
                  {([
                    { id: 1, label: "1st" },
                    { id: 2, label: "2nd" },
                    { id: 3, label: "3rd" },
                    { id: 4, label: "4th" },
                  ] as const).map((opt) => {
                    const active = ordinal === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          if (!active) {
                            haptic.selection();
                            setOrdinal(opt.id);
                          }
                        }}
                        className={cn(
                          "num relative isolate rounded-full px-2.5 py-1 text-[12px] font-semibold transition-colors",
                          active ? "text-on-gold" : "text-muted hover:text-ink",
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="behaviour-ordinal-pill"
                            transition={
                              reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 34 }
                            }
                            className="ap-thumb"
                          />
                        )}
                        <span className="relative z-10">{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {dayAfter.wonIt.days === 0 && dayAfter.lostIt.days === 0 ? (
                <div className="grid h-[180px] place-items-center text-center text-[13px] text-faint">
                  Log at least {ordinal + 1} trades in a session to see rest-of-day outcomes.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {(
                    [
                      { label: "Won it", bucket: dayAfter.wonIt, tint: "emerald" as IconTint },
                      { label: "Lost it", bucket: dayAfter.lostIt, tint: "rose" as IconTint },
                    ] as { label: string; bucket: DayAfterTradeBucket; tint: IconTint }[]
                  ).map(({ label, bucket, tint }) => {
                    const val = unit === "r" ? bucket.restTotalR : bucket.restNetPnl;
                    const isUnavailableR = unit === "r" && bucket.restTotalR === null;
                    const lowData = bucket.days > 0 && bucket.days < MIN_RELIABLE_TRADES;
                    return (
                      <div
                        key={label}
                        tabIndex={0}
                        className={cn(
                          "of-tile flex flex-col justify-between gap-4 p-4 text-left",
                          lowData && "border-dashed opacity-85",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <p className="text-[13.5px] font-semibold text-ink">{label}</p>
                            <p className="num mt-0.5 text-[11px] text-faint">
                              {bucket.days} {bucket.days === 1 ? "day" : "days"}
                              {bucket.days > 0 ? ` · ${bucket.greenDays}G ${bucket.redDays}R` : ""}
                            </p>
                          </div>
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              background: tint === "emerald" ? "var(--profit)" : "var(--loss)",
                            }}
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1" aria-hidden="true">
                          {bucket.dayOutcomes.slice(-24).map((d) => (
                            <span
                              key={d.date}
                              className={cn(
                                "h-2.5 w-2.5 rounded-[3px]",
                                d.restOutcome === "green"
                                  ? "bg-profit/85"
                                  : d.restOutcome === "red"
                                    ? "bg-loss/85"
                                    : "bg-muted/50",
                              )}
                            />
                          ))}
                        </div>

                        <div className="flex items-baseline justify-between gap-2">
                          <p
                            className={cn(
                              "num text-[22px] font-semibold leading-none tracking-[-0.03em]",
                              bucket.days === 0 || isUnavailableR || val == null
                                ? "text-faint"
                                : pnlTone(val),
                            )}
                          >
                            {bucket.days === 0 || isUnavailableR || val == null
                              ? "—"
                              : fmtMetric(val, unit, currency)}
                          </p>
                          <span className="text-[11px] text-faint">
                            {isUnavailableR && bucket.days > 0 ? "R n/a" : "Rest of day"}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </OrderFlowCard>

        {/* CARD 5: Drawdown from high */}
        <OrderFlowCard index={4} aria-label="Drawdown from high" className="relative flex flex-col justify-between p-5 sm:p-6">
          {() => (
            <>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.rose}
                  >
                    <IconDrawdown className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Drawdown from high
                    </h2>
                    <CardInfoButton
                      id="pat-info-dd"
                      title="Underwater drawdown"
                      description="Plots cumulative distance below your running equity peak across trading days."
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>

                <span
                  className={cn(
                    "num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-semibold",
                    drawdown.maxDrawdownUsd < 0 ? "text-loss" : "text-muted",
                  )}
                >
                  {drawdown.underwaterSeries.length === 0
                    ? "—"
                    : (drawdown.underwaterSeries[drawdown.underwaterSeries.length - 1]?.drawdownUsd ?? 0) === 0
                      ? "At high"
                      : `Max ${formatSignedMoney(drawdown.maxDrawdownUsd, currency, { compact: true })}`}
                </span>
              </div>

              {drawdown.underwaterSeries.length < 2 ? (
                <div className="grid h-[190px] place-items-center text-center text-[13px] text-faint">
                  Log at least two trading days to plot underwater drawdown.
                </div>
              ) : drawdown.maxDrawdownUsd === 0 ? (
                <div className="grid h-[190px] place-items-center text-center text-[13px] text-profit">
                  No drawdown recorded — equity has stayed at its high.
                </div>
              ) : (() => {
                const series = drawdown.underwaterSeries;
                const W = 520;
                const H = 196;
                const padL = 58;
                const padR = 14;
                const padT = 16;
                const padB = 26;
                const plotW = W - padL - padR;
                const plotH = H - padT - padB;
                const minDd = drawdown.maxDrawdownUsd * 1.12;
                const toX = (i: number) =>
                  padL + (series.length > 1 ? (i / (series.length - 1)) * plotW : 0);
                const toY = (v: number) => padT + ((0 - v) / (0 - minDd || 1)) * plotH;

                const linePts = series.map((s, i) => `${toX(i).toFixed(1)},${toY(s.drawdownUsd).toFixed(1)}`);
                const linePath = `M ${linePts.join(" L ")}`;
                const areaPath = `${linePath} L ${toX(series.length - 1).toFixed(1)},${padT} L ${padL},${padT} Z`;
                const midIdx = Math.floor(series.length / 2);

                let troughIdx = 0;
                for (let i = 1; i < series.length; i++) {
                  if (series[i]!.drawdownUsd < series[troughIdx]!.drawdownUsd) troughIdx = i;
                }
                const troughPt = series[troughIdx]!;

                return (
                  <div className="relative">
                    <svg
                      viewBox={`0 0 ${W} ${H}`}
                      className="block h-[196px] w-full overflow-visible"
                      role="img"
                      aria-label="Underwater drawdown curve from equity high"
                    >
                      <defs>
                        <linearGradient id="dd-underwater-grad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="var(--loss)" stopOpacity="0.04" />
                          <stop offset="100%" stopColor="var(--loss)" stopOpacity="0.28" />
                        </linearGradient>
                      </defs>

                      {[0, minDd / 2, minDd].map((val, gIdx) => {
                        const y = toY(val);
                        const isZero = gIdx === 0;
                        return (
                          <g key={gIdx}>
                            <line
                              x1={padL}
                              x2={W - padR}
                              y1={y}
                              y2={y}
                              stroke={isZero ? "var(--line-strong)" : "var(--line-soft)"}
                              strokeDasharray={isZero ? undefined : "3 3"}
                              strokeWidth={isZero ? 1.1 : 1}
                            />
                            <text
                              x={padL - 8}
                              y={y + 3.5}
                              textAnchor="end"
                              className="num fill-faint text-[10px]"
                            >
                              {val === 0
                                ? formatMoney(0, currency, { compact: true })
                                : formatSignedMoney(val, currency, { compact: true })}
                            </text>
                          </g>
                        );
                      })}

                      <path d={areaPath} fill="url(#dd-underwater-grad)" />
                      <path
                        d={linePath}
                        fill="none"
                        stroke="var(--loss)"
                        strokeWidth={1.75}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                      />

                      <circle
                        cx={toX(troughIdx)}
                        cy={toY(troughPt.drawdownUsd)}
                        r={3.5}
                        fill="var(--loss)"
                        stroke="var(--surface)"
                        strokeWidth={1.5}
                      />

                      {[0, midIdx, series.length - 1]
                        .filter((idx, pos, arr) => arr.indexOf(idx) === pos)
                        .map((idx) => (
                          <text
                            key={idx}
                            x={toX(idx)}
                            y={H - 6}
                            textAnchor={idx === 0 ? "start" : idx === series.length - 1 ? "end" : "middle"}
                            className="num fill-faint text-[10px]"
                          >
                            {series[idx]!.date.slice(5)}
                          </text>
                        ))}
                    </svg>
                  </div>
                );
              })()}
            </>
          )}
        </OrderFlowCard>
      </div>


      {/* ROW: After a win or a loss + Streaks, timing and R */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* CARD 7: After a win or a loss */}
        <OrderFlowCard index={6} aria-label="After a win or a loss" className="flex flex-col justify-between p-5 sm:p-6">
          {(visible) => (
            <>
              <div className="mb-5 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.emerald}
                  >
                    <IconMomentum className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      After a win or a loss
                    </h2>
                    <CardInfoButton
                      id="pat-info-momentum"
                      title="Next-trade momentum"
                      description="Shows how your very next trade performs after winning or losing streaks."
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>
                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  Next trade
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {afterStreaks.map((row) => {
                  const val = unit === "r" ? row.avgR : row.avgPnl;
                  const isUnavailableR = unit === "r" && row.trades > 0 && row.avgR === null;
                  const lowData = row.trades > 0 && row.trades < MIN_RELIABLE_TRADES;
                  const ringColor =
                    val != null && val > 0
                      ? "var(--profit)"
                      : val != null && val < 0
                        ? "var(--loss)"
                        : "var(--gold)";

                  return (
                    <div
                      key={row.label}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex items-center justify-between gap-3 p-4 text-left",
                        lowData && "border-dashed opacity-80",
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-ink">{row.label}</p>
                        <p
                          className={cn(
                            "num mt-1.5 text-[20px] font-semibold leading-none tracking-[-0.02em]",
                            row.trades === 0 || isUnavailableR || val == null
                              ? "text-faint"
                              : pnlTone(val),
                          )}
                        >
                          {row.trades === 0 || isUnavailableR || val == null
                            ? "—"
                            : fmtMetric(val, unit, currency)}
                        </p>
                        <p className="num mt-1.5 text-[11px] text-faint">
                          {row.trades > 0 ? `${row.trades}T` : "No trades"}
                          {lowData ? " · low data" : ""}
                        </p>
                      </div>
                      <MetricRing
                        pct={row.trades > 0 ? row.winRate * 100 : 0}
                        size={46}
                        stroke={3.8}
                        color={ringColor}
                        visible={visible}
                      />
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </OrderFlowCard>

        {/* CARD 8: Streaks, timing and R */}
        <OrderFlowCard index={7} aria-label="Streaks, timing and R" className="flex flex-col justify-between p-5 sm:p-6">
          {() => (
            <>
              <div className="mb-4 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div
                    className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                    style={TINT_STYLE.gold}
                  >
                    <IconBars className="h-[18px] w-[18px]" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                      Streaks, timing and R
                    </h2>
                    <CardInfoButton
                      id="pat-info-streaks"
                      title="R-multiple distribution & streaks"
                      description="Distribution of realized R-multiples alongside your longest winning/losing streaks, average green/red day, and median hold times (winners / losers)."
                      activeId={infoPopover?.id ?? null}
                      onToggle={setInfoPopover}
                    />
                  </div>
                </div>
                <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                  R-multiples
                </span>
              </div>

              {/* R Histogram */}
              <div className="rounded-2xl bg-ink/[0.028] px-4 py-3.5">
                {streakHold.rHistogram.every((b) => b.count === 0) ? (
                  <div className="grid h-[136px] place-items-center text-[12.5px] text-faint">
                    Add R-multiples to trades to view R distribution.
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="relative">
                      <div
                        className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong"
                        aria-hidden="true"
                      />
                      <div className="grid grid-cols-6 gap-2">
                        {streakHold.rHistogram.map((b) => {
                          const isNeg = b.tone === "loss";
                          const hPct =
                            b.count > 0 ? Math.max(12, Math.round((b.count / maxHistCount) * 100)) : 0;

                          return (
                            <div key={b.label} className="grid grid-rows-2">
                              <div className="flex h-[54px] flex-col items-center justify-end pb-[1px]">
                                {!isNeg && b.count > 0 && (
                                  <>
                                    <span className="num mb-1 text-[10px] leading-none text-faint">
                                      {b.count}
                                    </span>
                                    <div
                                      className={cn(
                                        "w-full rounded-t-[5px] transition-[height] duration-300",
                                        b.tone === "profit" ? "bg-profit/85" : "bg-muted/60",
                                      )}
                                      style={{ height: `${Math.min(78, hPct * 0.78)}%` }}
                                    />
                                  </>
                                )}
                              </div>

                              <div className="flex h-[54px] flex-col items-center justify-start pt-[1px]">
                                {isNeg && b.count > 0 && (
                                  <>
                                    <div
                                      className="w-full rounded-b-[5px] bg-loss/85 transition-[height] duration-300"
                                      style={{ height: `${Math.min(78, hPct * 0.78)}%` }}
                                    />
                                    <span className="num mt-1 text-[10px] leading-none text-faint">
                                      {b.count}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-6 gap-2 text-center">
                      {streakHold.rHistogram.map((b) => (
                        <span key={b.label} className="num text-[10.5px] text-muted">
                          {b.label}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4 Soft Summary Tiles (no divider lines) */}
              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <div className="of-tile px-3 py-2.5">
                  <p className="text-[10.5px] text-faint">Trade streaks</p>
                  <p className="num mt-1 text-[13.5px] font-semibold text-ink">
                    <span className="text-profit">{streakHold.longestWinTrades}W</span>
                    {" / "}
                    <span className="text-loss">{streakHold.longestLossTrades}L</span>
                  </p>
                </div>
                <div className="of-tile px-3 py-2.5">
                  <p className="text-[10.5px] text-faint">Day streaks</p>
                  <p className="num mt-1 text-[13.5px] font-semibold text-ink">
                    <span className="text-profit">{streakHold.longestGreenDays}G</span>
                    {" / "}
                    <span className="text-loss">{streakHold.longestRedDays}R</span>
                  </p>
                </div>
                <div className="of-tile px-3 py-2.5">
                  <p className="text-[10.5px] text-faint">Avg G / R</p>
                  <p className="num mt-1 truncate text-[12.5px] font-semibold">
                    <span className="text-profit">
                      {streakHold.avgGreenDay > 0
                        ? formatSignedMoney(streakHold.avgGreenDay, currency, { compact: true })
                        : "—"}
                    </span>
                    {" / "}
                    <span className="text-loss">
                      {streakHold.avgRedDay < 0
                        ? formatSignedMoney(streakHold.avgRedDay, currency, { compact: true })
                        : "—"}
                    </span>
                  </p>
                </div>
                <div className="of-tile px-3 py-2.5">
                  <p className="text-[10.5px] text-faint">Median hold</p>
                  <p className="num mt-1 truncate text-[12.5px] font-semibold text-ink">
                    {streakHold.winnersMedianHoldMin != null
                      ? `${Math.round(streakHold.winnersMedianHoldMin)}m`
                      : "—"}
                    {" / "}
                    {streakHold.losersMedianHoldMin != null
                      ? `${Math.round(streakHold.losersMedianHoldMin)}m`
                      : "—"}
                  </p>
                </div>
              </div>
            </>
          )}
        </OrderFlowCard>
      </div>

      {/* CARD 9: Size — tile grid matching Hold duration */}
      <OrderFlowCard index={8} aria-label="Size scaling impact" className="p-5 sm:p-6">
        {(visible) => (
          <>
            <div className="mb-5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div
                  className="of-card-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
                  style={TINT_STYLE.violet}
                >
                  <IconLayers className="h-[18px] w-[18px]" />
                </div>
                <div className="flex items-center gap-1.5">
                  <h2 className="text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
                    Size
                  </h2>
                  <CardInfoButton
                    id="pat-info-size"
                    title="Position size expectancy"
                    description="Compares performance across position size tiers. Groups under 20 trades are marked low data."
                    activeId={infoPopover?.id ?? null}
                    onToggle={setInfoPopover}
                  />
                </div>
              </div>
              <span className="num rounded-full bg-ink/[0.045] px-2.5 py-1 text-[11.5px] font-medium text-muted">
                Net &amp; avg
              </span>
            </div>

            {sizeRows.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-faint">
                No position-size data recorded yet.
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                {sizeRows.map((row) => {
                  const avg = unit === "r" ? row.avgR : row.avgPnl;
                  const net = unit === "r" ? row.totalR : row.netPnl;
                  const lowData = row.trades < MIN_RELIABLE_TRADES;
                  const ringColor =
                    net > 0 ? "var(--profit)" : net < 0 ? "var(--loss)" : "var(--gold)";

                  return (
                    <div
                      key={row.key}
                      tabIndex={0}
                      className={cn(
                        "of-tile flex flex-col justify-between gap-4 p-4 text-left",
                        lowData && "border-dashed opacity-80",
                      )}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[13.5px] font-semibold text-ink">
                            {row.label}
                          </p>
                          <p className="num mt-0.5 text-[11px] text-faint">
                            {row.trades} {row.trades === 1 ? "trade" : "trades"}
                            {lowData ? " · low data" : ""}
                          </p>
                        </div>
                        <MetricRing
                          pct={row.winRate * 100}
                          size={48}
                          stroke={4}
                          color={ringColor}
                          visible={visible}
                        />
                      </div>

                      <div className="flex items-baseline justify-between gap-2">
                        <p className={cn("num text-[24px] font-semibold leading-none tracking-[-0.03em]", pnlTone(net))}>
                          {fmtMetric(net, unit, currency)}
                        </p>
                        <span
                          className={cn(
                            "num text-[11.5px] font-medium",
                            avg == null ? "text-faint" : pnlTone(avg),
                          )}
                        >
                          {avg == null ? "—" : `${fmtMetric(avg, unit, currency)}/t`}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </OrderFlowCard>
    </div>
  );
}
