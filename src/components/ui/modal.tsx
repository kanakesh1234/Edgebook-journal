"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { cn } from "@/lib/utils";
import { XIcon } from "./icons";

const sizes = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-3xl",
  xl: "max-w-5xl",
  "2xl": "max-w-[74rem]",
};

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  size?: keyof typeof sizes;
  children: React.ReactNode;
  /** Extra classes on the scrollable body. */
  bodyClassName?: string;
  label?: string;
}

export function Modal({ open, onClose, title, description, size = "md", children, bodyClassName, label }: ModalProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const lastActive = useRef<HTMLElement | null>(null);
  const [keyboardInset, setKeyboardInset] = useState(0);
  // Keep the latest onClose without re-running the focus/scroll-lock effect
  // when callers pass a fresh closure each render (they usually do).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Scroll lock + escape + focus management — keyed on `open` only.
  useEffect(() => {
    if (!open) return;
    lastActive.current = document.activeElement as HTMLElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const t = setTimeout(() => panelRef.current?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      lastActive.current?.focus?.();
    };
  }, [open]);

  // Lift bottom-sheet modal above the virtual keyboard on narrow mobile viewports.
  useEffect(() => {
    if (!open) {
      setKeyboardInset(0);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const sync = () => {
      if (window.innerWidth >= 640) {
        setKeyboardInset(0);
        return;
      }
      const inset = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
      setKeyboardInset(inset > 80 ? inset : 0);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      setKeyboardInset(0);
    };
  }, [open]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="modal-root"
          className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-6"
          style={keyboardInset > 0 ? { paddingBottom: keyboardInset } : undefined}
          initial="hidden"
          animate="visible"
          exit="hidden"
        >
          {/* Backdrop */}
          <motion.button
            aria-label="Close dialog"
            tabIndex={-1}
            variants={{ hidden: { opacity: 0 }, visible: { opacity: 1 } }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-[10px]"
          />

          {/* Panel */}
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label={label ?? (typeof title === "string" ? title : undefined)}
            variants={{
              hidden: { opacity: 0, y: 14, scale: 0.96 },
              visible: { opacity: 1, y: 0, scale: 1 },
            }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            style={keyboardInset > 0 ? { maxHeight: `calc(100dvh - ${keyboardInset}px - 1rem)` } : undefined}
            className={cn(
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden bg-surface/94 backdrop-blur-[40px] backdrop-saturate-[180%] outline-none dark:bg-surface/92",
              "border border-line/80 shadow-[inset_0_1px_0_var(--edge-top),0_32px_90px_-18px_rgba(38,34,26,0.28)] dark:border-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_36px_96px_-16px_rgba(0,0,0,0.82)]",
              "rounded-t-[28px] pb-[var(--safe-bottom)] sm:rounded-[28px] sm:pb-0",
              sizes[size],
            )}
          >
            {(title || description) && (
              <header className="flex items-start justify-between gap-4 border-b border-line px-4 pb-4 pt-5 sm:px-6">
                <div className="min-w-0">
                  {title && <h2 className="font-display text-lg font-semibold tracking-tight text-ink">{title}</h2>}
                  {description && <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{description}</p>}
                </div>
                <button
                  onClick={onClose}
                  aria-label="Close"
                  className="-mr-2 -mt-1.5 grid h-11 w-11 shrink-0 place-items-center rounded-lg text-faint transition-colors hover:bg-ink/[0.05] hover:text-ink sm:-mt-1 sm:h-9 sm:w-9"
                >
                  <XIcon className="h-4.5 w-4.5" />
                </button>
              </header>
            )}
            <div className={cn("min-h-0 flex-1 overflow-x-hidden overflow-y-auto", bodyClassName)}>{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
