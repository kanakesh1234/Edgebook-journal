"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import {
  addCategorySubGroup,
  addInlineOption,
  applyLargeSmtDirectionChange,
  applyLastUsedDailyBias,
  applySmallSmtDirectionChange,
  applySmtPairChange,
  classifyNySession,
  countCategoryHistoryUsage,
  countOptionHistoryUsage,
  createQuickCategory,
  defaultStateOptions,
  deleteCategoryFromConfig,
  deleteCategorySubGroup,
  deleteInlineOption,
  filterLiquidityOptionsForSide,
  filterNeutralLiquidityOptions,
  flattenCustomGroupValues,
  formatCustomCategorySummary,
  formatLargeSmtChip,
  formatLiquiditySummary,
  formatNyManipulationSummary,
  formatPdArraysChip,
  formatSessionBadge,
  formatSmallSmtChip,
  formatSmtCombinedSummary,
  getHiddenCategories,
  getLastUsedDailyBiasRead,
  getNextUnfilledCategory,
  getVisibleCategoriesInOrder,
  hasDailyBiasContent,
  hasNarrativeChanged,
  inferLiquiditySide,
  isQuickCategoryComplete,
  MARKET_PHASE_CONTEXT_OPTIONS,
  moveVisibleCategoryToTarget,
  parseQuickOptionsText,
  parseSmtPairInstruments,
  renameInlineOption,
  reorderInlineOptions,
  reorderVisibleCategory,
  resolveDailyBiasConfig,
  resolveEffectiveLearnedDefaults,
  restoreHiddenCategory,
  switchLiquiditySide,
  switchMarketPhase,
  updateCategoryMeta,
  updateCategorySubGroup,
  type ConfigOptionListTarget,
  type DailyBiasAccentId,
  type DailyBiasAnalysis,
  type DailyBiasCategoryConfig,
  type DailyBiasConfig,
  type DailyBiasCustomCategoryRead,
  type DailyBiasIconId,
  type DailyBiasOption,
  type DailyBiasOptionGroup,
  type DailyBiasRead,
  type LabeledValue,
  type LiquiditySide,
  type SmallSmtType,
  type SmtDevelopingStatus,
  type SmtDirection,
} from "@/lib/daily-bias";
import { PLAN_EMOTIONS } from "@/lib/types";
import { TextBlock } from "./flow-ui";
import { DailyBiasCustomizer } from "./daily-bias-customizer";
import {
  DAILY_BIAS_ACCENT_LIST,
  DAILY_BIAS_ACCENTS,
  DAILY_BIAS_FONT_STYLE,
  DAILY_BIAS_ICON_LIST,
  DailyBiasIcon,
  SPRING_CHECK,
  SPRING_PANEL,
  SPRING_PRESS,
  SPRING_SEGMENT,
  WEBKIT_BLUR_MD,
  WEBKIT_BLUR_XL,
  getConceptHue,
} from "./daily-bias-visuals";

/**
 * Container-width breakpoints calibrated from measured TradingView extension bounds
 * (outer 320–640px -> inner Daily Bias container 286–606px; main modal ~590–630px).
 */
const COMPACT_MAX_WIDTH = 420;
const MEDIUM_MAX_WIDTH = 550;
const ICONS_ONLY_BIAS_MAX_WIDTH = 340;
const FOOTER_FALLBACK_HEIGHT = 76;
const FOOTER_CLEARANCE_GAP = 24;

type LayoutTier = "compact" | "medium" | "full";
type ViewMode = "plan" | "summary";

/* ----------------------------- SF-Symbol style bias & UI icons ----------------------------- */

function IconArrowUpRight({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 13 13 5M7 5h6v6" />
    </svg>
  );
}

function IconArrowDownRight({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 5l8 8M13 7v6H7" />
    </svg>
  );
}

function IconNeutral({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M4 9h10M11.5 6.5 14 9l-2.5 2.5M6.5 6.5 4 9l2.5 2.5" />
    </svg>
  );
}

function IconUnclear({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="9" cy="9" r="6.5" strokeDasharray="2.2 2" />
      <path d="M7.4 7.3a1.7 1.7 0 0 1 3.1.9c0 1-1.5 1.3-1.5 2.2" />
      <circle cx="9" cy="12.6" r="0.6" fill="currentColor" stroke="none" />
    </svg>
  );
}

function IconPencil({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 18 18" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M12.6 2.8a1.85 1.85 0 0 1 2.6 2.6L6.4 14.2 3 15l.8-3.4 8.8-8.8Z" />
      <path d="m11 4.4 2.6 2.6" />
    </svg>
  );
}

function IconGrip({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-4 w-4", className)} fill="currentColor" aria-hidden>
      <circle cx="5.5" cy="4.5" r="1.15" />
      <circle cx="10.5" cy="4.5" r="1.15" />
      <circle cx="5.5" cy="8" r="1.15" />
      <circle cx="10.5" cy="8" r="1.15" />
      <circle cx="5.5" cy="11.5" r="1.15" />
      <circle cx="10.5" cy="11.5" r="1.15" />
    </svg>
  );
}

function IconSliders({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden>
      <path d="M2.5 4.5h11M2.5 11.5h11" />
      <circle cx="5.5" cy="4.5" r="1.5" fill="currentColor" />
      <circle cx="10.5" cy="11.5" r="1.5" fill="currentColor" />
    </svg>
  );
}

function IconChevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn(
        "h-4 w-4 shrink-0 text-faint transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
        open && "rotate-180 text-ink",
        className,
      )}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

function IconCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-3.5 w-3.5", className)} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3.5 8.5 6.5 11.5 12.5 4.8" />
    </svg>
  );
}

function IconHistory({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 8a5 5 0 1 0 1.4-3.5L3 6" />
      <path d="M3 3.2V6h2.8" />
      <path d="M8 5.4V8l1.8 1.2" />
    </svg>
  );
}

function IconPlus({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
      <path d="M8 3.2v9.6M3.2 8h9.6" />
    </svg>
  );
}

function IconBack({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={cn("h-4 w-4", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </svg>
  );
}

/* --------------------- Apple-Grade Control Primitives --------------------- */

type BiasTintId = "bullish" | "bearish" | "neutral" | "unclear";

function getBiasTint(id: string): {
  id: BiasTintId;
  thumb: string;
  text: string;
  badge: string;
  dot: string;
} {
  const key = id.toLowerCase();
  if (key === "bullish" || key.includes("bull")) {
    return {
      id: "bullish",
      thumb:
        "border-[#49b675]/45 bg-[#49b675]/[0.16] shadow-[0_6px_18px_-8px_rgba(73,182,117,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] dark:bg-[#49b675]/[0.20]",
      text: "text-[#2c7a4b] dark:text-[#6fd396]",
      badge: "border-[#49b675]/40 bg-[#49b675]/[0.14] text-[#2c7a4b] dark:text-[#6fd396]",
      dot: "bg-[#49b675]",
    };
  }
  if (key === "bearish" || key.includes("bear")) {
    return {
      id: "bearish",
      thumb:
        "border-[#e06c75]/45 bg-[#e06c75]/[0.16] shadow-[0_6px_18px_-8px_rgba(224,108,117,0.55),inset_0_1px_0_rgba(255,255,255,0.16)] dark:bg-[#e06c75]/[0.20]",
      text: "text-[#a93b44] dark:text-[#f08b93]",
      badge: "border-[#e06c75]/40 bg-[#e06c75]/[0.14] text-[#a93b44] dark:text-[#f08b93]",
      dot: "bg-[#e06c75]",
    };
  }
  if (key === "unclear" || key.includes("unclear")) {
    return {
      id: "unclear",
      thumb:
        "border-[#e5a84b]/45 bg-[#e5a84b]/[0.16] shadow-[0_6px_18px_-8px_rgba(229,168,75,0.5),inset_0_1px_0_rgba(255,255,255,0.16)] dark:bg-[#e5a84b]/[0.20]",
      text: "text-[#9a6210] dark:text-[#f2c172]",
      badge: "border-[#e5a84b]/40 bg-[#e5a84b]/[0.14] text-[#9a6210] dark:text-[#f2c172]",
      dot: "bg-[#e5a84b]",
    };
  }
  return {
    id: "neutral",
    thumb:
      "border-line-strong bg-surface shadow-[0_4px_14px_-6px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] dark:border-white/[0.18] dark:bg-white/[0.11]",
    text: "text-ink",
    badge: "border-line-strong bg-ink/[0.06] text-ink dark:border-white/[0.16] dark:bg-white/[0.09]",
    dot: "bg-[#8e8e93]",
  };
}

function getStateColorClasses(opt: { id: string; label: string; color?: DailyBiasAccentId; tone?: string }): string {
  if (opt.color && DAILY_BIAS_ACCENTS[opt.color]) {
    return DAILY_BIAS_ACCENTS[opt.color].chipSelected;
  }
  const key = `${opt.id} ${opt.label}`.toLowerCase();
  if (key.includes("swept") && !key.includes("unswept")) {
    return "border-[#49b675]/45 bg-[#49b675]/[0.16] text-[#2c7a4b] dark:text-[#6fd396]";
  }
  if (key.includes("develop") || key.includes("testing")) {
    return "border-[#e5a84b]/45 bg-[#e5a84b]/[0.16] text-[#9a6210] dark:text-[#f2c172]";
  }
  if (key.includes("invalid") || key.includes("bear")) {
    return "border-[#e06c75]/45 bg-[#e06c75]/[0.16] text-[#a93b44] dark:text-[#f08b93]";
  }
  if (key.includes("fresh") || key.includes("valid") || key.includes("confirm") || key.includes("respect") || key.includes("bull")) {
    return "border-[#49b675]/45 bg-[#49b675]/[0.16] text-[#2c7a4b] dark:text-[#6fd396]";
  }
  return "border-line-strong bg-ink/[0.08] text-ink dark:border-white/[0.18] dark:bg-white/[0.12]";
}

/**
 * Apple-style "Plan | Summary" Segmented Control in header row.
 */
function ViewModeSegmented({
  value,
  onChange,
  borderless = false,
}: {
  value: ViewMode;
  onChange: (next: ViewMode) => void;
  borderless?: boolean;
}) {
  const reduce = useReducedMotion();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const options: { id: ViewMode; label: string }[] = [
    { id: "plan", label: "Plan" },
    { id: "summary", label: "Summary" },
  ];

  return (
    <div
      role="tablist"
      aria-label="Daily Bias view"
      className={cn(
        "relative inline-grid grid-cols-2 items-stretch",
        borderless
          ? "rounded-[10px]"
          : "rounded-[12px] border border-line/80 bg-ink/[0.05] p-0.5 dark:border-white/[0.08] dark:bg-[#111116]/90",
      )}
    >
      {options.map((opt, idx) => {
        const active = value === opt.id;
        return (
          <motion.button
            key={opt.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onClick={() => {
              haptic.selection();
              onChange(opt.id);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
                e.preventDefault();
                const nextIdx = (idx + 1) % options.length;
                haptic.selection();
                onChange(options[nextIdx]!.id);
                btnRefs.current[nextIdx]?.focus();
              }
            }}
            whileTap={reduce ? undefined : { scale: 0.97 }}
            transition={SPRING_PRESS}
            className={cn(
              "db-touch-44 relative isolate flex min-h-[36px] min-w-[72px] select-none items-center justify-center rounded-[10px] px-3 text-[13px] font-semibold tracking-[-0.01em] outline-none",
              "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold",
              active ? "text-ink" : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId="db-view-mode-thumb"
                transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                className="absolute inset-0 -z-10 rounded-[10px] border border-line-strong/80 bg-surface shadow-[0_3px_10px_-4px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] dark:border-white/[0.16] dark:bg-white/[0.11]"
              />
            )}
            <span>{opt.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/**
 * Hero 4-Way Native Apple Segmented Control (52px height).
 * Always stays on one row; collapses to icons-only when container < 340px.
 */
function BiasSegmentedControl({
  value,
  options,
  onChange,
  label,
  iconsOnly = false,
}: {
  value: string | null | undefined;
  options: { id: string; label: string; icon: React.ReactNode }[];
  onChange: (next: string | null) => void;
  label: string;
  iconsOnly?: boolean;
}) {
  const reduce = useReducedMotion();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (options.length === 0) return;
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      nextIdx = (idx + 1) % options.length;
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      nextIdx = (idx - 1 + options.length) % options.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = options.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const target = options[nextIdx]!;
      haptic.selection();
      onChange(target.id);
      btnRefs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn(
        "relative grid min-h-[52px] w-full items-stretch rounded-[16px] border border-line/85 bg-ink/[0.045] p-1",
        "shadow-[inset_0_1px_3px_rgba(0,0,0,0.08)] dark:border-white/[0.08] dark:bg-[#111116]/90 dark:shadow-[inset_0_1px_3px_rgba(0,0,0,0.45)]",
      )}
      style={{
        ...WEBKIT_BLUR_MD,
        gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))`,
      }}
    >
      {options.map((o, idx) => {
        const active = value === o.id;
        const tint = getBiasTint(o.id);
        return (
          <motion.button
            key={o.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            aria-label={o.label}
            title={o.label}
            tabIndex={active || (!value && idx === 0) ? 0 : -1}
            onClick={() => {
              haptic.selection();
              onChange(active ? null : o.id);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            whileTap={reduce ? undefined : { scale: 0.97 }}
            transition={SPRING_PRESS}
            className={cn(
              "db-touch-44 group relative isolate flex min-h-[44px] min-w-0 select-none items-center justify-center rounded-[12px] text-[12px] sm:text-[14px] font-semibold tracking-[-0.015em] outline-none",
              iconsOnly ? "px-1.5" : "gap-1 px-1 sm:gap-1.5 sm:px-2",
              "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold focus-visible:ring-offset-1 focus-visible:ring-offset-canvas",
              active ? tint.text : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId="db-hero-bias-thumb"
                transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                className={cn("absolute inset-0 -z-10 rounded-[12px] border", tint.thumb)}
              />
            )}
            <span
              className={cn(
                "shrink-0 transition-transform duration-150",
                active ? "scale-105" : "opacity-70 group-hover:opacity-100",
              )}
            >
              {o.icon}
            </span>
            <span className={cn(iconsOnly ? "sr-only" : "truncate")}>{o.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/**
 * Compact Apple Segmented Control for single-select rows & per-level states inside detail panels.
 */
function InsetSegmented<T extends string>({
  value,
  options,
  onChange,
  layoutId,
  label,
  semanticColors = false,
  compact = false,
}: {
  value: T | null | undefined;
  options: { id: T; label: string; color?: DailyBiasAccentId; tone?: string }[];
  onChange: (next: T | null) => void;
  layoutId: string;
  label: string;
  semanticColors?: boolean;
  compact?: boolean;
}) {
  const reduce = useReducedMotion();
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);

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
      role="radiogroup"
      aria-label={label}
      className={cn(
        "relative grid items-stretch rounded-[12px] border border-line/75 bg-ink/[0.045] p-0.5 dark:border-white/[0.08] dark:bg-black/30",
        compact ? "w-auto" : "w-full",
      )}
      style={{ gridTemplateColumns: `repeat(${Math.max(1, options.length)}, minmax(0, 1fr))` }}
    >
      {options.map((o, idx) => {
        const active = value === o.id;
        const activeClasses = semanticColors
          ? getStateColorClasses(o)
          : "border-gold/55 bg-gold/[0.16] text-gold-deep dark:border-gold/45 dark:bg-gold/[0.18] dark:text-gold";
        return (
          <motion.button
            key={o.id}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => {
              haptic.selection();
              onChange(active ? null : o.id);
            }}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            whileTap={reduce ? undefined : { scale: 0.97 }}
            transition={SPRING_PRESS}
            className={cn(
              "db-touch-44 relative isolate flex min-h-[44px] min-w-0 select-none items-center justify-center rounded-[10px] font-medium tracking-[-0.01em] outline-none",
              "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold",
              compact ? "px-2.5 text-[13px]" : "px-2.5 text-[13.5px]",
              active ? "" : "text-muted hover:text-ink",
            )}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={reduce ? { duration: 0.1 } : SPRING_SEGMENT}
                className={cn("absolute inset-0 -z-10 rounded-[10px] border shadow-sm", activeClasses)}
              />
            )}
            <span className={cn("truncate", active && (semanticColors ? "" : "font-semibold"))}>{o.label}</span>
          </motion.button>
        );
      })}
    </div>
  );
}

/**
 * Multi-select soft toggle chip with spring-animated checkmark (>= 44px touch target, >= 13.5px text).
 */
function ToggleChip({
  selected,
  onClick,
  children,
  color,
  title,
  className,
  onContextMenu,
  onPointerDown,
  onPointerUp,
  onPointerLeave,
  isNew = false,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
  color?: DailyBiasAccentId;
  title?: string;
  className?: string;
  onContextMenu?: (e: React.MouseEvent<HTMLButtonElement>) => void;
  onPointerDown?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerUp?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  onPointerLeave?: (e: React.PointerEvent<HTMLButtonElement>) => void;
  isNew?: boolean;
}) {
  const reduce = useReducedMotion();
  const accentStyle = color ? DAILY_BIAS_ACCENTS[color].chipSelected : DAILY_BIAS_ACCENTS.gold.chipSelected;

  return (
    <motion.button
      type="button"
      aria-pressed={selected}
      title={title}
      initial={isNew && !reduce ? { scale: 0.9, opacity: 0 } : false}
      animate={{ scale: 1, opacity: 1 }}
      onClick={() => {
        haptic.selection();
        onClick();
      }}
      onContextMenu={onContextMenu}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerLeave={onPointerLeave}
      whileHover={reduce ? undefined : { y: -1 }}
      whileTap={reduce ? undefined : { scale: 0.97, y: 0 }}
      transition={SPRING_PRESS}
      className={cn(
        "db-touch-44 inline-flex min-h-[44px] select-none items-center gap-2 rounded-[13px] border px-3.5 text-[14px] font-medium tracking-[-0.01em] outline-none",
        "transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-gold",
        selected
          ? accentStyle
          : "border-line/80 bg-surface/75 text-muted hover:border-line-strong hover:text-ink dark:border-white/[0.08] dark:bg-white/[0.035] dark:hover:bg-white/[0.07]",
        className,
      )}
    >
      <AnimatePresence initial={false}>
        {selected && (
          <motion.span
            key="chk"
            initial={reduce ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { scale: 0.5, opacity: 0 }}
            transition={reduce ? { duration: 0.1 } : SPRING_CHECK}
            className="shrink-0"
          >
            <IconCheck />
          </motion.span>
        )}
      </AnimatePresence>
      <span>{children}</span>
    </motion.button>
  );
}

/* --------------------- Inline Editable Chip Group --------------------- */

function InlineEditableChipGroup({
  options,
  isSelected,
  onToggle,
  editMode,
  onEnterEditMode,
  onAddOption,
  onRenameOption,
  onDeleteOption,
  onReorderOptions,
  autoFocusAdd = false,
  onAutoFocusConsumed,
  onRevealElement,
  categoryIdForHistory,
  historicalReads,
  addPlaceholder = "New option…",
  chipClassName,
  extraChips,
}: {
  options: DailyBiasOption[];
  isSelected: (opt: DailyBiasOption) => boolean;
  onToggle: (opt: DailyBiasOption) => void;
  editMode: boolean;
  onEnterEditMode: () => void;
  onAddOption: (label: string) => { ok: boolean; error?: string };
  onRenameOption: (optionId: string, nextLabel: string) => void;
  onDeleteOption: (optionId: string) => void;
  onReorderOptions: (orderedIds: string[]) => void;
  autoFocusAdd?: boolean;
  onAutoFocusConsumed?: () => void;
  onRevealElement?: (el: HTMLElement | null) => void;
  categoryIdForHistory?: string;
  historicalReads?: Array<DailyBiasRead | null | undefined>;
  addPlaceholder?: string;
  chipClassName?: string;
  extraChips?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const [adding, setAdding] = useState(false);
  const [addText, setAddText] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [recentlyAddedId, setRecentlyAddedId] = useState<string | null>(null);
  const addInputRef = useRef<HTMLInputElement | null>(null);

  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameText, setRenameText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<{ opt: DailyBiasOption; usedCount: number } | null>(null);

  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (autoFocusAdd) {
      setAdding(true);
      onAutoFocusConsumed?.();
    }
  }, [autoFocusAdd, onAutoFocusConsumed]);

  useEffect(() => {
    if (adding) {
      const t = window.setTimeout(() => {
        addInputRef.current?.focus();
        onRevealElement?.(addInputRef.current);
      }, 30);
      return () => window.clearTimeout(t);
    }
  }, [adding, onRevealElement]);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current !== null) window.clearTimeout(longPressTimerRef.current);
    };
  }, []);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const startLongPress = () => {
    clearLongPress();
    longPressTimerRef.current = window.setTimeout(() => {
      haptic.selection();
      onEnterEditMode();
    }, 480);
  };

  const submitAdd = () => {
    const clean = addText.trim();
    if (!clean) return;
    const prevIds = new Set(options.map((o) => o.id));
    const res = onAddOption(clean);
    if (!res.ok) {
      setAddError(res.error ?? "Could not add option.");
      return;
    }
    haptic.selection();
    setAddError(null);
    setAddText("");
    setRecentlyAddedId(clean.toLowerCase());
    window.setTimeout(() => {
      addInputRef.current?.focus();
      onRevealElement?.(addInputRef.current);
    }, 20);
    void prevIds;
  };

  const commitRename = (optId: string) => {
    const clean = renameText.trim();
    if (clean) {
      haptic.selection();
      onRenameOption(optId, clean);
    }
    setRenamingId(null);
    setRenameText("");
  };

  const requestDelete = (opt: DailyBiasOption) => {
    const usedCount = categoryIdForHistory
      ? countOptionHistoryUsage(categoryIdForHistory, opt.id, historicalReads)
      : 0;
    if (usedCount > 0) {
      setConfirmDelete({ opt, usedCount });
      return;
    }
    haptic.selection();
    onDeleteOption(opt.id);
  };

  const handleChipDrop = (targetId: string) => {
    if (!draggingId || draggingId === targetId) {
      setDraggingId(null);
      setDragOverId(null);
      return;
    }
    const ids = options.map((o) => o.id);
    const fromIdx = ids.indexOf(draggingId);
    const toIdx = ids.indexOf(targetId);
    if (fromIdx >= 0 && toIdx >= 0) {
      const next = [...ids];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved!);
      haptic.selection();
      onReorderOptions(next);
    }
    setDraggingId(null);
    setDragOverId(null);
  };

  return (
    <div className="space-y-2">
      <AnimatePresence initial={false}>
        {confirmDelete && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="space-y-2 rounded-2xl border border-loss/40 bg-loss/[0.08] p-3"
          >
            <p className="text-[13.5px] font-semibold text-ink">
              Delete &ldquo;{confirmDelete.opt.label}&rdquo;?
            </p>
            <p className="text-[13px] text-muted">
              Used in {confirmDelete.usedCount} saved {confirmDelete.usedCount === 1 ? "entry" : "entries"}. Past entries stay readable via their saved labels.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="db-touch-44 min-h-[44px] rounded-xl px-3.5 text-[13.5px] font-medium text-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  onDeleteOption(confirmDelete.opt.id);
                  setConfirmDelete(null);
                }}
                className="db-touch-44 min-h-[44px] rounded-xl bg-loss px-3.5 text-[13.5px] font-semibold text-white"
              >
                Delete
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-2">
        {options.map((opt) => {
          const selected = isSelected(opt);
          const displayLabel = opt.shortLabel ?? opt.label;
          const isRenaming = renamingId === opt.id;

          if (editMode) {
            return (
              <motion.div
                key={opt.id}
                layout={!reduce}
                transition={SPRING_PANEL}
                draggable={!isRenaming}
                onDragStart={(e) => {
                  setDraggingId(opt.id);
                  const ev = e as unknown as React.DragEvent;
                  if (ev.dataTransfer) {
                    ev.dataTransfer.effectAllowed = "move";
                    ev.dataTransfer.setData("text/plain", opt.id);
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (draggingId && draggingId !== opt.id) setDragOverId(opt.id);
                }}
                onDragLeave={() => {
                  if (dragOverId === opt.id) setDragOverId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  handleChipDrop(opt.id);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                  setDragOverId(null);
                }}
                className={cn(
                  "relative inline-flex items-center",
                  draggingId === opt.id && "opacity-45",
                  dragOverId === opt.id && "rounded-[14px] ring-2 ring-gold",
                )}
              >
                {isRenaming ? (
                  <div className="inline-flex items-center gap-1.5 rounded-[13px] border border-gold/65 bg-raised px-2 py-1">
                    <input
                      autoFocus
                      value={renameText}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={() => commitRename(opt.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          e.stopPropagation();
                          commitRename(opt.id);
                        } else if (e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setRenamingId(null);
                        }
                      }}
                      maxLength={40}
                      className="min-h-[36px] w-32 bg-transparent px-1.5 text-[14px] font-medium text-ink outline-none"
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setRenamingId(opt.id);
                      setRenameText(opt.label);
                    }}
                    title="Tap to rename, drag to reorder"
                    className={cn(
                      "db-touch-44 inline-flex min-h-[44px] cursor-grab items-center gap-2 rounded-[13px] border border-dashed border-gold/55 bg-gold/[0.08] px-3.5 text-[14px] font-medium text-ink outline-none active:cursor-grabbing focus-visible:ring-2 focus-visible:ring-gold",
                      chipClassName,
                    )}
                  >
                    <span>{displayLabel}</span>
                  </button>
                )}

                {!isRenaming && (
                  <motion.button
                    type="button"
                    initial={reduce ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
                    animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
                    transition={reduce ? { duration: 0.1 } : SPRING_CHECK}
                    aria-label={`Delete ${opt.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      requestDelete(opt);
                    }}
                    className="absolute -top-2 -right-2 grid h-6 w-6 place-items-center rounded-full border border-white/20 bg-loss text-white shadow-sm transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loss"
                  >
                    <span className="text-[13px] font-bold leading-none">−</span>
                  </motion.button>
                )}
              </motion.div>
            );
          }

          return (
            <ToggleChip
              key={opt.id}
              selected={selected}
              color={opt.color}
              isNew={recentlyAddedId === opt.label.toLowerCase()}
              className={chipClassName}
              onClick={() => onToggle(opt)}
              onContextMenu={(e) => {
                e.preventDefault();
                haptic.selection();
                onEnterEditMode();
              }}
              onPointerDown={startLongPress}
              onPointerUp={clearLongPress}
              onPointerLeave={clearLongPress}
            >
              {displayLabel}
            </ToggleChip>
          );
        })}

        {extraChips}

        {/* Subtle + Add option chip -> shown in focus edit mode or when auto-focused */}
        {adding ? (
          <div className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[13px] border border-gold/60 bg-raised/95 px-2.5 shadow-sm">
            <input
              ref={addInputRef}
              value={addText}
              onChange={(e) => {
                setAddText(e.target.value);
                if (addError) setAddError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  e.stopPropagation();
                  submitAdd();
                } else if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setAdding(false);
                  setAddText("");
                  setAddError(null);
                }
              }}
              onBlur={() => {
                if (!addText.trim()) {
                  setAdding(false);
                  setAddError(null);
                }
              }}
              placeholder={addPlaceholder}
              maxLength={40}
              className="min-h-[38px] w-32 bg-transparent px-1 text-[14px] text-ink outline-none placeholder:text-faint"
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={submitAdd}
              disabled={!addText.trim()}
              className="min-h-[34px] rounded-lg bg-gold/[0.2] px-2.5 text-[13px] font-semibold text-gold-deep transition-colors hover:bg-gold/[0.28] disabled:opacity-40 dark:text-gold"
            >
              Add
            </button>
          </div>
        ) : editMode ? (
          <button
            type="button"
            onClick={(e) => {
              haptic.selection();
              setAdding(true);
              onRevealElement?.(e.currentTarget);
            }}
            className="db-touch-44 inline-flex min-h-[44px] select-none items-center gap-1.5 rounded-[13px] border border-dashed border-line-strong/70 bg-transparent px-3 text-[13.5px] font-medium text-muted outline-none transition-colors hover:border-gold/55 hover:bg-gold/[0.06] hover:text-ink focus-visible:ring-2 focus-visible:ring-gold dark:border-white/[0.14]"
          >
            <IconPlus className="h-3.5 w-3.5" />
            <span>Add option</span>
          </button>
        ) : null}
      </div>

      {addError && <p className="text-[13px] text-loss">{addError}</p>}
    </div>
  );
}

