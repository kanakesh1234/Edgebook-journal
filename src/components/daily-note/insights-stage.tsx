"use client";

import { useState, type CSSProperties } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { MIN_INSIGHT_DAYS, type DailyNoteInsights } from "@/lib/daily-note-insights";
import { formatPct, formatSignedMoney } from "@/lib/format";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  AlertTriangleIcon,
  CalendarWeekIcon,
  HeartIcon,
  MapIcon,
  ShieldIcon,
} from "./daily-note-icons";

interface InsightsStageProps {
  insights: DailyNoteInsights;
  currency: CurrencyCode;
  hideBalances: boolean;
}

type InsightsTabId = "rules" | "mistakes" | "mind" | "bias" | "week";

const INSIGHT_TABS: Array<{
  id: InsightsTabId;
  label: string;
  accentVar: string;
  Icon: typeof ShieldIcon;
}> = [
  { id: "rules", label: "Rules", accentVar: "var(--dn-violet)", Icon: ShieldIcon },
  { id: "mistakes", label: "Mistakes", accentVar: "var(--dn-orange)", Icon: AlertTriangleIcon },
  { id: "mind", label: "Mind", accentVar: "var(--dn-pink)", Icon: HeartIcon },
  { id: "bias", label: "Bias", accentVar: "var(--dn-blue)", Icon: MapIcon },
  { id: "week", label: "Week", accentVar: "var(--dn-teal)", Icon: CalendarWeekIcon },
];

function formatR(val: number | null): string {
  if (val === null) return "–";
  return `${val > 0 ? "+" : ""}${val}R`;
}

function moneyTone(val: number | null, hideBalances: boolean): string {
  if (val === null || val === 0 || hideBalances) return "text-ink";
  return val > 0 ? "text-profit" : "text-loss";
}

function rTone(val: number | null): string {
  if (val === null || val === 0) return "text-ink";
  return val > 0 ? "text-profit" : "text-loss";
}

function pluralDays(n: number): string {
  return `${n} ${n === 1 ? "day" : "days"}`;
}

function pluralTimes(n: number): string {
  return `${n} ${n === 1 ? "time" : "times"}`;
}

