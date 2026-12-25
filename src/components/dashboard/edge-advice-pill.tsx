"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { haptic } from "@/lib/haptics";
import type {
  AdviceIconKind,
  DashboardAdviceItem,
  DashboardAdviceResult,
} from "@/lib/dashboard-advice";
import { cn } from "@/lib/utils";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

const BELL_GLOW =
  "transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:border-amber-600/80 hover:shadow-[0_0_14px_-1px_rgba(183,142,62,0.38)] dark:hover:border-gold/85 dark:hover:shadow-[0_0_16px_-1px_rgba(216,179,106,0.36)]";

const CARD_POP_HOVER =
  "transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-[2px] hover:scale-[1.01] active:scale-[0.995] hover:border-amber-600/85 hover:shadow-[0_10px_24px_-10px_rgba(183,142,62,0.42),0_0_0_1px_rgba(183,142,62,0.22)] dark:hover:border-gold/90 dark:hover:shadow-[0_12px_28px_-10px_rgba(216,179,106,0.38),0_0_0_1px_rgba(216,179,106,0.2)]";

function withSampleParam(href: string, sampleScenario?: "1" | "2" | null): string {
  if (!sampleScenario) return href;
  return href.includes("?") ? `${href}&sample=${sampleScenario}` : `${href}?sample=${sampleScenario}`;
}

function destinationLabelForHref(href: string): string {
  if (href.includes("tab=prop")) return "Prop Drawdown";
  if (href.includes("tab=math-risk")) return "Math Edge · Risk";
  if (href.includes("tab=math-edge")) return "Math Edge";
  if (href.includes("tab=discipline")) return "Discipline";
  if (href.includes("tab=behaviour")) return "Behaviour";
  if (href.includes("tab=strategies")) return "Strategies";
  return "Analytics";
}

function guidanceForItem(item: DashboardAdviceItem): string {
  if (item.isStopTrading) {
    return "Drawdown limit is reached. Pause new entries and review your prop risk rules before resuming.";
  }
  if (item.tier === "watch") {
    return "Early pattern from fewer than 20 trades. Keep logging and monitor before changing your core rules.";
  }
  switch (item.icon) {
    case "drawdown":
    case "size":
      return "Cap risk per trade at this ceiling to protect remaining drawdown room and keep ruin risk low.";
    case "edge":
      return "Recent expectancy has shifted lower. Review your latest executions in Math Edge before scaling.";
    case "stop-ban":
      return "Widening stops after entry increases tail losses. Keep your initial stop fixed once filled.";
    case "breakeven":
      return "Follow this stop-management threshold based on your historical R-multiple outcome curve.";
    case "stop-room":
      return "Multiple stopped trades later reached target. Test wider structural stop placement with smaller size.";
    case "setup-skip":
      return "This setup is dragging net expectancy. Pause it or tighten entry filters until edge returns.";
    case "setup-focus":
      return "This setup shows strong positive expectancy. Prioritize A+ triggers here during your session.";
    case "cooldown":
      return "Rapid re-entries after losses hurt expectancy. Step away for at least 5 minutes to reset.";
    case "cap":
      return "Later trades in the session show negative expectancy. Stop once you hit your daily trade cap.";
    case "discipline":
      return "Rule adherence is below target. Review which checklist rule is slipping most often.";
    case "simplify":
      return "Rules show elevated overfit risk. Favor fewer, cleaner conditions that hold out-of-sample.";
    case "log-sl":
    default:
      return "Record an initial stop loss on every trade so R-multiples and sizing math stay accurate.";
  }
}

/* ---- Highlight numeric values with semantic colors ---- */

const NUMBER_TOKEN_RE =
  /([+−-]?[$₹€£¥]\d[\d,]*(?:\.\d+)?(?:\s*\/\s*trade)?|[+−-]\d+(?:\.\d+)?R|\d+(?:\.\d+)?%|\b\d+\+\s*min\b|\b\d+(?:\.\d+)?(?:×|d)\b|\b\d+\s*trades\/day\b)/gi;

