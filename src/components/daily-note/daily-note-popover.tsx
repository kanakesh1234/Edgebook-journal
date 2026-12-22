"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

interface AnchoredPopoverProps {
  /** Render prop for the trigger element. Must attach ref and event handlers. */
  trigger: (props: {
    ref: React.RefObject<HTMLButtonElement | null>;
    onMouseEnter: () => void;
    onMouseLeave: () => void;
    onFocus: () => void;
    onBlur: () => void;
    closePopover: () => void;
    "aria-describedby"?: string;
    "aria-expanded": boolean;
  }) => React.ReactNode;
  content: React.ReactNode;
  className?: string;
  /** Delay before hover opens (ms). Default 150ms per spec. */
  hoverDelay?: number;
  /** Disable popover (e.g. when nothing to show). */
  disabled?: boolean;
}

const VIEWPORT_PAD = 12;
const ANCHOR_GAP = 8;

export function AnchoredPopover({
  trigger,
  content,
  className,
  hoverDelay = 150,
  disabled = false,
}: AnchoredPopoverProps) {
  const reduced = useReducedMotion();
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    top: number;
    left: number;
    placement: "top" | "bottom";
    originX: number;
  } | null>(null);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleOpen = useCallback(
    (delay: number) => {
      if (disabled) return;
      clearTimers();
      if (delay <= 0) {
        setOpen(true);
      } else {
        openTimerRef.current = window.setTimeout(() => setOpen(true), delay);
      }
    },
    [clearTimers, disabled],
  );

  const scheduleClose = useCallback(
    (delay = 90) => {
      clearTimers();
      closeTimerRef.current = window.setTimeout(() => setOpen(false), delay);
    },
    [clearTimers],
  );

  useEffect(() => () => clearTimers(), [clearTimers]);

  // Dismiss on Escape
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  // Compute clamped viewport position so popover never leaves screen
  const reposition = useCallback(() => {
    const anchor = triggerRef.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    const popEl = popoverRef.current;
    const popW = popEl?.offsetWidth ?? 196;
    const popH = popEl?.offsetHeight ?? 92;

    const vw = window.innerWidth;
    const vh = window.innerHeight;

    const anchorCenterX = rect.left + rect.width / 2;
    let left = anchorCenterX - popW / 2;
    left = Math.max(VIEWPORT_PAD, Math.min(vw - popW - VIEWPORT_PAD, left));

    const spaceBelow = vh - rect.bottom - ANCHOR_GAP - VIEWPORT_PAD;
    const spaceAbove = rect.top - ANCHOR_GAP - VIEWPORT_PAD;
    const placement: "top" | "bottom" =
      spaceBelow >= popH || spaceBelow >= spaceAbove ? "bottom" : "top";

    let top = placement === "bottom" ? rect.bottom + ANCHOR_GAP : rect.top - popH - ANCHOR_GAP;
    top = Math.max(VIEWPORT_PAD, Math.min(vh - popH - VIEWPORT_PAD, top));

    const originX = Math.max(16, Math.min(popW - 16, anchorCenterX - left));
    setCoords({ top, left, placement, originX });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    const raf = window.requestAnimationFrame(reposition);
    window.addEventListener("resize", reposition);
    window.addEventListener("scroll", reposition, true);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", reposition);
      window.removeEventListener("scroll", reposition, true);
    };
  }, [open, reposition]);

  return (
    <>
      {trigger({
        ref: triggerRef,
        onMouseEnter: () => scheduleOpen(hoverDelay),
        onMouseLeave: () => scheduleClose(100),
        onFocus: () => scheduleOpen(hoverDelay),
        onBlur: () => scheduleClose(80),
        closePopover: () => {
          clearTimers();
          setOpen(false);
        },
        "aria-describedby": open ? popoverId : undefined,
        "aria-expanded": open,
      })}

      {typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            {open && !disabled && (
              <motion.div
                ref={popoverRef}
                id={popoverId}
                role="tooltip"
                onMouseEnter={clearTimers}
                onMouseLeave={() => scheduleClose(90)}
                initial={
                  reduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.94,
                        y: coords?.placement === "top" ? 4 : -4,
                      }
                }
                animate={
                  reduced
                    ? { opacity: 1 }
                    : { opacity: 1, scale: 1, y: 0 }
                }
                exit={
                  reduced
                    ? { opacity: 0 }
                    : {
                        opacity: 0,
                        scale: 0.95,
                        y: coords?.placement === "top" ? 3 : -3,
                      }
                }
                transition={{ duration: 0.17, ease: [0.32, 0.72, 0, 1] }}
                style={{
                  position: "fixed",
                  top: coords?.top ?? -9999,
                  left: coords?.left ?? -9999,
                  transformOrigin: coords
                    ? `${coords.originX}px ${coords.placement === "top" ? "100%" : "0%"}`
                    : "50% 0%",
                  zIndex: 120,
                  visibility: coords ? "visible" : "hidden",
                }}
                className={cn(
                  "pointer-events-auto rounded-2xl border border-line-strong bg-raised px-3.5 py-2.5 text-xs text-ink shadow-overlay",
                  className,
                )}
              >
                {content}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}
