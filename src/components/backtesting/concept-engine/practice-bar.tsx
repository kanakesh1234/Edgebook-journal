"use client";

interface Props {
  revealed: boolean;
  onToggleReveal: () => void;
}

export default function PracticeBar({ revealed, onToggleReveal }: Props) {
  return (
    <div
      className="pointer-events-auto absolute right-[82px] top-[74px] sm:right-[86px] sm:top-9 z-10 flex items-center gap-2 rounded-full border border-white/15 bg-[#0f131c]/90 px-3 py-1.5 text-[11.5px] text-slate-100 shadow-[0_10px_30px_rgba(0,0,0,0.45)] backdrop-blur-xl"
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
      <span className="hidden sm:inline text-slate-200">
        {revealed ? "Practice · Comparing with ICT concepts" : "Practice Mode · Mark your idea first"}
      </span>
      <span className="sm:hidden text-slate-200">
        {revealed ? "Revealed" : "Practice"}
      </span>
      <button
        type="button"
        onClick={onToggleReveal}
        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
          revealed
            ? "border border-white/15 bg-white/10 text-slate-200 hover:bg-white/15"
            : "border border-amber-400/40 bg-amber-400/20 text-amber-200 hover:bg-amber-400/30"
        }`}
      >
        <span>{revealed ? "Hide Concepts" : "Reveal & Compare"}</span>
      </button>
    </div>
  );
}
