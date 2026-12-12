"use client";

/**
 * Shared pieces for the calm journaling flow (Plan & Record, Autopsy).
 *
 * Liquid Glass is used ONLY on navigation and controls: the top bar, the bottom
 * action bar, round icon buttons and segmented switches. Everything you read or
 * type into (cards, inputs, checklists) is a solid, quiet Edgebook surface.
 */
import { Children, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";

const SheetScrollContext = createContext<React.RefObject<HTMLDivElement | null> | null>(null);

/** Smoothly reveal an element inside the floating panel's internal container without scrolling outer pages. */
function scrollElementIntoSheet(container: HTMLElement | null, el: HTMLElement | null, reduce: boolean) {
  if (!container || !el || !container.contains(el)) return;
  const cRect = container.getBoundingClientRect();
  const eRect = el.getBoundingClientRect();
  const padBottom = 18;
  const padTop = 12;
  if (eRect.bottom > cRect.bottom - padBottom) {
    const overshoot = eRect.bottom - (cRect.bottom - padBottom);
    const maxSafe = Math.max(0, eRect.top - cRect.top - padTop);
    const delta = Math.min(overshoot, maxSafe + 24);
    if (delta > 2) {
      container.scrollTo({ top: container.scrollTop + delta, behavior: reduce ? "auto" : "smooth" });
    }
  } else if (eRect.top < cRect.top + padTop) {
    const delta = cRect.top + padTop - eRect.top;
    if (delta > 2) {
      container.scrollTo({ top: Math.max(0, container.scrollTop - delta), behavior: reduce ? "auto" : "smooth" });
    }
  }
}

export const FLOW_EASE = [0.16, 1, 0.3, 1] as const;
/** The iOS sheet curve: starts decisively, settles very softly. Used for anything that unfolds in place. */
export const FLOW_SMOOTH = [0.32, 0.72, 0, 1] as const;
/**
 * Height unfold. A tween on the iOS curve instead of a spring: a spring on `height: auto` overshoots its measured
 * height and makes the content below stutter. Kept measured (0.4s) so reveals breathe without ever feeling slow.
 */
export const FLOW_EXPAND = { duration: 0.4, ease: FLOW_SMOOTH } as const;
/** Leaving is always quicker than arriving, so nothing lingers. */
export const FLOW_COLLAPSE = { duration: 0.26, ease: [0.4, 0, 0.6, 1] } as const;
/** Quick cross-fade for one-line micro feedback. */
export const FLOW_FADE = { duration: 0.16 } as const;

/** Glass recipes — translucency + blur + a hairline highlight. */
export const glass = {
  bar: "bg-surface/70 backdrop-blur-xl backdrop-saturate-150",
  control:
    "border border-white/60 bg-surface/55 backdrop-blur-xl backdrop-saturate-150 " +
    "shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_2px_8px_-2px_rgb(0_0_0/0.10)] " +
    "dark:border-white/10 dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_2px_8px_-2px_rgb(0_0_0/0.4)]",
};

/* -------------------------------- icons -------------------------------- */

const svg = "h-[18px] w-[18px]";
export const IconBack = () => (
  <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconCheck = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={cn("h-3.5 w-3.5", className)} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);
const IconChevron = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 24" className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
);

/* -------------------------------- frame -------------------------------- */

export function GlassIconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("grid h-11 w-11 place-items-center rounded-full text-ink transition-all duration-200 hover:scale-105 active:scale-95 disabled:pointer-events-none disabled:opacity-40", glass.control)}
    >
      {children}
    </button>
  );
}

