"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  Bar,
  BarChart,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  type TooltipProps,
} from "recharts";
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

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

interface BarDatum {
  label: string;
  value: number;
  trades: number;
  winRate: number;
}

function MetricTooltip({
  active,
  payload,
  unit,
  currency,
}: TooltipProps<number, string> & { unit: StatUnit; currency: CurrencyCode }) {
  const d = payload?.[0]?.payload as BarDatum | undefined;
  if (!active || !d) return null;
  return (
    <div className="rounded-xl border border-line-strong bg-overlay/95 px-3 py-2 shadow-xl backdrop-blur">
      <p className="text-[11px] font-medium text-muted">{d.label}</p>
      <p className={cn("num mt-0.5 text-[13.5px]", d.value > 0 ? "text-profit" : d.value < 0 ? "text-loss" : "text-muted")}>
        {unit === "r" ? fmtR(d.value) : formatSignedMoney(d.value, currency)}
        <span className="ml-1 text-[11px] font-normal text-faint">/ trade</span>
      </p>
      <p className="mt-0.5 text-[11px] tabular text-faint">
        {d.trades} {d.trades === 1 ? "trade" : "trades"} · {Math.round(d.winRate * 100)}% win
      </p>
    </div>
  );
}

function ExpectancyBarChart({
  data,
  unit,
  currency,
  emptyLabel,
}: {
  data: BarDatum[];
  unit: StatUnit;
  currency: CurrencyCode;
  emptyLabel: string;
}) {
  const hasAny = data.some((d) => d.trades > 0);
  if (!hasAny) {
    return (
      <div className="grid h-[210px] place-items-center text-center">
        <p className="max-w-[240px] text-[12.5px] text-faint">{emptyLabel}</p>
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={210}>
      <BarChart data={data} margin={{ top: 10, right: 6, bottom: 0, left: 0 }} barCategoryGap="28%">
        <XAxis
          dataKey="label"
          tick={{ fill: "var(--color-muted)", fontSize: 11, fontFamily: "var(--font-sans)" }}
          axisLine={{ stroke: "var(--color-line)" }}
          tickLine={false}
        />
        <YAxis
          tickFormatter={(v: number) =>
            unit === "r"
              ? `${v > 0 ? "+" : v < 0 ? "\u2212" : ""}${Math.abs(v).toFixed(1)}R`
              : formatSignedMoney(v, currency, { compact: true }).replace("+", "")
          }
          tick={{ fill: "var(--color-faint)", fontSize: 10, fontFamily: "var(--font-mono)" }}
          axisLine={false}
          tickLine={false}
          width={50}
        />
        <ReferenceLine y={0} stroke="var(--color-line-strong)" strokeWidth={1.2} />
        <Tooltip
          content={<MetricTooltip unit={unit} currency={currency} />}
          cursor={{ fill: "color-mix(in srgb, var(--color-muted) 8%, transparent)" }}
        />
        <Bar dataKey="value" radius={[5, 5, 5, 5]} animationDuration={550} animationEasing="ease-out">
          {data.map((d) => (
            <Cell
              key={d.label}
              fill={
                d.trades === 0
                  ? "var(--color-line-soft)"
                  : d.value > 0
                    ? "var(--color-profit)"
                    : d.value < 0
                      ? "var(--color-loss)"
                      : "var(--color-line-strong)"
              }
              fillOpacity={0.85}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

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
  const [ddHoverIdx, setDdHoverIdx] = useState<number | null>(null);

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
  const maxSizeAbs = useMemo(() => {
    if (sizeRows.length === 0) return 1;
    return Math.max(
      ...sizeRows.map((r) => Math.abs(unit === "r" ? (r.avgR ?? 0) : r.avgPnl)),
      1,
    );
  }, [sizeRows, unit]);
  const maxHistCount = useMemo(
    () => Math.max(1, ...streakHold.rHistogram.map((b) => b.count)),
    [streakHold.rHistogram],
  );

  const waitData = useMemo<BarDatum[]>(
    () =>
      waitRows.map((w) => ({
        label: w.bucket,
        value: unit === "r" ? (w.avgR ?? 0) : w.avgPnl,
        trades: w.trades,
        winRate: w.winRate,
      })),
    [waitRows, unit],
  );

  const ordinalData = useMemo<BarDatum[]>(
    () =>
      ordinalRows.map((o) => ({
        label: o.ordinalLabel,
        value: unit === "r" ? (o.avgR ?? 0) : o.avgPnl,
        trades: o.trades,
        winRate: o.winRate,
      })),
    [ordinalRows, unit],
  );

  const maxHoldAbs = useMemo(() => {
    if (holdRows.length === 0) return 1;
    return Math.max(...holdRows.map((r) => Math.abs(unit === "r" ? (r.avgR ?? 0) : r.avgPnl)), 1);
  }, [holdRows, unit]);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Post-loss wait time */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-6"
        aria-label="Post-loss wait time"
      >
        <div className="flex items-baseline justify-between px-5 pt-5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Cooldown</p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              After a loss
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">Avg / trade</span>
        </div>

        <div className="px-3 pt-3">
          <ExpectancyBarChart
            data={waitData}
            unit={unit}
            currency={currency}
            emptyLabel="Log entry & exit times on same-day trades to measure post-loss cooldown."
          />
        </div>

        <div className="mt-auto grid grid-cols-4 gap-px border-t border-line-soft bg-line-soft">
          {waitRows.map((w) => {
            const val = unit === "r" ? w.avgR : w.avgPnl;
            return (
              <div key={w.bucket} className="bg-surface px-3 py-3 text-center">
                <p className="text-[10.5px] font-medium text-faint">{w.bucket}</p>
                <p
                  className={cn(
                    "num mt-1 text-[13px]",
                    w.trades === 0 || val == null
                      ? "text-faint"
                      : val > 0
                        ? "text-profit"
                        : val < 0
                          ? "text-loss"
                          : "text-muted",
                  )}
                >
                  {w.trades === 0 || val == null
                    ? "—"
                    : unit === "r"
                      ? fmtR(val)
                      : formatSignedMoney(val, currency, { compact: true })}
                </p>
                <p className="mt-0.5 text-[10.5px] tabular text-faint">{w.trades}t</p>
              </div>
            );
          })}
        </div>
      </motion.section>

      {/* Trade of the day */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.05, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-6"
        aria-label="Trade of the day"
      >
        <div className="flex items-baseline justify-between px-5 pt-5">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Fatigue</p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Trade of the day
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">Avg / trade</span>
        </div>

        <div className="px-3 pt-3">
          <ExpectancyBarChart
            data={ordinalData}
            unit={unit}
            currency={currency}
            emptyLabel="Log multiple trades in a session to see performance by trade number."
          />
        </div>

        <div className="mt-auto grid grid-cols-5 gap-px border-t border-line-soft bg-line-soft">
          {ordinalRows.map((o) => {
            const val = unit === "r" ? o.avgR : o.avgPnl;
            return (
              <div key={o.ordinalLabel} className="bg-surface px-2 py-3 text-center">
                <p className="text-[10.5px] font-medium text-faint">{o.ordinalLabel}</p>
                <p
                  className={cn(
                    "num mt-1 text-[12.5px]",
                    o.trades === 0 || val == null
                      ? "text-faint"
                      : val > 0
                        ? "text-profit"
                        : val < 0
                          ? "text-loss"
                          : "text-muted",
                  )}
                >
                  {o.trades === 0 || val == null
                    ? "—"
                    : unit === "r"
                      ? fmtR(val)
                      : formatSignedMoney(val, currency, { compact: true })}
                </p>
                <p className="mt-0.5 text-[10.5px] tabular text-faint">{o.trades}t</p>
              </div>
            );
          })}
        </div>
      </motion.section>

      {/* Hold duration expectancy */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.1, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="Hold duration"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Patience</p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Hold duration
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">Avg &amp; net</span>
        </div>

        {holdRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            Add entry &amp; exit times (or hold duration) to compare quick scalps vs. runners.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {holdRows.map((row) => {
              const avg = unit === "r" ? (row.avgR ?? 0) : row.avgPnl;
              const net = unit === "r" ? row.totalR : row.netPnl;
              const pct = Math.min(100, Math.round((Math.abs(avg) / maxHoldAbs) * 100));
              const tone = avg > 0 ? "profit" : avg < 0 ? "loss" : "neutral";

              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[minmax(0,1.2fr)_56px_64px_84px_92px] items-center gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-well"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{row.label}</p>
                    <div className="mt-1.5 h-[3px] w-full max-w-[200px] overflow-hidden rounded-full bg-line-soft">
                      <motion.div
                        initial={reduce ? false : { width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.36, ease: IOS_EASE }}
                        className={cn(
                          "h-full rounded-full",
                          tone === "profit" ? "bg-profit" : tone === "loss" ? "bg-loss" : "bg-line-strong",
                        )}
                      />
                    </div>
                  </div>
                  <span className="num text-right text-muted">{row.trades}t</span>
                  <span className="num text-right text-muted">{Math.round(row.winRate * 100)}%</span>
                  <span
                    className={cn(
                      "num text-right",
                      tone === "profit" ? "text-profit" : tone === "loss" ? "text-loss" : "text-muted",
                    )}
                  >
                    {unit === "r" ? fmtR(avg) : formatSignedMoney(avg, currency, { compact: true })}
                  </span>
                  <span
                    className={cn(
                      "num text-right",
                      net > 0 ? "text-profit" : net < 0 ? "text-loss" : "text-muted",
                    )}
                  >
                    {unit === "r" ? fmtR(net) : formatSignedMoney(net, currency, { compact: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* How did the day end after trade # */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.12, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-6"
        aria-label="How did the day end after trade number"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Session arc
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Day after trade #
            </h2>
          </div>

          <div
            role="radiogroup"
            aria-label="Trade ordinal"
            className="inline-flex items-center gap-0.5 rounded-full border border-line bg-canvas/60 p-0.5"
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
                    "num relative isolate rounded-full px-2.5 py-1 text-[12px] font-medium transition-colors",
                    active ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="behaviour-ordinal-pill"
                      transition={
                        reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }
                      }
                      className="absolute inset-0 -z-10 rounded-full border border-line-strong bg-raised shadow-xs"
                    />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {dayAfter.wonIt.days === 0 && dayAfter.lostIt.days === 0 ? (
          <div className="grid h-[190px] place-items-center px-5 text-center text-[13px] text-faint">
            Log at least {ordinal + 1} trades in a session to see rest-of-day outcomes.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {(
              [
                { label: "Won it", bucket: dayAfter.wonIt },
                { label: "Lost it", bucket: dayAfter.lostIt },
              ] as { label: string; bucket: DayAfterTradeBucket }[]
            ).map(({ label, bucket }) => {
              const val = unit === "r" ? bucket.restTotalR : bucket.restNetPnl;
              const isUnavailableR = unit === "r" && bucket.restTotalR === null;
              return (
                <div
                  key={label}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-[110px]">
                    <p className="text-[13.5px] font-medium text-ink">{label}</p>
                    <p className="num mt-0.5 text-[11.5px] text-faint">
                      {bucket.days} {bucket.days === 1 ? "day" : "days"}
                      {bucket.days > 0 && (
                        <>
                          {" · "}
                          {bucket.greenDays}G {bucket.redDays}R
                          {bucket.breakevenDays > 0 ? ` ${bucket.breakevenDays}BE` : ""}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-1 flex-wrap items-center gap-1" aria-hidden>
                    {bucket.dayOutcomes.slice(-24).map((d) => (
                      <span
                        key={d.date}
                        title={`${d.date} · ${d.restTrades} after · ${formatSignedMoney(d.restPnl, currency)}`}
                        className={cn(
                          "h-3 w-3 rounded-[3px]",
                          d.restOutcome === "green"
                            ? "bg-profit/85"
                            : d.restOutcome === "red"
                              ? "bg-loss/85"
                              : "bg-muted/50",
                        )}
                      />
                    ))}
                  </div>

                  <div className="min-w-[84px] text-right">
                    <p
                      className={cn(
                        "num text-[14px] font-medium",
                        bucket.days === 0 || isUnavailableR
                          ? "text-faint"
                          : val != null && val > 0
                            ? "text-profit"
                            : val != null && val < 0
                              ? "text-loss"
                              : "text-muted",
                      )}
                    >
                      {bucket.days === 0
                        ? "—"
                        : isUnavailableR
                          ? "—"
                          : unit === "r"
                            ? fmtR(val ?? 0)
                            : bucket.restNetPnl === 0
                              ? formatMoney(0, currency)
                              : formatSignedMoney(bucket.restNetPnl, currency, { compact: true })}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-faint">
                      {isUnavailableR && bucket.days > 0 ? "R unavailable" : "Rest of day"}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* Drawdown from high */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.15, ease: IOS_EASE }}
        className="panel relative flex flex-col justify-between p-5 lg:col-span-6"
        aria-label="Drawdown from high"
      >
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Underwater
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Drawdown from high
            </h2>
          </div>
          <span
            className={cn(
              "num text-[12px] font-medium",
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
          const hovered = ddHoverIdx != null ? series[ddHoverIdx] ?? null : null;
          const midIdx = Math.floor(series.length / 2);

          let troughIdx = 0;
          for (let i = 1; i < series.length; i++) {
            if (series[i]!.drawdownUsd < series[troughIdx]!.drawdownUsd) troughIdx = i;
          }
          const troughPt = series[troughIdx]!;
          const sliceW = plotW / Math.max(1, series.length - 1);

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

                {/* 0 baseline, mid guide & max drawdown guide */}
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

                {/* Max drawdown trough marker */}
                <circle
                  cx={toX(troughIdx)}
                  cy={toY(troughPt.drawdownUsd)}
                  r={3.5}
                  fill="var(--loss)"
                  stroke="var(--surface)"
                  strokeWidth={1.5}
                />

                {/* Date axis labels */}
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

                {/* Hover vertical guide & dot */}
                {hovered && ddHoverIdx != null && (
                  <>
                    <line
                      x1={toX(ddHoverIdx)}
                      x2={toX(ddHoverIdx)}
                      y1={padT}
                      y2={H - padB}
                      stroke="var(--line-strong)"
                      strokeDasharray="2 2"
                      strokeWidth={1}
                    />
                    <circle
                      cx={toX(ddHoverIdx)}
                      cy={toY(hovered.drawdownUsd)}
                      r={4.5}
                      fill="var(--loss)"
                      stroke="var(--surface)"
                      strokeWidth={1.5}
                    />
                  </>
                )}

                {/* Clamped interactive hover slices */}
                {series.map((pt, i) => {
                  const xStart = Math.max(padL, toX(i) - sliceW / 2);
                  const xEnd = Math.min(W - padR, toX(i) + sliceW / 2);
                  return (
                    <rect
                      key={pt.date}
                      x={xStart}
                      y={padT}
                      width={Math.max(1, xEnd - xStart)}
                      height={plotH}
                      fill="transparent"
                      className="cursor-pointer"
                      onMouseEnter={() => setDdHoverIdx(i)}
                      onMouseLeave={() => setDdHoverIdx(null)}
                    />
                  );
                })}
              </svg>

              {hovered && (
                <div
                  className="pointer-events-none absolute top-1 right-1 z-20 rounded-full border border-line bg-overlay/95 px-3 py-1 text-[11.5px] shadow-[var(--shadow-rest)] backdrop-blur-md"
                  role="status"
                >
                  <span className="num text-muted">{hovered.date}</span>
                  <span className="text-faint"> · </span>
                  <span className={cn("num font-medium", hovered.drawdownUsd < 0 ? "text-loss" : "text-ink")}>
                    {hovered.drawdownUsd === 0
                      ? "At high"
                      : formatSignedMoney(hovered.drawdownUsd, currency)}
                  </span>
                </div>
              )}
            </div>
          );
        })()}
      </motion.section>

      {/* Your drawdowns, one by one */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.18, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="Your drawdowns, one by one"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Episodes
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Your drawdowns, one by one
            </h2>
          </div>
          <span className="num text-[11.5px] text-faint">
            {drawdown.episodes.length} {drawdown.episodes.length === 1 ? "episode" : "episodes"}
          </span>
        </div>

        {drawdown.episodes.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            No drawdown episodes recorded.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {drawdown.episodes.map((ep, idx) => (
              <div
                key={`${ep.startDate}-${ep.troughDate}-${idx}`}
                className="grid grid-cols-[minmax(0,1.4fr)_90px_84px_96px] items-center gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-well"
              >
                <div className="min-w-0">
                  <p className="num truncate font-medium text-ink">
                    {ep.startDate} → {ep.recoveryDate ?? "Open"}
                  </p>
                  <p className="num mt-0.5 text-[11px] text-faint">
                    Trough {ep.troughDate}
                  </p>
                </div>
                <span className="num text-right font-medium text-loss">
                  {formatSignedMoney(ep.depthUsd, currency, { compact: true })}
                </span>
                <span className="num text-right text-muted">
                  {ep.daysDown}d down
                </span>
                <span
                  className={cn(
                    "num text-right",
                    ep.daysToRecover != null ? "text-profit" : "text-gold",
                  )}
                >
                  {ep.daysToRecover != null ? `${ep.daysToRecover}d rec` : "Unrecovered"}
                </span>
              </div>
            ))}
          </div>
        )}
      </motion.section>

      {/* After a win or a loss */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.2, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-6"
        aria-label="After a win or a loss"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Momentum
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              After a win or a loss
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">Next trade</span>
        </div>

        <div className="divide-y divide-line-soft">
          {afterStreaks.map((row) => {
            const val = unit === "r" ? row.avgR : row.avgPnl;
            const isUnavailableR = unit === "r" && row.trades > 0 && row.avgR === null;
            return (
              <div
                key={row.label}
                className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
              >
                <div className="min-w-0">
                  <p className="font-medium text-ink">{row.label}</p>
                  <p className="num mt-0.5 text-[11.5px] text-faint">
                    {row.trades > 0
                      ? `${row.trades} ${row.trades === 1 ? "trade" : "trades"} · ${Math.round(row.winRate * 100)}% win`
                      : "No trades"}
                  </p>
                </div>

                <div className="text-right">
                  <p
                    className={cn(
                      "num text-[14px] font-medium",
                      row.trades === 0 || isUnavailableR
                        ? "text-faint"
                        : val != null && val > 0
                          ? "text-profit"
                          : val != null && val < 0
                            ? "text-loss"
                            : "text-muted",
                    )}
                  >
                    {row.trades === 0 || isUnavailableR
                      ? "—"
                      : unit === "r"
                        ? fmtR(val ?? 0)
                        : row.avgPnl === 0
                          ? formatMoney(0, currency)
                          : formatSignedMoney(row.avgPnl, currency, { compact: true })}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-faint">
                    {isUnavailableR ? "R unavailable" : "Avg / trade"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </motion.section>

      {/* Streaks, timing and R */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.22, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-6"
        aria-label="Streaks, timing and R"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Distribution
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Streaks, timing and R
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">R-multiples</span>
        </div>

        {/* R Histogram (positive above 0-axis, negative below 0-axis) */}
        <div className="px-5 pt-4 pb-3">
          {streakHold.rHistogram.every((b) => b.count === 0) ? (
            <div className="grid h-[144px] place-items-center rounded-[10px] border border-dashed border-line-soft text-[12.5px] text-faint">
              Add R-multiples to trades to view R distribution.
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                {/* Zero baseline */}
                <div
                  className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-line-strong"
                  aria-hidden
                />
                <div className="grid grid-cols-6 gap-2">
                  {streakHold.rHistogram.map((b) => {
                    const isNeg = b.tone === "loss";
                    const hPct =
                      b.count > 0 ? Math.max(12, Math.round((b.count / maxHistCount) * 100)) : 0;

                    return (
                      <div key={b.label} className="grid grid-rows-2">
                        {/* Top half: >= 0R grows upward from 0 line */}
                        <div className="flex h-[58px] flex-col items-center justify-end pb-[1px]">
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

                        {/* Bottom half: < 0R grows downward below 0 line */}
                        <div className="flex h-[58px] flex-col items-center justify-start pt-[1px]">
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

        {/* Streak & Hold Summary Grid */}
        <div className="grid grid-cols-2 gap-px border-t border-line-soft bg-line-soft sm:grid-cols-4">
          <div className="bg-surface px-4 py-3">
            <p className="text-[10.5px] text-faint">Trade streaks</p>
            <p className="num mt-1 text-[13px] font-medium text-ink">
              <span className="text-profit">{streakHold.longestWinTrades}W</span>
              {" / "}
              <span className="text-loss">{streakHold.longestLossTrades}L</span>
            </p>
          </div>
          <div className="bg-surface px-4 py-3">
            <p className="text-[10.5px] text-faint">Day streaks</p>
            <p className="num mt-1 text-[13px] font-medium text-ink">
              <span className="text-profit">{streakHold.longestGreenDays}G</span>
              {" / "}
              <span className="text-loss">{streakHold.longestRedDays}R</span>
            </p>
          </div>
          <div className="bg-surface px-4 py-3">
            <p className="text-[10.5px] text-faint">Avg green / red</p>
            <p className="num mt-1 truncate text-[12.5px] font-medium">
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
          <div className="bg-surface px-4 py-3">
            <p className="text-[10.5px] text-faint">Median hold</p>
            <p className="num mt-1 truncate text-[12.5px] font-medium text-ink">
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
      </motion.section>

      {/* Size scaling impact */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.24, ease: IOS_EASE }}
        className="panel overflow-hidden lg:col-span-12"
        aria-label="Size scaling impact"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Sizing
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Size
            </h2>
          </div>
          <span className="text-[11.5px] text-faint">Avg &amp; net</span>
        </div>

        {sizeRows.length === 0 ? (
          <div className="px-5 py-10 text-center text-[13px] text-faint">
            No position-size data recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {sizeRows.map((row) => {
              const avg = unit === "r" ? row.avgR : row.avgPnl;
              const net = unit === "r" ? row.totalR : row.netPnl;
              const pct =
                avg != null
                  ? Math.min(100, Math.round((Math.abs(avg) / maxSizeAbs) * 100))
                  : 0;
              const tone =
                avg == null
                  ? "neutral"
                  : avg > 0
                    ? "profit"
                    : avg < 0
                      ? "loss"
                      : "neutral";

              return (
                <div
                  key={row.key}
                  className="grid grid-cols-[minmax(0,1.2fr)_56px_64px_84px_92px] items-center gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-well"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-ink">{row.label}</p>
                    <div className="mt-1.5 h-[3px] w-full max-w-[200px] overflow-hidden rounded-full bg-line-soft">
                      <motion.div
                        initial={reduce ? false : { width: 0 }}
                        animate={{ width: `${pct}%` }}
                        transition={{ duration: 0.36, ease: IOS_EASE }}
                        className={cn(
                          "h-full rounded-full",
                          tone === "profit"
                            ? "bg-profit"
                            : tone === "loss"
                              ? "bg-loss"
                              : "bg-line-strong",
                        )}
                      />
                    </div>
                  </div>
                  <span className="num text-right text-muted">{row.trades}t</span>
                  <span className="num text-right text-muted">
                    {Math.round(row.winRate * 100)}%
                  </span>
                  <span
                    className={cn(
                      "num text-right",
                      tone === "profit"
                        ? "text-profit"
                        : tone === "loss"
                          ? "text-loss"
                          : "text-muted",
                    )}
                  >
                    {avg == null
                      ? "—"
                      : unit === "r"
                        ? fmtR(avg)
                        : formatSignedMoney(avg, currency, { compact: true })}
                  </span>
                  <span
                    className={cn(
                      "num text-right",
                      net > 0 ? "text-profit" : net < 0 ? "text-loss" : "text-muted",
                    )}
                  >
                    {unit === "r"
                      ? fmtR(net)
                      : formatSignedMoney(net, currency, { compact: true })}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>
    </div>
  );
}