export function InsightsStage({ insights, currency, hideBalances }: InsightsStageProps) {
  const reduced = useReducedMotion();
  const [tab, setTab] = useState<InsightsTabId>("rules");

  const { loggedDays, hasEnoughData, weekly } = insights;
  const daysLeft = Math.max(0, MIN_INSIGHT_DAYS - loggedDays);

  return (
    <div className="flex min-h-full flex-col">
      {/* Insights own rail: Rules, Mistakes, Mind, Bias, Week */}
      <div className="flex justify-center pb-5 sm:pb-6">
        <nav
          aria-label="Insights sections"
          className="ap-dock ap-glass no-scrollbar !static !h-12 !max-w-full !items-center !p-1"
        >
          {INSIGHT_TABS.map((item) => {
            const active = tab === item.id;
            const Icon = item.Icon;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setTab(item.id)}
                className={cn(
                  "!inline-flex !h-10 !items-center !gap-1.5 !px-3 sm:!px-3.5 !text-[15px] !font-medium",
                  active ? "text-on-gold" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="dn-insights-rail-pill"
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 500, damping: 36 }
                    }
                    className="ap-thumb"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon
                    className="h-[17px] w-[17px] shrink-0"
                    style={active ? undefined : { color: item.accentVar }}
                  />
                  <span>{item.label}</span>
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Main view — centered vertically */}
      <div className="flex flex-1 flex-col justify-center">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={tab}
            initial={reduced ? { opacity: 0 } : { opacity: 0, y: 8 }}
            animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: -6 }}
            transition={{ duration: reduced ? 0.01 : 0.18, ease: [0.32, 0.72, 0, 1] }}
            className="mx-auto w-full max-w-[680px]"
          >
            {tab !== "week" && !hasEnoughData ? (
              <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                <p className="text-[26px] font-semibold tracking-[-0.02em] text-ink">
                  Not enough data
                </p>
                <p className="tabular text-[17px] text-muted">
                  {pluralDays(daysLeft)} left
                </p>
                <div className="mt-2 h-2 w-48 overflow-hidden rounded-full bg-well">
                  <div
                    className="h-full rounded-full bg-gold-strong transition-all duration-300"
                    style={{ width: `${Math.min(100, (loggedDays / MIN_INSIGHT_DAYS) * 100)}%` }}
                  />
                </div>
                <span className="tabular text-[15px] text-muted">
                  {loggedDays} / {MIN_INSIGHT_DAYS} days
                </span>
              </div>
            ) : tab === "rules" ? (
              <RulesInsightView insights={insights} />
            ) : tab === "mistakes" ? (
              <MistakesInsightView
                insights={insights}
                currency={currency}
                hideBalances={hideBalances}
              />
            ) : tab === "mind" ? (
              <MindInsightView
                insights={insights}
                currency={currency}
                hideBalances={hideBalances}
              />
            ) : tab === "bias" ? (
              <BiasInsightView
                insights={insights}
                currency={currency}
                hideBalances={hideBalances}
              />
            ) : (
              <WeekInsightView
                weekly={weekly}
                currency={currency}
                hideBalances={hideBalances}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ---------------- 1. Rules Insight ---------------- */

function RulesInsightView({ insights }: { insights: DailyNoteInsights }) {
  const rows = insights.ruleImpact;
  const keptVals = rows.map((r) => r.keptAvgR).filter((v): v is number => v !== null);
  const brokenVals = rows.map((r) => r.brokenAvgR).filter((v): v is number => v !== null);
  const avgKeptR =
    keptVals.length > 0
      ? Math.round((keptVals.reduce((s, v) => s + v, 0) / keptVals.length) * 10) / 10
      : null;
  const avgBrokenR =
    brokenVals.length > 0
      ? Math.round((brokenVals.reduce((s, v) => s + v, 0) / brokenVals.length) * 10) / 10
      : null;

  const maxAbs = Math.max(
    1,
    ...rows.flatMap((r) => [Math.abs(r.keptAvgR ?? 0), Math.abs(r.brokenAvgR ?? 0)]),
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="text-center">
        <div
          className={cn(
            "tabular text-[44px] font-bold leading-none tracking-[-0.03em] sm:text-[56px]",
            rTone(avgKeptR),
          )}
        >
          {formatR(avgKeptR)}
        </div>
        <p className="tabular mt-2 text-[15px] text-muted">
          Kept avg · Broken {formatR(avgBrokenR)} · n = {pluralDays(insights.loggedDays)}
        </p>
      </div>

      <div className="space-y-3 rounded-2xl border border-line bg-raised/50 p-4 sm:p-5">
        {rows.slice(0, 5).map((row) => {
          const keptW =
            row.keptAvgR !== null ? Math.min(100, (Math.abs(row.keptAvgR) / maxAbs) * 100) : 0;
          const brokenW =
            row.brokenAvgR !== null ? Math.min(100, (Math.abs(row.brokenAvgR) / maxAbs) * 100) : 0;
          return (
            <div
              key={row.ruleId}
              className="flex flex-col gap-1.5 sm:grid sm:grid-cols-[minmax(0,1fr)_140px_140px] sm:items-center sm:gap-3"
            >
              <span className="truncate text-[15px] font-medium text-ink">{row.label}</span>

              <div className="grid grid-cols-2 gap-3 sm:contents">
                <div className="flex items-center gap-2">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-well">
                    <div
                      className="h-full rounded-full bg-profit"
                      style={{ width: `${keptW}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      "tabular w-12 text-right text-[15px] font-medium",
                      rTone(row.keptAvgR),
                    )}
                  >
                    {formatR(row.keptAvgR)}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-well">
                    <div
                      className="h-full rounded-full bg-loss"
                      style={{ width: `${brokenW}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      "tabular w-12 text-right text-[15px] font-medium",
                      rTone(row.brokenAvgR),
                    )}
                  >
                    {formatR(row.brokenAvgR)}
                  </span>
                </div>
              </div>
            </div>
          );
        })}

        <div className="flex items-center justify-end gap-5 border-t border-line-soft pt-3 text-[15px] text-muted">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-profit" />
            Kept
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-loss" />
            Broken
          </span>
        </div>
      </div>
    </div>
  );
}

/* ---------------- 2. Mistakes Insight ---------------- */

function MistakesInsightView({
  insights,
  currency,
  hideBalances,
}: {
  insights: DailyNoteInsights;
  currency: CurrencyCode;
  hideBalances: boolean;
}) {
  const rows = insights.mistakeCosts;
  const totalCount = rows.reduce((s, r) => s + r.count, 0);
  const linkedRows = rows.filter((r) => r.totalPnl !== null);
  const totalCost =
    linkedRows.length > 0
      ? Math.round(linkedRows.reduce((s, r) => s + (r.totalPnl ?? 0), 0) * 100) / 100
      : null;

  const maxAbs = Math.max(
    1,
    ...rows.map((r) => (r.totalPnl !== null ? Math.abs(r.totalPnl) : r.count * 100)),
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="text-center">
        <div
          className={cn(
            "tabular text-[44px] font-bold leading-none tracking-[-0.03em] sm:text-[56px]",
            totalCost !== null ? moneyTone(totalCost, hideBalances) : "text-ink",
          )}
        >
          {totalCost !== null
            ? formatSignedMoney(totalCost, currency, { masked: hideBalances })
            : pluralTimes(totalCount)}
        </div>
        <p className="tabular mt-2 text-[15px] text-muted">
          Linked mistake cost · n = {pluralTimes(totalCount)}
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="py-6 text-center text-[17px] text-muted">–</div>
      ) : (
        <div className="space-y-3 rounded-2xl border border-line bg-raised/50 p-4 sm:p-5">
          {rows.slice(0, 5).map((m) => {
            const mag = m.totalPnl !== null ? Math.abs(m.totalPnl) : m.count * 100;
            const pct = Math.min(100, (mag / maxAbs) * 100);
            return (
              <div
                key={m.label}
                className="grid grid-cols-[92px_1fr_auto_auto] items-center gap-2 sm:grid-cols-[120px_1fr_auto_auto] sm:gap-3"
              >
                <span className="truncate text-[15px] font-medium text-ink">{m.label}</span>
                <div className="h-3 overflow-hidden rounded-full bg-well">
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${pct}%`,
                      backgroundColor:
                        m.totalPnl !== null && m.totalPnl < 0 ? "var(--loss)" : "var(--dn-orange)",
                    }}
                  />
                </div>
                <span className="tabular text-[15px] text-muted">{m.count}×</span>
                <span
                  className={cn(
                    "tabular min-w-[60px] text-right text-[15px] font-semibold sm:min-w-[72px]",
                    moneyTone(m.totalPnl, hideBalances),
                  )}
                >
                  {m.totalPnl !== null
                    ? formatSignedMoney(m.totalPnl, currency, { masked: hideBalances })
                    : "–"}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ---------------- 3. Mind Insight ---------------- */

function MindInsightView({
  insights,
  currency,
  hideBalances,
}: {
  insights: DailyNoteInsights;
  currency: CurrencyCode;
  hideBalances: boolean;
}) {
  const buckets = insights.emotionIntensity;
  const totalDays = buckets.reduce((s, b) => s + b.days, 0);
  const calm = buckets.find((b) => b.band === "low");
  const maxAbs = Math.max(1, ...buckets.map((b) => Math.abs(b.avgPnl ?? 0)));

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="text-center">
        <div
          className={cn(
            "tabular text-[44px] font-bold leading-none tracking-[-0.03em] sm:text-[56px]",
            moneyTone(calm?.avgPnl ?? null, hideBalances),
          )}
        >
          {calm?.avgPnl !== null && calm?.avgPnl !== undefined
            ? formatSignedMoney(calm.avgPnl, currency, { masked: hideBalances })
            : "–"}
        </div>
        <p className="tabular mt-2 text-[15px] text-muted">
          Avg on calm days · n = {pluralDays(totalDays)}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-raised/50 p-4 sm:gap-4 sm:p-5">
        {buckets.map((b) => {
          const pct =
            b.avgPnl !== null
              ? Math.max(12, Math.min(100, (Math.abs(b.avgPnl) / maxAbs) * 100))
              : 8;
          const barColor =
            b.avgPnl === null || hideBalances
              ? "var(--dn-pink)"
              : b.avgPnl > 0
                ? "var(--profit)"
                : b.avgPnl < 0
                  ? "var(--loss)"
                  : "var(--muted)";

          return (
            <div key={b.band} className="flex min-w-0 flex-col items-center gap-1.5 text-center sm:gap-2">
              <div className="flex h-20 w-full items-end justify-center sm:h-24">
                <div
                  className="w-9 rounded-t-xl transition-all duration-300 sm:w-12"
                  style={{ height: `${pct}%`, backgroundColor: barColor } as CSSProperties}
                />
              </div>
              <div className={cn("tabular text-[16px] font-semibold sm:text-[17px]", moneyTone(b.avgPnl, hideBalances))}>
                {b.avgPnl !== null
                  ? formatSignedMoney(b.avgPnl, currency, { masked: hideBalances })
                  : "–"}
              </div>
              <div className="text-[15px] font-medium leading-tight text-ink">
                {b.label} ({b.range})
              </div>
              <div className="tabular text-[15px] leading-tight text-muted">
                {b.winRate !== null ? formatPct(b.winRate, 0) : "–"} · {pluralDays(b.days)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- 4. Bias Insight ---------------- */

function BiasInsightView({
  insights,
  currency,
  hideBalances,
}: {
  insights: DailyNoteInsights;
  currency: CurrencyCode;
  hideBalances: boolean;
}) {
  const rows = insights.biasExecution;
  const totalDays = rows.reduce((s, r) => s + r.days, 0);
  const rightDays = rows.find((r) => r.verdict === "right")?.days ?? 0;
  const rightPct = totalDays > 0 ? rightDays / totalDays : null;
  const maxAbs = Math.max(1, ...rows.map((r) => Math.abs(r.avgPnl ?? 0)));

  return (
    <div className="space-y-5 sm:space-y-6">
      <div className="text-center">
        <div className="tabular text-[44px] font-bold leading-none tracking-[-0.03em] text-ink sm:text-[56px]">
          {rightPct !== null ? formatPct(rightPct, 0) : "–"}
        </div>
        <p className="tabular mt-2 text-[15px] text-muted">
          Bias right · n = {pluralDays(totalDays)}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-raised/50 p-4 sm:gap-4 sm:p-5">
        {rows.map((row) => {
          const pct =
            row.avgPnl !== null
              ? Math.max(12, Math.min(100, (Math.abs(row.avgPnl) / maxAbs) * 100))
              : 8;
          const barColor =
            row.verdict === "right"
              ? "var(--profit)"
              : row.verdict === "wrong"
                ? "var(--loss)"
                : "var(--dn-blue)";

          return (
            <div key={row.verdict} className="flex min-w-0 flex-col items-center gap-1.5 text-center sm:gap-2">
              <div className="flex h-20 w-full items-end justify-center sm:h-24">
                <div
                  className="w-9 rounded-t-xl transition-all duration-300 sm:w-12"
                  style={{ height: `${pct}%`, backgroundColor: barColor } as CSSProperties}
                />
              </div>
              <div className={cn("tabular text-[16px] font-semibold sm:text-[17px]", moneyTone(row.avgPnl, hideBalances))}>
                {row.avgPnl !== null
                  ? formatSignedMoney(row.avgPnl, currency, { masked: hideBalances })
                  : "–"}
              </div>
              <div className="text-[15px] font-medium leading-tight text-ink">
                {row.label}
              </div>
              <div className="tabular text-[15px] leading-tight text-muted">
                {row.rulesKeptPct !== null ? `${formatPct(row.rulesKeptPct, 0)} rules` : "–"} · {pluralDays(row.days)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- 5. Week Insight ---------------- */

function WeekInsightView({
  weekly,
  currency,
  hideBalances,
}: {
  weekly: DailyNoteInsights["weekly"];
  currency: CurrencyCode;
  hideBalances: boolean;
}) {
  // Below 3 traded days: "Not enough data"
  if (weekly.tradedDays < 3) {
    const left = 3 - weekly.tradedDays;
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
        <p className="text-[26px] font-semibold tracking-[-0.02em] text-ink">
          Not enough data
        </p>
        <p className="tabular text-[17px] text-muted">
          {left} more traded {left === 1 ? "day" : "days"} needed
        </p>
        <div className="mt-2 h-2 w-48 overflow-hidden rounded-full bg-well">
          <div
            className="h-full rounded-full bg-gold-strong transition-all duration-300"
            style={{ width: `${Math.min(100, (weekly.tradedDays / 3) * 100)}%` }}
          />
        </div>
        <span className="tabular text-[15px] text-muted">
          n = {pluralDays(weekly.tradedDays)} traded · 3 required
        </span>
      </div>
    );
  }

  // From 3 to 9 traded days: totals only, labelled "Early", no best habit or biggest leak
  if (weekly.tradedDays <= 9) {
    return (
      <div className="space-y-8">
        <div className="flex flex-col items-center text-center">
          <span className="mb-3 inline-flex items-center rounded-full border border-line-strong bg-raised px-3.5 py-1 text-[15px] font-medium text-muted">
            Early
          </span>
          <div
            className={cn(
              "tabular text-[44px] font-bold leading-none tracking-[-0.03em] sm:text-[56px]",
              moneyTone(weekly.netPnl, hideBalances),
            )}
          >
            {formatSignedMoney(weekly.netPnl, currency, { masked: hideBalances })}
          </div>
          <p className="tabular mt-2 text-[15px] text-muted">
            This week · n = {pluralDays(weekly.tradedDays)}
          </p>
        </div>

        <div className="mx-auto grid w-full max-w-[440px] grid-cols-2 divide-x divide-line-soft border-t border-line-soft pt-6 text-center">
          <div className="px-4">
            <div className="text-[15px] font-medium text-muted">Traded</div>
            <div className="tabular mt-1 text-[22px] font-semibold text-ink">
              {pluralDays(weekly.tradedDays)}
            </div>
          </div>
          <div className="px-4">
            <div className="text-[15px] font-medium text-muted">Logged</div>
            <div className="tabular mt-1 text-[22px] font-semibold text-ink">
              {pluralDays(weekly.loggedDays)}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // 10+ traded days: full breakdown
  return (
    <div className="space-y-8">
      <div className="text-center">
        <div
          className={cn(
            "tabular text-[44px] font-bold leading-none tracking-[-0.03em] sm:text-[56px]",
            moneyTone(weekly.netPnl, hideBalances),
          )}
        >
          {formatSignedMoney(weekly.netPnl, currency, { masked: hideBalances })}
        </div>
        <p className="tabular mt-2 text-[15px] text-muted">
          This week · n = {pluralDays(weekly.tradedDays)}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 border-t border-line-soft pt-6 sm:grid-cols-3 sm:gap-0 sm:divide-x sm:divide-line-soft">
        <div className="sm:pr-5">
          <div className="text-[15px] font-medium text-muted">Best habit</div>
          <div className="mt-1.5 text-[17px] font-semibold text-ink">
            {weekly.bestHabit ? weekly.bestHabit.label : "–"}
          </div>
          <div className="tabular mt-1 text-[15px] text-profit">
            {weekly.bestHabit ? `${weekly.bestHabit.kept}/${weekly.bestHabit.total} kept` : "–"}
          </div>
        </div>

        <div className="sm:px-5">
          <div className="text-[15px] font-medium text-muted">Biggest leak</div>
          <div className="mt-1.5 text-[17px] font-semibold text-ink">
            {weekly.biggestLeak ? weekly.biggestLeak.label : "–"}
          </div>
          <div
            className={cn(
              "tabular mt-1 text-[15px]",
              moneyTone(weekly.biggestLeak?.totalPnl ?? null, hideBalances),
            )}
          >
            {weekly.biggestLeak
              ? weekly.biggestLeak.totalPnl !== null
                ? `${weekly.biggestLeak.count}× · ${formatSignedMoney(weekly.biggestLeak.totalPnl, currency, { masked: hideBalances })}`
                : `${weekly.biggestLeak.count}×`
              : "–"}
          </div>
        </div>

        <div className="sm:pl-5">
          <div className="text-[15px] font-medium text-muted">One focus</div>
          <div className="mt-1.5 text-[17px] font-medium leading-snug text-ink">
            {weekly.oneFocus ? weekly.oneFocus.text : "–"}
          </div>
        </div>
      </div>
    </div>
  );
}
