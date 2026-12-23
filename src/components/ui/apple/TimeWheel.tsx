"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";

const HOURS = Array.from({ length: 24 }, (_, i) => i);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const ITEM_H = 32;

function parseHhMm(hhmm?: string): { h: number; m: number; hasValue: boolean } {
  if (!hhmm) return { h: 10, m: 10, hasValue: false };
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm.trim());
  if (!match) return { h: 10, m: 10, hasValue: false };
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return { h, m, hasValue: true };
}

/** Analog clock icon whose hour and minute hands reflect the chosen time. */
export function AnalogClockIcon({
  hhmm,
  className,
}: {
  hhmm?: string;
  className?: string;
}) {
  const { h, m } = parseHhMm(hhmm);
  const hourAngle = (h % 12) * 30 + m * 0.5;
  const minAngle = m * 6;

  return (
    <svg
      viewBox="0 0 20 20"
      className={cn("h-3.5 w-3.5 shrink-0", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.65"
      strokeLinecap="round"
      aria-hidden
    >
      <circle cx="10" cy="10" r="7.5" />
      <line
        x1="10"
        y1="10"
        x2="10"
        y2="6.2"
        transform={`rotate(${hourAngle} 10 10)`}
      />
      <line
        x1="10"
        y1="10"
        x2="10"
        y2="4.6"
        strokeWidth="1.4"
        transform={`rotate(${minAngle} 10 10)`}
      />
      <circle cx="10" cy="10" r="0.85" fill="currentColor" stroke="none" />
    </svg>
  );
}

function WheelColumn({
  values,
  selected,
  onSelect,
  label,
}: {
  values: number[];
  selected: number;
  onSelect: (v: number) => void;
  label: string;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const programmaticRef = useRef(false);
  const lastSnappedRef = useRef(selected);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const targetTop = selected * ITEM_H;
    if (Math.abs(el.scrollTop - targetTop) > 2) {
      programmaticRef.current = true;
      el.scrollTo({ top: targetTop, behavior: "smooth" });
      const t = window.setTimeout(() => {
        programmaticRef.current = false;
      }, 220);
      return () => window.clearTimeout(t);
    }
  }, [selected]);

  const handleScroll = () => {
    if (programmaticRef.current) return;
    const el = scrollerRef.current;
    if (!el) return;
    const idx = Math.min(values.length - 1, Math.max(0, Math.round(el.scrollTop / ITEM_H)));
    const nextVal = values[idx];
    if (nextVal !== undefined && nextVal !== lastSnappedRef.current) {
      lastSnappedRef.current = nextVal;
      haptic.selection();
      onSelect(nextVal);
    }
  };

  return (
    <div
      ref={scrollerRef}
      role="listbox"
      aria-label={label}
      onScroll={handleScroll}
      style={{
        scrollSnapType: "y mandatory",
        WebkitOverflowScrolling: "touch",
        scrollbarWidth: "none",
        msOverflowStyle: "none",
        maskImage: "linear-gradient(to bottom, transparent, black 26%, black 74%, transparent)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent, black 26%, black 74%, transparent)",
      }}
      className="h-[128px] flex-1 overflow-y-auto py-[48px] [&::-webkit-scrollbar]:!hidden"
    >
      {values.map((v) => {
        const active = v === selected;
        return (
          <button
            key={v}
            type="button"
            role="option"
            aria-selected={active}
            onClick={() => {
              haptic.selection();
              lastSnappedRef.current = v;
              onSelect(v);
            }}
            style={{ scrollSnapAlign: "center" }}
            className={cn(
              "flex h-[32px] w-full items-center justify-center text-[15px] tabular-nums transition-colors duration-100",
              active
                ? "font-semibold text-ink"
                : "font-normal text-muted/65 hover:text-ink/85",
            )}
          >
            {String(v).padStart(2, "0")}
          </button>
        );
      })}
    </div>
  );
}

/** Dual-column iOS-style hour/minute wheel picker. */
export function TimeWheel({
  hhmm,
  onChange,
}: {
  hhmm: string;
  onChange: (nextHhMm: string) => void;
}) {
  const parsed = parseHhMm(hhmm);
  const h = parsed.hasValue ? parsed.h : 9;
  const m = parsed.hasValue ? parsed.m : 30;

  const emit = (nextH: number, nextM: number) => {
    onChange(`${String(nextH).padStart(2, "0")}:${String(nextM).padStart(2, "0")}`);
  };

  return (
    <div className="relative my-2 flex items-center rounded-[14px] border border-line/70 bg-ink/[0.035] px-2 dark:border-white/[0.08] dark:bg-black/25">
      {/* Center selection highlight band */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-1.5 top-1/2 h-[32px] -translate-y-1/2 rounded-[9px] border border-gold/25 bg-gold/[0.1]"
      />
      <WheelColumn
        label="Hour"
        values={HOURS}
        selected={h}
        onSelect={(nextH) => emit(nextH, m)}
      />
      <span className="z-10 select-none px-1 text-[15px] font-semibold text-muted" aria-hidden>
        :
      </span>
      <WheelColumn
        label="Minute"
        values={MINUTES}
        selected={m}
        onSelect={(nextM) => emit(h, nextM)}
      />
    </div>
  );
}