/** True at laptop/desktop widths (matches Tailwind `lg`). Used to widen the modal. */
export function useIsDesktop() {
  const [yes, setYes] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setYes(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return yes;
}

function useIsMac() {
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  return mac;
}

export type RailStep = { id: string; label: string };
export type Rail = { /** Small heading above the steps. Defaults to "Plan & record". */ title?: string; steps: RailStep[]; /** Id of the active step; an id that is not in `steps` (e.g. "done") marks them all complete. */ current: string; /** Quiet context pinned to the bottom of the rail. */ aside?: React.ReactNode };

/** Desktop-only progress rail: where you are in the ritual, at a glance. Purely informational. */
function StepRail({ rail }: { rail: Rail }) {
  const idx = rail.steps.findIndex((s) => s.id === rail.current);
  const finished = idx === -1;
  return (
    <aside aria-label="Progress" className="hidden w-[15.5rem] shrink-0 border-r border-line/60 bg-ink/[0.025] lg:block">
      <div className="sticky top-0 flex min-h-[36rem] flex-col px-7 py-9">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-gold">{rail.title ?? "Plan & record"}</p>
        <ol className="mt-10">
          {rail.steps.map((s, i) => {
            const state = finished || i < idx ? "done" : i === idx ? "current" : "todo";
            return (
              <li key={s.id} aria-current={state === "current" ? "step" : undefined} className="relative flex items-center gap-3.5 pb-7 last:pb-0">
                {i < rail.steps.length - 1 && (
                  <span aria-hidden className={cn("absolute left-[11px] top-[26px] h-[calc(100%-28px)] w-px transition-colors duration-500", state === "done" ? "bg-profit/40" : "bg-line-strong")} />
                )}
                <span
                  className={cn(
                    "relative z-10 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-300",
                    state === "done" && "border-profit bg-profit text-canvas",
                    state === "current" && "border-gold bg-gold/10 ring-4 ring-gold/15",
                    state === "todo" && "border-line-strong bg-transparent",
                  )}
                >
                  {state === "done" && <IconCheck className="h-3 w-3" />}
                  {state === "current" && <span className="h-1.5 w-1.5 rounded-full bg-gold-strong" />}
                </span>
                <span className={cn("text-[14px] tracking-[-0.01em] transition-colors duration-300", state === "current" ? "font-semibold text-ink" : state === "done" ? "text-muted" : "text-faint")}>{s.label}</span>
              </li>
            );
          })}
        </ol>
        {rail.aside && <div className="mt-auto border-t border-line/60 pt-5">{rail.aside}</div>}
      </div>
    </aside>
  );
}

/**
 * Sheet layout used inside <Modal>: a glass top bar, quiet scrolling content,
 * and a glass action bar. Both bars are sticky, so content softly blurs under them.
 *
 * With `rail`, laptop/desktop widths (lg+) get a left progress rail, a centered reading column,
 * a labelled Back button, and a footer aligned to that column. Below lg it is the same mobile sheet,
 * plus a small "Step 2 of 5" in the top bar.
 */
export function SheetFrame({ onClose, onBack, hint, headerRight, actions, children, rail, embedded = false }: { onClose: () => void; onBack?: () => void; hint?: React.ReactNode; headerRight?: React.ReactNode; actions: React.ReactNode; children: React.ReactNode; rail?: Rail; embedded?: boolean }) {
  const idx = rail ? rail.steps.findIndex((s) => s.id === rail.current) : -1;
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!embedded || !scrollRef.current) return;
    scrollRef.current.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }, [embedded, rail?.current, reduce]);

  // Keep keyboard-focused inputs scrolled cleanly above the sticky blurred footer
  useEffect(() => {
    const container = scrollRef.current;
    if (!embedded || !container) return;
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.matches("input, textarea, select, [contenteditable='true']")) return;
      window.setTimeout(() => {
        const cRect = container.getBoundingClientRect();
        const eRect = target.getBoundingClientRect();
        const padBottom = 44;
        const padTop = 18;
        if (eRect.bottom > cRect.bottom - padBottom) {
          const delta = eRect.bottom - (cRect.bottom - padBottom);
          container.scrollTo({ top: container.scrollTop + delta, behavior: reduce ? "auto" : "smooth" });
        } else if (eRect.top < cRect.top + padTop) {
          const delta = cRect.top + padTop - eRect.top;
          container.scrollTo({ top: Math.max(0, container.scrollTop - delta), behavior: reduce ? "auto" : "smooth" });
        }
      }, 60);
    };
    container.addEventListener("focusin", onFocusIn);
    return () => container.removeEventListener("focusin", onFocusIn);
  }, [embedded, reduce]);

  const activeStepLabel = rail && idx >= 0 ? rail.steps[idx]?.label : undefined;

  return (
    <div className={cn("flex", embedded ? "h-dvh min-h-0 flex-col" : "min-h-[30rem]", rail && !embedded ? "flex-col lg:min-h-[36rem] lg:flex-row" : "flex-col")}>
      {rail && !embedded && <StepRail rail={rail} />}
      <div className={cn("flex min-w-0 flex-1 flex-col", embedded && "min-h-0")}>
        <header className={cn("sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2", embedded ? "h-10 border-b border-line-soft/70 px-3" : "h-14 px-4", rail && !embedded && "lg:h-16 lg:px-6", glass.bar)}>
          <div className="flex min-w-9 items-center">
            {onBack && (
              <>
                <span className={cn(rail && !embedded && "lg:hidden")}>
                  {embedded ? (
                    <button
                      type="button"
                      aria-label="Back"
                      onClick={onBack}
                      className="inline-flex h-7 items-center gap-1 rounded-full bg-ink/[0.06] px-2.5 text-[12px] font-medium text-ink transition-colors hover:bg-ink/[0.1] active:scale-95"
                    >
                      <IconBack />
                      <span>Back</span>
                    </button>
                  ) : (
                    <GlassIconButton label="Back" onClick={onBack}><IconBack /></GlassIconButton>
                  )}
                </span>
                {rail && !embedded && (
                  <button type="button" onClick={onBack} className="hidden h-9 items-center gap-1 rounded-full pl-2 pr-3.5 text-[14px] font-medium text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink lg:inline-flex">
                    <IconBack /> Back
                  </button>
                )}
              </>
            )}
          </div>
          {rail && idx >= 0 && (
            embedded ? (
              <div
                role="progressbar"
                aria-label="Quick Plan progress"
                aria-valuemin={1}
                aria-valuemax={rail.steps.length}
                aria-valuenow={idx + 1}
                aria-valuetext={`${activeStepLabel ?? ""} (Step ${idx + 1} of ${rail.steps.length})`.trim()}
                className="flex flex-1 max-w-[180px] items-center gap-1.5"
                title={activeStepLabel}
              >
                {rail.steps.map((s, i) => (
                  <span
                    key={s.id}
                    title={s.label}
                    aria-hidden
                    className={cn(
                      "h-[3px] flex-1 rounded-full transition-colors duration-200",
                      i < idx ? "bg-gold/55" : i === idx ? "bg-gold" : "bg-line-strong/60",
                    )}
                  />
                ))}
                <span className="sr-only">
                  {activeStepLabel}: Step {idx + 1} of {rail.steps.length}
                </span>
              </div>
            ) : (
              <p className="truncate text-[12.5px] font-medium tabular-nums text-faint lg:hidden">
                Step {idx + 1} of {rail.steps.length}
              </p>
            )
          )}
          {embedded ? (
            <div className="flex min-w-9 shrink-0 items-center justify-end gap-1.5">
              {headerRight}
            </div>
          ) : (
            <GlassIconButton label="Close" onClick={onClose}><IconClose /></GlassIconButton>
          )}
        </header>
        <div
          ref={scrollRef}
          className={cn("min-w-0 flex-1 overflow-x-clip", embedded ? "eb-embed-scroll overflow-y-auto px-4 pb-8 pt-3" : "px-7 pb-8 pt-2 sm:px-10", rail && !embedded && "lg:px-14 lg:pb-12 lg:pt-4")}
        >
          <SheetScrollContext.Provider value={scrollRef}>
            <div className={cn("min-w-0", rail && !embedded && "lg:mx-auto lg:max-w-[34rem]")}>{children}</div>
          </SheetScrollContext.Provider>
        </div>
        <footer className={cn("sticky bottom-0 z-20 shrink-0 border-t border-line/70", embedded ? "bg-surface/82 px-3.5 py-2.5 backdrop-blur-xl backdrop-saturate-150" : "px-5 py-3.5", rail && !embedded && "lg:px-14 lg:py-4", !embedded && glass.bar)}>
          <div className={cn("flex items-center justify-between gap-3", rail && !embedded && "lg:mx-auto lg:max-w-[34rem]")}>
            <div className="min-w-0 flex-1 text-[12px] text-faint">{hint}</div>
            <div className="flex shrink-0 items-center gap-2">{actions}</div>
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Slide + fade between steps; direction follows forward/back. */
export function StepTransition({ stepKey, dir, children }: { stepKey: string; dir: 1 | -1; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  const dx = reduce ? 0 : 28;
  return (
    <AnimatePresence mode="wait" initial={false} custom={dir}>
      <motion.div
        key={stepKey}
        custom={dir}
        variants={{
          enter: (d: number) => ({ opacity: 0, x: d * dx, filter: reduce ? "none" : "blur(4px)" }),
          // Arrive on the iOS curve (no spring wobble); leave fast so the next screen never waits on the last.
          center: { opacity: 1, x: 0, filter: "blur(0px)", transition: { duration: 0.3, ease: FLOW_SMOOTH } },
          exit: (d: number) => ({ opacity: 0, x: -d * (dx * 0.45), transition: { duration: 0.16, ease: [0.4, 0, 1, 1] } }),
        }}
        initial="enter"
        animate="center"
        exit="exit"
      >
        {children}
      </motion.div>
    </AnimatePresence>
  );
}

/** One quiet line of micro-feedback; cross-fades when the text changes. */
export function Hint({ text, tone = "muted" }: { text: string | null; tone?: "muted" | "warn" | "ok" }) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {text && (
        <motion.span
          key={text}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16 }}
          className={cn("block truncate", tone === "warn" && "text-loss", tone === "ok" && "text-profit")}
        >
          {text}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

/* ------------------- icon tiles + glyphs (SF Symbols style) -------------------
 * One stroke weight (2.2), round caps/joins, 24-grid — so every glyph reads as one family,
 * like SF Symbols at "regular" weight. Tiles are the iOS Settings-style colored squircle. */

const glyph = "h-[17px] w-[17px]";
const G = ({ children, w = 2.2 }: { children: React.ReactNode; w?: number }) => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
/** arrow.down.right — entering the market */
export const GlyphArrowIn = () => <G><path d="M7 7l10 10M17 8v9H8" /></G>;
/** arrow.up.right — leaving the market */
export const GlyphArrowOut = () => <G><path d="M7 17 17 7M8 7h9v9" /></G>;
/** timer */
export const GlyphTimer = () => <G><circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.8l2.4 1.4M9.5 3.5h5" /></G>;
/** flag */
export const GlyphFlag = () => <G><path d="M6 21V4.5M6 5h11l-2.2 3.8L17 12.5H6" /></G>;
/** calendar */
export const GlyphCalendar = () => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </svg>
);
/** minus.circle — the stop */
export const GlyphStop = () => <G><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12h7" /></G>;
/** scope — the target */
export const GlyphTarget = () => <G><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.2" /></G>;

/** Colored squircle that carries a glyph (iOS Settings-style row icon). */
export function IconTile({ tile, children, className }: { tile: string; children: React.ReactNode; className?: string }) {
  return <span className={cn("grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[9px] text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.25)]", tile, className)}>{children}</span>;
}

/* ------------------------- reveal / stagger / stepper ------------------------- */

/**
 * Height/opacity unfold for content that appears in place (wrap in <AnimatePresence>).
 * Clips ONLY while animating, so focus rings and shadows of fields inside are never cut off at rest.
 */
export function Collapse({ children, id, className, autoScroll = true }: { children: React.ReactNode; id?: string; className?: string; autoScroll?: boolean }) {
  const [clip, setClip] = useState(true);
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!autoScroll || !scrollRef?.current) return;
    const t = window.setTimeout(
      () => scrollElementIntoSheet(scrollRef.current, wrapRef.current, !!reduce),
      reduce ? 30 : 220,
    );
    return () => window.clearTimeout(t);
  }, [autoScroll, reduce, scrollRef]);
  return (
    <motion.div
      ref={wrapRef}
      id={id}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: "auto", opacity: 1, transition: reduce ? { duration: 0.15 } : { height: FLOW_EXPAND, opacity: { duration: 0.26, delay: 0.03, ease: FLOW_SMOOTH } } }}
      exit={{ height: 0, opacity: 0, transition: reduce ? { duration: 0.12 } : { height: FLOW_COLLAPSE, opacity: { duration: 0.16 } } }}
      onAnimationStart={() => setClip(true)}
      onAnimationComplete={() => setClip(false)}
      // 8px of built-in room on the sides and bottom (cancelled by negative margins, so layout is unchanged):
      // a focus ring (4px) or shadow can never be cut, even while the wrapper is still clipping.
      className={cn("-mx-2 -mb-2 px-2 pb-2", clip && "overflow-hidden", className)}
    >
      {children}
    </motion.div>
  );
}

