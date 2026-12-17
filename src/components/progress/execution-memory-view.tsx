"use client";

import { useMemo } from "react";
import Link from "next/link";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import {
  computeExecutionMemoryAnalytics,
  formatDurationMs,
  type BucketSummary,
} from "@/lib/execution-memory";
import { formatMoney, formatPct, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

function pnlTone(n: number): string {
  return n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted";
}

function scoreTone(score: number | null): string {
  if (score == null) return "text-muted";
  if (score >= 75) return "text-profit";
  if (score >= 55) return "text-gold";
  return "text-loss";
}

function BucketRows({
  buckets,
  currency,
}: {
  buckets: BucketSummary[];
  currency: CurrencyCode;
}) {
  return (
    <div className="divide-y divide-hair">
      {buckets.map((b) => (
        <div key={b.label} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-ink">{b.label}</p>
            <p className="num mt-0.5 text-[11.5px] text-muted">
              {b.count} trade{b.count === 1 ? "" : "s"}
              {b.count > 0 ? ` · ${formatPct(b.winRate, 0)} win` : ""}
              {b.avgR != null ? ` · ${b.avgR > 0 ? "+" : ""}${b.avgR}R avg` : ""}
            </p>
          </div>
          <div className="num text-right">
            <p className={cn("text-[14px] font-semibold", b.count > 0 ? pnlTone(b.totalPnl) : "text-faint")}>
              {b.count > 0 ? formatSignedMoney(b.totalPnl, currency) : "—"}
            </p>
            {b.count > 0 ? (
              <p className="text-[11px] text-faint">avg {formatSignedMoney(b.avgPnl, currency)}</p>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  );
}

export function ExecutionMemoryView({
  entries,
  currency,
}: {
  entries: JournalEntry[];
  currency: CurrencyCode;
}) {
  const data = useMemo(() => computeExecutionMemoryAnalytics(entries), [entries]);

  if (data.trackedCount === 0) {
    return (
      <div className="panel flex flex-col items-center px-8 py-14 text-center">
        <p className="text-[17px] font-semibold tracking-[-0.02em] text-ink">No execution memory yet</p>
        <p className="mt-2 max-w-[44ch] text-[13.5px] leading-relaxed text-muted">
          Trades synced from the EdgeBook extension automatically record every SL move, time gap between moves, TP
          adjustment, partial exit, quantity add, and MFE/MAE in New York time. Once a trade syncs, full execution
          analytics appear here.
        </p>
        <Link
          href="/journal"
          className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-gold-strong px-5 py-2 text-[13px] font-semibold text-on-gold transition hover:opacity-90"
        >
          Open Journal
          <span aria-hidden className="text-[13px] leading-none">↗</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top 4 KPI Tiles */}
      <section aria-label="Execution memory summary" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="panel p-5">
          <p className="text-[12px] text-muted">Tracked executions</p>
          <p className="num mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
            {data.trackedCount}
          </p>
          <p className="mt-2 text-[12px] text-faint">
            {data.autoCapturedCount} auto-captured · {data.totalEntries} total in scope
          </p>
        </div>

        <div className="panel p-5">
          <p className="text-[12px] text-muted">SL moves / trade</p>
          <p className="num mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
            {data.avgSlMovesPerTrade}
          </p>
          <p className="num mt-2 text-[12px] text-faint">
            {data.totalSlMoves} total
            {data.avgSlMoveGapMs != null ? ` · avg gap ${formatDurationMs(data.avgSlMoveGapMs)}` : ""}
            {data.widenedSlTradeCount > 0 ? ` · ${data.widenedSlTradeCount} widened` : ""}
          </p>
        </div>

        <div className="panel p-5">
          <p className="text-[12px] text-muted">Partials & scale-ins</p>
          <p className="num mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em] text-ink">
            {data.partialsSummary.totalPartials}{" "}
            <span className="text-[15px] font-normal text-muted">/ {data.scaleInSummary.totalScaleIns}</span>
          </p>
          <p className="mt-2 text-[12px] text-faint">
            {data.partialsSummary.plannedCount} planned · {data.partialsSummary.fearCount} fear ·{" "}
            {data.scaleInSummary.convictionCount} conviction adds
          </p>
        </div>

        <div className="panel p-5">
          <p className="text-[12px] text-muted">Avg execution discipline</p>
          <p
            className={cn(
              "num mt-2 text-[28px] font-semibold leading-none tracking-[-0.03em]",
              scoreTone(data.disciplineSummary.avgScore),
            )}
          >
            {data.disciplineSummary.avgScore != null ? `${data.disciplineSummary.avgScore}/100` : "—"}
          </p>
          <p className="mt-2 text-[12px] text-faint">
            {data.disciplineSummary.ruleBrokenCount} rule break{data.disciplineSummary.ruleBrokenCount === 1 ? "" : "s"} ·{" "}
            {data.disciplineSummary.chokedTradeCount} choked
          </p>
        </div>
      </section>

      {/* Stop Loss Management */}
      <section aria-label="Stop loss management" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel p-6">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">SL movement frequency</h2>
              <p className="mt-0.5 text-[12px] text-muted">How moving your stop impacts win rate and net P&amp;L</p>
            </div>
            <span className="num text-[12px] text-faint">
              1st move: {formatDurationMs(data.avgTimeToFirstSlMs)}
            </span>
          </div>
          <BucketRows buckets={data.slFrequencyBuckets} currency={currency} />
        </div>

        <div className="panel p-6">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">SL discipline &amp; timing</h2>
              <p className="mt-0.5 text-[12px] text-muted">Untouched vs trailed to BE/profit vs widened stop</p>
            </div>
            <span className="num text-[12px] text-faint">
              Avg SL gap: {formatDurationMs(data.avgSlMoveGapMs)}
            </span>
          </div>
          <BucketRows buckets={data.slBehaviorBuckets} currency={currency} />
        </div>
      </section>

      {/* Partials & Quantity Adding */}
      <section aria-label="Partials and scaling" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel p-6">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Partial exits</h2>
              <p className="mt-0.5 text-[12px] text-muted">Planned target partials vs fear partials &amp; runner impact</p>
            </div>
            <span className="num text-[12px] text-faint">
              {data.partialsSummary.tradesWithPartials} trade{data.partialsSummary.tradesWithPartials === 1 ? "" : "s"}
            </span>
          </div>

          {data.partialsSummary.totalPartials === 0 ? (
            <p className="text-[13px] text-muted">No partial exits recorded across tracked trades yet.</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5 text-center">
                <div className="rounded-xl bg-ink/[0.035] px-3 py-2.5">
                  <p className="num text-[18px] font-semibold text-profit">{data.partialsSummary.plannedCount}</p>
                  <p className="mt-0.5 text-[11px] text-muted">Planned</p>
                  <p className={cn("num mt-0.5 text-[11px]", pnlTone(data.partialsSummary.plannedPnl))}>
                    {formatSignedMoney(data.partialsSummary.plannedPnl, currency)}
                  </p>
                </div>
                <div className="rounded-xl bg-ink/[0.035] px-3 py-2.5">
                  <p className="num text-[18px] font-semibold text-gold">{data.partialsSummary.neutralCount}</p>
                  <p className="mt-0.5 text-[11px] text-muted">Neutral</p>
                  <p className="num mt-0.5 text-[11px] text-faint">1–2R</p>
                </div>
                <div className="rounded-xl bg-ink/[0.035] px-3 py-2.5">
                  <p className="num text-[18px] font-semibold text-loss">{data.partialsSummary.fearCount}</p>
                  <p className="mt-0.5 text-[11px] text-muted">Fear</p>
                  <p className={cn("num mt-0.5 text-[11px]", pnlTone(data.partialsSummary.fearPnl))}>
                    {formatSignedMoney(data.partialsSummary.fearPnl, currency)}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-3 text-[12px] text-muted">
                <span>
                  1st partial avg: <span className="num text-ink">{formatDurationMs(data.partialsSummary.avgTimeToFirstPartialMs)}</span>
                </span>
                <span>
                  Runner saved <span className="num text-profit">{data.partialsSummary.runnerSavedCount}</span> · left on table{" "}
                  <span className="num text-gold">{data.partialsSummary.runnerLeftCount}</span>
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="panel p-6">
          <div className="mb-4 flex items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Quantity adding &amp; scaling</h2>
              <p className="mt-0.5 text-[12px] text-muted">Adding in profit (conviction) vs adding in drawdown (averaging)</p>
            </div>
            <span className="num text-[12px] text-faint">
              {data.scaleInSummary.tradesWithScaleIns} trade{data.scaleInSummary.tradesWithScaleIns === 1 ? "" : "s"}
            </span>
          </div>

          {data.scaleInSummary.totalScaleIns === 0 ? (
            <p className="text-[13px] text-muted">No quantity adds or scale-ins recorded across tracked trades yet.</p>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-ink/[0.035] p-3">
                  <p className="text-[11.5px] text-muted">Conviction adds (in profit)</p>
                  <p className="num mt-1 text-[20px] font-semibold text-profit">{data.scaleInSummary.convictionCount}</p>
                  <p className={cn("num mt-0.5 text-[12px]", pnlTone(data.scaleInSummary.convictionTradesPnl))}>
                    {formatSignedMoney(data.scaleInSummary.convictionTradesPnl, currency)}
                  </p>
                </div>
                <div className="rounded-xl bg-ink/[0.035] p-3">
                  <p className="text-[11.5px] text-muted">Averaging risk (in drawdown)</p>
                  <p className="num mt-1 text-[20px] font-semibold text-loss">{data.scaleInSummary.averagingCount}</p>
                  <p className={cn("num mt-0.5 text-[12px]", pnlTone(data.scaleInSummary.averagingTradesPnl))}>
                    {formatSignedMoney(data.scaleInSummary.averagingTradesPnl, currency)}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-hair pt-3 text-[12px] text-muted">
                <span>
                  Scaled win rate: <span className="num text-ink">{formatPct(data.scaleInSummary.scaledWinRate, 0)}</span>
                </span>
                <span>
                  Single-entry win rate: <span className="num text-ink">{formatPct(data.scaleInSummary.unscaledWinRate, 0)}</span>
                </span>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* TP Moves & Excursion Efficiency */}
      <section aria-label="TP and excursion efficiency" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Take profit modifications</h2>
          <p className="mt-0.5 text-[12px] text-muted">Trades where you moved TP vs left initial target untouched</p>
          <div className="mt-4 divide-y divide-hair">
            <div className="flex items-center justify-between py-2.5">
              <div>
                <p className="text-[13.5px] font-medium text-ink">TP modified ({data.tpSummary.totalTpMoves} moves)</p>
                <p className="num text-[11.5px] text-muted">
                  {data.tpSummary.tradesWithTpMoves} trade{data.tpSummary.tradesWithTpMoves === 1 ? "" : "s"}
                  {data.tpSummary.tradesWithTpMoves > 0 ? ` · ${formatPct(data.tpSummary.movedTpWinRate, 0)} win` : ""}
                </p>
              </div>
              <span className={cn("num text-[14px] font-semibold", data.tpSummary.tradesWithTpMoves > 0 ? pnlTone(data.tpSummary.movedTpPnl) : "text-faint")}>
                {data.tpSummary.tradesWithTpMoves > 0 ? formatSignedMoney(data.tpSummary.movedTpPnl, currency) : "—"}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <div>
                <p className="text-[13.5px] font-medium text-ink">TP untouched</p>
                <p className="num text-[11.5px] text-muted">
                  {data.trackedCount - data.tpSummary.tradesWithTpMoves} trade
                  {data.trackedCount - data.tpSummary.tradesWithTpMoves === 1 ? "" : "s"} ·{" "}
                  {formatPct(data.tpSummary.untouchedTpWinRate, 0)} win
                </p>
              </div>
              <span className={cn("num text-[14px] font-semibold", pnlTone(data.tpSummary.untouchedTpPnl))}>
                {formatSignedMoney(data.tpSummary.untouchedTpPnl, currency)}
              </span>
            </div>
          </div>
        </div>

        <div className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Excursion &amp; profit capture</h2>
          <p className="mt-0.5 text-[12px] text-muted">Average MFE, MAE, giveback, and time spent in profit</p>
          <div className="mt-4 grid grid-cols-2 gap-3 text-[12.5px]">
            <div className="rounded-xl bg-ink/[0.035] p-3">
              <p className="text-[11px] text-faint">Avg MFE (Peak)</p>
              <p className="num mt-0.5 text-[16px] font-semibold text-profit">
                {data.excursionSummary.avgMfeMoney != null
                  ? `+${formatMoney(Math.abs(data.excursionSummary.avgMfeMoney), currency)}`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-ink/[0.035] p-3">
              <p className="text-[11px] text-faint">Avg MAE (Drawdown)</p>
              <p className="num mt-0.5 text-[16px] font-semibold text-loss">
                {data.excursionSummary.avgMaeMoney != null
                  ? `-${formatMoney(Math.abs(data.excursionSummary.avgMaeMoney), currency)}`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-ink/[0.035] p-3">
              <p className="text-[11px] text-faint">Capture efficiency</p>
              <p className="num mt-0.5 text-[16px] font-semibold text-ink">
                {data.excursionSummary.avgCaptureEfficiencyPct != null
                  ? `${Math.round(data.excursionSummary.avgCaptureEfficiencyPct)}%`
                  : "—"}
              </p>
            </div>
            <div className="rounded-xl bg-ink/[0.035] p-3">
              <p className="text-[11px] text-faint">Avg giveback · Time in profit</p>
              <p className="num mt-0.5 text-[15px] font-semibold text-ink">
                {data.excursionSummary.avgGivebackMoney != null
                  ? formatMoney(data.excursionSummary.avgGivebackMoney, currency)
                  : "—"}
                {data.excursionSummary.avgTimeInProfitPct != null
                  ? ` · ${Math.round(data.excursionSummary.avgTimeInProfitPct)}%`
                  : ""}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Auto-Detected Behavioral Tags */}
      {data.disciplineSummary.tagBreakdown.length > 0 ? (
        <section aria-label="Detected execution patterns" className="panel p-6">
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Detected execution patterns</h2>
          <p className="mt-0.5 text-[12px] text-muted">Behavioral signals automatically tagged from live order flow</p>
          <div className="mt-4 divide-y divide-hair">
            {data.disciplineSummary.tagBreakdown.map((row) => (
              <div key={row.tag} className="flex items-center justify-between gap-4 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-medium text-ink">{row.label}</p>
                  <p className="num text-[11.5px] text-muted">
                    {row.count} trade{row.count === 1 ? "" : "s"} · {formatPct(row.winRate, 0)} win
                  </p>
                </div>
                <div className="num text-right">
                  <p className={cn("text-[14px] font-semibold", pnlTone(row.totalPnl))}>
                    {formatSignedMoney(row.totalPnl, currency)}
                  </p>
                  <p className="text-[11px] text-faint">avg {formatSignedMoney(row.avgPnl, currency)}</p>
                </div>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Recent Tracked Trades Execution Ledger */}
      <section aria-label="Execution memory ledger" className="panel overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-hair px-6 py-4">
          <div>
            <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Execution ledger</h2>
            <p className="mt-0.5 text-[12px] text-muted">
              Every tracked trade with SL moves, inter-move gap, TP, partials, and scale-ins (NY time)
            </p>
          </div>
          <Link
            href="/journal"
            className="inline-flex items-center gap-1 text-[12.5px] font-medium text-gold transition hover:opacity-80"
          >
            Journal
            <span aria-hidden className="text-[13px] leading-none">↗</span>
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-hair text-[11px] font-medium text-faint">
                <th className="px-6 py-3">Trade</th>
                <th className="px-3 py-3">Entry (NY)</th>
                <th className="px-3 py-3">SL moves</th>
                <th className="px-3 py-3">Avg SL gap</th>
                <th className="px-3 py-3">TP / Partials / Adds</th>
                <th className="px-3 py-3">Discipline</th>
                <th className="px-6 py-3 text-right">P&amp;L</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hair">
              {data.recentTrades.map((t) => (
                <tr key={t.entryId} className="transition-colors hover:bg-ink/[0.025]">
                  <td className="px-6 py-3">
                    <p className="font-medium capitalize text-ink">
                      {t.instrument} {t.direction ?? ""}
                    </p>
                    <p className="num text-[11px] text-faint">
                      {t.date}
                      {t.holdMs != null ? ` · ${formatDurationMs(t.holdMs)}` : ""}
                    </p>
                  </td>
                  <td className="num px-3 py-3 text-muted">{t.entryTimeNy ?? "—"}</td>
                  <td className="num px-3 py-3">
                    <span className={cn("font-medium", t.slWidenedCount > 0 ? "text-loss" : "text-ink")}>
                      {t.slCount}
                    </span>
                    {t.slWidenedCount > 0 ? (
                      <span className="ml-1.5 rounded-full bg-loss/15 px-1.5 py-0.5 text-[10px] text-loss">
                        {t.slWidenedCount}w
                      </span>
                    ) : null}
                  </td>
                  <td className="num px-3 py-3 text-muted">{formatDurationMs(t.avgSlGapMs)}</td>
                  <td className="num px-3 py-3 text-muted">
                    {t.tpCount} TP · {t.partialCount} P · {t.scaleInCount} Add
                  </td>
                  <td className="num px-3 py-3">
                    <span className={cn("font-semibold", scoreTone(t.disciplineScore))}>
                      {t.disciplineScore != null ? `${t.disciplineScore}/100` : "—"}
                    </span>
                  </td>
                  <td className="num px-6 py-3 text-right">
                    <span className={cn("font-semibold", pnlTone(t.pnl))}>
                      {formatSignedMoney(t.pnl, currency)}
                    </span>
                    {t.rMultiple != null ? (
                      <span className="ml-1.5 text-[11px] text-gold">
                        {t.rMultiple > 0 ? "+" : ""}
                        {t.rMultiple}R
                      </span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
