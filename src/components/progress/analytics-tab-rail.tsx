"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { type ProgressTabId } from "@/components/progress/insight-banner";

export type AnalyticsGroupId =
  | "overview"
  | "math-edge"
  | "mindset"
  | "strategies"
  | "prop";

export interface AnalyticsSubTab {
  id: ProgressTabId;
  label: string;
  icon:
    | "score"
    | "stats"
    | "prob"
    | "risk"
    | "decisions"
    | "flow"
    | "context"
    | "patterns"
    | "discipline"
    | "strategies"
    | "whatif"
    | "practice"
    | "insights"
    | "roi"
    | "edge";
}

export interface AnalyticsGroup {
  id: AnalyticsGroupId;
  label: string;
  defaultTab: ProgressTabId;
  children?: AnalyticsSubTab[];
}

export const ANALYTICS_GROUPS: AnalyticsGroup[] = [
  {
    id: "overview",
    label: "Overview",
    defaultTab: "overview",
  },
  {
    id: "math-edge",
    label: "Math Edge",
    defaultTab: "math-edge",
    children: [
      { id: "math-edge", label: "Score", icon: "score" },
      { id: "math-risk", label: "Risk", icon: "risk" },
      { id: "execution", label: "Order Flow", icon: "flow" },
      { id: "context", label: "Context", icon: "context" },
    ],
  },
  {
    id: "mindset",
    label: "Mindset",
    defaultTab: "behaviour",
    children: [
      { id: "behaviour", label: "Patterns", icon: "patterns" },
      { id: "discipline", label: "Discipline", icon: "discipline" },
    ],
  },
  {
    id: "strategies",
    label: "Strategies",
    defaultTab: "strategies",
    children: [
      { id: "strategies", label: "Strategies", icon: "strategies" },
      { id: "what-if", label: "What if", icon: "whatif" },
      { id: "practice", label: "Practise", icon: "practice" },
    ],
  },
  {
    id: "prop",
    label: "Prop",
    defaultTab: "prop",
    children: [
      { id: "prop", label: "Insights", icon: "insights" },
      { id: "prop-roi", label: "ROI", icon: "roi" },
      { id: "prop-edge", label: "Firm Edge", icon: "edge" },
    ],
  },
];

export const ALL_PROGRESS_TAB_IDS: ProgressTabId[] = [
  "overview",
  "math-edge",
  "math-statistics",
  "math-probability",
  "math-risk",
  "math-decisions",
  "execution",
  "context",
  "behaviour",
  "what-if",
  "discipline",
  "prop",
  "prop-roi",
  "prop-edge",
  "strategies",
  "practice",
];

export function resolveGroupForTab(tab: ProgressTabId): AnalyticsGroup {
  for (const g of ANALYTICS_GROUPS) {
    if (g.defaultTab === tab) return g;
    if (g.children?.some((c) => c.id === tab)) return g;
  }
  return ANALYTICS_GROUPS[0];
}

