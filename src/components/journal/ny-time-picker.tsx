"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { nyHhmm } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

/* ------------------------------------------------------------------ */
/*  Time parsing & formatting helpers (24h "HH:MM" <-> 12h NY display) */
/* ------------------------------------------------------------------ */

export type TimeParts = {
  hour12: number; // 1..12
  minute: number; // 0..59
  period: "AM" | "PM";
};

export function hhmmToParts(hhmm: string): TimeParts | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h24 = Number(m[1]);
  const minute = Number(m[2]);
  if (h24 < 0 || h24 > 23 || minute < 0 || minute > 59) return null;
  const period: "AM" | "PM" = h24 >= 12 ? "PM" : "AM";
  const hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return { hour12, minute, period };
}

export function partsToHhmm(p: TimeParts): string {
  let h24 = p.hour12 % 12;
  if (p.period === "PM") h24 += 12;
  return `${String(h24).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function formatNy12h(hhmm: string): string {
  const p = hhmmToParts(hhmm);
  if (!p) return "";
  return `${p.hour12}:${String(p.minute).padStart(2, "0")} ${p.period}`;
}

export function stepHhmm(hhmm: string, deltaMinutes: number): string {
  const base = hhmmToParts(hhmm) ?? hhmmToParts(nyHhmm(Date.now())) ?? { hour12: 9, minute: 30, period: "AM" };
  const [h, m] = partsToHhmm(base).split(":").map(Number);
  const total = ((h! * 60 + m! + deltaMinutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Parses flexible user shorthand into 24h "HH:MM":
 * - "0957" -> "09:57"
 * - "957a" / "9:57 am" -> "09:57"
 * - "957p" / "9:57pm" -> "21:57"
 * - "1430" / "14:30" -> "14:30"
 * - "230p" / "2:30 p" -> "14:30"
 * - "933" -> "09:33" (market hours heuristic: 1..5 without am/pm -> PM; 6..12 -> AM/noon)
 */
export function parseTimeShorthand(raw: string): string | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, "");
  if (!s) return null;

  const periodMatch = /(a|am|p|pm)$/.exec(s);
  const explicitPeriod: "AM" | "PM" | null = periodMatch
    ? periodMatch[1]!.startsWith("p")
      ? "PM"
      : "AM"
    : null;
  const digitsPart = explicitPeriod ? s.slice(0, -periodMatch![1]!.length) : s;

  let h: number;
  let m: number;

  if (digitsPart.includes(":")) {
    const [hs, ms = "0"] = digitsPart.split(":");
    if (!/^\d{1,2}$/.test(hs ?? "") || !/^\d{1,2}$/.test(ms)) return null;
    h = Number(hs);
    m = Number(ms);
  } else if (/^\d{3,4}$/.test(digitsPart)) {
    const padded = digitsPart.length === 3 ? `0${digitsPart}` : digitsPart;
    h = Number(padded.slice(0, 2));
    m = Number(padded.slice(2, 4));
  } else if (/^\d{1,2}$/.test(digitsPart)) {
    h = Number(digitsPart);
    m = 0;
  } else {
    return null;
  }

  if (m < 0 || m > 59) return null;

  if (explicitPeriod) {
    if (h < 1 || h > 12) return null;
    return partsToHhmm({ hour12: h, minute: m, period: explicitPeriod });
  }

  if (h < 0 || h > 23) return null;
  // Leading zero (e.g. "0957", "0230") or 24h hours (0, 13..23) are treated as exact 24h
  if (digitsPart.startsWith("0") || h === 0 || h >= 13) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
  }
  // Bare 1..5 without AM/PM during NY trading day maps to afternoon (13:00..17:59)
  const h24 = h >= 1 && h <= 5 ? h + 12 : h;
  return `${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/* ------------------------------------------------------------------ */
/*  Wheel Column with scroll-snap & centered selection band            */
/* ------------------------------------------------------------------ */

const ITEM_H = 34;
const VISIBLE_ROWS = 5;
const WHEEL_H = ITEM_H * VISIBLE_ROWS;
const PAD_H = ITEM_H * 2;

const HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const MINUTES = Array.from({ length: 60 }, (_, i) => i);
const PERIODS: ("AM" | "PM")[] = ["AM", "PM"];

function WheelColumn<T extends string | number>({
  items,
  value,
  onChange,
  format = (v) => String(v),
  ariaLabel,
}: {
  items: readonly T[];
  value: T;
  onChange: (v: T) => void;
  format?: (v: T) => string;
  ariaLabel: string;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const settleTimer = useRef<number | null>(null);
  const programmaticRef = useRef(false);

  const selectedIdx = Math.max(0, items.indexOf(value));

  const scrollToIndex = useCallback((idx: number, smooth: boolean) => {
    const el = listRef.current;
    if (!el) return;
    programmaticRef.current = true;
    el.scrollTo({ top: idx * ITEM_H, behavior: smooth ? "smooth" : "auto" });
    window.setTimeout(() => {
      programmaticRef.current = false;
    }, smooth ? 240 : 40);
  }, []);

  useLayoutEffect(() => {
    scrollToIndex(selectedIdx, false);
  }, [selectedIdx, scrollToIndex]);

  useEffect(
    () => () => {
      if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    },
    [],
  );

  const handleScroll = () => {
    if (programmaticRef.current) return;
    if (settleTimer.current !== null) window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => {
      const el = listRef.current;
      if (!el) return;
      const idx = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM_H)));
      const next = items[idx];
      if (next !== undefined && next !== value) {
        haptic.selection();
        onChange(next);
      }
    }, 65);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const delta = e.key === "ArrowDown" ? 1 : -1;
      const nextIdx = (selectedIdx + delta + items.length) % items.length;
      const next = items[nextIdx];
      if (next !== undefined) {
        haptic.selection();
        onChange(next);
        scrollToIndex(nextIdx, true);
      }
    }
  };

  return (
    <div
      ref={listRef}
      role="listbox"
      tabIndex={0}
      aria-label={ariaLabel}
      onScroll={handleScroll}
      onKeyDown={handleKeyDown}
      style={{
        height: WHEEL_H,
        scrollbarWidth: "none",
        msOverflowStyle: "none",
        maskImage: "linear-gradient(to bottom, transparent 0%, black 24%, black 76%, transparent 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 24%, black 76%, transparent 100%)",
      }}
      className="ny-wheel-col relative flex-1 snap-y snap-mandatory overflow-y-auto outline-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-gold/50 rounded-xl"
    >
      <div style={{ height: PAD_H }} aria-hidden />
      {items.map((item, idx) => {
        const active = item === value;
        return (
          <button
            key={String(item)}
            type="button"
            role="option"
            aria-selected={active}
            onClick={() => {
              haptic.selection();
              onChange(item);
              scrollToIndex(idx, true);
            }}
            style={{ height: ITEM_H }}
            className={cn(
              "flex w-full snap-center items-center justify-center text-[15px] tabular-nums transition-colors select-none",
              active ? "font-semibold text-ink" : "font-normal text-faint hover:text-muted",
            )}
          >
            {format(item)}
          </button>
        );
      })}
      <div style={{ height: PAD_H }} aria-hidden />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  NyTimePicker — Apple-style anchored popover + direct shorthand     */
/* ------------------------------------------------------------------ */

export function NyTimePicker({
  id,
  label,
  value,
  onChange,
  invalid,
  placeholder = "Set time",
  preferredSide = "auto",
  className,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (hhmm: string) => void;
  invalid?: boolean;
  placeholder?: string;
  preferredSide?: "left" | "right" | "auto";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [typeError, setTypeError] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; placement: "left" | "right" | "bottom" | "top" } | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const quickInputRef = useRef<HTMLInputElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => setMounted(true), []);

  // Focus the shorthand input right after opening so users can immediately type "957a" + Enter
  useEffect(() => {
    if (!open || !coords) return;
    const frame = window.requestAnimationFrame(() => {
      quickInputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open, coords]);

  const currentParts: TimeParts =
    hhmmToParts(value) ?? hhmmToParts(nyHhmm(Date.now())) ?? { hour12: 9, minute: 30, period: "AM" };

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popW = 248;
    const popH = 296;
    const gap = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Prefer side-anchoring (left of Entry, right of Exit) so sibling inputs are never covered
    if (preferredSide === "left" && rect.left >= popW + gap + 12) {
      const top = Math.max(12, Math.min(vh - popH - 12, rect.top + rect.height / 2 - popH / 2));
      setCoords({ top, left: rect.left - popW - gap, placement: "left" });
      return;
    }
    if (preferredSide === "right" && vw - rect.right >= popW + gap + 12) {
      const top = Math.max(12, Math.min(vh - popH - 12, rect.top + rect.height / 2 - popH / 2));
      setCoords({ top, left: rect.right + gap, placement: "right" });
      return;
    }

    const spaceBelow = vh - rect.bottom;
    const placement: "bottom" | "top" = spaceBelow >= popH + gap || spaceBelow >= rect.top ? "bottom" : "top";
    const top =
      placement === "bottom"
        ? Math.min(vh - popH - 12, rect.bottom + gap)
        : Math.max(12, rect.top - popH - gap);
    const left = Math.max(12, Math.min(vw - popW - 12, rect.left + rect.width / 2 - popW / 2));
    setCoords({ top, left, placement });
  }, [preferredSide]);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
    window.addEventListener("resize", updateCoords);
    window.addEventListener("scroll", updateCoords, true);
    return () => {
      window.removeEventListener("resize", updateCoords);
      window.removeEventListener("scroll", updateCoords, true);
    };
  }, [open, updateCoords]);

  const closePopover = useCallback((restoreFocus = false) => {
    setOpen(false);
    setTyped("");
    setTypeError(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => triggerRef.current?.focus());
    }
  }, []);

  // Outside click & Escape dismiss
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      closePopover(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closePopover(true);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, closePopover]);

  const commitParts = (patch: Partial<TimeParts>) => {
    const next = { ...currentParts, ...patch };
    onChange(partsToHhmm(next));
  };

  const commitTyped = (raw: string, closeOnSuccess = true): boolean => {
    if (!raw.trim()) {
      if (closeOnSuccess) closePopover(true);
      return true;
    }
    const parsed = parseTimeShorthand(raw);
    if (!parsed) {
      setTypeError(true);
      return false;
    }
    haptic.selection();
    onChange(parsed);
    setTyped("");
    setTypeError(false);
    if (closeOnSuccess) closePopover(true);
    return true;
  };

  const handleSetNow = () => {
    haptic.selection();
    onChange(nyHhmm(Date.now()));
    setTyped("");
    setTypeError(false);
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      haptic.selection();
      const step = (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 15 : 1);
      onChange(stepHhmm(value, step));
      return;
    }
    if (e.key === "Backspace" || e.key === "Delete") {
      if (value) {
        e.preventDefault();
        onChange("");
      }
      return;
    }
    if (/^\d$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      setTyped(e.key);
      setTypeError(false);
      setOpen(true);
      window.requestAnimationFrame(() => quickInputRef.current?.focus());
    }
  };

  const formatted = formatNy12h(value);

  const popover = (
    <AnimatePresence>
      {open && coords && (
        <motion.div
          ref={popoverRef}
          role="dialog"
          aria-label={`${label} NY time picker`}
          initial={
            reduceMotion
              ? { opacity: 0 }
              : {
                  opacity: 0,
                  scale: 0.96,
                  x: coords.placement === "left" ? 6 : coords.placement === "right" ? -6 : 0,
                  y: coords.placement === "bottom" ? -6 : coords.placement === "top" ? 6 : 0,
                }
          }
          animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
          transition={reduceMotion ? { duration: 0.1 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          style={{ position: "fixed", top: coords.top, left: coords.left, width: 248, zIndex: 95 }}
          className="overflow-hidden rounded-[20px] border border-line-strong bg-surface/95 shadow-[0_24px_60px_-16px_rgb(0_0_0/0.65),0_0_0_0.5px_rgb(255_255_255/0.06)] backdrop-blur-2xl"
        >
          <style>{`.ny-wheel-col::-webkit-scrollbar{display:none!important;width:0!important;height:0!important}`}</style>
          {/* Header: quiet NY label + Now + Done */}
          <div className="flex items-center justify-between border-b border-line-soft px-3.5 py-2.5">
            <span className="text-[11px] font-semibold uppercase tracking-[0.09em] text-faint">
              New York
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleSetNow}
                className="rounded-full border border-line bg-raised px-2.5 py-0.5 text-[11.5px] font-medium text-muted transition-colors hover:border-gold/45 hover:text-ink active:scale-95"
              >
                Now
              </button>
              <button
                type="button"
                onClick={() => {
                  if (typed.trim()) {
                    commitTyped(typed, true);
                  } else {
                    if (!value) onChange(partsToHhmm(currentParts));
                    closePopover(true);
                  }
                }}
                className="rounded-full bg-gold-strong px-2.5 py-0.5 text-[11.5px] font-semibold text-on-gold transition-opacity hover:opacity-90 active:scale-95"
              >
                Done
              </button>
            </div>
          </div>

          {/* Direct shorthand typing input ("0957", "957a", "1430") */}
          <div className="border-b border-line-soft px-3 py-2">
            <input
              ref={quickInputRef}
              type="text"
              inputMode="text"
              autoComplete="off"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
                setTypeError(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  commitTyped(typed, true);
                }
              }}
              placeholder={formatted ? `Type time (e.g. 957a)` : "Type 0957 or 957a…"}
              aria-label={`Type ${label.toLowerCase()} time`}
              className={cn(
                "w-full rounded-xl border bg-raised px-2.5 py-1.5 text-[13px] font-medium tabular-nums text-ink placeholder:text-faint outline-none transition-colors",
                typeError ? "border-loss/60 focus:border-loss" : "border-line focus:border-gold/60",
              )}
            />
          </div>

          {/* 3 Apple scroll-snap wheels with centered gold selection band */}
          <div className="relative px-2 py-1.5">
            <div
              aria-hidden
              style={{ top: "50%", height: ITEM_H, transform: "translateY(-50%)" }}
              className="pointer-events-none absolute inset-x-2.5 rounded-[10px] border border-gold/25 bg-gold/[0.1]"
            />
            <div className="relative z-10 flex items-center">
              <WheelColumn
                items={HOURS}
                value={currentParts.hour12}
                onChange={(hour12) => commitParts({ hour12 })}
                ariaLabel={`${label} hour`}
              />
              <span aria-hidden className="px-0.5 text-[15px] font-semibold text-gold/80 select-none">
                :
              </span>
              <WheelColumn
                items={MINUTES}
                value={currentParts.minute}
                onChange={(minute) => commitParts({ minute })}
                format={(m) => String(m).padStart(2, "0")}
                ariaLabel={`${label} minute`}
              />
              <WheelColumn
                items={PERIODS}
                value={currentParts.period}
                onChange={(period) => commitParts({ period })}
                ariaLabel={`${label} AM or PM`}
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      <div className={cn("flex h-10 items-center gap-1 px-2.5", className)}>
        <button
          ref={triggerRef}
          id={id}
          type="button"
          aria-label={`${label} NY time${formatted ? `: ${formatted}` : ""}`}
          aria-expanded={open}
          aria-haspopup="dialog"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          onKeyDown={handleTriggerKeyDown}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-1.5 rounded-lg py-1 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold/50",
            invalid && "text-loss",
          )}
        >
          <svg
            viewBox="0 0 24 24"
            className={cn("h-[15px] w-[15px] shrink-0 transition-colors", invalid ? "text-loss" : value ? "text-gold" : "text-muted")}
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <circle cx="12" cy="13" r="7.5" />
            <path d="M12 9.5v3.5l2.3 1.4M9.5 3h5" />
          </svg>
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13.5px] font-medium tabular-nums",
              invalid ? "text-loss" : value ? "text-ink" : "text-muted/75",
            )}
          >
            {formatted || placeholder}
          </span>
          <span className="shrink-0 rounded bg-ink/[0.06] px-1.5 py-0.5 text-[10px] font-semibold tracking-[0.06em] text-faint">
            NY
          </span>
        </button>

        {value && (
          <button
            type="button"
            aria-label={`Clear ${label.toLowerCase()} time`}
            onClick={(e) => {
              e.stopPropagation();
              haptic.selection();
              onChange("");
            }}
            className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink/[0.08] text-muted transition-colors hover:bg-ink/[0.16] hover:text-ink"
          >
            <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
              <path d="M3 3l6 6M9 3l-6 6" />
            </svg>
          </button>
        )}
      </div>

      {mounted && createPortal(popover, document.body)}
    </>
  );
}