function HighlightedText({
  text,
  variant,
}: {
  text: string;
  variant: "action" | "reason";
}): ReactNode {
  const parts: ReactNode[] = [];
  let lastIdx = 0;
  let match: RegExpExecArray | null;
  NUMBER_TOKEN_RE.lastIndex = 0;

  while ((match = NUMBER_TOKEN_RE.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }
    const token = match[0];
    const isNegative = token.startsWith("−") || token.startsWith("-");
    const isPositive = token.startsWith("+");
    const isCurrency = /[$₹€£¥]/.test(token);
    const isPct = token.endsWith("%");

    let colorClass: string;
    if (isNegative) {
      colorClass = "text-loss";
    } else if (isPositive) {
      colorClass = "text-profit";
    } else if (variant === "action") {
      colorClass = isCurrency
        ? "text-amber-700 dark:text-gold"
        : "text-sky-600 dark:text-sky-300";
    } else if (isPct) {
      colorClass = "text-amber-700 dark:text-amber-300";
    } else if (isCurrency) {
      colorClass = "text-sky-600 dark:text-sky-300";
    } else {
      colorClass = "text-violet-600 dark:text-violet-300";
    }

    parts.push(
      <span
        key={`${match.index}-${token}`}
        className={cn("num font-semibold", colorClass)}
      >
        {token}
      </span>,
    );
    lastIdx = match.index + token.length;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }
  return parts.length > 0 ? parts : text;
}

/* ---- Icons ---- */

function BellIcon({ className = "h-[18px] w-[18px]" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function CloseIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function CheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function ChevronDownIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

function ChevronLeftIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function ChevronRightIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

function ArrowUpRightIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="M7 17 17 7" />
      <path d="M8 7h9v9" />
    </svg>
  );
}

function ActionGlyph({ kind, className }: { kind: AdviceIconKind; className?: string }) {
  const cls = className ?? "h-4 w-4";
  switch (kind) {
    case "drawdown":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M12 3 4 7v6c0 5 3.4 7.8 8 9 4.6-1.2 8-4 8-9V7l-8-4Z" />
          <path d="M12 8v4.5" />
          <path d="M12 16h.01" />
        </svg>
      );
    case "size":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M12 3v18" />
          <path d="M17 7H9.5a3 3 0 0 0 0 6h5a3 3 0 0 1 0 6H7" />
        </svg>
      );
    case "edge":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <polyline points="22 17 13.5 8.5 8.5 13.5 2 7" />
          <polyline points="16 17 22 17 22 11" />
        </svg>
      );
    case "stop-ban":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2" />
          <path d="m15 9-6 6" />
          <path d="m9 9 6 6" />
        </svg>
      );
    case "breakeven":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <rect x="4" y="11" width="16" height="10" rx="2.5" />
          <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
      );
    case "stop-room":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M8 3H5a2 2 0 0 0-2 2v3" />
          <path d="M21 8V5a2 2 0 0 0-2-2h-3" />
          <path d="M3 16v3a2 2 0 0 0 2 2h3" />
          <path d="M16 21h3a2 2 0 0 0 2-2v-3" />
        </svg>
      );
    case "setup-skip":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="M10 9v6" />
          <path d="M14 9v6" />
        </svg>
      );
    case "setup-focus":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <polyline points="22 7 13.5 15.5 8.5 10.5 2 17" />
          <polyline points="16 7 22 7 22 13" />
        </svg>
      );
    case "cooldown":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 1.5" />
          <path d="M9 2h6" />
        </svg>
      );
    case "cap":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="M12 20V10" />
          <path d="M18 20V4" />
          <path d="M6 20v-4" />
          <path d="M3 4h18" />
        </svg>
      );
    case "discipline":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "simplify":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
          <path d="m3 12 9 4.5 9-4.5" />
          <path d="m3 16.5 9 4.5 9-4.5" />
        </svg>
      );
    case "log-sl":
    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden>
          <circle cx="12" cy="12" r="9" />
          <circle cx="12" cy="12" r="4" />
          <circle cx="12" cy="12" r="1" />
        </svg>
      );
  }
}