function SubTabIcon({
  name,
  className,
}: {
  name: AnalyticsSubTab["icon"];
  className?: string;
}) {
  const cls = cn("h-[15px] w-[15px] shrink-0", className);
  switch (name) {
    case "score":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "stats":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M3 18c3 0 4.5-12 9-12s6 12 9 12" />
        </svg>
      );
    case "prob":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="4" y="4" width="7" height="7" rx="1.5" />
          <rect x="13" y="4" width="7" height="7" rx="1.5" />
          <rect x="4" y="13" width="7" height="7" rx="1.5" />
          <rect x="13" y="13" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "risk":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9 4-.9 7-4.4 7-9V6l-7-3Z" />
          <path d="M12 8v4" />
          <circle cx="12" cy="16" r="0.8" fill="currentColor" stroke="none" />
        </svg>
      );
    case "decisions":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <circle cx="12" cy="18" r="2.5" />
          <path d="M6 8.5v2a3.5 3.5 0 0 0 3.5 3.5H12v1.5" />
          <path d="M18 8.5v2a3.5 3.5 0 0 1-3.5 3.5H12" />
        </svg>
      );
    case "flow":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M3 12h4l3-7 4 14 3-7h4" />
        </svg>
      );
    case "context":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <polygon points="15.5 8.5 13.4 13.4 8.5 15.5 10.6 10.6 15.5 8.5" />
        </svg>
      );
    case "patterns":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M9.5 3a4.5 4.5 0 0 0-4.5 4.5c0 1.4.6 2.6 1.6 3.5A4 4 0 0 0 5 14.5 4.5 4.5 0 0 0 9.5 19H12V3H9.5Z" />
          <path d="M14.5 3A4.5 4.5 0 0 1 19 7.5c0 1.4-.6 2.6-1.6 3.5A4 4 0 0 1 19 14.5 4.5 4.5 0 0 1 14.5 19H12V3h2.5Z" />
        </svg>
      );
    case "discipline":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M12 3 5 6v6c0 4.6 3 8.1 7 9 4-.9 7-4.4 7-9V6l-7-3Z" />
          <path d="m9.2 12.2 2 2 3.8-4" />
        </svg>
      );
    case "strategies":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <rect x="3" y="4" width="7" height="7" rx="1.5" />
          <rect x="14" y="4" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "whatif":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="6" r="2.5" />
          <circle cx="12" cy="18" r="2.5" />
          <path d="M6 8.5v2a3.5 3.5 0 0 0 3.5 3.5H12v1.5" />
          <path d="M18 8.5v2a3.5 3.5 0 0 1-3.5 3.5H12" />
        </svg>
      );
    case "practice":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <circle cx="12" cy="12" r="8.5" />
          <circle cx="12" cy="12" r="4.5" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );
    case "insights":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="m12 3-1.8 5.4a2 2 0 0 1-1.3 1.3L3.5 11.5l5.4 1.8a2 2 0 0 1 1.3 1.3L12 20l1.8-5.4a2 2 0 0 1 1.3-1.3l5.4-1.8-5.4-1.8a2 2 0 0 1-1.3-1.3L12 3Z" />
        </svg>
      );
    case "roi":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M21 7 13 15l-4.5-4.5L3 16" />
          <path d="M15 7h6v6" />
        </svg>
      );
    case "edge":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={cls} aria-hidden="true">
          <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
          <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
          <path d="M4 21h16" />
          <path d="M10 14.5V17c0 .6-.5 1-1 1.2C7.8 18.8 7 20 7 21" />
          <path d="M14 14.5V17c0 .6.5 1 1 1.2 1.2.6 2 1.8 2 2.8" />
          <path d="M18 3H6v6a6 6 0 0 0 12 0V3Z" />
        </svg>
      );
  }
}

function ChevronTiny({ open }: { open: boolean }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn(
        "hidden h-[10px] w-[10px] shrink-0 opacity-65 transition-transform duration-200 sm:inline-block",
        open && "rotate-180 opacity-100",
      )}
      aria-hidden="true"
    >
      <path d="m3 4.5 3 3 3-3" />
    </svg>
  );
}

interface PopoverPos {
  left: number;
  top: number;
  arrowX: number;
}

const POPOVER_WIDTH = 192;

