"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { TRADING_TZ } from "@/lib/tz";
import { Collapse } from "@/components/journal/flow-ui";
import {
  DEFAULT_DAILY_WINDOW,
  minutesToHHMM,
  parseHHMMToMinutes,
  shortZoneCode,
  windowDurationMinutes,
} from "@/lib/backtesting/time-window";
import type { DailyTimeWindow } from "@/lib/backtesting/types";
import { ChevronRightIcon } from "@/components/ui/icons";
import { TimeWheelPicker, type TimeWheelPickerHandle } from "./wheel-picker";

interface TimeWindowEditorProps {
  value: DailyTimeWindow;
  onChange: (next: DailyTimeWindow) => void;
  /** Optional unused prop retained for API compatibility. */
  tradingDaysCount?: number;
}

/**
 * Super-simple Apple-style daily time window selector:
 * - Collapsed: single borderless 44px row ("Time window" left, "All day ›" or "08:30 – 11:30 NY ›" right)
 * - Expanded inline: Start & End iOS scroll-snap wheels side-by-side + "All day" and "Done" actions.
 */
export function TimeWindowEditor({ value, onChange }: TimeWindowEditorProps) {
  const [expanded, setExpanded] = useState(false);
  const [draftStart, setDraftStart] = useState(value.startTime);
  const [draftEnd, setDraftEnd] = useState(value.endTime);

  const containerRef = useRef<HTMLDivElement>(null);
  const startPickerRef = useRef<TimeWheelPickerHandle>(null);
  const endPickerRef = useRef<TimeWheelPickerHandle>(null);
  const allDayBtnRef = useRef<HTMLButtonElement>(null);

  const zoneCode = shortZoneCode(value.timeZone || TRADING_TZ);
  const collapsedValue = value.fullDay
    ? "All day"
    : `${value.startTime} – ${value.endTime} ${zoneCode}`;

  const openEditor = useCallback(() => {
    setDraftStart(value.startTime);
    setDraftEnd(value.endTime);
    setExpanded(true);
  }, [value.startTime, value.endTime]);

  const discardAndClose = useCallback(() => {
    setDraftStart(value.startTime);
    setDraftEnd(value.endTime);
    setExpanded(false);
  }, [value.startTime, value.endTime]);

  const commitAndClose = useCallback(() => {
    haptic.selection();
    const settledStart = startPickerRef.current?.flush() ?? draftStart;
    let settledEnd = endPickerRef.current?.flush() ?? draftEnd;

    // If End <= Start and not equal, windowDurationMinutes handles overnight wrap (> 5 min).
    // If duration < 5 minutes (including End === Start), gently adjust End to the 5-minute minimum.
    const dur = windowDurationMinutes(settledStart, settledEnd);
    if (dur < 5) {
      const startMins = parseHHMMToMinutes(settledStart);
      settledEnd = minutesToHHMM((startMins + 5) % 1440);
    }

    setDraftStart(settledStart);
    setDraftEnd(settledEnd);
    onChange({
      presetId: "custom",
      startTime: settledStart,
      endTime: settledEnd,
      timeZone: TRADING_TZ,
      fullDay: false,
      flattenAtEnd: true,
    });
    setExpanded(false);
  }, [draftStart, draftEnd, onChange]);

  const clearToAllDay = useCallback(() => {
    haptic.selection();
    setDraftStart(DEFAULT_DAILY_WINDOW.startTime);
    setDraftEnd(DEFAULT_DAILY_WINDOW.endTime);
    onChange({
      ...DEFAULT_DAILY_WINDOW,
      fullDay: true,
      timeZone: TRADING_TZ,
      flattenAtEnd: true,
    });
    setExpanded(false);
  }, [onChange]);

  // Keep draft synced with external value when collapsed
  useEffect(() => {
    if (!expanded) {
      setDraftStart(value.startTime);
      setDraftEnd(value.endTime);
    }
  }, [expanded, value.startTime, value.endTime]);

  // Click outside or Escape discards unsaved changes and collapses
  useEffect(() => {
    if (!expanded) return;
    const onPointerDown = (e: MouseEvent | PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        discardAndClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        discardAndClose();
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [expanded, discardAndClose]);

  const handleDrawerKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (document.activeElement === allDayBtnRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      commitAndClose();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      discardAndClose();
    }
  };

  return (
    <div ref={containerRef}>
      {/* Collapsed / toggle single quiet row: ~44px, no box, no border */}
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          haptic.selection();
          if (expanded) discardAndClose();
          else openEditor();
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
            <div
              onKeyDown={handleDrawerKeyDown}
              className="mt-2 space-y-2.5 rounded-[16px] bg-[var(--eb-bg-fill)] p-3"
            >
              <div className="grid grid-cols-2 gap-2.5">
                <TimeWheelPicker
                  ref={startPickerRef}
                  label="Start"
                  zoneLabel="NY"
                  valueHHMM={draftStart}
                  onChange={setDraftStart}
                  onConfirm={commitAndClose}
                  onClose={discardAndClose}
                />
                <TimeWheelPicker
                  ref={endPickerRef}
                  label="End"
                  zoneLabel="NY"
                  valueHHMM={draftEnd}
                  onChange={setDraftEnd}
                  onConfirm={commitAndClose}
                  onClose={discardAndClose}
                />
              </div>

              <div className="flex items-center justify-between px-1">
                <button
                  ref={allDayBtnRef}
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
                  onClick={commitAndClose}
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
