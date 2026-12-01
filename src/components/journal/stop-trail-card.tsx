"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import type { EntryVideo, StopAdjustment, StopAdjustmentReason, TradeDirection } from "@/lib/types";
import {
  STOP_REASON_OPTIONS,
  favorableMovePts,
  recordPriceAdjustment,
  stopMoveLabel,
  stopReasonOption,
  summarizeStopTrail,
} from "@/lib/stop-trail";
import { formatVideoDuration } from "@/lib/videos";
import { bytesToSize } from "@/lib/format";
import { haptic } from "@/lib/haptics";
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

  const slSteps = adjustments.filter((a) => a.kind === "sl");
  const trail = summarizeStopTrail(adjustments, direction, entryPrice);
  const activePrompt =
    slSteps.find((s) => s.id === editingId) ??
    [...slSteps].reverse().find((s, idx) => idx === 0 && s.fromPrice !== null && !s.reasonKey);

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
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <IconTile tile="bg-[#5e5ce6]" className="h-7 w-7 rounded-[8px]">
            <GlyphTrail />
          </IconTile>
          <div className="min-w-0">
            <p className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
              Stop trail
              {trail.movedCount > 0 && (
                <span className="ml-2 text-[12px] font-medium text-muted tabular-nums">
                  {trail.slSteps.length} stops
                  {trail.trailedPts !== null && (
                    <span className={cn("ml-1.5", trail.trailedPts >= 0 ? "text-profit" : "text-loss")}>
                      ({trail.trailedPts >= 0 ? "+" : "−"}
                      {fmtPts(Math.abs(trail.trailedPts))} pts)
                    </span>
                  )}
                </span>
              )}
            </p>
            <p className="text-[11.5px] text-faint">
              {slSteps.length > 0
                ? "Track SL1 → SL2 moves & why you adjusted"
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
            className="shrink-0 rounded-full bg-ink/[0.06] px-3 py-1.5 text-[12px] font-semibold text-ink transition-colors hover:bg-ink/[0.11] active:scale-95"
          >
            + {slSteps.length === 0 ? "Trail SL2" : `SL${slSteps.length + 1}`}
          </button>
        )}
      </div>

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
          {slSteps.map((s) => {
            const pts = favorableMovePts(direction, s.fromPrice, s.toPrice);
            const opt = stopReasonOption(s.reasonKey);
            const isEditing = activePrompt?.id === s.id;
            return (
              <li key={s.id} className="px-4 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    setEditingId(isEditing ? null : s.id);
                  }}
                  className="flex w-full items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={cn(
                        "inline-flex h-5 items-center rounded-md px-1.5 text-[11px] font-semibold tabular-nums",
                        s.move === "widen"
                          ? "bg-loss/12 text-loss"
                          : s.move === "breakeven" || s.move === "trail"
                            ? "bg-profit/12 text-profit"
                            : "bg-ink/[0.07] text-ink",
                      )}
                    >
                      {s.label}
                    </span>
                    <span className="text-[14px] font-semibold tabular-nums text-ink">{s.toPrice}</span>
                    {pts !== null && (
                      <span className={cn("text-[12px] font-medium tabular-nums", pts >= 0 ? "text-profit" : "text-loss")}>
                        {pts >= 0 ? "+" : "−"}
                        {fmtPts(Math.abs(pts))} pts
                      </span>
                    )}
                    {s.source === "tradingview" && (
                      <span className="rounded-full bg-[#0a84ff]/12 px-1.5 py-0.5 text-[10px] font-medium text-[#0a84ff]">
                        TV
                      </span>
                    )}
                  </div>
                  <span className="truncate text-[12px] text-muted">
                    {s.note?.trim() || opt?.label || (s.fromPrice !== null ? "Tap to explain why" : stopMoveLabel(s.move))}
                  </span>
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
                      <div className="mt-3 space-y-2.5 rounded-2xl bg-ink/[0.03] p-3">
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
                        {s.reasonKey && (
                          <div className="flex justify-end">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="inline-flex items-center gap-1 text-[12px] font-semibold text-gold hover:underline"
                            >
                              <IconCheck className="h-3 w-3" /> Done
                            </button>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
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
              {recording ? `Recording screen · ${fmt}` : "Record trade screen"}
            </span>
            <span className="block text-[11px] text-muted">
              {recording
                ? "Click to stop and tag recording to this trade"
                : embedded
                  ? "Captures TradingView & auto-plays in your Journal"
                  : "Record your screen & auto-play it inside this trade"}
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
