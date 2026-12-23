"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import { MASKED_BALANCE, formatMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { firmMetaById } from "@/lib/prop-presets";
import {
  buildAccountEvaluation,
  sortAccountsByProximity,
  type AccountEvaluation,
} from "@/lib/prop-rules";
import { FirmLogo } from "@/components/lab/firm-logo";
import { cn } from "@/lib/utils";
import {
  CheckIcon,
  ChevronDownIcon,
  PlusIcon,
  SearchIcon,
  XIcon,
} from "@/components/ui/icons";

const POPOVER_SPRING = { type: "spring", stiffness: 420, damping: 36, mass: 0.75 } as const;
const HOVER_SPRING = { type: "spring", stiffness: 520, damping: 38, mass: 0.68 } as const;
const CHECK_SPRING = { type: "spring", stiffness: 560, damping: 32 } as const;
const APPLE_EASE = [0.32, 0.72, 0, 1] as const;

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

function statusDotClass(ev: AccountEvaluation | null): string {
  if (!ev) return "bg-muted";
  if (ev.accountStatus === "archived") return "bg-faint";
  if (ev.health === "breached") return "bg-loss";
  if (ev.health === "at_risk" || ev.health === "paused" || ev.health === "consistency_blocked") {
    return "bg-gold";
  }
  return "bg-profit";
}

function headroomLabel(
  ev: AccountEvaluation,
  currency: Parameters<typeof formatMoney>[1],
  masked = false,
): string {
  if (ev.accountStatus === "archived") return "Archived";
  if (ev.accountStatus === "passed") return "Passed";
  if (ev.health === "breached") return "Breached";
  if (masked) return `${MASKED_BALANCE} left`;
  if (!Number.isFinite(ev.roomToFail)) {
    return "";
  }
  const val = formatMoney(Math.floor(ev.roomToFail), currency, { decimals: 0 });
  return ev.drawdown.isEstimate ? `≤ ${val} est.` : `${val} left`;
}

