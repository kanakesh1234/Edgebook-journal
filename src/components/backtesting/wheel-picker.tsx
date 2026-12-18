"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type Ref,
} from "react";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";

export interface WheelOption<T extends string | number = string> {
  value: T;
  label: string;
  disabled?: boolean;
  /** Optional string used for digit/letter typeahead jumping (e.g. "2019", "08", "PM"). */
  searchKey?: string;
}

export interface WheelColumnHandle<T extends string | number = string | number> {
  /** Immediately snap any in-flight scroll/momentum to its settled row and return its value. */
  flush: () => T;
}

export interface TimeWheelPickerHandle {
  /** Immediately resolve all columns (hour, minute, optional AM/PM) and return settled HH:MM. */
  flush: () => string;
}

const ROW_HEIGHT = 40;
const VISIBLE_ROWS = 5;
const WHEEL_HEIGHT = ROW_HEIGHT * VISIBLE_ROWS; // 200px
const WHEEL_PAD = (WHEEL_HEIGHT - ROW_HEIGHT) / 2; // 80px

interface WheelColumnProps<T extends string | number> {
  options: readonly WheelOption<T>[];
  value: T;
  onChange: (next: T) => void;
  onConfirm?: () => void;
  onClose?: () => void;
  ariaLabel: string;
  numeric?: boolean;
  align?: "left" | "center" | "right";
  hideHighlight?: boolean;
  className?: string;
}

/**
 * Reusable iOS-style CSS scroll-snap barrel wheel column.
 * Supports wheel/trackpad, touch, click, live settle, and keyboard + digit typing.
 */
