"use client";

import {
  summarizeSmtFeedbackProfile,
  type SmtFeedbackProfile,
} from "@/lib/concept-engine/smt-feedback";

interface Props {
  profile: SmtFeedbackProfile | null | undefined;
  onReset: () => void;
  compact?: boolean;
}

export default function SmtFeedbackStrip({
  profile,
  onReset,
  compact = false,
}: Props) {
  const { summaryText } = summarizeSmtFeedbackProfile(profile);
  if (!summaryText) return null;

  return (
    <div
      role="status"
      data-testid="smt-feedback-strip"
      className={`flex items-center justify-between gap-2 rounded-full border border-amber-400/35 bg-[#121622]/92 text-amber-100 shadow-[0_8px_24px_rgba(0,0,0,0.45)] backdrop-blur-xl ${
        compact ? "max-w-[calc(100vw-20px)] px-2.5 py-1 text-[10.5px]" : "max-w-[460px] px-3 py-1 text-[11px]"
      }`}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
        <span data-testid="smt-feedback-strip-text" className="truncate font-medium">
          {summaryText}
        </span>
      </div>
      <button
        type="button"
        data-testid="smt-feedback-reset-btn"
        onClick={onReset}
        className="shrink-0 rounded-full border border-white/15 bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white transition hover:bg-white/20"
      >
        Reset
      </button>
    </div>
  );
}
