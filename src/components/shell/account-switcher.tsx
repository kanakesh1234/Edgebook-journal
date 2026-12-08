"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useApp } from "@/lib/store";
import { formatMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { firmMetaById } from "@/lib/prop-presets";
import {
  buildAccountEvaluation,
  sortAccountsByProximity,
  type AccountEvaluation,
} from "@/lib/prop-rules";
import { cn } from "@/lib/utils";
import {
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/ui/icons";

type FilterTab = "all" | "funded" | "eval" | "archived";

const SPRING = { type: "spring", stiffness: 460, damping: 36 } as const;

interface PopoverCoords {
  direction: "up" | "down";
  left?: number;
  right?: number;
  top?: number;
  bottom?: number;
  width: number;
  maxHeight: number;
  transformOrigin: string;
}

function dotTone(ev: AccountEvaluation | null): string {
  if (!ev) return "bg-muted";
  if (ev.health === "breached") return "bg-loss";
  if (ev.health === "at_risk" || ev.health === "paused" || ev.health === "consistency_blocked") {
    return "bg-gold";
  }
  return "bg-profit";
}

function headroomLabel(ev: AccountEvaluation, currency: Parameters<typeof formatMoney>[1]): string {
  if (ev.accountStatus === "archived") return "Archived";
  if (ev.accountStatus === "passed") return "Passed";
  if (ev.health === "breached") return "Breached";
  if (!Number.isFinite(ev.roomToFail)) {
    return formatMoney(ev.currentBalance, currency, { compact: true });
  }
  const val = formatMoney(Math.floor(ev.roomToFail), currency, { decimals: 0 });
  return ev.drawdown.isEstimate ? `≤ ${val} est.` : `${val} left`;
}

function triggerProgress(ev: AccountEvaluation | null): { pct: number; tone: string } {
  if (!ev) return { pct: 0, tone: "bg-gold" };
  if (ev.health === "breached") return { pct: 100, tone: "bg-loss" };
  if (ev.accountKind === "evaluation" && ev.profitTargetAmount && ev.profitTargetAmount > 0) {
    return {
      pct: ev.targetProgressPct,
      tone: ev.drawdown.budgetUsed >= 0.8 ? "bg-gold" : "bg-gradient-to-r from-profit to-gold",
    };
  }
  const maxDD = ev.challenge.maxDrawdown ?? 0;
  if (maxDD > 0) {
    const roomPct = Math.round(Math.max(0, Math.min(100, (ev.roomToFail / maxDD) * 100)));
    return {
      pct: roomPct,
      tone: ev.drawdown.budgetUsed >= 0.8 ? "bg-gold" : "bg-profit",
    };
  }
  return { pct: 0, tone: "bg-gold" };
}

function computePopoverCoords(
  rect: DOMRect,
  asideRight: number | null,
  variant: "sidebar" | "rail" | "mobile-pill" | "dock-pill" | "menu",
  isIconOnly: boolean,
): PopoverCoords {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const edgePad = 12;

  // Top bar / floating dock pills open downwards safely within viewport
  if (variant === "mobile-pill" || variant === "dock-pill") {
    const width = Math.min(328, vw - edgePad * 2);
    const right = Math.max(edgePad, vw - rect.right);
    const top = rect.bottom + 10;
    return {
      direction: "down",
      right,
      top,
      width,
      maxHeight: Math.max(200, vh - top - edgePad),
      transformOrigin: "top right",
    };
  }

  // Collapsed sidebar / tablet rail (narrow or icon-only): expand UPWARDS beside rail to avoid covering icons
  if (isIconOnly || (variant === "rail" && vw < 1280)) {
    const anchorRight = asideRight ?? rect.right;
    const width = Math.min(312, vw - anchorRight - edgePad * 2);
    const left = Math.min(anchorRight + 10, vw - width - edgePad);
    const bottom = Math.max(edgePad, vh - rect.bottom);
    return {
      direction: "up",
      left: Math.max(edgePad, left),
      bottom,
      width: Math.max(240, width),
      maxHeight: Math.max(200, vh - bottom - edgePad),
      transformOrigin: "bottom left",
    };
  }

  // Expanded desktop sidebar: sits above Settings/Theme footer, strictly EXPANDS UPWARDS above trigger
  if (variant === "sidebar") {
    const width = Math.min(316, Math.max(rect.width, 296), vw - edgePad * 2);
    const spaceAbove = rect.top - edgePad;
    const bottom = Math.max(edgePad, vh - rect.top + 8);
    // Keep trigger's left edge aligned while ensuring zero right overflow
    const left = Math.min(rect.left, vw - width - edgePad);
    return {
      direction: "up",
      left: Math.max(edgePad, left),
      bottom,
      width,
      maxHeight: Math.max(200, spaceAbove - 8),
      transformOrigin: "bottom left",
    };
  }

  // Mobile MenuSheet row: prefer upwards when space permits, auto-flip down if near top of sheet
  const spaceAbove = rect.top - edgePad;
  const spaceBelow = vh - rect.bottom - edgePad;
  const width = Math.min(Math.max(rect.width, 280), vw - edgePad * 2);
  const left = Math.max(edgePad, Math.min(rect.left, vw - width - edgePad));

  if (spaceAbove >= 260 || spaceAbove >= spaceBelow) {
    return {
      direction: "up",
      left,
      bottom: Math.max(edgePad, vh - rect.top + 8),
      width,
      maxHeight: Math.max(190, spaceAbove - 8),
      transformOrigin: "bottom center",
    };
  }

  return {
    direction: "down",
    left,
    top: rect.bottom + 8,
    width,
    maxHeight: Math.max(190, spaceBelow - 8),
    transformOrigin: "top center",
  };
}

// Shared single-entry memo cache so the 3 mounted switcher instances (sidebar, rail, mobile bar)
// do not recompute prop-rule evaluations 3x on every trade or settings update.
let _evalCacheKey: {
  challenges: unknown;
  entries: unknown;
  feeLedger: unknown;
} | null = null;
let _evalCacheVal: AccountEvaluation[] = [];

function getMemoizedEvaluations(
  challenges: Parameters<typeof buildAccountEvaluation>[0][],
  entries: Parameters<typeof buildAccountEvaluation>[1],
  feeLedger: Parameters<typeof buildAccountEvaluation>[2],
): AccountEvaluation[] {
  if (
    _evalCacheKey &&
    _evalCacheKey.challenges === challenges &&
    _evalCacheKey.entries === entries &&
    _evalCacheKey.feeLedger === feeLedger
  ) {
    return _evalCacheVal;
  }
  const next = sortAccountsByProximity(
    challenges.map((c) => buildAccountEvaluation(c, entries, feeLedger)),
  );
  _evalCacheKey = { challenges, entries, feeLedger };
  _evalCacheVal = next;
  return next;
}

export function AccountSwitcher({
  variant,
  collapsed = false,
  expanded = false,
  onNavigate,
}: {
  variant: "sidebar" | "rail" | "mobile-pill" | "dock-pill" | "menu";
  collapsed?: boolean;
  expanded?: boolean;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const challenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);
  const feeLedger = useMemo(() => settings.feeLedger ?? [], [settings.feeLedger]);
  const primaryId = settings.primaryChallengeId ?? null;

  const evaluations = useMemo(
    () => getMemoizedEvaluations(challenges, entries, feeLedger),
    [challenges, entries, feeLedger],
  );

  const activeEval = useMemo(
    () => (primaryId ? evaluations.find((e) => e.challenge.id === primaryId) ?? null : null),
    [evaluations, primaryId],
  );

  const [mounted, setMounted] = useState(false);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<FilterTab>("all");
  const [query, setQuery] = useState("");
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => setMounted(true), []);

  const isCompactRail = variant === "rail" && !expanded;
  const isCollapsedSidebar = variant === "sidebar" && collapsed;
  const isIconOnly = isCompactRail || isCollapsedSidebar;

  const updateCoords = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const asideRect = el.closest("aside")?.getBoundingClientRect() ?? null;
    setCoords(
      computePopoverCoords(el.getBoundingClientRect(), asideRect?.right ?? null, variant, isIconOnly),
    );
  }, [variant, isIconOnly]);

  useLayoutEffect(() => {
    if (!open) return;
    updateCoords();
  }, [open, updateCoords, collapsed, expanded]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => updateCoords();
    window.addEventListener("resize", onResizeOrScroll);
    window.addEventListener("scroll", onResizeOrScroll, true);
    return () => {
      window.removeEventListener("resize", onResizeOrScroll);
      window.removeEventListener("scroll", onResizeOrScroll, true);
    };
  }, [open, updateCoords]);

  const counts = useMemo(() => {
    const active = evaluations.filter(
      (e) => e.accountStatus !== "archived" && e.accountStatus !== "passed",
    );
    return {
      all: active.length,
      funded: active.filter((e) => e.accountKind === "funded").length,
      eval: active.filter((e) => e.accountKind === "evaluation").length,
      archived: evaluations.filter(
        (e) => e.accountStatus === "archived" || e.accountStatus === "passed",
      ).length,
    };
  }, [evaluations]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return evaluations.filter((ev) => {
      const inactive = ev.accountStatus === "archived" || ev.accountStatus === "passed";
      if (tab === "archived" && !inactive) return false;
      if (tab === "all" && inactive) return false;
      if (tab === "funded" && (inactive || ev.accountKind !== "funded")) return false;
      if (tab === "eval" && (inactive || ev.accountKind !== "evaluation")) return false;
      if (!q) return true;
      const hay = [
        ev.challenge.name,
        ev.challenge.firmName,
        ev.challenge.planName,
        ev.challenge.accountNumber,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    });
  }, [evaluations, tab, query]);

  // Global "/" shortcut (only in primary desktop/tablet instances, and yields if a page search input claims "/")
  useEffect(() => {
    if (variant !== "sidebar" && variant !== "rail" && variant !== "dock-pill") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) {
        return;
      }
      queueMicrotask(() => {
        if (e.defaultPrevented) return;
        if (!triggerRef.current || triggerRef.current.offsetParent === null) return;
        e.preventDefault();
        setOpen((v) => !v);
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [variant]);

  // Focus search when opened, handle Escape & outside click across portal boundary
  useEffect(() => {
    if (!open) {
      setQuery("");
      return;
    }
    const id = window.setTimeout(() => searchRef.current?.focus(), 40);
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  const selectAccount = async (id: string | null) => {
    haptic.selection();
    setOpen(false);
    onNavigate?.();
    await useApp.getState().setPrimaryChallenge(id);
  };

  const goLabAccounts = (createNew = false) => {
    haptic.selection();
    setOpen(false);
    onNavigate?.();
    router.push(createNew ? "/lab#accounts-new" : "/lab#accounts");
  };

  // Keyboard Up/Down navigation across account rows
  const onPopoverKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Home" && e.key !== "End") {
      return;
    }
    const listButtons = Array.from(
      popoverRef.current?.querySelectorAll<HTMLButtonElement>("[data-switcher-option='true']") ?? [],
    );
    if (listButtons.length === 0) return;

    const currentIdx = listButtons.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    if (e.key === "Home") {
      listButtons[0].focus();
      return;
    }
    if (e.key === "End") {
      listButtons[listButtons.length - 1].focus();
      return;
    }
    if (e.key === "ArrowDown") {
      const next = currentIdx < 0 ? 0 : (currentIdx + 1) % listButtons.length;
      listButtons[next].focus();
    } else {
      const prev = currentIdx <= 0 ? listButtons.length - 1 : currentIdx - 1;
      listButtons[prev].focus();
    }
  };

  const prog = triggerProgress(activeEval);
  const label = activeEval ? activeEval.challenge.name : "All accounts";
  const sub = activeEval
    ? headroomLabel(activeEval, settings.currency)
    : `${counts.all} active`;

  const enterOffsetY = coords?.direction === "down" ? -8 : 8;
  const listMaxHeight = coords ? Math.max(120, coords.maxHeight - 134) : 260;

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative",
        variant === "sidebar" && (collapsed ? "px-2" : "px-4"),
        variant === "rail" && (expanded ? "w-full px-1" : "flex justify-center"),
      )}
    >
      {/* ---------------- Trigger ---------------- */}
      {isIconOnly ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          title={`${label} · ${sub} (Press / to switch)`}
          className={cn(
            "relative mx-auto grid h-11 w-11 place-items-center rounded-xl border transition-all duration-200 active:scale-95",
            open
              ? "border-gold/50 bg-raised text-ink shadow-sm"
              : "border-line bg-raised/70 text-ink hover:border-line-strong hover:bg-raised",
          )}
        >
          <span className={cn("h-2.5 w-2.5 rounded-full ring-4 ring-surface/80", dotTone(activeEval))} />
        </button>
      ) : variant === "mobile-pill" || variant === "dock-pill" ? (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label={`Switch account: ${label}`}
          className={cn(
            "flex items-center gap-1.5 rounded-full border text-left transition-all duration-200 active:scale-95",
            variant === "dock-pill"
              ? "h-8 max-w-[176px] px-3"
              : "h-9 max-w-[148px] px-2.5",
            open
              ? "border-gold/50 bg-raised text-ink"
              : "border-line bg-surface/85 text-ink hover:border-line-strong hover:bg-raised",
          )}
        >
          <span className={cn("h-2 w-2 shrink-0 rounded-full", dotTone(activeEval))} />
          <span className="truncate text-[12px] font-medium tracking-[-0.01em]">{label}</span>
          <ChevronDownIcon className={cn("h-3 w-3 shrink-0 text-faint transition-transform duration-200", open && "rotate-180")} />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={cn(
            "group w-full rounded-[14px] border px-3 py-2.5 text-left transition-all duration-200 active:scale-[0.985]",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/55",
            open
              ? "border-gold/45 bg-raised shadow-panel"
              : activeEval?.health === "at_risk"
                ? "border-gold/35 bg-gold/[0.06] hover:border-gold/50"
                : activeEval?.health === "breached"
                  ? "border-loss/35 bg-loss/[0.06] hover:border-loss/50"
                  : "border-line bg-raised/70 hover:border-line-strong hover:bg-raised",
          )}
        >
          <div className="flex items-center gap-2">
            <span className={cn("h-2 w-2 shrink-0 rounded-full", dotTone(activeEval))} />
            <span className="min-w-0 flex-1 truncate text-[13px] font-semibold tracking-[-0.01em] text-ink">
              {label}
            </span>
            <ChevronDownIcon
              className={cn(
                "h-3.5 w-3.5 shrink-0 text-faint transition-transform duration-200 group-hover:text-muted",
                open ? "rotate-0 text-gold" : "rotate-180",
              )}
            />
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 text-[11.5px]">
            <span
              className={cn(
                "num truncate font-medium",
                activeEval?.health === "breached"
                  ? "text-loss"
                  : activeEval?.health === "at_risk"
                    ? "text-gold"
                    : "text-muted",
              )}
            >
              {sub}
            </span>
            {activeEval && (
              <span className="shrink-0 rounded-md border border-line-soft bg-surface/80 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                {activeEval.accountKind === "funded"
                  ? "Funded"
                  : activeEval.accountKind === "personal"
                    ? "Personal"
                    : "Eval"}
              </span>
            )}
          </div>

          {activeEval && (
            <div className="mt-2 h-[3px] w-full overflow-hidden rounded-full bg-canvas/80">
              <div
                className={cn("h-full rounded-full transition-all duration-500", prog.tone)}
                style={{ width: `${Math.max(4, prog.pct)}%` }}
              />
            </div>
          )}
        </button>
      )}

      {/* ---------------- Viewport-Safe Glass Portal Popover ---------------- */}
      {mounted &&
        open &&
        coords &&
        createPortal(
          <AnimatePresence>
              <motion.div
                ref={popoverRef}
                role="dialog"
                aria-modal="false"
                aria-label="Switch trading account"
                onKeyDown={onPopoverKeyDown}
                initial={{ opacity: 0, scale: 0.96, y: enterOffsetY }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: enterOffsetY * 0.6, transition: { duration: 0.12 } }}
                transition={SPRING}
                style={{
                  position: "fixed",
                  zIndex: 95,
                  left: coords.left,
                  right: coords.right,
                  top: coords.top,
                  bottom: coords.bottom,
                  width: coords.width,
                  maxHeight: coords.maxHeight,
                  transformOrigin: coords.transformOrigin,
                }}
                className={cn(
                  "flex flex-col overflow-hidden rounded-[20px] border border-line-strong bg-overlay/95 shadow-overlay backdrop-blur-2xl",
                  "dark:shadow-[0_24px_64px_-16px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(255_255_255/0.08)]",
                )}
              >
                {/* Search */}
                <div className="shrink-0 border-b border-line-soft p-2.5">
                  <div className="relative flex items-center">
                    <SearchIcon className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-faint" />
                    <input
                      ref={searchRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Switch account… (/)"
                      aria-label="Search accounts"
                      className="h-8 w-full rounded-[10px] border border-line bg-surface/80 pl-8 pr-7 text-[12.5px] text-ink placeholder:text-faint focus:border-gold/50 focus:outline-none"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery("")}
                        aria-label="Clear search"
                        className="absolute right-1.5 grid h-5 w-5 place-items-center rounded-md text-faint hover:text-ink"
                      >
                        <XIcon className="h-3 w-3" />
                      </button>
                    )}
                  </div>

                  {/* Filter pills */}
                  <div className="mt-2 flex items-center gap-1 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Account filters">
                    {(
                      [
                        { id: "all", label: "All", count: counts.all },
                        { id: "funded", label: "Funded", count: counts.funded },
                        { id: "eval", label: "Evals", count: counts.eval },
                        { id: "archived", label: "Archived", count: counts.archived },
                      ] as { id: FilterTab; label: string; count: number }[]
                    ).map((item) => {
                      const active = tab === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            haptic.selection();
                            setTab(item.id);
                          }}
                          className={cn(
                            "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors",
                            active
                              ? "bg-ink text-canvas"
                              : "bg-well text-muted hover:bg-well-hover hover:text-ink",
                          )}
                        >
                          <span>{item.label}</span>
                          <span className={cn("num text-[10px]", active ? "opacity-75" : "text-faint")}>
                            {item.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Accounts list */}
                <div
                  className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2"
                  style={{ maxHeight: listMaxHeight }}
                >
                  {/* All Accounts global scope row */}
                  <button
                    type="button"
                    data-switcher-option="true"
                    onClick={() => void selectAccount(null)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-[12px] px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/55",
                      primaryId === null
                        ? "bg-gold/[0.12] text-ink"
                        : "text-ink hover:bg-well",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full bg-muted" />
                        <span className="text-[13px] font-medium">All accounts</span>
                      </div>
                      <p className="mt-0.5 pl-4 text-[11px] text-faint">
                        Combined P&amp;L &amp; untagged trades
                      </p>
                    </div>
                    {primaryId === null && <CheckIcon className="h-3.5 w-3.5 shrink-0 text-gold" />}
                  </button>

                  {filtered.length === 0 ? (
                    <p className="px-3 py-5 text-center text-[12px] text-faint">
                      {challenges.length === 0 ? "No accounts yet." : "No accounts match this filter."}
                    </p>
                  ) : (
                    filtered.map((ev) => {
                      const selected = primaryId === ev.challenge.id;
                      const nearLimit =
                        ev.challenge.maxDrawdown &&
                        ev.challenge.maxDrawdown > 0 &&
                        ev.drawdown.budgetUsed >= 0.8;
                      const breached = ev.health === "breached";
                      const roomStr = headroomLabel(ev, settings.currency);
                      const firm = firmMetaById(ev.challenge.firmId);

                      return (
                        <button
                          key={ev.challenge.id}
                          type="button"
                          data-switcher-option="true"
                          onClick={() => void selectAccount(ev.challenge.id)}
                          className={cn(
                            "flex w-full items-center justify-between gap-2.5 rounded-[12px] border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/55",
                            selected
                              ? "border-gold/40 bg-gold/[0.12]"
                              : breached
                                ? "border-loss/25 bg-loss/[0.05] hover:border-loss/40"
                                : nearLimit
                                  ? "border-gold/30 bg-gold/[0.06] hover:border-gold/45"
                                  : "border-transparent hover:bg-well",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {firm ? (
                                <span
                                  className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-line bg-surface font-mono text-[9.5px] font-bold text-ink"
                                  style={{ borderColor: `${firm.accent}55` }}
                                >
                                  {firm.monogram}
                                </span>
                              ) : (
                                <span className={cn("h-2 w-2 shrink-0 rounded-full", dotTone(ev))} />
                              )}
                              <span className="truncate text-[13px] font-medium text-ink">
                                {ev.challenge.name}
                              </span>
                            </div>
                            <div className="mt-0.5 flex items-center gap-1.5 pl-7 text-[11px] text-faint">
                              <span className="truncate">
                                {ev.challenge.firmName ??
                                  (ev.accountKind === "funded"
                                    ? "Funded"
                                    : ev.accountKind === "personal"
                                      ? "Personal"
                                      : "Evaluation")}
                              </span>
                              {ev.challenge.accountNumber && (
                                <>
                                  <span>·</span>
                                  <span className="num">#{ev.challenge.accountNumber}</span>
                                </>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            <span
                              className={cn(
                                "num text-[11.5px] font-semibold",
                                breached
                                  ? "text-loss"
                                  : nearLimit
                                    ? "text-gold"
                                    : "text-muted",
                              )}
                            >
                              {roomStr}
                            </span>
                            {selected && <CheckIcon className="h-3.5 w-3.5 text-gold" />}
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>

                {/* Footer actions */}
                <div className="flex shrink-0 items-center justify-between gap-2 border-t border-line-soft bg-surface/65 px-2.5 py-2">
                  <Link
                    href="/lab#accounts"
                    onClick={() => {
                      setOpen(false);
                      onNavigate?.();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium text-muted transition-colors hover:bg-well hover:text-ink"
                  >
                    <span>Manage all accounts</span>
                    <ArrowRightIcon className="h-3 w-3" />
                  </Link>
                  <button
                    type="button"
                    onClick={() => goLabAccounts(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-gold-strong px-2.5 py-1 text-[11.5px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover active:scale-95"
                  >
                    <PlusIcon className="h-3 w-3" />
                    <span>New</span>
                  </button>
                </div>
              </motion.div>
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
