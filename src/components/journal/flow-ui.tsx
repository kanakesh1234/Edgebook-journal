"use client";

/**
 * Shared pieces for the calm journaling flow (Plan & Record, Autopsy).
 *
 * Liquid Glass is used ONLY on navigation and controls: the top bar, the bottom
 * action bar, round icon buttons and segmented switches. Everything you read or
 * type into (cards, inputs, checklists) is a solid, quiet Edgebook surface.
 */
import { Children, createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { SetupQuality } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Spinner } from "@/components/ui/button";
import { haptic } from "@/lib/haptics";
import { GLASS_HUES, HIG_FONT_FAMILY, HIG_SPRING, HIG_SURFACE, SETTINGS_TILE_BG, type GlassHueId, type SettingsTileHue } from "./liquid-glass-tokens";
import { AnalogClockIcon, TimeWheel } from "@/components/ui/apple";

/** Formats a numeric string with thousands separators while preserving partial decimals and leading sign. */
export function formatThousandsLive(raw: string): string {
  const cleaned = raw.replace(/,/g, "");
  if (!cleaned) return "";
  const sign = cleaned.startsWith("-") ? "-" : cleaned.startsWith("+") ? "+" : "";
  const unsigned = sign ? cleaned.slice(1) : cleaned;
  const dotIdx = unsigned.indexOf(".");
  const intPart = dotIdx >= 0 ? unsigned.slice(0, dotIdx) : unsigned;
  const decPart = dotIdx >= 0 ? unsigned.slice(dotIdx) : "";
  const formattedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}${formattedInt}${decPart}`;
}

/** Computes the new caret position in a comma-formatted numeric string given raw digits before the old caret. */
export function mapCaretAfterCommas(formatted: string, nonCommaCharsBeforeCaret: number): number {
  if (nonCommaCharsBeforeCaret <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i++) {
    if (formatted[i] !== ",") seen++;
    if (seen >= nonCommaCharsBeforeCaret) return i + 1;
  }
  return formatted.length;
}

/** Returns current New York time as HH:MM (24h). */
export function currentNyTimeHHMM(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "America/New_York",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const h = parts.find((p) => p.type === "hour")?.value ?? "09";
    const m = parts.find((p) => p.type === "minute")?.value ?? "30";
    return `${h === "24" ? "00" : h}:${m}`;
  } catch {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }
}

const SF_PRO_FONT: CSSProperties = {
  fontFamily: HIG_FONT_FAMILY,
};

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

export const FLOW_EASE = [0.22, 1, 0.36, 1] as const;
/** The iOS sheet curve: starts decisively, settles very softly. Used for anything that unfolds in place. */
export const FLOW_SMOOTH = [0.22, 1, 0.36, 1] as const;
/**
 * Height unfold. A tween on the iOS curve instead of a spring: a spring on `height: auto` overshoots its measured
 * height and makes the content below stutter. Kept crisp (0.28s) so reveals breathe without feeling slow.
 */
export const FLOW_EXPAND = { duration: 0.28, ease: FLOW_SMOOTH } as const;
/** Leaving is always quicker than arriving, so nothing lingers. */
export const FLOW_COLLAPSE = { duration: 0.2, ease: [0.4, 0, 0.6, 1] } as const;
/** Quick cross-fade for one-line micro feedback. */
export const FLOW_FADE = { duration: 0.16 } as const;

/** Glass recipes — layered translucent surfaces, backdrop blur, hairline borders, and inner specular highlights. */
export const glass = {
  bar: "bg-surface/75 dark:bg-[#111214]/78 backdrop-blur-2xl backdrop-saturate-150",
  control:
    "border border-white/60 bg-surface/60 backdrop-blur-xl backdrop-saturate-150 " +
    "shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_2px_10px_-3px_rgb(0_0_0/0.12)] " +
    "dark:border-white/[0.08] dark:bg-white/[0.045] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.08),0_4px_14px_-4px_rgb(0_0_0/0.5)]",
  card:
    "relative overflow-hidden rounded-[22px] border border-line/85 bg-raised/90 backdrop-blur-xl backdrop-saturate-150 " +
    "shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_12px_32px_-20px_rgb(0_0_0/0.2)] " +
    "dark:border-white/[0.075] dark:bg-white/[0.038] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_16px_40px_-24px_rgb(0_0_0/0.7)]",
};

/* -------------------------------- icons -------------------------------- */

const svg = "h-[18px] w-[18px]";
export const IconBack = () => (
  <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m15 5-7 7 7 7" /></svg>
);
export const IconClose = () => (
  <svg viewBox="0 0 24 24" className={svg} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6 6 18" /></svg>
);
export const IconCheck = ({ className }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={cn("h-3.5 w-3.5", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
);
const IconChevron = ({ open }: { open: boolean }) => (
  <svg viewBox="0 0 24 24" className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-180")} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
);
export const IconChevronRight = ({ open, className }: { open?: boolean; className?: string }) => (
  <svg viewBox="0 0 24 24" className={cn("h-4 w-4 transition-transform duration-200", open && "rotate-90", className)} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m9 6 6 6-6 6" /></svg>
);

/* -------------------------------- frame -------------------------------- */

export function GlassIconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className={cn("grid h-11 w-11 place-items-center rounded-full text-ink transition-all duration-200 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60 disabled:pointer-events-none disabled:opacity-40", glass.control)}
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

/** Desktop-only Apple HIG sidebar stepper: animated checkmark draw-in on done steps, champagne gold on current. */
function StepRail({ rail }: { rail: Rail }) {
  const reduce = useReducedMotion();
  const idx = rail.steps.findIndex((s) => s.id === rail.current);
  const finished = idx === -1;

  return (
    <aside
      aria-label="Progress"
      className="hidden w-[13.5rem] shrink-0 border-r-[0.5px] border-black/[0.08] bg-black/[0.02] dark:border-white/[0.08] dark:bg-black/20 lg:block"
    >
      <div className="sticky top-0 flex min-h-[36rem] flex-col px-6 py-7">
        <p className="text-[11px] font-medium tracking-[0.04em] text-black/45 dark:text-white/40">{rail.title ?? "Plan & Record"}</p>
        <ol className="relative mt-8">
          {rail.steps.length > 1 && (
            <span
              aria-hidden
              className="pointer-events-none absolute left-[7.5px] top-[12px] bottom-[12px] w-[0.5px] bg-black/[0.12] dark:bg-white/[0.14]"
            />
          )}
          {rail.steps.map((s, i) => {
            const state = finished || i < idx ? "done" : i === idx ? "current" : "todo";
            return (
              <li key={s.id} aria-current={state === "current" ? "step" : undefined} className="relative flex items-center gap-3 pb-6 last:pb-0">
                <span
                  className={cn(
                    "relative z-10 grid h-4 w-4 shrink-0 place-items-center rounded-full transition-colors duration-200",
                    state === "current" && "bg-[#D8B36A]/20",
                    state === "done" && "bg-[#D8B36A]/18 text-[#B28D45] dark:bg-[#D8B36A]/22 dark:text-[#E4C584]",
                    state === "todo" && "bg-transparent",
                  )}
                >
                  {state === "done" ? (
                    <svg viewBox="0 0 16 16" className="h-2.5 w-2.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <motion.path
                        d="M3.5 8.5 6.5 11.5 12.5 5"
                        initial={reduce ? { pathLength: 1 } : { pathLength: 0 }}
                        animate={{ pathLength: 1 }}
                        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      />
                    </svg>
                  ) : (
                    <span
                      className={cn(
                        "h-[8px] w-[8px] rounded-full transition-colors duration-200",
                        state === "current" && "bg-[#D8B36A] shadow-[0_0_8px_rgba(216,179,106,0.65)]",
                        state === "todo" && "bg-black/18 dark:bg-white/22",
                      )}
                    />
                  )}
                </span>
                <span
                  className={cn(
                    "text-[14px] leading-5 tracking-[-0.01em] transition-colors duration-200",
                    state === "current"
                      ? "font-semibold text-black dark:text-white"
                      : state === "done"
                        ? "font-normal text-black/65 dark:text-white/65"
                        : "font-normal text-black/30 dark:text-white/30",
                  )}
                >
                  {s.label}
                </span>
              </li>
            );
          })}
        </ol>
        {rail.aside && <div className="mt-auto border-t-[0.5px] border-black/[0.08] pt-5 dark:border-white/[0.08]">{rail.aside}</div>}
      </div>
    </aside>
  );
}

/**
 * Sheet layout used inside <Modal>: proper blurred top bar (no content ghosting behind Back),
 * quiet scrolling content column (~560px max-width with comfortable gutters), and sticky blurred footer.
 */
export function SheetFrame({ onClose, onBack, hint, headerRight, actions, children, rail, embedded = false }: { onClose: () => void; onBack?: () => void; hint?: React.ReactNode; headerRight?: React.ReactNode; actions: React.ReactNode; children: React.ReactNode; rail?: Rail; embedded?: boolean }) {
  const idx = rail ? rail.steps.findIndex((s) => s.id === rail.current) : -1;
  const reduce = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!embedded || !scrollRef.current) return;
    scrollRef.current.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }, [embedded, rail?.current, reduce]);

  return (
    <div
      style={SF_PRO_FONT}
      className={cn("flex", embedded ? "h-dvh min-h-0 flex-col" : "min-h-[30rem]", rail && !embedded ? "flex-col lg:min-h-[36rem] lg:flex-row" : "flex-col")}
    >
      {rail && !embedded && <StepRail rail={rail} />}
      <div className={cn("relative flex min-w-0 flex-1 flex-col", embedded && "min-h-0")}>
        <header
          className={cn(
            "sticky top-0 z-30 flex shrink-0 items-center justify-between gap-2 border-b-[0.5px] border-black/[0.08] bg-surface/90 backdrop-blur-[40px] backdrop-saturate-[180%] dark:border-white/[0.08] dark:bg-[#1C1C1E]/85",
            embedded ? "h-11 px-3" : "h-14 px-4",
            rail && !embedded && "lg:h-[56px] lg:px-6",
          )}
        >
          <div className="flex min-w-9 items-center">
            {onBack && (
              <>
                <span className={cn(rail && !embedded && "lg:hidden")}>
                  {embedded ? (
                    <button
                      type="button"
                      aria-label="Back"
                      onClick={onBack}
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-ink/[0.06] px-2.5 text-[13px] font-medium text-ink transition-transform active:scale-[0.97] hover:bg-ink/[0.1]"
                    >
                      <IconBack />
                      <span>Back</span>
                    </button>
                  ) : (
                    <GlassIconButton label="Back" onClick={onBack}><IconBack /></GlassIconButton>
                  )}
                </span>
                {rail && !embedded && (
                  <button
                    type="button"
                    onClick={onBack}
                    className="hidden min-h-9 items-center gap-1 rounded-[10px] pl-1.5 pr-3 text-[15px] font-normal text-black/60 transition-colors hover:bg-black/[0.04] hover:text-black active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60 dark:text-white/60 dark:hover:bg-white/[0.06] dark:hover:text-white lg:inline-flex"
                  >
                    <IconBack /> Back
                  </button>
                )}
              </>
            )}
          </div>
          {rail && idx >= 0 && (
            <p className={cn("truncate text-[13px] font-medium tabular-nums text-black/45 dark:text-white/45", !embedded && "lg:hidden")}>
              {idx + 1} / {rail.steps.length} · {rail.steps[idx]?.label}
            </p>
          )}
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            {!embedded && (
              <button
                type="button"
                aria-label="Close"
                onClick={onClose}
                className="grid h-9 w-9 place-items-center rounded-full bg-black/[0.06] text-black/60 transition-all duration-150 hover:bg-black/[0.1] hover:text-black active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60 dark:bg-white/[0.08] dark:text-white/60 dark:hover:bg-white/[0.14] dark:hover:text-white"
              >
                <IconClose />
              </button>
            )}
          </div>
        </header>
        <div
          ref={scrollRef}
          className={cn(
            "min-w-0 flex-1 overflow-x-clip",
            embedded
              ? "eb-embed-scroll overflow-y-auto px-4 pb-8 pt-4"
              : "px-5 pb-[calc(3rem+var(--safe-bottom))] pt-5 sm:px-8 sm:pb-10",
            rail && !embedded && "lg:px-10 lg:pb-12 lg:pt-6",
          )}
        >
          <SheetScrollContext.Provider value={scrollRef}>
            <div className={cn("min-w-0", rail && !embedded && "lg:mx-auto lg:max-w-[560px]")}>{children}</div>
          </SheetScrollContext.Provider>
        </div>
        <footer
          className={cn(
            "sticky bottom-0 z-30 shrink-0 border-t-[0.5px] border-black/[0.08] bg-surface/90 backdrop-blur-[40px] backdrop-saturate-[180%] dark:border-white/[0.08] dark:bg-[#1C1C1E]/85",
            embedded ? "px-4 py-3" : "px-5 pb-[calc(0.875rem+var(--safe-bottom))] pt-3 sm:px-8 sm:py-4",
            rail && !embedded && "lg:px-10 lg:py-4",
          )}
        >
          <div className={cn("flex items-center justify-between gap-3", rail && !embedded && "lg:mx-auto lg:max-w-[560px]")}>
            <div className="min-w-0 flex-1 text-[13px] text-black/45 dark:text-white/45">{hint}</div>
            <div className="flex shrink-0 items-center gap-3">{actions}</div>
          </div>
        </footer>
      </div>
    </div>
  );
}

/** Grouped inset Liquid Glass card primitive. */
export function GlassCard({ children, className, onClick }: { children: React.ReactNode; className?: string; onClick?: () => void }) {
  return (
    <div onClick={onClick} className={cn(glass.card, className)}>
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/[0.11]" aria-hidden />
      {children}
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

const glyph = "h-[16px] w-[16px]";
const G = ({ children, w = 1.75 }: { children: React.ReactNode; w?: number }) => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{children}</svg>
);
/** rectangle.portrait.and.arrow.right — log-in glyph for Entry (never conflicts with Long/Short) */
export const GlyphArrowIn = () => (
  <G>
    <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
    <path d="M10 17l5-5-5-5" />
    <path d="M15 12H3" />
  </G>
);
/** rectangle.portrait.and.arrow.forward — log-out glyph for Exit */
export const GlyphArrowOut = () => (
  <G>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5" />
    <path d="M21 12H9" />
  </G>
);
/** timer — Hold time */
export const GlyphTimer = () => <G><circle cx="12" cy="13.5" r="7" /><path d="M12 10v3.8l2.4 1.4M9.5 3.5h5" /></G>;
/** flag */
export const GlyphFlag = () => <G><path d="M6 21V4.5M6 5h11l-2.2 3.8L17 12.5H6" /></G>;
/** calendar */
export const GlyphCalendar = () => (
  <G>
    <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
    <line x1="16" y1="2" x2="16" y2="6" />
    <line x1="8" y1="2" x2="8" y2="6" />
    <line x1="3" y1="10" x2="21" y2="10" />
  </G>
);
/** shield — stop loss protection */
export const GlyphShield = () => <G><path d="M12 3.5 5 6.5v5c0 4.5 3 7.7 7 9 4-1.3 7-4.5 7-9v-5l-7-3Z" /></G>;
/** minus.circle — the stop */
export const GlyphStop = () => <G><circle cx="12" cy="12" r="8.5" /><path d="M8.5 12h7" /></G>;
/** scope — take profit target */
export const GlyphTarget = () => <G><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="12" r="3.2" /></G>;
/** chart.line.uptrend.xyaxis — trending-up for MFE */
export const GlyphArrowUp = () => (
  <G>
    <path d="M22 7 13.5 15.5 8.5 10.5 2 17" />
    <path d="M16 7h6v6" />
  </G>
);
/** chart.line.downtrend.xyaxis — trending-down for MAE */
export const GlyphArrowDown = () => (
  <G>
    <path d="M22 17 13.5 8.5 8.5 13.5 2 7" />
    <path d="M16 17h6v-6" />
  </G>
);
/** slider.horizontal.3 — sliders for More details */
export const GlyphMore = () => <G><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></G>;

/** iOS Settings-style solid system-colour tile (28px, radius 7, white glyph) */
export function SettingsTile({ hue, children, className }: { hue: SettingsTileHue; children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("grid h-[28px] w-[28px] shrink-0 place-items-center rounded-[7px]", SETTINGS_TILE_BG[hue], className)}>
      {children}
    </span>
  );
}

/** Tinted glass squircle that carries a glyph (legacy for Plan/Setup/Chart). */
export function IconTile({ tile, hue, active = false, children, className }: { tile?: string; hue?: GlassHueId; active?: boolean; children: React.ReactNode; className?: string }) {
  const hueCls = hue ? (active ? GLASS_HUES[hue].tileActive : GLASS_HUES[hue].tile) : tile;
  return <span className={cn("grid h-[28px] w-[28px] shrink-0 place-items-center rounded-[7px] border transition-all duration-200", !hue && "border-transparent text-white", hueCls, className)}>{children}</span>;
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

export function PrimaryButton({
  children,
  onClick,
  onDisabledClick,
  disabled,
  loading,
  success = false,
  shortcut = false,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  onDisabledClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  success?: boolean;
  shortcut?: boolean;
}) {
  const hardDisabled = loading || success || (disabled && !onDisabledClick);
  const softDisabled = Boolean(disabled && !success);
  const mac = useIsMac();
  return (
    <span className="inline-flex items-center gap-2.5">
      <button
        type="button"
        disabled={hardDisabled}
        aria-disabled={softDisabled || undefined}
        onClick={() => {
          if (softDisabled) {
            onDisabledClick?.();
            return;
          }
          onClick?.();
        }}
        className={cn(
          "relative inline-flex h-10 items-center justify-center whitespace-nowrap rounded-full px-6 text-[15px] font-semibold tracking-[-0.01em] transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#1C1C1E]",
          success
            ? "bg-[#30D158] text-[#05180A]"
            : "bg-[#D8B36A] text-[#18130A]",
          softDisabled
            ? "cursor-not-allowed opacity-40"
            : "hover:brightness-105 active:scale-[0.97]",
        )}
      >
        {loading && !success && <Spinner className="absolute h-4 w-4" />}
        <AnimatePresence mode="wait" initial={false}>
          {success ? (
            <motion.span
              key="check"
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.6, opacity: 0 }}
              transition={HIG_SPRING}
              className="inline-flex items-center gap-1.5"
            >
              <IconCheck className="h-4 w-4" />
              <span>Saved</span>
            </motion.span>
          ) : (
            <motion.span
              key="label"
              initial={{ opacity: 0.85 }}
              animate={{ opacity: loading ? 0 : 1 }}
              className="inline-flex items-center"
            >
              {children}
            </motion.span>
          )}
        </AnimatePresence>
      </button>
      {shortcut && !disabled && !success && (
        <span aria-hidden className="hidden text-[13px] font-medium tabular-nums text-black/45 dark:text-white/40 lg:inline">
          {mac ? "⌘↵" : "Ctrl↵"}
        </span>
      )}
    </span>
  );
}

export function QuietButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="min-h-10 rounded-[10px] px-3 py-2 text-[15px] font-normal text-black/60 transition-colors hover:text-black active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60 disabled:opacity-40 dark:text-white/60 dark:hover:text-white"
    >
      {children}
    </button>
  );
}

export function StepTitle({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div>
      <h2 className="text-[34px] font-semibold leading-[41px] tracking-[-0.4px] text-black dark:text-white">{title}</h2>
      {subtitle && <p className="mt-1 text-[15px] leading-[20px] text-black/60 dark:text-white/60">{subtitle}</p>}
    </div>
  );
}

/** Clean section label. Strips legacy "Optional" hints and optional checkmarks. */
export function Label({ children, done, hint, htmlFor }: { children: React.ReactNode; done?: boolean; hint?: string; htmlFor?: string }) {
  const isOptional = typeof hint === "string" && hint.trim().toLowerCase() === "optional";
  const cleanHint = isOptional ? undefined : hint;
  return (
    <label htmlFor={htmlFor} className="flex items-center gap-2 text-[13px] font-medium text-muted">
      <span>{children}</span>
      {cleanHint && <span className="text-[12px] font-normal text-faint">{cleanHint}</span>}
      <AnimatePresence initial={false}>
        {done && !isOptional && (
          <motion.span initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.5 }} className="grid h-4 w-4 place-items-center rounded-full bg-profit/15 text-profit">
            <IconCheck className="h-2.5 w-2.5" />
          </motion.span>
        )}
      </AnimatePresence>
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
        "relative w-full rounded-[22px] border px-5 py-4 text-left transition-all duration-200 active:scale-[0.985]",
        selected ? "border-gold/60 bg-gold/[0.07] shadow-[0_10px_24px_-14px_var(--gold-strong)]" : "border-line bg-raised hover:border-line-strong hover:shadow-panel",
      )}
    >
      <div className={cn("flex items-center gap-3 pr-7", !leading && "block")}>
        {leading}
        <div className="min-w-0 flex-1">
          <span className="block break-words whitespace-normal text-[15.5px] font-semibold leading-snug tracking-[-0.01em] text-ink">{title}</span>
          {meta && <span className="mt-0.5 block break-words whitespace-normal text-[13px] leading-snug text-muted sm:text-[12.5px]">{meta}</span>}
        </div>
      </div>
      <span className={cn("absolute right-4 top-4 grid h-5 w-5 place-items-center rounded-full border transition-all duration-200", selected ? "border-gold bg-gold-strong text-on-gold" : "border-line-strong text-transparent")}>
        <IconCheck className="h-3 w-3" />
      </span>
    </button>
  );
}

/** Minimal interactive checklist row. */
export function CheckRow({ checked, onClick, title, note }: { checked: boolean; onClick: () => void; title: string; note?: string }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => { haptic.selection(); onClick(); }}
      className={cn("flex w-full items-start gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-all duration-200 active:scale-[0.99]", checked ? "border-profit/35 bg-profit/[0.06]" : "border-line bg-raised hover:border-line-strong")}
    >
      <span className={cn("mt-px grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-200", checked ? "border-profit bg-profit text-canvas" : "border-line-strong text-transparent")}>
        <IconCheck className="h-3 w-3" />
      </span>
      <span className="min-w-0">
        <span className={cn("block text-[15px] leading-snug transition-colors", checked ? "text-ink" : "text-ink/90")}>{title}</span>
        {note && <span className="mt-0.5 block text-[13px] leading-snug text-muted">{note}</span>}
      </span>
    </button>
  );
}

export type SegmentTone = "neutral" | "gold" | "profit" | "loss";

const SEGMENT_TEXT_TONE: Record<SegmentTone, string> = {
  neutral: "text-black dark:text-white",
  gold: "text-black dark:text-white",
  profit: "text-[#1E7F3A] dark:text-[#30D158]",
  loss: "text-[#C42B22] dark:text-[#FF453A]",
};

/**
 * Single Apple HIG SegmentedControl (36px height, 10px radius, neutral track, raised neutral spring thumb).
 * Used across Long|Short, Loss|Profit, A+|A|B|C, Yes|No, and Manual|Import.
 * Green/red applies ONLY to the selected Long/Short label; thumb stays neutral.
 */
export function SegmentedControl<T extends string>({
  id,
  value,
  options,
  onChange,
  layoutId = "seg-pill",
  compact = false,
  label,
  fullWidth = false,
  allowDeselect = false,
  className,
}: {
  id?: string;
  value: T | null;
  options: { id: T; label: string; tone?: SegmentTone; icon?: React.ReactNode }[];
  onChange: (id: T | null) => void;
  layoutId?: string;
  compact?: boolean;
  label?: string;
  fullWidth?: boolean;
  allowDeselect?: boolean;
  alwaysTinted?: boolean;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft" && e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
    const nextIdx = (idx + step + options.length) % options.length;
    const nextOpt = options[nextIdx];
    if (nextOpt) {
      haptic.selection();
      onChange(nextOpt.id);
      refs.current[nextIdx]?.focus();
    }
  };

  return (
    <div
      id={id}
      role="radiogroup"
      aria-label={label}
      className={cn("relative h-[36px] items-stretch", HIG_SURFACE.segmentTrack, fullWidth ? "grid w-full" : "inline-grid", className)}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((o, i) => {
        const selected = value === o.id;
        const tone = o.tone ?? "neutral";
        return (
          <button
            key={o.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected || (value === null && i === 0) ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, i)}
            onClick={() => {
              haptic.selection();
              if (selected && allowDeselect) onChange(null);
              else if (!selected) onChange(o.id);
            }}
            className={cn(
              "relative z-10 inline-flex h-[32px] items-center justify-center gap-1.5 rounded-[8px] font-medium tracking-[-0.01em] transition-colors duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60",
              compact ? "px-3 text-[13px]" : "px-4 text-[14px]",
              selected
                ? cn("font-semibold", SEGMENT_TEXT_TONE[tone])
                : "text-black/55 hover:text-black/80 dark:text-white/60 dark:hover:text-white/85",
            )}
          >
            {selected && (
              <motion.span
                layoutId={layoutId}
                transition={reduce ? { duration: 0.08 } : HIG_SPRING}
                className={cn("absolute inset-0 -z-10", HIG_SURFACE.segmentThumb)}
              />
            )}
            {o.icon && <span className="shrink-0" aria-hidden>{o.icon}</span>}
            <span>{o.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Backwards-compatible wrapper around SegmentedControl for non-nullable tab switches. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  layoutId = "seg-pill",
  compact = false,
  label,
  fullWidth = false,
  className,
}: {
  value: T;
  options: { id: T; label: string; tone?: SegmentTone }[];
  onChange: (id: T) => void;
  layoutId?: string;
  compact?: boolean;
  label?: string;
  fullWidth?: boolean;
  className?: string;
}) {
  return (
    <SegmentedControl
      value={value}
      options={options}
      onChange={(next) => {
        if (next !== null) onChange(next);
      }}
      layoutId={layoutId}
      compact={compact}
      label={label}
      fullWidth={fullWidth}
      className={className}
    />
  );
}

const SETUP_GRADE_OPTIONS: { id: SetupQuality; label: string }[] = [
  { id: "A+", label: "A+" },
  { id: "A", label: "A" },
  { id: "B", label: "B" },
  { id: "C", label: "C" },
];

/**
 * Shared Setup Quality selector (A+ / A / B / C) built directly on the single SegmentedControl.
 * Neutral styling (no semantic color collisions).
 */
export function SetupQualitySelector({
  value,
  onChange,
  layoutId = "setup-quality-pill",
  compact = false,
  size,
  required = false,
  className,
}: {
  value: SetupQuality | null;
  onChange: (next: SetupQuality | null) => void;
  layoutId?: string;
  compact?: boolean;
  size?: "compact" | "default" | "hero";
  required?: boolean;
  className?: string;
}) {
  const resolvedCompact = size === "compact" || compact;
  return (
    <SegmentedControl
      value={value}
      options={SETUP_GRADE_OPTIONS}
      onChange={onChange}
      layoutId={layoutId}
      compact={resolvedCompact}
      fullWidth={!resolvedCompact}
      allowDeselect={!required}
      label="Setup quality"
      className={className}
    />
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

/** Progressive disclosure: optional detail stays tucked away until asked for, with smooth height + opacity animation. */
export function Disclosure({
  label,
  meta,
  children,
  defaultOpen = false,
  autoFocusOnOpen = false,
  className,
}: {
  label: string;
  meta?: React.ReactNode;
  children: React.ReactNode;
  defaultOpen?: boolean;
  autoFocusOnOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const id = useRef(`d-${Math.random().toString(36).slice(2, 8)}`).current;
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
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
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => { haptic.selection(); setOpen((o) => !o); }}
        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-2xl px-1 text-[14.5px] font-medium text-muted transition-colors hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50"
      >
        <span className="inline-flex items-center gap-1.5">
          <span>{label}</span>
          <IconChevron open={open} />
        </span>
        {meta && <span className="shrink-0 text-[12px] font-medium text-faint">{meta}</span>}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <Collapse id={id}>
            <div ref={body} className="-mx-1 space-y-5 px-1 pb-1 pt-2.5">{children}</div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Apple HIG Grouped Inset Container (20px concentric radius, one step lighter surface, 0.5px hairlines).
 */
export function InsetGroup({
  title,
  children,
  className,
}: {
  title?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-2", className)}>
      {title && (
        <h3 className="px-4 text-[13px] font-medium leading-[18px] text-black/55 dark:text-white/60">
          {title}
        </h3>
      )}
      <div className={cn(HIG_SURFACE.group, "divide-y-[0.5px] divide-black/[0.08] dark:divide-white/[0.08]")}>
        {children}
      </div>
    </section>
  );
}

/**
 * Apple HIG Inset Disclosure Row (lives inside InsetGroup).
 * Shows 28px solid SettingsTile(s), 15px label, right-aligned summary ("Not set" when empty),
 * right-pointing chevron rotating 90deg on open, and animated in-place expansion.
 */
export function InsetDisclosureRow({
  title,
  icons,
  summary,
  hasValue = false,
  children,
  defaultOpen = false,
  autoFocusOnOpen = false,
}: {
  title: string;
  icons: React.ReactNode;
  summary?: React.ReactNode;
  hasValue?: boolean;
  children: React.ReactNode;
  defaultOpen?: boolean;
  autoFocusOnOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const id = useRef(`idr-${Math.random().toString(36).slice(2, 8)}`).current;
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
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
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          haptic.selection();
          setOpen((o) => !o);
        }}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.025] active:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D8B36A]/60 dark:hover:bg-white/[0.03] dark:active:bg-white/[0.05]"
      >
        <span className="flex min-w-0 items-center gap-3">
          <span className="flex shrink-0 items-center gap-1.5">{icons}</span>
          <span className="truncate text-[15px] font-medium leading-[20px] text-black dark:text-white">{title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span
            className={cn(
              "max-w-[11rem] truncate text-[14px] tabular-nums sm:max-w-[15rem]",
              hasValue ? "font-medium text-black/80 dark:text-white/80" : "font-normal text-black/35 dark:text-white/30",
            )}
          >
            {summary || "Not set"}
          </span>
          <IconChevronRight open={open} className="text-black/30 dark:text-white/30" />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <Collapse id={id}>
            <div ref={body} className="border-t-[0.5px] border-black/[0.08] px-4 pb-4 pt-3.5 dark:border-white/[0.08]">
              <div className="space-y-4">{children}</div>
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  );
}

/**
 * Designed Liquid Glass disclosure row for Log Trade (SL / TP, MFE / MAE, More).
 * Shows colored icon tile(s), short title, right-side one-line formatted summary when filled,
 * and a rotating chevron with smooth height + opacity expand.
 */
export function DisclosureRow({
  title,
  icons,
  summary,
  hasValue = false,
  children,
  defaultOpen = false,
  autoFocusOnOpen = false,
  className,
}: {
  title: string;
  icons: React.ReactNode;
  summary?: React.ReactNode;
  hasValue?: boolean;
  children: React.ReactNode;
  defaultOpen?: boolean;
  autoFocusOnOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const reduce = useReducedMotion();
  const scrollRef = useContext(SheetScrollContext);
  const id = useRef(`dr-${Math.random().toString(36).slice(2, 8)}`).current;
  const body = useRef<HTMLDivElement>(null);
  const first = useRef(true);

  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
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
    <div
      className={cn(
        "relative overflow-hidden rounded-[20px] border backdrop-blur-xl backdrop-saturate-150 transition-all duration-200",
        "bg-raised/85 shadow-[inset_0_1px_0_rgb(255_255_255/0.45),0_8px_22px_-16px_rgb(0_0_0/0.18)] dark:bg-white/[0.036] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_12px_28px_-20px_rgb(0_0_0/0.6)]",
        open || hasValue
          ? "border-line-strong/80 dark:border-white/[0.13]"
          : "border-line/80 dark:border-white/[0.075] hover:border-line-strong dark:hover:border-white/[0.13]",
        className,
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/40 to-transparent dark:via-white/[0.1]" aria-hidden />
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => {
          haptic.selection();
          setOpen((o) => !o);
        }}
        className="flex min-h-[52px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:scale-[0.995] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/50"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="flex shrink-0 items-center gap-1.5">{icons}</span>
          <span className="truncate text-[14.5px] font-semibold tracking-[-0.01em] text-ink">{title}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2 text-muted">
          {summary && (
            <span className="max-w-[11rem] truncate text-[12.5px] font-medium tabular-nums text-ink/80 sm:max-w-[15rem]">
              {summary}
            </span>
          )}
          <IconChevron open={open} />
        </span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <Collapse id={id}>
            <div ref={body} className="border-t border-line/60 px-3.5 pb-3.5 pt-3 dark:border-white/[0.06]">
              <div className="space-y-4">{children}</div>
            </div>
          </Collapse>
        )}
      </AnimatePresence>
    </div>
  );
}

function parseHHMMToMinutes(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  const sec = m[3] ? Number(m[3]) : 0;
  if (h < 0 || h > 23 || min < 0 || min > 59 || sec < 0 || sec > 59) return null;
  return h * 60 + min;
}

function formatMinutesToHHMM(totalMin: number): string {
  const wrapped = ((totalMin % 1440) + 1440) % 1440;
  const h = Math.floor(wrapped / 60);
  const m = wrapped % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

function autoFormatTimeDraft(raw: string, prev: string): string {
  const digits = raw.replace(/[^\d]/g, "").slice(0, 6);
  if (!digits) return "";
  if (raw.length < prev.length && prev.endsWith(":") && !raw.includes(":")) {
    return digits.slice(0, 1);
  }
  if (digits.length <= 2) {
    return digits.length === 2 && raw.length >= prev.length ? `${digits}:` : digits;
  }
  if (digits.length <= 4) {
    return `${digits.slice(0, 2)}:${digits.slice(2)}`;
  }
  return `${digits.slice(0, 2)}:${digits.slice(2, 4)}:${digits.slice(4)}`;
}

/**
 * Safari-safe Liquid Glass TimeField.
 * Opens a crisp portal popover with typed HH:MM(:SS) auto-colon input, ±1m arrow keys/steppers,
 * "Now" button (NY), trading date context, and soft red shake on invalid range.
 * Never uses a hidden native <input type="time"> or showPicker().
 */
export function TimeField({
  id,
  label,
  value,
  onChange,
  hue,
  tradingDateLabel,
  validateTime,
  onEnterNext,
  variant = "default",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  hue?: GlassHueId;
  tradingDateLabel?: string;
  /** Optional range validator; return false to trigger a soft red shake and reject commit. */
  validateTime?: (hhmm: string) => boolean;
  onEnterNext?: () => void;
  variant?: "default" | "inline";
}) {
  const reduce = useReducedMotion();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [shakeSeq, setShakeSeq] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; width: number } | null>(null);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const popW = Math.max(276, Math.min(300, r.width + 64));
    const popH = 296;
    const spaceBelow = window.innerHeight - r.bottom;
    const top = spaceBelow >= popH + 12 ? r.bottom + 8 : Math.max(12, r.top - popH - 8);
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, r.left));
    setPos({ top, left, width: popW });
  }, []);

  const openPopover = () => {
    haptic.selection();
    setDraft(value);
    updatePos();
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popoverRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, updatePos]);

  const commitTime = (candidate: string, advance = false) => {
    const trimmed = candidate.trim();
    if (!trimmed) {
      onChange("");
      setOpen(false);
      if (advance) onEnterNext?.();
      return;
    }
    let normalized = trimmed;
    const digitsOnly = trimmed.replace(/[^\d]/g, "");
    if (!trimmed.includes(":") && (digitsOnly.length === 3 || digitsOnly.length === 4)) {
      const padded = digitsOnly.padStart(4, "0");
      normalized = `${padded.slice(0, 2)}:${padded.slice(2, 4)}`;
    }
    const mins = parseHHMMToMinutes(normalized);
    if (mins === null) {
      haptic.error();
      setShakeSeq((n) => n + 1);
      return;
    }
    const canonical = normalized.length === 8 ? normalized : formatMinutesToHHMM(mins);
    if (validateTime && !validateTime(canonical)) {
      haptic.error();
      setShakeSeq((n) => n + 1);
      return;
    }
    haptic.selection();
    onChange(canonical);
    setDraft(canonical);
    setOpen(false);
    if (advance) onEnterNext?.();
  };

  const stepMinutes = (delta: number) => {
    const baseMins = parseHHMMToMinutes(draft) ?? parseHHMMToMinutes(value) ?? parseHHMMToMinutes(currentNyTimeHHMM()) ?? 570;
    const next = formatMinutesToHHMM(baseMins + delta);
    haptic.selection();
    setDraft(next);
    if (!validateTime || validateTime(next)) {
      onChange(next);
    } else {
      haptic.error();
      setShakeSeq((n) => n + 1);
    }
  };

  const hueSpec = hue ? GLASS_HUES[hue] : null;
  const chipTextCls = hueSpec ? hueSpec.iconText : "text-gold";

  return (
    <div className={cn("relative flex items-center", variant === "inline" ? "inline-flex" : "min-h-11 sm:min-h-10")}>
      {variant === "inline" ? (
        <button
          ref={triggerRef}
          id={id}
          type="button"
          aria-label={`${label} time${value ? `: ${value} NY` : ", add time"}`}
          aria-expanded={open}
          onClick={(e) => {
            e.stopPropagation();
            openPopover();
          }}
          className="inline-flex items-center gap-1.5 rounded-[7px] px-1.5 py-0.5 text-[12.5px] font-medium leading-[18px] tabular-nums text-black/60 transition-colors hover:bg-black/[0.04] hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60 dark:text-white/60 dark:hover:bg-white/[0.06] dark:hover:text-white"
        >
          <AnalogClockIcon hhmm={value} className={value ? "text-gold-deep dark:text-gold" : "opacity-65"} />
          <span>{value ? `${value} NY` : "Add time"}</span>
        </button>
      ) : (
        <button
          ref={triggerRef}
          id={id}
          type="button"
          aria-label={`${label} time${value ? `: ${value} NY` : ""}`}
          aria-expanded={open}
          onClick={openPopover}
          className={cn(
            "flex h-11 w-full items-center gap-1.5 px-3 text-left transition-colors hover:bg-ink/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/60 dark:hover:bg-white/[0.035] sm:h-10",
          )}
        >
          <span className={cn("shrink-0 transition-colors", value ? chipTextCls : cn(chipTextCls, "opacity-70"))}>
            <GlyphTimer />
          </span>
          <span
            className={cn(
              "min-w-0 flex-1 truncate text-[13.5px] font-semibold tabular-nums tracking-[-0.01em] sm:text-[14px]",
              value ? chipTextCls : "font-medium text-faint",
            )}
          >
            {!value && (<span>—</span>)}
            {value && <span>{value}</span>}
          </span>
        </button>
      )}
      {value && variant !== "inline" && (
        <button
          type="button"
          aria-label={`Clear ${label.toLowerCase()} time`}
          onClick={(e) => {
            e.stopPropagation();
            haptic.selection();
            onChange("");
            setDraft("");
          }}
          className="mr-1.5 grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white/[0.07] hover:text-ink"
        >
          <svg width="8" height="8" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
            <path d="M2 2l6 6M8 2l-6 6" />
          </svg>
        </button>
      )}

      {open && pos && typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          <motion.div
            ref={popoverRef}
            key={`time-pop-${id}`}
            role="dialog"
            aria-label={`${label} time picker`}
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -2 }}
            transition={reduce ? { duration: 0.08 } : HIG_SPRING}
            style={{
              position: "fixed",
              top: pos.top,
              left: pos.left,
              width: pos.width,
              zIndex: 100,
              backdropFilter: "blur(40px) saturate(180%)",
              WebkitBackdropFilter: "blur(40px) saturate(180%)",
            }}
            className="rounded-[20px] border border-line/80 bg-surface/95 p-3.5 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.1)] dark:border-white/[0.1] dark:bg-[#1C1C21]/95"
          >
            <div className="flex items-center justify-between gap-2 pb-2.5">
              <span className="truncate text-[13px] font-medium text-black/65 dark:text-white/65">
                {label} · 24h
              </span>
              <span className="shrink-0 whitespace-nowrap text-[12px] font-medium text-black/45 dark:text-white/45">
                {tradingDateLabel ? `${tradingDateLabel} · NY` : "NY"}
              </span>
            </div>

            <motion.div
              key={`shake-${shakeSeq}`}
              animate={shakeSeq > 0 ? { x: [0, -6, 6, -4, 4, 0] } : undefined}
              transition={{ duration: 0.3 }}
              className="flex items-center gap-1.5"
            >
              <button
                type="button"
                aria-label="Subtract 1 minute"
                onClick={() => stepMinutes(-1)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-[16px] font-medium text-muted transition-all hover:bg-white/[0.09] hover:text-ink active:scale-95"
              >
                −
              </button>
              <input
                ref={inputRef}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="09:30"
                value={draft}
                onChange={(e) => setDraft(autoFormatTimeDraft(e.target.value, draft))}
                onKeyDown={(e) => {
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    stepMinutes(e.shiftKey ? 15 : 1);
                  } else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    stepMinutes(e.shiftKey ? -15 : -1);
                  } else if (e.key === "Enter") {
                    e.preventDefault();
                    commitTime(draft, true);
                  }
                }}
                className={cn(
                  "h-9 min-w-0 flex-1 rounded-[12px] border bg-white/[0.05] px-2.5 text-center text-[16px] font-semibold tabular-nums text-ink outline-none transition-colors placeholder:text-faint/45",
                  shakeSeq > 0 ? "border-[#FF453A]/70 ring-2 ring-[#FF453A]/20" : "border-white/[0.1] focus:border-gold/55",
                )}
              />
              <button
                type="button"
                aria-label="Add 1 minute"
                onClick={() => stepMinutes(1)}
                className="grid h-9 w-9 shrink-0 place-items-center rounded-[12px] border border-white/[0.08] bg-white/[0.04] text-[16px] font-medium text-muted transition-all hover:bg-white/[0.09] hover:text-ink active:scale-95"
              >
                +
              </button>
            </motion.div>

            <TimeWheel
              hhmm={draft || value}
              onChange={(nextHhMm) => {
                setDraft(nextHhMm);
                if (!validateTime || validateTime(nextHhMm)) {
                  onChange(nextHhMm);
                } else {
                  haptic.error();
                  setShakeSeq((n) => n + 1);
                }
              }}
            />

            <div className="mt-2 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const now = currentNyTimeHHMM();
                  commitTime(now, false);
                }}
                className="inline-flex h-8 items-center rounded-full border border-white/[0.09] bg-white/[0.045] px-3 text-[12px] font-semibold text-ink transition-all hover:bg-white/[0.09] active:scale-95"
              >
                Now
              </button>
              <button
                type="button"
                onClick={() => commitTime(draft, false)}
                className="inline-flex h-8 items-center rounded-full bg-gold-strong px-3.5 text-[12px] font-semibold text-on-gold transition-all hover:brightness-105 active:scale-95"
              >
                Done
              </button>
            </div>
          </motion.div>
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}

/** Liquid Glass Execution Ticket Card — colored system-hue icon tile, colored focus glow, live-formatted tabular-nums input, integrated time popover chip. */
export function TicketCard({
  id,
  title,
  tile,
  hue,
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
  tradingDateLabel,
  validateTime,
  onEnterNext,
  onTimeEnterNext,
}: {
  id: string;
  title: string;
  tile?: string;
  hue?: GlassHueId;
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
  tradingDateLabel?: string;
  validateTime?: (hhmm: string) => boolean;
  onEnterNext?: () => void;
  onTimeEnterNext?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const hasPrice = price.trim().length > 0;
  const focusCls = hue
    ? GLASS_HUES[hue].focusWithin
    : "focus-within:border-gold/55 focus-within:ring-4 focus-within:ring-gold/10";
  const displayValue = formatThousandsLive(price);

  const handlePriceChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawInput = e.target.value;
    const caret = e.target.selectionStart ?? rawInput.length;
    const nonCommaBefore = rawInput.slice(0, caret).replace(/,/g, "").length;
    const stripped = rawInput.replace(/,/g, "");
    onPrice(stripped);
    const nextFormatted = formatThousandsLive(stripped);
    const nextCaret = mapCaretAfterCommas(nextFormatted, nonCommaBefore);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el && document.activeElement === el) {
        el.setSelectionRange(nextCaret, nextCaret);
      }
    });
  };

  return (
    <div
      className={cn(
        "relative flex flex-col overflow-hidden rounded-[22px] border backdrop-blur-xl backdrop-saturate-150 transition-all duration-200 hover:border-white/[0.14]",
        "bg-raised/90 shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_10px_28px_-18px_rgb(0_0_0/0.2)] dark:bg-white/[0.04] dark:shadow-[inset_0_1px_0_rgb(255_255_255/0.07),0_14px_34px_-22px_rgb(0_0_0/0.65)]",
        focusCls,
        invalid ? "border-[#FF453A]/60" : "border-line/85 dark:border-white/[0.08]",
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/50 to-transparent dark:via-white/[0.11]" aria-hidden />
      <div onClick={() => inputRef.current?.focus()} className="cursor-text px-4 pb-3.5 pt-3.5">
        <div className="flex items-center gap-2.5">
          <IconTile tile={tile} hue={hue} active={hasPrice} className="h-8 w-8 rounded-[10px]">{glyph}</IconTile>
          <label htmlFor={id} className="text-[13px] font-medium tracking-[-0.01em] text-muted">
            {title}
          </label>
        </div>
        <input
          ref={inputRef}
          id={id}
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          value={displayValue}
          onFocus={(e) => e.currentTarget.select()}
          onChange={handlePriceChange}
          onKeyDown={(e) => {
            if (e.key === "Enter" && onEnterNext) {
              e.preventDefault();
              onEnterNext();
            }
          }}
          onBlur={onBlur}
          placeholder={placeholder}
          aria-invalid={invalid || undefined}
          className={cn(
            "mt-3 w-full min-w-0 border-0 bg-transparent p-0 text-[24px] font-semibold tracking-[-0.025em] tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-faint/40 sm:text-[28px]",
            invalid ? "text-[#FF453A]" : "text-ink",
          )}
        />
        {foot !== undefined && <p className="mt-1.5 min-h-4 text-[12px] leading-4 text-faint">{foot}</p>}
      </div>
      {onTime && timeId && (
        <div className="mt-auto border-t border-line-soft/80 bg-ink/[0.015] dark:border-white/[0.06] dark:bg-white/[0.02]">
          <TimeField
            id={timeId}
            label={title}
            value={time ?? ""}
            onChange={onTime}
            hue={hue}
            tradingDateLabel={tradingDateLabel}
            validateTime={validateTime}
            onEnterNext={onTimeEnterNext}
          />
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
          <p className="truncate text-[13px] font-medium uppercase tracking-[0.06em] text-faint sm:text-[10.5px] sm:tracking-[0.08em]">{x.k}</p>
          <p className={cn("mt-0.5 text-[14px] font-semibold tabular-nums sm:text-[15px]", x.tone === "profit" ? "text-profit" : x.tone === "loss" ? "text-loss" : "text-ink")}>
            {x.v}
          </p>
        </div>
      ))}
    </div>
  );
}

