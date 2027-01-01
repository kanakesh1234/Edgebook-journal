"use client";

import { useEffect } from "react";
import { getConceptLesson } from "@/lib/concept-engine/mentor-knowledge";
import {
  canonicalPairKey,
  computeSmtDisplayRank,
  type SmtFeedbackProfile,
} from "@/lib/concept-engine/smt-feedback";
import type { ConceptObject, ReactionEvent } from "@/lib/concept-engine/types";
import SmtFeedbackControls, { type SmtFeedbackSubmitPayload } from "./smt-feedback-controls";

interface Props {
  concept: ConceptObject;
  reactions: readonly ReactionEvent[];
  pastExampleCount: number;
  onShowAnotherExample: () => void;
  onClose: () => void;
  /** Desktop renders as a corner popover; phone remote renders as a touch-friendly bottom sheet. */
  presentation?: "popover" | "sheet";
  smtFeedbackProfile?: SmtFeedbackProfile | null;
  replayTime?: number;
  onSmtFeedback?: (payload: SmtFeedbackSubmitPayload) => void;
}

const etTimeFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatEt(sec: number): string {
  return `${etTimeFmt.format(new Date(sec * 1000))} NY`;
}

export default function ConceptLearnPopover({
  concept,
  reactions,
  pastExampleCount,
  onShowAnotherExample,
  onClose,
  presentation = "popover",
  smtFeedbackProfile = null,
  replayTime,
  onSmtFeedback,
}: Props) {
  const lesson = getConceptLesson(concept);
  const isSmt = concept.type === "smt_divergence";
  const smtPairKey = isSmt ? canonicalPairKey(concept.symbol, concept.correlatedSymbol) : "";
  const smtRank = isSmt
    ? computeSmtDisplayRank(concept, smtFeedbackProfile)
    : null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  const dirBadge =
    concept.direction === "bullish"
      ? { text: "Bullish", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" }
      : concept.direction === "bearish"
        ? { text: "Bearish", cls: "bg-rose-500/15 text-rose-400 border-rose-500/30" }
        : { text: "Neutral", cls: "bg-slate-500/15 text-slate-300 border-slate-500/30" };

  const containerClass =
    presentation === "sheet"
      ? "max-h-[82dvh] w-full overflow-y-auto overscroll-contain rounded-t-3xl rounded-b-2xl border border-white/15 bg-[#0f131c]/96 px-4 pb-4 pt-2.5 text-[#F8FAFC] shadow-[0_-12px_48px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
      : "absolute right-3 top-3 z-40 max-h-[calc(100dvh-116px)] w-[min(320px,calc(100%-24px))] overflow-y-auto overscroll-contain rounded-2xl border border-white/15 bg-[#0f131c]/94 p-3.5 text-[#F8FAFC] shadow-[0_18px_50px_rgba(0,0,0,0.55)] backdrop-blur-xl";

  return (
    <div
      role="dialog"
      aria-label={`Learn: ${lesson.title}`}
      data-testid="concept-learn-dialog"
      className={containerClass}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {presentation === "sheet" && (
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-white/25" aria-hidden="true" />
      )}
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/30 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300">
              {concept.label}
            </span>
            <span className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${dirBadge.cls}`}>
              {dirBadge.text}
            </span>
            <span className="rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
              {concept.timeframe.toUpperCase()}
            </span>
            {smtRank?.emphasis === "encouraged" && (
              <span className="rounded-md border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                Encouraged by you
              </span>
            )}
          </div>
          <h3 className="mt-1.5 text-[13px] font-semibold leading-snug text-white">
            {lesson.title}
          </h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close concept lesson"
          className={`flex shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-white/10 hover:text-white ${
            presentation === "sheet" ? "h-10 w-10" : "h-9 w-9 sm:h-7 sm:w-7"
          }`}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M18 6 6 18" /><path d="m6 6 12 12" />
          </svg>
        </button>
      </div>

      {/* Mentor explanation */}
      <p className="mt-2 text-[12px] leading-relaxed text-slate-200">{lesson.summary}</p>
      <p className="mt-1.5 text-[11.5px] leading-relaxed text-slate-400">{lesson.howToRead}</p>

      {/* Mentor reference pill */}
      <div className="mt-2.5 flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-[11px] text-amber-200/90">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-amber-400">
          <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" /><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
        </svg>
        <span className="truncate">{lesson.lectureRef}</span>
      </div>

      {/* Specific instance context */}
      <div className="mt-2.5 rounded-lg border border-white/8 bg-black/25 px-2.5 py-2 text-[11px] text-slate-300">
        <div className="flex items-center justify-between font-mono text-[10.5px] text-slate-400">
          <span>
            {concept.low === concept.high
              ? `Level ${concept.high.toFixed(2)}`
              : `${concept.low.toFixed(2)} – ${concept.high.toFixed(2)}`}
          </span>
          {concept.midpoint !== undefined && (
            <span className="text-amber-300/90">50% {concept.midpoint.toFixed(2)}</span>
          )}
        </div>
        <div className="mt-1 text-[11px] leading-snug text-slate-300">{concept.reason}</div>
      </div>

      {/* Per-session SMT display emphasis feedback (never alters detection/grading) */}
      {isSmt && onSmtFeedback && (
        <div className="mt-2.5">
          <SmtFeedbackControls
            conceptId={concept.id}
            timeframe={concept.timeframe}
            pairKey={smtPairKey}
            replayTime={replayTime ?? concept.endTime ?? concept.startTime}
            source="smt_line"
            recencyScore={concept.smtMeta?.recencyScore}
            proximityScore={concept.smtMeta?.proximityScore}
            emphasis={smtRank?.emphasis ?? "neutral"}
            compact={presentation === "sheet"}
            onSubmit={onSmtFeedback}
          />
        </div>
      )}

      {/* Logged reactions (strictly past/current) */}
      {reactions.length > 0 && (
        <div className="mt-2.5 space-y-1">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300/80">
            Observed Reactions
          </div>
          {reactions.slice(0, 2).map((r) => (
            <div
              key={r.id}
              className="rounded-lg border border-amber-400/20 bg-amber-400/[0.06] px-2.5 py-1.5 text-[11px] text-slate-100"
            >
              <div>{r.headline}</div>
              <div className="mt-0.5 font-mono text-[10px] text-slate-400">{formatEt(r.time)}</div>
              {r.kind === "smt_confirm" && onSmtFeedback && (
                <div className="mt-1.5">
                  <SmtFeedbackControls
                    conceptId={r.conceptId}
                    timeframe={concept.timeframe}
                    pairKey={smtPairKey}
                    replayTime={replayTime ?? r.time}
                    source="smt_reaction"
                    recencyScore={concept.smtMeta?.recencyScore}
                    proximityScore={concept.smtMeta?.proximityScore}
                    emphasis={smtRank?.emphasis ?? "neutral"}
                    compact
                    onSubmit={onSmtFeedback}
                  />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Show me another example */}
      <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/10 pt-2.5">
        <button
          type="button"
          disabled={pastExampleCount === 0}
          onClick={onShowAnotherExample}
          className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400/35 bg-amber-400/15 px-3 py-2 text-[12px] font-medium text-amber-200 transition hover:bg-amber-400/25 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500 sm:min-h-0 sm:py-1.5 sm:text-[11.5px]"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" />
          </svg>
          <span>
            {pastExampleCount > 0
              ? `Show me another example (${pastExampleCount})`
              : "No earlier example in history"}
          </span>
        </button>
      </div>
    </div>
  );
}
