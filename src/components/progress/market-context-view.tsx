"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CurrencyCode, JournalEntry, TradePlan } from "@/lib/types";
import type { StatUnit } from "@/lib/stats";
import {
  computeAllPlanDimensionSummaries,
  computeBiasAnalytics,
  computeTradeGapSummary,
  isMacroDimension,
  type BiasAnalyticsDimension,
  type BiasReadSnapshotMode,
  type BiasSliceRow,
} from "@/lib/bias-analytics";
import { formatGapShort } from "@/lib/trade-timing";
import { formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

function formatSignedR(value: number): string {
  const sign = value > 0 ? "+" : value < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(value).toFixed(2)}R`;
}

function DimensionBarList({
  rows,
  unit,
  currency,
  maxRows = 5,
}: {
  rows: BiasSliceRow[];
  unit: StatUnit;
  currency: CurrencyCode;
  maxRows?: number;
}) {
  const visible = rows.slice(0, maxRows);
  return (
    <div className="space-y-2.5">
      {visible.map((row) => {
        const winPct = Math.round(row.winRate * 100);
        const net = unit === "r" ? row.totalR : row.netPnl;
        const tone = net > 0 ? "profit" : net < 0 ? "loss" : "neutral";
        const barColor =
          winPct >= 55
            ? "bg-profit/80"
            : winPct <= 40 && row.trades > 0
              ? "bg-loss/75"
              : "bg-gold/80";

        return (
          <div key={row.key} className="space-y-1">
            <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
              <span className="truncate font-medium text-ink">{row.label}</span>
              <span className="num flex shrink-0 items-center gap-2 text-[12px]">
                <span className="text-muted">{winPct}%</span>
                <span className="text-faint">{row.trades}T</span>
                <span
                  className={cn(
                    "font-semibold",
                    tone === "profit"
                      ? "text-profit"
                      : tone === "loss"
                        ? "text-loss"
                        : "text-muted",
                  )}
                >
                  {unit === "r"
                    ? formatSignedR(net)
                    : formatSignedMoney(net, currency, { compact: true })}
                </span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink/[0.06] dark:bg-white/[0.07]">
              <div
                className={cn("h-full rounded-full transition-[width] duration-300", barColor)}
                style={{ width: `${Math.max(4, Math.min(100, winPct))}%` }}
              />
            </div>
          </div>
        );
      })}
      {rows.length > maxRows && (
        <p className="pt-0.5 text-[11px] text-faint">+{rows.length - maxRows} more</p>
      )}
    </div>
  );
}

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
  // Default view set to Grid View per Analytics spec
  const [layout, setLayout] = useState<"grid" | "table">("grid");
  const [dimension, setDimension] = useState<BiasAnalyticsDimension>("daily_bias");
  const [mode, setMode] = useState<BiasReadSnapshotMode>("current");
  const [showDetails, setShowDetails] = useState(false);

  const summary = useMemo(
    () => computeAllPlanDimensionSummaries(entries, plans, dailyPlans, mode),
    [entries, plans, dailyPlans, mode],
  );

  const gapSummary = useMemo(() => computeTradeGapSummary(entries), [entries]);

  const activeResult = useMemo(
    () => computeBiasAnalytics(entries, plans, dimension, mode, dailyPlans),
    [entries, plans, dimension, mode, dailyPlans],
  );

  const { coverage, highlights, dimensions, cards } = summary;
  const activeMeta = dimensions.find((d) => d.id === dimension) ?? dimensions[0]!;
  const isMacro = isMacroDimension(dimension);

  const gapChartData = useMemo(
    () =>
      gapSummary.bucketRows.map((b) => ({
        label: b.label,
        winPct: Math.round(b.winRate * 100),
        trades: b.trades,
        avgR: b.avgR != null ? Number(b.avgR.toFixed(2)) : null,
        netPnl: b.netPnl,
      })),
    [gapSummary.bucketRows],
  );

  const hasAnyData = cards.length > 0 || gapSummary.sampleCount > 0;

  return (
    <div className="space-y-4">
      {/* Compact Header Strip */}
      <section className="panel flex flex-col gap-3 px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-[19px] font-semibold tracking-[-0.022em] text-ink">
            Plan &amp; Context
          </h2>
          <span className="num text-[12.5px] text-faint">
            {coverage.withStructuredBias} / {coverage.totalTrades}{" "}
            {coverage.totalTrades === 1 ? "trade" : "trades"}
            {coverage.withMacroContext > 0
              ? ` · ${coverage.macroAssociated} near news`
              : ""}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Grid | Table View Switcher (Grid is default) */}
          <div
            role="group"
            aria-label="Analytics layout"
            className="inline-flex w-fit items-center rounded-full border border-line/85 bg-ink/[0.04] p-0.5 dark:border-white/[0.08] dark:bg-white/[0.04]"
          >
            {(
              [
                ["grid", "Grid"],
                ["table", "Table"],
              ] as const
            ).map(([id, label]) => {
              const active = layout === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (!active) haptic.selection();
                    setLayout(id);
                  }}
                  className={cn(
                    "relative isolate rounded-full px-3 py-1 text-[12px] font-semibold transition-colors",
                    active ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="ctx-layout-mode"
                      transition={
                        reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }
                      }
                      className="absolute inset-0 -z-10 rounded-full border border-line-strong bg-surface shadow-xs dark:border-white/[0.12] dark:bg-white/[0.1]"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          {/* Original Plan vs Latest Read Toggle */}
          <div
            role="group"
            aria-label="Snapshot basis"
            className="inline-flex w-fit items-center rounded-full border border-line/85 bg-ink/[0.04] p-0.5 dark:border-white/[0.08] dark:bg-white/[0.04]"
          >
            {(
              [
                ["current", "Latest"],
                ["initial", "Original"],
              ] as [BiasReadSnapshotMode, string][]
            ).map(([id, label]) => {
              const active = mode === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    if (!active) haptic.selection();
                    setMode(id);
                  }}
                  className={cn(
                    "relative isolate rounded-full px-3.5 py-1 text-[12px] font-semibold transition-colors",
                    active ? "text-on-gold" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="ctx-snapshot-mode"
                      transition={
                        reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }
                      }
                      className="absolute inset-0 -z-10 rounded-full border border-gold-strong/80 bg-gradient-to-b from-gold-strong to-gold-deep shadow-[0_4px_12px_-5px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)]"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Empty State */}
      {!hasAnyData ? (
        <section className="panel px-6 py-12 text-center sm:px-10">
          <div className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-gold/15 text-gold-deep dark:text-gold">
            <svg
              viewBox="0 0 20 20"
              className="h-4.5 w-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden
            >
              <path d="M3 14.5 8 9.5l3.5 3.5L17 6.5" />
              <path d="M13 6.5h4v4" />
            </svg>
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
          {/* Data-Backed Highlights Row */}
          {highlights.length > 0 && (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {highlights.map((item) => {
                const dotTone =
                  item.tone === "profit"
                    ? "bg-profit"
                    : item.tone === "loss"
                      ? "bg-loss"
                      : "bg-gold";
                return (
                  <div key={item.id} className="ap-tile">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "grid h-7 w-7 place-items-center rounded-full",
                          item.tone === "profit"
                            ? "bg-profit/15"
                            : item.tone === "loss"
                              ? "bg-loss/15"
                              : "bg-gold/15",
                        )}
                        aria-hidden
                      >
                        <span className={cn("h-2 w-2 rounded-full", dotTone)} />
                      </span>
                      <span
                        className={cn(
                          "num text-[13px] font-semibold",
                          item.tone === "profit"
                            ? "text-profit"
                            : item.tone === "loss"
                              ? "text-loss"
                              : "text-ink",
                        )}
                      >
                        {item.metric}
                      </span>
                    </div>
                    <div className="mt-2.5">
                      <p className="truncate text-[15px] font-semibold tracking-[-0.018em] text-ink">
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-[12.5px] text-muted">{item.detail}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Trade Gap Pacing Panel (Avg gap, after win vs after loss, win rate by bucket) */}
          {gapSummary.sampleCount > 0 && (
            <section
              className="panel overflow-hidden rounded-[22px] p-5 sm:p-6"
              aria-label="Trade gap pacing"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-ink">
                  Trade Gap
                </h3>
                <span className="num text-[12px] text-faint">
                  {gapSummary.sampleCount} consecutive{" "}
                  {gapSummary.sampleCount === 1 ? "pair" : "pairs"}
                </span>
              </div>

              <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(220px,0.9fr)_1.4fr]">
                <dl className="grid grid-cols-3 gap-2.5 lg:grid-cols-1">
                  <div className="rounded-[16px] border border-white/[0.06] bg-ink/[0.03] px-3.5 py-3 dark:bg-white/[0.03]">
                    <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
                      Avg gap
                    </dt>
                    <dd className="kpi num mt-1 text-[20px] font-semibold text-ink">
                      {formatGapShort(gapSummary.avgGapMs, false) ?? "—"}
                    </dd>
                  </div>
                  <div className="rounded-[16px] border border-white/[0.06] bg-ink/[0.03] px-3.5 py-3 dark:bg-white/[0.03]">
                    <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
                      After win
                    </dt>
                    <dd className="kpi num mt-1 text-[20px] font-semibold text-profit">
                      {formatGapShort(gapSummary.avgGapAfterWinMs, false) ?? "—"}
                    </dd>
                  </div>
                  <div className="rounded-[16px] border border-white/[0.06] bg-ink/[0.03] px-3.5 py-3 dark:bg-white/[0.03]">
                    <dt className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
                      After loss
                    </dt>
                    <dd className="kpi num mt-1 text-[20px] font-semibold text-loss">
                      {formatGapShort(gapSummary.avgGapAfterLossMs, false) ?? "—"}
                    </dd>
                  </div>
                </dl>

                <div className="h-[190px] w-full rounded-[16px] border border-white/[0.06] bg-ink/[0.02] p-3 dark:bg-white/[0.02]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={gapChartData}
                      margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                    >
                      <XAxis
                        dataKey="label"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: "var(--muted)", fontSize: 11.5 }}
                      />
                      <YAxis
                        domain={[0, 100]}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fill: "var(--faint)", fontSize: 11 }}
                      />
                      <Tooltip
                        cursor={{ fill: "rgba(255,255,255,0.04)" }}
                        contentStyle={{
                          background: "var(--surface)",
                          border: "1px solid var(--line)",
                          borderRadius: 12,
                          fontSize: 12,
                        }}
                        formatter={(value, _name, item) => {
                          const payload = item?.payload as {
                            trades?: number;
                            avgR?: number | null;
                          };
                          const rTxt =
                            payload?.avgR != null ? ` · ${formatSignedR(payload.avgR)}` : "";
                          return [
                            `${value}% win (${payload?.trades ?? 0}T${rTxt})`,
                            "Win rate",
                          ];
                        }}
                      />
                      <Bar dataKey="winPct" radius={[8, 8, 4, 4]} maxBarSize={42}>
                        {gapChartData.map((entry) => (
                          <Cell
                            key={entry.label}
                            fill={
                              entry.trades === 0
                                ? "rgba(148,163,184,0.22)"
                                : entry.winPct >= 55
                                  ? "var(--profit)"
                                  : entry.winPct <= 40
                                    ? "var(--loss)"
                                    : "var(--gold)"
                            }
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </section>
          )}

          {/* GRID VIEW (default): Data-driven cards for every populated Plan & Timing dimension */}
          {layout === "grid" ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {cards.map((card) => (
                <button
                  key={card.meta.id}
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    setDimension(card.meta.id);
                    setLayout("table");
                  }}
                  className="panel group flex flex-col justify-between rounded-[22px] p-5 text-left transition-[transform,border-color,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-line-strong active:scale-[0.99]"
                >
                  <div className="w-full">
                    <div className="mb-3.5 flex items-baseline justify-between gap-2">
                      <h3 className="truncate text-[15px] font-semibold tracking-[-0.018em] text-ink">
                        {card.meta.label}
                      </h3>
                      <span className="num shrink-0 text-[11.5px] text-faint">
                        {card.totalTrades}T
                      </span>
                    </div>
                    <DimensionBarList
                      rows={card.rows}
                      unit={unit}
                      currency={currency}
                      maxRows={5}
                    />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            /* TABLE VIEW: Detailed drill-down across all built-in + custom dimensions */
            <section className="panel overflow-hidden" aria-label="Market context breakdown">
              <div className="space-y-3 border-b border-line-soft px-6 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-baseline gap-2.5">
                    <h3 className="text-[16px] font-semibold tracking-[-0.02em] text-ink">
                      {activeMeta.label}
                    </h3>
                    <span className="num text-[12px] text-faint">
                      {activeResult.rows.length}{" "}
                      {activeResult.rows.length === 1 ? "segment" : "segments"}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-expanded={showDetails}
                    onClick={() => {
                      haptic.selection();
                      setShowDetails((v) => !v);
                    }}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                      showDetails
                        ? "bg-gold/15 text-gold-deep dark:text-gold"
                        : "text-faint hover:bg-ink/[0.04] hover:text-ink dark:hover:bg-white/[0.06]",
                    )}
                  >
                    Details
                  </button>
                </div>

                {showDetails && (
                  <p className="rounded-[12px] border border-line-soft/80 bg-well/40 px-3.5 py-2.5 text-[12px] leading-relaxed text-muted">
                    {isMacro
                      ? "Correlation only — proximity to scheduled releases does not imply causation."
                      : "Grouped by confirmed pre-trade plan & timing selections."}
                    {coverage.legacyUnlinked > 0
                      ? ` ${coverage.legacyUnlinked} unlinked ${coverage.legacyUnlinked === 1 ? "trade" : "trades"} excluded.`
                      : ""}
                  </p>
                )}

                <div
                  role="tablist"
                  aria-label="Context dimension"
                  className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
                >
                  {dimensions.map((opt) => {
                    const active = dimension === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          if (!active) haptic.selection();
                          setDimension(opt.id);
                        }}
                        className={cn(
                          "relative isolate shrink-0 rounded-full px-3.5 py-1.5 text-[12.5px] font-medium transition-colors",
                          active ? "text-on-gold" : "text-muted hover:text-ink",
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="context-dim-pill"
                            transition={
                              reduce
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 500, damping: 36 }
                            }
                            className="absolute inset-0 -z-10 rounded-full bg-gradient-to-b from-gold-strong to-gold-deep shadow-xs"
                          />
                        )}
                        <span className="relative z-10">{opt.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {activeResult.rows.length === 0 ? (
                <div className="px-6 py-10 text-center text-[13.5px] text-faint">
                  No trades for {activeMeta.label}.
                </div>
              ) : (
                <div className="divide-y divide-line-soft">
                  <div className="grid grid-cols-[minmax(110px,1.2fr)_64px_92px] items-center gap-4 px-6 py-2.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint sm:grid-cols-[minmax(160px,1.4fr)_110px_72px_72px_84px_118px]">
                    <span>Segment</span>
                    <span className="hidden text-right sm:inline">Expectancy</span>
                    <span className="text-right">Trades</span>
                    <span className="hidden text-right sm:inline">Win %</span>
                    <span className="hidden text-right sm:inline">Avg R</span>
                    <span className="text-right">Net ({unit === "r" ? "R" : currency})</span>
                  </div>

                  {activeResult.rows.map((row) => {
                    const net = unit === "r" ? row.totalR : row.netPnl;
                    const avg = unit === "r" ? row.avgR : row.avgPnl;
                    const tone = net > 0 ? "profit" : net < 0 ? "loss" : "neutral";

                    return (
                      <div
                        key={row.key}
                        className="grid grid-cols-[minmax(110px,1.2fr)_64px_92px] items-center gap-4 px-6 py-3.5 transition-colors hover:bg-well sm:grid-cols-[minmax(160px,1.4fr)_110px_72px_72px_84px_118px]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                            {row.label}
                          </p>
                          <p className="num mt-0.5 text-[12px] text-faint sm:hidden">
                            {Math.round(row.winRate * 100)}% win
                            {avg != null
                              ? ` · ${
                                  unit === "r"
                                    ? formatSignedR(avg)
                                    : formatSignedMoney(avg, currency, { compact: true })
                                }`
                              : ""}
                          </p>
                        </div>

                        <span
                          className={cn(
                            "num hidden text-right text-[14px] font-medium sm:inline",
                            avg != null && avg > 0
                              ? "text-profit"
                              : avg != null && avg < 0
                                ? "text-loss"
                                : "text-muted",
                          )}
                        >
                          {avg == null
                            ? "—"
                            : unit === "r"
                              ? formatSignedR(avg)
                              : formatSignedMoney(avg, currency, { compact: true })}
                        </span>

                        <span className="num text-right text-[14px] text-muted">{row.trades}</span>

                        <span className="num hidden text-right text-[14px] text-muted sm:inline">
                          {Math.round(row.winRate * 100)}%
                        </span>

                        <span
                          className={cn(
                            "num hidden text-right text-[14px] sm:inline",
                            row.avgR != null && row.avgR > 0
                              ? "text-profit"
                              : row.avgR != null && row.avgR < 0
                                ? "text-loss"
                                : "text-faint",
                          )}
                        >
                          {row.avgR != null ? formatSignedR(row.avgR) : "—"}
                        </span>

                        <span
                          className={cn(
                            "num text-right text-[15px] font-semibold",
                            tone === "profit"
                              ? "text-profit"
                              : tone === "loss"
                                ? "text-loss"
                                : "text-muted",
                          )}
                        >
                          {unit === "r" ? formatSignedR(net) : formatSignedMoney(net, currency)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
