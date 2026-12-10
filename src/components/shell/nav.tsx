"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useDragControls, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { LogoMark, Wordmark } from "@/components/landing/logo";
import { AccountSwitcher } from "@/components/shell/account-switcher";
import {
  BookOpenIcon,
  CandlestickIcon,
  ChartLineIcon,
  ChevronRightIcon,
  EyeIcon,
  EyeOffIcon,
  FlaskIcon,
  LogoutIcon,
  PlusIcon,
  RouteIcon,
  SettingsIcon,
  SparklesIcon,
  TrendingUpIcon,
  UserIcon,
} from "@/components/ui/icons";
import { useUi } from "@/lib/ui-store";
import { ThemeToggle } from "@/components/ui/theme-toggle";
import { cn } from "@/lib/utils";
import { LessonsIcon } from "@/components/lessons/lessons-icon";
import { FeedIcon } from "@/components/feed/feed-icons";

export const NAV_ITEMS = [
  { href: "/dashboard", label: "Home", short: "Home", icon: ChartLineIcon, blurb: "Equity, risk and today" },
  { href: "/feed", label: "Feed", short: "Feed", icon: FeedIcon, blurb: "Swipe through charts, replays and lessons" },
  { href: "/lessons", label: "Lessons", short: "Lessons", icon: LessonsIcon, blurb: "Your written playbook" },
  { href: "/journal", label: "Journal", short: "Journal", icon: BookOpenIcon, blurb: "Every trade, reviewed" },
  { href: "/progress", label: "Analytics", short: "Stats", icon: TrendingUpIcon, blurb: "Overview, behaviour and prop stats" },
  { href: "/practice", label: "Practise", short: "Practise", icon: RouteIcon, blurb: "Daily reps and the Matrix" },
  { href: "/lab", label: "Trading Lab", short: "Lab", icon: FlaskIcon, blurb: "Accounts, fees and playbook" },
  { href: "/backtesting", label: "Backtesting", short: "Replay", icon: CandlestickIcon, blurb: "Market replay and sessions" },
  { href: "/friends", label: "Friends", short: "Friends", icon: UserIcon, blurb: "Compete and compare" },
] as const;

type NavItem = (typeof NAV_ITEMS)[number];

const TAB_HREFS = ["/dashboard", "/feed", "/journal", "/practice"] as const;
const TAB_ITEMS = TAB_HREFS.map((h) => NAV_ITEMS.find((i) => i.href === h)!);
const MORE_ITEMS = NAV_ITEMS.filter((i) => !(TAB_HREFS as readonly string[]).includes(i.href));

const isActive = (pathname: string, href: string) => pathname.startsWith(href);

function useDisplayName() {
  const user = useApp((s) => s.user);
  const fullName = useApp((s) => s.settings.fullName);
  return fullName?.trim() || user?.name || "";
}

function useIsNoSetupToday() {
  const entries = useApp((s) => s.entries);
  const dayLogs = useApp((s) => s.dayLogs);
  const today = todayKey();
  return useMemo(() => entries.every((e) => e.date !== today) && dayLogs.some((d) => d.date === today), [entries, dayLogs, today]);
}

function Avatar({ className }: { className?: string }) {
  const name = useDisplayName();
  const photo = useApp((s) => (s.settings as { avatar?: string }).avatar);
  const initials =
    name
      .split(" ")
      .filter(Boolean)
      .map((p) => p[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?";
  return (
    <span
      className={cn(
        "grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-full border border-line-strong bg-raised text-xs font-semibold text-gold",
        className,
      )}
    >
      {photo ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photo} alt="" className="h-full w-full object-cover" />
      ) : (
        initials
      )}
    </span>
  );
}

