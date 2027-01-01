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

function bandBadge(
  band: string,
  widened: boolean,
  trailed: boolean,
  lockedR: number,
): { label: string; cls: string } {
  if (band === "CANCELLED") return { label: "Cancelled", cls: "bg-loss/14 text-loss" };
  if (widened) return { label: "Widened", cls: "bg-loss/14 text-loss" };
  if (band === "IN_PROFIT") {
    return {
      label: lockedR > 0 ? `+${lockedR}R` : "Trailed",
      cls: "bg-profit/14 text-profit",
    };
  }
  if (band === "AT_BREAK_EVEN") return { label: "BE", cls: "bg-gold/15 text-gold" };
  if (trailed) return { label: "Tightened", cls: "bg-ink/[0.08] text-muted" };
  return { label: "Beyond Entry", cls: "bg-gold/15 text-gold" };
}

function scoreTone(score: number | null): string {
  if (score == null) return "text-muted";
  if (score >= 75) return "text-profit";
  if (score >= 55) return "text-gold";
  return "text-loss";
}

function GroupHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return (
    <div className="mb-2 flex min-h-6 items-center justify-between gap-2 px-1">
      <h3 className="text-[13px] font-medium text-muted">{title}</h3>
      {right ? <span className="num text-[12px] text-faint">{right}</span> : null}
    </div>
  );
}

