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
      label: lockedR > 0 ? `+${lockedR}R` : "Trailed",
      cls: "bg-profit/15 text-profit",
    };
  }
  if (band === "AT_BREAK_EVEN") return { label: "BE", cls: "bg-gold/15 text-gold" };
  return { label: "Tight", cls: "bg-ink/[0.08] text-muted" };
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
 * Minimal text: Trailed/Moved SL, Trailed TP, Partials (qty + R), Scale-ins, MFE/MAE.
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
          Execution{memory.platform ? ` · ${memory.platform === "vest" ? "Vest" : memory.platform === "tradingview" ? "TV" : memory.platform}` : ""}
        </p>
        {psychology.disciplineScore != null ? (
          <span className={cn("num text-[12px] font-semibold", scoreTone(psychology.disciplineScore))}>
            {psychology.disciplineScore}/100
          </span>
        ) : null}
      </div>

      <Card className="p-3">
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded-xl bg-ink/[0.035] px-1.5 py-1.5">
            <p className={cn("num text-[15px] font-semibold", slStats.widenedCount > 0 ? "text-loss" : "text-ink")}>
              {slStats.count}
            </p>
            <p className="text-[10px] text-muted">{slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL"}</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-1.5 py-1.5">
            <p className="num text-[15px] font-semibold text-ink">{tpStats.count}</p>
            <p className="text-[10px] text-muted">Trailed TP</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-1.5 py-1.5">
            <p className={cn("num text-[15px] font-semibold", partialStats.fearCount > 0 ? "text-loss" : "text-ink")}>
              {partialStats.count}
            </p>
            <p className="text-[10px] text-muted">Partials</p>
          </div>
          <div className="rounded-xl bg-ink/[0.035] px-1.5 py-1.5">
            <p className={cn("num text-[15px] font-semibold", scaleInStats.averagingRiskCount > 0 ? "text-loss" : "text-ink")}>
              {scaleInStats.count}
            </p>
            <p className="text-[10px] text-muted">Scale-ins</p>
          </div>
        </div>

        {/* Compact SL / TP / Partial highlights */}
        {(slStats.count > 0 || tpStats.count > 0 || partialStats.count > 0) ? (
          <div className="mt-2.5 space-y-1 border-t border-hair pt-2 text-[12px]">
            {slStats.count > 0 ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">
                  {slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL"}{" "}
                  <span className="num font-medium text-ink">{fmtPrice(memory.finalSl)}</span>
                </span>
                <span className="num text-[11px] text-faint">
                  {slStats.firstMoveAfterMs != null ? `+${formatDurationMs(slStats.firstMoveAfterMs)}` : ""}
                  {slStats.avgGapMs != null ? ` · Δ ${formatDurationMs(slStats.avgGapMs)}` : ""}
                </span>
              </div>
            ) : null}
            {tpStats.count > 0 ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted">
                  Trailed TP <span className="num font-medium text-ink">{fmtPrice(memory.finalTp)}</span>
                </span>
                <span className="num text-[11px] text-faint">
                  ×{tpStats.count}
                  {tpStats.avgGapMs != null ? ` · Δ ${formatDurationMs(tpStats.avgGapMs)}` : ""}
                </span>
              </div>
            ) : null}
            {memory.partials.slice(0, 2).map((p) => (
              <div key={p.partialNumber} className="flex items-center justify-between gap-2">
                <span className="text-muted">
                  {memory.partials.length > 1 ? `Partial ${p.partialNumber}` : "Partial"}{" "}
                  <span className="num font-medium text-ink">{p.qty} qty</span>
                </span>
                <span className={cn("num text-[11.5px] font-medium", (p.rAtTime ?? p.pnl ?? 0) >= 0 ? "text-profit" : "text-loss")}>
                  {p.rAtTime != null ? `${p.rAtTime >= 0 ? "+" : ""}${p.rAtTime}R` : p.pnl != null ? formatSignedMoney(p.pnl, currency) : `@ ${fmtPrice(p.price)}`}
                </span>
              </div>
            ))}
            {memory.partials.length > 2 ? (
              <p className="text-[11px] text-faint">+{memory.partials.length - 2} more</p>
            ) : null}
          </div>
        ) : null}

        {(excursion.mfeMoney != null || excursion.maeMoney != null) ? (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-2 text-[11px]">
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
                Profit <span className="num font-medium text-ink">{Math.round(timing.timeInProfitPct)}%</span>
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-hair pt-2">
          <span className="truncate text-[11.5px] text-muted">
            {psychology.verdict ? psychology.verdict : totalActions > 0 ? `${totalActions} events` : "Captured"}
          </span>
          <button
            type="button"
            onClick={onOpenDetail}
            className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-medium text-gold transition hover:opacity-80"
          >
            Log
            <Sym name="chevronRight" className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
      </Card>
    </div>
  );
}

