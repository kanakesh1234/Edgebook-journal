"use client";

import { useState } from "react";
import { AnimatePresence } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { TRADING_TZ } from "@/lib/tz";
import { Collapse } from "@/components/journal/flow-ui";
import {
  DEFAULT_DAILY_WINDOW,
  minutesToHHMM,
  parseHHMMToMinutes,
  windowDurationMinutes,
} from "@/lib/backtesting/time-window";
import type { DailyTimeWindow } from "@/lib/backtesting/types";
import { ChevronRightIcon } from "@/components/ui/icons";
import { TimeWheelPicker } from "./wheel-picker";

interface TimeWindowEditorProps {
  value: DailyTimeWindow;
  onChange: (next: DailyTimeWindow) => void;
  /** Optional unused prop retained for API compatibility. */
  tradingDaysCount?: number;
}

/**
 * Super-simple Apple-style daily time window selector:
 * - Collapsed: single borderless 44px row ("Time window" left, "All day ›" or "08:30 – 11:30 ET ›" right)
 * - Expanded inline: Start & End iOS scroll-snap wheels side-by-side + tiny "All day" button.
 */
export function TimeWindowEditor({ value, onChange }: TimeWindowEditorProps) {
  const [expanded, setExpanded] = useState(false);

  const collapsedValue = value.fullDay
    ? "All day"
    : `${value.startTime} – ${value.endTime} ET`;

  function handleTimeChange(side: "start" | "end", hhmm: string) {
    let nextStart = side === "start" ? hhmm : value.startTime;
    let nextEnd = side === "end" ? hhmm : value.endTime;

    // Enforce minimum 5-minute window gently by nudging End
    const dur = windowDurationMinutes(nextStart, nextEnd);
    if (dur < 5) {
      const startMins = parseHHMMToMinutes(nextStart);
      nextEnd = minutesToHHMM((startMins + 5) % 1440);
    }

    onChange({
      presetId: "custom",
      startTime: nextStart,
      endTime: nextEnd,
      timeZone: TRADING_TZ,
      fullDay: false,
      flattenAtEnd: true,
    });
  }

  function clearToAllDay() {
    haptic.selection();
    onChange({
      ...DEFAULT_DAILY_WINDOW,
      fullDay: true,
      timeZone: TRADING_TZ,
      flattenAtEnd: true,
    });
  }

  return (
    <div>
      {/* Collapsed / toggle single quiet row: ~44px, no box, no border */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          haptic.selection();
          setExpanded((o) => !o);
        }}
        className="eb-interactive eb-focus-ring flex min-h-[44px] w-full items-center justify-between gap-3 rounded-[10px] px-1.5 text-left hover:bg-[var(--eb-bg-fill)]"
      >
        <span className="text-[13px] font-medium text-[var(--eb-text-tertiary)]">
          Time window
        </span>
        <span className="flex min-w-0 items-center gap-1 text-[13px] font-medium text-[var(--eb-text-tertiary)] tabular-nums">
          <span
            className={cn(
              "truncate",
              !value.fullDay && "text-[var(--eb-text-secondary)]",
            )}
          >
            {collapsedValue}
          </span>
          <ChevronRightIcon
            className={cn(
              "h-3.5 w-3.5 shrink-0 transition-transform duration-200",
              expanded && "rotate-90 text-[var(--eb-text-secondary)]",
            )}
            strokeWidth={1.5}
          />
        </span>
      </button>

      {/* Inline wheel drawer (220ms height + fade) */}
      <AnimatePresence initial={false}>
        {expanded && (
          <Collapse>
            <div className="mt-2 space-y-2.5 rounded-[16px] bg-[var(--eb-bg-fill)] p-3">
              <div className="grid grid-cols-2 gap-2.5">
                <TimeWheelPicker
                  label="Start"
                  zoneLabel="ET"
                  valueHHMM={value.startTime}
                  onChange={(hhmm) => handleTimeChange("start", hhmm)}
                  onConfirm={() => setExpanded(false)}
                  onClose={() => setExpanded(false)}
                />
                <TimeWheelPicker
                  label="End"
                  zoneLabel="ET"
                  valueHHMM={value.endTime}
                  onChange={(hhmm) => handleTimeChange("end", hhmm)}
                  onConfirm={() => setExpanded(false)}
                  onClose={() => setExpanded(false)}
                />
              </div>

              <div className="flex items-center justify-between px-1">
                <button
                  type="button"
                  onClick={clearToAllDay}
                  className={cn(
                    "eb-interactive eb-focus-ring min-h-[36px] rounded-full px-3 text-[12px] font-medium",
                    value.fullDay
                      ? "text-[var(--eb-accent-text)]"
                      : "text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]",
                  )}
                >
                  All day
                </button>
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    setExpanded(false);
                  }}
                  className="eb-interactive eb-focus-ring min-h-[36px] rounded-full px-3 text-[12px] font-medium text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                >
                  Done
                </button>
              </div>
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  );
}