/** Matches EntryDetailModal's iOS-Settings Inset surface. */
function Inset({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-[18px] bg-ink/[0.035] [&>*]:relative [&>*]:after:absolute [&>*]:after:bottom-0 [&>*]:after:left-4 [&>*]:after:right-0 [&>*]:after:h-px [&>*]:after:bg-ink/[0.06] [&>*:last-child]:after:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}

function KvRow({
  label,
  value,
  tone = "ink",
}: {
  label: string;
  value: React.ReactNode;
  tone?: "ink" | "profit" | "loss" | "gold" | "muted";
}) {
  const toneCls =
    tone === "profit"
      ? "text-profit"
      : tone === "loss"
        ? "text-loss"
        : tone === "gold"
          ? "text-gold"
          : tone === "muted"
            ? "text-muted"
            : "text-ink";
  return (
    <div className="flex min-h-[44px] items-center justify-between gap-4 px-4 py-2">
      <span className="text-[14px] text-muted">{label}</span>
      <span className={cn("num text-right text-[14px] font-medium", toneCls)}>{value}</span>
    </div>
  );
}

/**
 * Compact Apple-clean summary card on the main view of EntryDetailModal.
 * Less text, premium Inset feel, every key trader metric visible at a glance.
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

  const slLabel =
    slStats.widenedCount > 0 ? "Widened SL" : slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL";

  return (
    <section aria-label="Execution" className="mb-6">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="text-[13px] font-medium text-muted">
          Execution
          {memory.platform
            ? ` · ${memory.platform === "vest" ? "Vest" : memory.platform === "tradingview" ? "TradingView" : memory.platform}`
            : ""}
        </h3>
        {psychology.disciplineScore != null ? (
          <span className={cn("num text-[13px] font-semibold", scoreTone(psychology.disciplineScore))}>
            {psychology.disciplineScore}/100
          </span>
        ) : null}
      </div>

      <Inset>
        {/* 4-cell count bar */}
        <div className="grid grid-cols-4 divide-x divide-ink/[0.06] py-2.5 text-center">
          <div className="px-1">
            <p className={cn("num text-[16px] font-semibold tracking-[-0.02em]", slStats.widenedCount > 0 ? "text-loss" : "text-ink")}>
              {slStats.count}
            </p>
            <p className="mt-0.5 text-[11px] text-faint">{slStats.trailedCount > 0 ? "Trailed SL" : "SL"}</p>
          </div>
          <div className="px-1">
            <p className="num text-[16px] font-semibold tracking-[-0.02em] text-ink">{tpStats.count}</p>
            <p className="mt-0.5 text-[11px] text-faint">TP</p>
          </div>
          <div className="px-1">
            <p className={cn("num text-[16px] font-semibold tracking-[-0.02em]", partialStats.fearCount > 0 ? "text-loss" : "text-ink")}>
              {partialStats.count}
            </p>
            <p className="mt-0.5 text-[11px] text-faint">Partials</p>
          </div>
          <div className="px-1">
            <p className={cn("num text-[16px] font-semibold tracking-[-0.02em]", scaleInStats.averagingRiskCount > 0 ? "text-loss" : "text-ink")}>
              {scaleInStats.count}
            </p>
            <p className="mt-0.5 text-[11px] text-faint">Adds</p>
          </div>
        </div>

        {/* Moved / Trailed SL */}
        {slStats.count > 0 ? (
          <div className="flex min-h-[42px] items-center justify-between gap-3 px-4 py-2 text-[13.5px]">
            <span className={cn(slStats.widenedCount > 0 ? "text-loss" : "text-muted")}>{slLabel}</span>
            <span className="num text-right font-medium text-ink">
              {fmtPrice(memory.finalSl)}
              {slStats.firstMoveAfterMs != null ? (
                <span className="ml-2 text-[12px] font-normal text-faint">
                  +{formatDurationMs(slStats.firstMoveAfterMs)}
                  {slStats.avgGapMs != null ? ` · Δ ${formatDurationMs(slStats.avgGapMs)}` : ""}
                </span>
              ) : null}
            </span>
          </div>
        ) : null}

        {/* Trailed TP */}
        {tpStats.count > 0 ? (
          <div className="flex min-h-[42px] items-center justify-between gap-3 px-4 py-2 text-[13.5px]">
            <span className="text-muted">Trailed TP</span>
            <span className="num text-right font-medium text-ink">
              {fmtPrice(memory.finalTp)}
              <span className="ml-2 text-[12px] font-normal text-faint">×{tpStats.count}</span>
            </span>
          </div>
        ) : null}

        {/* Partials (compact qty + R + P&L) */}
        {memory.partials.slice(0, 2).map((p) => (
          <div key={p.partialNumber} className="flex min-h-[42px] items-center justify-between gap-3 px-4 py-2 text-[13.5px]">
            <span className="text-muted">
              {memory.partials.length > 1 ? `Partial ${p.partialNumber}` : "Partial"}{" "}
              <span className="num text-ink">· {p.qty} qty</span>
            </span>
            <span className={cn("num font-medium", (p.rAtTime ?? p.pnl ?? 0) >= 0 ? "text-profit" : "text-loss")}>
              {p.rAtTime != null ? `${p.rAtTime >= 0 ? "+" : ""}${p.rAtTime}R` : ""}
              {p.pnl != null ? `${p.rAtTime != null ? " · " : ""}${formatSignedMoney(p.pnl, currency)}` : ""}
            </span>
          </div>
        ))}

        {/* Scale-ins */}
        {scaleInStats.count > 0 ? (
          <div className="flex min-h-[42px] items-center justify-between gap-3 px-4 py-2 text-[13.5px]">
            <span className="text-muted">Scale-ins</span>
            <span className={cn("num font-medium", scaleInStats.averagingRiskCount > 0 ? "text-loss" : "text-profit")}>
              +{scaleInStats.totalAddedQty} qty · {scaleInStats.averagingRiskCount > 0 ? "Averaging" : "Conviction"}
            </span>
          </div>
        ) : null}

        {/* MFE / MAE */}
        {excursion.mfeMoney != null || excursion.maeMoney != null ? (
          <div className="flex min-h-[42px] items-center justify-between gap-3 px-4 py-2 text-[13.5px]">
            <span className="text-muted">MFE / MAE</span>
            <span className="num text-right font-medium">
              <span className="text-profit">
                {excursion.mfeMoney != null ? `+${formatMoney(Math.abs(excursion.mfeMoney), currency)}` : "—"}
              </span>
              <span className="mx-1 text-faint">/</span>
              <span className="text-loss">
                {excursion.maeMoney != null ? `-${formatMoney(Math.abs(excursion.maeMoney), currency)}` : "—"}
              </span>
              {timing.timeInProfitPct != null ? (
                <span className="ml-2 text-[12px] font-normal text-faint">{Math.round(timing.timeInProfitPct)}%</span>
              ) : null}
            </span>
          </div>
        ) : null}

        {/* Footer button */}
        <button
          type="button"
          onClick={onOpenDetail}
          className="group flex min-h-[44px] w-full items-center justify-between gap-3 px-4 py-2 text-left transition-colors hover:bg-ink/[0.03] active:bg-ink/[0.06]"
        >
          <span className="truncate text-[13.5px] font-medium text-ink">
            {psychology.verdict || "Full log"}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-[13.5px] font-medium text-gold">
            Details
            <Sym name="chevronRight" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" strokeWidth={2.2} />
          </span>
        </button>
      </Inset>
    </section>
  );
}