/** Distinct category-colored glass icon badges for immediate visual scanning. */
function iconPalette(item: DashboardAdviceItem): string {
  if (item.tier === "watch") {
    switch (item.icon) {
      case "breakeven":
      case "cap":
        return "border-sky-500/30 bg-sky-500/12 text-sky-600 dark:text-sky-300";
      case "cooldown":
      case "stop-room":
      case "simplify":
        return "border-violet-500/30 bg-violet-500/12 text-violet-600 dark:text-violet-300";
      case "discipline":
      case "setup-focus":
        return "border-emerald-500/30 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300";
      default:
        return "border-amber-500/30 bg-amber-500/12 text-amber-700 dark:text-gold";
    }
  }

  switch (item.icon) {
    case "drawdown":
      return item.tone === "urgent"
        ? "border-loss/35 bg-loss/14 text-loss"
        : "border-gold/40 bg-gold/16 text-amber-700 dark:text-gold";
    case "size":
      return item.tone === "urgent"
        ? "border-loss/35 bg-loss/14 text-loss"
        : "border-emerald-500/35 bg-emerald-500/14 text-emerald-600 dark:text-emerald-300";
    case "edge":
      return "border-rose-500/35 bg-rose-500/14 text-rose-600 dark:text-rose-400";
    case "stop-ban":
      return "border-loss/35 bg-loss/14 text-loss";
    case "breakeven":
      return "border-sky-500/35 bg-sky-500/14 text-sky-600 dark:text-sky-300";
    case "stop-room":
      return "border-indigo-500/35 bg-indigo-500/14 text-indigo-600 dark:text-indigo-300";
    case "setup-skip":
      return "border-orange-500/35 bg-orange-500/14 text-orange-600 dark:text-orange-400";
    case "setup-focus":
      return "border-emerald-500/35 bg-emerald-500/14 text-emerald-600 dark:text-emerald-300";
    case "cooldown":
      return "border-violet-500/35 bg-violet-500/14 text-violet-600 dark:text-violet-300";
    case "cap":
      return "border-cyan-500/35 bg-cyan-500/14 text-cyan-600 dark:text-cyan-300";
    case "discipline":
      return "border-teal-500/35 bg-teal-500/14 text-teal-600 dark:text-teal-300";
    case "simplify":
      return "border-indigo-500/35 bg-indigo-500/14 text-indigo-600 dark:text-indigo-300";
    case "log-sl":
    default:
      return "border-amber-500/35 bg-amber-500/14 text-amber-700 dark:text-gold";
  }
}

function IconBadge({
  item,
  size = "sm",
}: {
  item: DashboardAdviceItem;
  size?: "lg" | "sm";
}) {
  return (
    <div
      className={cn(
        "grid shrink-0 place-items-center border transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105",
        size === "lg" ? "h-11 w-11 rounded-[13px]" : "h-8 w-8 rounded-[10px]",
        iconPalette(item),
      )}
    >
      <ActionGlyph kind={item.icon} className={size === "lg" ? "h-5 w-5" : "h-4 w-4"} />
    </div>
  );
}

/* ---- Main Bell Notification Popover ---- */