/**
 * Full push-in sub-page inside EntryDetailModal (page === "execution").
 * Minimal text: Moved/Trailed SL, Trailed TP, Partials (qty + R), Scale-ins, Timing, Timeline.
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
      <Card className="p-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[13px] font-semibold text-ink">
              {psychology.verdict || "Execution"}
            </p>
            <p className="num mt-0.5 text-[11px] text-muted">
              {memory.entryTimeNy && memory.exitTimeNy
                ? `${memory.entryTimeNy.replace(" NY", "")} – ${memory.exitTimeNy}`
                : memory.entryTimeNy ?? "NY"}
              {timing.timeInTradeMs != null ? ` · ${formatDurationMs(timing.timeInTradeMs)}` : ""}
            </p>
          </div>
          {psychology.disciplineScore != null ? (
            <div className="text-right">
              <p className={cn("num text-[20px] font-semibold leading-none", scoreTone(psychology.disciplineScore))}>
                {psychology.disciplineScore}
              </p>
              <p className="mt-0.5 text-[10px] text-faint">Score</p>
            </div>
          ) : null}
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-hair pt-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {memory.platform ? (
              <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-muted">
                {memory.platform === "vest" ? "Vest" : memory.platform === "tradingview" ? "TradingView" : memory.platform}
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
                {memory.reconciliation.status === "verified" ? "Verified" : memory.reconciliation.status}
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
            Stats ↗
          </Link>
        </div>
      </Card>

      {/* Moved / Trailed SL */}
      <div>
        <SectionLabel
          right={
            slStats.count > 0
              ? `×${slStats.count}${slStats.avgGapMs != null ? ` · Δ ${formatDurationMs(slStats.avgGapMs)}` : ""}`
              : "Untouched"
          }
        >
          {slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL"}
        </SectionLabel>
        {slMoves.length === 0 ? (
          <Card className="px-3.5 py-2.5 text-[12px] text-muted">
            Untouched{memory.initialSl != null ? <span className="num ml-1.5 text-ink">{fmtPrice(memory.initialSl)}</span> : null}
          </Card>
        ) : (
          <Card className="divide-y divide-hair">
            <div className="grid grid-cols-3 gap-2 bg-ink/[0.02] px-3.5 py-2 text-[11px]">
              <div>
                <p className="text-faint">1st</p>
                <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(slStats.firstMoveAfterMs)}</p>
              </div>
              <div>
                <p className="text-faint">Avg Δ</p>
                <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(slStats.avgGapMs)}</p>
              </div>
              <div>
                <p className="text-faint">Min / Max Δ</p>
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

                  <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="num text-[13px] font-medium text-ink">
                      {m.cancelled ? `Cancelled (${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                    </span>
                    <span className="num text-[11px] text-muted">
                      {m.distancePoints != null && !m.cancelled ? `${m.distancePoints} pts` : ""}
                      {m.distanceR != null && !m.cancelled ? ` · ${m.distanceR}R` : ""}
                    </span>
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-faint">
                    {m.timeSinceEntryMs != null ? <span className="num">+{formatDurationMs(m.timeSinceEntryMs)}</span> : null}
                    {m.timeGapSincePrevMs != null ? <span className="num text-gold">Δ {formatDurationMs(m.timeGapSincePrevMs)}</span> : null}
                    {m.marketPrice != null ? <span className="num">@ {fmtPrice(m.marketPrice)}</span> : null}
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Trailed TP */}
      <div>
        <SectionLabel
          right={
            tpStats.count > 0
              ? `×${tpStats.count}${tpStats.avgGapMs != null ? ` · Δ ${formatDurationMs(tpStats.avgGapMs)}` : ""}`
              : "Untouched"
          }
        >
          Trailed TP
        </SectionLabel>
        {tpMoves.length === 0 ? (
          <Card className="px-3.5 py-2.5 text-[12px] text-muted">
            Untouched{memory.initialTp != null ? <span className="num ml-1.5 text-ink">{fmtPrice(memory.initialTp)}</span> : null}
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
                    {m.cancelled ? `Cancelled (${fmtPrice(m.fromPrice)})` : `${fmtPrice(m.fromPrice)} → ${fmtPrice(m.toPrice)}`}
                  </span>
                  {m.distancePoints != null && !m.cancelled ? (
                    <span className="num text-[11px] text-muted">{m.distancePoints} pts</span>
                  ) : null}
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-faint">
                  {m.timeSinceEntryMs != null ? <span className="num">+{formatDurationMs(m.timeSinceEntryMs)}</span> : null}
                  {m.timeGapSincePrevMs != null ? <span className="num text-gold">Δ {formatDurationMs(m.timeGapSincePrevMs)}</span> : null}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Partials */}
      <div>
        <SectionLabel
          right={
            partialStats.count > 0
              ? `${partialStats.totalQty} qty · ${formatSignedMoney(partialStats.totalPnl, currency)}`
              : "None"
          }
        >
          Partials
        </SectionLabel>
        {partials.length === 0 ? (
          <Card className="px-3.5 py-2.5 text-[12px] text-muted">None</Card>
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

                  <div className="mt-1 flex items-baseline justify-between gap-2">
                    <span className="num text-[13px] font-medium text-ink">
                      {p.qty} qty @ {fmtPrice(p.price)}
                    </span>
                    <span
                      className={cn(
                        "num text-[13px] font-semibold",
                        (p.rAtTime ?? p.pnl ?? 0) >= 0 ? "text-profit" : "text-loss",
                      )}
                    >
                      {p.rAtTime != null ? `${p.rAtTime >= 0 ? "+" : ""}${p.rAtTime}R` : ""}
                      {p.pnl != null ? `${p.rAtTime != null ? " · " : ""}${formatSignedMoney(p.pnl, currency)}` : ""}
                    </span>
                  </div>

                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-faint">
                    {p.pctOfPositionClosed != null ? <span className="num">{Math.round(p.pctOfPositionClosed)}%</span> : null}
                    {p.timeSinceEntryMs != null ? <span className="num">+{formatDurationMs(p.timeSinceEntryMs)}</span> : null}
                    {p.timeGapSincePrevMs != null ? <span className="num text-gold">Δ {formatDurationMs(p.timeGapSincePrevMs)}</span> : null}
                  </div>
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Scale-ins */}
      <div>
        <SectionLabel
          right={
            scaleInStats.count > 0
              ? `+${scaleInStats.totalAddedQty} qty · ×${scaleInStats.count}`
              : "None"
          }
        >
          Scale-ins
        </SectionLabel>
        {scaleIns.length === 0 ? (
          <Card className="px-3.5 py-2.5 text-[12px] text-muted">None</Card>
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

                <div className="mt-1 flex items-baseline justify-between gap-2">
                  <span className="num text-[13px] font-medium text-ink">
                    +{s.qty} qty @ {fmtPrice(s.price)}
                  </span>
                  {s.avgEntryAfter != null ? (
                    <span className="num text-[11px] text-muted">Avg {fmtPrice(s.avgEntryAfter)}</span>
                  ) : null}
                </div>

                <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-[11px] text-faint">
                  {s.timeSinceEntryMs != null ? <span className="num">+{formatDurationMs(s.timeSinceEntryMs)}</span> : null}
                  {s.timeGapSincePrevMs != null ? <span className="num text-gold">Δ {formatDurationMs(s.timeGapSincePrevMs)}</span> : null}
                  <span>{s.inProfitAtAdd ? "In profit" : "In DD"}</span>
                  {s.slAtOrBeyondBeAtAdd ? <span className="text-profit">SL ≥ BE</span> : null}
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>

      {/* Timing & Excursion */}
      <div>
        <SectionLabel>Excursion</SectionLabel>
        <Card className="p-3.5">
          <div className="grid grid-cols-2 gap-3 text-[12px]">
            <div>
              <p className="text-[11px] text-faint">MFE</p>
              <p className="num mt-0.5 font-semibold text-profit">
                {excursion.mfeMoney != null ? `+${formatMoney(Math.abs(excursion.mfeMoney), currency)}` : "—"}
                {excursion.mfePoints != null ? ` (${excursion.mfePoints} pts)` : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">MAE</p>
              <p className="num mt-0.5 font-semibold text-loss">
                {excursion.maeMoney != null ? `-${formatMoney(Math.abs(excursion.maeMoney), currency)}` : "—"}
                {excursion.maePoints != null ? ` (${excursion.maePoints} pts)` : ""}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">Capture</p>
              <p className="num mt-0.5 font-medium text-ink">
                {excursion.captureEfficiencyPct != null ? `${Math.round(excursion.captureEfficiencyPct)}%` : "—"}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-faint">MFE → Exit</p>
              <p className="num mt-0.5 font-medium text-ink">{formatDurationMs(timing.timeFromMfeToExitMs)}</p>
            </div>
          </div>

          {timing.timeInProfitPct != null ? (
            <div className="mt-2.5 border-t border-hair pt-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-muted">Profit / DD</span>
                <span className="num text-ink">
                  {Math.round(timing.timeInProfitPct)}% ({formatDurationMs(timing.timeInProfitMs)}) · {formatDurationMs(timing.timeInDrawdownMs)}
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

      {/* Tags & Factors */}
      {(psychology.tags.length > 0 || psychology.factors.length > 0) ? (
        <div>
          <SectionLabel>Behavior</SectionLabel>
          <Card className="space-y-2 p-3.5">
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
              <div className="space-y-1 border-t border-hair pt-2">
                {psychology.factors.map((f, i) => (
                  <div key={`${f.label}-${i}`} className="flex items-center justify-between gap-3 text-[12px]">
                    <span className="truncate text-ink">{f.label}</span>
                    <span className={cn("num shrink-0 font-semibold", f.delta >= 0 ? "text-profit" : "text-loss")}>
                      {f.delta >= 0 ? `+${f.delta}` : f.delta}
                    </span>
                  </div>
                ))}
              </div>
            ) : null}
          </Card>
        </div>
      ) : null}

      {/* Timeline */}
      {timeline.length > 0 ? (
        <div>
          <SectionLabel right={`${timeline.length}`}>Timeline (NY)</SectionLabel>
          <Card className="divide-y divide-hair">
            {timeline.map((ev) => (
              <div key={ev.id} className="flex items-start justify-between gap-3 px-3.5 py-2 text-[12px]">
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
                    <p className="text-faint">Δ {formatDurationMs(ev.timeGapSincePrevActionMs)}</p>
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
