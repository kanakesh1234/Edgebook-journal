"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { EntryVideo, JournalEntry, ProfitLeftReason, StopAdjustment, StopAdjustmentReason, TradeDirection } from "@/lib/types";
import {
  PROFIT_LEFT_REASON_OPTIONS,
  STOP_REASON_OPTIONS,
  computePeakCapture,
  favorableMovePts,
  profitLeftReasonOption,
  recordPriceAdjustment,
  stopMoveLabel,
  stopReasonOption,
  summarizeStopTrail,
} from "@/lib/stop-trail";
import { formatVideoDuration } from "@/lib/videos";
import { bytesToSize, formatSignedMoney, nyHhmm, nyHhmmss } from "@/lib/format";
import { haptic } from "@/lib/haptics";

const fmtAtTime = (ts?: number) => {
  if (!ts || !Number.isFinite(ts)) return null;
  return `${nyHhmm(ts)} NY`;
};
import { cn } from "@/lib/utils";
import { Chip, FLOW_EXPAND, FLOW_FADE, IconCheck, IconTile, TextBox } from "./flow-ui";
import { Sym } from "./symbols";

const fmtPts = (n: number) => String(Math.round(n * 100) / 100);

const GlyphTrail = () => (
  <svg viewBox="0 0 24 24" className="h-[16px] w-[16px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 17h6l4-10h6" />
    <circle cx="4" cy="17" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="20" cy="7" r="1.5" fill="currentColor" stroke="none" />
  </svg>
);

const GlyphFilm = () => (
  <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="5.5" width="13.5" height="13" rx="2.5" />
    <path d="m16.5 10 4.5-2.5v9l-4.5-2.5z" />
  </svg>
);

export interface VideoUploadItem {
  meta: EntryVideo;
  blob: Blob | null;
}

/**
 * Interactive SL trail card (SL1 -> SL2 -> SL3...) for Plan & Record.
 * Automatically unfolds an Apple-style "Why did you move it here?" question whenever SL changes.
 */