export function EdgeAdvicePill({
  result,
  sampleScenario = null,
}: {
  result: DashboardAdviceResult;
  sampleScenario?: "1" | "2" | null;
}) {
  const [open, setOpen] = useState(false);
  const [showMore, setShowMore] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState<{
    top: number;
    left: number;
    width: number;
    bodyMaxHeight: number;
  } | null>(null);

  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const reduce = useReducedMotion();

  useEffect(() => {
    setMounted(true);
  }, []);

  const closePopover = useCallback(() => {
    setOpen(false);
    setSelectedItemId(null);
  }, []);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < 768;
    const margin = 12;
    const width = Math.min(392, vw - margin * 2);
    const idealLeft = rect.right - width;
    const left = Math.max(margin, Math.min(idealLeft, vw - width - margin));
    const top = rect.bottom + 10;
    const headerHeight = 56;
    const bottomReserve = mobile ? 104 : 20;
    const bodyMaxHeight = Math.max(
      200,
      Math.min(520, vh - top - headerHeight - bottomReserve),
    );
    setPos({ top, left, width, bodyMaxHeight });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (selectedItemId) {
          haptic.selection();
          setSelectedItemId(null);
        } else {
          closePopover();
          buttonRef.current?.focus();
        }
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      closePopover();
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [open, selectedItemId, closePopover]);

  const actions = result.actions;
  const watch = result.watch;
  const allItems = [...actions, ...watch];
  const selectedItem =
    selectedItemId ? allItems.find((item) => item.id === selectedItemId) ?? null : null;

  const doNow = actions[0] ?? null;
  const nextActions = actions.slice(1, 3);
  const overflowActions = actions.slice(3);
  const moreCount = overflowActions.length + watch.length;
  const openCount = actions.length;
  const hasUrgent = actions.some((i) => i.tone === "urgent");

  const handleSelectItem = useCallback((item: DashboardAdviceItem) => {
    haptic.selection();
    setSelectedItemId(item.id);
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          haptic.selection();
          setOpen((v) => {
            const next = !v;
            if (!next) setSelectedItemId(null);
            return next;
          });
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          openCount > 0 ? `Notifications: ${openCount} active` : "Notifications: all clear"
        }
        title="Notifications"
        className={cn(
          "group relative grid h-10 w-10 shrink-0 place-items-center rounded-full border active:scale-95",
          "border-line bg-surface/85 text-ink",
          open && "border-amber-600/80 bg-raised text-gold dark:border-gold/85",
          BELL_GLOW,
        )}
      >
        <BellIcon
          className={cn(
            "h-[18px] w-[18px] transition-transform duration-200 group-hover:rotate-[-8deg]",
            open ? "text-gold" : "text-ink group-hover:text-gold",
          )}
        />

        {openCount > 0 && (
          <span
            className={cn(
              "num absolute -right-1 -top-1 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1 text-[10.5px] font-bold leading-none ring-2 ring-canvas",
              hasUrgent
                ? "bg-loss text-white shadow-[0_2px_8px_rgba(239,68,68,0.42)]"
                : "bg-gold text-[#14120e] shadow-[0_2px_8px_rgba(216,179,106,0.42)]",
            )}
          >
            {openCount}
          </span>
        )}
      </button>

      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && pos && (
              <motion.div
                ref={panelRef}
                key="edge-advice-popover"
                role="dialog"
                aria-label={selectedItem ? selectedItem.action : "Notifications"}
                initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.99 }}
                transition={{ duration: reduce ? 0 : 0.2, ease: IOS_EASE }}
                style={{
                  position: "fixed",
                  top: pos.top,
                  left: pos.left,
                  width: pos.width,
                  zIndex: 70,
                }}
                className={cn(
                  "overflow-hidden rounded-[22px] border backdrop-blur-xl",
                  "border-line bg-overlay/96 shadow-[0_28px_72px_-16px_rgba(0,0,0,0.68)]",
                  "in-[[data-theme='light']]:border-[#dfd8ca] in-[[data-theme='light']]:bg-white/98 in-[[data-theme='light']]:shadow-[0_24px_64px_-18px_rgba(38,34,26,0.22)]",
                )}
              >
                {/* Apple-Style Top Navigation Bar */}
                <div className="flex items-center justify-between gap-2 border-b border-line-soft px-3.5 py-2.5">
                  {selectedItem ? (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          setSelectedItemId(null);
                        }}
                        aria-label="Back to notifications"
                        className="group inline-flex h-8 items-center gap-0.5 rounded-full pl-1.5 pr-2.5 text-[13px] font-semibold text-amber-700 transition-colors hover:bg-gold/12 dark:text-gold"
                      >
                        <ChevronLeftIcon className="h-4 w-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
                        <span>Back</span>
                      </button>

                      <span className="truncate text-[12px] font-semibold tracking-[-0.01em] text-muted">
                        {destinationLabelForHref(selectedItem.href)}
                      </span>
                    </>
                  ) : (
                    <div className="flex items-center gap-2 pl-0.5">
                      <span className="grid h-7 w-7 place-items-center rounded-full border border-gold/30 bg-gold/12 text-amber-700 dark:text-gold">
                        <BellIcon className="h-3.5 w-3.5" />
                      </span>
                      <span className="font-display text-[15px] font-semibold tracking-[-0.015em] text-ink">
                        Notifications
                      </span>
                      {openCount > 0 && (
                        <span className="num rounded-full border border-gold/30 bg-gold/12 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-gold">
                          {openCount}
                        </span>
                      )}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      closePopover();
                      buttonRef.current?.focus();
                    }}
                    aria-label="Close notifications"
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-transparent text-muted transition-colors hover:border-line hover:bg-raised hover:text-ink"
                  >
                    <CloseIcon />
                  </button>
                </div>

                {/* Body: Apple-style Push/Pop between List and Compact Detail Card */}
                <div
                  style={{ maxHeight: pos.bodyMaxHeight }}
                  className="overflow-y-auto overflow-x-hidden p-3.5"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    {selectedItem ? (
                      <motion.div
                        key={`detail-${selectedItem.id}`}
                        initial={reduce ? { opacity: 0 } : { opacity: 0, x: 22 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={reduce ? { opacity: 0 } : { opacity: 0, x: 22 }}
                        transition={{ duration: reduce ? 0 : 0.2, ease: IOS_EASE }}
                      >
                        <DetailCard
                          item={selectedItem}
                          href={withSampleParam(selectedItem.href, sampleScenario)}
                          onNavigate={closePopover}
                        />
                      </motion.div>
                    ) : (
                      <motion.div
                        key="notifications-list"
                        initial={reduce ? { opacity: 0 } : { opacity: 0, x: -16 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={reduce ? { opacity: 0 } : { opacity: 0, x: -16 }}
                        transition={{ duration: reduce ? 0 : 0.18, ease: IOS_EASE }}
                        className="space-y-3.5"
                      >
                        {!doNow ? (
                          <div className="flex flex-col items-center justify-center py-9 text-center">
                            <span className="grid h-11 w-11 place-items-center rounded-full border border-emerald-500/35 bg-emerald-500/12 text-emerald-600 dark:text-emerald-300">
                              <CheckIcon className="h-5 w-5" />
                            </span>
                            <p className="mt-3 font-display text-[14.5px] font-semibold text-ink">
                              All clear
                            </p>
                          </div>
                        ) : (
                          <>
                            {/* 1. Primary "Do now" hero card */}
                            <section aria-label="Do now">
                              <div className="mb-1.5 flex items-center gap-1.5 px-1">
                                <span
                                  className={cn(
                                    "h-1.5 w-1.5 rounded-full",
                                    doNow.tone === "urgent" ? "bg-loss" : "bg-gold",
                                  )}
                                  aria-hidden
                                />
                                <span
                                  className={cn(
                                    "text-[10.5px] font-semibold uppercase tracking-[0.12em]",
                                    doNow.tone === "urgent"
                                      ? "text-loss"
                                      : "text-amber-700 dark:text-gold",
                                  )}
                                >
                                  Do now
                                </span>
                              </div>

                              <DoNowCard
                                item={doNow}
                                onSelect={() => handleSelectItem(doNow)}
                              />
                            </section>

                            {/* 2. Up to two smaller "Next" actions */}
                            {nextActions.length > 0 && (
                              <section aria-label="Next">
                                <div className="mb-1.5 px-1">
                                  <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                                    Next
                                  </span>
                                </div>
                                <div className="space-y-2">
                                  {nextActions.map((item) => (
                                    <CompactActionCard
                                      key={item.id}
                                      item={item}
                                      onSelect={() => handleSelectItem(item)}
                                    />
                                  ))}
                                </div>
                              </section>
                            )}
                          </>
                        )}

                        {/* 3. Collapsible "More" section (overflow + Watch items) */}
                        {moreCount > 0 && (
                          <section aria-label="More">
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                setShowMore((v) => !v);
                              }}
                              aria-expanded={showMore}
                              className={cn(
                                "flex w-full items-center justify-between rounded-[12px] border px-3 py-2 text-[12px] font-medium",
                                "border-line-soft bg-surface/60 text-muted hover:text-ink",
                                "in-[[data-theme='light']]:border-[#e6dfd1] in-[[data-theme='light']]:bg-[#faf7f0]",
                                CARD_POP_HOVER,
                              )}
                            >
                              <span>
                                More{" "}
                                <span className="num text-amber-700 dark:text-gold">
                                  ({moreCount})
                                </span>
                              </span>
                              <ChevronDownIcon
                                className={cn(
                                  "h-3.5 w-3.5 transition-transform duration-200",
                                  showMore && "rotate-180 text-gold",
                                )}
                              />
                            </button>

                            <AnimatePresence initial={false}>
                              {showMore && (
                                <motion.div
                                  key="more-drawer"
                                  initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                  animate={{ opacity: 1, height: "auto" }}
                                  exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                  transition={{ duration: reduce ? 0 : 0.2, ease: IOS_EASE }}
                                  className="overflow-hidden"
                                >
                                  <div className="space-y-2 pt-2">
                                    {overflowActions.map((item) => (
                                      <CompactActionCard
                                        key={item.id}
                                        item={item}
                                        onSelect={() => handleSelectItem(item)}
                                      />
                                    ))}

                                    {watch.length > 0 && (
                                      <div className="space-y-2 pt-1">
                                        <div className="flex items-center gap-1.5 px-1">
                                          <span
                                            className="h-1.5 w-1.5 rounded-full bg-sky-400/80"
                                            aria-hidden
                                          />
                                          <span className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-muted">
                                            Watch
                                          </span>
                                        </div>
                                        {watch.map((item) => (
                                          <CompactActionCard
                                            key={item.id}
                                            item={item}
                                            onSelect={() => handleSelectItem(item)}
                                          />
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </motion.div>
                              )}
                            </AnimatePresence>
                          </section>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

/* ---- Compact Apple-Style Notification Detail Card ---- */

function DetailCard({
  item,
  href,
  onNavigate,
}: {
  item: DashboardAdviceItem;
  href: string;
  onNavigate: () => void;
}) {
  const destination = destinationLabelForHref(item.href);
  const isWatch = item.tier === "watch";
  const isUrgent = item.tone === "urgent" && !isWatch;

  const statusPill = isWatch
    ? {
        label: "Watch",
        cls: "border-sky-500/30 bg-sky-500/12 text-sky-600 dark:text-sky-300",
      }
    : isUrgent
      ? {
          label: "Urgent",
          cls: "border-loss/35 bg-loss/14 text-loss",
        }
      : {
          label: "Improve",
          cls: "border-gold/35 bg-gold/14 text-amber-700 dark:text-gold",
        };

  const sampleText = item.isRiskWarning
    ? "Live drawdown guard"
    : `${item.relevantTrades} ${item.relevantTrades === 1 ? "trade" : "trades"}${isWatch ? " · early signal" : ""}`;

  return (
    <div className="space-y-3">
      {/* Compact Hero Summary */}
      <div
        className={cn(
          "rounded-[18px] border p-3.5",
          isUrgent
            ? "border-loss/30 bg-loss/[0.06] in-[[data-theme='light']]:border-red-500/25 in-[[data-theme='light']]:bg-red-500/[0.04]"
            : isWatch
              ? "border-sky-500/25 bg-sky-500/[0.05] in-[[data-theme='light']]:border-sky-500/25 in-[[data-theme='light']]:bg-sky-50/70"
              : "border-gold/30 bg-gold/[0.07] in-[[data-theme='light']]:border-amber-600/25 in-[[data-theme='light']]:bg-[#faf5e8]",
        )}
      >
        <div className="flex items-start gap-3">
          <IconBadge item={item} size="lg" />
          <div className="min-w-0 flex-1">
            <span
              className={cn(
                "inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.08em]",
                statusPill.cls,
              )}
            >
              {statusPill.label}
            </span>
            <h3 className="mt-1.5 font-display text-[17px] font-semibold leading-snug tracking-[-0.015em] text-ink">
              <HighlightedText text={item.action} variant="action" />
            </h3>
            <p className="mt-0.5 text-[12.5px] text-muted">
              <HighlightedText text={item.reason} variant="reason" />
            </p>
          </div>
        </div>
      </div>

      {/* Apple-Style Grouped Inset Details */}
      <div
        className={cn(
          "divide-y divide-line-soft rounded-[16px] border",
          "border-line-soft bg-surface/75",
          "in-[[data-theme='light']]:divide-[#ebe4d7] in-[[data-theme='light']]:border-[#e6dfd1] in-[[data-theme='light']]:bg-[#faf7f0]",
        )}
      >
        <div className="px-3.5 py-2.5">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.09em] text-faint">
            Guidance
          </p>
          <p className="mt-1 text-[12.5px] leading-relaxed text-ink/90">
            {guidanceForItem(item)}
          </p>
        </div>

        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]">
          <span className="text-muted">Basis</span>
          <span className="num font-medium text-ink">{sampleText}</span>
        </div>

        <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]">
          <span className="text-muted">Analytics</span>
          <span className="font-medium text-amber-700 dark:text-gold">{destination}</span>
        </div>
      </div>

      {/* Apple-Style Navigation CTA to Analytics */}
      <Link
        href={href}
        onClick={() => {
          haptic.selection();
          onNavigate();
        }}
        className={cn(
          "group flex w-full items-center justify-between rounded-[14px] border px-3.5 py-2.5 text-[13px] font-semibold",
          "border-gold/45 bg-gold/14 text-amber-800 dark:border-gold/45 dark:bg-gold/16 dark:text-gold",
          "in-[[data-theme='light']]:border-amber-600/35 in-[[data-theme='light']]:bg-[#f7edd6] in-[[data-theme='light']]:text-amber-900",
          CARD_POP_HOVER,
        )}
      >
        <span>Open in {destination}</span>
        <ArrowUpRightIcon className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
      </Link>
    </div>
  );
}

/* ---- Primary "Do now" Card ---- */

function DoNowCard({
  item,
  onSelect,
}: {
  item: DashboardAdviceItem;
  onSelect: () => void;
}) {
  const isUrgent = item.tone === "urgent";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group flex w-full items-center gap-3.5 rounded-[18px] border px-4 py-3.5 text-left",
        isUrgent
          ? "border-loss/30 bg-loss/[0.06] in-[[data-theme='light']]:border-red-500/25 in-[[data-theme='light']]:bg-red-500/[0.04]"
          : "border-gold/30 bg-gold/[0.07] in-[[data-theme='light']]:border-amber-600/25 in-[[data-theme='light']]:bg-[#faf5e8]",
        CARD_POP_HOVER,
      )}
    >
      <IconBadge item={item} size="lg" />

      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-[16.5px] font-semibold leading-tight tracking-[-0.015em] text-ink">
          <HighlightedText text={item.action} variant="action" />
        </p>
        <p className="mt-1 truncate text-[12.5px] text-muted">
          <HighlightedText text={item.reason} variant="reason" />
        </p>
      </div>

      <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-gold" />
    </button>
  );
}

/* ---- Compact Notification Card ---- */

function CompactActionCard({
  item,
  onSelect,
}: {
  item: DashboardAdviceItem;
  onSelect: () => void;
}) {
  const isWatch = item.tier === "watch";

  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "group flex w-full items-center gap-2.5 rounded-[14px] border px-3 py-2.5 text-left",
        "border-line-soft bg-surface/80",
        "in-[[data-theme='light']]:border-[#e6dfd1] in-[[data-theme='light']]:bg-[#faf7f0]",
        CARD_POP_HOVER,
      )}
    >
      <IconBadge item={item} size="sm" />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-[13px] font-semibold leading-snug text-ink">
            <HighlightedText text={item.action} variant="action" />
          </p>
          {isWatch && (
            <span className="shrink-0 rounded-full border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.5 text-[9.5px] font-semibold uppercase tracking-[0.06em] text-sky-600 dark:text-sky-300">
              Watch
            </span>
          )}
        </div>
        <p className="mt-0.5 truncate text-[11.5px] text-muted">
          <HighlightedText text={item.reason} variant="reason" />
        </p>
      </div>

      <ChevronRightIcon className="h-3.5 w-3.5 shrink-0 text-faint transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-gold" />
    </button>
  );
}