function BalancePrivacyToggle({ className }: { className?: string }) {
  const hideBalances = useUi((s) => s.hideBalances);
  const toggleHideBalances = useUi((s) => s.toggleHideBalances);
  const hydrateHideBalances = useUi((s) => s.hydrateHideBalances);

  useEffect(() => {
    hydrateHideBalances();
  }, [hydrateHideBalances]);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={hideBalances}
      aria-label={hideBalances ? "Show balances" : "Hide balances"}
      title={hideBalances ? "Show balances" : "Hide balances"}
      onClick={() => {
        haptic.selection();
        toggleHideBalances();
      }}
      className={cn(
        "grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors duration-200 active:scale-95",
        hideBalances
          ? "border-gold/40 bg-gold/[0.08] text-gold hover:border-gold/60"
          : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
        className,
      )}
    >
      {hideBalances ? <EyeOffIcon className="h-4 w-4" /> : <EyeIcon className="h-4 w-4" />}
    </button>
  );
}

function SignOutButton({ className }: { className?: string }) {
  return (
    <button
      onClick={() => void useApp.getState().signOut()}
      aria-label="Sign out"
      title="Sign out"
      className={cn("grid h-9 w-9 min-h-[36px] min-w-[36px] place-items-center rounded-lg text-faint transition-colors hover:bg-loss/10 hover:text-loss", className)}
    >
      <LogoutIcon className="h-4 w-4" />
    </button>
  );
}

function SettingsGear({ onNavigate, className }: { onNavigate?: () => void; className?: string }) {
  const pathname = usePathname();
  const active = pathname.startsWith("/settings");
  return (
    <Link
      href="/settings"
      onClick={onNavigate}
      aria-label="Settings"
      aria-current={active ? "page" : undefined}
      title="Settings"
      className={cn(
        "group grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-colors duration-200 active:scale-95",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
        active
          ? "border-gold/40 bg-raised text-gold"
          : "border-line bg-raised/60 text-muted hover:border-line-strong hover:bg-raised hover:text-ink",
        className,
      )}
    >
      <SettingsIcon className="h-5 w-5 transition-transform duration-500 ease-[cubic-bezier(0.32,0.72,0,1)] group-hover:rotate-90" />
    </Link>
  );
}

/* ================================== DESKTOP =================================== */

function NavLink({
  item,
  active,
  collapsed = false,
  reduce = false,
}: {
  item: NavItem;
  active: boolean;
  collapsed?: boolean;
  reduce?: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={collapsed ? item.label : undefined}
      onClick={() => haptic.selection()}
      className={cn(
        "group relative flex min-h-[42px] items-center gap-3 rounded-xl px-3 py-2 text-[13.5px] font-medium transition-colors duration-200 active:scale-[0.98]",
        collapsed && "justify-center px-2",
        active ? "text-ink" : "text-muted hover:bg-ink/[0.045] hover:text-ink",
      )}
    >
      {active && (
        <motion.span
          layoutId="nav-active"
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 36 }}
          className="absolute inset-0 rounded-xl border border-line-strong bg-raised shadow-xs"
        />
      )}
      <span className={cn("relative flex items-center gap-3", collapsed && "justify-center")}>
        <Icon
          className={cn(
            "h-[18px] w-[18px] shrink-0 transition-transform duration-200 group-hover:scale-105",
            active ? "text-gold" : "text-faint group-hover:text-muted",
          )}
        />
        {!collapsed && <span className="truncate">{item.label}</span>}
      </span>
    </Link>
  );
}

