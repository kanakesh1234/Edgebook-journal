"use client";

import { cn } from "@/lib/utils";

/** Compact Gold 4-point sparkle marking a trader's strongest weekday (no hover popup). */
export function StrongestDayMark({
  summaryVal: _summaryVal,
  winRate: _winRate,
  align: _align = "center",
}: {
  summaryVal: string;
  winRate: number;
  align?: "left" | "center";
}) {
  return (
    <svg
      viewBox="0 0 12 12"
      className="h-2.5 w-2.5 shrink-0 fill-current"
      aria-label="Strongest day"
    >
      <path d="M6 0.6L7.35 4.65L11.4 6L7.35 7.35L6 11.4L4.65 7.35L0.6 6L4.65 4.65L6 0.6Z" />
    </svg>
  );
}