function WheelColumnInner<T extends string | number>(
  {
    options,
    value,
    onChange,
    onConfirm,
    onClose,
    ariaLabel,
    numeric = false,
    align = "center",
    hideHighlight = false,
    className,
  }: WheelColumnProps<T>,
  ref: Ref<WheelColumnHandle<T>>,
) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const settleTimerRef = useRef<number | null>(null);
  const progTimerRef = useRef<number | null>(null);
  const programmaticTargetRef = useRef<number | null>(null);
  const typeBufferRef = useRef("");
  const typeTimerRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<T>(value);
  lastEmittedRef.current = value;

  const reducedMotion = useReducedMotion();

  const selectedIndex = useMemo(() => {
    const idx = options.findIndex((o) => o.value === value);
    return idx >= 0 ? idx : 0;
  }, [options, value]);

  const [floatIndex, setFloatIndex] = useState(selectedIndex);

  const findNearestEnabled = useCallback(
    (targetIdx: number, directionHint: -1 | 0 | 1 = 0): number => {
      const clamped = Math.max(0, Math.min(options.length - 1, targetIdx));
      if (!options[clamped]?.disabled) return clamped;
      for (let offset = 1; offset < options.length; offset++) {
        const forward = clamped + offset;
        const backward = clamped - offset;
        if (directionHint >= 0 && forward < options.length && !options[forward]?.disabled) {
          return forward;
        }
        if (directionHint <= 0 && backward >= 0 && !options[backward]?.disabled) {
          return backward;
        }
        if (forward < options.length && !options[forward]?.disabled) return forward;
        if (backward >= 0 && !options[backward]?.disabled) return backward;
      }
      return clamped;
    },
    [options],
  );

  const cancelProgrammatic = useCallback(() => {
    programmaticTargetRef.current = null;
    if (progTimerRef.current) {
      window.clearTimeout(progTimerRef.current);
      progTimerRef.current = null;
    }
  }, []);

  const scrollToIndex = useCallback(
    (idx: number, smooth: boolean) => {
      const el = scrollRef.current;
      if (!el) return;
      const clamped = Math.max(0, Math.min(options.length - 1, idx));
      const top = clamped * ROW_HEIGHT;
      cancelProgrammatic();
      programmaticTargetRef.current = top;
      el.scrollTo({
        top,
        behavior: smooth && !reducedMotion ? "smooth" : "auto",
      });
      setFloatIndex(clamped);
      progTimerRef.current = window.setTimeout(() => {
        if (programmaticTargetRef.current === top) {
          programmaticTargetRef.current = null;
        }
        progTimerRef.current = null;
      }, smooth && !reducedMotion ? 240 : 40);
    },
    [cancelProgrammatic, options.length, reducedMotion],
  );

  useImperativeHandle(
    ref,
    () => ({
      flush: () => {
        if (settleTimerRef.current) {
          window.clearTimeout(settleTimerRef.current);
          settleTimerRef.current = null;
        }
        const elNow = scrollRef.current;
        if (!elNow || options.length === 0) return lastEmittedRef.current;
        const targetScrollTop =
          programmaticTargetRef.current !== null ? programmaticTargetRef.current : elNow.scrollTop;
        cancelProgrammatic();
        const rawIdx = Math.max(0, Math.min(options.length - 1, Math.round(targetScrollTop / ROW_HEIGHT)));
        const safeIdx = findNearestEnabled(rawIdx);
        elNow.scrollTop = safeIdx * ROW_HEIGHT;
        setFloatIndex(safeIdx);
        const opt = options[safeIdx];
        if (!opt) return lastEmittedRef.current;
        lastEmittedRef.current = opt.value;
        return opt.value;
      },
    }),
    [cancelProgrammatic, findNearestEnabled, options],
  );

  // Sync scroll position on mount and when external value changes (e.g. "All day", "Today", or clamp)
  const initializedRef = useRef(false);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (!initializedRef.current) {
      initializedRef.current = true;
      el.scrollTop = selectedIndex * ROW_HEIGHT;
      setFloatIndex(selectedIndex);
      return;
    }
    const targetTop = selectedIndex * ROW_HEIGHT;
    if (Math.abs(el.scrollTop - targetTop) > ROW_HEIGHT * 0.45) {
      scrollToIndex(selectedIndex, true);
    }
  }, [selectedIndex, scrollToIndex]);

  const commitIndex = useCallback(
    (rawIdx: number, snapExact = true) => {
      if (options.length === 0) return;
      const safeIdx = findNearestEnabled(rawIdx);
      const opt = options[safeIdx];
      if (!opt) return;
      const elNow = scrollRef.current;
      if (
        snapExact &&
        elNow &&
        (safeIdx !== rawIdx || Math.abs(elNow.scrollTop - safeIdx * ROW_HEIGHT) > 2)
      ) {
        scrollToIndex(safeIdx, true);
      }
      if (opt.value !== lastEmittedRef.current) {
        lastEmittedRef.current = opt.value;
        haptic.selection();
        onChange(opt.value);
      }
    },
    [findNearestEnabled, onChange, options, scrollToIndex],
  );

  const settleNow = useCallback(() => {
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (programmaticTargetRef.current !== null) return;
    const elNow = scrollRef.current;
    if (!elNow) return;
    const idx = Math.max(0, Math.min(options.length - 1, Math.round(elNow.scrollTop / ROW_HEIGHT)));
    commitIndex(idx, true);
  }, [commitIndex, options.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScrollEnd = () => {
      if (programmaticTargetRef.current !== null) {
        cancelProgrammatic();
        return;
      }
      settleNow();
    };
    el.addEventListener("scrollend", onScrollEnd, { passive: true });
    return () => {
      el.removeEventListener("scrollend", onScrollEnd);
      if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
      if (progTimerRef.current) window.clearTimeout(progTimerRef.current);
    };
  }, [cancelProgrammatic, settleNow]);

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const fIdx = Math.max(0, Math.min(options.length - 1, el.scrollTop / ROW_HEIGHT));
    setFloatIndex(fIdx);

    if (programmaticTargetRef.current !== null) {
      if (Math.abs(el.scrollTop - programmaticTargetRef.current) < 2) {
        cancelProgrammatic();
      }
      return;
    }

    if (settleTimerRef.current) window.clearTimeout(settleTimerRef.current);
    settleTimerRef.current = window.setTimeout(() => {
      settleNow();
    }, 125);
  };

  const stepBy = (delta: number) => {
    const dir = delta >= 0 ? 1 : -1;
    let next = selectedIndex + delta;
    next = Math.max(0, Math.min(options.length - 1, next));
    while (next > 0 && next < options.length - 1 && options[next]?.disabled) {
      next += dir;
    }
    const resolved = findNearestEnabled(next, dir);
    scrollToIndex(resolved, true);
    const opt = options[resolved];
    if (opt && !opt.disabled && opt.value !== value) {
      lastEmittedRef.current = opt.value;
      haptic.selection();
      onChange(opt.value);
    }
  };

  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      stepBy(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      stepBy(-1);
    } else if (e.key === "PageDown") {
      e.preventDefault();
      stepBy(5);
    } else if (e.key === "PageUp") {
      e.preventDefault();
      stepBy(-5);
    } else if (e.key === "Home") {
      e.preventDefault();
      const first = findNearestEnabled(0, 1);
      scrollToIndex(first, true);
      if (options[first]) {
        lastEmittedRef.current = options[first].value;
        onChange(options[first].value);
      }
    } else if (e.key === "End") {
      e.preventDefault();
      const last = findNearestEnabled(options.length - 1, -1);
      scrollToIndex(last, true);
      if (options[last]) {
        lastEmittedRef.current = options[last].value;
        onChange(options[last].value);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      onConfirm?.();
    } else if (e.key === "Escape") {
      e.preventDefault();
      onClose?.();
    } else if (/^[a-zA-Z0-9]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      const nextBuf = (typeBufferRef.current + e.key.toLowerCase()).slice(-4);
      typeBufferRef.current = nextBuf;
      if (typeTimerRef.current) window.clearTimeout(typeTimerRef.current);
      typeTimerRef.current = window.setTimeout(() => {
        typeBufferRef.current = "";
      }, 650);

      // Prefer exact suffix/prefix match on searchKey or label (so "19" matches "2019", "08" -> "08", "p" -> "PM")
      const match = options.findIndex((o) => {
        if (o.disabled) return false;
        const key = (o.searchKey ?? o.label).toLowerCase();
        return key.startsWith(nextBuf) || key.endsWith(nextBuf);
      });
      if (match >= 0) {
        scrollToIndex(match, true);
        if (options[match].value !== value) {
          lastEmittedRef.current = options[match].value;
          haptic.selection();
          onChange(options[match].value);
        }
      } else {
        // Fallback single-char prefix
        const single = options.findIndex(
          (o) => !o.disabled && (o.searchKey ?? o.label).toLowerCase().startsWith(e.key.toLowerCase()),
        );
        if (single >= 0) {
          typeBufferRef.current = e.key.toLowerCase();
          scrollToIndex(single, true);
          if (options[single].value !== value) {
            lastEmittedRef.current = options[single].value;
            haptic.selection();
            onChange(options[single].value);
          }
        }
      }
    }
  };

  const alignCls =
    align === "left"
      ? "justify-start px-3"
      : align === "right"
        ? "justify-end px-3"
        : "justify-center px-2";

  return (
    <div className={cn("relative select-none", className)} style={{ height: WHEEL_HEIGHT }}>
      {/* Centered 40px highlight band */}
      {!hideHighlight && (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-1/2 z-0 h-[40px] -translate-y-1/2 rounded-[10px] bg-white/[0.07]"
        />
      )}

      {/* Top/bottom gradient mask */}
      <div
        ref={scrollRef}
        role="listbox"
        aria-label={ariaLabel}
        tabIndex={0}
        onPointerDown={cancelProgrammatic}
        onTouchStart={cancelProgrammatic}
        onWheel={cancelProgrammatic}
        onScroll={handleScroll}
        onKeyDown={handleKeyDown}
        style={{
          height: WHEEL_HEIGHT,
          paddingBlock: WHEEL_PAD,
          WebkitMaskImage:
            "linear-gradient(to bottom, transparent 0%, #000 24%, #000 76%, transparent 100%)",
          maskImage:
            "linear-gradient(to bottom, transparent 0%, #000 24%, #000 76%, transparent 100%)",
        }}
        className="eb-focus-ring relative z-10 snap-y snap-mandatory overflow-y-auto rounded-[12px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {options.map((opt, i) => {
          const dist = Math.abs(i - floatIndex);
          const isCenter = dist < 0.45;
          const opacity = opt.disabled ? 0.28 : Math.max(0.32, 1 - dist * 0.28);
          const scale = reducedMotion ? 1 : Math.max(0.86, 1 - dist * 0.055);
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="option"
              aria-selected={opt.value === value}
              disabled={opt.disabled}
              tabIndex={-1}
              onClick={() => {
                if (opt.disabled) return;
                scrollToIndex(i, true);
                if (opt.value !== value) {
                  lastEmittedRef.current = opt.value;
                  haptic.selection();
                  onChange(opt.value);
                }
              }}
              style={{
                height: ROW_HEIGHT,
                opacity,
                transform: `scale(${scale.toFixed(3)})`,
              }}
              className={cn(
                "flex w-full snap-center items-center whitespace-nowrap transition-[color] duration-150",
                alignCls,
                numeric && "tabular-nums",
                opt.disabled
                  ? "cursor-default text-[var(--eb-text-tertiary)]"
                  : isCenter
                    ? "text-[15.5px] font-semibold text-[var(--eb-text-primary)]"
                    : "text-[14.5px] font-normal text-[var(--eb-text-secondary)] hover:text-[var(--eb-text-primary)]",
              )}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export const WheelColumn = forwardRef(WheelColumnInner) as <T extends string | number>(
  props: WheelColumnProps<T> & { ref?: Ref<WheelColumnHandle<T>> },
) => ReturnType<typeof WheelColumnInner>;

/** Detect locale 12h vs 24h preference once on client. */
export function useLocaleUses12Hour(): boolean {
  const [use12h, setUse12h] = useState(false);
  useEffect(() => {
    try {
      const hc = new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle;
      setUse12h(hc === "h11" || hc === "h12");
    } catch {
      setUse12h(false);
    }
  }, []);
  return use12h;
}

/**
 * iOS-style Time Wheel Picker using CSS scroll-snap WheelColumns (Hour, Minute, optional AM/PM).
 * All columns share one locked 40px center highlight band for exact vertical alignment.
 */
export const TimeWheelPicker = forwardRef<
  TimeWheelPickerHandle,
  {
    label: string;
    zoneLabel?: string;
    valueHHMM: string;
    onChange: (nextHHMM: string) => void;
    onConfirm?: () => void;
    onClose?: () => void;
  }
>(function TimeWheelPicker(
  {
    label,
    zoneLabel = "NY",
    valueHHMM,
    onChange,
    onConfirm,
    onClose,
  },
  ref,
) {
  const use12h = useLocaleUses12Hour();
  const [rawH, rawM] = valueHHMM.split(":").map((n) => Number(n) || 0);
  const hour24 = Math.max(0, Math.min(23, rawH));
  const minute = Math.max(0, Math.min(59, rawM));

  const isPm = hour24 >= 12;
  const hour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;

  const hourRef = useRef<WheelColumnHandle<number>>(null);
  const minuteRef = useRef<WheelColumnHandle<number>>(null);
  const merRef = useRef<WheelColumnHandle<"AM" | "PM">>(null);

  const hourOptions = useMemo<WheelOption<number>[]>(() => {
    if (use12h) {
      return Array.from({ length: 12 }, (_, idx) => {
        const h = idx + 1;
        return { value: h, label: String(h).padStart(2, "0"), searchKey: String(h).padStart(2, "0") };
      });
    }
    return Array.from({ length: 24 }, (_, h) => ({
      value: h,
      label: String(h).padStart(2, "0"),
      searchKey: String(h).padStart(2, "0"),
    }));
  }, [use12h]);

  const minuteOptions = useMemo<WheelOption<number>[]>(() => {
    return Array.from({ length: 60 }, (_, m) => ({
      value: m,
      label: String(m).padStart(2, "0"),
      searchKey: String(m).padStart(2, "0"),
    }));
  }, []);

  const merOptions: WheelOption<"AM" | "PM">[] = useMemo(
    () => [
      { value: "AM", label: "AM", searchKey: "am" },
      { value: "PM", label: "PM", searchKey: "pm" },
    ],
    [],
  );

  useImperativeHandle(
    ref,
    () => ({
      flush: () => {
        const hRaw = hourRef.current ? Number(hourRef.current.flush()) : use12h ? hour12 : hour24;
        const mRaw = minuteRef.current ? Number(minuteRef.current.flush()) : minute;
        const merRaw = use12h
          ? merRef.current
            ? merRef.current.flush()
            : isPm
              ? "PM"
              : "AM"
          : null;
        const next24 = use12h
          ? merRaw === "PM"
            ? (hRaw % 12) + 12
            : hRaw % 12
          : hRaw;
        return `${String(next24).padStart(2, "0")}:${String(mRaw).padStart(2, "0")}`;
      },
    }),
    [use12h, hour12, hour24, minute, isPm],
  );

  const emitTime = (h24: number, m: number) => {
    onChange(`${String(h24).padStart(2, "0")}:${String(m).padStart(2, "0")}`);
  };

  return (
    <div className="flex flex-col rounded-[14px] bg-[var(--eb-bg-elevated)]/65 p-2.5">
      <div className="mb-1 flex h-6 items-center justify-between px-1.5">
        <span className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]">
          {label}
        </span>
        {zoneLabel && (
          <span className="text-[11px] font-medium text-[var(--eb-text-tertiary)]">
            {zoneLabel}
          </span>
        )}
      </div>

      <div className="relative flex h-[200px] items-center justify-center gap-0.5">
        {/* Continuous single highlight band behind Hour, Colon, Minute (+ AM/PM) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-1/2 z-0 h-[40px] -translate-y-1/2 rounded-[10px] bg-white/[0.07]"
        />

        <WheelColumn
          ref={hourRef}
          ariaLabel={`${label} hour`}
          options={hourOptions}
          value={use12h ? hour12 : hour24}
          numeric
          hideHighlight
          className="w-[56px]"
          onConfirm={onConfirm}
          onClose={onClose}
          onChange={(nextH) => {
            const hNum = Number(nextH);
            const next24 = use12h
              ? isPm
                ? (hNum % 12) + 12
                : hNum % 12
              : hNum;
            emitTime(next24, minute);
          }}
        />
        <span
          aria-hidden
          className="relative z-10 flex h-[40px] items-center text-[15px] font-semibold text-[var(--eb-text-tertiary)]"
        >
          :
        </span>
        <WheelColumn
          ref={minuteRef}
          ariaLabel={`${label} minute`}
          options={minuteOptions}
          value={minute}
          numeric
          hideHighlight
          className="w-[56px]"
          onConfirm={onConfirm}
          onClose={onClose}
          onChange={(nextM) => emitTime(hour24, Number(nextM))}
        />
        {use12h && (
          <WheelColumn
            ref={merRef}
            ariaLabel={`${label} AM or PM`}
            options={merOptions}
            value={isPm ? "PM" : "AM"}
            hideHighlight
            className="w-[48px]"
            onConfirm={onConfirm}
            onClose={onClose}
            onChange={(nextMer) => {
              const base = hour24 % 12;
              emitTime(nextMer === "PM" ? base + 12 : base, minute);
            }}
          />
        )}
      </div>
    </div>
  );
});