/* --------------------- Single-Scroll Container Helpers --------------------- */

function findScrollableAncestor(el: HTMLElement | null): HTMLElement | null {
  let node = el?.parentElement ?? null;
  while (node && node !== document.body) {
    const style = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 2) {
      return node;
    }
    node = node.parentElement;
  }
  return document.scrollingElement instanceof HTMLElement ? document.scrollingElement : null;
}

function findNearestFooter(root: HTMLElement | null): HTMLElement | null {
  if (!root || typeof document === "undefined") return null;
  const scope = root.closest("form, [role='dialog'], .eb-embed-flow") ?? document.body;
  return scope.querySelector("footer");
}

function scrollElementClearOfFooter(
  el: HTMLElement | null,
  root: HTMLElement | null,
  reduceMotion: boolean,
) {
  if (!el || typeof window === "undefined") return;
  const scroller = findScrollableAncestor(el);
  if (!scroller) return;
  const footer = findNearestFooter(root);
  const scrollerRect = scroller.getBoundingClientRect();
  const footerTop = footer ? footer.getBoundingClientRect().top : scrollerRect.bottom;
  const visibleBottom = Math.min(scrollerRect.bottom, footerTop) - FOOTER_CLEARANCE_GAP;
  const elRect = el.getBoundingClientRect();
  if (elRect.bottom > visibleBottom) {
    const delta = elRect.bottom - visibleBottom;
    scroller.scrollBy({
      top: delta,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  }
}

/* --------------------- Compact Horizontal Category Tile (Part 3b/3d/3e) --------------------- */

function CompactHorizontalTile({
  tileKey,
  title,
  tag,
  icon,
  accentColor = "gold",
  summary,
  filled,
  editMode = false,
  canEdit = false,
  canDelete = false,
  isDragging = false,
  isDropTarget = false,
  wiggleIndex = 0,
  onClick,
  onEnterEditMode,
  onDeleteRequest,
  onKeyReorder,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  buttonRef,
}: {
  tileKey: string;
  title: string;
  tag?: string;
  icon: DailyBiasIconId;
  accentColor?: DailyBiasAccentId;
  summary: string | null;
  filled: boolean;
  editMode?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  wiggleIndex?: number;
  onClick: () => void;
  onEnterEditMode?: () => void;
  onDeleteRequest?: () => void;
  onKeyReorder?: (delta: -1 | 1) => void;
  onDragStart?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragLeave?: () => void;
  onDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
  buttonRef?: (el: HTMLButtonElement | null) => void;
}) {
  const reduce = useReducedMotion();
  const hue = getConceptHue(tileKey, accentColor);
  const hasSummary = Boolean(summary);
  const longPressRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);

  const clearLP = () => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  };

  useEffect(() => clearLP, []);

  return (
    <div
      draggable={editMode && canEdit}
      onDragStart={editMode && canEdit ? onDragStart : undefined}
      onDragOver={editMode && canEdit ? onDragOver : undefined}
      onDragLeave={editMode && canEdit ? onDragLeave : undefined}
      onDrop={editMode && canEdit ? onDrop : undefined}
      onDragEnd={editMode && canEdit ? onDragEnd : undefined}
      style={
        editMode && canEdit && !reduce
          ? { animationDelay: `${(wiggleIndex % 5) * -0.07}s` }
          : undefined
      }
      className={cn(
        "group/tile relative h-full rounded-[16px] transition-opacity duration-150",
        editMode && canEdit && !reduce && "db-tile-wiggle",
        editMode && canEdit && reduce && "ring-1 ring-dashed ring-gold/60",
        isDragging && "opacity-40",
        isDropTarget && "ring-2 ring-gold ring-offset-2 ring-offset-canvas",
      )}
    >
      <motion.button
        ref={buttonRef}
        type="button"
        data-tile-key={tileKey}
        data-tile-state={editMode ? "editing" : filled ? "filled" : "idle"}
        onClick={() => {
          if (longPressedRef.current) {
            longPressedRef.current = false;
            return;
          }
          haptic.selection();
          onClick();
        }}
        onKeyDown={
          onKeyReorder
            ? (e) => {
                if (!e.altKey) return;
                if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault();
                  e.stopPropagation();
                  onKeyReorder(-1);
                } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault();
                  e.stopPropagation();
                  onKeyReorder(1);
                }
              }
            : undefined
        }
        onContextMenu={
          !editMode && canEdit && onEnterEditMode
            ? (e) => {
                e.preventDefault();
                haptic.selection();
                onEnterEditMode();
              }
            : undefined
        }
        onPointerDown={
          !editMode && canEdit && onEnterEditMode
            ? () => {
                longPressedRef.current = false;
                clearLP();
                longPressRef.current = window.setTimeout(() => {
                  longPressedRef.current = true;
                  haptic.selection();
                  onEnterEditMode();
                }, 480);
              }
            : undefined
        }
        onPointerUp={clearLP}
        onPointerLeave={clearLP}
        whileHover={reduce ? undefined : { y: -1.5 }}
        whileTap={reduce ? undefined : { scale: 0.98, y: 0 }}
        transition={SPRING_PRESS}
        style={WEBKIT_BLUR_MD}
        className={cn(
          "db-touch-44 relative flex h-full min-h-[62px] w-full items-center gap-2.5 overflow-hidden rounded-[18px] border px-3 py-2.5 text-left outline-none",
          "before:pointer-events-none before:absolute before:inset-x-3 before:top-0 before:h-px before:bg-gradient-to-r before:from-transparent before:via-white/[0.12] before:to-transparent",
          "transition-[border-color,background-color,box-shadow,filter] duration-200 focus-visible:ring-2 focus-visible:ring-gold",
          editMode && canEdit
            ? "cursor-grab border-gold/45 bg-raised/92 active:cursor-grabbing dark:bg-[#191820]/94"
            : filled
              ? hue.cardFilled
              : "border-line/80 bg-raised/85 shadow-[0_4px_14px_-10px_rgba(0,0,0,0.22),inset_0_1px_0_rgba(255,255,255,0.06)] hover:border-line-strong hover:bg-raised dark:border-white/[0.075] dark:bg-white/[0.035] dark:hover:border-white/[0.15] dark:hover:bg-white/[0.055]",
        )}
      >
        <motion.span
          layoutId={reduce || editMode ? undefined : `db-focus-icon-${tileKey}`}
          className={cn(
            "grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border transition-all duration-200",
            filled ? hue.tileActive : hue.tile,
          )}
        >
          <DailyBiasIcon id={icon} className="h-4 w-4" />
        </motion.span>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <motion.p
              layoutId={reduce || editMode ? undefined : `db-focus-title-${tileKey}`}
              className="line-clamp-2 text-[13px] font-semibold leading-[1.2] tracking-[-0.015em] text-ink"
            >
              {title}
            </motion.p>
            {!editMode && tag && !filled && (
              <span className="shrink-0 rounded bg-ink/[0.06] px-1 py-0.5 text-[10.5px] font-medium leading-none text-faint dark:bg-white/[0.06]">
                {tag}
              </span>
            )}
          </div>
          {(hasSummary || (editMode && canEdit)) && (
            <p
              className={cn(
                "mt-0.5 truncate text-[12px] leading-tight",
                hasSummary ? cn("font-medium", hue.accentText) : "text-faint",
              )}
            >
              {editMode && canEdit ? "Tap to edit" : summary}
            </p>
          )}
        </div>

        <div className="shrink-0">
          {editMode && canEdit ? (
            <span className="grid h-7 w-6 place-items-center text-muted" aria-hidden>
              <IconGrip className="h-4 w-4" />
            </span>
          ) : filled ? (
            <motion.span
              initial={reduce ? false : { scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={SPRING_CHECK}
              className={cn("grid h-5 w-5 place-items-center rounded-full", hue.checkBadge)}
              aria-label="Filled"
            >
              <IconCheck className="h-3 w-3" />
            </motion.span>
          ) : null}
        </div>
      </motion.button>

      {/* iOS-style − delete badge pops in with spring overshoot ONLY in edit mode */}
      <AnimatePresence>
        {editMode && canDelete && onDeleteRequest && (
          <motion.button
            key={`del-${tileKey}`}
            type="button"
            aria-label={`Delete ${title}`}
            title={`Delete ${title}`}
            initial={reduce ? { opacity: 0 } : { scale: 0.3, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { scale: 0.3, opacity: 0 }}
            transition={reduce ? { duration: 0.1 } : { type: "spring", stiffness: 520, damping: 24, mass: 0.6 }}
            onClick={(e) => {
              e.stopPropagation();
              haptic.selection();
              onDeleteRequest();
            }}
            className="absolute -top-1.5 -left-1.5 z-10 grid h-6 w-6 place-items-center rounded-full border border-white/25 bg-loss text-white shadow-md transition-transform hover:scale-110 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-loss"
          >
            <span className="text-[14px] font-bold leading-none">−</span>
          </motion.button>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Dashed/ghost "+ New" tile — shown ONLY in Edit Mode at the end of the grid. */
function NewCategoryTile({ onClick }: { onClick: () => void }) {
  const reduce = useReducedMotion();
  return (
    <motion.button
      type="button"
      initial={reduce ? { opacity: 0 } : { scale: 0.92, opacity: 0 }}
      animate={reduce ? { opacity: 1 } : { scale: 1, opacity: 1 }}
      exit={reduce ? { opacity: 0 } : { scale: 0.92, opacity: 0 }}
      transition={reduce ? { duration: 0.12 } : SPRING_PANEL}
      onClick={() => {
        haptic.selection();
        onClick();
      }}
      whileHover={reduce ? undefined : { y: -1 }}
      whileTap={reduce ? undefined : { scale: 0.97, y: 0 }}
      className={cn(
        "db-touch-44 group flex h-full min-h-[68px] w-full items-center justify-center gap-2 rounded-[16px] border border-dashed border-gold/55 bg-gold/[0.04] px-3 py-2 text-center outline-none",
        "transition-colors duration-200 hover:border-gold hover:bg-gold/[0.09] focus-visible:ring-2 focus-visible:ring-gold",
      )}
    >
      <span className="grid h-8 w-8 place-items-center rounded-[10px] bg-gold/[0.14] text-gold-deep dark:text-gold">
        <IconPlus />
      </span>
      <span className="text-[14px] font-semibold text-gold-deep dark:text-gold">+ New</span>
    </motion.button>
  );
}

/* --------------------- Compact Tile Edit Sheet (Rename, Icon, Color, Visible/Hidden) --------------------- */

function CompactTileEditSheet({
  category,
  usedCount,
  initialMode = "edit",
  onClose,
  onSaveMeta,
  onDelete,
}: {
  category: DailyBiasCategoryConfig;
  usedCount: number;
  initialMode?: "edit" | "confirmDelete";
  onClose: () => void;
  onSaveMeta: (patch: { label?: string; icon?: DailyBiasIconId; accentColor?: DailyBiasAccentId; hidden?: boolean }) => void;
  onDelete: () => void;
}) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<"edit" | "confirmDelete">(initialMode);
  const [nameDraft, setNameDraft] = useState(category.label);
  const [iconDraft, setIconDraft] = useState<DailyBiasIconId>(category.icon ?? "spark");
  const [accentDraft, setAccentDraft] = useState<DailyBiasAccentId>(category.accentColor ?? "gold");
  const [hiddenDraft, setHiddenDraft] = useState<boolean>(category.tier === "hidden");

  const acc = DAILY_BIAS_ACCENTS[accentDraft];

  const handleSave = () => {
    const clean = nameDraft.trim();
    if (!clean) return;
    haptic.selection();
    onSaveMeta({
      label: clean,
      icon: iconDraft,
      accentColor: accentDraft,
      hidden: hiddenDraft,
    });
    onClose();
  };

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.985 }}
      transition={reduce ? { duration: 0.12 } : SPRING_PANEL}
      style={WEBKIT_BLUR_XL}
      className="space-y-3 rounded-[18px] border border-gold/40 bg-raised/98 p-3.5 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.52),inset_0_1px_0_rgba(255,255,255,0.08)] dark:bg-[#17171e]/98"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[9px]", acc.iconBg, acc.iconText)}>
            <DailyBiasIcon id={iconDraft} className="h-4 w-4" />
          </span>
          <span className="truncate text-[15px] font-semibold text-ink">
            {mode === "confirmDelete" ? `Delete ${category.label}` : `Edit ${category.label}`}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="db-touch-44 min-h-[44px] rounded-xl px-3 text-[13.5px] font-medium text-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>

      {mode === "confirmDelete" ? (
        <div className="space-y-2.5 rounded-2xl border border-loss/40 bg-loss/[0.08] p-3">
          <p className="text-[14px] font-semibold text-ink">
            Delete &ldquo;{category.label}&rdquo;?
          </p>
          <p className="text-[13px] text-muted">
            {usedCount > 0
              ? `Used in ${usedCount} saved ${usedCount === 1 ? "entry" : "entries"}. Old entries stay readable through their saved label snapshots.`
              : "You can restore built-in categories anytime via Edit → Advanced → Reset to defaults. Saved entries stay readable."}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="db-touch-44 min-h-[44px] rounded-xl px-3.5 text-[14px] font-medium text-muted hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                onDelete();
                onClose();
              }}
              className="db-touch-44 min-h-[44px] rounded-xl bg-loss px-4 text-[14px] font-semibold text-white"
            >
              Delete
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            <label htmlFor={`edit-cat-name-${category.id}`} className="px-0.5 text-[13px] font-medium text-muted">
              Name
            </label>
            <input
              id={`edit-cat-name-${category.id}`}
              autoFocus
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && nameDraft.trim()) {
                  e.preventDefault();
                  handleSave();
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  onClose();
                }
              }}
              maxLength={40}
              className="min-h-[44px] w-full rounded-xl border border-gold/55 bg-surface px-3.5 text-[15px] font-medium text-ink outline-none focus:ring-2 focus:ring-gold/25"
            />
          </div>

          <div className="space-y-1.5">
            <span className="px-0.5 text-[13px] font-medium text-muted">Visibility</span>
            <InsetSegmented
              label="Category visibility"
              layoutId={`db-edit-vis-${category.id}`}
              value={hiddenDraft ? "hidden" : "visible"}
              options={[
                { id: "visible", label: "Visible" },
                { id: "hidden", label: "Hidden" },
              ]}
              onChange={(v) => {
                if (v) setHiddenDraft(v === "hidden");
              }}
            />
          </div>

          <div className="space-y-2">
            <span className="px-0.5 text-[13px] font-medium text-muted">Icon</span>
            <div className="grid grid-cols-6 gap-1.5">
              {DAILY_BIAS_ICON_LIST.map((item) => {
                const active = iconDraft === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    onClick={() => {
                      haptic.selection();
                      setIconDraft(item.id);
                    }}
                    className={cn(
                      "db-touch-44 grid h-11 place-items-center rounded-xl border outline-none transition-all",
                      active
                        ? cn("border-gold/60 shadow-sm", acc.iconBg, acc.iconText)
                        : "border-line/70 bg-surface/70 text-muted hover:text-ink dark:bg-white/[0.03]",
                    )}
                  >
                    <DailyBiasIcon id={item.id} className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="px-0.5 text-[13px] font-medium text-muted">Color</span>
            <div className="flex flex-wrap items-center gap-2">
              {DAILY_BIAS_ACCENT_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={c.label}
                  onClick={() => {
                    haptic.selection();
                    setAccentDraft(c.id);
                  }}
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-full outline-none",
                    accentDraft === c.id
                      ? "ring-2 ring-gold ring-offset-2 ring-offset-raised"
                      : "opacity-80 hover:opacity-100",
                  )}
                >
                  <span className={cn("h-5 w-5 rounded-full", c.swatch)} />
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            {category.id !== "htf_bias" ? (
              <button
                type="button"
                onClick={() => {
                  if (usedCount > 0 || category.builtIn) {
                    setMode("confirmDelete");
                  } else {
                    haptic.selection();
                    onDelete();
                    onClose();
                  }
                }}
                className="db-touch-44 min-h-[44px] rounded-xl px-3 text-[13.5px] font-semibold text-loss hover:bg-loss/10"
              >
                Delete
              </button>
            ) : (
              <span />
            )}

            <button
              type="button"
              disabled={!nameDraft.trim()}
              onClick={handleSave}
              className="db-touch-44 min-h-[44px] rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-5 text-[14px] font-semibold text-on-gold shadow-[0_6px_14px_-6px_var(--gold-strong)] transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-35"
            >
              Save
            </button>
          </div>
        </>
      )}
    </motion.div>
  );
}