/**
 * A question unfolds when it appears (and folds away when it leaves, if wrapped in <AnimatePresence>).
 * The 28px lead-in lives INSIDE the step, so collapsing it leaves no stray gap. Clipping applies only
 * while animating, so focus rings are never cut off. `focus` moves the caret into the first field.
 * `glow` adds a slow, calm, Apple-like luminous wash sweeping from top to bottom on reveal.
 */
export function Reveal({
  children,
  focus = false,
  delay = 0,
  glow = true,
  className,
}: {
  children: React.ReactNode;
  focus?: boolean;
  delay?: number;
  glow?: boolean;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const ref = useRef<HTMLElement>(null);
  const [clip, setClip] = useState(true);
  useEffect(() => {
    const scrollTimer = window.setTimeout(
      () => scrollElementIntoSheet(scrollRef?.current ?? null, ref.current, !!reduce),
      reduce ? 40 : 210 + delay * 1000,
    );
    let focusTimer: number | undefined;
    if (focus) {
      // Wait until the question is mostly open, so the caret never lands in a field that is still sliding.
      focusTimer = window.setTimeout(
        () => ref.current?.querySelector<HTMLElement>("textarea, input")?.focus({ preventScroll: true }),
        260 + delay * 1000,
      );
    }
    return () => {
      window.clearTimeout(scrollTimer);
      if (focusTimer !== undefined) window.clearTimeout(focusTimer);
    };
  }, [focus, delay, reduce, scrollRef]);
  const shut = reduce ? { opacity: 0 } : { opacity: 0, height: 0 };
  const open = reduce
    ? { opacity: 1, transition: { duration: 0.24, delay } }
    : {
        opacity: 1,
        height: "auto",
        transition: {
          height: { duration: 0.52, ease: FLOW_SMOOTH, delay },
          opacity: { duration: 0.38, delay: delay + 0.04 },
        },
      };
  const gone = reduce
    ? { opacity: 0, transition: { duration: 0.12 } }
    : { opacity: 0, height: 0, transition: { height: FLOW_COLLAPSE, opacity: { duration: 0.14 } } };
  return (
    <motion.section
      ref={ref}
      initial={shut}
      animate={open}
      exit={gone}
      onAnimationStart={() => setClip(true)}
      onAnimationComplete={() => setClip(false)}
      // Same built-in room as Collapse: focus rings and shadows are never cut.
      className={cn("-mx-2 -mb-2 px-2 pb-2", clip && "overflow-hidden")}
    >
      {/* The room opens first; the question then settles into it — a short rise, a soft de-blur and a fade.
          Transform + opacity + filter only, so it stays on the GPU and never jitters the layout below. */}
      <motion.div
        className={cn("relative pt-7", className)}
        initial={reduce ? false : { opacity: 0, y: 16, filter: "blur(6px)" }}
        animate={
          reduce
            ? undefined
            : {
                opacity: 1,
                y: 0,
                filter: "blur(0px)",
                transition: { duration: 0.48, delay: delay + 0.06, ease: FLOW_SMOOTH },
              }
        }
        exit={reduce ? undefined : { opacity: 0, y: -6, transition: { duration: 0.16 } }}
      >
        {/* Apple-style slow glowing sweep from top to down */}
        {glow && !reduce && (
          <div className="pointer-events-none absolute inset-0 -top-2 overflow-hidden rounded-3xl" aria-hidden>
            {/* Soft ambient golden/radiant beam gliding downwards */}
            <motion.div
              initial={{ opacity: 0, y: "-40%" }}
              animate={{
                opacity: [0, 0.45, 0.7, 0.25, 0],
                y: ["-30%", "140%"],
              }}
              transition={{
                duration: 1.35,
                delay: delay + 0.1,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="pointer-events-none absolute -inset-x-8 h-36 bg-gradient-to-b from-transparent via-gold/18 to-transparent blur-xl"
            />
            {/* Ultra-fine luminous leading light line */}
            <motion.div
              initial={{ opacity: 0, y: "-100%" }}
              animate={{
                opacity: [0, 0.55, 0.85, 0.3, 0],
                y: ["-100%", "280%"],
              }}
              transition={{
                duration: 1.35,
                delay: delay + 0.1,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="pointer-events-none absolute inset-x-6 h-[1.5px] bg-gradient-to-r from-transparent via-gold/60 to-transparent blur-[0.5px]"
            />
          </div>
        )}
        {children}
      </motion.div>
    </motion.section>
  );
}

/** Children rise in one after another. `delay` is the gap (seconds) between children. */
export function Stagger({ children, className, delay = 0.05 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <div className={className}>
      {Children.toArray(children).map((child, i) => (
        <motion.span
          key={i}
          className="inline-flex"
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
          animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
          // Starts after the question's own room has begun to open (0.12s), then the chips follow one by one.
          transition={{ duration: 0.3, ease: FLOW_SMOOTH, delay: 0.12 + Math.min(i * delay, 0.28) }}
        >
          {child}
        </motion.span>
      ))}
    </div>
  );
}

/** Two-segment − / + control. Press and hold to repeat. `onStep` receives -1 or +1. */
export function Stepper({ label, onStep, canDecrement = true, canIncrement = true }: { label: string; onStep: (delta: number) => void; canDecrement?: boolean; canIncrement?: boolean }) {
  const hold = useRef<number | null>(null);
  const stop = useCallback(() => {
    if (hold.current !== null) {
      window.clearTimeout(hold.current);
      hold.current = null;
    }
  }, []);
  useEffect(() => stop, [stop]);

  const start = (delta: number) => {
    stop();
    haptic.selection();
    onStep(delta);
    let wait = 420;
    const tick = () => {
      haptic.selection();
      onStep(delta);
      wait = Math.max(70, wait * 0.8);
      hold.current = window.setTimeout(tick, wait);
    };
    hold.current = window.setTimeout(tick, wait);
  };

  const seg = "grid h-full w-12 place-items-center text-[22px] font-medium leading-none text-ink transition-colors hover:bg-ink/[0.05] active:bg-ink/[0.09] disabled:pointer-events-none disabled:text-faint/50 select-none touch-none";
  const handlers = (delta: number) => ({
    onPointerDown: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && e.button !== 0) return; start(delta); },
    onPointerUp: stop,
    onPointerLeave: stop,
    onPointerCancel: stop,
    // Keyboard activation (Enter / Space) arrives as a click with detail 0.
    onClick: (e: React.MouseEvent) => { if (e.detail === 0) { haptic.selection(); onStep(delta); } },
  });

  return (
    <div role="group" aria-label={label} className="flex h-14 shrink-0 items-stretch divide-x divide-line overflow-hidden rounded-2xl border border-line bg-raised">
      <button type="button" aria-label={`Decrease ${label.toLowerCase()}`} disabled={!canDecrement} className={seg} {...handlers(-1)}>−</button>
      <button type="button" aria-label={`Increase ${label.toLowerCase()}`} disabled={!canIncrement} className={seg} {...handlers(1)}>+</button>
    </div>
  );
}

/* ------------------------------- controls ------------------------------- */

export function PrimaryButton({ children, onClick, disabled, loading, shortcut = false }: { children: React.ReactNode; onClick?: () => void; disabled?: boolean; loading?: boolean; /** Show the ⌘↵ / Ctrl↵ keycap on desktop (the parent wires the key itself). */ shortcut?: boolean }) {
  const off = disabled || loading;
  const mac = useIsMac();
  return (
    <button
      type="button"
      disabled={off}
      onClick={onClick}
      className={cn(
        "relative inline-flex h-10 items-center justify-center whitespace-nowrap rounded-full px-5 text-[14.5px] font-semibold tracking-[-0.01em] transition-all duration-200",
        disabled
          ? "cursor-not-allowed bg-ink/[0.07] text-faint"
          : "bg-gold text-on-gold hover:bg-gold-strong active:scale-[0.97]",
      )}
    >
      {loading && <Spinner className="absolute h-4 w-4" />}
      <span className={cn("inline-flex items-center", loading && "opacity-0")}>
        {children}
        {shortcut && !disabled && <kbd className="ml-2.5 hidden rounded-md bg-black/10 px-1.5 py-0.5 text-[11px] font-medium opacity-70 lg:inline">{mac ? "⌘" : "Ctrl"} ↵</kbd>}
      </span>
    </button>
  );
}

export function QuietButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="rounded-full px-3 py-2 text-[14px] font-medium text-muted transition-colors hover:text-ink disabled:opacity-40">
      {children}
    </button>
  );
}

export function StepTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h2 className="text-[28px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[32px] lg:text-[36px]">{title}</h2>
      {subtitle && <p className="mt-2 text-[15px] leading-snug text-muted">{subtitle}</p>}
    </div>
  );
}