/**
 * Full push-in sub-page inside EntryDetailModal (page === "execution").
 * Captures 100% of trader execution telemetry in the website's native iOS Inset style with minimal text.
 */
export function ExecutionMemoryDetailPage({
  memory,
  currency,
}: {
  memory: TradeExecutionMemory;
  currency: CurrencyCode;
}) {
  const {
    slMoves,
    tpMoves,
    partials,
    scaleIns,
    slStats,
    tpStats,
    partialStats,
    scaleInStats,
    timing,
    excursion,
    psychology,
    timeline,
  } = memory;

  const finalExit = timeline.find((e) => e.kind === "exit")?.detail.replace(/^@\s*/, "") ?? null;

  return (
    <div className="space-y-6 pb-4">
      {/* Header Verdict & Score */}
      <Inset>
        <div className="flex items-center justify-between gap-4 px-4 py-3.5">
          <div className="min-w-0">
            <p className="truncate text-[15.5px] font-semibold tracking-[-0.015em] text-ink">
              {psychology.verdict || "Execution"}
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px]">
              {memory.platform ? (
                <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-muted">
                  {memory.platform === "vest" ? "Vest" : memory.platform === "tradingview" ? "TradingView" : memory.platform}
                </span>
              ) : null}
              {memory.reconciliation.status === "verified" ? (
                <span className="rounded-full bg-profit/14 px-2 py-0.5 font-medium text-profit">Verified</span>
              ) : null}
              {memory.exitReason ? (
                <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-muted">{memory.exitReason}</span>
              ) : null}
              {memory.initialQty != null && memory.totalQty != null && memory.totalQty !== memory.initialQty ? (
                <span className="num rounded-full bg-gold/15 px-2 py-0.5 text-gold">
                  Qty {memory.initialQty} → {memory.totalQty}
                </span>
              ) : null}
            </div>
          </div>
          {psychology.disciplineScore != null ? (
            <div className="shrink-0 text-right">
              <p className={cn("num text-[24px] font-semibold leading-none tracking-[-0.03em]", scoreTone(psychology.disciplineScore))}>
                {psychology.disciplineScore}
              </p>
              <p className="mt-0.5 text-[11px] text-faint">/ 100</p>
            </div>
          ) : null}
        </div>
        <Link
          href="/progress?tab=execution"
          className="flex min-h-[42px] items-center justify-between px-4 py-2 text-[13.5px] font-medium text-gold transition-colors hover:bg-ink/[0.03]"
        >
          <span>Execution Analytics</span>
          <span aria-hidden>↗</span>
        </Link>
      </Inset>

      {/* Summary & Risk */}
      <section aria-label="Summary">
        <GroupHeader title="Summary" />
        <Inset>
          {memory.averageEntry != null && finalExit ? (
            <KvRow label="Entry → Exit" value={`${fmtPrice(memory.averageEntry)} → ${finalExit}`} />
          ) : null}
          {memory.initialSl != null || memory.initialTp != null ? (
            <KvRow label="Initial SL / TP" value={`${fmtPrice(memory.initialSl)} / ${fmtPrice(memory.initialTp)}`} />
          ) : null}
          {(slStats.count > 0 && memory.finalSl != null) || (tpStats.count > 0 && memory.finalTp != null) ? (
            <KvRow
              label="Final SL / TP"
              value={`${fmtPrice(memory.finalSl)} / ${fmtPrice(memory.finalTp)}`}
              tone={slStats.widenedCount > 0 ? "loss" : "ink"}
            />
          ) : null}
          {memory.initialRiskMoney != null || memory.initialRiskPoints != null ? (
            <KvRow
              label="Initial risk"
              value={[
                memory.initialRiskMoney != null ? formatMoney(memory.initialRiskMoney, currency) : null,
                memory.initialRiskPoints != null ? `${memory.initialRiskPoints} pts` : null,
                memory.plannedRR != null ? `1:${memory.plannedRR}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ) : null}
          {memory.grossPnl != null || (memory.fees != null && memory.fees > 0) ? (
            <KvRow
              label="Gross / Fees"
              value={
                <>
                  <span className={cn((memory.grossPnl ?? memory.netPnl) >= 0 ? "text-profit" : "text-loss")}>
                    {formatSignedMoney(memory.grossPnl ?? memory.netPnl, currency)}
                  </span>
                  <span className="mx-1 text-faint">/</span>
                  <span className="text-muted">
                    {memory.fees != null ? `-${formatMoney(Math.abs(memory.fees), currency)}` : "$0"}
                  </span>
                </>
              }
            />
          ) : null}
          {excursion.mfePoints != null || excursion.mfeMoney != null || excursion.maePoints != null || excursion.maeMoney != null ? (
            <KvRow
              label="MFE / MAE"
              value={
                <>
                  <span className="text-profit">
                    {excursion.mfePoints != null ? `+${excursion.mfePoints} pts` : ""}
                    {excursion.mfeMoney != null
                      ? `${excursion.mfePoints != null ? " (" : ""}+${formatMoney(Math.abs(excursion.mfeMoney), currency)}${excursion.mfePoints != null ? ")" : ""}`
                      : ""}
                  </span>
                  <span className="mx-1.5 text-faint">/</span>
                  <span className="text-loss">
                    {excursion.maePoints != null ? `-${Math.abs(excursion.maePoints)} pts` : ""}
                    {excursion.maeMoney != null
                      ? `${excursion.maePoints != null ? " (" : ""}-${formatMoney(Math.abs(excursion.maeMoney), currency)}${excursion.maePoints != null ? ")" : ""}`
                      : ""}
                  </span>
                </>
              }
            />
          ) : null}
          {excursion.captureEfficiencyPct != null ? (
            <KvRow
              label="Capture"
              value={`${Math.round(excursion.captureEfficiencyPct)}%${excursion.givebackMoney != null ? ` · -${formatMoney(excursion.givebackMoney, currency)} left` : ""}`}
            />
          ) : null}
        </Inset>
      </section>

      {/* Timing (NY) */}
      <section aria-label="Timing">
        <GroupHeader title="Timing" right="NY" />
        <Inset>
          {memory.entryTimeNy || memory.exitTimeNy ? (
            <KvRow
              label="Entry → Exit"
              value={`${memory.entryTimeNy ? memory.entryTimeNy.replace(" NY", "") : "—"} → ${memory.exitTimeNy ?? "—"}`}
            />
          ) : null}
          {timing.timeInTradeMs != null ? (
            <KvRow label="Hold" value={formatDurationMs(timing.timeInTradeMs)} />
          ) : null}
          {timing.timeInProfitMs != null || timing.timeInDrawdownMs != null ? (
            <div className="px-4 py-2.5">
              <div className="flex items-center justify-between gap-4 text-[14px]">
                <span className="text-muted">Profit / DD</span>
                <span className="num font-medium text-ink">
                  <span className="text-profit">{formatDurationMs(timing.timeInProfitMs)}</span>
                  <span className="mx-1 text-faint">/</span>
                  <span className="text-loss">{formatDurationMs(timing.timeInDrawdownMs)}</span>
                </span>
              </div>
              {timing.timeInProfitPct != null ? (
                <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-loss/35">
                  <div
                    className="h-full bg-profit"
                    style={{ width: `${Math.max(0, Math.min(100, timing.timeInProfitPct))}%` }}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          {timing.timeToFirstSlMoveMs != null || timing.timeToFirstPartialMs != null ? (
            <KvRow
              label="1st SL / 1st Partial"
              value={`${formatDurationMs(timing.timeToFirstSlMoveMs)} / ${formatDurationMs(timing.timeToFirstPartialMs)}`}
            />
          ) : null}
          {timing.timeFromMfeToExitMs != null ? (
            <KvRow label="MFE → Exit" value={formatDurationMs(timing.timeFromMfeToExitMs)} />
          ) : null}
          {slStats.avgGapMs != null ? (
            <KvRow
              label="SL move gap"
              value={`Avg ${formatDurationMs(slStats.avgGapMs)}${slStats.minGapMs != null && slStats.maxGapMs != null && slStats.count > 2 ? ` (${formatDurationMs(slStats.minGapMs)}–${formatDurationMs(slStats.maxGapMs)})` : ""}`}
            />
          ) : null}
        </Inset>
      </section>

      {/* SL Management */}
      <section aria-label="SL Management">
        <GroupHeader
          title={slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL"}
          right={slStats.count > 0 ? `×${slStats.count}` : "Untouched"}
        />
        {slMoves.length === 0 ? (
          <Inset>
            <KvRow label="SL" value={memory.initialSl != null ? `${fmtPrice(memory.initialSl)} · Untouched` : "Untouched"} tone="muted" />
          </Inset>
        ) : (
          <Inset>
            {slMoves.map((m) => {
              const badge = bandBadge(m.positionBand, m.widened, m.trailed, m.lockedR);
              return (
                <div key={m.index} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="num text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                      {m.label}:{" "}
                      {m.cancelled ? `Cancelled (${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", badge.cls)}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="num mt-1 text-[12px] text-muted">
                    {[
                      m.nyTime,
                      m.timeGapSincePrevMs != null
                        ? `Δ ${formatDurationMs(m.timeGapSincePrevMs)}`
                        : m.timeSinceEntryMs != null
                          ? `+${formatDurationMs(m.timeSinceEntryMs)}`
                          : null,
                      m.distanceSignedPoints != null && !m.cancelled
                        ? `${m.distanceSignedPoints > 0 ? "+" : ""}${m.distanceSignedPoints} pts`
                        : m.distancePoints != null && !m.cancelled
                          ? `${m.distancePoints} pts`
                          : null,
                      m.distanceDollars != null && !m.cancelled
                        ? `${formatMoney(m.distanceDollars, currency)}${m.distanceR != null ? ` / ${m.distanceR}R` : ""}`
                        : m.distanceR != null && !m.cancelled
                          ? `${m.distanceR}R`
                          : null,
                      m.progressTowardTpPct != null ? `${m.progressTowardTpPct}% to TP` : null,
                      m.rProgressAtMove != null ? `${m.rProgressAtMove > 0 ? "+" : ""}${m.rProgressAtMove}R` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              );
            })}
          </Inset>
        )}
      </section>

      {/* TP Management */}
      {tpMoves.length > 0 ? (
        <section aria-label="Trailed TP">
          <GroupHeader title="Trailed TP" right={`×${tpStats.count}`} />
          <Inset>
            {tpMoves.map((m) => (
              <div key={m.index} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="num text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                    {m.label}:{" "}
                    {m.cancelled ? `Cancelled (${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                  </span>
                  <span className="num text-[12px] text-muted">{m.nyTime ?? "—"}</span>
                </div>
                <p className="num mt-1 text-[12px] text-muted">
                  {[
                    m.timeGapSincePrevMs != null
                      ? `Δ ${formatDurationMs(m.timeGapSincePrevMs)}`
                      : m.timeSinceEntryMs != null
                        ? `+${formatDurationMs(m.timeSinceEntryMs)}`
                        : null,
                    m.distancePoints != null && !m.cancelled ? `${m.distancePoints} pts` : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
          </Inset>
        </section>
      ) : null}

      {/* Partials & Scale-Ins */}
      {partials.length > 0 || scaleIns.length > 0 ? (
        <section aria-label="Partials and scale-ins">
          <GroupHeader
            title="Partials & Scale-ins"
            right={[
              partialStats.count > 0 ? `${partialStats.totalQty} closed` : null,
              scaleInStats.count > 0 ? `+${scaleInStats.totalAddedQty} added` : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
          <Inset>
            {partials.map((p) => {
              const clsStyle =
                p.classification === "FEAR"
                  ? "bg-loss/14 text-loss"
                  : p.classification === "PLANNED"
                    ? "bg-profit/14 text-profit"
                    : "bg-gold/15 text-gold";
              const runnerNote = p.runnerComparison
                ? p.runnerComparison.runnerDiffDollars < -0.5
                  ? `Saved ${p.runnerComparison.runnerDiffR != null ? `${Math.abs(p.runnerComparison.runnerDiffR)}R · ` : ""}${formatMoney(Math.abs(p.runnerComparison.runnerDiffDollars), currency)}`
                  : p.runnerComparison.runnerDiffDollars > 0.5
                    ? `Left ${p.runnerComparison.runnerDiffR != null ? `${Math.abs(p.runnerComparison.runnerDiffR)}R · ` : ""}${formatMoney(Math.abs(p.runnerComparison.runnerDiffDollars), currency)}`
                    : null
                : null;

              return (
                <div key={`p-${p.partialNumber}`} className="px-4 py-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="num text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                      {p.label}: {p.qty} qty @ {fmtPrice(p.price)}
                      {p.rAtTime != null ? (
                        <span className={cn("ml-1.5", p.rAtTime >= 0 ? "text-profit" : "text-loss")}>
                          {p.rAtTime >= 0 ? `+${p.rAtTime}` : p.rAtTime}R
                        </span>
                      ) : null}
                      {p.pnl != null ? (
                        <span className={cn("ml-1.5 text-[13px]", p.pnl >= 0 ? "text-profit" : "text-loss")}>
                          ({formatSignedMoney(p.pnl, currency)})
                        </span>
                      ) : null}
                    </span>
                    <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium", clsStyle)}>
                      {p.classification === "FEAR" ? "Fear" : p.classification === "PLANNED" ? "Planned" : "Partial"}
                    </span>
                  </div>
                  <p className="num mt-1 text-[12px] text-muted">
                    {[
                      p.pctOfPositionClosed != null ? `${Math.round(p.pctOfPositionClosed)}%` : null,
                      p.nyTime,
                      p.timeSinceEntryMs != null ? `+${formatDurationMs(p.timeSinceEntryMs)}` : null,
                      runnerNote,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </div>
              );
            })}

            {scaleIns.map((s) => (
              <div key={`s-${s.scaleInNumber}`} className="px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="num text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                    Scale-In {s.scaleInNumber}: +{s.qty} @ {fmtPrice(s.price)}
                  </span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[11px] font-medium",
                      s.classification === "CONVICTION" ? "bg-profit/14 text-profit" : "bg-loss/14 text-loss",
                    )}
                  >
                    {s.classification === "CONVICTION" ? "Conviction" : "Averaging"}
                  </span>
                </div>
                <p className="num mt-1 text-[12px] text-muted">
                  {[
                    s.nyTime,
                    s.timeGapSincePrevMs != null
                      ? `Δ ${formatDurationMs(s.timeGapSincePrevMs)}`
                      : s.timeSinceEntryMs != null
                        ? `+${formatDurationMs(s.timeSinceEntryMs)}`
                        : null,
                    s.avgEntryAfter != null ? `Avg ${fmtPrice(s.avgEntryAfter)}` : null,
                    s.inProfitAtAdd ? "In profit" : "In DD",
                    s.slAtOrBeyondBeAtAdd ? "SL ≥ BE" : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </div>
            ))}
          </Inset>
        </section>
      ) : null}

      {/* Discipline Tags & Factors */}
      {psychology.tags.length > 0 || psychology.factors.length > 0 ? (
        <section aria-label="Discipline">
          <GroupHeader title="Discipline" />
          <Inset>
            {psychology.tags.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 px-4 py-3">
                {psychology.tags.map((tag) => (
                  <span
                    key={tag}
                    className={cn(
                      "rounded-full px-2.5 py-0.5 text-[11.5px] font-medium",
                      tag.includes("BROKEN") || tag.includes("FEAR") || tag.includes("HOPE") || tag.includes("AVERAGING") || tag.includes("WIDEN")
                        ? "bg-loss/14 text-loss"
                        : tag.includes("DISCIPLINED") || tag.includes("PLANNED") || tag.includes("CONVICTION")
                          ? "bg-profit/14 text-profit"
                          : "bg-ink/[0.07] text-muted",
                    )}
                  >
                    {formatTagLabel(tag)}
                  </span>
                ))}
              </div>
            ) : null}
            {psychology.factors.map((f, i) => (
              <KvRow
                key={`${f.label}-${i}`}
                label={f.label}
                value={f.delta >= 0 ? `+${f.delta}` : String(f.delta)}
                tone={f.delta >= 0 ? "profit" : "loss"}
              />
            ))}
          </Inset>
        </section>
      ) : null}

      {/* Timeline (NY) */}
      {timeline.length > 0 ? (
        <section aria-label="Timeline">
          <GroupHeader title="Timeline" right={`${timeline.length} · NY`} />
          <Inset>
            {timeline.map((ev) => (
              <div key={ev.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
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
                    <span className="truncate text-[13.5px] font-medium text-ink">{ev.title}</span>
                  </div>
                  <p className="num mt-0.5 pl-3.5 text-[12px] text-muted">{ev.detail}</p>
                </div>
                <div className="num shrink-0 text-right text-[12px]">
                  <p className="text-muted">{ev.nyTime ? ev.nyTime.replace(" NY", "") : "—"}</p>
                  {ev.timeGapSincePrevActionMs != null && ev.timeGapSincePrevActionMs > 0 ? (
                    <p className="text-[11px] text-faint">Δ {formatDurationMs(ev.timeGapSincePrevActionMs)}</p>
                  ) : null}
                </div>
              </div>
            ))}
          </Inset>
        </section>
      ) : null}
    </div>
  );
}