/* --------------------- Quick Create Category Sheet (No placement picker in UI) --------------------- */

function QuickCreateCategorySheet({
  onCancel,
  onCreate,
}: {
  onCancel: () => void;
  onCreate: (input: {
    label: string;
    icon: DailyBiasIconId;
    accentColor: DailyBiasAccentId;
    tier: "quick";
    select: "single" | "multi";
    options: string[];
    enableStates: boolean;
  }) => void;
}) {
  const reduce = useReducedMotion();
  const [label, setLabel] = useState("");
  const [select, setSelect] = useState<"single" | "multi">("single");
  const [optionInput, setOptionInput] = useState("");
  const [optionTags, setOptionTags] = useState<string[]>([]);
  const [enableStates, setEnableStates] = useState(false);
  const [showStyle, setShowStyle] = useState(false);
  const [icon, setIcon] = useState<DailyBiasIconId>("spark");
  const [accentColor, setAccentColor] = useState<DailyBiasAccentId>("gold");

  const commitOptionTokens = (raw: string) => {
    const parsed = parseQuickOptionsText(raw);
    if (parsed.length === 0) return;
    setOptionTags((prev) => parseQuickOptionsText([...prev, ...parsed].join(",")));
    setOptionInput("");
  };

  const handleSubmit = () => {
    const clean = label.trim();
    if (!clean) return;
    const allOpts = parseQuickOptionsText([...optionTags, ...parseQuickOptionsText(optionInput)].join(","));
    haptic.selection();
    onCreate({
      label: clean,
      icon,
      accentColor,
      tier: "quick",
      select,
      options: allOpts,
      enableStates,
    });
  };

  const acc = DAILY_BIAS_ACCENTS[accentColor];

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.985 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.985 }}
      transition={reduce ? { duration: 0.14 } : SPRING_PANEL}
      style={WEBKIT_BLUR_XL}
      className="space-y-3.5 rounded-[20px] border border-gold/40 bg-raised/98 p-4 shadow-[0_16px_38px_-14px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.08)] dark:bg-[#17171e]/98"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-[10px]", acc.iconBg, acc.iconText)}>
            <DailyBiasIcon id={icon} className="h-4 w-4" />
          </span>
          <h3 className="text-[16px] font-semibold tracking-[-0.015em] text-ink">New category</h3>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="db-touch-44 min-h-[44px] rounded-xl px-3 text-[13.5px] font-medium text-muted hover:text-ink"
        >
          Cancel
        </button>
      </div>

      <input
        autoFocus
        value={label}
        onChange={(e) => setLabel(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            handleSubmit();
          }
        }}
        placeholder="Name (e.g. RTH ORG, News Catalyst)…"
        maxLength={40}
        className="min-h-[44px] w-full rounded-xl border border-line/85 bg-surface px-3.5 text-[15px] font-medium text-ink outline-none placeholder:text-faint focus:border-gold/60 focus:ring-2 focus:ring-gold/20"
      />

      <div className="space-y-1">
        <span className="px-0.5 text-[13px] font-medium text-muted">Selection</span>
        <InsetSegmented
          label="Selection style"
          layoutId="db-qc-select"
          value={select}
          options={[
            { id: "single", label: "Single" },
            { id: "multi", label: "Multi" },
          ]}
          onChange={(v) => v && setSelect(v)}
        />
      </div>

      <div className="space-y-2">
        <span className="px-0.5 text-[13px] font-medium text-muted">Options (Enter or comma)</span>
        {optionTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {optionTags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-full border border-gold/40 bg-gold/[0.12] px-2.5 py-1 text-[13px] font-medium text-gold-deep dark:text-gold"
              >
                <span>{tag}</span>
                <button
                  type="button"
                  aria-label={`Remove ${tag}`}
                  onClick={() => setOptionTags((prev) => prev.filter((x) => x !== tag))}
                  className="ml-0.5 opacity-70 hover:opacity-100"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
        <input
          value={optionInput}
          onChange={(e) => {
            const val = e.target.value;
            if (val.includes(",")) {
              commitOptionTokens(val);
            } else {
              setOptionInput(val);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              if (optionInput.trim()) {
                commitOptionTokens(optionInput);
              } else if (label.trim()) {
                handleSubmit();
              }
            } else if (e.key === "Escape") {
              e.stopPropagation();
              onCancel();
            }
          }}
          placeholder="Above ORG, Below ORG, Inside ORG…"
          className="min-h-[44px] w-full rounded-xl border border-line/85 bg-surface px-3.5 text-[14.5px] text-ink outline-none placeholder:text-faint focus:border-gold/60 focus:ring-2 focus:ring-gold/20"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-ink/[0.03] px-3 py-2 dark:bg-white/[0.03]">
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setShowStyle((v) => !v);
          }}
          className="inline-flex min-h-[36px] items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink"
        >
          <span>Icon &amp; color</span>
          <IconChevron open={showStyle} className="h-3.5 w-3.5" />
        </button>

        <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] font-medium text-muted">
          <input
            type="checkbox"
            checked={enableStates}
            onChange={(e) => setEnableStates(e.target.checked)}
            className="h-4 w-4 rounded accent-[#d8b36a]"
          />
          <span>Per-option states</span>
        </label>
      </div>

      <AnimatePresence initial={false}>
        {showStyle && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1, transition: reduce ? { duration: 0.12 } : SPRING_PANEL }}
            exit={{ height: 0, opacity: 0, transition: { duration: 0.14 } }}
            className="space-y-2.5 overflow-hidden"
          >
            <div className="grid grid-cols-6 gap-1.5">
              {DAILY_BIAS_ICON_LIST.map((item) => {
                const active = icon === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={item.label}
                    onClick={() => {
                      haptic.selection();
                      setIcon(item.id);
                    }}
                    className={cn(
                      "db-touch-44 grid h-11 place-items-center rounded-xl border outline-none transition-all",
                      active
                        ? cn("border-gold/60 shadow-sm", acc.iconBg, acc.iconText)
                        : "border-line/70 bg-surface/70 text-muted hover:text-ink dark:bg-white/[0.03]",
                    )}
                  >
                    <DailyBiasIcon id={item.id} className="h-4 w-4" />
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {DAILY_BIAS_ACCENT_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  aria-label={c.label}
                  onClick={() => {
                    haptic.selection();
                    setAccentColor(c.id);
                  }}
                  className={cn(
                    "grid h-8 w-8 place-items-center rounded-full outline-none transition-transform",
                    accentColor === c.id ? "ring-2 ring-gold ring-offset-2 ring-offset-raised" : "opacity-80 hover:opacity-100",
                  )}
                >
                  <span className={cn("h-5 w-5 rounded-full", c.swatch)} />
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex justify-end gap-2 pt-0.5">
        <button
          type="button"
          disabled={!label.trim()}
          onClick={handleSubmit}
          className="db-touch-44 min-h-[44px] rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-5 text-[14.5px] font-semibold text-on-gold shadow-[0_6px_14px_-6px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)] transition-all hover:brightness-110 active:scale-[0.97] disabled:opacity-35"
        >
          Create &amp; open
        </button>
      </div>
    </motion.div>
  );
}

/* --------------------- Bird's-Eye Summary Ring & Card (Part 4) --------------------- */

function SummaryProgressRing({ filled, total }: { filled: number; total: number }) {
  const ratio = total > 0 ? Math.min(1, filled / total) : 0;
  const r = 17;
  const c = 2 * Math.PI * r;
  const dashOffset = c * (1 - ratio);

  return (
    <div
      className="relative grid h-11 w-11 shrink-0 place-items-center"
      aria-label={`${filled} of ${total} categories filled`}
    >
      <svg viewBox="0 0 42 42" className="h-11 w-11 -rotate-90" aria-hidden>
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          className="text-line/70 dark:text-white/[0.1]"
        />
        <circle
          cx="21"
          cy="21"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={dashOffset}
          className="text-gold-strong transition-[stroke-dashoffset] duration-300 ease-out"
        />
      </svg>
      <span className="absolute text-[11px] font-bold tabular-nums tracking-[-0.02em] text-ink">
        {filled}/{total}
      </span>
    </div>
  );
}

function SummaryCategoryCard({
  tileKey,
  title,
  icon,
  accentColor,
  value,
  index,
  onFocus,
}: {
  tileKey: string;
  title: string;
  icon: DailyBiasIconId;
  accentColor: DailyBiasAccentId;
  value: string | null;
  index: number;
  onFocus: () => void;
}) {
  const reduce = useReducedMotion();
  const [expanded, setExpanded] = useState(false);
  const hue = getConceptHue(tileKey, accentColor);
  const isLong = Boolean(value && value.length > 78);

  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={reduce ? { duration: 0.1 } : { duration: 0.2, delay: Math.min(index * 0.03, 0.32), ease: [0.22, 1, 0.36, 1] }}
      className={cn(
        "group relative rounded-[16px] border transition-colors",
        value
          ? hue.cardFilled
          : "border-dashed border-line/70 bg-surface/55 hover:border-line-strong dark:border-white/[0.09] dark:bg-white/[0.02]",
      )}
    >
      <button
        type="button"
        data-summary-key={tileKey}
        onClick={() => {
          haptic.selection();
          onFocus();
        }}
        className="db-touch-44 flex w-full items-start gap-2.5 rounded-[16px] px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-gold"
      >
        <motion.span
          layoutId={reduce ? undefined : `db-focus-icon-${tileKey}`}
          className={cn(
            "mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border",
            value ? hue.tileActive : hue.tile,
          )}
        >
          <DailyBiasIcon id={icon} className="h-3.5 w-3.5" />
        </motion.span>
        <div className="min-w-0 flex-1">
          <motion.p
            layoutId={reduce ? undefined : `db-focus-title-${tileKey}`}
            className="text-[13px] font-semibold leading-tight tracking-[-0.01em] text-muted"
          >
            {title}
          </motion.p>
          <p
            className={cn(
              "mt-0.5 text-[13.5px] leading-snug break-words",
              !expanded && "line-clamp-3",
              value ? "font-medium text-ink" : "italic text-faint",
            )}
          >
            {value ?? "Not set"}
          </p>
        </div>
      </button>

      {isLong && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            haptic.selection();
            setExpanded((v) => !v);
          }}
          className="px-3 pb-1.5 text-[12px] font-semibold text-gold-deep hover:underline dark:text-gold"
        >
          {expanded ? "less" : "more"}
        </button>
      )}
    </motion.div>
  );
}

/**
 * iOS Settings-style Inset Grouped List container with hairline dividers & staggered row entry.
 */
function InsetGroup({
  title,
  badge,
  children,
  index = 0,
}: {
  title?: string;
  badge?: React.ReactNode;
  children: React.ReactNode;
  index?: number;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
      transition={reduce ? { duration: 0.12 } : { duration: 0.22, delay: index * 0.03, ease: [0.22, 1, 0.36, 1] }}
      className="space-y-1.5"
    >
      {(title || badge) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          {title && <p className="text-[13px] font-medium text-muted">{title}</p>}
          {badge}
        </div>
      )}
      <div className="divide-y divide-line-soft/75 overflow-hidden rounded-[16px] border border-line/75 bg-surface/80 dark:border-white/[0.07] dark:bg-white/[0.028]">
        {children}
      </div>
    </motion.div>
  );
}

function RememberedBadge({ label = "Remembered" }: { label?: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gold/[0.14] px-2.5 py-0.5 text-[13px] font-medium text-gold-deep dark:text-gold">
      <span className="h-1.5 w-1.5 rounded-full bg-gold-strong" aria-hidden />
      {label}
    </span>
  );
}

function InsetInput({
  value,
  onChange,
  placeholder,
  label,
  onKeyDown,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  label?: string;
  onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <div className="space-y-1.5 px-3.5 py-3">
      {label && <p className="text-[13px] font-medium text-muted">{label}</p>}
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        maxLength={140}
        className="min-h-[44px] w-full rounded-xl border border-line/85 bg-raised/90 px-3.5 text-[15px] text-ink outline-none transition-colors placeholder:text-faint focus:border-gold/60 focus:ring-2 focus:ring-gold/20"
      />
    </div>
  );
}

/* --------------------------------- constants --------------------------------- */

const SMT_DIRECTIONS: { id: SmtDirection; label: string }[] = [
  { id: "bullish", label: "Bullish" },
  { id: "bearish", label: "Bearish" },
  { id: "developing", label: "Developing" },
  { id: "none", label: "No SMT" },
];

const SMT_DEVELOPING_STATUSES: { id: SmtDevelopingStatus; label: string }[] = [
  { id: "forming_at_level", label: "Forming at level" },
  { id: "awaiting_sweep", label: "Awaiting sweep" },
  { id: "unconfirmed", label: "Unconfirmed" },
];

const DEALING_ZONES: { id: string; label: string }[] = [
  { id: "premium", label: "Premium" },
  { id: "equilibrium", label: "Equilibrium" },
  { id: "discount", label: "Discount" },
];

const PRIMARY_EXECUTION_STATES = PLAN_EMOTIONS.slice(0, 6);
const MORE_EXECUTION_STATES = PLAN_EMOTIONS.slice(6);
const formatExecutionState = (e: string) =>
  e.toUpperCase() === "FOMO" ? "FOMO" : e.charAt(0).toUpperCase() + e.slice(1).toLowerCase();

type DetailKey =
  | "market_phase"
  | "large_smt"
  | "small_smt"
  | "liquidity"
  | "pd_arrays"
  | "ny_manipulation"
  | "execution_state"
  | string;

/* --------------------------------- main component --------------------------------- */

