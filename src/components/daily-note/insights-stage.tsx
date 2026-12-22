"use client";

import { MIN_INSIGHT_DAYS, type DailyNoteInsights } from "@/lib/daily-note-insights";
import { formatPct, formatSignedMoney } from "@/lib/format";
import type { CurrencyCode } from "@/lib/types";
import { cn } from "@/lib/utils";

interface InsightsStageProps {
  insights: DailyNoteInsights;
  currency: CurrencyCode;
  hideBalances: boolean;
}

function formatR(val: number | null): string {
  if (val === null) return "–";
  return `${val > 0 ? "+" : ""}${val}R`;
}

function rTone(val: number | null): string {
  if (val === null || val === 0) return "text-ink";
  return val > 0 ? "text-profit" : "text-loss";
}

function moneyTone(val: number | null, hideBalances: boolean): string {
  if (val === null || val === 0 || hideBalances) return "text-ink";
  return val > 0 ? "text-profit" : "text-loss";
}

export function InsightsStage({ insights, currency, hideBalances }: InsightsStageProps) {
  const { weekly, hasEnoughData, loggedDays } = insights;

  return (
    <div className="space-y-6">
      {/* Weekly summary strip — flat, hairline-separated */}
      <section className="space-y-2 border-b border-line-soft pb-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-ink">This week</h3>
          <span className="num text-[11px] text-muted">n = {weekly.loggedDays}d</span>
        </div>

        <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-3 sm:gap-6">
          <div>
            <div className="text-[11px] font-medium text-muted">Best habit</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-ink">
              {weekly.bestHabit ? weekly.bestHabit.label : "–"}
            </div>
            <div className="num text-[11px] text-profit">
              {weekly.bestHabit ? `${weekly.bestHabit.kept}/${weekly.bestHabit.total} kept` : "–"}
            </div>
          </div>

          <div className="sm:border-l sm:border-line-soft sm:pl-6">
            <div className="text-[11px] font-medium text-muted">Biggest leak</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-ink">
              {weekly.biggestLeak ? weekly.biggestLeak.label : "–"}
            </div>
            <div className={cn("num text-[11px]", moneyTone(weekly.biggestLeak?.totalPnl ?? null, hideBalances))}>
              {weekly.biggestLeak
                ? weekly.biggestLeak.totalPnl !== null
                  ? `${weekly.biggestLeak.count}× · ${formatSignedMoney(weekly.biggestLeak.totalPnl, currency, { masked: hideBalances })}`
                  : `${weekly.biggestLeak.count}×`
                : "–"}
            </div>
          </div>

          <div className="sm:border-l sm:border-line-soft sm:pl-6">
            <div className="text-[11px] font-medium text-muted">One focus</div>
            <div className="mt-1 line-clamp-2 text-[13px] text-ink">
              {weekly.oneFocus ? weekly.oneFocus.text : "–"}
            </div>
          </div>
        </div>
      </section>

      {!hasEnoughData ? (
        <section className="flex flex-col items-center justify-center py-12 text-center">
          <span className="text-[15px] font-semibold text-ink">Not enough data</span>
          <span className="num mt-1 text-[13px] text-muted">
            {loggedDays} / {MIN_INSIGHT_DAYS} days
          </span>
          <div className="mt-4 h-1.5 w-40 overflow-hidden rounded-full bg-well">
            <div
              className="h-full rounded-full bg-gold-strong transition-all duration-300"
              style={{ width: `${Math.min(100, (loggedDays / MIN_INSIGHT_DAYS) * 100)}%` }}
            />
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
          {/* LEFT: Rules linked with R + Mistake cost */}
          <div className="space-y-6">
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-ink">Rules linked with R</h3>
                <span className="num text-[11px] text-muted">n = {loggedDays}d</span>
              </div>

              <div className="divide-y divide-line-soft border-y border-line-soft">
                {insights.ruleImpact.map((row) => (
                  <div key={row.ruleId} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 py-2 text-[13px]">
                    <span className="truncate text-ink">{row.label}</span>
                    <div className="text-right">
                      <div className="text-[11px] text-muted">Kept ({row.keptDays})</div>
                      <div className={cn("num font-medium", rTone(row.keptAvgR))}>
                        {formatR(row.keptAvgR)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] text-muted">Broken ({row.brokenDays})</div>
                      <div className={cn("num font-medium", rTone(row.brokenAvgR))}>
                        {formatR(row.brokenAvgR)}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* RIGHT: Mistake cost + Intensity + Bias */}
          <div className="space-y-6 md:border-l md:border-line-soft md:pl-8">
            <section className="space-y-2 border-b border-line-soft pb-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-ink">Mistake cost</h3>
                <span className="num text-[11px] text-muted">
                  n = {insights.mistakeCosts.reduce((s, m) => s + m.count, 0)}
                </span>
              </div>

              {insights.mistakeCosts.length === 0 ? (
                <div className="py-2 text-[13px] text-muted">–</div>
              ) : (
                <div className="divide-y divide-line-soft border-t border-line-soft">
                  {insights.mistakeCosts.map((m) => (
                    <div key={m.label} className="grid grid-cols-[1fr_auto_auto] items-center gap-4 py-2 text-[13px]">
                      <span className="truncate text-ink">{m.label}</span>
                      <span className="num text-[11px] text-muted">{m.count}×</span>
                      <span className={cn("num font-medium", moneyTone(m.totalPnl, hideBalances))}>
                        {m.totalPnl !== null
                          ? formatSignedMoney(m.totalPnl, currency, { masked: hideBalances })
                          : "–"}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="space-y-2 border-b border-line-soft pb-4">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-ink">Intensity linked with result</h3>
                <span className="num text-[11px] text-muted">
                  n = {insights.emotionIntensity.reduce((s, b) => s + b.days, 0)}d
                </span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                {insights.emotionIntensity.map((b) => (
                  <div key={b.band}>
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>{b.label}</span>
                      <span className="num">{b.range}</span>
                    </div>
                    <div className={cn("num mt-1 text-[13px] font-semibold", moneyTone(b.avgPnl, hideBalances))}>
                      {b.avgPnl !== null
                        ? formatSignedMoney(b.avgPnl, currency, { masked: hideBalances })
                        : "–"}
                    </div>
                    <div className="num text-[11px] text-muted">
                      {b.winRate !== null ? formatPct(b.winRate, 0) : "–"} · n={b.days}
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-semibold text-ink">Bias linked with execution</h3>
                <span className="num text-[11px] text-muted">
                  n = {insights.biasExecution.reduce((s, r) => s + r.days, 0)}d
                </span>
              </div>

              <div className="grid grid-cols-3 gap-4 pt-1">
                {insights.biasExecution.map((row) => (
                  <div key={row.verdict}>
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>{row.label}</span>
                      <span className="num">n={row.days}</span>
                    </div>
                    <div className={cn("num mt-1 text-[13px] font-semibold", moneyTone(row.avgPnl, hideBalances))}>
                      {row.avgPnl !== null
                        ? formatSignedMoney(row.avgPnl, currency, { masked: hideBalances })
                        : "–"}
                    </div>
                    <div className="num text-[11px] text-muted">
                      {row.rulesKeptPct !== null ? `${formatPct(row.rulesKeptPct, 0)} rules` : "–"} · {formatR(row.avgR)}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