function accountSubtitle(ev: AccountEvaluation): string | null {
  const parts: string[] = [];
  const nameLower = ev.challenge.name.toLowerCase();
  if (ev.challenge.firmName) {
    const firmLower = ev.challenge.firmName.toLowerCase();
    if (!nameLower.includes(firmLower)) {
      parts.push(ev.challenge.firmName);
    }
  }
  if (ev.challenge.accountNumber) {
    parts.push(`#${ev.challenge.accountNumber}`);
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

function accountKindShort(ev: AccountEvaluation): string {
  if (ev.accountKind === "funded") return "Funded";
  if (ev.accountKind === "personal") return "Personal";
  return "Eval";
}

function triggerProgress(ev: AccountEvaluation | null): { pct: number; tone: string } {
  if (!ev) return { pct: 0, tone: "bg-gold" };
  if (ev.health === "breached") return { pct: 100, tone: "bg-loss" };
  if (ev.accountKind === "evaluation" && ev.profitTargetAmount && ev.profitTargetAmount > 0) {
    return {
      pct: Math.max(0, Math.min(100, ev.targetProgressPct)),
      tone: ev.drawdown.budgetUsed >= 0.8 ? "bg-gold" : "bg-profit",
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

function AllAccountsGlyph({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.45}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-3.5 w-3.5", className)}
      aria-hidden
    >
      <rect x="2.25" y="2.25" width="4.75" height="4.75" rx="1.35" />
      <rect x="9" y="2.25" width="4.75" height="4.75" rx="1.35" />
      <rect x="2.25" y="9" width="4.75" height="4.75" rx="1.35" />
      <rect x="9" y="9" width="4.75" height="4.75" rx="1.35" />
    </svg>
  );
}

function SelectorChevrons({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.55}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("h-3.5 w-3.5", className)}
      aria-hidden
    >
      <path d="M5.25 6.25 8 3.5l2.75 2.75" />
      <path d="M5.25 9.75 8 12.5l2.75-2.75" />
    </svg>
  );
}

function AccountBadge({
  ev,
  size = "sm",
  showStatusDot = true,
  ringClass = "ring-overlay",
  className,
}: {
  ev: AccountEvaluation | null;
  size?: "xs" | "sm" | "md";
  showStatusDot?: boolean;
  ringClass?: string;
  className?: string;
}) {
  const firm = ev ? firmMetaById(ev.challenge.firmId) : undefined;
  const dim =
    size === "xs"
      ? "h-5 w-5 rounded-[6px]"
      : size === "md"
        ? "h-9 w-9 rounded-[10px]"
        : "h-[30px] w-[30px] rounded-[8px]";

  if (!ev) {
    return (
      <span
        className={cn(
          "relative grid shrink-0 place-items-center bg-ink/[0.045] text-muted ring-1 ring-inset ring-line/85 dark:bg-white/[0.06] dark:ring-white/[0.09]",
          dim,
          className,
        )}
      >
        <AllAccountsGlyph className={size === "xs" ? "h-3 w-3" : size === "md" ? "h-4 w-4" : "h-3.5 w-3.5"} />
      </span>
    );
  }

  return (
    <span className={cn("relative inline-flex shrink-0", className)}>
      {firm ? (
        <FirmLogo
          firm={firm}
          size={size === "xs" ? "xs" : size === "md" ? "md" : "sm"}
          eager
          className={cn(
            "ring-1 ring-inset ring-black/10 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] dark:ring-white/12",
            size === "sm" && "h-[30px] w-[30px] rounded-[8px]",
            size === "md" && "h-9 w-9 rounded-[10px]",
          )}
        />
      ) : (
        <span
          className={cn(
            "grid place-items-center bg-ink/[0.045] font-mono text-[10px] font-semibold tracking-tight text-muted ring-1 ring-inset ring-line/85 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] dark:bg-white/[0.06] dark:ring-white/[0.09]",
            dim,
          )}
        >
          {ev.challenge.name.slice(0, 2).toUpperCase()}
        </span>
      )}
      {showStatusDot && (
        <span
          className={cn(
            "absolute -bottom-[1.5px] -right-[1.5px] rounded-full ring-[1.5px]",
            ringClass,
            size === "xs" ? "h-[5.5px] w-[5.5px]" : "h-[7px] w-[7px]",
            statusDotClass(ev),
          )}
        />
      )}
    </span>
  );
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

  if (variant === "mobile-pill" || variant === "dock-pill") {
    const width = Math.min(344, vw - edgePad * 2);
    const right = Math.max(edgePad, vw - rect.right);
    const top = rect.bottom + 8;
    return {
      direction: "down",
      right,
      top,
      width,
      maxHeight: Math.max(220, vh - top - edgePad),
      transformOrigin: "top right",
    };
  }

  if (isIconOnly || (variant === "rail" && vw < 1280)) {
    const anchorRight = asideRight ?? rect.right;
    const width = Math.min(352, vw - anchorRight - edgePad * 2);
    const left = Math.min(anchorRight + 10, vw - width - edgePad);
    const bottom = Math.max(edgePad, vh - rect.bottom);
    return {
      direction: "up",
      left: Math.max(edgePad, left),
      bottom,
      width: Math.max(272, width),
      maxHeight: Math.max(220, vh - bottom - edgePad),
      transformOrigin: "bottom left",
    };
  }

  if (variant === "sidebar") {
    const width = Math.min(352, Math.max(rect.width + 116, 344), vw - edgePad * 2);
    const spaceAbove = rect.top - edgePad;
    const bottom = Math.max(edgePad, vh - rect.top + 8);
    const left = Math.min(rect.left, vw - width - edgePad);
    return {
      direction: "up",
      left: Math.max(edgePad, left),
      bottom,
      width,
      maxHeight: Math.max(220, spaceAbove - 8),
      transformOrigin: "bottom left",
    };
  }

  const spaceAbove = rect.top - edgePad;
  const spaceBelow = vh - rect.bottom - edgePad;
  const width = Math.min(Math.max(rect.width, 300), vw - edgePad * 2);
  const left = Math.max(edgePad, Math.min(rect.left, vw - width - edgePad));

  if (spaceAbove >= 260 || spaceAbove >= spaceBelow) {
    return {
      direction: "up",
      left,
      bottom: Math.max(edgePad, vh - rect.top + 8),
      width,
      maxHeight: Math.max(200, spaceAbove - 8),
      transformOrigin: "bottom center",
    };
  }

  return {
    direction: "down",
    left,
    top: rect.bottom + 8,
    width,
    maxHeight: Math.max(200, spaceBelow - 8),
    transformOrigin: "top center",
  };
}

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
  const reduce = useReducedMotion();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const hideBalances = useUi((s) => s.hideBalances);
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
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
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

  const { activeCount, activeSections, archivedAccounts, hasMatches } = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matchesQuery = (ev: AccountEvaluation) => {
      if (!q) return true;
      const hay = [
        ev.challenge.name,
        ev.challenge.firmName,
        ev.challenge.planName,
        ev.challenge.accountNumber,
        ev.accountKind,
        ev.accountStatus,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    };

    const allActive = evaluations.filter(
      (e) => e.accountStatus !== "archived" && e.accountStatus !== "passed",
    );
    const matchingActive = allActive.filter(matchesQuery);
    const matchingArchived = evaluations
      .filter((e) => e.accountStatus === "archived" || e.accountStatus === "passed")
      .filter(matchesQuery);

    const funded = matchingActive.filter((e) => e.accountKind === "funded");
    const evals = matchingActive.filter((e) => e.accountKind === "evaluation");
    const personal = matchingActive.filter((e) => e.accountKind === "personal");

    const sections: { id: string; label: string; items: AccountEvaluation[] }[] = [];
    if (funded.length > 0) sections.push({ id: "funded", label: "Funded", items: funded });
    if (evals.length > 0) sections.push({ id: "eval", label: "Evaluations", items: evals });
    if (personal.length > 0) sections.push({ id: "personal", label: "Personal", items: personal });

    return {
      activeCount: allActive.length,
      activeSections: sections,
      archivedAccounts: matchingArchived,
      hasMatches: matchingActive.length > 0 || matchingArchived.length > 0,
    };
  }, [evaluations, query]);

  // Global "/" shortcut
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

  // Open/close lifecycle: auto-expand archived only if active account is archived/passed
  useEffect(() => {
    if (!open) {
      setQuery("");
      setHoveredKey(null);
      setSearchFocused(false);
      return;
    }
    const isSelectedArchived =
      activeEval?.accountStatus === "archived" || activeEval?.accountStatus === "passed";
    setShowArchived(Boolean(isSelectedArchived));

    const id = window.setTimeout(() => searchRef.current?.focus(), 45);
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
  }, [open, activeEval]);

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
    const targetHash = createNew ? "#accounts-new" : "#accounts";
    if (window.location.pathname === "/lab") {
      window.location.hash = targetHash;
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    } else {
      router.push(`/lab${targetHash}`);
    }
  };

  const onPopoverKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" && document.activeElement === searchRef.current) {
      const firstOption = popoverRef.current?.querySelector<HTMLButtonElement>(
        "[data-switcher-option='true']",
      );
      if (firstOption) {
        e.preventDefault();
        firstOption.click();
      }
      return;
    }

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
    } else if (currentIdx === 0) {
      searchRef.current?.focus();
    } else {
      const prev = currentIdx < 0 ? listButtons.length - 1 : currentIdx - 1;
      listButtons[prev].focus();
    }
  };

  const renderAccountRow = (ev: AccountEvaluation, muted = false) => {
    const selected = primaryId === ev.challenge.id;
    const hovered = hoveredKey === ev.challenge.id;
    const nearLimit =
      ev.challenge.maxDrawdown &&
      ev.challenge.maxDrawdown > 0 &&
      ev.drawdown.budgetUsed >= 0.8;
    const breached = ev.health === "breached";
    const rawRoomStr = headroomLabel(ev, settings.currency, hideBalances);
    const roomStr = muted && ev.accountStatus === "archived" ? "" : rawRoomStr;
    const balanceStr = hideBalances
      ? MASKED_BALANCE
      : formatMoney(ev.currentBalance, settings.currency, { decimals: 2 });
    const subtitle = accountSubtitle(ev);

    return (
      <button
        key={ev.challenge.id}
        type="button"
        data-switcher-option="true"
        onMouseEnter={() => setHoveredKey(ev.challenge.id)}
        onFocus={() => setHoveredKey(ev.challenge.id)}
        onClick={() => void selectAccount(ev.challenge.id)}
        className={cn(
          "group/row relative isolate flex w-full items-center justify-between gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-[background-color,opacity,transform] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45",
          selected &&
            "bg-ink/[0.055] ring-1 ring-inset ring-line-strong/55 dark:bg-white/[0.075] dark:ring-white/[0.1]",
          muted && !selected && "opacity-70 hover:opacity-100",
        )}
      >
        {hovered && !selected && (
          <motion.span
            layoutId="account-switcher-hover"
            transition={reduce ? { duration: 0 } : HOVER_SPRING}
            className="pointer-events-none absolute inset-0 -z-10 rounded-[11px] bg-ink/[0.04] dark:bg-white/[0.05]"
          />
        )}

        <div className="flex min-w-0 flex-1 items-center gap-2.5 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:translate-x-[1.5px]">
          <AccountBadge
            ev={ev}
            size="sm"
            showStatusDot={!muted}
            ringClass={selected ? "ring-overlay" : "ring-overlay"}
            className="transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:scale-[1.06]"
          />
          <div className="min-w-0 flex-1">
            <div
              className={cn(
                "truncate text-[13px] leading-[1.25] tracking-[-0.014em] text-ink",
                selected ? "font-semibold" : "font-medium",
              )}
            >
              {ev.challenge.name}
            </div>
            {subtitle && (
              <div className="mt-[2px] truncate text-[11px] leading-[1.2] text-faint">
                {subtitle}
              </div>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right">
            <div className="num text-[12.5px] font-medium leading-[1.25] tracking-[-0.012em] text-ink">
              {balanceStr}
            </div>
            {roomStr && (
              <div
                className={cn(
                  "num mt-[2px] text-[10.5px] font-normal leading-[1.2]",
                  breached
                    ? "text-loss"
                    : nearLimit
                      ? "text-gold"
                      : muted
                        ? "text-faint"
                        : "text-muted/85",
                )}
              >
                {roomStr}
              </div>
            )}
          </div>
          <span className="flex w-3.5 shrink-0 items-center justify-end">
            {selected && (
              <motion.span
                initial={reduce ? false : { scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={CHECK_SPRING}
                className="text-gold"
              >
                <CheckIcon className="h-3.5 w-3.5" />
              </motion.span>
            )}
          </span>
        </div>
      </button>
    );
  };

  const prog = triggerProgress(activeEval);
  const label = activeEval ? activeEval.challenge.name : "All accounts";
  const sub = activeEval
    ? headroomLabel(activeEval, settings.currency, hideBalances)
    : `${activeCount} active`;

  const isSearching = query.trim().length > 0;
  const showSectionHeaders = activeSections.length > 1;
  const enterOffsetY = coords?.direction === "down" ? -7 : 7;
  const listMaxHeight = coords ? Math.max(150, coords.maxHeight - 104) : 320;
  const motionTransition = reduce ? { duration: 0.12 } : POPOVER_SPRING;
  const showTriggerProgress = Boolean(activeEval && (prog.pct > 0 || activeEval.health === "breached"));

  return (
    <div
      ref={containerRef}
      className={cn(
        "relative",
        variant === "sidebar" && (collapsed ? "px-2" : "px-3"),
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
            "group relative mx-auto grid h-10 w-10 place-items-center rounded-[12px] ring-1 ring-inset transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50",
            open
              ? "bg-raised text-ink ring-line-strong shadow-xs"
              : "bg-raised/60 text-ink ring-line/80 hover:bg-raised hover:ring-line-strong",
          )}
        >
          <AccountBadge
            ev={activeEval}
            size="sm"
            ringClass="ring-surface"
          />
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
            "flex items-center gap-1.5 rounded-full text-left ring-1 ring-inset transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50 sm:gap-2",
            variant === "dock-pill"
              ? "h-8 max-w-[196px] pl-1.5 pr-2.5"
              : "h-10 max-w-[116px] pl-1.5 pr-2 sm:h-9 sm:max-w-[164px] sm:pr-2.5",
            open
              ? "bg-raised text-ink ring-line-strong"
              : "bg-surface/85 text-ink ring-line/85 hover:bg-raised hover:ring-line-strong",
          )}
        >
          <AccountBadge
            ev={activeEval}
            size="xs"
            showStatusDot={Boolean(activeEval)}
            ringClass="ring-surface"
          />
          <span className="truncate text-[12px] font-medium tracking-[-0.01em]">{label}</span>
          <SelectorChevrons
            className={cn(
              "h-3 w-3 shrink-0 text-faint transition-colors duration-150",
              open && "text-ink",
            )}
          />
        </button>
      ) : (
        <button
          ref={triggerRef}
          type="button"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            e.currentTarget.style.setProperty("--spot-x", `${e.clientX - rect.left}px`);
            e.currentTarget.style.setProperty("--spot-y", `${e.clientY - rect.top}px`);
          }}
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-haspopup="dialog"
          aria-expanded={open}
          className={cn(
            "group relative w-full overflow-hidden rounded-[15px] border px-3.5 py-3 text-left",
            "transition-[background-color,border-color,box-shadow,transform] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]",
            "hover:-translate-y-[2px] active:translate-y-0 active:scale-[0.985] active:duration-200",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50",
            open
              ? "border-gold/45 bg-raised shadow-[var(--shadow-lift),inset_0_1px_0_var(--edge-top,rgba(255,255,255,0.12))]"
              : activeEval?.health === "breached"
                ? "border-loss/25 bg-loss/[0.05] shadow-[var(--shadow-rest)] hover:border-loss/45 hover:shadow-[var(--shadow-lift)]"
                : activeEval?.health === "at_risk"
                  ? "border-gold/25 bg-gold/[0.05] shadow-[var(--shadow-rest)] hover:border-gold/45 hover:shadow-[var(--shadow-lift)]"
                  : "border-[color-mix(in_srgb,var(--line-strong)_72%,var(--line))] bg-surface shadow-[var(--shadow-rest),inset_0_1px_0_var(--edge-top,rgba(255,255,255,0.06))] hover:border-[color-mix(in_srgb,var(--gold)_40%,var(--line-strong))] hover:shadow-[var(--shadow-lift),inset_0_1px_0_var(--edge-top,rgba(255,255,255,0.1))]",
          )}
        >
          {/* Cursor-following Apple Liquid Glass sheen (GPU-only CSS vars, zero re-renders) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100"
            style={{
              background:
                "radial-gradient(150px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(216,179,106,0.14), transparent 72%)",
            }}
          />
          {/* Cursor-following luminous border ring (masked to 1px perimeter only) */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-[15px] p-[1px] opacity-0 transition-opacity duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:opacity-100"
            style={{
              background:
                "radial-gradient(110px circle at var(--spot-x, 50%) var(--spot-y, 50%), rgba(232,201,134,0.95), rgba(216,179,106,0.28) 45%, transparent 78%)",
              WebkitMask:
                "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              WebkitMaskComposite: "xor",
              mask: "linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)",
              maskComposite: "exclude",
            }}
          />
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={primaryId ?? "__all__"}
              initial={reduce ? false : { opacity: 0, y: 2 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -2 }}
              transition={{ duration: 0.16, ease: APPLE_EASE }}
              className="relative z-10 flex items-center gap-3"
            >
              <AccountBadge
                ev={activeEval}
                size="md"
                ringClass="ring-surface"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[13.5px] font-semibold leading-[1.25] tracking-[-0.015em] text-ink">
                    {label}
                  </span>
                  {activeEval && (
                    <span className="shrink-0 text-[10.5px] font-semibold uppercase tracking-[0.04em] text-gold/90">
                      {accountKindShort(activeEval)}
                    </span>
                  )}
                </div>
                <div
                  className={cn(
                    "num mt-0.5 truncate text-[12px] font-medium leading-[1.25]",
                    activeEval?.health === "breached"
                      ? "text-loss"
                      : activeEval?.health === "at_risk"
                        ? "text-gold"
                        : "text-muted",
                  )}
                >
                  {sub}
                </div>
              </div>
              <SelectorChevrons
                className={cn(
                  "h-4 w-4 shrink-0 text-faint opacity-60 transition-opacity duration-200 group-hover:opacity-100",
                  open && "text-gold opacity-100",
                )}
              />
            </motion.div>
          </AnimatePresence>

          {showTriggerProgress && (
            <div className="pointer-events-none absolute inset-x-3.5 bottom-0 h-[2.5px] overflow-hidden rounded-full bg-white/[0.06] in-[[data-theme='light']]:bg-black/[0.07]">
              <div
                className={cn(
                  "h-full rounded-full transition-[width] duration-500 ease-[cubic-bezier(0.25,1,0.5,1)]",
                  prog.tone,
                )}
                style={{ width: `${Math.min(100, prog.pct)}%` }}
              />
            </div>
          )}
        </button>
      )}

      {/* ---------------- Native macOS-Inspired Portal Popover ---------------- */}
      {mounted &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                key="account-switcher-popover"
                ref={popoverRef}
                role="dialog"
                aria-modal="false"
                aria-label="Switch trading account"
                onKeyDown={onPopoverKeyDown}
                initial={
                  reduce
                    ? { opacity: 0 }
                    : { opacity: 0, scale: 0.965, y: enterOffsetY }
                }
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={
                  reduce
                    ? { opacity: 0, transition: { duration: 0.1 } }
                    : {
                        opacity: 0,
                        scale: 0.975,
                        y: enterOffsetY * 0.65,
                        transition: { duration: 0.14, ease: APPLE_EASE },
                      }
                }
                transition={motionTransition}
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
                  "flex flex-col overflow-hidden rounded-[18px] border border-line-strong/80 bg-overlay/[0.96] backdrop-blur-2xl backdrop-saturate-[1.65]",
                  "shadow-[0_0_0_0.5px_rgb(38_34_26/0.08),0_6px_16px_-4px_rgb(38_34_26/0.09),0_22px_50px_-14px_rgb(38_34_26/0.2),inset_0_0.5px_0_rgb(255_255_255/0.95)]",
                  "dark:border-white/[0.1] dark:bg-[#19191f]/[0.95] dark:shadow-[0_0_0_0.5px_rgb(255_255_255/0.08),0_8px_20px_-4px_rgb(0_0_0/0.55),0_28px_64px_-14px_rgb(0_0_0/0.82),inset_0_0.5px_0_rgb(255_255_255/0.1)]",
                )}
              >
                {/* Inset Spotlight-style Search Well */}
                <div className="shrink-0 p-2 pb-1.5">
                  <div
                    className={cn(
                      "relative flex h-9 items-center rounded-[11px] px-2.5 transition-all duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
                      searchFocused
                        ? "bg-raised ring-1 ring-inset ring-line-strong/95 shadow-[0_1px_2px_rgb(38_34_26/0.04)] dark:bg-white/[0.075] dark:ring-white/[0.16]"
                        : "bg-ink/[0.04] ring-1 ring-inset ring-transparent hover:bg-ink/[0.06] dark:bg-white/[0.04] dark:hover:bg-white/[0.06]",
                    )}
                  >
                    <SearchIcon
                      className={cn(
                        "h-3.5 w-3.5 shrink-0 transition-colors duration-200",
                        searchFocused ? "text-ink/80" : "text-faint",
                      )}
                    />
                    <input
                      ref={searchRef}
                      type="text"
                      value={query}
                      spellCheck={false}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize="off"
                      onFocus={() => setSearchFocused(true)}
                      onBlur={() => setSearchFocused(false)}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Search accounts…"
                      aria-label="Search accounts"
                      className="h-full min-w-0 flex-1 bg-transparent pl-2 pr-6 text-[12.5px] tracking-[-0.008em] text-ink placeholder:text-faint/85 focus:outline-none"
                    />
                    <AnimatePresence mode="wait" initial={false}>
                      {query ? (
                        <motion.button
                          key="clear-btn"
                          type="button"
                          initial={reduce ? false : { opacity: 0, scale: 0.75 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={reduce ? undefined : { opacity: 0, scale: 0.75 }}
                          transition={{ duration: 0.14, ease: APPLE_EASE }}
                          onClick={() => {
                            setQuery("");
                            searchRef.current?.focus();
                          }}
                          aria-label="Clear search"
                          className="absolute right-2 grid h-5 w-5 place-items-center rounded-full bg-ink/[0.07] text-muted transition-colors hover:bg-ink/[0.12] hover:text-ink dark:bg-white/[0.09] dark:hover:bg-white/[0.15]"
                        >
                          <XIcon className="h-2.5 w-2.5" />
                        </motion.button>
                      ) : !searchFocused ? (
                        <motion.span
                          key="slash-hint"
                          aria-hidden
                          initial={reduce ? false : { opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={reduce ? undefined : { opacity: 0 }}
                          transition={{ duration: 0.14 }}
                          className="pointer-events-none absolute right-2 grid h-[18px] min-w-[18px] place-items-center rounded-[5px] bg-ink/[0.055] px-1 font-mono text-[10px] font-medium text-faint/75 dark:bg-white/[0.06]"
                        >
                          /
                        </motion.span>
                      ) : null}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Naturally Organized Accounts List */}
                <div
                  onMouseLeave={() => setHoveredKey(null)}
                  className="min-h-[148px] flex-1 overflow-y-auto px-1.5 pb-1.5 pt-0.5"
                  style={{ maxHeight: listMaxHeight }}
                >
                  {/* All Accounts global scope */}
                  {(!isSearching || "all accounts".includes(query.trim().toLowerCase())) && (() => {
                    const isAllSelected = primaryId === null;
                    const isAllHovered = hoveredKey === "__all__";
                    return (
                      <>
                        <button
                          type="button"
                          data-switcher-option="true"
                          onMouseEnter={() => setHoveredKey("__all__")}
                          onFocus={() => setHoveredKey("__all__")}
                          onClick={() => void selectAccount(null)}
                          className={cn(
                            "group/row relative isolate flex w-full items-center justify-between gap-2.5 rounded-[11px] px-2.5 py-2 text-left transition-[background-color,transform] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45",
                            isAllSelected &&
                              "bg-ink/[0.055] ring-1 ring-inset ring-line-strong/55 dark:bg-white/[0.075] dark:ring-white/[0.1]",
                          )}
                        >
                          {isAllHovered && !isAllSelected && (
                            <motion.span
                              layoutId="account-switcher-hover"
                              transition={reduce ? { duration: 0 } : HOVER_SPRING}
                              className="pointer-events-none absolute inset-0 -z-10 rounded-[11px] bg-ink/[0.04] dark:bg-white/[0.05]"
                            />
                          )}
                          <div className="flex min-w-0 flex-1 items-center gap-2.5 transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:translate-x-[1.5px]">
                            <AccountBadge
                              ev={null}
                              size="sm"
                              showStatusDot={false}
                              className="transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover/row:scale-[1.06]"
                            />
                            <span
                              className={cn(
                                "truncate text-[13px] tracking-[-0.014em] text-ink",
                                isAllSelected ? "font-semibold" : "font-medium",
                              )}
                            >
                              All accounts
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="num text-[11px] font-medium text-faint">
                              {activeCount} active
                            </span>
                            <span className="flex w-3.5 shrink-0 items-center justify-end">
                              {isAllSelected && (
                                <motion.span
                                  initial={reduce ? false : { scale: 0.6, opacity: 0 }}
                                  animate={{ scale: 1, opacity: 1 }}
                                  transition={CHECK_SPRING}
                                  className="text-gold"
                                >
                                  <CheckIcon className="h-3.5 w-3.5" />
                                </motion.span>
                              )}
                            </span>
                          </div>
                        </button>
                        {(activeSections.length > 0 || archivedAccounts.length > 0) && (
                          <div className="mx-2 my-1.5 h-px bg-line-soft/80 dark:bg-white/[0.06]" />
                        )}
                      </>
                    );
                  })()}

                  {!hasMatches ? (
                    <div className="flex min-h-[136px] flex-col items-center justify-center px-3 text-center">
                      <p className="text-[12.5px] font-medium text-muted">
                        {challenges.length === 0 ? "No accounts yet" : "No matching accounts"}
                      </p>
                      {isSearching && (
                        <button
                          type="button"
                          onClick={() => {
                            setQuery("");
                            searchRef.current?.focus();
                          }}
                          className="mt-1.5 text-[11.5px] font-medium text-gold transition-opacity hover:opacity-80"
                        >
                          Clear search
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {activeSections.map((section) => (
                        <div key={section.id}>
                          {showSectionHeaders && (
                            <div className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium tracking-[-0.005em] text-faint">
                              {section.label}
                            </div>
                          )}
                          <div className="space-y-0.5">
                            {section.items.map((ev) => renderAccountRow(ev, false))}
                          </div>
                        </div>
                      ))}

                      {/* Archived / Passed Accounts — quiet collapsible disclosure, or auto-expanded during search */}
                      {archivedAccounts.length > 0 && (
                        <div className="pt-0.5">
                          {isSearching ? (
                            <>
                              <div className="px-2.5 pb-1 pt-0.5 text-[11px] font-medium tracking-[-0.005em] text-faint">
                                Archived
                              </div>
                              <div className="space-y-0.5">
                                {archivedAccounts.map((ev) => renderAccountRow(ev, true))}
                              </div>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  haptic.selection();
                                  setShowArchived((v) => !v);
                                }}
                                aria-expanded={showArchived}
                                className="flex w-full items-center justify-between rounded-[9px] px-2.5 py-1.5 text-[11.5px] font-medium tracking-[-0.005em] text-faint transition-colors hover:bg-ink/[0.035] hover:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45 dark:hover:bg-white/[0.04]"
                              >
                                <span className="flex items-center gap-1.5">
                                  <span>Archived</span>
                                  <span className="num rounded-full bg-ink/[0.05] px-1.5 py-[1px] text-[10px] font-medium text-faint dark:bg-white/[0.06]">
                                    {archivedAccounts.length}
                                  </span>
                                </span>
                                <ChevronDownIcon
                                  className={cn(
                                    "h-3 w-3 text-faint transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]",
                                    showArchived && "rotate-180",
                                  )}
                                />
                              </button>
                              <AnimatePresence initial={false}>
                                {showArchived && (
                                  <motion.div
                                    key="archived-group"
                                    initial={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                                    transition={{ duration: 0.2, ease: APPLE_EASE }}
                                    className="overflow-hidden"
                                  >
                                    <div className="space-y-0.5 pt-1">
                                      {archivedAccounts.map((ev) => renderAccountRow(ev, true))}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Understated Anchored Footer Actions */}
                <div className="flex shrink-0 items-center justify-between gap-1 border-t border-line-soft/80 bg-canvas/55 px-2 py-1.5 dark:border-white/[0.06] dark:bg-white/[0.02]">
                  <button
                    type="button"
                    onClick={() => goLabAccounts(true)}
                    className="inline-flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12px] font-medium tracking-[-0.01em] text-ink/90 transition-all duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-ink/[0.055] hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45 dark:hover:bg-white/[0.07]"
                  >
                    <PlusIcon className="h-3.5 w-3.5 text-gold" />
                    <span>Create New Account</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => goLabAccounts(false)}
                    className="inline-flex items-center rounded-[9px] px-2.5 py-1.5 text-[12px] font-medium tracking-[-0.01em] text-muted transition-all duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] hover:bg-ink/[0.055] hover:text-ink active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/45 dark:hover:bg-white/[0.07]"
                  >
                    Manage Accounts
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