/** ≥ xl — Apple-style frosted sidebar with spring active indicator, AccountSwitcher & collapse toggle. */
export function Sidebar() {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const user = useApp((s) => s.user);
  const displayName = useDisplayName();
  const openNewEntry = useUi((s) => s.openNewEntry);
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const toggleSidebar = useUi((s) => s.toggleSidebar);
  const isNoSetupToday = useIsNoSetupToday();

  useEffect(() => {
    const root = document.documentElement;
    if (collapsed) root.setAttribute("data-sidebar-collapsed", "true");
    else root.removeAttribute("data-sidebar-collapsed");
    return () => root.removeAttribute("data-sidebar-collapsed");
  }, [collapsed]);

  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-[var(--sidebar-w)] flex-col border-r border-line bg-surface/85 backdrop-blur-xl transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:border-line-strong/75 dark:bg-surface/92 xl:flex">
      <div className={cn("flex h-16 items-center justify-between border-b border-line px-4", collapsed && "justify-center px-2")}>
        {!collapsed && (
          <Link href="/dashboard" aria-label="Edgebook dashboard" className="transition-opacity hover:opacity-85">
            <Wordmark />
          </Link>
        )}
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            toggleSidebar();
          }}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="grid h-10 w-10 place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-ink active:scale-95"
        >
          <ChevronRightIcon
            className={cn(
              "h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
              !collapsed && "rotate-180",
            )}
          />
        </button>
      </div>

      <div className={cn("px-4 pt-4", collapsed && "px-2")}>
        <motion.button
          type="button"
          disabled={isNoSetupToday}
          title={isNoSetupToday ? "Disabled — today is marked as a no-setup day" : "Add trade"}
          whileTap={reduce ? undefined : { scale: 0.97 }}
          onClick={() => {
            haptic.selection();
            openNewEntry();
          }}
          className={cn(
            "group flex min-h-[42px] w-full items-center justify-center gap-2 rounded-xl bg-gold-strong px-4 py-2 text-sm font-semibold text-on-gold shadow-sm transition-colors duration-200 hover:bg-gold-strong-hover disabled:cursor-not-allowed disabled:opacity-40",
            collapsed && "px-0",
          )}
        >
          <PlusIcon className="h-4 w-4 shrink-0 transition-transform duration-200 group-hover:rotate-90" />
          {!collapsed && <span>Add trade</span>}
        </motion.button>
      </div>

      <nav aria-label="Primary" className={cn("no-scrollbar mt-4 flex-1 space-y-1 overflow-y-auto px-4", collapsed && "px-2")}>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.href}
            item={item}
            active={isActive(pathname, item.href)}
            collapsed={collapsed}
            reduce={Boolean(reduce)}
          />
        ))}
      </nav>

      <div className="pb-3">
        <AccountSwitcher variant="sidebar" collapsed={collapsed} />
      </div>

      <div className={cn("border-t border-line p-4", collapsed && "flex flex-col items-center gap-2 p-2")}>
        <div className={cn("flex items-center justify-between pb-3", collapsed && "flex-col gap-2 pb-1")}>
          <SettingsGear />
          <div className={cn("flex items-center gap-1.5", collapsed && "flex-col")}>
            <BalancePrivacyToggle className="h-10 w-10 rounded-xl" />
            <ThemeToggle className="h-10 w-10 rounded-xl" />
          </div>
        </div>
        {!collapsed ? (
          <div className="flex items-center gap-3">
            <Avatar />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink">{displayName}</p>
              <p className="truncate text-[11px] text-faint">{user?.email}</p>
            </div>
            <SignOutButton />
          </div>
        ) : (
          <SignOutButton className="h-10 w-10 rounded-xl" />
        )}
      </div>
    </aside>
  );
}

/* ================================== TABLET ==================================== */

function RailLink({
  item,
  active,
  expanded = false,
  reduce = false,
}: {
  item: NavItem;
  active: boolean;
  expanded?: boolean;
  reduce?: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      title={item.label}
      onClick={() => haptic.selection()}
      className={cn(
        "relative flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-xs font-medium tracking-wide transition-colors duration-200 active:scale-[0.97]",
        !expanded && "h-13 flex-col justify-center gap-1 px-1 text-[10px]",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
        active ? "text-ink" : "text-muted hover:bg-ink/[0.045] hover:text-ink",
      )}
    >
      {active && (
        <motion.span
          layoutId="rail-active"
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 460, damping: 36 }}
          className="absolute inset-0 rounded-xl border border-line-strong bg-raised shadow-xs"
        />
      )}
      <Icon className={cn("relative h-[20px] w-[20px] shrink-0 transition-colors", active ? "text-gold" : "")} />
      <span className="relative truncate">{expanded ? item.label : item.short}</span>
    </Link>
  );
}