export function AnalyticsTabRail({
  activeTab,
  onSelectTab,
}: {
  activeTab: ProgressTabId;
  onSelectTab: (tab: ProgressTabId) => void;
}) {
  const reduce = useReducedMotion();
  const activeGroup = useMemo(() => resolveGroupForTab(activeTab), [activeTab]);

  // Remember the last-selected sub-tab for each multi-section group so clicking
  // the parent tab returns the user to where they were.
  const lastChildRef = useRef<Partial<Record<AnalyticsGroupId, ProgressTabId>>>({});
  useEffect(() => {
    if (activeGroup.children) {
      lastChildRef.current[activeGroup.id] = activeTab;
    }
  }, [activeGroup, activeTab]);

  const [openPopoverGroupId, setOpenPopoverGroupId] = useState<AnalyticsGroupId | null>(null);
  const [popoverPos, setPopoverPos] = useState<PopoverPos | null>(null);
  const [mounted, setMounted] = useState(false);

  const tabButtonRefs = useRef<Partial<Record<AnalyticsGroupId, HTMLButtonElement | null>>>({});
  const navRef = useRef<HTMLElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const closePopover = useCallback(() => {
    setOpenPopoverGroupId(null);
  }, []);

  const updatePopoverPosition = useCallback((groupId: AnalyticsGroupId) => {
    const btn = tabButtonRefs.current[groupId];
    if (!btn || typeof window === "undefined") return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const center = rect.left + rect.width / 2;
    const rawLeft = center - POPOVER_WIDTH / 2;
    const clampedLeft = Math.max(12, Math.min(vw - POPOVER_WIDTH - 12, rawLeft));
    const arrowX = Math.max(20, Math.min(POPOVER_WIDTH - 20, center - clampedLeft));
    setPopoverPos({
      left: clampedLeft,
      top: rect.bottom + 10,
      arrowX,
    });
  }, []);

  // Close click-opened popover on Escape, outside click, or scroll; re-anchor on resize
  useEffect(() => {
    if (!openPopoverGroupId) return;
    const onReposition = () => updatePopoverPosition(openPopoverGroupId);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        closePopover();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || navRef.current?.contains(target)) return;
      closePopover();
    };
    const onScroll = () => closePopover();
    window.addEventListener("resize", onReposition, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [openPopoverGroupId, updatePopoverPosition, closePopover]);

  const handleGroupClick = (group: AnalyticsGroup) => {
    if (group.children && group.children.length > 0) {
      if (activeGroup.id === group.id) {
        if (openPopoverGroupId === group.id) {
          closePopover();
        } else {
          updatePopoverPosition(group.id);
          setOpenPopoverGroupId(group.id);
        }
        return;
      }
      closePopover();
      const target = lastChildRef.current[group.id] ?? group.defaultTab;
      onSelectTab(target);
    } else {
      closePopover();
      onSelectTab(group.defaultTab);
    }
  };

  const handleSubTabSelect = (id: ProgressTabId) => {
    closePopover();
    onSelectTab(id);
  };

  const openPopoverGroup = useMemo(
    () =>
      openPopoverGroupId
        ? ANALYTICS_GROUPS.find((g) => g.id === openPopoverGroupId && g.children?.length) ?? null
        : null,
    [openPopoverGroupId],
  );

  const springFast = reduce
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 520, damping: 36, mass: 0.7 };

  const springPill = reduce
    ? { duration: 0 }
    : { type: "spring" as const, stiffness: 480, damping: 34 };

  return (
    <div
      className="ap-rise ap-rise-2 sticky top-[var(--topbar-h)] z-40 -mx-3 flex flex-col items-center gap-2.5 border-b border-line-soft/75 bg-canvas px-3 pb-3.5 pt-2.5 sm:-mx-4 sm:px-4"
      style={{
        boxShadow: "0 10px 24px -18px color-mix(in srgb, var(--canvas) 95%, transparent)",
      }}
    >
      {/* Primary 5-tab floating glass dock */}
      <nav
        ref={navRef}
        aria-label="Analytics sections"
        className="ap-dock ap-glass no-scrollbar !static !top-auto w-full justify-between sm:w-fit sm:justify-center"
      >
        {ANALYTICS_GROUPS.map((group) => {
          const isActive = activeGroup.id === group.id;
          const isPopoverOpen = openPopoverGroupId === group.id;
          const hasChildren = Boolean(group.children && group.children.length > 0);

          return (
            <button
              key={group.id}
              ref={(el) => {
                tabButtonRefs.current[group.id] = el;
              }}
              type="button"
              aria-current={isActive ? "page" : undefined}
              aria-haspopup={hasChildren ? "menu" : undefined}
              aria-expanded={hasChildren ? isPopoverOpen : undefined}
              onClick={() => handleGroupClick(group)}
              className={cn(
                "flex-1 sm:flex-none flex items-center justify-center gap-1 !px-2 sm:!px-4 transition-colors",
                isActive ? "text-on-gold font-semibold" : "text-muted hover:text-ink",
                "hover:!bg-transparent",
              )}
            >

              {/* Active champagne gold pill */}
              {isActive && (
                <motion.span
                  layoutId="progress-tab-pill"
                  transition={springPill}
                  className="ap-thumb"
                />
              )}

              <span className="relative z-10 inline-flex items-center gap-1">
                <span>{group.label}</span>
                {hasChildren && <ChevronTiny open={isPopoverOpen} />}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Inline segmented sub-rail for active multi-section group (always accessible on touch & desktop) */}
      <AnimatePresence initial={false} mode="wait">
        {activeGroup.children && activeGroup.children.length > 0 && (
          <motion.div
            key={activeGroup.id}
            initial={reduce ? false : { opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
            transition={springFast}
            role="tablist"
            aria-label={`${activeGroup.label} views`}
            className="no-scrollbar inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
            style={{
              background: "color-mix(in srgb, var(--surface) 88%, transparent)",
              backdropFilter: "saturate(1.6) blur(18px)",
              WebkitBackdropFilter: "saturate(1.6) blur(18px)",
              boxShadow:
                "0 0 0 0.5px var(--line-strong), inset 0 1px 0 var(--edge-top), 0 6px 20px -10px rgba(0,0,0,0.16)",
            }}
          >
            {activeGroup.children.map((child) => {
              const selected = activeTab === child.id;
              return (
                <button
                  key={child.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => handleSubTabSelect(child.id)}
                  className={cn(
                    "relative isolate inline-flex min-h-[40px] sm:min-h-[32px] items-center justify-center gap-1.5 rounded-full border border-transparent px-3.5 text-[13px] font-medium tracking-[-0.01em] whitespace-nowrap transition-all duration-200 hover:border-amber-600/80 hover:shadow-[0_0_12px_-1px_rgba(183,142,62,0.36)] dark:hover:border-gold/85 dark:hover:shadow-[0_0_14px_-1px_rgba(216,179,106,0.36)]",
                    selected ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {selected && (
                    <motion.span
                      layoutId="progress-subtab-pill"
                      transition={springPill}
                      className="pointer-events-none absolute inset-0 -z-10 rounded-full"
                      style={{
                        background: "var(--raised)",
                        boxShadow:
                          "0 0 0 0.5px var(--line-strong), inset 0 1px 0 var(--edge-top), 0 3px 10px -4px rgba(0,0,0,0.18)",
                      }}
                    />
                  )}
                  <SubTabIcon
                    name={child.icon}
                    className={cn(
                      "transition-colors duration-200",
                      selected ? "text-gold" : "text-faint",
                    )}
                  />
                  <span>{child.label}</span>
                </button>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Desktop liquid-glass hover/click popover (portaled to body so dock never clips it) */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {openPopoverGroup && openPopoverGroup.children && popoverPos && (
              <motion.div
                ref={popoverRef}
                key="analytics-click-popover"
                role="menu"
                aria-label={`${openPopoverGroup.label} sections`}
                initial={
                  reduce
                    ? { opacity: 0, left: popoverPos.left, top: popoverPos.top }
                    : { opacity: 0, y: -6, scale: 0.95, left: popoverPos.left, top: popoverPos.top }
                }
                animate={{
                  opacity: 1,
                  y: 0,
                  scale: 1,
                  left: popoverPos.left,
                  top: popoverPos.top,
                }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.96 }}
                transition={{
                  opacity: { duration: 0.14 },
                  scale: springFast,
                  y: springFast,
                  left: reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 },
                  top: { duration: 0.1 },
                }}
                style={{
                  position: "fixed",
                  width: POPOVER_WIDTH,
                  zIndex: 90,
                  transformOrigin: `${popoverPos.arrowX}px top`,
                  background: "var(--popover-bg)",
                  backdropFilter: "blur(26px) saturate(185%)",
                  WebkitBackdropFilter: "blur(26px) saturate(185%)",
                  boxShadow:
                    "var(--popover-shadow), 0 0 0 0.5px var(--line-strong), inset 0 1px 0 var(--edge-top)",
                }}
                className="rounded-2xl p-1.5"
              >
                {/* Subtle top glass pointer notch */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute -top-[5px] h-2.5 w-2.5 rotate-45 rounded-[2px]"
                  style={{
                    left: popoverPos.arrowX - 5,
                    background: "var(--popover-bg)",
                    borderTop: "0.5px solid var(--line-strong)",
                    borderLeft: "0.5px solid var(--line-strong)",
                  }}
                />

                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.div
                    key={openPopoverGroup.id}
                    initial={reduce ? false : { opacity: 0, x: 4 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, x: -4 }}
                    transition={{ duration: 0.14, ease: [0.32, 0.72, 0, 1] }}
                    className="relative flex flex-col gap-0.5"
                  >
                    {openPopoverGroup.children.map((item) => {
                      const isCurrent = activeTab === item.id;

                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="menuitem"
                          onClick={() => handleSubTabSelect(item.id)}
                          className={cn(
                            "relative isolate flex w-full items-center gap-2.5 rounded-xl border border-transparent px-3 py-2.5 text-left text-[13.5px] font-medium tracking-[-0.01em] transition-colors hover:border-gold active:scale-[0.98]",
                            isCurrent
                              ? "text-ink"
                              : "text-muted",
                          )}
                        >
                          {/* Soft gold tint behind currently active item */}
                          {isCurrent && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 -z-10 rounded-xl"
                              style={{
                                background:
                                  "color-mix(in srgb, var(--gold) 12%, transparent)",
                              }}
                            />
                          )}

                          <SubTabIcon
                            name={item.icon}
                            className={cn(
                              "transition-colors duration-150",
                              isCurrent ? "text-gold" : "text-faint",
                            )}
                          />
                          <span className="flex-1 truncate">{item.label}</span>
                          {isCurrent && (
                            <span
                              aria-hidden="true"
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold"
                              style={{
                                boxShadow: "0 0 8px color-mix(in srgb, var(--gold) 70%, transparent)",
                              }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </motion.div>
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