/** Clean field label (no decorative green checkmarks). */
export function Label({ children, hint, htmlFor }: { children: React.ReactNode; done?: boolean; hint?: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="flex items-center gap-2 text-[13px] font-medium text-muted">
      <span>{children}</span>
      {hint && <span className="text-[12px] font-normal text-faint">{hint}</span>}
    </label>
  );
}

const box =
  "w-full min-w-0 max-w-full rounded-2xl border border-line bg-raised px-4 py-3 text-[16px] leading-snug text-ink placeholder:text-faint " +
  "transition-[border-color,box-shadow] duration-200 hover:border-line-strong focus:border-gold/60 focus:outline-none focus:ring-4 focus:ring-gold/10";

export function TextBox({ className, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "ref">) {
  return <input className={cn(box, className)} {...props} />;
}

/**
 * Auto-grows a textarea cleanly up to `maxHeight`, toggling vertical scrolling only when needed
 * and re-measuring after webfont load or container resize so production font-swap never leaves
 * a stale height or unwanted scrollbars.
 */
function useAutoGrowTextarea(
  ref: React.RefObject<HTMLTextAreaElement | null>,
  value: React.TextareaHTMLAttributes<HTMLTextAreaElement>["value"],
  maxHeight: number,
  extraPx = 0,
) {
  const fit = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = el.scrollHeight + extraPx;
    if (nextHeight > maxHeight) {
      el.style.height = `${maxHeight}px`;
      el.style.overflowY = "auto";
    } else {
      el.style.height = `${nextHeight}px`;
      el.style.overflowY = "hidden";
    }
  }, [ref, maxHeight, extraPx]);

  useLayoutEffect(() => {
    fit();
  }, [fit, value]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let cancelled = false;
    if (typeof document !== "undefined" && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) fit();
      });
    }
    if (typeof ResizeObserver === "undefined") {
      return () => {
        cancelled = true;
      };
    }
    let lastWidth = el.clientWidth;
    const ro = new ResizeObserver(() => {
      if (el.clientWidth !== lastWidth) {
        lastWidth = el.clientWidth;
        fit();
      }
    });
    ro.observe(el);
    return () => {
      cancelled = true;
      ro.disconnect();
    };
  }, [ref, fit]);
}