export function TabletRail() {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const openNewEntry = useUi((s) => s.openNewEntry);
  const minatoOpen = useUi((s) => s.minatoOpen);
  const setMinatoOpen = useUi((s) => s.setMinatoOpen);
  const isNoSetupToday = useIsNoSetupToday();
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    if (expanded) root.setAttribute("data-tablet-expanded", "true");
    else root.removeAttribute("data-tablet-expanded");
    return () => root.removeAttribute("data-tablet-expanded");
  }, [expanded]);

  return (
    <aside
      aria-label="Sidebar"
      className={cn(
        "fixed inset-y-0 left-0 z-40 hidden w-[var(--rail-w)] flex-col border-r border-line bg-surface/85 pb-[max(0.75rem,var(--safe-bottom))] pl-[var(--safe-left)] pt-[max(1rem,var(--safe-top))] backdrop-blur-xl transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] dark:border-line-strong/75 dark:bg-surface/92 md:flex xl:hidden [@media(max-height:520px)]:no-scrollbar [@media(max-height:520px)]:overflow-y-auto [@media(max-height:520px)]:*:shrink-0",
        expanded ? "items-stretch px-3" : "items-center",
      )}
    >
      <div className={cn("flex items-center justify-between", expanded ? "px-1" : "flex-col gap-2")}>
        <Link href="/dashboard" aria-label="Edgebook dashboard" className="rounded-xl p-1">
          <LogoMark className="h-9 w-9" />
        </Link>
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setExpanded((v) => !v);
          }}
          aria-label={expanded ? "Collapse tablet sidebar" : "Expand tablet sidebar"}
          className="grid h-10 w-10 place-items-center rounded-xl text-muted transition-colors hover:bg-raised hover:text-ink active:scale-95"
        >
          <ChevronRightIcon
            className={cn(
              "h-4 w-4 transition-transform duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
              expanded && "rotate-180",
            )}
          />
        </button>
      </div>

      <motion.button
        type="button"
        disabled={isNoSetupToday}
        whileTap={reduce ? undefined : { scale: 0.96 }}
        onClick={() => {
          haptic.selection();
          openNewEntry();
        }}
        aria-label="Add trade"
        title={isNoSetupToday ? "Disabled — today is marked as a no-setup day" : "Add trade"}
        className={cn(
          "mt-3 flex h-11 items-center justify-center gap-2 rounded-2xl bg-gold-strong text-sm font-semibold text-on-gold shadow-sm transition-colors duration-200 hover:bg-gold-strong-hover disabled:cursor-not-allowed disabled:opacity-40",
          expanded ? "w-full px-3" : "w-11",
        )}
      >
        <PlusIcon className="h-5 w-5 shrink-0" />
        {expanded && <span>Add trade</span>}
      </motion.button>

      <nav aria-label="Primary" className="no-scrollbar mt-4 flex w-full flex-1 flex-col gap-1 overflow-y-auto px-1 [@media(max-height:520px)]:flex-none [@media(max-height:520px)]:overflow-visible">
        {NAV_ITEMS.map((item) => (
          <RailLink
            key={item.href}
            item={item}
            active={isActive(pathname, item.href)}
            expanded={expanded}
            reduce={Boolean(reduce)}
          />
        ))}
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setMinatoOpen(!minatoOpen);
          }}
          aria-expanded={minatoOpen}
          title="Minato"
          className={cn(
            "relative flex min-h-[46px] w-full items-center gap-3 rounded-xl px-3 text-xs font-medium tracking-wide transition-colors duration-200 active:scale-[0.97]",
            !expanded && "h-13 flex-col justify-center gap-1 px-1 text-[10px]",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/60",
            minatoOpen
              ? "border border-line-strong bg-raised text-ink"
              : "text-muted hover:bg-ink/[0.045] hover:text-ink",
          )}
        >
          <SparklesIcon className={cn("relative h-[20px] w-[20px] shrink-0 transition-colors", minatoOpen ? "text-gold" : "")} />
          <span className="relative truncate">Minato</span>
        </button>
      </nav>

      <div className="mb-2.5 w-full">
        <AccountSwitcher variant="rail" expanded={expanded} />
      </div>

      <div className={cn("flex items-center gap-1.5 border-t border-line pt-3 [@media(max-height:520px)]:mt-3", expanded ? "justify-between px-1" : "flex-col px-2")}>
        <BalancePrivacyToggle className="h-10 w-10 rounded-xl" />
        <ThemeToggle className="h-10 w-10 rounded-xl" />
        <SettingsGear className="h-10 w-10" />
        <SignOutButton className="h-10 w-10 rounded-xl" />
      </div>
    </aside>
  );
}

