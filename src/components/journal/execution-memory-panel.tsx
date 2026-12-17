"use client";

import Link from "next/link";
import type { CurrencyCode } from "@/lib/types";
import {
  formatDurationMs,
  formatTagLabel,
  type TradeExecutionMemory,
} from "@/lib/execution-memory";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { Sym } from "./symbols";
import { cn } from "@/lib/utils";

function fmtPrice(v: number | null | undefined): string {
  if (typeof v !== "number" || !Number.isFinite(v)) return "—";
  if (Math.abs(v) >= 100) return v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

function bandBadge(band: string, widened: boolean, lockedR: number): { label: string; cls: string } {
  if (band === "CANCELLED") return { label: "Cancelled", cls: "bg-loss/15 text-loss" };
  if (widened) return { label: "Widened", cls: "bg-loss/15 text-loss" };
  if (band === "IN_PROFIT") {
    return {
      label: lockedR > 0 ? `In profit · +${lockedR}R` : "In profit",
      cls: "bg-profit/15 text-profit",
    };
  }
  if (band === "AT_BREAK_EVEN") return { label: "Break-even", cls: "bg-gold/15 text-gold" };
  return { label: "Tightened", cls: "bg-ink/[0.08] text-muted" };
}

function scoreTone(score: number | null): string {
  if (score == null) return "text-muted";
  if (score >= 75) return "text-profit";
  if (score >= 55) return "text-gold";
  return "text-loss";
}

function SectionLabel({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-1.5 mt-4 flex items-center justify-between px-1 first:mt-0">
      <p className="text-[12px] font-medium tracking-[-0.005em] text-muted">{children}</p>
      {right ? <span className="num text-[11px] text-faint">{right}</span> : null}
    </div>
  );
}

function Card({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("overflow-hidden rounded-2xl bg-ink/[0.04]", className)}>{children}</div>;
}

/**
 * Compact summary card shown on the main view of EntryDetailModal.
 * Surfaces SL moves + time gaps, TP moves, partials, scale-ins, MFE/MAE, and discipline score at a glance.
 */
export function ExecutionMemorySummaryCard({
  memory,
  currency,
  onOpenDetail,
}: {
  memory: TradeExecutionMemory;
  currency: CurrencyCode;
  onOpenDetail: () => void;
}) {
  if (!memory.hasMemory) return null;

  const { slStats, tpStats, partialStats, scaleInStats, excursion, timing, psychology } = memory;
  const totalActions = slStats.count + tpStats.count + partialStats.count + scaleInStats.count;

  return (
    <div className="mb-5">
      <div className="mb-1.5 flex items-center justify-between px-1">
        <p className="text-[12px] font-medium text-muted">
          Execution memory{memory.platform ? ` · ${memory.platform === "vest" ? "Vest" : memory.platform === "tradingview" ? "TradingView" : memory.platform}` : ""}
        </p>
        {psychology.disciplineScore != null ? (
          <span className={cn("num text-[12px] font-semibold", scoreTone(psychology.disciplineScore))}>
            {psychology.disciplineScore}/100
          </span>
        ) : null}
      </div>

      <Card className="p-3.5">
        {/* 4-cell compact metric grid */}
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="rounded-xl bg-ink/[0.035] px-2 py-2">
            <p className={cn("num text-[16px] font-semibold", slStats.widenedCount > 0 ? "text-loss" : "text-ink")}>
              {slStats.count}
            </p>
            <p className="mt-0.5 text-[10px] text-muted">SL moves</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-2 py-2">
            <p className="num text-[16px] font-semibold text-ink">{tpStats.count}</p>
            <p className="mt-0.5 text-[10px] text-muted">TP moves</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-2 py-2">
            <p className={cn("num text-[16px] font-semibold", partialStats.fearCount > 0 ? "text-loss" : "text-ink")}>
              {partialStats.count}
            </p>
            <p className="mt-0.5 text-[10px] text-muted">Partials</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-2 py-2">
            <p className={cn("num text-[16px] font-semibold", scaleInStats.averagingRiskCount > 0 ? "text-loss" : "text-ink")}>
              {scaleInStats.count}
            </p>
            <p className="mt-0.5 text-[10px] text-muted">Scale-ins</p>
          </div>
        </div>

        {/* SL timing / gap highlight */}
        {slStats.count > 0 ? (
          <div className="mt-3 space-y-1.5 border-t border-hair pt-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
              <span>
                1st SL move: <span className="num text-ink">{formatDurationMs(slStats.firstMoveAfterMs)}</span>
              </span>
              {slStats.avgGapMs != null ? (
                <span>
                  Avg SL gap: <span className="num text-ink">{formatDurationMs(slStats.avgGapMs)}</span>
                </span>
              ) : null}
              {slStats.widenedCount > 0 ? (
                <span className="rounded-full bg-loss/15 px-2 py-0.5 text-[10px] font-medium text-loss">
                  {slStats.widenedCount} widened
                </span>
              ) : slStats.trailedCount > 0 ? (
                <span className="rounded-full bg-profit/15 px-2 py-0.5 text-[10px] font-medium text-profit">
                  {slStats.trailedCount} trailed
                </span>
              ) : null}
            </div>
            {memory.slMoves.slice(0, 2).map((m) => (
              <div key={m.index} className="flex items-center justify-between gap-2 text-[12px]">
                <span className="truncate text-muted">
                  <span className="font-medium text-ink">{m.label}</span>{" "}
                  <span className="num">{m.cancelled ? "Cancelled" : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}</span>
                </span>
                <span className="num shrink-0 text-[11px] text-faint">
                  {m.nyTime ? m.nyTime.replace(" NY", "") : ""}
                  {m.timeGapSincePrevMs != null ? ` · +${formatDurationMs(m.timeGapSincePrevMs)}` : m.timeSinceEntryMs != null ? ` · +${formatDurationMs(m.timeSinceEntryMs)}` : ""}
                </span>
              </div>
            ))}
            {memory.slMoves.length > 2 ? (
              <p className="text-[11px] text-faint">+{memory.slMoves.length - 2} more SL moves in full timeline</p>
            ) : null}
          </div>
        ) : null}

        {/* MFE / MAE & Time in Profit */}
        {(excursion.mfeMoney != null || excursion.maeMoney != null) ? (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-2.5 text-[11px]">
            {excursion.mfeMoney != null ? (
              <span className="text-muted">
                MFE <span className="num font-medium text-profit">+{formatMoney(Math.abs(excursion.mfeMoney), currency)}</span>
              </span>
            ) : null}
            {excursion.maeMoney != null ? (
              <span className="text-muted">
                MAE <span className="num font-medium text-loss">-{formatMoney(Math.abs(excursion.maeMoney), currency)}</span>
              </span>
            ) : null}
            {timing.timeInProfitPct != null ? (
              <span className="text-muted">
                In profit <span className="num font-medium text-ink">{Math.round(timing.timeInProfitPct)}%</span>
              </span>
            ) : null}
          </div>
        ) : null}

        {/* Verdict + open detail button */}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-hair pt-2.5">
          <span className="truncate text-[12px] text-muted">
            {psychology.verdict ? psychology.verdict : totalActions > 0 ? `${totalActions} tracked execution events` : "Auto-captured execution"}
          </span>
          <button
            type="button"
            onClick={onOpenDetail}
            className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-gold transition hover:opacity-80"
          >
            Full log
            <Sym name="chevronRight" className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
      </Card>
    </div>
  );
}

/**
 * Full push-in sub-page inside EntryDetailModal (page === "execution").
 * Shows every SL move (with NY time, +elapsed, +gap between moves, distance, band),
 * TP moves, Partials (with classification & runner comparison), Scale-ins,
 * Timing/MFE/MAE, Psychology verdict, and direct link to Analytics → Execution.
 */
export function ExecutionMemoryDetailPage({
  memory,
  currency,
}: {
  memory: TradeExecutionMemory;
  currency: CurrencyCode;
}) {
  const { slMoves, tpMoves, partials, scaleIns, slStats, tpStats, partialStats, scaleInStats, timing, excursion, psychology, timeline } = memory;

  return (
    <div className="space-y-4 pb-2">
      {/* Header strip + Analytics link */}
      <Card className="p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">
              {psychology.verdict || "Execution Memory"}
            </p>
            <p className="num mt-0.5 text-[11px] text-muted">
              {memory.entryTimeNy && memory.exitTimeNy
                ? `${memory.entryTimeNy.replace(" NY", "")} – ${memory.exitTimeNy}`
                : memory.entryTimeNy ?? "America/New_York"}
              {timing.timeInTradeMs != null ? ` · ${formatDurationMs(timing.timeInTradeMs)}` : ""}
            </p>
          </div>
          {psychology.disciplineScore != null ? (
            <div className="text-right">
              <p className={cn("num text-[20px] font-semibold leading-none", scoreTone(psychology.disciplineScore))}>
                {psychology.disciplineScore}
              </p>
              <p className="mt-0.5 text-[10px] text-faint">Discipline</p>
            </div>
          ) : null}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-2.5">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {memory.platform ? (
              <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-muted">
                {memory.platform === "vest" ? "Vest Markets" : memory.platform === "tradingview" ? "TradingView" : memory.platform}
              </span>
            ) : null}
            {memory.reconciliation.status ? (
              <span
                className={cn(
                  "rounded-full px-2 py-0.5",
                  memory.reconciliation.status === "verified"
                    ? "bg-profit/15 text-profit"
                    : "bg-ink/[0.06] text-muted",
                )}
              >
                {memory.reconciliation.status === "verified" ? "Broker verified" : memory.reconciliation.status}
              </span>
            ) : null}
            {memory.initialQty != null && memory.totalQty != null && memory.totalQty !== memory.initialQty ? (
              <span className="num rounded-full bg-gold/15 px-2 py-0.5 text-gold">
                Qty {memory.initialQty} → {memory.totalQty}
              </span>
            ) : null}
          </div>

          <Link
            href="/progress?tab=execution"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-gold transition hover:opacity-80"
          >
            Analyze in Stats
            <span aria-hidden className="text-[13px] leading-none">↗</span>
          </Link>
        </div>
      </Card>

      {/* Stop Loss Movements */}
      <div>
        <SectionLabel
          right={
            slStats.count > 0
              ? `${slStats.count} move${slStats.count === 1 ? "" : "s"}${slStats.avgGapMs != null ? ` · avg gap ${formatDurationMs(slStats.avgGapMs)}` : ""}`
              : "Untouched"
          }
        >
          Stop loss movements
        </SectionLabel>
        {slMoves.length === 0 ? (
          <Card className="px-3.5 py-3 text-[12px] text-muted">
            Stop loss was never moved during this trade.
            {memory.initialSl != null ? (
              <span className="num ml-1 text-ink">Initial SL {fmtPrice(memory.initialSl)}</span>
            ) : null}
          </Card>
        ) : (
          <Card className="divide-y divide-hair">
            {/* SL timing summary bar */}
            <div className="grid grid-cols-3 gap-2 bg-ink/[0.02] px-3.5 py-2.5 text-[11px]">
              <div>
                <p className="text-faint">1st SL move</p>
                <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(slStats.firstMoveAfterMs)}</p>
              </div>
              <div>
                <p className="text-faint">Avg time gap</p>
                <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(slStats.avgGapMs)}</p>
              </div>
              <div>
                <p className="text-faint">Min / Max gap</p>
                <p className="num mt-0.5 font-medium text-ink">
                  {slStats.minGapMs != null && slStats.maxGapMs != null
                    ? `${formatDurationMs(slStats.minGapMs)} / ${formatDurationMs(slStats.maxGapMs)}`
                    : "—"}
                </p>
              </div>
            </div>

            {slMoves.map((m) => {
              const badge = bandBadge(m.positionBand, m.widened, m.lockedR);
              return (
                <div key={m.index} className="px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="num text-[12px] font-semibold text-ink">{m.label}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", badge.cls)}>
                        {badge.label}
                      </span>
                    </div>
                    <span className="num text-[11px] text-muted">{m.nyTime ?? "—"}</span>
                  </div>

                  <div className="mt-1.5 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="num text-[13px] font-medium text-ink">
                      {m.cancelled ? `Cancelled (was ${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                    </span>
                    <span className="num text-[11px] text-muted">
                      {m.distancePoints != null && !m.cancelled ? `${m.distancePoints} pts` : ""}
                      {m.distanceDollars != null && !m.cancelled ? ` · ${formatMoney(m.distanceDollars, currency)}` : ""}
                      {m.distanceR != null && !m.cancelled ? ` · ${m.distanceR}R` : ""}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-faint">
                    {m.timeSinceEntryMs != null ? (
                      <span className="num">+{formatDurationMs(m.timeSinceEntryMs)} after entry</span>
                    ) : null}
                    {m.timeGapSincePrevMs != null ? (
                      <span className="num text-gold">+{formatDurationMs(m.timeGapSincePrevMs)} since prev SL</span>
                    ) : null}
                    {m.marketPrice != null ? (
                      <span className="num">Price @ {fmtPrice(m.marketPrice)}</span>
                    ) : null}
                    {m.rawStepCount > 1 ? (
                      <span className="num">
                        {m.rawStepCount} drags ({formatDurationMs(m.dragDurationMs)})
                      </span>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Take Profit Movements */}
      <div>
        <SectionLabel
          right={
            tpStats.count > 0
              ? `${tpStats.count} move${tpStats.count === 1 ? "" : "s"}${tpStats.avgGapMs != null ? ` · avg gap ${formatDurationMs(tpStats.avgGapMs)}` : ""}`
              : "Untouched"
          }
        >
          Take profit movements
        </SectionLabel>
        {tpMoves.length === 0 ? (
          <Card className="px-3.5 py-3 text-[12px] text-muted">
            Take profit was not modified.
            {memory.initialTp != null ? (
              <span className="num ml-1 text-ink">TP {fmtPrice(memory.initialTp)}</span>
            ) : null}
          </Card>
        ) : (
          <Card className="divide-y divide-hair">
            {tpMoves.map((m) => (
              <div key={m.index} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="num text-[12px] font-semibold text-ink">{m.label}</span>
                  <span className="num text-[11px] text-muted">{m.nyTime ?? "—"}</span>
                </div>
                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="num text-[13px] font-medium text-ink">
                    {m.cancelled ? `Cancelled (was ${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                  </span>
                  {m.distancePoints != null && !m.cancelled ? (
                    <span className="num text-[11px] text-muted">{m.distancePoints} pts</span>
                  ) : null}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-faint">
                  {m.timeSinceEntryMs != null ? (
                    <span className="num">+{formatDurationMs(m.timeSinceEntryMs)} after entry</span>
                  ) : null}
                  {m.timeGapSincePrevMs != null ? (
                    <span className="num text-gold">+{formatDurationMs(m.timeGapSincePrevMs)} since prev TP</span>
                  ) : null}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Partial Exits */}
      <div>
        <SectionLabel
          right={
            partialStats.count > 0
              ? `${partialStats.count} partial${partialStats.count === 1 ? "" : "s"} · ${formatSignedMoney(partialStats.totalPnl, currency)}`
              : "None"
          }
        >
          Partial exits
        </SectionLabel>
        {partials.length === 0 ? (
          <Card className="px-3.5 py-3 text-[12px] text-muted">No partial exits taken on this trade.</Card>
        ) : (
          <Card className="divide-y divide-hair">
            {partials.map((p) => {
              const clsStyle =
                p.classification === "FEAR"
                  ? "bg-loss/15 text-loss"
                  : p.classification === "PLANNED"
                    ? "bg-profit/15 text-profit"
                    : "bg-gold/15 text-gold";
              return (
                <div key={p.partialNumber} className="px-3.5 py-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="num text-[12px] font-semibold text-ink">{p.label}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-medium", clsStyle)}>
                        {p.classificationLabel}
                      </span>
                    </div>
                    <span className="num text-[11px] text-muted">{p.nyTime ?? "—"}</span>
                  </div>

                  <div className="mt-1.5 flex items-baseline justify-between gap-2">
                    <span className="num text-[13px] font-medium text-ink">
                      Closed {p.qty}
                      {p.pctOfPositionClosed != null ? ` (${Math.round(p.pctOfPositionClosed)}%)` : ""} @ {fmtPrice(p.price)}
                    </span>
                    <span
                      className={cn(
                        "num text-[13px] font-semibold",
                        (p.pnl ?? 0) >= 0 ? "text-profit" : "text-loss",
                      )}
                    >
                      {p.pnl != null ? formatSignedMoney(p.pnl, currency) : "—"}
                      {p.rAtTime != null ? ` · ${p.rAtTime >= 0 ? "+" : ""}${p.rAtTime}R` : ""}
                    </span>
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-faint">
                    {p.timeSinceEntryMs != null ? (
                      <span className="num">+{formatDurationMs(p.timeSinceEntryMs)} after entry</span>
                    ) : null}
                    {p.timeGapSincePrevMs != null ? (
                      <span className="num text-gold">+{formatDurationMs(p.timeGapSincePrevMs)} since prev partial</span>
                    ) : null}
                  </div>
                  {p.classificationEvidence ? (
                    <p className="mt-1 text-[11px] text-muted">{p.classificationEvidence}</p>
                  ) : null}
                  {p.runnerComparison?.summary ? (
                    <p className="mt-0.5 text-[11px] text-faint">{p.runnerComparison.summary}</p>
                  ) : null}
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Quantity Adding / Scale-Ins */}
      <div>
        <SectionLabel
          right={
            scaleInStats.count > 0
              ? `+${scaleInStats.totalAddedQty} qty across ${scaleInStats.count} add${scaleInStats.count === 1 ? "" : "s"}`
              : "None"
          }
        >
          Quantity adding & scaling
        </SectionLabel>
        {scaleIns.length === 0 ? (
          <Card className="px-3.5 py-3 text-[12px] text-muted">No quantity added after initial entry.</Card>
        ) : (
          <Card className="divide-y divide-hair">
            {scaleIns.map((s) => (
              <div key={s.scaleInNumber} className="px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="num text-[12px] font-semibold text-ink">{s.label}</span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[10px] font-medium",
                        s.classification === "CONVICTION" ? "bg-profit/15 text-profit" : "bg-loss/15 text-loss",
                      )}
                    >
                      {s.classificationLabel}
                    </span>
                  </div>
                  <span className="num text-[11px] text-muted">{s.nyTime ?? "—"}</span>
                </div>

                <div className="mt-1.5 flex items-baseline justify-between gap-2">
                  <span className="num text-[13px] font-medium text-ink">
                    +{s.qty} @ {fmtPrice(s.price)}
                  </span>
                  {s.avgEntryAfter != null ? (
                    <span className="num text-[11px] text-muted">New avg {fmtPrice(s.avgEntryAfter)}</span>
                  ) : null}
                </div>

                <div className="mt-1 flex flex-wrap items-center gap-x-3 text-[11px] text-faint">
                  {s.timeSinceEntryMs != null ? (
                    <span className="num">+{formatDurationMs(s.timeSinceEntryMs)} after entry</span>
                  ) : null}
                  {s.timeGapSincePrevMs != null ? (
                    <span className="num text-gold">+{formatDurationMs(s.timeGapSincePrevMs)} since prev add</span>
                  ) : null}
                  <span>{s.inProfitAtAdd ? "Added in profit" : "Added in drawdown"}</span>
                  {s.slAtOrBeyondBeAtAdd ? <span className="text-profit">SL at/beyond BE</span> : null}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Timing & Excursion */}
      <div>
        <SectionLabel>Timing & excursion</SectionLabel>
        <Card className="p-3.5">
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <p className="text-[11px] text-faint">MFE (Peak profit)</p>
              <p className="num mt-0.5 font-semibold text-profit">
                {excursion.mfeMoney != null ? `+${formatMoney(Math.abs(excursion.mfeMoney), currency)}` : "—"}
                {excursion.mfePoints != null ? ` (${excursion.mfePoints} pts)` : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">MAE (Max drawdown)</p>
              <p className="num mt-0.5 font-semibold text-loss">
                {excursion.maeMoney != null ? `-${formatMoney(Math.abs(excursion.maeMoney), currency)}` : "—"}
                {excursion.maePoints != null ? ` (${excursion.maePoints} pts)` : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">Capture efficiency</p>
              <p className="num mt-0.5 font-medium text-ink">
                {excursion.captureEfficiencyPct != null ? `${Math.round(excursion.captureEfficiencyPct)}%` : "—"}
                {excursion.givebackMoney != null ? ` · gave back ${formatMoney(excursion.givebackMoney, currency)}` : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">MFE to exit</p>
              <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(timing.timeFromMfeToExitMs)}</p>
            </div>
          </div>

          {timing.timeInProfitPct != null ? (
            <div className="mt-3 border-t border-hair pt-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">Time in profit vs drawdown</span>
                <span className="num text-ink">
                  {Math.round(timing.timeInProfitPct)}% profit ({formatDurationMs(timing.timeInProfitMs)}) ·{" "}
                  {formatDurationMs(timing.timeInDrawdownMs)} DD
                </span>
              </div>
              <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-loss/35">
                <div
                  className="h-full bg-profit"
                  style={{ width: `${Math.max(0, Math.min(100, timing.timeInProfitPct))}%` }}
                />
              </div>
            </div>
          ) : null}
        </Card>
      </div>

      {/* Psychology & Factors */}
      {(psychology.tags.length > 0 || psychology.factors.length > 0 || psychology.narrative) ? (
        <div>
          <SectionLabel>Behavioral breakdown</SectionLabel>
          <Card className="space-y-2.5 p-3.5">
            {psychology.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {psychology.tags.map((tag) => (
                  <span
                    key={tag}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11px] font-medium",
                      tag.includes("BROKEN") || tag.includes("FEAR") || tag.includes("HOPE") || tag.includes("AVERAGING")
                        ? "bg-loss/15 text-loss"
                        : tag.includes("DISCIPLINED") || tag.includes("PLANNED") || tag.includes("CONVICTION")
                          ? "bg-profit/15 text-profit"
                          : "bg-ink/[0.07] text-muted",
                    )}
                  >
                    {formatTagLabel(tag)}
                  </span>
                ))}
              </div>
            ) : null}
            {psychology.factors.length > 0 ? (
              <div className="space-y-1.5 border-t border-hair pt-2">
                {psychology.factors.map((f, i) => (
                  <div key={`${f.label}-${i}`} className="flex items-start justify-between gap-3 text-[12px]">
                    <div className="min-w-0">
                      <p className="font-medium text-ink">{f.label}</p>
                      {f.detail ? <p className="text-[11px] text-muted">{f.detail}</p> : null}
                    </div>
                    <span className={cn("num shrink-0 font-semibold", f.delta >= 0 ? "text-profit" : "text-loss")}>
                      {f.delta >= 0 ? `+${f.delta}` : f.delta}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
            {psychology.narrative ? (
              <p className="border-t border-hair pt-2 text-[12px] leading-relaxed text-muted">{psychology.narrative}</p>
            ) : null}
          </Card>
        </div>
      ) : null}

      {/* Full Chronological Timeline */}
      {timeline.length > 0 ? (
        <div>
          <SectionLabel right={`${timeline.length} events`}>Chronological timeline (NY)</SectionLabel>
          <Card className="divide-y divide-hair">
            {timeline.map((ev) => (
              <div key={ev.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-[12px]">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        "h-1.5 w-1.5 shrink-0 rounded-full",
                        ev.tone === "profit"
                          ? "bg-profit"
                          : ev.tone === "loss"
                            ? "bg-loss"
                            : ev.tone === "gold"
                              ? "bg-gold"
                              : "bg-muted",
                      )}
                    />
                    <span className="font-medium text-ink">{ev.title}</span>
                  </div>
                  <p className="num mt-0.5 pl-3.5 text-[11px] text-muted">{ev.detail}</p>
                </div>
                <div className="num shrink-0 text-right text-[11px]">
                  <p className="text-muted">{ev.nyTime ? ev.nyTime.replace(" NY", "") : "—"}</p>
                  {ev.timeGapSincePrevActionMs != null && ev.timeGapSincePrevActionMs > 0 ? (
                    <p className="text-faint">+{formatDurationMs(ev.timeGapSincePrevActionMs)}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
