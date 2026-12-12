"use client";

import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { APPLE_FONT_STYLE, SPRING_PRESS, SPRING_SEGMENT } from "./tokens";

export interface SegmentedOption<T extends string> {
  id: T;
  label: string;
  /** Optional small colored dot rendered before label when selected (or always). */
  dotClass?: string;
  /** Optional custom thumb classes when active (defaults to gold or neutral). */
  activeThumbClass?: string;
  /** Optional custom text classes when active. */
  activeTextClass?: string;
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string> {
  value: T | null | undefined;
  options: readonly SegmentedOption<T>[];
  onChange: (next: T) => void;
  layoutId: string;
  label: string;
  /** Visual size: slim (~34px), md (~38px), lg (~44px). */
  size?: "slim" | "md" | "lg";
  /** Thumb style: neutral (header Plan|Summary), gold (primary), semantic (per-option activeThumbClass). */
  tone?: "neutral" | "gold" | "semantic";
  /** Allow deselecting by clicking the active item again. */
  allowDeselect?: boolean;
  onDeselect?: () => void;
  fullWidth?: boolean;
  borderless?: boolean;
  className?: string;
  id?: string;
}

export function SegmentedControl<T extends string>({
  value,
  options,
  onChange,
  layoutId,
  label,
  size = "md",
  tone = "neutral",
  allowDeselect = false,
  onDeselect,
  fullWidth = false,
  borderless = false,
  className,
  id,
}: SegmentedControlProps<T>) {
  const reduce = useReducedMotion();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const minHeightCls =
    size === "slim"
      ? "min-h-[32px] px-2.5 text-[12.5px]"
      : size === "lg"
        ? "min-h-[44px] px-3 text-[13.5px]"
        : "min-h-[36px] px-3 text-[13px]";

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") nextIdx = (idx + 1) % options.length;
    else if (e.key === "ArrowLeft") nextIdx = (idx - 1 + options.length) % options.length;
    if (nextIdx !== null) {
      e.preventDefault();
      const target = options[nextIdx];
      if (!target || target.disabled) return;
      haptic.selection();
      onChange(target.id);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  const defaultThumb =
    tone === "gold"
      ? "border-gold/55 bg-gold/[0.16] dark:border-gold/45 dark:bg-gold/[0.18] shadow-sm"
      : "border-line-strong/80 bg-surface shadow-[0_3px_10px_-4px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] dark:border-white/[0.16] dark:bg-white/[0.11]";

  const defaultActiveText =
    tone === "gold"
      ? "text-gold-deep dark:text-gold font-semibold"
      : "text-ink font-semibold";

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      style={{
        ...APPLE_FONT_STYLE,
        gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      }}
      className={cn(
        "relative grid items-stretch p-0.5",
        fullWidth ? "w-full" : "inline-grid w-auto",
        borderless
          ? "rounded-[10px]"
          : "rounded-[12px] border border-line/80 bg-ink/[0.05] dark:border-white/[0.08] dark:bg-[#111116]/90",
        className,
      )}
    >
      {options.map((opt, idx) => {
        const active = value === opt.id;
        const thumbCls = opt.activeThumbClass ?? defaultThumb;
        const textCls = active
          ? opt.activeTextClass ?? defaultActiveText
          : "text-muted hover:text-ink font-medium";

        return (
          <motion.button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={opt.disabled}
            tabIndex={active || (value == null && idx === 0) ? 0 : -1}
            onClick={() => {
              if (opt.disabled) return;
              haptic.selection();
              if (active && allowDeselect) {
                onDeselect?.();
              } else {
                onChange(opt.id);
              }
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            whileTap={reduce || opt.disabled ? undefined : { scale: 0.97 }}
            transition={SPRING_PRESS}
            className={cn(
              "relative isolate flex min-w-0 select-none items-center justify-center gap-1.5 rounded-[10px] tracking-[-0.01em] outline-none",
              "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold",
              opt.disabled && "cursor-not-allowed opacity-40",
              minHeightCls,
              textCls,
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                className={cn("absolute inset-0 -z-10 rounded-[10px] border", thumbCls)}
              />
            )}
            {opt.dotClass && (
              <span
                aria-hidden
                className={cn(
                  "h-1.5 w-1.5 shrink-0 rounded-full transition-opacity duration-150",
                  opt.dotClass,
                  active ? "opacity-100" : "opacity-55",
                )}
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