/* ================================== PHONE ===================================== */

export function MobileTopBar({ title }: { title?: string }) {
  const pathname = usePathname();
  const current = NAV_ITEMS.find((i) => isActive(pathname, i.href));
  const heading = title ?? current?.label ?? (pathname.startsWith("/settings") ? "Settings" : "Edgebook");
  const [menuOpen, setMenuOpen] = useState(false);
  const minatoOpen = useUi((s) => s.minatoOpen);
  const setMinatoOpen = useUi((s) => s.setMinatoOpen);

  useEffect(() => setMenuOpen(false), [pathname]);

  return (
    <>
      <header className="sticky top-0 z-40 flex h-[var(--topbar-h)] items-center justify-between gap-1 border-b border-line bg-canvas/85 pl-[calc(0.75rem+var(--safe-left))] pr-[calc(0.5rem+var(--safe-right))] pt-[var(--safe-top)] backdrop-blur-xl md:hidden">
        <Link href="/dashboard" aria-label="Edgebook dashboard" className="flex h-11 min-w-0 items-center gap-2">
          <LogoMark className="h-7 w-7 shrink-0" />
          <h1 className="truncate font-display text-[16px] font-semibold tracking-[-0.01em] text-ink">{heading}</h1>
        </Link>
        <div className="flex shrink-0 items-center gap-0.5">
          <AccountSwitcher variant="mobile-pill" />
          <BalancePrivacyToggle className="h-11 w-11 rounded-full border-transparent bg-transparent" />
          <button
            type="button"
            onClick={() => {
              haptic.selection();
              setMinatoOpen(!minatoOpen);
            }}
            aria-label={minatoOpen ? "Close Minato" : "Open Minato"}
            aria-expanded={minatoOpen}
            className={cn(
              "grid h-11 w-11 place-items-center rounded-full transition-colors active:scale-90",
              minatoOpen ? "bg-raised text-gold" : "text-muted hover:text-ink",
            )}
          >
            <SparklesIcon className="h-[20px] w-[20px]" />
          </button>
          <button
            onClick={() => {
              haptic.selection();
              setMenuOpen(true);
            }}
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={menuOpen}
            className="grid h-11 w-11 place-items-center rounded-full active:scale-90"
          >
            <Avatar />
          </button>
        </div>
      </header>
      <MenuSheet open={menuOpen} onClose={() => setMenuOpen(false)} />
    </>
  );
}

