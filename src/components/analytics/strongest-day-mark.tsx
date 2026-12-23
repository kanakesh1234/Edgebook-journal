"use client";

import { cn } from "@/lib/utils";

/** Compact Gold 4-point sparkle + frosted hover pill marking a trader's strongest weekday. */
export function StrongestDayMark({
  summaryVal,
  winRate,
  align = "center",
}: {
  summaryVal: string;
  winRate: number;
  align?: "left" | "center";
}) {
  return (
    <>
      <svg
        viewBox="0 0 12 12"
        className="h-2.5 w-2.5 shrink-0 fill-current"
        aria-label="Strongest day"
      >
        <path d="M6 0.6L7.35 4.65L11.4 6L7.35 7.35L6 11.4L4.65 7.35L0.6 6L4.65 4.65L6 0.6Z" />
      </svg>
      <span
        className={cn(
          "pointer-events-none absolute -top-8 z-20 hidden whitespace-nowrap rounded-full border border-gold/30 bg-raised/95 px-2.5 py-1 text-[10.5px] font-medium normal-case tracking-normal text-ink shadow-[0_6px_18px_rgba(0,0,0,0.22)] backdrop-blur-md group-hover:inline-flex in-[[data-theme='light']]:shadow-[0_4px_14px_rgba(0,0,0,0.08)]",
          align === "center" ? "left-1/2 -translate-x-1/2" : "left-1",
        )}
      >
        <span className="text-gold-deep dark:text-gold">Strongest</span>
        <span className="mx-1 text-faint">·</span>
        <span className="num">{summaryVal}</span>
        <span className="mx-1 text-faint">·</span>
        <span className="num text-muted">{Math.round(winRate * 100)}%</span>
      </span>
    </>
  );
}