export function StopTrailInteractive({
  adjustments,
  onChange,
  direction,
  entryPrice,
  currentStopPrice,
  onCurrentStopChange,
}: {
  adjustments: StopAdjustment[];
  onChange: (next: StopAdjustment[]) => void;
  direction: TradeDirection | null;
  entryPrice: number | null;
  currentStopPrice: number | null;
  onCurrentStopChange?: (nextPriceStr: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [nextSlInput, setNextSlInput] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAllSteps, setShowAllSteps] = useState(false);

  const slSteps = adjustments.filter((a) => a.kind === "sl");
  const trail = summarizeStopTrail(adjustments, direction, entryPrice);
  const activePrompt =
    slSteps.find((s) => s.id === editingId) ??
    [...slSteps].reverse().find((s, idx) => idx === 0 && s.fromPrice !== null && !s.reasonKey);

  // Collapse older middle steps when > 4 unless user expanded or activePrompt is in the collapsed slice
  const canCollapseMiddle = slSteps.length > 4;
  const hiddenSlice = canCollapseMiddle ? slSteps.slice(1, -2) : [];
  const middleHasActive = Boolean(activePrompt && hiddenSlice.some((s) => s.id === activePrompt.id));
  const visibleSteps = canCollapseMiddle && !showAllSteps && !middleHasActive
    ? [slSteps[0]!, ...slSteps.slice(-2)]
    : slSteps;

  const setReason = (id: string, reasonKey: StopAdjustmentReason) => {
    haptic.selection();
    onChange(adjustments.map((a) => (a.id === id ? { ...a, reasonKey } : a)));
    if (reasonKey !== "other") {
      setEditingId(null);
    }
  };

  const setNote = (id: string, note: string) => {
    onChange(adjustments.map((a) => (a.id === id ? { ...a, note } : a)));
  };

  const commitNewSl = () => {
    const num = Number(nextSlInput.trim());
    if (!Number.isFinite(num) || num <= 0) return;
    haptic.selection();
    let base = adjustments;
    if (slSteps.length === 0 && currentStopPrice !== null && Math.abs(currentStopPrice - num) > 1e-6) {
      base = recordPriceAdjustment(base, {
        kind: "sl",
        toPrice: currentStopPrice,
        direction,
        entryPrice,
        source: "manual",
      });
    }
    const next = recordPriceAdjustment(base, {
      kind: "sl",
      toPrice: num,
      direction,
      entryPrice,
      source: "manual",
    });
    onChange(next);
    onCurrentStopChange?.(String(num));
    const newest = next.filter((a) => a.kind === "sl").pop();
    if (newest) setEditingId(newest.id);
    setNextSlInput("");
    setAdding(false);
  };

  if (slSteps.length === 0 && currentStopPrice === null) return null;

  return (
    <div className="overflow-hidden rounded-[22px] border border-line bg-raised shadow-panel">
      <div className="flex items-center justify-between gap-3 px-4 py-3.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconTile tile="bg-[#5e5ce6]" className="h-7 w-7 shrink-0 rounded-[8px]">
            <GlyphTrail />
          </IconTile>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
                Stop trail
              </p>
              {trail.movedCount > 0 && (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                    trail.trailedPts !== null && trail.trailedPts >= 0
                      ? "bg-profit/12 text-profit"
                      : trail.trailedPts !== null
                        ? "bg-loss/12 text-loss"
                        : "bg-ink/[0.06] text-muted",
                  )}
                >
                  {trail.movedCount} {trail.movedCount === 1 ? "move" : "moves"}
                  {trail.trailedPts !== null && (
                    <>
                      <span>·</span>
                      <span>
                        {trail.trailedPts >= 0 ? "+" : "−"}
                        {fmtPts(Math.abs(trail.trailedPts))} pts
                      </span>
                    </>
                  )}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11.5px] text-faint">
              {slSteps.length > 1
                ? "Settled SL positions & your reason"
                : slSteps.length === 1
                  ? "Initial SL captured · drag on chart or add trail"
                  : "Log if you trail or move your stop to SL2"}
            </p>
          </div>
        </div>
        {!adding && (
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              setAdding(true);
            }}
            className="shrink-0 whitespace-nowrap rounded-full bg-ink/[0.06] px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-ink/[0.11] active:scale-95"
          >
            + {slSteps.length === 0 ? "Trail SL2" : `SL${slSteps.length + 1}`}
          </button>
        )}
      </div>

      {/* Initial -> Final compact summary strip when 2+ stops exist */}
      {slSteps.length >= 2 && trail.initialSl !== null && trail.finalSl !== null && (
        <div className="flex items-center justify-between gap-2 border-t border-line-soft bg-ink/[0.02] px-4 py-2 text-[11.5px]">
          <div className="flex items-center gap-1.5 min-w-0 font-medium tabular-nums text-muted">
            <span className="text-faint">{slSteps[0]!.label}</span>
            <span className="font-semibold text-ink">{trail.initialSl}</span>
            <span className="text-faint">→</span>
            <span className="text-faint">{slSteps[slSteps.length - 1]!.label}</span>
            <span className="font-semibold text-ink">{trail.finalSl}</span>
          </div>
          {trail.trailedPts !== null && (
            <span
              className={cn(
                "shrink-0 whitespace-nowrap font-semibold tabular-nums",
                trail.trailedPts >= 0 ? "text-profit" : "text-loss",
              )}
            >
              {trail.trailedPts >= 0 ? "+" : "−"}
              {fmtPts(Math.abs(trail.trailedPts))} pts net
            </span>
          )}
        </div>
      )}

      {/* Inline SL2/SL3 adder */}
      <AnimatePresence initial={false}>
        {adding && (
          <motion.div
            key="add-sl"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={FLOW_EXPAND}
            className="overflow-hidden border-t border-line-soft"
          >
            <div className="flex items-center gap-2 px-4 py-3">
              <span className="shrink-0 text-[12.5px] font-semibold text-gold">
                SL{slSteps.length === 0 ? 2 : slSteps.length + 1}
              </span>
              <input
                autoFocus
                inputMode="decimal"
                value={nextSlInput}
                onChange={(e) => setNextSlInput(e.target.value.replace(/[^\d.]/g, ""))}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    commitNewSl();
                  } else if (e.key === "Escape") {
                    setAdding(false);
                  }
                }}
                placeholder={currentStopPrice != null ? `New price (was ${currentStopPrice})` : "New SL price"}
                className="min-w-0 flex-1 rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold tabular-nums text-ink outline-none focus:border-gold/60"
              />
              <button
                type="button"
                onClick={commitNewSl}
                disabled={!nextSlInput.trim()}
                className="rounded-full bg-gold-strong px-3.5 py-2 text-[12.5px] font-semibold text-on-gold disabled:opacity-40"
              >
                Set
              </button>
              <button
                type="button"
                onClick={() => setAdding(false)}
                className="rounded-full px-2.5 py-2 text-[12.5px] font-medium text-muted hover:text-ink"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Recorded stop steps */}
      {slSteps.length > 0 && (
        <ul className="divide-y divide-line-soft border-t border-line-soft">
          {visibleSteps.map((s, idx) => {
            const pts = favorableMovePts(direction, s.fromPrice, s.toPrice);
            const opt = stopReasonOption(s.reasonKey);
            const isEditing = activePrompt?.id === s.id;
            const needsReason = s.fromPrice !== null && !opt && !s.note?.trim();
            const showExpandMiddleBtn = canCollapseMiddle && !showAllSteps && !middleHasActive && idx === 1;
            const timeStr = fmtAtTime(s.at);
            return (
              <li key={s.id} className="transition-colors hover:bg-ink/[0.015]">
                {showExpandMiddleBtn && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setShowAllSteps(true);
                    }}
                    className="flex w-full items-center justify-center gap-1.5 border-b border-line-soft bg-ink/[0.02] px-4 py-1.5 text-[11.5px] font-medium text-muted transition-colors hover:text-ink"
                  >
                    <span>Show {hiddenSlice.length} earlier {hiddenSlice.length === 1 ? "move" : "moves"}</span>
                  </button>
                )}
                <div className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setEditingId(isEditing ? null : s.id);
                    }}
                    className="w-full text-left"
                  >
                    {/* Line 1: SL badge + Price + Net pts | TV + Timestamp + Chevron */}
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={cn(
                            "inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-md px-1.5 text-[11px] font-semibold tracking-tight tabular-nums",
                            s.move === "widen"
                              ? "bg-loss/12 text-loss"
                              : s.move === "breakeven" || s.move === "trail"
                                ? "bg-profit/12 text-profit"
                                : s.move === "tighten"
                                  ? "bg-[#0a84ff]/12 text-[#0a84ff]"
                                  : "bg-ink/[0.07] text-ink",
                          )}
                        >
                          {s.label}
                        </span>
                        <span className="shrink-0 text-[15px] font-semibold tracking-[-0.015em] tabular-nums text-ink">
                          {s.toPrice}
                        </span>
                        {pts !== null && (
                          <span
                            className={cn(
                              "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums",
                              pts >= 0 ? "bg-profit/12 text-profit" : "bg-loss/12 text-loss",
                            )}
                          >
                            {pts >= 0 ? "+" : "−"}
                            {fmtPts(Math.abs(pts))} pts
                          </span>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {s.source === "tradingview" && (
                          <span className="whitespace-nowrap rounded-full bg-[#0a84ff]/12 px-1.5 py-0.5 text-[10px] font-semibold text-[#0a84ff]">
                            TV
                          </span>
                        )}
                        {timeStr && (
                          <span className="whitespace-nowrap text-[11px] font-medium text-faint tabular-nums">
                            {timeStr}
                          </span>
                        )}
                        <svg
                          viewBox="0 0 16 16"
                          className={cn("h-3.5 w-3.5 text-faint transition-transform duration-200", isEditing && "rotate-180 text-ink")}
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden
                        >
                          <path d="m4 6 4 4 4-4" />
                        </svg>
                      </div>
                    </div>

                    {/* Line 2: Clear status / user justification without cramped clipping */}
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span
                        className={cn(
                          "text-[12px] leading-[1.35]",
                          needsReason
                            ? "font-medium text-gold"
                            : s.note?.trim() || opt?.label
                              ? "text-ink/80"
                              : "text-faint",
                        )}
                      >
                        {s.note?.trim() || opt?.label || (needsReason ? "Add reason why you moved here" : stopMoveLabel(s.move))}
                      </span>
                      {s.fromPrice !== null && (
                        <span className="shrink-0 whitespace-nowrap text-[11px] font-medium text-faint tabular-nums">
                          from {s.fromPrice}
                        </span>
                      )}
                    </div>
                  </button>

                  {/* Interactive "Why did you move it here?" drawer */}
                  <AnimatePresence initial={false}>
                    {isEditing && (
                      <motion.div
                        key="why"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={FLOW_EXPAND}
                        className="overflow-hidden"
                      >
                        <div className="mt-3 space-y-2.5 rounded-2xl border border-line-soft bg-surface/80 p-3">
                          <p className="text-[12.5px] font-medium text-ink">
                            {s.fromPrice !== null
                              ? `Moved ${s.label} (${s.fromPrice} → ${s.toPrice}). Why did you adjust here?`
                              : `Why did you place ${s.label} at ${s.toPrice}?`}
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {STOP_REASON_OPTIONS.map((o) => (
                              <Chip
                                key={o.key}
                                selected={s.reasonKey === o.key}
                                tone={o.tone === "good" ? "profit" : "gold"}
                                onClick={() => setReason(s.id, o.key)}
                              >
                                {o.label}
                              </Chip>
                            ))}
                          </div>
                          <TextBox
                            value={s.note ?? ""}
                            maxLength={140}
                            onChange={(e) => setNote(s.id, e.target.value)}
                            placeholder="Optional note — e.g. Trailed behind 1m displacement low"
                          />
                          {(s.reasonKey || s.note?.trim()) && (
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="inline-flex items-center gap-1 rounded-full bg-gold/12 px-2.5 py-1 text-[11.5px] font-semibold text-gold transition-colors hover:bg-gold/20"
                              >
                                <IconCheck className="h-3 w-3" /> Done
                              </button>
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Screen recording control + attached video previews for Plan & Record.
 * Uses the TradingView extension recorder when embedded, or native getDisplayMedia on the web app.
 */
export function VideoRecorderPanel({
  videos,
  onRemove,
  embedded,
  recording,
  elapsedSec,
  onToggleRecord,
  videoUrls,
}: {
  videos: VideoUploadItem[];
  onRemove: (id: string) => void;
  embedded: boolean;
  recording: boolean;
  elapsedSec: number;
  onToggleRecord: () => void;
  videoUrls: Record<string, string | null>;
}) {
  const fmt = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  return (
    <div className="space-y-3">
      <button
        type="button"
        onClick={() => {
          haptic.selection();
          onToggleRecord();
        }}
        className={cn(
          "flex w-full items-center justify-between gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all active:scale-[0.99]",
          recording
            ? "border-loss/45 bg-loss/[0.09]"
            : "border-line bg-raised hover:border-line-strong",
        )}
      >
        <span className="flex items-center gap-2.5">
          <IconTile tile={recording ? "bg-loss" : "bg-[#ff375f]"} className="h-7 w-7 rounded-[8px]">
            <GlyphFilm />
          </IconTile>
          <span>
            <span className="block text-[13px] font-semibold text-ink">
              {recording ? `Recording screen · ${fmt} · ${nyHhmmss()} NY` : "Record trade screen"}
            </span>
            <span className="block text-[11px] text-muted">
              {recording
                ? "New York time synced · Click to stop & attach"
                : embedded
                  ? "Captures TradingView in NY time & auto-plays in Journal"
                  : "Record your screen in NY time & auto-play inside this trade"}
            </span>
          </span>
        </span>
        {recording ? (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-loss px-2.5 py-1 text-[11px] font-semibold text-white">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
            Stop
          </span>
        ) : (
          <kbd className="shrink-0 rounded-md border border-line-strong bg-surface/80 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">
            ⌥⇧R
          </kbd>
        )}
      </button>

      <AnimatePresence initial={false}>
        {videos.length > 0 && (
          <motion.ul
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={FLOW_FADE}
            className="space-y-2"
          >
            {videos.map((v) => {
              const url = videoUrls[v.meta.id];
              return (
                <li
                  key={v.meta.id}
                  className="flex items-center gap-3 overflow-hidden rounded-2xl border border-line bg-raised p-2.5"
                >
                  <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-xl bg-black/80">
                    {url ? (
                      <video src={url} muted playsInline preload="metadata" className="h-full w-full object-cover" />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-white/60">
                        <Sym name="play" className="h-4 w-4" />
                      </div>
                    )}
                    {v.meta.durationSec != null && (
                      <span className="absolute bottom-1 right-1 rounded-full bg-black/65 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white">
                        {formatVideoDuration(v.meta.durationSec)}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-semibold text-ink">{v.meta.name}</p>
                    <p className="mt-0.5 text-[11.5px] text-muted">
                      {formatVideoDuration(v.meta.durationSec)} · {bytesToSize(v.meta.size)}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${v.meta.name}`}
                    onClick={() => onRemove(v.meta.id)}
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink"
                  >
                    <Sym name="xmark" className="h-3.5 w-3.5" />
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Read-only Apple inset timeline for Stop Loss trail in Journal EntryDetailModal. */
export function StopTrailSummary({
  adjustments,
  direction,
  entryPrice,
}: {
  adjustments: StopAdjustment[];
  direction: TradeDirection | null;
  entryPrice: number | null;
}) {
  const slSteps = adjustments.filter((a) => a.kind === "sl");
  if (slSteps.length === 0) return null;
  const trail = summarizeStopTrail(adjustments, direction, entryPrice);

  return (
    <section aria-label="Stop loss trail" className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[13px] font-medium text-muted">Stop trail</h3>
        {trail.trailedPts !== null && (
          <span className={cn("text-[12.5px] font-semibold tabular-nums", trail.trailedPts >= 0 ? "text-profit" : "text-loss")}>
            {trail.trailedPts >= 0 ? "+" : "−"}
            {fmtPts(Math.abs(trail.trailedPts))} pts trailed
          </span>
        )}
      </div>
      <div className="overflow-hidden rounded-[18px] bg-ink/[0.035] divide-y divide-ink/[0.06]">
        {slSteps.map((s) => {
          const pts = favorableMovePts(direction, s.fromPrice, s.toPrice);
          const opt = stopReasonOption(s.reasonKey);
          return (
            <div key={s.id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="rounded-md bg-ink/[0.07] px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink">
                    {s.label}
                  </span>
                  <span className="num text-[15px] font-semibold text-ink">{s.toPrice}</span>
                </div>
                {pts !== null && (
                  <span className={cn("num text-[13px] font-medium", pts >= 0 ? "text-profit" : "text-loss")}>
                    {pts >= 0 ? "+" : "−"}
                    {fmtPts(Math.abs(pts))} pts
                  </span>
                )}
              </div>
              {(opt || s.note?.trim()) && (
                <p className="mt-1 text-[13px] leading-snug text-muted">
                  {opt ? <span className="font-medium text-ink">{opt.label}</span> : null}
                  {opt && s.note?.trim() ? " · " : null}
                  {s.note?.trim() || null}
                </p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

const EXIT_REASON_OPTIONS: { key: NonNullable<JournalEntry["exitReason"]>; label: string }[] = [
  { key: "tp", label: "Hit TP" },
  { key: "trailed-sl", label: "Trailed SL" },
  { key: "sl", label: "Stop Loss" },
  { key: "breakeven", label: "Breakeven" },
  { key: "manual", label: "Manual close" },
];

/**
 * Interactive card in Plan & Record linking Peak Profit Achieved -> Where You Closed (TP / Trailed SL / Manual).
 */
export function PeakProfitLinkCard({
  maxProfit,
  onMaxProfitChange,
  maxProfitPrice,
  onMaxProfitPriceChange,
  maxLoss,
  onMaxLossChange,
  maxLossPrice,
  onMaxLossPriceChange,
  closedPnl,
  exitPrice,
  exitReason,
  onExitReasonChange,
  exitLinkedStopId,
  onExitLinkedStopIdChange,
  profitLeftReasonKey,
  onProfitLeftReasonKeyChange,
  profitLeftReason,
  onProfitLeftReasonChange,
  stopAdjustments,
  sym,
}: {
  maxProfit: string;
  onMaxProfitChange: (v: string) => void;
  maxProfitPrice: string;
  onMaxProfitPriceChange: (v: string) => void;
  maxLoss: string;
  onMaxLossChange: (v: string) => void;
  maxLossPrice: string;
  onMaxLossPriceChange: (v: string) => void;
  closedPnl: number | null;
  exitPrice: number | null;
  exitReason: JournalEntry["exitReason"];
  onExitReasonChange: (v: JournalEntry["exitReason"]) => void;
  exitLinkedStopId: string | null;
  onExitLinkedStopIdChange: (id: string | null) => void;
  profitLeftReasonKey?: ProfitLeftReason | null;
  onProfitLeftReasonKeyChange?: (v: ProfitLeftReason | null) => void;
  profitLeftReason?: string;
  onProfitLeftReasonChange?: (v: string) => void;
  stopAdjustments: StopAdjustment[];
  sym: string;
}) {
  const maxP = maxProfit.trim() === "" ? null : Number(maxProfit);
  const capture = computePeakCapture(maxP, closedPnl);
  const slSteps = stopAdjustments.filter((a) => a.kind === "sl");
  const showProfitLeftPrompt = Boolean((capture && capture.gaveBack > 0) || profitLeftReasonKey || profitLeftReason?.trim());

  return (
    <div className="overflow-hidden rounded-[22px] border border-line bg-raised shadow-panel">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconTile tile="bg-profit" className="h-7 w-7 rounded-[8px]">
            <Sym name="arrowUpRight" className="h-[15px] w-[15px]" strokeWidth={2.2} />
          </IconTile>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
              Peak profit, drawdown &amp; exit
            </p>
            <p className="text-[11.5px] text-faint">
              {capture && capture.gaveBack > 0
                ? `Left ${formatSignedMoney(capture.gaveBack)} on table`
                : "Maximum favorable profit, adverse loss & exit"}
            </p>
          </div>
        </div>
        {capture?.capturePct != null && (
          <span
            className={cn(
              "shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold tabular-nums",
              capture.capturePct >= 75
                ? "bg-profit/12 text-profit"
                : capture.capturePct >= 40
                  ? "bg-gold/15 text-gold"
                  : "bg-loss/12 text-loss",
            )}
          >
            {capture.capturePct}% kept
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3 border-t border-line-soft px-4 py-3">
        <label className="block">
          <span className="text-[11.5px] font-medium text-muted">Maximum favorable profit ({sym})</span>
          <input
            inputMode="decimal"
            value={maxProfit}
            onChange={(e) => onMaxProfitChange(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="0.00"
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold tabular-nums text-profit outline-none focus:border-gold/60"
          />
        </label>
        <label className="block">
          <span className="text-[11.5px] font-medium text-muted">Peak price</span>
          <input
            inputMode="decimal"
            value={maxProfitPrice}
            onChange={(e) => onMaxProfitPriceChange(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="Optional"
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold tabular-nums text-ink outline-none focus:border-gold/60"
          />
        </label>
        <label className="block">
          <span className="text-[11.5px] font-medium text-muted">Maximum adverse loss ({sym})</span>
          <input
            inputMode="decimal"
            value={maxLoss}
            onChange={(e) => onMaxLossChange(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="0.00"
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold tabular-nums text-loss outline-none focus:border-gold/60"
          />
        </label>
        <label className="block">
          <span className="text-[11.5px] font-medium text-muted">Worst price</span>
          <input
            inputMode="decimal"
            value={maxLossPrice}
            onChange={(e) => onMaxLossPriceChange(e.target.value.replace(/[^\d.]/g, ""))}
            placeholder="Optional"
            className="mt-1 w-full rounded-xl border border-line bg-surface px-3 py-2 text-[14px] font-semibold tabular-nums text-ink outline-none focus:border-gold/60"
          />
        </label>
      </div>

      <div className="space-y-2.5 border-t border-line-soft px-4 py-3">
        <p className="text-[12px] font-medium text-muted">
          Where did you close?{exitPrice != null ? ` (${exitPrice})` : ""}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {EXIT_REASON_OPTIONS.map((o) => (
            <Chip
              key={o.key}
              selected={exitReason === o.key}
              tone={o.key === "tp" || o.key === "trailed-sl" ? "profit" : "gold"}
              onClick={() => {
                haptic.selection();
                const next = exitReason === o.key ? null : o.key;
                onExitReasonChange(next);
                if (next !== "trailed-sl" && next !== "sl") onExitLinkedStopIdChange(null);
                else if (slSteps.length > 0 && !exitLinkedStopId) {
                  onExitLinkedStopIdChange(slSteps[slSteps.length - 1]!.id);
                }
              }}
            >
              {o.label}
            </Chip>
          ))}
        </div>

        {(exitReason === "trailed-sl" || exitReason === "sl") && slSteps.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            <span className="text-[11.5px] text-faint">Linked stop:</span>
            {slSteps.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  haptic.selection();
                  onExitLinkedStopIdChange(exitLinkedStopId === s.id ? null : s.id);
                }}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[11.5px] font-semibold tabular-nums transition-colors",
                  exitLinkedStopId === s.id
                    ? "bg-gold-strong text-on-gold"
                    : "bg-ink/[0.06] text-muted hover:text-ink",
                )}
              >
                {s.label} ({s.toPrice})
              </button>
            ))}
          </div>
        )}
      </div>

      {showProfitLeftPrompt && onProfitLeftReasonKeyChange && onProfitLeftReasonChange && (
        <div className="space-y-2.5 border-t border-line-soft px-4 py-3">
          <p className="text-[12px] font-medium text-muted">
            {capture && capture.gaveBack > 0
              ? `Why was ${formatSignedMoney(capture.gaveBack)} left on the table?`
              : "Why did you exit here?"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {PROFIT_LEFT_REASON_OPTIONS.map((o) => (
              <Chip
                key={o.key}
                selected={profitLeftReasonKey === o.key}
                tone={o.tone === "good" ? "profit" : "gold"}
                onClick={() => {
                  haptic.selection();
                  onProfitLeftReasonKeyChange(profitLeftReasonKey === o.key ? null : o.key);
                }}
              >
                {o.label}
              </Chip>
            ))}
          </div>
          <TextBox
            value={profitLeftReason ?? ""}
            maxLength={180}
            onChange={(e) => onProfitLeftReasonChange(e.target.value)}
            placeholder="Optional note — e.g. Trailed under 1m swing before news spike"
          />
        </div>
      )}
    </div>
  );
}

/** Read-only Apple inset card in Journal showing Peak Profit Achieved, Max Loss, Left on Table -> Closed At link. */
export function PeakProfitSummary({ entry }: { entry: JournalEntry }) {
  const capture = computePeakCapture(entry.maxProfit, entry.pnl);
  const hasMaxLoss = entry.maxLoss != null && entry.maxLoss > 0;
  const leftOpt = profitLeftReasonOption(entry.profitLeftReasonKey);
  const leftNote = entry.profitLeftReason?.trim() || "";
  if (!capture && !hasMaxLoss && !entry.exitReason && !leftOpt && !leftNote) return null;

  const exitMap: Record<NonNullable<JournalEntry["exitReason"]>, string> = {
    tp: "Closed at TP",
    "trailed-sl": "Closed on trailed SL",
    sl: "Stopped out",
    breakeven: "Closed at breakeven",
    manual: "Manual close",
  };
  const linkedStop = entry.exitLinkedStopId
    ? entry.stopAdjustments?.find((s) => s.id === entry.exitLinkedStopId)
    : null;

  return (
    <section aria-label="Excursion and exit" className="space-y-2.5">
      <div className="flex items-center justify-between px-1">
        <h3 className="text-[13px] font-medium text-muted">Excursion &amp; exit</h3>
        {capture?.capturePct != null && (
          <span
            className={cn(
              "text-[12.5px] font-semibold tabular-nums",
              capture.capturePct >= 75 ? "text-profit" : capture.capturePct >= 40 ? "text-gold" : "text-loss",
            )}
          >
            {capture.capturePct}% captured
          </span>
        )}
      </div>
      <div className="overflow-hidden rounded-[18px] bg-ink/[0.035] p-4 space-y-3">
        {(capture || hasMaxLoss) && (
          <div className="grid grid-cols-2 gap-4">
            {capture && (
              <div>
                <p className="text-[12px] text-faint">Maximum favorable profit</p>
                <p className="num mt-0.5 text-[15.5px] font-semibold text-profit">
                  {formatSignedMoney(capture.maxProfit)}
                  {entry.maxProfitPrice != null && (
                    <span className="ml-1.5 text-[12px] font-medium text-muted">@ {entry.maxProfitPrice}</span>
                  )}
                </p>
              </div>
            )}
            {hasMaxLoss && (
              <div>
                <p className="text-[12px] text-faint">Maximum adverse loss</p>
                <p className="num mt-0.5 text-[15.5px] font-semibold text-loss">
                  {formatSignedMoney(-Math.abs(entry.maxLoss!))}
                  {entry.maxLossPrice != null && (
                    <span className="ml-1.5 text-[12px] font-medium text-muted">@ {entry.maxLossPrice}</span>
                  )}
                </p>
              </div>
            )}
            {capture && capture.gaveBack > 0 && (
              <div>
                <p className="text-[12px] text-faint">Left on table</p>
                <p className="num mt-0.5 text-[15.5px] font-semibold text-gold">
                  {formatSignedMoney(capture.gaveBack)}
                </p>
              </div>
            )}
            <div>
              <p className="text-[12px] text-faint">Closed at</p>
              <p className={cn("num mt-0.5 text-[15.5px] font-semibold", entry.pnl >= 0 ? "text-ink" : "text-loss")}>
                {formatSignedMoney(entry.pnl)}
                {entry.exitPrice != null && (
                  <span className="ml-1.5 text-[12px] font-medium text-muted">@ {entry.exitPrice}</span>
                )}
              </p>
            </div>
          </div>
        )}
        {capture && (
          <div className="h-1.5 overflow-hidden rounded-full bg-ink/[0.08]">
            <div
              className={cn(
                "h-full rounded-full transition-all",
                (capture.capturePct ?? 0) >= 75 ? "bg-profit" : (capture.capturePct ?? 0) >= 40 ? "bg-gold-strong" : "bg-loss",
              )}
              style={{ width: `${capture.capturePct ?? 0}%` }}
            />
          </div>
        )}
        {(entry.exitReason || linkedStop || leftOpt || leftNote) && (
          <div className="space-y-1 text-[13px] text-muted">
            {(entry.exitReason || linkedStop) && (
              <p>
                {entry.exitReason ? <span className="font-medium text-ink">{exitMap[entry.exitReason]}</span> : null}
                {linkedStop ? ` · Linked to ${linkedStop.label} (${linkedStop.toPrice})` : null}
              </p>
            )}
            {(leftOpt || leftNote) && (
              <p>
                {leftOpt ? <span className="font-medium text-gold">{leftOpt.label}</span> : null}
                {leftOpt && leftNote ? " · " : null}
                {leftNote || null}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