function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const pathname = usePathname();
  const user = useApp((s) => s.user);
  const displayName = useDisplayName();
  const controls = useDragControls();

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="menu-backdrop"
            aria-label="Close menu"
            tabIndex={-1}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] cursor-default bg-black/50 backdrop-blur-sm md:hidden"
          />
          <motion.div
            key="menu-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 38 }}
            drag="y"
            dragControls={controls}
            dragListener={false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.5 }}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 600) onClose();
            }}
            className="fixed inset-x-0 bottom-0 z-[61] flex max-h-[88dvh] flex-col rounded-t-[22px] border border-b-0 border-line-strong bg-surface shadow-overlay md:hidden"
          >
            <div
              onPointerDown={(e) => controls.start(e)}
              className="flex shrink-0 cursor-grab touch-none justify-center pb-2 pt-3 active:cursor-grabbing"
            >
              <span className="sheet-handle" />
            </div>

            <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 pb-safe">
              <div className="flex items-center gap-3">
                <Avatar className="h-11 w-11 text-sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold text-ink">{displayName}</p>
                  <p className="truncate text-[13px] text-faint">{user?.email}</p>
                </div>
              </div>

              <AccountSwitcher variant="menu" onNavigate={onClose} />

              <nav aria-label="More" className="overflow-hidden rounded-control border border-line bg-raised/50">
                {[...MORE_ITEMS, { href: "/settings", label: "Settings", blurb: "Account, rules and data", icon: SettingsIcon }].map(
                  (item, i) => {
                    const Icon = item.icon;
                    const active = pathname.startsWith(item.href);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={onClose}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "flex min-h-[56px] items-center gap-3.5 px-4 transition-colors active:bg-ink/[0.05]",
                          i > 0 && "border-t border-line-soft",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line bg-surface",
                            active ? "text-gold" : "text-muted",
                          )}
                        >
                          <Icon className="h-[18px] w-[18px]" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] font-medium text-ink">{item.label}</span>
                          <span className="block truncate text-[13px] text-faint">{item.blurb}</span>
                        </span>
                        <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint" />
                      </Link>
                    );
                  },
                )}
              </nav>

              <div className="flex items-center justify-between rounded-control border border-line bg-raised/50 px-4 py-2.5">
                <span className="text-[15px] font-medium text-ink">Privacy &amp; theme</span>
                <div className="flex items-center gap-2">
                  <BalancePrivacyToggle className="h-11 w-11 rounded-xl" />
                  <ThemeToggle className="h-11 w-11 rounded-xl" />
                </div>
              </div>

              <button
                onClick={() => void useApp.getState().signOut()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-control border border-line text-[15px] font-medium text-loss transition-colors active:bg-loss/10"
              >
                <LogoutIcon className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      onClick={() => haptic.selection()}
      className={cn(
        "relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 text-[13px] font-medium leading-none tracking-tight transition-colors active:scale-95",
        active ? "text-gold" : "text-faint",
      )}
    >
      {active && (
        <motion.span
          layoutId="tab-active"
          transition={{ type: "spring", stiffness: 500, damping: 36 }}
          className="absolute inset-x-4 top-0 h-[2px] rounded-b-full bg-gold"
        />
      )}
      <Icon className="h-5 w-5" />
      <span className="truncate">{item.short}</span>
    </Link>
  );
}

export function BottomTabs() {
  const pathname = usePathname();
  const openNewEntry = useUi((s) => s.openNewEntry);
  const isNoSetupToday = useIsNoSetupToday();
  const [home, feed, journal, practice] = TAB_ITEMS;

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 grid h-[var(--tabbar-h)] grid-cols-5 border-t border-line bg-surface/90 pb-[var(--safe-bottom)] pl-[var(--safe-left)] pr-[var(--safe-right)] backdrop-blur-xl dark:border-line-strong/75 dark:bg-surface/94 md:hidden"
    >
      <TabLink item={home} active={isActive(pathname, home.href)} />
      <TabLink item={feed} active={isActive(pathname, feed.href)} />

      <div className="relative flex items-start justify-center">
        <button
          disabled={isNoSetupToday}
          title={isNoSetupToday ? "Disabled — today is marked as a no-setup day" : undefined}
          onClick={() => {
            if (isNoSetupToday) return;
            haptic.selection();
            openNewEntry();
          }}
          aria-label="Add trade"
          className="-mt-4 grid h-14 w-14 place-items-center rounded-full border-4 border-canvas bg-gold-strong text-on-gold shadow-lift transition-transform active:scale-90 disabled:cursor-not-allowed disabled:opacity-40 dark:shadow-[0_10px_28px_-8px_rgb(207_165_86/0.45)]"
        >
          <PlusIcon className="h-6 w-6" />
        </button>
      </div>

      <TabLink item={journal} active={isActive(pathname, journal.href)} />
      <TabLink item={practice} active={isActive(pathname, practice.href)} />
    </nav>
  );
}

export function MobileAddButton() {
  const openNewEntry = useUi((s) => s.openNewEntry);
  const isNoSetupToday = useIsNoSetupToday();
  return (
    <button
      disabled={isNoSetupToday}
      title={isNoSetupToday ? "Disabled — today is marked as a no-setup day" : undefined}
      onClick={openNewEntry}
      aria-label="Add trade"
      className="grid h-11 w-11 place-items-center rounded-xl bg-gold-strong text-on-gold shadow-sm active:scale-90 disabled:cursor-not-allowed disabled:opacity-40"
    >
      <PlusIcon className="h-5 w-5" />
    </button>
  );
}
