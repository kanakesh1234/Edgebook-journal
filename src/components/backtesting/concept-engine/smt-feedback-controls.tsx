"use client";

import { useState } from "react";
import {
  smtTimeframeLabel,
  type SmtFeedbackReason,
  type SmtFeedbackSentiment,
  type SmtFeedbackSource,
} from "@/lib/concept-engine/smt-feedback";
import type { ConceptTimeframe } from "@/lib/concept-engine/types";

export interface SmtFeedbackSubmitPayload {
  sentiment: SmtFeedbackSentiment;
  conceptId: string;
  timeframe: ConceptTimeframe;
  pairKey: string;
  replayTime: number;
  source: SmtFeedbackSource;
  reasons: SmtFeedbackReason[];
  recencyScore?: number;
  proximityScore?: number;
}

interface Props {
  conceptId: string;
  timeframe: ConceptTimeframe;
  pairKey: string;
  replayTime: number;
  source: SmtFeedbackSource;
  recencyScore?: number;
  proximityScore?: number;
  emphasis?: "encouraged" | "discouraged" | "neutral";
  compact?: boolean;
  onSubmit: (payload: SmtFeedbackSubmitPayload) => void;
}

export default function SmtFeedbackControls({
  conceptId,
  timeframe,
  pairKey,
  replayTime,
  source,
  recencyScore,
  proximityScore,
  emphasis = "neutral",
  compact = false,
  onSubmit,
}: Props) {
  const [selectedReasons, setSelectedReasons] = useState<SmtFeedbackReason[]>(["timeframe"]);
  const [justSubmitted, setJustSubmitted] = useState<SmtFeedbackSentiment | null>(null);

  const toggleReason = (reason: SmtFeedbackReason) => {
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason],
    );
  };

  const handleVote = (sentiment: SmtFeedbackSentiment) => {
    onSubmit({
      sentiment,
      conceptId,
      timeframe,
      pairKey,
      replayTime,
      source,
      reasons: selectedReasons,
      recencyScore,
      proximityScore,
    });
    setJustSubmitted(sentiment);
  };

  const tfText = `${smtTimeframeLabel(timeframe)} SMT`;

  return (
    <div
      data-testid={`smt-feedback-controls-${source}`}
      className={`rounded-xl border border-white/10 bg-white/[0.03] ${
        compact ? "px-2 py-1.5" : "px-2.5 py-2"
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          {source === "smt_reaction" ? "SMT Reaction Emphasis" : "SMT Display Emphasis"}
        </span>
        {emphasis === "encouraged" && (
          <span
            data-testid="smt-encouraged-badge"
            className="rounded-full border border-amber-400/40 bg-amber-400/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200"
          >
            Encouraged by you
          </span>
        )}
        {emphasis === "discouraged" && (
          <span
            data-testid="smt-discouraged-badge"
            className="rounded-full border border-slate-500/35 bg-slate-500/15 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-300"
          >
            Shown lower
          </span>
        )}
      </div>

      {/* Optional one-tap reason chips (timeframe, instrument pair) */}
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          data-testid={`smt-reason-tf-${source}`}
          aria-pressed={selectedReasons.includes("timeframe")}
          onClick={() => toggleReason("timeframe")}
          style={{
            border: selectedReasons.includes("timeframe")
              ? "1px solid rgba(56,189,248,0.55)"
              : "1px solid rgba(255,255,255,0.16)",
            background: selectedReasons.includes("timeframe")
              ? "rgba(14,165,233,0.20)"
              : "rgba(255,255,255,0.05)",
          }}
          className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
            selectedReasons.includes("timeframe")
              ? "text-sky-200"
              : "text-slate-300 hover:text-white"
          }`}
        >
          {tfText}
        </button>
        {pairKey && (
          <button
            type="button"
            data-testid={`smt-reason-pair-${source}`}
            aria-pressed={selectedReasons.includes("pair")}
            onClick={() => toggleReason("pair")}
            style={{
              border: selectedReasons.includes("pair")
                ? "1px solid rgba(56,189,248,0.55)"
                : "1px solid rgba(255,255,255,0.16)",
              background: selectedReasons.includes("pair")
                ? "rgba(14,165,233,0.20)"
                : "rgba(255,255,255,0.05)",
            }}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition ${
              selectedReasons.includes("pair")
                ? "text-sky-200"
                : "text-slate-300 hover:text-white"
            }`}
          >
            {pairKey}
          </button>
        )}
      </div>

      {/* More like this / Less like this buttons */}
      <div className="mt-1.5 grid grid-cols-2 gap-1.5">
        <button
          type="button"
          data-testid={`smt-more-btn-${source}`}
          onClick={() => handleVote("more")}
          className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition ${
            compact ? "min-h-[30px]" : "min-h-[34px]"
          } ${
            justSubmitted === "more" || emphasis === "encouraged"
              ? "border-amber-400/50 bg-amber-400/20 text-amber-200"
              : "border-emerald-400/30 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22"
          }`}
        >
          <span>More like this</span>
        </button>
        <button
          type="button"
          data-testid={`smt-less-btn-${source}`}
          onClick={() => handleVote("less")}
          className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition ${
            compact ? "min-h-[30px]" : "min-h-[34px]"
          } ${
            justSubmitted === "less" || emphasis === "discouraged"
              ? "border-rose-400/50 bg-rose-500/20 text-rose-200"
              : "border-white/12 bg-white/[0.05] text-slate-200 hover:bg-white/[0.10]"
          }`}
        >
          <span>Less like this</span>
        </button>
      </div>
    </div>
  );
}
