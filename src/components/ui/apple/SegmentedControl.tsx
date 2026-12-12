"use client";

import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { SPRING_PRESS, SPRING_SEGMENT, WEBKIT_BLUR_MD } from "./tokens";

export type SegmentTone = "surface" | "gold" | "profit" | "loss" | "amber";

export interface SegmentOption<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  tone?: SegmentTone;
  dotColor?: string;
}

export interface SegmentedControlProps<T extends string> {
  value: T | null | undefined;
  options: SegmentOption<T>[];
  onChange: (next: T) => void;
  onDeselect?: () => void;
  layoutId: string;
  label: string;
  size?: "slim" | "md" | "row";
  roleMode?: "radiogroup" | "tablist";
  fullWidth?: boolean;
  borderless?: boolean;
  blur?: boolean;
  allowDeselect?: boolean;
  className?: string;
}

const THUMB_TONES: Record<SegmentTone, string> = {
  surface:
    "border-line-strong/80 bg-surface shadow-[0_3px_10px_-4px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] dark:border-white/[0.16] dark:bg-white/[0.11]",
  gold:
    "border-gold/55 bg-gold/[0.16] shadow-sm dark:border-gold/45 dark:bg-gold/[0.18]",
  profit:
    "border-[#30D158]/45 bg-[#30D158]/[0.15] shadow-sm dark:border-[#30D158]/45 dark:bg-[#30D158]/[0.17]",
  loss:
    "border-[#FF453A]/45 bg-[#FF453A]/[0.15] shadow-sm dark:border-[#FF453A]/45 dark:bg-[#FF453A]/[0.17]",
  amber:
    "border-[#FF9F0A]/45 bg-[#FF9F0A]/[0.15] shadow-sm dark:border-[#FF9F0A]/45 dark:bg-[#FF9F0A]/[0.17]",
};

const TEXT_TONES: Record<SegmentTone, string> = {
  surface: "text-ink",
  gold: "text-gold-deep dark:text-gold",
  profit: "text-[#15803D] dark:text-[#4CD964]",
  loss: "text-[#B91C1C] dark:text-[#FF6961]",
  amber: "text-[#B45309] dark:text-[#FFD60A]",
};

const SIZE_CLS: Record<NonNullable<SegmentedControlProps<string>["size"]>, string> = {
  slim: "min-h-[36px] px-3 text-[13px]",
  md: "min-h-[40px] px-3.5 text-[14px]",
  row: "min-h-[44px] px-2.5 text-[13.5px]",
};

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  onDeselect,
  layoutId,
  label,
  size = "slim",
  roleMode = "radiogroup",
  fullWidth = false,
  borderless = false,
  blur = false,
  allowDeselect = false,
  className,
}: SegmentedControlProps<T>) {
  const reduce = useReducedMotion();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const isTabs = roleMode === "tablist";

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + options.length) % options.length;
    if (nextIdx !== null) {
      e.preventDefault();
      haptic.selection();
      onChange(options[nextIdx]!.id);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role={isTabs ? "tablist" : "radiogroup"}
      aria-label={label}
      style={{
        ...(blur ? WEBKIT_BLUR_MD : undefined),
        gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      }}
      className={cn(
        "relative items-stretch",
        fullWidth ? "grid w-full" : "inline-grid",
        borderless
          ? "rounded-[10px]"
          : "rounded-[12px] border border-line/80 bg-ink/[0.05] p-0.5 dark:border-white/[0.08] dark:bg-[#111116]/90",
        className,
      )}
    >
      {options.map((opt, idx) => {
        const active = value === opt.id;
        const tone = opt.tone ?? "surface";
        return (
          <motion.button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role={isTabs ? "tab" : "radio"}
            aria-selected={isTabs ? active : undefined}
            aria-checked={isTabs ? undefined : active}
            tabIndex={isTabs ? (active ? 0 : -1) : undefined}
            onClick={() => {
              haptic.selection();
              if (active && allowDeselect && onDeselect) {
                onDeselect();
              } else {
                onChange(opt.id);
              }
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            whileTap={reduce ? undefined : { scale: 0.97 }}
            transition={SPRING_PRESS}
            className={cn(
              "relative isolate flex min-w-0 select-none items-center justify-center gap-1.5 rounded-[10px] font-semibold tracking-[-0.01em] outline-none",
              "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold",
              SIZE_CLS[size],
              active ? TEXT_TONES[tone] : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                className={cn("absolute inset-0 -z-10 rounded-[10px] border", THUMB_TONES[tone])}
              />
            )}
            {opt.dotColor && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: opt.dotColor }}
                aria-hidden
              />
            )}
            {opt.icon}
            <span className="truncate">{opt.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}