/** Grows with what is typed, so a long answer is never cut off mid-line (it scrolls only past ~20 lines). */
export function TextBlock({ className, value, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrowTextarea(ref, value, 520, 2);
  return (
    <textarea
      ref={ref}
      wrap="soft"
      value={value}
      className={cn(box, "min-h-24 resize-none overflow-x-hidden overflow-y-auto whitespace-pre-wrap break-words", className)}
      {...props}
    />
  );
}

/** Auto-growing textarea for thought rows — grows with content, wraps cleanly, scrolls vertically only past 200px. */
export function ThoughtTextarea({ className, value, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useAutoGrowTextarea(ref, value, 200, 0);
  return (
    <textarea
      ref={ref}
      rows={1}
      wrap="soft"
      value={value}
      {...props}
      className={cn(
        "block w-full min-w-0 max-w-full resize-none overflow-x-hidden overflow-y-hidden whitespace-pre-wrap break-words bg-transparent text-[15.5px] leading-snug text-ink outline-none placeholder:text-faint",
        className,
      )}
    />
  );
}

export function Chip({ selected, onClick, children, tone = "gold" }: { selected: boolean; onClick: () => void; children: React.ReactNode; tone?: "gold" | "profit" | "loss" }) {
  const on = tone === "profit" ? "border-profit/50 bg-profit/10 text-profit" : tone === "loss" ? "border-loss/50 bg-loss/10 text-loss" : "border-gold/55 bg-gold/10 text-gold";
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => { haptic.selection(); onClick(); }}
      className={cn("inline-flex min-h-11 items-center rounded-full border px-4 py-2 lg:min-h-10 text-[15px] font-medium transition-all duration-150 active:scale-[0.96]", selected ? on : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink")}
    >
      {children}
    </button>
  );
}

/** Elegant selectable card (radio semantics). */
export function ChoiceCard({ selected, onClick, title, meta, leading }: { selected: boolean; onClick: () => void; title: string; meta?: string; leading?: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={() => { haptic.selection(); onClick(); }}
      className={cn(
        "relative w-full rounded-[18px] border px-4 py-3.5 text-left transition-all duration-200 active:scale-[0.985]",
        selected ? "border-gold/65 bg-gold/[0.08]" : "border-line bg-raised hover:border-line-strong",
      )}
    >
      <span className="flex items-start gap-3 pr-7">
        {leading && <span className="mt-0.5 shrink-0">{leading}</span>}
        <span className="min-w-0 flex-1">
          <span className="block break-words whitespace-normal text-[15px] font-semibold leading-snug tracking-[-0.01em] text-ink">{title}</span>
          {meta && <span className="mt-0.5 block break-words whitespace-normal text-[12.5px] leading-snug text-muted">{meta}</span>}
        </span>
      </span>
      <span className={cn("absolute right-4 top-4 grid h-5 w-5 place-items-center rounded-full border transition-all duration-200", selected ? "border-gold bg-gold text-on-gold" : "border-line-strong text-transparent")}>
        <IconCheck className="h-3 w-3" />
      </span>
    </button>
  );
}

/** Minimal interactive checklist row (gold accent). */
export function CheckRow({ checked, onClick, title, note }: { checked: boolean; onClick: () => void; title: string; note?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => { haptic.selection(); onClick(); }}
      className={cn("flex w-full items-start gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all duration-200 active:scale-[0.99]", checked ? "border-gold/45 bg-gold/[0.07]" : "border-line bg-raised hover:border-line-strong")}
    >
      <span className={cn("mt-px grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-200", checked ? "border-gold bg-gold text-on-gold" : "border-line-strong text-transparent")}>
        <IconCheck className="h-3 w-3" />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-[15px] leading-snug transition-colors", checked ? "text-ink" : "text-ink/90")}>{title}</span>
        {note && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{note}</span>}
      </span>
    </button>
  );
}

/** Glass segmented switch (a control, so it may use glass). */
export function Segmented<T extends string>({ value, options, onChange, layoutId = "seg-pill", compact = false, label, fullWidth = false, className }: { value: T; options: { id: T; label: string }[]; onChange: (id: T) => void; /** Unique per instance when two switches can be on screen together. */ layoutId?: string; compact?: boolean; label?: string; /** Stretch to the container width and share it equally between options. */ fullWidth?: boolean; className?: string }) {
  return (
    <div role="tablist" aria-label={label} className={cn("relative rounded-full p-1", fullWidth ? "grid w-full" : "inline-grid", glass.control, className)} style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button key={o.id} type="button" role="tab" aria-selected={value === o.id} onClick={() => { if (value !== o.id) haptic.selection(); onChange(o.id); }} className={cn("relative z-10 rounded-full font-medium transition-colors pointer-coarse:min-h-10", compact ? "px-3.5 py-1 text-[13px]" : "px-5 py-1.5 text-[14px]", value === o.id ? "text-ink" : "text-muted hover:text-ink")}>
          {value === o.id && <motion.span layoutId={layoutId} transition={{ type: "spring", stiffness: 500, damping: 36 }} className="absolute inset-0 -z-10 rounded-full bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.12)]" />}
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Two big answers (e.g. Yes / No) as quiet cards. */
export function BinaryChoice({ value, onChange, options }: { value: boolean | null; onChange: (v: boolean) => void; options: [string, string] }) {
  return (
    <div className="grid grid-cols-2 gap-3" role="group">
      {([[options[0], true, "profit"], [options[1], false, "loss"]] as const).map(([label, v, tone]) => (
        <button
          key={label}
          type="button"
          aria-pressed={value === v}
          onClick={() => { haptic.selection(); onChange(v); }}
          className={cn(
            "rounded-2xl border py-3.5 text-[16px] font-semibold transition-all duration-150 active:scale-[0.97]",
            value === v ? (tone === "profit" ? "border-profit/50 bg-profit/10 text-profit" : "border-loss/50 bg-loss/10 text-loss") : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Progressive disclosure: optional detail stays tucked away until asked for. */
export function Disclosure({ label, children, defaultOpen = false, autoFocusOnOpen = false }: { label: string; children: React.ReactNode; defaultOpen?: boolean; /** Move focus to the first field when the user opens it. */ autoFocusOnOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const id = useRef(`d-${Math.random().toString(36).slice(2, 8)}`).current;
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; } // never steal focus on mount
    if (!open) return;
    const scrollT = window.setTimeout(
      () => scrollElementIntoSheet(scrollRef?.current ?? null, body.current, !!reduce),
      reduce ? 30 : 210,
    );
    let focusT: number | undefined;
    if (autoFocusOnOpen) {
      focusT = window.setTimeout(() => body.current?.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true }), 240);
    }
    return () => {
      window.clearTimeout(scrollT);
      if (focusT !== undefined) window.clearTimeout(focusT);
    };
  }, [open, autoFocusOnOpen, reduce, scrollRef]);
  return (
    <div>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => { haptic.selection(); setOpen((o) => !o); }} className="flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-muted transition-colors hover:text-ink">
        {label}
        <IconChevron open={open} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <Collapse id={id}>
            <div ref={body} className="-mx-1 space-y-5 px-1 pb-1 pt-3">{children}</div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Inset time field inside a TicketCard or list item. */
export function TimeField({ id, label, value, onChange }: { id: string; label: string; value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const open = (e: React.MouseEvent) => {
    const el = ref.current;
    if (!el || e.target === el) return;
    el.focus();
    try {
      el.showPicker?.();
    } catch {
      /* ignore */
    }
  };
  return (
    <div onClick={open} className="relative flex h-10 cursor-pointer items-center gap-1.5 px-2.5 transition-colors hover:bg-ink/[0.03]">
      <span className={cn("shrink-0 transition-colors", value ? "text-gold" : "text-faint")}>
        <GlyphTimer />
      </span>
      <span className="sr-only">{label} time</span>
      {!value && (
        <span aria-hidden className="min-w-0 flex-1 text-[13.5px] font-medium text-faint sm:text-[14.5px]">
          —
        </span>
      )}
      <input
        ref={ref}
        id={id}
        type="time"
        aria-label={`${label} time`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(
          "min-w-0 flex-1 border-0 bg-transparent p-0 text-[13.5px] font-medium tabular-nums !shadow-none !outline-none !ring-0 sm:text-[14.5px]",
          value ? "text-ink" : "pointer-events-none absolute inset-0 opacity-0",
        )}
      />
      {value && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()} time`}
          onClick={(e) => {
            e.stopPropagation();
            onChange("");
          }}
          className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-ink/[0.1] text-muted transition-colors hover:bg-ink/[0.18] hover:text-ink"
        >
          <svg viewBox="0 0 12 12" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
            <path d="M3 3l6 6M9 3l-6 6" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Apple HIG Execution Ticket Card — carries icon squircle, price, integrated time, and live foot notes. */
export function TicketCard({
  id,
  title,
  tile,
  glyph,
  price,
  onPrice,
  onBlur,
  placeholder = "0.00",
  foot,
  invalid,
  time,
  onTime,
  timeId,
}: {
  id: string;
  title: string;
  tile: string;
  glyph: React.ReactNode;
  price: string;
  onPrice: (v: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  foot?: React.ReactNode;
  invalid?: boolean;
  time?: string;
  onTime?: (v: string) => void;
  timeId?: string;
}) {
  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-[22px] border bg-raised shadow-panel transition-all duration-200 focus-within:border-gold/50 focus-within:ring-4 focus-within:ring-gold/10 hover:shadow-lift",
        invalid ? "border-loss/45" : "border-line",
      )}
    >
      {/* Subtle top edge specular hairline highlight */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/60 to-transparent dark:via-white/10" aria-hidden />
      <div onClick={() => document.getElementById(id)?.focus()} className="cursor-text px-4 pb-3.5 pt-3.5">
        <div className="flex items-center gap-2.5">
          <IconTile tile={tile}>{glyph}</IconTile>
          <label htmlFor={id} className="text-[14px] font-medium tracking-[-0.01em] text-ink">
            {title}
          </label>
        </div>
        <input
          id={id}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          value={price}
          onChange={(e) => onPrice(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          className={cn(
            "mt-3.5 w-full min-w-0 border-0 bg-transparent p-0 text-[24px] font-semibold tracking-[-0.02em] tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-faint/50 sm:text-[28px]",
            invalid ? "text-loss" : "text-ink",
          )}
        />
        {foot !== undefined && <p className="mt-1.5 min-h-4 text-[12px] leading-4 text-faint">{foot}</p>}
      </div>
      {onTime && timeId && (
        <div className="mt-auto border-t border-line-soft">
          <TimeField id={timeId} label={title} value={time ?? ""} onChange={onTime} />
        </div>
      )}
    </div>
  );
}

/** Segmented summary bar for execution or review stats. */
export function StatStrip({ stats }: { stats: { k: string; v: string; tone?: "profit" | "loss" }[] }) {
  return (
    <div
      className="mt-0.5 grid divide-x divide-line-soft overflow-hidden rounded-2xl border border-line-soft bg-ink/[0.03]"
      style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}
    >
      {stats.map((x) => (
        <div key={x.k} className="px-2 py-2.5 text-center">
          <p className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">{x.k}</p>
          <p className={cn("mt-0.5 text-[14px] font-semibold tabular-nums sm:text-[15px]", x.tone === "profit" ? "text-profit" : x.tone === "loss" ? "text-loss" : "text-ink")}>
            {x.v}
          </p>
        </div>
      ))}
    </div>
  );
}