export function DailyBiasPanel({
  analysis,
  onChangeAnalysis,
  quickRead,
  onChangeQuickRead,
  config,
  onSaveConfig,
  historicalReads,
  embedded = false,
  executionState,
  onChangeExecutionState,
  executionStateNote,
  onChangeExecutionStateNote,
  onFocusModeChange,
}: {
  analysis: DailyBiasAnalysis;
  onChangeAnalysis: (next: DailyBiasAnalysis) => void;
  quickRead: string;
  onChangeQuickRead: (v: string) => void;
  config?: DailyBiasConfig;
  onSaveConfig: (next: DailyBiasConfig) => void;
  historicalReads?: Array<DailyBiasRead | null | undefined>;
  embedded?: boolean;
  executionState?: string;
  onChangeExecutionState?: (v: string) => void;
  executionStateNote?: string;
  onChangeExecutionStateNote?: (v: string) => void;
  onFocusModeChange?: (active: boolean) => void;
}) {
  const reduce = useReducedMotion();
  const cfg = useMemo(() => resolveDailyBiasConfig(config), [config]);
  const learnedDefaults = useMemo(
    () => resolveEffectiveLearnedDefaults(cfg, historicalReads),
    [cfg, historicalReads],
  );
  const lastUsedRead = useMemo(() => getLastUsedDailyBiasRead(historicalReads), [historicalReads]);
  const read = analysis.current;

  // Container-aware layout measurement (ResizeObserver)
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(0);
  const [footerHeight, setFooterHeight] = useState<number>(FOOTER_FALLBACK_HEIGHT);
  const [stickyTopOffset, setStickyTopOffset] = useState<number>(0);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = el.getBoundingClientRect().width;
      if (w > 0) setContainerWidth(w);
    };
    measure();
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        if (entry.contentRect.width > 0) setContainerWidth(entry.contentRect.width);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Measure nearest modal/embed Continue footer & sticky header height dynamically for Part 1
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const footer = findNearestFooter(el);
    const scope = el.closest("form, [role='dialog'], .eb-embed-flow") ?? document.body;
    const header = scope.querySelector("header");
    const updateChromeMetrics = () => {
      if (footer) {
        const h = Math.ceil(footer.getBoundingClientRect().height);
        if (h > 0) setFooterHeight(h);
      } else {
        setFooterHeight(FOOTER_FALLBACK_HEIGHT);
      }
      if (embedded) {
        setStickyTopOffset(0);
      } else if (header) {
        const scroller = findScrollableAncestor(el);
        const headerInSameScroller = Boolean(scroller && scroller.contains(header));
        const hh = Math.ceil(header.getBoundingClientRect().height);
        setStickyTopOffset(headerInSameScroller && hh > 0 ? hh : 0);
      } else {
        setStickyTopOffset(0);
      }
    };
    updateChromeMetrics();
    const ro = new ResizeObserver(updateChromeMetrics);
    if (footer) ro.observe(footer);
    if (header) ro.observe(header);
    return () => ro.disconnect();
  }, [embedded]);

  const layoutTier: LayoutTier = useMemo(() => {
    if (containerWidth === 0) return embedded ? "compact" : "full";
    if (containerWidth < COMPACT_MAX_WIDTH) return "compact";
    if (!embedded && containerWidth >= 500) return "full";
    if (containerWidth < MEDIUM_MAX_WIDTH) return "medium";
    return "full";
  }, [containerWidth, embedded]);

  const isCompact = layoutTier === "compact";
  const iconsOnlyBias = containerWidth > 0 && containerWidth < ICONS_ONLY_BIAS_MAX_WIDTH;

  const [rememberedFlags, setRememberedFlags] = useState<{
    largePair?: boolean;
    largeTf?: boolean;
    smallPair?: boolean;
    smallType?: boolean;
  }>({});
  const [appliedLastFlash, setAppliedLastFlash] = useState(false);

  // Live NY session badge
  const [session, setSession] = useState(() => classifyNySession());
  useEffect(() => {
    const id = window.setInterval(() => setSession(classifyNySession()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  // Pass 5 Modes: Plan | Summary, Overview Edit Mode, Focus Mode (+ return target)
  const [viewMode, setViewMode] = useState<ViewMode>("plan");
  const [overviewEditMode, setOverviewEditMode] = useState(false);
  const [activeDetail, setActiveDetail] = useState<DetailKey | null>(null);
  const [focusReturnView, setFocusReturnView] = useState<ViewMode>("plan");
  const [panelEditMode, setPanelEditMode] = useState(false);
  const [focusAddOptionFor, setFocusAddOptionFor] = useState<string | null>(null);

  // Notify parent (PlanTradeFlow) so "What's the plan?" title/subtitle collapse during Focus Mode
  useEffect(() => {
    onFocusModeChange?.(Boolean(activeDetail));
  }, [activeDetail, onFocusModeChange]);

  // Inline sub-group creation state inside custom category detail panels
  const [addingSubGroupFor, setAddingSubGroupFor] = useState<string | null>(null);
  const [newSubGroupName, setNewSubGroupName] = useState("");
  const [newSubGroupSelect, setNewSubGroupSelect] = useState<"single" | "multi">("multi");
  const [newSubGroupStates, setNewSubGroupStates] = useState(false);

  const [showStructuralLiq, setShowStructuralLiq] = useState(false);
  const [showMoreStates, setShowMoreStates] = useState(false);
  const [deliveryScenariosOpen, setDeliveryScenariosOpen] = useState(false);
  const [customizerOpen, setCustomizerOpen] = useState(false);

  // Quick Create & Compact Tile Edit Sheet state
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [editSheetTarget, setEditSheetTarget] = useState<{
    categoryId: string;
    initialMode: "edit" | "confirmDelete";
  } | null>(null);

  // Unified grid drag-and-drop state (Edit Mode)
  const [draggingCatId, setDraggingCatId] = useState<string | null>(null);
  const [dropTargetTileId, setDropTargetTileId] = useState<string | null>(null);

  // Focus Mode state & refs
  const [focusDir, setFocusDir] = useState<-1 | 0 | 1>(0);
  const [biasPopoverOpen, setBiasPopoverOpen] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const tileRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const focusCardRef = useRef<HTMLDivElement | null>(null);
  const railButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const announce = useCallback((msg: string) => {
    setLiveAnnouncement("");
    window.setTimeout(() => setLiveAnnouncement(msg), 20);
  }, []);

  const revealAboveFooter = useCallback(
    (el: HTMLElement | null) => {
      window.requestAnimationFrame(() => {
        scrollElementClearOfFooter(el, rootRef.current, Boolean(reduce));
      });
    },
    [reduce],
  );

  // Reset per-category focus edit mode & bias popover when switching or closing Focus Mode
  useEffect(() => {
    setPanelEditMode(false);
    setAddingSubGroupFor(null);
    setBiasPopoverOpen(false);
  }, [activeDetail]);

  // Auto-center active category in the Focus Mode rail
  useEffect(() => {
    if (!activeDetail) return;
    const btn = railButtonRefs.current[activeDetail];
    if (!btn || typeof btn.scrollIntoView !== "function") return;
    btn.scrollIntoView({
      behavior: reduce ? "auto" : "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [activeDetail, reduce]);

  const patchRead = useCallback(
    (patch: Partial<DailyBiasRead>) => {
      onChangeAnalysis({
        ...analysis,
        current: { ...read, ...patch },
        updatedAt: Date.now(),
      });
    },
    [analysis, onChangeAnalysis, read],
  );

  const executionStateBadge = executionState ? formatExecutionState(executionState) : null;
  const executionStateSummary = executionStateBadge
    ? executionStateNote?.trim()
      ? `${executionStateBadge} · ${executionStateNote.trim()}`
      : executionStateBadge
    : null;

  const hasRead = hasDailyBiasContent(read) || quickRead.trim().length > 0 || Boolean(executionState);
  const narrativeUpdated = hasNarrativeChanged(analysis.initialSnapshot?.read, read);

  // Unified ordered categories (Part 3a: Quick-placed first, then former More items; placement hidden from UI)
  const quickBiasCat = useMemo(
    () => cfg.categories.find((c) => c.id === "htf_bias" && c.tier !== "hidden") ?? null,
    [cfg.categories],
  );
  const visibleCategories = useMemo(() => getVisibleCategoriesInOrder(cfg), [cfg]);
  const hiddenCategories = useMemo(() => getHiddenCategories(cfg), [cfg]);

  const enabledOpts = (cat: DailyBiasCategoryConfig): DailyBiasOption[] =>
    (cat.options ?? []).filter((o) => o.enabled);

  const iconForBias = (o: DailyBiasOption) => {
    const id = o.id.toLowerCase();
    const l = o.label.toLowerCase();
    if (id === "bullish" || l.includes("bull")) return <IconArrowUpRight />;
    if (id === "bearish" || l.includes("bear")) return <IconArrowDownRight />;
    if (id === "neutral" || l.includes("neut")) return <IconNeutral />;
    return <IconUnclear />;
  };

  const activeLiquiditySide = inferLiquiditySide(read);

  const summaryForCategory = (cat: DailyBiasCategoryConfig, full = false): string | null => {
    if (cat.showInSummary === false) return null;
    switch (cat.id) {
      case "htf_bias":
        return read.dailyBias?.label ?? null;
      case "market_phase":
        if (!read.marketPhase) return null;
        return read.marketPhaseContext
          ? `${read.marketPhase.label} · ${read.marketPhaseContext.label}`
          : read.marketPhase.label;
      case "large_smt":
        return formatLargeSmtChip(read.largeSmt);
      case "small_smt":
        return formatSmallSmtChip(read.smallSmt);
      case "smt":
        return formatSmtCombinedSummary(read);
      case "liquidity":
        return formatLiquiditySummary(read.liquidity, activeLiquiditySide);
      case "pd_arrays":
        return formatPdArraysChip(read.pdArrays);
      case "ny_manipulation":
        return formatNyManipulationSummary(read.nyManipulation);
      case "htf_timeframes": {
        const tf = read.timeframes;
        const parts = [
          tf?.h4 ? `4H ${full ? tf.h4.label : tf.h4.label.slice(0, 4)}` : null,
          tf?.h1 ? `1H ${full ? tf.h1.label : tf.h1.label.slice(0, 4)}` : null,
          tf?.m15 ? `15M ${full ? tf.m15.label : tf.m15.label.slice(0, 4)}` : null,
        ].filter(Boolean);
        return parts.length ? parts.join(" · ") : null;
      }
      case "market_structure": {
        const tags = (read.structureTags ?? []).map((t) => t.label);
        if (read.dealingZone) tags.push(read.dealingZone.label);
        if (!tags.length) return null;
        if (full) return tags.join(", ");
        return tags.length > 2 ? `${tags.slice(0, 2).join(", ")} +${tags.length - 2}` : tags.join(", ");
      }
      case "po3":
        return read.po3?.label ?? null;
      case "session_context": {
        const tags = read.sessionTags ?? [];
        if (!tags.length) return null;
        if (full) return tags.map((t) => t.label).join(", ");
        return tags.length > 2
          ? `${tags.slice(0, 2).map((t) => t.label).join(", ")} +${tags.length - 2}`
          : tags.map((t) => t.label).join(", ");
      }
      case "first_pfvg": {
        const fp = read.firstPfvg;
        if (!fp) return null;
        const parts: string[] = [];
        if (fp.direction && fp.direction !== "none") parts.push(fp.direction === "bullish" ? "Bullish" : "Bearish");
        else if (fp.direction === "none") parts.push("None");
        if (fp.status) parts.push(fp.status === "inverted" ? "Inverted" : fp.status === "respected" ? "Respected" : "Testing CE");
        if (fp.anchor && (full || parts.length === 0)) parts.push(fp.anchor.label);
        if (fp.gapTags?.length) {
          parts.push(full ? fp.gapTags.map((g) => g.label).join(", ") : fp.gapTags[0]!.label);
        }
        return parts.length ? parts.join(" · ") : null;
      }
      case "delivery": {
        const d = read.delivery;
        if (!d) return null;
        if (full) {
          const parts = [
            d.drawOnLiquidity?.trim() ? `Draw: ${d.drawOnLiquidity.trim()}` : null,
            d.primaryTarget?.trim() ? `Target: ${d.primaryTarget.trim()}` : null,
            d.invalidation?.trim() ? `Invalidation: ${d.invalidation.trim()}` : null,
          ].filter(Boolean);
          return parts.length ? parts.join(" · ") : null;
        }
        return d.drawOnLiquidity?.trim() || d.primaryTarget?.trim() || d.invalidation?.trim() || null;
      }
      default:
        return formatCustomCategorySummary(read.custom?.[cat.id]);
    }
  };

  const largeSmt = read.largeSmt ?? { direction: null };
  const smallSmt = read.smallSmt ?? { direction: null, timeframe: "1M" as const, smtType: null };
  const largeTfs = cfg.largeSmtTimeframes.filter((o) => o.enabled);
  const smtPairs = cfg.smtPairs.filter((o) => o.enabled);
  const largeSmtActive = Boolean(largeSmt.direction && largeSmt.direction !== "none");
  const smallSmtActive = Boolean(smallSmt.direction && smallSmt.direction !== "none");

  const explicitPairOpt = cfg.defaultSmtPairId
    ? smtPairs.find((p) => p.id === cfg.defaultSmtPairId) ?? null
    : null;
  const explicitPairVal: LabeledValue | null = explicitPairOpt
    ? { id: explicitPairOpt.id, label: explicitPairOpt.label }
    : null;

  const largeSmtBadge = formatLargeSmtChip(read.largeSmt);
  const smallSmtBadge = formatSmallSmtChip(read.smallSmt);

  type TileDescriptor = {
    key: DetailKey;
    categoryId?: string;
    title: string;
    tag?: string;
    icon: DailyBiasIconId;
    accentColor: DailyBiasAccentId;
    summary: string | null;
    fullSummary: string | null;
    filled: boolean;
  };

  const toTileDescriptor = (cat: DailyBiasCategoryConfig): TileDescriptor => {
    if (cat.id === "large_smt") {
      return {
        key: "large_smt",
        categoryId: cat.id,
        title: cat.label,
        tag: "HTF",
        icon: cat.icon ?? "layers",
        accentColor: cat.accentColor ?? "violet",
        summary: largeSmtBadge,
        fullSummary: largeSmtBadge,
        filled: Boolean(largeSmtBadge),
      };
    }
    if (cat.id === "small_smt") {
      return {
        key: "small_smt",
        categoryId: cat.id,
        title: cat.label,
        tag: "1M",
        icon: cat.icon ?? "crosshair",
        accentColor: cat.accentColor ?? "sky",
        summary: smallSmtBadge,
        fullSummary: smallSmtBadge,
        filled: Boolean(smallSmtBadge),
      };
    }
    const sum = summaryForCategory(cat, false);
    const fullSum = summaryForCategory(cat, true);
    return {
      key: cat.id,
      categoryId: cat.id,
      title: cat.label,
      icon: cat.icon ?? "spark",
      accentColor: cat.accentColor ?? "gold",
      summary: sum,
      fullSummary: fullSum,
      filled: Boolean(sum) || isQuickCategoryComplete(cat.id, read, executionState),
    };
  };

  const allTiles = useMemo(() => {
    const tiles: TileDescriptor[] = visibleCategories.map(toTileDescriptor);
    if (onChangeExecutionState) {
      tiles.push({
        key: "execution_state",
        title: "Execution State",
        icon: "mind",
        accentColor: "gold",
        summary: executionStateBadge,
        fullSummary: executionStateSummary,
        filled: Boolean(executionStateBadge),
      });
    }
    return tiles;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleCategories, largeSmtBadge, smallSmtBadge, read, executionState, executionStateBadge, executionStateSummary, onChangeExecutionState]);

  const filledCount = useMemo(() => allTiles.filter((t) => t.filled).length, [allTiles]);
  const totalCount = allTiles.length;
  const railItems = allTiles;

  const enterFocusMode = useCallback(
    (key: DetailKey, returnTo: ViewMode = "plan") => {
      setEditSheetTarget(null);
      setQuickCreateOpen(false);
      setBiasPopoverOpen(false);
      setOverviewEditMode(false);
      setFocusReturnView(returnTo);
      setFocusDir(0);
      setActiveDetail(key);
      const match = railItems.find((r) => r.key === key);
      if (match) announce(`Focused ${match.title}`);
    },
    [railItems, announce],
  );

  const switchFocusCategory = useCallback(
    (nextKey: DetailKey) => {
      if (nextKey === activeDetail) return;
      const curIdx = railItems.findIndex((r) => r.key === activeDetail);
      const nextIdx = railItems.findIndex((r) => r.key === nextKey);
      setFocusDir(curIdx >= 0 && nextIdx >= 0 ? (nextIdx >= curIdx ? 1 : -1) : 1);
      setBiasPopoverOpen(false);
      setEditSheetTarget(null);
      const scroller = findScrollableAncestor(rootRef.current);
      if (scroller && scroller.scrollTop > 0) scroller.scrollTop = 0;
      setActiveDetail(nextKey);
      const match = railItems.find((r) => r.key === nextKey);
      if (match) announce(`Switched to ${match.title}`);
    },
    [activeDetail, railItems, announce],
  );

  const exitFocusMode = useCallback(() => {
    setBiasPopoverOpen(false);
    setEditSheetTarget(null);
    setPanelEditMode(false);
    setFocusDir(0);
    setActiveDetail(null);
    setViewMode(focusReturnView);
    const scroller = findScrollableAncestor(rootRef.current);
    if (scroller && scroller.scrollTop > 0) {
      scroller.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    }
    announce(focusReturnView === "summary" ? "Returned to Daily Bias summary" : "Returned to Daily Bias overview");
  }, [focusReturnView, reduce, announce]);

  // Done saves live and advances to NEXT UNFILLED category; after last, returns to origin view
  const handleFocusDone = useCallback(() => {
    haptic.selection();
    if (!activeDetail) return;
    if (focusReturnView === "summary") {
      exitFocusMode();
      return;
    }
    const nextUnfilled = getNextUnfilledCategory(railItems, activeDetail);
    if (nextUnfilled) {
      switchFocusCategory(nextUnfilled);
    } else {
      exitFocusMode();
    }
  }, [activeDetail, focusReturnView, railItems, switchFocusCategory, exitFocusMode]);

  // Keyboard-only tile reordering in overview (Alt/Option + Arrow keys)
  const handleKeyboardReorder = useCallback(
    (categoryId: string, delta: -1 | 1) => {
      const cat = cfg.categories.find((c) => c.id === categoryId);
      const res = reorderVisibleCategory(cfg, categoryId, delta);
      if (!res.moved) return;
      haptic.selection();
      onSaveConfig(res.config);
      if (cat) {
        announce(
          `Moved ${cat.label} ${delta < 0 ? "earlier" : "later"}, position ${res.newIndex + 1} of ${res.totalCount}`,
        );
      }
      window.setTimeout(() => {
        tileRefs.current[categoryId]?.focus();
      }, 30);
    },
    [cfg, onSaveConfig, announce],
  );

  // Capture-phase keyboard handler:
  // - Inside Focus Mode: blocks Cmd+Enter from advancing modal, arrows move rail, Esc exits edit mode first then focus mode
  // - Outside Focus Mode: Esc closes edit sheet / quick create / overview edit mode
  useEffect(() => {
    if (!activeDetail && !quickCreateOpen && !editSheetTarget && !overviewEditMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (activeDetail && (e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (biasPopoverOpen) setBiasPopoverOpen(false);
        else if (editSheetTarget) setEditSheetTarget(null);
        else if (quickCreateOpen) setQuickCreateOpen(false);
        else if (activeDetail && panelEditMode) setPanelEditMode(false);
        else if (activeDetail) exitFocusMode();
        else if (overviewEditMode) setOverviewEditMode(false);
        return;
      }

      if (activeDetail && !biasPopoverOpen && !editSheetTarget && !quickCreateOpen) {
        const target = e.target as HTMLElement | null;
        const isTyping =
          target &&
          (target.tagName === "INPUT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable ||
            Boolean(target.closest("[role='radiogroup']")));
        if (!isTyping && (e.key === "ArrowLeft" || e.key === "ArrowRight") && railItems.length > 1) {
          e.preventDefault();
          const curIdx = railItems.findIndex((r) => r.key === activeDetail);
          if (curIdx >= 0) {
            const delta = e.key === "ArrowRight" ? 1 : -1;
            const nextItem = railItems[(curIdx + delta + railItems.length) % railItems.length]!;
            haptic.selection();
            switchFocusCategory(nextItem.key);
          }
        }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    activeDetail,
    quickCreateOpen,
    editSheetTarget,
    overviewEditMode,
    panelEditMode,
    biasPopoverOpen,
    railItems,
    switchFocusCategory,
    exitFocusMode,
  ]);

  const handleApplyLastSession = () => {
    if (!lastUsedRead) return;
    haptic.selection();
    onChangeAnalysis({
      ...analysis,
      current: applyLastUsedDailyBias(lastUsedRead),
      updatedAt: Date.now(),
    });
    setAppliedLastFlash(true);
    window.setTimeout(() => setAppliedLastFlash(false), 1800);
  };

  /* ------------------------ Unified Grid Drag-and-Drop ------------------------ */

  const handleTileDrop = (targetCatId: string) => {
    if (!draggingCatId || draggingCatId === targetCatId) {
      setDraggingCatId(null);
      setDropTargetTileId(null);
      return;
    }
    haptic.selection();
    onSaveConfig(moveVisibleCategoryToTarget(cfg, draggingCatId, targetCatId));
    setDraggingCatId(null);
    setDropTargetTileId(null);
  };

  /* ------------------------ Inline Option CRUD Wrapper ------------------------ */

  const makeInlineHandlers = (
    target: ConfigOptionListTarget,
    onSelectAdded?: (opt: DailyBiasOption) => void,
  ) => ({
    onAddOption: (label: string) => {
      const res = addInlineOption(cfg, target, label);
      if (!res.option) return { ok: false, error: res.error };
      onSaveConfig(res.config);
      onSelectAdded?.(res.option);
      return { ok: true };
    },
    onRenameOption: (optionId: string, nextLabel: string) => {
      onSaveConfig(renameInlineOption(cfg, target, optionId, nextLabel));
    },
    onDeleteOption: (optionId: string) => {
      onSaveConfig(deleteInlineOption(cfg, target, optionId));
    },
    onReorderOptions: (orderedIds: string[]) => {
      onSaveConfig(reorderInlineOptions(cfg, target, orderedIds));
    },
  });

  /* ------------------------ Custom Category Multi-Group Renderer ------------------------ */

  const renderCustomGroupsControls = (cat: DailyBiasCategoryConfig) => {
    const groups: DailyBiasOptionGroup[] =
      cat.groups && cat.groups.length > 0
        ? cat.groups
        : [
            {
              id: `${cat.id}_default`,
              name: "Options",
              select: cat.kind === "single" ? "single" : "multi",
              options: cat.options ?? [],
            },
          ];

    const entry: DailyBiasCustomCategoryRead = read.custom?.[cat.id] ?? {
      categoryLabel: cat.label,
      values: [],
      groupValues: {},
      text: "",
    };

    const commitCustom = (nextEntry: DailyBiasCustomCategoryRead) => {
      patchRead({
        custom: {
          ...(read.custom ?? {}),
          [cat.id]: nextEntry,
        },
      });
    };

    if (cat.kind === "text" && (!cat.groups || cat.groups.length === 0) && (!cat.options || cat.options.length === 0)) {
      return (
        <InsetGroup>
          <InsetInput
            value={entry.text ?? ""}
            onChange={(v) => commitCustom({ categoryLabel: cat.label, text: v })}
            placeholder={`Note for ${cat.label}…`}
          />
        </InsetGroup>
      );
    }

    return (
      <div className="space-y-3">
        {groups.map((grp, gIdx) => {
          const activeOpts = grp.options.filter((o) => o.enabled);
          const stateOpts = (grp.stateOptions ?? []).filter((s) => s.enabled);
          const curGroupRead = entry.groupValues?.[grp.id] ?? {
            groupName: grp.name,
            selections: [],
          };
          const selectedIds = new Set(curGroupRead.selections.map((s) => s.id));

          const updateGroupSelections = (nextSelections: typeof curGroupRead.selections) => {
            const nextGroupValues = {
              ...(entry.groupValues ?? {}),
              [grp.id]: { groupName: grp.name, selections: nextSelections },
            };
            commitCustom({
              categoryLabel: cat.label,
              groupValues: nextGroupValues,
              values: flattenCustomGroupValues(nextGroupValues),
            });
          };

          const selectOption = (o: DailyBiasOption, forceSelect = false) => {
            if (grp.select === "single") {
              const active = selectedIds.has(o.id);
              updateGroupSelections(
                !forceSelect && active ? [] : [{ id: o.id, label: o.label, state: null }],
              );
            } else {
              const active = selectedIds.has(o.id);
              const next =
                !forceSelect && active
                  ? curGroupRead.selections.filter((s) => s.id !== o.id)
                  : active
                    ? curGroupRead.selections
                    : [...curGroupRead.selections, { id: o.id, label: o.label, state: null }];
              updateGroupSelections(next);
            }
          };

          const handlers = makeInlineHandlers(
            { kind: "category", categoryId: cat.id, groupId: grp.id },
            (added) => selectOption(added, true),
          );

          return (
            <InsetGroup
              key={grp.id}
              title={grp.name}
              badge={
                panelEditMode ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        onSaveConfig(
                          updateCategorySubGroup(cfg, cat.id, grp.id, {
                            select: grp.select === "single" ? "multi" : "single",
                          }),
                        );
                      }}
                      className="rounded-lg border border-line/80 bg-surface px-2 py-0.5 text-[13px] font-medium text-muted hover:text-ink"
                    >
                      {grp.select === "single" ? "Single" : "Multi"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        onSaveConfig(
                          updateCategorySubGroup(cfg, cat.id, grp.id, {
                            stateOptions: stateOpts.length > 0 ? undefined : defaultStateOptions(),
                          }),
                        );
                      }}
                      className={cn(
                        "rounded-lg border px-2 py-0.5 text-[13px] font-medium",
                        stateOpts.length > 0
                          ? "border-gold/50 bg-gold/[0.14] text-gold-deep dark:text-gold"
                          : "border-line/80 bg-surface text-muted hover:text-ink",
                      )}
                    >
                      {stateOpts.length > 0 ? "States: On" : "+ States"}
                    </button>
                    {groups.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          onSaveConfig(deleteCategorySubGroup(cfg, cat.id, grp.id));
                        }}
                        className="rounded-lg px-2 py-0.5 text-[13px] font-medium text-loss hover:bg-loss/10"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="text-[13px] text-faint">
                    {grp.select === "single" ? "Single" : "Multi"}
                  </span>
                )
              }
              index={gIdx}
            >
              <div className="p-3">
                <InlineEditableChipGroup
                  options={activeOpts}
                  isSelected={(o) => selectedIds.has(o.id)}
                  onToggle={(o) => selectOption(o)}
                  editMode={panelEditMode}
                  onEnterEditMode={() => setPanelEditMode(true)}
                  autoFocusAdd={gIdx === 0 && focusAddOptionFor === cat.id}
                  onAutoFocusConsumed={() => setFocusAddOptionFor(null)}
                  onRevealElement={revealAboveFooter}
                  categoryIdForHistory={cat.id}
                  historicalReads={historicalReads}
                  {...handlers}
                />
              </div>

              {stateOpts.length > 0 &&
                curGroupRead.selections.map((sel) => (
                  <div
                    key={sel.id}
                    className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5"
                  >
                    <span className="text-[14.5px] font-medium text-ink">{sel.label}</span>
                    <InsetSegmented
                      compact
                      semanticColors
                      label={`${sel.label} state`}
                      layoutId={`db-custom-st-${cat.id}-${grp.id}-${sel.id}`}
                      value={sel.state?.id ?? null}
                      options={stateOpts.map((st) => ({ id: st.id, label: st.label, color: st.color }))}
                      onChange={(stId) => {
                        const match = stateOpts.find((s) => s.id === stId);
                        updateGroupSelections(
                          curGroupRead.selections.map((item) =>
                            item.id === sel.id
                              ? { ...item, state: match ? { id: match.id, label: match.label } : null }
                              : item,
                          ),
                        );
                      }}
                    />
                  </div>
                ))}
            </InsetGroup>
          );
        })}

        {/* Inline + Add sub-group control */}
        {addingSubGroupFor === cat.id ? (
          <div className="space-y-2.5 rounded-[16px] border border-gold/40 bg-surface/90 p-3 dark:bg-white/[0.03]">
            <input
              autoFocus
              value={newSubGroupName}
              onChange={(e) => setNewSubGroupName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newSubGroupName.trim()) {
                  e.preventDefault();
                  e.stopPropagation();
                  const res = addCategorySubGroup(cfg, cat.id, {
                    name: newSubGroupName,
                    select: newSubGroupSelect,
                    enableStates: newSubGroupStates,
                  });
                  onSaveConfig(res.config);
                  setNewSubGroupName("");
                  setNewSubGroupStates(false);
                  setAddingSubGroupFor(null);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setAddingSubGroupFor(null);
                }
              }}
              placeholder="Sub-group name (e.g. Levels, Triggers)…"
              maxLength={40}
              className="min-h-[44px] w-full rounded-xl border border-line bg-raised px-3 text-[14.5px] text-ink outline-none focus:border-gold/60"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="w-36">
                <InsetSegmented
                  compact
                  label="Sub-group selection mode"
                  layoutId={`db-newgrp-sel-${cat.id}`}
                  value={newSubGroupSelect}
                  options={[
                    { id: "single", label: "Single" },
                    { id: "multi", label: "Multi" },
                  ]}
                  onChange={(v) => v && setNewSubGroupSelect(v)}
                />
              </div>
              <label className="inline-flex min-h-[36px] cursor-pointer items-center gap-2 text-[13px] font-medium text-muted">
                <input
                  type="checkbox"
                  checked={newSubGroupStates}
                  onChange={(e) => setNewSubGroupStates(e.target.checked)}
                  className="h-4 w-4 rounded accent-[#d8b36a]"
                />
                <span>Per-option states</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAddingSubGroupFor(null)}
                className="db-touch-44 min-h-[44px] rounded-xl px-3.5 text-[13.5px] font-medium text-muted hover:text-ink"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!newSubGroupName.trim()}
                onClick={() => {
                  const res = addCategorySubGroup(cfg, cat.id, {
                    name: newSubGroupName,
                    select: newSubGroupSelect,
                    enableStates: newSubGroupStates,
                  });
                  onSaveConfig(res.config);
                  setNewSubGroupName("");
                  setNewSubGroupStates(false);
                  setAddingSubGroupFor(null);
                }}
                className="db-touch-44 min-h-[44px] rounded-xl bg-gradient-to-b from-gold-strong to-gold-deep px-4 text-[13.5px] font-semibold text-on-gold disabled:opacity-35"
              >
                Add group
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              haptic.selection();
              setAddingSubGroupFor(cat.id);
              setNewSubGroupName("");
              setNewSubGroupSelect("multi");
              setNewSubGroupStates(false);
              revealAboveFooter(e.currentTarget);
            }}
            className="db-touch-44 inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-2.5 text-[13.5px] font-medium text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink dark:hover:bg-white/[0.06]"
          >
            <IconPlus className="h-3.5 w-3.5" />
            <span>Add group</span>
          </button>
        )}
      </div>
    );
  };

  /* ------------------------ Clear Helper ------------------------ */

  const clearForCategory = (catId: string) => {
    switch (catId) {
      case "htf_bias":
        return () => patchRead({ dailyBias: null });
      case "market_phase":
        return () => patchRead(switchMarketPhase(read, null));
      case "large_smt":
        return () => {
          setRememberedFlags((f) => ({ ...f, largePair: false, largeTf: false }));
          patchRead({ largeSmt: applyLargeSmtDirectionChange(largeSmt, null) });
        };
      case "small_smt":
        return () => {
          setRememberedFlags((f) => ({ ...f, smallPair: false, smallType: false }));
          patchRead({ smallSmt: applySmallSmtDirectionChange(smallSmt, null) });
        };
      case "smt":
        return () =>
          patchRead({
            largeSmt: applyLargeSmtDirectionChange(largeSmt, null),
            smallSmt: applySmallSmtDirectionChange(smallSmt, null),
          });
      case "liquidity":
        return () => patchRead(switchLiquiditySide(read, null));
      case "pd_arrays":
        return () => patchRead({ pdArrays: [] });
      case "ny_manipulation":
        return () => patchRead({ nyManipulation: {} });
      case "htf_timeframes":
        return () => patchRead({ timeframes: {} });
      case "market_structure":
        return () => patchRead({ structureTags: [], dealingZone: null });
      case "po3":
        return () => patchRead({ po3: null });
      case "session_context":
        return () => patchRead({ sessionTags: [] });
      case "first_pfvg":
        return () => patchRead({ firstPfvg: {} });
      case "delivery":
        return () => patchRead({ delivery: {} });
      case "execution_state":
        return () => {
          onChangeExecutionState?.("");
          onChangeExecutionStateNote?.("");
        };
      default:
        return () => {
          const copy = { ...(read.custom ?? {}) };
          delete copy[catId];
          patchRead({ custom: copy });
        };
    }
  };

  /* ------------------------ Detail Panel Metadata & Body ------------------------ */

  const getDetailMeta = (key: DetailKey): {
    title: string;
    categoryId?: string;
    summary: string | null;
    icon: DailyBiasIconId;
    accentColor: DailyBiasAccentId;
    hasValue: boolean;
    supportsEditMode: boolean;
  } | null => {
    if (key === "execution_state") {
      return {
        title: "Execution State",
        summary: executionStateSummary,
        icon: "mind",
        accentColor: "gold",
        hasValue: Boolean(executionState || executionStateNote?.trim()),
        supportsEditMode: false,
      };
    }
    const cat = cfg.categories.find((c) => c.id === key);
    if (!cat) return null;
    const title =
      cat.id === "large_smt"
        ? `${cat.label} · HTF`
        : cat.id === "small_smt"
          ? `${cat.label} · 1M`
          : cat.label;
    const summary = summaryForCategory(cat, true);
    return {
      title,
      categoryId: cat.id,
      summary,
      icon: cat.icon ?? "spark",
      accentColor: cat.accentColor ?? "gold",
      hasValue: Boolean(summary),
      supportsEditMode: true,
    };
  };

  const renderDetailBody = (key: DetailKey) => {
    /* ---------- MARKET PHASE ---------- */
    if (key === "market_phase") {
      const cat = cfg.categories.find((c) => c.id === "market_phase");
      if (!cat) return null;
      const opts = enabledOpts(cat);
      const phaseCtxOpts = read.marketPhase
        ? MARKET_PHASE_CONTEXT_OPTIONS[read.marketPhase.id.toLowerCase()] ?? []
        : [];
      const handlers = makeInlineHandlers({ kind: "category", categoryId: "market_phase" }, (added) =>
        patchRead(switchMarketPhase(read, { id: added.id, label: added.label })),
      );

      return (
        <div className="space-y-3.5">
          <InsetGroup title="Current phase" index={0}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={opts}
                isSelected={(o) => read.marketPhase?.id === o.id}
                onToggle={(o) =>
                  patchRead(
                    switchMarketPhase(
                      read,
                      read.marketPhase?.id === o.id ? null : { id: o.id, label: o.label },
                    ),
                  )
                }
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                categoryIdForHistory="market_phase"
                historicalReads={historicalReads}
                {...handlers}
              />
            </div>
          </InsetGroup>

          {read.marketPhase && phaseCtxOpts.length > 0 && (
            <InsetGroup title={`${read.marketPhase.label} context (optional)`} index={1}>
              <div className="flex flex-wrap gap-2 p-3">
                {phaseCtxOpts.map((ctx) => (
                  <ToggleChip
                    key={ctx.id}
                    selected={read.marketPhaseContext?.id === ctx.id}
                    onClick={() =>
                      patchRead({
                        marketPhaseContext: read.marketPhaseContext?.id === ctx.id ? null : ctx,
                      })
                    }
                  >
                    {ctx.label}
                  </ToggleChip>
                ))}
              </div>
            </InsetGroup>
          )}
        </div>
      );
    }

    /* ---------- LARGE SMT ---------- */
    if (key === "large_smt") {
      const effectivePairLabel = largeSmt.customPair?.trim() || largeSmt.pair?.label || "";
      const pairInstruments = parseSmtPairInstruments(effectivePairLabel);
      const isDeveloping = largeSmt.direction === "developing";
      const isDirectional = largeSmt.direction === "bullish" || largeSmt.direction === "bearish";

      const tfHandlers = makeInlineHandlers({ kind: "configList", field: "largeSmtTimeframes" }, (added) =>
        patchRead({ largeSmt: { ...largeSmt, timeframe: { id: added.id, label: added.label } } }),
      );
      const pairHandlers = makeInlineHandlers({ kind: "configList", field: "smtPairs" }, (added) =>
        patchRead({ largeSmt: applySmtPairChange(largeSmt, { id: added.id, label: added.label }, "") }),
      );

      return (
        <div className="space-y-3.5">
          <InsetGroup title="Direction" index={0}>
            <div className="p-2.5">
              <InsetSegmented
                semanticColors
                label="Large SMT direction"
                layoutId="db-lsmt-dir"
                value={largeSmt.direction}
                options={SMT_DIRECTIONS}
                onChange={(dir) => {
                  const next = applyLargeSmtDirectionChange(largeSmt, dir, learnedDefaults, explicitPairVal);
                  const autoPair = Boolean(!largeSmt.pair && next.pair && dir && dir !== "none");
                  const autoTf = Boolean(!largeSmt.timeframe && next.timeframe && dir && dir !== "none");
                  setRememberedFlags((f) => ({
                    ...f,
                    largePair: dir && dir !== "none" ? autoPair || f.largePair : false,
                    largeTf: dir && dir !== "none" ? autoTf || f.largeTf : false,
                  }));
                  patchRead({ largeSmt: next });
                }}
              />
            </div>
          </InsetGroup>

          {largeSmtActive && (
            <>
              <InsetGroup
                title="Timeframe"
                badge={rememberedFlags.largeTf && largeSmt.timeframe ? <RememberedBadge /> : undefined}
                index={1}
              >
                <div className="p-3">
                  <InlineEditableChipGroup
                    options={largeTfs}
                    isSelected={(tf) => largeSmt.timeframe?.id === tf.id}
                    onToggle={(tf) => {
                      setRememberedFlags((f) => ({ ...f, largeTf: false }));
                      patchRead({
                        largeSmt: {
                          ...largeSmt,
                          timeframe: largeSmt.timeframe?.id === tf.id ? null : { id: tf.id, label: tf.label },
                        },
                      });
                    }}
                    editMode={panelEditMode}
                    onEnterEditMode={() => setPanelEditMode(true)}
                    onRevealElement={revealAboveFooter}
                    addPlaceholder="e.g. 30M…"
                    {...tfHandlers}
                  />
                </div>
              </InsetGroup>

              <InsetGroup
                title="Instrument pair"
                badge={rememberedFlags.largePair && largeSmt.pair ? <RememberedBadge /> : undefined}
                index={2}
              >
                <div className="p-3">
                  <InlineEditableChipGroup
                    options={smtPairs}
                    isSelected={(p) => largeSmt.pair?.id === p.id && !largeSmt.customPair}
                    onToggle={(p) => {
                      setRememberedFlags((f) => ({ ...f, largePair: false }));
                      const nextPair = largeSmt.pair?.id === p.id ? null : { id: p.id, label: p.label };
                      patchRead({ largeSmt: applySmtPairChange(largeSmt, nextPair, "") });
                    }}
                    editMode={panelEditMode}
                    onEnterEditMode={() => setPanelEditMode(true)}
                    onRevealElement={revealAboveFooter}
                    addPlaceholder="e.g. GC / SI…"
                    extraChips={
                      <ToggleChip
                        selected={Boolean(largeSmt.customPair) || largeSmt.pair?.id === "__custom__"}
                        onClick={() => {
                          setRememberedFlags((f) => ({ ...f, largePair: false }));
                          const nextPair =
                            largeSmt.pair?.id === "__custom__" ? null : { id: "__custom__", label: "Custom" };
                          patchRead({ largeSmt: applySmtPairChange(largeSmt, nextPair) });
                        }}
                      >
                        Custom
                      </ToggleChip>
                    }
                    {...pairHandlers}
                  />
                </div>
                {(largeSmt.pair?.id === "__custom__" || Boolean(largeSmt.customPair)) && (
                  <InsetInput
                    value={largeSmt.customPair ?? ""}
                    onChange={(v) => patchRead({ largeSmt: applySmtPairChange(largeSmt, largeSmt.pair ?? null, v) })}
                    placeholder="e.g. DXY / EURUSD, BTC / ETH…"
                  />
                )}
              </InsetGroup>

              {isDeveloping ? (
                <InsetGroup title="Developing status" index={3}>
                  <div className="flex flex-wrap gap-2 p-3">
                    {SMT_DEVELOPING_STATUSES.map((st) => (
                      <ToggleChip
                        key={st.id}
                        selected={largeSmt.developingStatus === st.id}
                        onClick={() =>
                          patchRead({
                            largeSmt: {
                              ...largeSmt,
                              developingStatus: largeSmt.developingStatus === st.id ? null : st.id,
                            },
                          })
                        }
                      >
                        {st.label}
                      </ToggleChip>
                    ))}
                  </div>
                </InsetGroup>
              ) : isDirectional ? (
                <InsetGroup title="Confirmation" index={3}>
                  {pairInstruments && (
                    <div className="space-y-2 px-3.5 py-3">
                      <p className="text-[13px] font-medium text-muted">
                        {largeSmt.direction === "bullish" ? "Which swept the low?" : "Which swept the high?"}
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {pairInstruments.map((sym, idx) => {
                          const other = pairInstruments[idx === 0 ? 1 : 0]!;
                          const active = largeSmt.leaderInstrument === sym;
                          return (
                            <ToggleChip
                              key={`lead-${sym}`}
                              selected={active}
                              onClick={() =>
                                patchRead({
                                  largeSmt: {
                                    ...largeSmt,
                                    leaderInstrument: active ? undefined : sym,
                                    laggardInstrument: active ? undefined : other,
                                  },
                                })
                              }
                            >
                              {sym} swept · {other} held
                            </ToggleChip>
                          );
                        })}
                      </div>
                    </div>
                  )}
                  <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                    <span className="text-[14.5px] font-medium text-ink">Validity</span>
                    <InsetSegmented
                      compact
                      semanticColors
                      label="Large SMT validity"
                      layoutId="db-lsmt-validity"
                      value={largeSmt.status ?? null}
                      options={[
                        { id: "valid", label: "Valid" },
                        { id: "confirmed", label: "Confirmed" },
                        { id: "invalidated", label: "Invalidated" },
                      ]}
                      onChange={(st) => patchRead({ largeSmt: { ...largeSmt, status: st } })}
                    />
                  </div>
                </InsetGroup>
              ) : null}
            </>
          )}
        </div>
      );
    }

    /* ---------- SMALL SMT (1M) ---------- */
    if (key === "small_smt") {
      const isDeveloping = smallSmt.direction === "developing";
      const isDirectional = smallSmt.direction === "bullish" || smallSmt.direction === "bearish";
      const pairHandlers = makeInlineHandlers({ kind: "configList", field: "smtPairs" }, (added) =>
        patchRead({ smallSmt: applySmtPairChange(smallSmt, { id: added.id, label: added.label }, "") }),
      );

      return (
        <div className="space-y-3.5">
          <InsetGroup title="Direction" index={0}>
            <div className="p-2.5">
              <InsetSegmented
                semanticColors
                label="Small SMT 1M direction"
                layoutId="db-ssmt-dir"
                value={smallSmt.direction}
                options={SMT_DIRECTIONS}
                onChange={(nextDir) => {
                  const next = applySmallSmtDirectionChange(smallSmt, nextDir, learnedDefaults, explicitPairVal);
                  const autoPair = Boolean(!smallSmt.pair && next.pair && nextDir && nextDir !== "none");
                  const autoType = Boolean(!smallSmt.smtType && next.smtType && nextDir && nextDir !== "none");
                  setRememberedFlags((f) => ({
                    ...f,
                    smallPair: nextDir && nextDir !== "none" ? autoPair || f.smallPair : false,
                    smallType: nextDir && nextDir !== "none" ? autoType || f.smallType : false,
                  }));
                  patchRead({ smallSmt: next });
                }}
              />
            </div>
          </InsetGroup>

          {smallSmtActive && (
            <>
              <InsetGroup
                title="1M print type"
                badge={rememberedFlags.smallType && smallSmt.smtType ? <RememberedBadge /> : undefined}
                index={1}
              >
                <div className="p-2.5">
                  <InsetSegmented
                    label="1M print type"
                    layoutId="db-ssmt-type"
                    value={smallSmt.smtType ?? null}
                    options={[
                      { id: "body" as SmallSmtType, label: "Body SMT" },
                      { id: "wick" as SmallSmtType, label: "Wick SMT" },
                    ]}
                    onChange={(tId) => {
                      setRememberedFlags((f) => ({ ...f, smallType: false }));
                      patchRead({ smallSmt: { ...smallSmt, timeframe: "1M", smtType: tId } });
                    }}
                  />
                </div>
              </InsetGroup>

              <InsetGroup
                title="Pair"
                badge={rememberedFlags.smallPair && smallSmt.pair ? <RememberedBadge /> : undefined}
                index={2}
              >
                <div className="p-3">
                  <InlineEditableChipGroup
                    options={smtPairs}
                    isSelected={(p) => smallSmt.pair?.id === p.id && !smallSmt.customPair}
                    onToggle={(p) => {
                      setRememberedFlags((f) => ({ ...f, smallPair: false }));
                      const nextPair = smallSmt.pair?.id === p.id ? null : { id: p.id, label: p.label };
                      patchRead({ smallSmt: applySmtPairChange(smallSmt, nextPair, "") });
                    }}
                    editMode={panelEditMode}
                    onEnterEditMode={() => setPanelEditMode(true)}
                    onRevealElement={revealAboveFooter}
                    addPlaceholder="e.g. GC / SI…"
                    extraChips={
                      <ToggleChip
                        selected={Boolean(smallSmt.customPair) || smallSmt.pair?.id === "__custom__"}
                        onClick={() => {
                          setRememberedFlags((f) => ({ ...f, smallPair: false }));
                          const nextPair =
                            smallSmt.pair?.id === "__custom__" ? null : { id: "__custom__", label: "Custom" };
                          patchRead({ smallSmt: applySmtPairChange(smallSmt, nextPair) });
                        }}
                      >
                        Custom
                      </ToggleChip>
                    }
                    {...pairHandlers}
                  />
                </div>
                {(smallSmt.pair?.id === "__custom__" || Boolean(smallSmt.customPair)) && (
                  <InsetInput
                    value={smallSmt.customPair ?? ""}
                    onChange={(v) => patchRead({ smallSmt: applySmtPairChange(smallSmt, smallSmt.pair ?? null, v) })}
                    placeholder="Custom 1M comparison pair…"
                  />
                )}
              </InsetGroup>

              {isDeveloping ? (
                <InsetGroup title="Developing status" index={3}>
                  <div className="flex flex-wrap gap-2 p-3">
                    {SMT_DEVELOPING_STATUSES.map((st) => (
                      <ToggleChip
                        key={st.id}
                        selected={smallSmt.developingStatus === st.id}
                        onClick={() =>
                          patchRead({
                            smallSmt: {
                              ...smallSmt,
                              timeframe: "1M",
                              developingStatus: smallSmt.developingStatus === st.id ? null : st.id,
                            },
                          })
                        }
                      >
                        {st.label}
                      </ToggleChip>
                    ))}
                  </div>
                </InsetGroup>
              ) : isDirectional ? (
                <InsetGroup title="Execution confirmation" index={3}>
                  <div className="flex flex-wrap gap-2 p-3">
                    <ToggleChip
                      selected={smallSmt.afterSweep === true}
                      onClick={() =>
                        patchRead({
                          smallSmt: {
                            ...smallSmt,
                            timeframe: "1M",
                            afterSweep: smallSmt.afterSweep === true ? null : true,
                          },
                        })
                      }
                    >
                      After sweep
                    </ToggleChip>
                    <ToggleChip
                      selected={smallSmt.displacementFollowed === true}
                      onClick={() =>
                        patchRead({
                          smallSmt: {
                            ...smallSmt,
                            timeframe: "1M",
                            displacementFollowed: smallSmt.displacementFollowed === true ? null : true,
                          },
                        })
                      }
                    >
                      Displacement
                    </ToggleChip>
                  </div>
                  <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                    <span className="text-[14.5px] font-medium text-ink">Outcome</span>
                    <InsetSegmented
                      compact
                      semanticColors
                      label="Small SMT outcome"
                      layoutId="db-ssmt-outcome"
                      value={smallSmt.outcome ?? null}
                      options={[
                        { id: "respected", label: "Respected" },
                        { id: "invalidated", label: "Invalidated" },
                      ]}
                      onChange={(out) => patchRead({ smallSmt: { ...smallSmt, timeframe: "1M", outcome: out } })}
                    />
                  </div>
                </InsetGroup>
              ) : null}
            </>
          )}
        </div>
      );
    }

    /* ---------- LIQUIDITY ---------- */
    if (key === "liquidity") {
      const cat = cfg.categories.find((c) => c.id === "liquidity");
      if (!cat) return null;
      const allOpts = enabledOpts(cat);
      const selected = read.liquidity ?? [];
      const statuses = cfg.liquidityStatuses.filter((s) => s.enabled);
      const sideOpts = activeLiquiditySide ? filterLiquidityOptionsForSide(allOpts, activeLiquiditySide) : [];
      const neutralOpts = filterNeutralLiquidityOptions(allOpts);
      const liqHandlers = makeInlineHandlers({ kind: "category", categoryId: "liquidity" }, (added) =>
        patchRead({
          liquiditySide: activeLiquiditySide,
          liquidity: [...selected, { id: added.id, label: added.label, status: null }],
        }),
      );

      return (
        <div className="space-y-3">
          <InsetSegmented
            label="Primary liquidity side"
            layoutId="db-liq-side"
            value={activeLiquiditySide}
            options={[
              { id: "ssl" as LiquiditySide, label: "SSL · Sell-Side" },
              { id: "bsl" as LiquiditySide, label: "BSL · Buy-Side" },
            ]}
            onChange={(nextSide) => patchRead(switchLiquiditySide(read, nextSide))}
          />

          {activeLiquiditySide ? (
            <InsetGroup
              title={activeLiquiditySide === "ssl" ? "Sell-side reference levels" : "Buy-side reference levels"}
              badge={
                neutralOpts.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={showStructuralLiq}
                    onClick={() => {
                      haptic.selection();
                      setShowStructuralLiq((v) => !v);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] font-medium text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold dark:hover:bg-white/[0.06]"
                  >
                    <span>Structural</span>
                    <IconChevron open={showStructuralLiq} className="h-3.5 w-3.5" />
                  </button>
                ) : undefined
              }
              index={0}
            >
              <div className="p-2.5">
                <InlineEditableChipGroup
                  options={sideOpts}
                  isSelected={(o) => selected.some((x) => x.id === o.id)}
                  onToggle={(o) => {
                    const active = selected.some((x) => x.id === o.id);
                    patchRead({
                      liquiditySide: activeLiquiditySide,
                      liquidity: active
                        ? selected.filter((x) => x.id !== o.id)
                        : [...selected, { id: o.id, label: o.label, status: null }],
                    });
                  }}
                  editMode={panelEditMode}
                  onEnterEditMode={() => setPanelEditMode(true)}
                  onRevealElement={revealAboveFooter}
                  categoryIdForHistory="liquidity"
                  historicalReads={historicalReads}
                  chipClassName="gap-1.5 px-2.5 text-[13.5px]"
                  addPlaceholder={activeLiquiditySide === "ssl" ? "e.g. NY Low…" : "e.g. NY High…"}
                  {...liqHandlers}
                />
              </div>

              <AnimatePresence initial={false}>
                {showStructuralLiq && neutralOpts.length > 0 && (
                  <motion.div
                    key="liq-structural"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: "auto", opacity: 1, transition: reduce ? { duration: 0.12 } : SPRING_PANEL }}
                    exit={{ height: 0, opacity: 0, transition: { duration: 0.14 } }}
                    className="overflow-hidden"
                  >
                    <div className="p-2.5">
                      <InlineEditableChipGroup
                        options={neutralOpts}
                        isSelected={(o) => selected.some((x) => x.id === o.id)}
                        onToggle={(o) => {
                          const active = selected.some((x) => x.id === o.id);
                          patchRead({
                            liquiditySide: activeLiquiditySide,
                            liquidity: active
                              ? selected.filter((x) => x.id !== o.id)
                              : [...selected, { id: o.id, label: o.label, status: null }],
                          });
                        }}
                        editMode={panelEditMode}
                        onEnterEditMode={() => setPanelEditMode(true)}
                        onRevealElement={revealAboveFooter}
                        categoryIdForHistory="liquidity"
                        historicalReads={historicalReads}
                        chipClassName="gap-1.5 px-2.5 text-[13.5px]"
                        {...liqHandlers}
                      />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {statuses.length > 0 &&
                selected.map((item) => (
                  <div
                    key={item.id}
                    className="flex min-h-[52px] flex-wrap items-center justify-between gap-2 px-3 py-1.5"
                  >
                    <span className="text-[14.5px] font-medium text-ink">{item.label}</span>
                    <InsetSegmented
                      compact
                      semanticColors
                      label={`${item.label} state`}
                      layoutId={`db-liq-st-${item.id}`}
                      value={item.status?.id ?? null}
                      options={statuses.map((st) => ({
                        id: st.id,
                        label: st.label,
                        color: st.color,
                        tone: st.tone,
                      }))}
                      onChange={(stId) => {
                        const match = statuses.find((s) => s.id === stId);
                        patchRead({
                          liquidity: selected.map((x) =>
                            x.id === item.id
                              ? { ...x, status: match ? { id: match.id, label: match.label } : null }
                              : x,
                          ),
                        });
                      }}
                    />
                  </div>
                ))}
            </InsetGroup>
          ) : (
            <p className="px-1 text-[13px] text-muted">
              Choose SSL or BSL to reveal the matching reference levels.
            </p>
          )}
        </div>
      );
    }

    /* ---------- PD ARRAYS ---------- */
    if (key === "pd_arrays") {
      const cat = cfg.categories.find((c) => c.id === "pd_arrays");
      if (!cat) return null;
      const opts = enabledOpts(cat);
      const selected = read.pdArrays ?? [];
      const handlers = makeInlineHandlers({ kind: "category", categoryId: "pd_arrays" }, (added) =>
        patchRead({ pdArrays: [...selected, { id: added.id, label: added.label }] }),
      );

      return (
        <div className="space-y-3.5">
          <InsetGroup title="Active arrays" index={0}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={opts}
                isSelected={(o) => selected.some((x) => x.id === o.id)}
                onToggle={(o) => {
                  const active = selected.some((x) => x.id === o.id);
                  patchRead({
                    pdArrays: active
                      ? selected.filter((x) => x.id !== o.id)
                      : [...selected, { id: o.id, label: o.label }],
                  });
                }}
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                categoryIdForHistory="pd_arrays"
                historicalReads={historicalReads}
                {...handlers}
              />
            </div>
          </InsetGroup>

          {selected.map((item, idx) => (
            <InsetGroup key={item.id} title={item.label} index={idx + 1}>
              <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                <span className="text-[14px] font-medium text-muted">Direction</span>
                <InsetSegmented
                  compact
                  semanticColors
                  label={`${item.label} direction`}
                  layoutId={`db-pd-dir-${item.id}`}
                  value={item.direction ?? null}
                  options={[
                    { id: "bullish", label: "Bullish" },
                    { id: "bearish", label: "Bearish" },
                  ]}
                  onChange={(d) =>
                    patchRead({
                      pdArrays: selected.map((x) => (x.id === item.id ? { ...x, direction: d } : x)),
                    })
                  }
                />
              </div>
              <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                <span className="text-[14px] font-medium text-muted">State</span>
                <InsetSegmented
                  compact
                  semanticColors
                  label={`${item.label} state`}
                  layoutId={`db-pd-state-${item.id}`}
                  value={item.state ?? null}
                  options={[
                    { id: "fresh", label: "Fresh" },
                    { id: "mitigated", label: "Mitigated" },
                    { id: "invalidated", label: "Invalidated" },
                  ]}
                  onChange={(s) =>
                    patchRead({
                      pdArrays: selected.map((x) => (x.id === item.id ? { ...x, state: s } : x)),
                    })
                  }
                />
              </div>
              <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
                <span className="text-[14px] font-medium text-muted">Tier &amp; Zone</span>
                <div className="flex flex-wrap items-center gap-2">
                  <InsetSegmented
                    compact
                    label={`${item.label} timeframe tier`}
                    layoutId={`db-pd-tf-${item.id}`}
                    value={item.timeframeTier ?? null}
                    options={[
                      { id: "htf", label: "HTF" },
                      { id: "ltf", label: "LTF" },
                    ]}
                    onChange={(t) =>
                      patchRead({
                        pdArrays: selected.map((x) => (x.id === item.id ? { ...x, timeframeTier: t } : x)),
                      })
                    }
                  />
                  <InsetSegmented
                    compact
                    label={`${item.label} zone`}
                    layoutId={`db-pd-zone-${item.id}`}
                    value={item.zone ?? null}
                    options={[
                      { id: "premium", label: "Premium" },
                      { id: "discount", label: "Discount" },
                    ]}
                    onChange={(z) =>
                      patchRead({
                        pdArrays: selected.map((x) => (x.id === item.id ? { ...x, zone: z } : x)),
                      })
                    }
                  />
                </div>
              </div>
            </InsetGroup>
          ))}
        </div>
      );
    }

    /* ---------- EXECUTION STATE ---------- */
    if (key === "execution_state" && onChangeExecutionState) {
      const isExtraSelected = Boolean(
        executionState && MORE_EXECUTION_STATES.includes(executionState as (typeof MORE_EXECUTION_STATES)[number]),
      );
      const showExtra = showMoreStates || isExtraSelected;

      return (
        <InsetGroup title="Mental state before execution" index={0}>
          <div className="flex flex-wrap gap-2 p-3">
            {PRIMARY_EXECUTION_STATES.map((st) => (
              <ToggleChip
                key={st}
                selected={executionState === st}
                onClick={() => onChangeExecutionState(executionState === st ? "" : st)}
              >
                {formatExecutionState(st)}
              </ToggleChip>
            ))}
            {showExtra &&
              MORE_EXECUTION_STATES.map((st) => (
                <ToggleChip
                  key={st}
                  selected={executionState === st}
                  onClick={() => onChangeExecutionState(executionState === st ? "" : st)}
                >
                  {formatExecutionState(st)}
                </ToggleChip>
              ))}
            {!showExtra && (
              <ToggleChip selected={false} onClick={() => setShowMoreStates(true)}>
                More…
              </ToggleChip>
            )}
          </div>
          {(Boolean(executionState) || Boolean(executionStateNote?.trim())) && onChangeExecutionStateNote && (
            <InsetInput
              label={
                executionState
                  ? `What's behind feeling ${formatExecutionState(executionState).toLowerCase()}? (optional)`
                  : "Context note (optional)"
              }
              value={executionStateNote ?? ""}
              onChange={onChangeExecutionStateNote}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  exitFocusMode();
                }
              }}
              placeholder="A few words is plenty…"
            />
          )}
        </InsetGroup>
      );
    }

    /* ---------- NY MANIPULATION ---------- */
    if (key === "ny_manipulation") {
      const cat = cfg.categories.find((c) => c.id === "ny_manipulation");
      if (!cat) return null;
      const m = read.nyManipulation ?? {};
      const dirOpts = enabledOpts(cat);
      const targets = cfg.manipulationTargets.filter((t) => t.enabled);
      const statuses = cfg.manipulationStatuses.filter((s) => s.enabled);

      const dirHandlers = makeInlineHandlers({ kind: "category", categoryId: "ny_manipulation" }, (added) =>
        patchRead({ nyManipulation: { ...m, expectedDirection: { id: added.id, label: added.label } } }),
      );
      const targetHandlers = makeInlineHandlers({ kind: "configList", field: "manipulationTargets" }, (added) =>
        patchRead({ nyManipulation: { ...m, expectedTarget: { id: added.id, label: added.label }, customTarget: "" } }),
      );
      const statusHandlers = makeInlineHandlers({ kind: "configList", field: "manipulationStatuses" }, (added) =>
        patchRead({ nyManipulation: { ...m, observedStatus: { id: added.id, label: added.label } } }),
      );

      return (
        <div className="space-y-3">
          <InsetGroup title="Expected (Pre-Session)" index={0}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={dirOpts}
                isSelected={(o) => m.expectedDirection?.id === o.id}
                onToggle={(o) =>
                  patchRead({
                    nyManipulation: {
                      ...m,
                      expectedDirection: m.expectedDirection?.id === o.id ? null : { id: o.id, label: o.label },
                    },
                  })
                }
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                categoryIdForHistory="ny_manipulation"
                historicalReads={historicalReads}
                {...dirHandlers}
              />
            </div>
            <div className="space-y-2 p-3">
              <p className="text-[13px] font-medium text-muted">Target</p>
              <InlineEditableChipGroup
                options={targets}
                isSelected={(t) => m.expectedTarget?.id === t.id && !m.customTarget}
                onToggle={(t) =>
                  patchRead({
                    nyManipulation: {
                      ...m,
                      expectedTarget: m.expectedTarget?.id === t.id ? null : { id: t.id, label: t.label },
                      customTarget: "",
                    },
                  })
                }
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                extraChips={
                  <ToggleChip
                    selected={m.expectedTarget?.id === "__other__" || Boolean(m.customTarget)}
                    onClick={() =>
                      patchRead({
                        nyManipulation: {
                          ...m,
                          expectedTarget: m.expectedTarget?.id === "__other__" ? null : { id: "__other__", label: "Other" },
                        },
                      })
                    }
                  >
                    Other
                  </ToggleChip>
                }
                {...targetHandlers}
              />
            </div>
            {(m.expectedTarget?.id === "__other__" || Boolean(m.customTarget)) && (
              <InsetInput
                value={m.customTarget ?? ""}
                onChange={(v) => patchRead({ nyManipulation: { ...m, customTarget: v } })}
                placeholder="Custom liquidity target…"
              />
            )}
            <div className="p-2.5">
              <InsetSegmented
                semanticColors
                label="Expected delivery"
                layoutId="db-manip-delivery"
                value={m.expectedDelivery?.id ?? null}
                options={[
                  { id: "bullish", label: "Bullish" },
                  { id: "bearish", label: "Bearish" },
                  { id: "unclear", label: "Unclear" },
                ]}
                onChange={(id) =>
                  patchRead({
                    nyManipulation: {
                      ...m,
                      expectedDelivery: id
                        ? { id, label: id === "bullish" ? "Bullish" : id === "bearish" ? "Bearish" : "Unclear" }
                        : null,
                    },
                  })
                }
              />
            </div>
          </InsetGroup>

          <InsetGroup title="Observed Status (Live)" index={1}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={statuses}
                isSelected={(st) => m.observedStatus?.id === st.id}
                onToggle={(st) =>
                  patchRead({
                    nyManipulation: {
                      ...m,
                      observedStatus: m.observedStatus?.id === st.id ? null : { id: st.id, label: st.label },
                    },
                  })
                }
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                {...statusHandlers}
              />
            </div>
          </InsetGroup>
        </div>
      );
    }

    /* ---------- 4H · 1H · 15M BIAS ---------- */
    if (key === "htf_timeframes") {
      const tf = read.timeframes ?? {};
      const biasOpts = cfg.categories.find((c) => c.id === "htf_bias")?.options?.filter((o) => o.enabled) ?? [
        { id: "bullish", label: "Bullish", enabled: true },
        { id: "bearish", label: "Bearish", enabled: true },
        { id: "neutral", label: "Neutral", enabled: true },
      ];
      const rows: { key: "h4" | "h1" | "m15"; label: string }[] = [
        { key: "h4", label: "4H" },
        { key: "h1", label: "1H" },
        { key: "m15", label: "15M" },
      ];
      return (
        <InsetGroup title="Timeframe alignment" index={0}>
          <div className="space-y-2.5 p-3">
            {rows.map((r) => (
              <div
                key={r.key}
                className={cn(
                  isCompact ? "space-y-1.5" : "grid grid-cols-[2.75rem_minmax(0,1fr)] items-center gap-2",
                )}
              >
                <span className="block text-[14px] font-semibold tabular-nums text-muted">{r.label}</span>
                <InsetSegmented
                  semanticColors
                  compact={isCompact}
                  label={`${r.label} bias`}
                  layoutId={`db-tf-${r.key}`}
                  value={tf[r.key]?.id ?? null}
                  options={biasOpts.map((o) => ({
                    id: o.id,
                    label: isCompact ? (o.shortLabel ?? o.label.slice(0, 4)) : (o.shortLabel ?? o.label),
                  }))}
                  onChange={(id) => {
                    const match = biasOpts.find((o) => o.id === id);
                    patchRead({
                      timeframes: { ...tf, [r.key]: match ? { id: match.id, label: match.label } : null },
                    });
                  }}
                />
              </div>
            ))}
          </div>
        </InsetGroup>
      );
    }

    /* ---------- MARKET STRUCTURE ---------- */
    if (key === "market_structure") {
      const cat = cfg.categories.find((c) => c.id === "market_structure");
      if (!cat) return null;
      const opts = enabledOpts(cat);
      const selected = read.structureTags ?? [];
      const handlers = makeInlineHandlers({ kind: "category", categoryId: "market_structure" }, (added) =>
        patchRead({ structureTags: [...selected, { id: added.id, label: added.label }] }),
      );
      return (
        <div className="space-y-3">
          <InsetGroup title="Structure signals" index={0}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={opts}
                isSelected={(o) => selected.some((x) => x.id === o.id)}
                onToggle={(o) => {
                  const active = selected.some((x) => x.id === o.id);
                  patchRead({
                    structureTags: active
                      ? selected.filter((x) => x.id !== o.id)
                      : [...selected, { id: o.id, label: o.label }],
                  });
                }}
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                categoryIdForHistory="market_structure"
                historicalReads={historicalReads}
                {...handlers}
              />
            </div>
          </InsetGroup>
          <InsetGroup title="Dealing range" index={1}>
            <div className="p-2.5">
              <InsetSegmented
                label="Dealing range zone"
                layoutId="db-zone"
                value={read.dealingZone?.id ?? null}
                options={DEALING_ZONES}
                onChange={(id) => {
                  const match = DEALING_ZONES.find((z) => z.id === id);
                  patchRead({ dealingZone: match ? { id: match.id, label: match.label } : null });
                }}
              />
            </div>
          </InsetGroup>
        </div>
      );
    }

    /* ---------- PO3 ---------- */
    if (key === "po3") {
      const cat = cfg.categories.find((c) => c.id === "po3");
      if (!cat) return null;
      const opts = enabledOpts(cat);
      const handlers = makeInlineHandlers({ kind: "category", categoryId: "po3" }, (added) =>
        patchRead({ po3: { id: added.id, label: added.label } }),
      );
      return (
        <InsetGroup title="Power of Three phase" index={0}>
          <div className="p-3">
            <InlineEditableChipGroup
              options={opts}
              isSelected={(o) => read.po3?.id === o.id}
              onToggle={(o) =>
                patchRead({ po3: read.po3?.id === o.id ? null : { id: o.id, label: o.label } })
              }
              editMode={panelEditMode}
              onEnterEditMode={() => setPanelEditMode(true)}
              onRevealElement={revealAboveFooter}
              categoryIdForHistory="po3"
              historicalReads={historicalReads}
              {...handlers}
            />
          </div>
        </InsetGroup>
      );
    }

    /* ---------- SESSION CONTEXT ---------- */
    if (key === "session_context") {
      const cat = cfg.categories.find((c) => c.id === "session_context");
      if (!cat) return null;
      const opts = enabledOpts(cat);
      const selected = read.sessionTags ?? [];
      const handlers = makeInlineHandlers({ kind: "category", categoryId: "session_context" }, (added) =>
        patchRead({ sessionTags: [...selected, { id: added.id, label: added.label }] }),
      );
      return (
        <InsetGroup title="Session &amp; time cues" index={0}>
          <div className="p-3">
            <InlineEditableChipGroup
              options={opts}
              isSelected={(o) => selected.some((x) => x.id === o.id)}
              onToggle={(o) => {
                const active = selected.some((x) => x.id === o.id);
                patchRead({
                  sessionTags: active
                    ? selected.filter((x) => x.id !== o.id)
                    : [...selected, { id: o.id, label: o.label }],
                });
              }}
              editMode={panelEditMode}
              onEnterEditMode={() => setPanelEditMode(true)}
              onRevealElement={revealAboveFooter}
              categoryIdForHistory="session_context"
              historicalReads={historicalReads}
              {...handlers}
            />
          </div>
        </InsetGroup>
      );
    }

    /* ---------- 1ST P.FVG & GAPS ---------- */
    if (key === "first_pfvg") {
      const cat = cfg.categories.find((c) => c.id === "first_pfvg");
      if (!cat) return null;
      const fp = read.firstPfvg ?? {};
      const anchors = cfg.firstPfvgAnchors.filter((a) => a.enabled);
      const gapOpts = enabledOpts(cat);
      const gapTags = fp.gapTags ?? [];
      const anchorHandlers = makeInlineHandlers({ kind: "configList", field: "firstPfvgAnchors" }, (added) =>
        patchRead({ firstPfvg: { ...fp, anchor: { id: added.id, label: added.label } } }),
      );
      const gapHandlers = makeInlineHandlers({ kind: "category", categoryId: "first_pfvg" }, (added) =>
        patchRead({ firstPfvg: { ...fp, gapTags: [...gapTags, { id: added.id, label: added.label }] } }),
      );

      return (
        <div className="space-y-3">
          <InsetGroup title="1st Presented FVG" index={0}>
            <div className="p-2.5">
              <InsetSegmented
                semanticColors
                label="1st P.FVG direction"
                layoutId="db-pfvg-dir"
                value={fp.direction ?? null}
                options={[
                  { id: "bullish", label: "Bullish" },
                  { id: "bearish", label: "Bearish" },
                  { id: "none", label: "None" },
                ]}
                onChange={(id) => {
                  const defaultAnchor =
                    id && id !== "none" && !fp.anchor && cfg.defaultFirstPfvgAnchorId
                      ? anchors.find((a) => a.id === cfg.defaultFirstPfvgAnchorId)
                      : null;
                  patchRead({
                    firstPfvg: {
                      ...fp,
                      direction: id,
                      ...(defaultAnchor ? { anchor: { id: defaultAnchor.id, label: defaultAnchor.label } } : {}),
                    },
                  });
                }}
              />
            </div>

            {fp.direction && fp.direction !== "none" && (
              <div className="p-2.5">
                <InsetSegmented
                  semanticColors
                  label="1st P.FVG status"
                  layoutId="db-pfvg-status"
                  value={fp.status ?? null}
                  options={[
                    { id: "respected", label: "Respected" },
                    { id: "testing", label: "Testing CE" },
                    { id: "inverted", label: "Inverted" },
                  ]}
                  onChange={(id) => patchRead({ firstPfvg: { ...fp, status: id } })}
                />
              </div>
            )}

            {((fp.direction && fp.direction !== "none") || Boolean(fp.anchor)) && (
              <div className="space-y-2 p-3">
                <p className="text-[13px] font-medium text-muted">Anchor</p>
                <InlineEditableChipGroup
                  options={anchors}
                  isSelected={(a) => fp.anchor?.id === a.id}
                  onToggle={(a) =>
                    patchRead({
                      firstPfvg: { ...fp, anchor: fp.anchor?.id === a.id ? null : { id: a.id, label: a.label } },
                    })
                  }
                  editMode={panelEditMode}
                  onEnterEditMode={() => setPanelEditMode(true)}
                  onRevealElement={revealAboveFooter}
                  addPlaceholder="e.g. 10:00 Open…"
                  {...anchorHandlers}
                />
              </div>
            )}
          </InsetGroup>

          <InsetGroup title="Gap tags" index={1}>
            <div className="p-3">
              <InlineEditableChipGroup
                options={gapOpts}
                isSelected={(o) => gapTags.some((g) => g.id === o.id)}
                onToggle={(o) => {
                  const active = gapTags.some((g) => g.id === o.id);
                  patchRead({
                    firstPfvg: {
                      ...fp,
                      gapTags: active ? gapTags.filter((g) => g.id !== o.id) : [...gapTags, { id: o.id, label: o.label }],
                    },
                  });
                }}
                editMode={panelEditMode}
                onEnterEditMode={() => setPanelEditMode(true)}
                onRevealElement={revealAboveFooter}
                categoryIdForHistory="first_pfvg"
                historicalReads={historicalReads}
                {...gapHandlers}
              />
            </div>
          </InsetGroup>
        </div>
      );
    }

    /* ---------- DRAW & NARRATIVE ---------- */
    if (key === "delivery") {
      const d = read.delivery ?? {};
      const liqQuickTargets =
        cfg.categories
          .find((c) => c.id === "liquidity")
          ?.options?.filter((o) => o.enabled)
          .slice(0, 6) ?? [];

      return (
        <div className="space-y-3">
          {liqQuickTargets.length > 0 && (
            <InsetGroup title="Quick Draw on Liquidity" index={0}>
              <div className="flex flex-wrap gap-2 p-3">
                {liqQuickTargets.map((t) => {
                  const label = t.shortLabel ?? t.label;
                  const active = d.drawOnLiquidity === label;
                  return (
                    <ToggleChip
                      key={t.id}
                      selected={active}
                      onClick={() => patchRead({ delivery: { ...d, drawOnLiquidity: active ? "" : label } })}
                    >
                      {label}
                    </ToggleChip>
                  );
                })}
              </div>
            </InsetGroup>
          )}

          <InsetGroup index={1}>
            <InsetInput
              label="Custom Target / Level"
              value={d.primaryTarget ?? ""}
              onChange={(v) => patchRead({ delivery: { ...d, primaryTarget: v } })}
              placeholder="e.g. PDH 21,480…"
            />
            <InsetInput
              label="Invalidation"
              value={d.invalidation ?? ""}
              onChange={(v) => patchRead({ delivery: { ...d, invalidation: v } })}
              placeholder="What breaks this read…"
            />
          </InsetGroup>

          <button
            type="button"
            onClick={(e) => {
              haptic.selection();
              setDeliveryScenariosOpen((v) => !v);
              revealAboveFooter(e.currentTarget);
            }}
            className="db-touch-44 min-h-[44px] rounded-xl px-2 text-[13.5px] font-medium text-muted transition-colors hover:text-ink"
          >
            {deliveryScenariosOpen ? "Hide scenarios" : "+ Bullish / Bearish scenarios"}
          </button>

          <AnimatePresence initial={false}>
            {deliveryScenariosOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: "auto", opacity: 1, transition: reduce ? { duration: 0.14 } : SPRING_PANEL }}
                exit={{ height: 0, opacity: 0, transition: { duration: 0.16 } }}
                className="overflow-hidden"
              >
                <InsetGroup>
                  <InsetInput
                    label="Bullish Scenario"
                    value={d.bullishScenario ?? ""}
                    onChange={(v) => patchRead({ delivery: { ...d, bullishScenario: v } })}
                    placeholder="If SSL sweeps & 1M Body SMT prints…"
                  />
                  <InsetInput
                    label="Bearish Scenario"
                    value={d.bearishScenario ?? ""}
                    onChange={(v) => patchRead({ delivery: { ...d, bearishScenario: v } })}
                    placeholder="If 15M MSS breaks lower…"
                  />
                </InsetGroup>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      );
    }

    /* ---------- CUSTOM CATEGORY ---------- */
    const customCat = cfg.categories.find((c) => c.id === key);
    if (!customCat) return null;
    return renderCustomGroupsControls(customCat);
  };

  /* ------------------------ Single-Scroll Focus Mode Renderer (Part 1 + Part 2) ------------------------ */

  const renderFocusMode = (key: DetailKey) => {
    const meta = getDetailMeta(key);
    if (!meta) return null;
    const focusHue = getConceptHue(key, meta.accentColor);
    const biasOpts = quickBiasCat ? enabledOpts(quickBiasCat) : [];
    const currentBias = read.dailyBias;
    const currentBiasTint = currentBias ? getBiasTint(currentBias.id) : null;
    const nextUnfilledKey = getNextUnfilledCategory(railItems, key);
    const nextUnfilledTitle = nextUnfilledKey
      ? railItems.find((r) => r.key === nextUnfilledKey)?.title ?? null
      : null;

    const slideOffset = reduce ? 0 : focusDir === 0 ? 0 : focusDir * 24;

    return (
      <motion.div
        ref={focusCardRef}
        key="daily-bias-focus-shell"
        data-focus-mode="active"
        data-focus-key={key}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: reduce ? 0.1 : 0.16 }}
        onTouchStart={(e) => {
          const t = e.touches[0];
          if (t) swipeStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = swipeStartRef.current;
          swipeStartRef.current = null;
          const t = e.changedTouches[0];
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (dx > 64 && Math.abs(dx) > Math.abs(dy) * 1.5) {
            haptic.selection();
            exitFocusMode();
          }
        }}
        className="relative flex flex-col rounded-[22px] border border-gold/35 bg-raised/96 shadow-[0_18px_44px_-16px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.09)] dark:bg-[#16161d]/96"
      >
        {/* Sticky Top: Decluttered Focus Header + Category Rail with Bias Chip at right end */}
        <div
          style={{ ...WEBKIT_BLUR_XL, top: stickyTopOffset }}
          className="sticky z-20 rounded-t-[22px] border-b border-line-soft/80 bg-raised/98 dark:border-white/[0.07] dark:bg-[#16161d]/98"
        >
          {/* Part 2 Decluttered Header Row: Back | Icon | Title + 2-line Summary | Pencil | Done */}
          <div className={cn("flex items-center justify-between gap-2", isCompact ? "px-2.5 pt-2.5 pb-2" : "px-3.5 pt-3 pb-2.5")}>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <button
                type="button"
                aria-label={focusReturnView === "summary" ? "Back to summary" : "Back to overview"}
                onClick={() => {
                  haptic.selection();
                  exitFocusMode();
                }}
                className="db-touch-44 inline-flex h-11 w-10 shrink-0 items-center justify-center rounded-xl text-muted outline-none transition-colors hover:bg-ink/[0.06] hover:text-ink focus-visible:ring-2 focus-visible:ring-gold dark:hover:bg-white/[0.08]"
              >
                <IconBack />
              </button>

              <motion.span
                layoutId={reduce || focusDir !== 0 ? undefined : `db-focus-icon-${key}`}
                className={cn(
                  "grid h-9 w-9 shrink-0 place-items-center rounded-[11px] border",
                  focusHue.tileActive,
                )}
              >
                <DailyBiasIcon id={meta.icon} className="h-4 w-4" />
              </motion.span>

              <div className="min-w-0 flex-1">
                <motion.h3
                  layoutId={reduce || focusDir !== 0 ? undefined : `db-focus-title-${key}`}
                  className="truncate text-[16px] font-semibold tracking-[-0.02em] text-ink"
                >
                  {meta.title}
                </motion.h3>
                <p
                  className={cn(
                    "line-clamp-2 text-[13px] leading-snug break-words",
                    meta.summary ? cn("font-medium", focusHue.accentText) : "text-faint",
                  )}
                >
                  {meta.summary ?? "Select options below"}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {meta.supportsEditMode && (
                <motion.button
                  type="button"
                  aria-pressed={panelEditMode}
                  aria-label={panelEditMode ? "Exit edit mode" : "Edit category"}
                  title={panelEditMode ? "Exit edit mode" : "Edit category"}
                  onClick={() => {
                    haptic.selection();
                    setPanelEditMode((v) => !v);
                  }}
                  whileTap={reduce ? undefined : { scale: 0.95 }}
                  transition={SPRING_PRESS}
                  className={cn(
                    "db-touch-44 inline-flex min-h-[44px] items-center justify-center rounded-xl border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold",
                    panelEditMode
                      ? "border-gold/60 bg-gold/[0.2] px-3 text-[13px] font-semibold text-gold-deep dark:text-gold"
                      : "w-11 border-transparent text-muted hover:bg-ink/[0.06] hover:text-ink dark:hover:bg-white/[0.08]",
                  )}
                >
                  <IconPencil className="h-4 w-4" />
                </motion.button>
              )}

              <motion.button
                type="button"
                title={
                  focusReturnView === "summary"
                    ? "Done — return to summary"
                    : nextUnfilledTitle
                      ? `Done — next: ${nextUnfilledTitle}`
                      : "Done — return to overview"
                }
                onClick={handleFocusDone}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    e.stopPropagation();
                    handleFocusDone();
                  }
                }}
                whileTap={reduce ? undefined : { scale: 0.96 }}
                transition={SPRING_PRESS}
                className="db-touch-44 min-h-[44px] rounded-xl border border-gold/45 bg-gold/[0.16] px-3.5 text-[14px] font-semibold text-gold-deep outline-none transition-all hover:bg-gold/[0.24] focus-visible:ring-2 focus-visible:ring-gold dark:border-gold/35 dark:bg-gold/[0.18] dark:text-gold dark:hover:bg-gold/[0.26]"
              >
                Done
              </motion.button>
            </div>
          </div>

          {/* Pinned Category Rail + Bias Chip at the right end */}
          <div className="flex items-center gap-1.5 border-t border-line-soft/65 px-2.5 py-2 dark:border-white/[0.06]">
            <div
              role="navigation"
              aria-label="Category quick switcher"
              className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            >
              {railItems.map((item) => {
                const isCurrent = item.key === key;
                const itemHue = getConceptHue(item.key, item.accentColor);
                return (
                  <motion.button
                    key={item.key}
                    ref={(el) => {
                      railButtonRefs.current[item.key] = el;
                    }}
                    type="button"
                    aria-label={`${item.title}${item.filled ? " (filled)" : ""}`}
                    aria-current={isCurrent ? "true" : undefined}
                    title={item.summary ? `${item.title}: ${item.summary}` : item.title}
                    onClick={() => {
                      haptic.selection();
                      switchFocusCategory(item.key);
                    }}
                    whileTap={reduce ? undefined : { scale: 0.93 }}
                    transition={SPRING_PRESS}
                    className={cn(
                      "relative isolate grid shrink-0 place-items-center rounded-[11px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold",
                      isCompact ? "db-touch-44 h-11 w-11" : "h-9 w-9",
                      isCurrent
                        ? itemHue.accentText
                        : "bg-ink/[0.04] text-muted hover:text-ink dark:bg-white/[0.04] dark:hover:bg-white/[0.08]",
                    )}
                  >
                    {isCurrent && (
                      <motion.span
                        layoutId="db-focus-rail-active"
                        transition={reduce ? { duration: 0.1 } : SPRING_SEGMENT}
                        className={cn("absolute inset-0 -z-10 rounded-[11px] border shadow-sm", itemHue.tileActive)}
                      />
                    )}
                    <DailyBiasIcon id={item.icon} className="h-4 w-4" />
                    {item.filled && (
                      <span
                        aria-hidden
                        className={cn("absolute top-1 right-1 h-1.5 w-1.5 rounded-full", itemHue.dot)}
                      />
                    )}
                  </motion.button>
                );
              })}
            </div>

            {/* Bias Chip pinned at right end of category rail row */}
            {quickBiasCat && (
              <div className="flex shrink-0 items-center gap-1.5 pl-1 border-l border-line-soft/80 dark:border-white/[0.1]" data-focus-keep-open="true">
                <button
                  type="button"
                  aria-expanded={biasPopoverOpen}
                  aria-label="Change daily bias"
                  onClick={() => {
                    haptic.selection();
                    setBiasPopoverOpen((v) => !v);
                  }}
                  className={cn(
                    "db-touch-44 inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold",
                    currentBiasTint
                      ? currentBiasTint.badge
                      : "border-line/80 bg-surface/80 text-muted hover:border-line-strong hover:text-ink dark:border-white/[0.1] dark:bg-white/[0.04]",
                  )}
                >
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", currentBiasTint ? currentBiasTint.dot : "bg-faint")}
                    aria-hidden
                  />
                  <span>{currentBias?.label ?? "Bias"}</span>
                </button>
              </div>
            )}
          </div>

          {/* Compact Bias Popover (change bias without leaving Focus Mode) */}
          <AnimatePresence initial={false}>
            {biasPopoverOpen && quickBiasCat && biasOpts.length > 0 && (
              <motion.div
                key="focus-bias-popover"
                data-focus-keep-open="true"
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={{ opacity: 0, transition: { duration: 0.1 } }}
                transition={reduce ? { duration: 0.1 } : SPRING_PANEL}
                className="border-t border-line-soft/75 bg-surface/95 px-3 py-2.5 dark:border-white/[0.06] dark:bg-black/35"
              >
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="text-[13px] font-medium text-muted">Daily Bias</span>
                  <button
                    type="button"
                    onClick={() => setBiasPopoverOpen(false)}
                    className="rounded-lg px-2 py-0.5 text-[13px] font-medium text-muted hover:text-ink"
                  >
                    Close
                  </button>
                </div>
                <BiasSegmentedControl
                  label={quickBiasCat.label}
                  iconsOnly={iconsOnlyBias}
                  value={read.dailyBias?.id ?? null}
                  options={biasOpts.map((o) => ({
                    id: o.id,
                    label: o.label,
                    icon: iconForBias(o),
                  }))}
                  onChange={(id) => {
                    const match = biasOpts.find((o) => o.id === id);
                    patchRead({ dailyBias: match ? { id: match.id, label: match.label } : null });
                    setBiasPopoverOpen(false);
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Single-Scroll Category Body with dynamic footer clearance (footerHeight + 24px) */}
        <div
          data-focus-body="true"
          onFocusCapture={(e) => {
            const target = e.target as HTMLElement | null;
            if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) {
              revealAboveFooter(target);
            }
          }}
          style={{ paddingBottom: footerHeight + FOOTER_CLEARANCE_GAP }}
          className="p-3.5"
        >
          {/* Focus Edit Mode Toolbar: Clear + Rename/Style + Delete Category (Part 2 & 3f) */}
          <AnimatePresence initial={false}>
            {panelEditMode && (
              <motion.div
                key="focus-edit-bar"
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                transition={reduce ? { duration: 0.1 } : SPRING_PANEL}
                className="mb-3.5 space-y-2 rounded-[14px] border border-gold/35 bg-gold/[0.08] p-2.5"
              >
                <p className="px-1 text-[13px] text-gold-deep dark:text-gold">
                  Tap an option to rename, drag to reorder, or tap − to remove.
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {meta.categoryId && (
                    <button
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        setEditSheetTarget({ categoryId: meta.categoryId!, initialMode: "edit" });
                      }}
                      className="db-touch-44 min-h-[44px] rounded-xl border border-line/80 bg-surface/90 px-3 text-[13px] font-medium text-ink transition-colors hover:border-gold/55 dark:bg-white/[0.05]"
                    >
                      Rename &amp; style
                    </button>
                  )}
                  {meta.hasValue && (
                    <button
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        clearForCategory(key)();
                      }}
                      className="db-touch-44 min-h-[44px] rounded-xl border border-line/80 bg-surface/90 px-3 text-[13px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink dark:bg-white/[0.05]"
                    >
                      Clear
                    </button>
                  )}
                  {meta.categoryId && meta.categoryId !== "htf_bias" && (
                    <button
                      type="button"
                      onClick={() => {
                        haptic.selection();
                        setEditSheetTarget({ categoryId: meta.categoryId!, initialMode: "confirmDelete" });
                      }}
                      className="db-touch-44 min-h-[44px] rounded-xl border border-loss/40 bg-loss/[0.1] px-3 text-[13px] font-semibold text-loss transition-colors hover:bg-loss/[0.18]"
                    >
                      Delete category
                    </button>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={`focus-body-${key}`}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: slideOffset }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: -slideOffset }}
              transition={reduce ? { duration: 0.1 } : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {renderDetailBody(key)}
            </motion.div>
          </AnimatePresence>
        </div>
      </motion.div>
    );
  };

  /* ------------------------ Bird's-Eye Summary Renderer (Part 4) ------------------------ */

  const renderSummaryView = () => {
    const currentBias = read.dailyBias;
    const biasTint = currentBias ? getBiasTint(currentBias.id) : null;
    const summaryGridClass = isCompact ? "grid-cols-1" : "grid-cols-2";

    return (
      <motion.div
        key="birdseye-summary-view"
        data-plan-mode="summary"
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
        exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
        transition={reduce ? { duration: 0.12 } : SPRING_PANEL}
        className="space-y-2.5"
      >
        {/* Hero Card: Large Tinted Bias Chip + Session Badge + Progress Ring */}
        <div
          style={WEBKIT_BLUR_MD}
          className="flex flex-wrap items-center justify-between gap-2.5 rounded-[18px] border border-line/85 bg-raised/94 px-3.5 py-2.5 shadow-[0_6px_20px_-10px_rgba(0,0,0,0.28),inset_0_1px_0_rgba(255,255,255,0.09)] dark:border-white/[0.1] dark:bg-[#17171f]/95"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            {currentBias && biasTint ? (
              <span
                className={cn(
                  "inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[15px] font-semibold tracking-[-0.015em]",
                  biasTint.badge,
                )}
              >
                <span className={cn("h-2 w-2 rounded-full", biasTint.dot)} aria-hidden />
                <span>{currentBias.label}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-2 rounded-full border border-dashed border-line-strong/80 px-3.5 py-1.5 text-[14px] font-medium text-faint">
                Bias not set
              </span>
            )}

            <span
              role="status"
              aria-label={`${formatSessionBadge(session)} · ${session.nyTime} NY`}
              title={`${formatSessionBadge(session)} · ${session.nyTime} NY`}
              className="inline-flex h-6 w-6 items-center justify-center rounded-full"
            >
              <span
                className={cn(
                  "h-2.5 w-2.5 rounded-full transition-colors",
                  session.killZoneActive
                    ? "animate-pulse bg-profit shadow-[0_0_10px_rgba(34,197,94,0.85)]"
                    : "bg-ink/25 dark:bg-white/25",
                )}
                aria-hidden
              />
            </span>
          </div>

          <SummaryProgressRing filled={filledCount} total={totalCount} />
        </div>

        {/* All Categories Grid (2-col Full/Medium, 1-col Compact; tap any to focus & Back returns to Summary) */}
        <div className={cn("grid gap-2", summaryGridClass)} role="list" aria-label="Daily Bias summary">
          {allTiles.map((tile, idx) => (
            <div key={tile.key} role="listitem">
              <SummaryCategoryCard
                tileKey={tile.key}
                title={tile.title}
                icon={tile.icon}
                accentColor={tile.accentColor}
                value={tile.fullSummary}
                index={idx}
                onFocus={() => enterFocusMode(tile.key, "summary")}
              />
            </div>
          ))}
        </div>

        {/* Quick Read preview if present */}
        {quickRead.trim().length > 0 && (
          <div className="rounded-[14px] border border-line/80 bg-surface/80 px-3 py-2 text-[13.5px] text-ink dark:border-white/[0.08] dark:bg-white/[0.03]">
            <span className="mr-1.5 text-[12px] font-semibold uppercase tracking-[0.04em] text-muted">Quick Read</span>
            <span className="leading-snug">{quickRead.trim()}</span>
          </div>
        )}
      </motion.div>
    );
  };

  /* ------------------------ Edit Sheet Target & Grid Layout ------------------------ */

  const editSheetCategory = editSheetTarget
    ? cfg.categories.find((c) => c.id === editSheetTarget.categoryId) ?? null
    : null;

  const tileGridColsClass =
    layoutTier === "full" ? "grid-cols-3" : layoutTier === "medium" ? "grid-cols-2" : "grid-cols-1";

  return (
    <div className={cn("space-y-4", !activeDetail && "overflow-x-clip")}>
      {/* Scoped styles: 44px embed touch targets + subtle ~1deg iOS wiggle (disabled under prefers-reduced-motion) */}
      <style>{`
        .eb-embed-flow .db-touch-44{min-height:44px !important;}
        @keyframes db-wiggle {
          0%, 100% { transform: rotate(-0.85deg); }
          50% { transform: rotate(0.85deg); }
        }
        .db-tile-wiggle {
          animation: db-wiggle 0.28s ease-in-out infinite;
          transform-origin: center center;
        }
        @media (prefers-reduced-motion: reduce) {
          .db-tile-wiggle { animation: none !important; }
        }
      `}</style>

      {/* Screen reader live region for keyboard reorder & focus transitions */}
      <div role="status" aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <div
        ref={rootRef}
        data-layout-tier={layoutTier}
        data-container-width={Math.round(containerWidth)}
        style={DAILY_BIAS_FONT_STYLE}
        className="space-y-3"
      >
        {/* Header Row: Kill Zone Dot + Plan|Summary Segmented + Pencil/Done Morph */}
        {!activeDetail && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              {viewMode === "plan" && (
                <span
                  role="status"
                  aria-label={`${formatSessionBadge(session)} · ${session.nyTime} NY`}
                  title={`${formatSessionBadge(session)} · ${session.nyTime} NY`}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-line/70 bg-surface/70 dark:border-white/[0.08] dark:bg-white/[0.04]"
                >
                  <span
                    className={cn(
                      "h-2.5 w-2.5 rounded-full transition-colors",
                      session.killZoneActive
                        ? "animate-pulse bg-[#30D158] shadow-[0_0_10px_rgba(48,209,88,0.85)]"
                        : "bg-ink/25 dark:bg-white/25",
                    )}
                    aria-hidden
                  />
                </span>
              )}
              {analysis.initialSnapshot && (
                <span
                  role="status"
                  aria-label={`Original read preserved (${analysis.initialSnapshot.session.primaryLabel} · ${analysis.initialSnapshot.session.nyTime})${narrativeUpdated ? " — Updating current read" : ""}`}
                  title={`Original read preserved (${analysis.initialSnapshot.session.primaryLabel} · ${analysis.initialSnapshot.session.nyTime})${narrativeUpdated ? " — Updating current read" : ""}`}
                  className={cn(
                    "inline-flex h-7 w-7 items-center justify-center rounded-full border transition-colors",
                    narrativeUpdated
                      ? "border-[#D8B36A]/35 bg-[#D8B36A]/[0.12] text-[#D8B36A]"
                      : "border-line/70 bg-surface/70 text-muted dark:border-white/[0.08] dark:bg-white/[0.04]",
                  )}
                >
                  <IconHistory className="h-3.5 w-3.5" />
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {lastUsedRead && viewMode === "plan" && !overviewEditMode && (
                <motion.button
                  type="button"
                  onClick={handleApplyLastSession}
                  whileTap={reduce ? undefined : { scale: 0.94 }}
                  transition={SPRING_PRESS}
                  aria-label={appliedLastFlash ? "Applied previous plan" : "Copy previous plan"}
                  title="Apply options from your most recent saved plan"
                  className={cn(
                    "db-touch-44 inline-flex h-9 w-9 items-center justify-center rounded-full border outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold",
                    appliedLastFlash
                      ? "border-[#30D158]/40 bg-[#30D158]/[0.14] text-[#30D158]"
                      : "border-line/80 bg-surface/80 text-muted hover:border-gold/45 hover:text-ink dark:border-white/[0.08] dark:bg-white/[0.04]",
                  )}
                >
                  {appliedLastFlash ? <IconCheck className="h-4 w-4" /> : <IconHistory className="h-4 w-4" />}
                </motion.button>
              )}

              {/* Unified compact glass capsule: Plan | Summary + Edit */}
              <div className="inline-flex items-center gap-0.5 rounded-[14px] border border-line/80 bg-ink/[0.05] p-0.5 dark:border-white/[0.08] dark:bg-[#111116]/90">
                <ViewModeSegmented
                  borderless
                  value={viewMode}
                  onChange={(nextMode) => {
                    setViewMode(nextMode);
                    if (nextMode === "summary") {
                      setOverviewEditMode(false);
                      setCustomizerOpen(false);
                      setQuickCreateOpen(false);
                      setEditSheetTarget(null);
                    }
                  }}
                />
                {viewMode === "plan" && (
                  <>
                    <span className="mx-0.5 h-5 w-px bg-line/70 dark:bg-white/[0.08]" aria-hidden />
                    <motion.button
                      type="button"
                      layout={!reduce}
                      transition={reduce ? { duration: 0.12 } : SPRING_SEGMENT}
                      onClick={() => {
                        haptic.selection();
                        setOverviewEditMode((v) => {
                          const next = !v;
                          if (!next) {
                            setEditSheetTarget(null);
                            setQuickCreateOpen(false);
                            setCustomizerOpen(false);
                          }
                          return next;
                        });
                      }}
                      whileTap={reduce ? undefined : { scale: 0.94 }}
                      aria-pressed={overviewEditMode}
                      aria-label={overviewEditMode ? "Done editing" : "Customize cards"}
                      title={overviewEditMode ? "Done editing" : "Customize cards"}
                      className={cn(
                        "db-touch-44 inline-flex min-h-[36px] items-center justify-center rounded-[10px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold",
                        overviewEditMode
                          ? "bg-gradient-to-b from-gold-strong to-gold-deep px-3 text-[12.5px] font-semibold text-on-gold shadow-[0_4px_12px_-6px_var(--gold-strong)]"
                          : "w-9 text-muted hover:bg-white/[0.06] hover:text-ink",
                      )}
                    >
                      {overviewEditMode ? <span>Done</span> : <IconPencil className="h-3.5 w-3.5" />}
                    </motion.button>
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* In-Section Full Customiser Sheet (opened via quiet "Advanced" row in Edit Mode) */}
        <DailyBiasCustomizer
          mode="inline"
          open={customizerOpen}
          onClose={() => setCustomizerOpen(false)}
          config={cfg}
          onSave={onSaveConfig}
          historicalReads={historicalReads}
        />

        {/* Compact Tile Edit Sheet / History-Safe Delete Confirm */}
        <AnimatePresence initial={false}>
          {editSheetCategory && editSheetTarget && (
            <div
              key={`edit-sheet-wrap-${editSheetCategory.id}`}
              data-focus-keep-open="true"
              className={cn(
                isCompact && "fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3",
              )}
              style={isCompact ? WEBKIT_BLUR_MD : undefined}
              onClick={isCompact ? () => setEditSheetTarget(null) : undefined}
            >
              <div
                className={cn(isCompact && "max-h-[90vh] w-full max-w-[380px] overflow-y-auto")}
                onClick={isCompact ? (e) => e.stopPropagation() : undefined}
              >
                <CompactTileEditSheet
                  category={editSheetCategory}
                  usedCount={countCategoryHistoryUsage(editSheetCategory.id, historicalReads)}
                  initialMode={editSheetTarget.initialMode}
                  onClose={() => setEditSheetTarget(null)}
                  onSaveMeta={(patch) => {
                    onSaveConfig(updateCategoryMeta(cfg, editSheetCategory.id, patch));
                    if (patch.hidden && activeDetail === editSheetCategory.id) {
                      exitFocusMode();
                    }
                  }}
                  onDelete={() => {
                    onSaveConfig(deleteCategoryFromConfig(cfg, editSheetCategory.id));
                    if (activeDetail === editSheetCategory.id) exitFocusMode();
                  }}
                />
              </div>
            </div>
          )}
        </AnimatePresence>

        {/* Lightweight Quick Create Sheet (opened from "+ New" tile in Edit Mode) */}
        <AnimatePresence initial={false}>
          {quickCreateOpen && (
            <div
              key="qc-wrap"
              data-focus-keep-open="true"
              className={cn(
                isCompact && "fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3",
              )}
              style={isCompact ? WEBKIT_BLUR_MD : undefined}
              onClick={isCompact ? () => setQuickCreateOpen(false) : undefined}
            >
              <div
                className={cn(isCompact && "max-h-[90vh] w-full max-w-[380px] overflow-y-auto")}
                onClick={isCompact ? (e) => e.stopPropagation() : undefined}
              >
                <QuickCreateCategorySheet
                  onCancel={() => setQuickCreateOpen(false)}
                  onCreate={(input) => {
                    const { config: nextCfg, category } = createQuickCategory(cfg, input);
                    onSaveConfig(nextCfg);
                    setQuickCreateOpen(false);
                    setOverviewEditMode(false);
                    setFocusReturnView("plan");
                    setFocusDir(0);
                    setActiveDetail(category.id);
                    setFocusAddOptionFor(category.id);
                    announce(`Created and focused ${category.label}`);
                  }}
                />
              </div>
            </div>
          )}
        </AnimatePresence>

        {/* Shared-Element Morph: Plan Overview <-> Bird's-Eye Summary <-> Single-Scroll Focus Mode */}
        <LayoutGroup id="daily-bias-focus">
            {activeDetail ? (
              renderFocusMode(activeDetail)
            ) : viewMode === "summary" ? (
              renderSummaryView()
            ) : (
              <motion.div
                key="capture-mode"
                data-plan-mode="capture"
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, transition: SPRING_PANEL }}
                className="space-y-3"
              >
                {/* 1. 4-Way Native Apple Segmented Bias Control */}
                {quickBiasCat && (
                  <BiasSegmentedControl
                    label={quickBiasCat.label}
                    iconsOnly={iconsOnlyBias}
                    value={read.dailyBias?.id ?? null}
                    options={enabledOpts(quickBiasCat).map((o) => ({
                      id: o.id,
                      label: o.label,
                      icon: iconForBias(o),
                    }))}
                    onChange={(id) => {
                      const match = enabledOpts(quickBiasCat).find((o) => o.id === id);
                      patchRead({ dailyBias: match ? { id: match.id, label: match.label } : null });
                    }}
                  />
                )}

                {/* Edit Mode Helper Banner */}
                <AnimatePresence initial={false}>
                  {overviewEditMode && (
                    <motion.p
                      key="edit-hint"
                      initial={{ opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      className="rounded-xl bg-gold/[0.09] px-3 py-1.5 text-[13px] font-medium text-gold-deep dark:text-gold"
                    >
                      Tap a tile to edit, drag to reorder, or use Alt+Arrows.
                    </motion.p>
                  )}
                </AnimatePresence>

                {/* 2. ONE Continuous Unified Grid (Full: 3 cols, Medium: 2 cols, Compact: 1 col) */}
                <div
                  data-grid="unified"
                  className={cn("grid gap-2.5", tileGridColsClass, overviewEditMode && "px-1.5 pt-1.5")}
                  role="list"
                  aria-label="Daily bias categories"
                >
                  {allTiles.map((tile, idx) => (
                    <motion.div
                      key={tile.key}
                      layout={!reduce && overviewEditMode}
                      initial={reduce ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={reduce ? { duration: 0.1 } : { duration: 0.22, delay: Math.min(idx * 0.024, 0.28), ease: [0.22, 1, 0.36, 1] }}
                      role="listitem"
                      className="h-full"
                    >
                      <CompactHorizontalTile
                        tileKey={tile.key}
                        buttonRef={(el) => {
                          tileRefs.current[tile.key] = el;
                        }}
                        title={tile.title}
                        tag={tile.tag}
                        icon={tile.icon}
                        accentColor={tile.accentColor}
                        summary={tile.summary}
                        filled={tile.filled}
                        editMode={overviewEditMode}
                        canEdit={Boolean(tile.categoryId)}
                        canDelete={Boolean(tile.categoryId && tile.categoryId !== "htf_bias")}
                        isDragging={draggingCatId === tile.categoryId}
                        isDropTarget={Boolean(tile.categoryId && dropTargetTileId === tile.categoryId)}
                        wiggleIndex={idx}
                        onClick={() => {
                          if (overviewEditMode && tile.categoryId) {
                            setEditSheetTarget({ categoryId: tile.categoryId, initialMode: "edit" });
                          } else {
                            enterFocusMode(tile.key, "plan");
                          }
                        }}
                        onEnterEditMode={
                          tile.categoryId
                            ? () => {
                                setOverviewEditMode(true);
                                announce(`Entered edit mode on ${tile.title}`);
                              }
                            : undefined
                        }
                        onDeleteRequest={
                          tile.categoryId
                            ? () => {
                                const used = countCategoryHistoryUsage(tile.categoryId!, historicalReads);
                                const catObj = cfg.categories.find((c) => c.id === tile.categoryId);
                                if (used > 0 || catObj?.builtIn) {
                                  setEditSheetTarget({ categoryId: tile.categoryId!, initialMode: "confirmDelete" });
                                } else {
                                  onSaveConfig(deleteCategoryFromConfig(cfg, tile.categoryId!));
                                }
                              }
                            : undefined
                        }
                        onKeyReorder={
                          tile.categoryId
                            ? (delta) => handleKeyboardReorder(tile.categoryId!, delta)
                            : undefined
                        }
                        onDragStart={
                          tile.categoryId
                            ? (e) => {
                                setDraggingCatId(tile.categoryId!);
                                e.dataTransfer.effectAllowed = "move";
                                e.dataTransfer.setData("text/plain", tile.categoryId!);
                              }
                            : undefined
                        }
                        onDragOver={
                          tile.categoryId
                            ? (e) => {
                                if (!draggingCatId) return;
                                e.preventDefault();
                                e.stopPropagation();
                                setDropTargetTileId(tile.categoryId!);
                              }
                            : undefined
                        }
                        onDragLeave={() => {
                          if (dropTargetTileId === tile.categoryId) setDropTargetTileId(null);
                        }}
                        onDrop={
                          tile.categoryId
                            ? (e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                handleTileDrop(tile.categoryId!);
                              }
                            : undefined
                        }
                        onDragEnd={() => {
                          setDraggingCatId(null);
                          setDropTargetTileId(null);
                        }}
                      />
                    </motion.div>
                  ))}

                  {/* "+ New" tile appears at END of grid ONLY in Edit Mode */}
                  <AnimatePresence>
                    {overviewEditMode && (
                      <motion.div key="new-category-tile" layout={!reduce} role="listitem" className="h-full">
                        <NewCategoryTile
                          onClick={() => {
                            setEditSheetTarget(null);
                            setQuickCreateOpen(true);
                          }}
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Hidden Categories Strip — ONLY in Edit Mode when hidden categories exist */}
                <AnimatePresence initial={false}>
                  {overviewEditMode && hiddenCategories.length > 0 && (
                    <motion.div
                      key="hidden-strip"
                      data-hidden-strip="true"
                      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0 }}
                      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
                      transition={reduce ? { duration: 0.12 } : SPRING_PANEL}
                      className="space-y-2 rounded-[16px] border border-dashed border-line-strong/80 bg-surface/65 p-3 dark:border-white/[0.12] dark:bg-white/[0.025]"
                    >
                      <p className="text-[13px] font-medium text-muted">
                        Hidden ({hiddenCategories.length}) — tap to restore
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {hiddenCategories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onClick={() => {
                              haptic.selection();
                              onSaveConfig(restoreHiddenCategory(cfg, cat.id));
                              announce(`Restored ${cat.label}`);
                            }}
                            className="db-touch-44 inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-line/85 bg-raised px-3 text-[13px] font-medium text-muted transition-colors hover:border-gold/55 hover:text-ink dark:border-white/[0.1]"
                          >
                            <IconPlus className="h-3.5 w-3.5 text-gold-deep dark:text-gold" />
                            <span>{cat.label}</span>
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Quiet "Advanced" row — ONLY in Edit Mode, opens full DailyBiasCustomizer sheet */}
                <AnimatePresence initial={false}>
                  {overviewEditMode && (
                    <motion.div
                      key="advanced-row"
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      className="pt-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          setEditSheetTarget(null);
                          setQuickCreateOpen(false);
                          setCustomizerOpen((v) => !v);
                        }}
                        className="db-touch-44 flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[14px] border border-line/75 bg-surface/65 px-3.5 text-[13.5px] font-medium text-muted outline-none transition-colors hover:border-gold/45 hover:text-ink focus-visible:ring-2 focus-visible:ring-gold dark:border-white/[0.08] dark:bg-white/[0.025]"
                      >
                        <span className="inline-flex items-center gap-2">
                          <IconSliders className="h-4 w-4" />
                          <span>Advanced</span>
                        </span>
                        <span className="text-[13px] text-faint">Sub-groups, states &amp; reset</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
        </LayoutGroup>
      </div>

      {/* Quick Read stays below Plan and Summary, hidden during Focus Mode */}
      {!activeDetail && (
        <div className="pt-0.5">
          <TextBlock
            id="flow-plan"
            aria-label="Quick read"
            value={quickRead}
            onChange={(e) => onChangeQuickRead(e.target.value)}
            placeholder="Quick read…"
            className="min-h-[2.75rem] rounded-[18px] border-white/[0.08] bg-white/[0.038] py-2.5 text-[14.5px] backdrop-blur-xl"
          />
        </div>
      )}
    </div>
  );
}
