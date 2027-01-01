"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type TouchEvent, type WheelEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  buildWeekStrip,
  computeDayTradeSummary,
  emptyDailyNote,
  findCarryOverRule,
  normalizeDailyNoteConfig,
  resolveDayPlan,
  type DailyNoteConfig,
  type DailyNoteRecord,
} from "@/lib/daily-note";
import { computeDailyNoteInsights } from "@/lib/daily-note-insights";
import { addDays, formatDateMedium, todayKey } from "@/lib/format";
import { useApp } from "@/lib/store";
import { calendarUtcDate } from "@/lib/tz";
import { useUi } from "@/lib/ui-store";
import { cn } from "@/lib/utils";
import {
  AlertTriangleIcon,
  ArrowLeftIcon,
  ArrowRightIcon,
  ChartLineIcon,
  CheckIcon,
  HeartIcon,
  MapIcon,
  ShieldIcon,
  SunriseIcon,
  XIcon,
} from "./daily-note-icons";
import { InsightsStage } from "./insights-stage";
import { MindScreen } from "./mind-screen";
import { MistakesScreen } from "./mistakes-screen";
import { NextScreen } from "./next-screen";
import { PlanScreen } from "./plan-screen";
import { ReadyScreen } from "./ready-screen";
import { ResultScreen } from "./result-screen";
import { RulesScreen } from "./rules-screen";
import { WeekStrip } from "./week-strip";
import { buildDailyNoteSandboxData, type DailyNoteSandboxData } from "./daily-note-sandbox";

export type DailyNoteMode = "today" | "insights";
export type DailyNoteScreenId =
  | "ready"
  | "result"
  | "plan"
  | "rules"
  | "mind"
  | "mistakes"
  | "next";

interface DailyNoteSheetProps {
  open: boolean;
  onClose: () => void;
  originRect?: DOMRect | null;
  sandboxMode?: boolean;
}

interface ScreenMeta {
  id: DailyNoteScreenId;
  label: string;
  accentVar: string;
  Icon: typeof ChartLineIcon;
}

const SCREENS: ScreenMeta[] = [
  { id: "ready", label: "Ready", accentVar: "var(--dn-amber)", Icon: SunriseIcon },
  { id: "result", label: "Result", accentVar: "var(--profit)", Icon: ChartLineIcon },
  { id: "plan", label: "Plan", accentVar: "var(--dn-blue)", Icon: MapIcon },
  { id: "rules", label: "Rules", accentVar: "var(--dn-violet)", Icon: ShieldIcon },
  { id: "mind", label: "Mind", accentVar: "var(--dn-pink)", Icon: HeartIcon },
  { id: "mistakes", label: "Mistakes", accentVar: "var(--dn-orange)", Icon: AlertTriangleIcon },
  { id: "next", label: "Next", accentVar: "var(--dn-teal)", Icon: ArrowRightIcon },
];

const MODES: { id: DailyNoteMode; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "insights", label: "Insights" },
];

function weekdayIndex(key: string): number {
  return calendarUtcDate(key).getUTCDay();
}

const SANDBOX_STORAGE_KEY = "edgebook.dn.sandbox.v1";

function loadOrBuildSandbox(): DailyNoteSandboxData {
  if (typeof window !== "undefined") {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("dn_reset") === "1") {
        window.sessionStorage.removeItem(SANDBOX_STORAGE_KEY);
      } else {
        const raw = window.sessionStorage.getItem(SANDBOX_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as DailyNoteSandboxData;
          if (parsed && parsed.dailyNotes && parsed.entries && parsed.config) {
            return parsed;
          }
        }
      }
    } catch {
      /* ignore sessionStorage errors */
    }
  }
  const fresh = buildDailyNoteSandboxData();
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(fresh));
    } catch {
      /* ignore sessionStorage errors */
    }
  }
  return fresh;
}

function saveSandbox(next: DailyNoteSandboxData): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(SANDBOX_STORAGE_KEY, JSON.stringify(next));
  } catch {
    /* ignore sessionStorage errors */
  }
}

export function DailyNoteSheet({ open, onClose, originRect, sandboxMode = false }: DailyNoteSheetProps) {
  const reduced = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const lastActiveRef = useRef<HTMLElement | null>(null);
  const railBtnRefs = useRef<Partial<Record<DailyNoteScreenId, HTMLButtonElement | null>>>({});
  const wheelCooldownRef = useRef<number>(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const clearTickRef = useRef<number | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const storeEntries = useApp((s) => s.entries);
  const storeDayLogs = useApp((s) => s.dayLogs);
  const storePlans = useApp((s) => s.plans);
  const storeDailyPlans = useApp((s) => s.dailyPlans);
  const storeDailyNotes = useApp((s) => s.dailyNotes);
  const storeSettings = useApp((s) => s.settings);
  const saveDailyNoteStore = useApp((s) => s.saveDailyNote);
  const updateDailyNoteConfigStore = useApp((s) => s.updateDailyNoteConfig);
  const saveMissedSetupImageStore = useApp((s) => s.saveMissedSetupImage);

  const hideBalances = useUi((s) => s.hideBalances);

  const [sandbox, setSandbox] = useState<DailyNoteSandboxData | null>(() =>
    sandboxMode ? loadOrBuildSandbox() : null,
  );
  useEffect(() => {
    if (sandboxMode && !sandbox) {
      setSandbox(loadOrBuildSandbox());
    }
  }, [sandboxMode, sandbox]);

  const entries = sandboxMode && sandbox ? sandbox.entries : storeEntries;
  const dayLogs = sandboxMode && sandbox ? sandbox.dayLogs : storeDayLogs;
  const plans = sandboxMode && sandbox ? Object.values(sandbox.dailyPlans) : storePlans;
  const dailyPlans = sandboxMode && sandbox ? sandbox.dailyPlans : storeDailyPlans;
  const dailyNotes = sandboxMode && sandbox ? sandbox.dailyNotes : storeDailyNotes;
  const config = useMemo(
    () => normalizeDailyNoteConfig(sandboxMode && sandbox ? sandbox.config : storeSettings.dailyNoteConfig),
    [sandboxMode, sandbox, storeSettings.dailyNoteConfig],
  );
  const currency = storeSettings.currency ?? "USD";

  const [selectedDate, setSelectedDate] = useState<string>(() => todayKey());
  const [mode, setMode] = useState<DailyNoteMode>("today");
  const [screen, setScreen] = useState<DailyNoteScreenId>("result");
  const [direction, setDirection] = useState<1 | -1>(1);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "offline-saved">("idle");

  const [draftNote, setDraftNote] = useState<DailyNoteRecord>(() =>
    dailyNotes[todayKey()] ?? emptyDailyNote(todayKey()),
  );

  const sandboxReady = Boolean(sandboxMode && sandbox);

  useEffect(() => {
    if (!open) return;
    setDraftNote(dailyNotes[selectedDate] ?? emptyDailyNote(selectedDate));
    setSaveState("idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, selectedDate, sandboxReady]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (clearTickRef.current !== null) window.clearTimeout(clearTickRef.current);
    };
  }, []);

  const screenIndex = SCREENS.findIndex((s) => s.id === screen);

  const goToScreen = useCallback(
    (nextId: DailyNoteScreenId) => {
      const nextIdx = SCREENS.findIndex((s) => s.id === nextId);
      const curIdx = SCREENS.findIndex((s) => s.id === screen);
      if (nextIdx === -1 || nextIdx === curIdx) return;
      setDirection(nextIdx > curIdx ? 1 : -1);
      setScreen(nextId);
    },
    [screen],
  );

  const stepScreen = useCallback(
    (delta: 1 | -1) => {
      const curIdx = SCREENS.findIndex((s) => s.id === screen);
      const nextIdx = curIdx + delta;
      if (nextIdx < 0 || nextIdx >= SCREENS.length) return;
      setDirection(delta);
      setScreen(SCREENS[nextIdx].id);
    },
    [screen],
  );

  // Keep selected rail item centred on narrow screens
  useEffect(() => {
    if (!open || mode !== "today") return;
    const btn = railBtnRefs.current[screen];
    if (btn && typeof btn.scrollIntoView === "function") {
      btn.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: reduced ? "auto" : "smooth",
      });
    }
  }, [open, mode, screen, reduced]);

  // Body scroll lock, focus management, keyboard navigation (Escape, Arrows, 1-7)
  useEffect(() => {
    if (!open) return;
    lastActiveRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => panelRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (mode !== "today") return;
      const target = e.target as HTMLElement | null;
      const typing = Boolean(
        target &&
          (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable),
      );
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === "ArrowRight") {
        e.preventDefault();
        stepScreen(1);
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepScreen(-1);
      } else if (e.key >= "1" && e.key <= "7") {
        const idx = Number(e.key) - 1;
        if (SCREENS[idx]) {
          e.preventDefault();
          goToScreen(SCREENS[idx].id);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      lastActiveRef.current?.focus?.();
    };
  }, [open, mode, stepScreen, goToScreen]);

  const handleWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (mode !== "today") return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.4 || Math.abs(e.deltaX) < 28) return;
      const now = Date.now();
      if (now - wheelCooldownRef.current < 420) return;
      wheelCooldownRef.current = now;
      stepScreen(e.deltaX > 0 ? 1 : -1);
    },
    [mode, stepScreen],
  );

  const handleTouchStart = useCallback((e: TouchEvent<HTMLDivElement>) => {
    const touch = e.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  }, []);

  const handleTouchEnd = useCallback(
    (e: TouchEvent<HTMLDivElement>) => {
      if (mode !== "today" || !touchStartRef.current) return;
      const touch = e.changedTouches[0];
      if (!touch) return;
      const dx = touch.clientX - touchStartRef.current.x;
      const dy = touch.clientY - touchStartRef.current.y;
      touchStartRef.current = null;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        stepScreen(dx < 0 ? 1 : -1);
      }
    },
    [mode, stepScreen],
  );

  const resolvedPlan = useMemo(
    () => resolveDayPlan(selectedDate, dailyPlans, plans, draftNote),
    [selectedDate, dailyPlans, plans, draftNote],
  );

  const daySummary = useMemo(
    () => computeDayTradeSummary(selectedDate, entries),
    [selectedDate, entries],
  );

  const effectiveNotes = useMemo(
    () => ({ ...dailyNotes, [draftNote.date]: draftNote }),
    [dailyNotes, draftNote],
  );

  const weekStrip = useMemo(
    () =>
      buildWeekStrip(
        selectedDate,
        entries,
        dayLogs,
        effectiveNotes,
        config,
        addDays,
        weekdayIndex,
      ),
    [selectedDate, entries, dayLogs, effectiveNotes, config],
  );

  const carryOver = useMemo(
    () => findCarryOverRule(selectedDate, effectiveNotes, addDays),
    [selectedDate, effectiveNotes],
  );

  const insights = useMemo(
    () =>
      computeDailyNoteInsights(
        effectiveNotes,
        entries,
        config,
        weekStrip.map((d) => d.date),
      ),
    [effectiveNotes, entries, config, weekStrip],
  );

  const persistNote = useCallback(
    async (nextNote: DailyNoteRecord) => {
      setSaveState("saving");
      if (clearTickRef.current !== null) {
        window.clearTimeout(clearTickRef.current);
        clearTickRef.current = null;
      }

      if (sandboxMode) {
        setSandbox((prev) => {
          if (!prev) return prev;
          const updated: DailyNoteSandboxData = {
            ...prev,
            dailyNotes: { ...prev.dailyNotes, [nextNote.date]: nextNote },
          };
          saveSandbox(updated);
          return updated;
        });
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        setSaveState(offline ? "offline-saved" : "saved");
        clearTickRef.current = window.setTimeout(() => setSaveState("idle"), 2400);
        return;
      }

      const ok = await saveDailyNoteStore(nextNote);
      if (ok) {
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        setSaveState(offline ? "offline-saved" : "saved");
        clearTickRef.current = window.setTimeout(() => setSaveState("idle"), 2400);
      } else {
        setSaveState("idle");
      }
    },
    [sandboxMode, saveDailyNoteStore],
  );

  const handleNoteChange = useCallback(
    (patch: Partial<DailyNoteRecord>) => {
      setDraftNote((prev) => {
        const planSnapshot = prev.planSnapshot ?? resolvedPlan.locked ?? null;
        const next: DailyNoteRecord = {
          ...prev,
          ...patch,
          planSnapshot,
          updatedAt: Date.now(),
        };

        if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = window.setTimeout(() => {
          void persistNote(next);
        }, 240);

        return next;
      });
    },
    [persistNote, resolvedPlan.locked],
  );

  const handleUpdateConfig = useCallback(
    (nextConfig: DailyNoteConfig) => {
      if (sandboxMode) {
        setSandbox((prev) => {
          if (!prev) return prev;
          const updated: DailyNoteSandboxData = { ...prev, config: nextConfig };
          saveSandbox(updated);
          return updated;
        });
        setSaveState("saved");
        return;
      }
      void updateDailyNoteConfigStore(nextConfig).then(() => {
        setSaveState("saved");
      });
    },
    [sandboxMode, updateDailyNoteConfigStore],
  );

  const handleSaveChartImage = useCallback(
    async (imageId: string, blob: Blob) => {
      if (sandboxMode) return;
      await saveMissedSetupImageStore(imageId, blob);
    },
    [sandboxMode, saveMissedSetupImageStore],
  );

  // Small dot ONLY on screens that still need user input. Result never needs one.
  const needsInputMap = useMemo<Record<DailyNoteScreenId, boolean>>(
    () => ({
      ready: draftNote.readiness == null || draftNote.sleep == null || draftNote.focus == null,
      result: false,
      plan: Boolean(resolvedPlan.locked) && draftNote.planVerdict == null,
      rules:
        config.rules.length > 0 &&
        config.rules.some((r) => draftNote.ruleChecks?.[r.id] === undefined),
      mind: draftNote.mindBefore == null || draftNote.mindAfter == null,
      mistakes:
        daySummary.tradeCount > 0 &&
        (draftNote.mistakes?.length ?? 0) === 0 &&
        (draftNote.missedSetups?.length ?? 0) === 0,
      next: !draftNote.tomorrowIf?.trim() && !draftNote.tomorrowThen?.trim(),
    }),
    [draftNote, resolvedPlan.locked, config.rules, daySummary.tradeCount],
  );

  const resultAccentVar =
    daySummary.tradeCount === 0 || hideBalances
      ? "var(--gold)"
      : daySummary.netPnl > 0
        ? "var(--profit)"
        : daySummary.netPnl < 0
          ? "var(--loss)"
          : "var(--muted)";

  const springInitial = useMemo(() => {
    if (reduced) return { opacity: 0 };
    if (typeof window === "undefined" || !originRect) {
      return { opacity: 0, y: 16, scale: 0.97 };
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const dx = Math.max(-180, Math.min(180, originRect.left + originRect.width / 2 - vw / 2));
    const dy = Math.max(-160, Math.min(160, originRect.top + originRect.height / 2 - vh / 2));
    return { opacity: 0, x: dx * 0.25, y: dy * 0.25, scale: 0.95 };
  }, [originRect, reduced]);

  const prevScreen = screenIndex > 0 ? SCREENS[screenIndex - 1] : null;
  const nextScreen = screenIndex < SCREENS.length - 1 ? SCREENS[screenIndex + 1] : null;

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="daily-note-root"
          className="fixed inset-0 z-[85] flex items-center justify-center p-0 sm:p-4"
          initial="hidden"
          animate="visible"
          exit="hidden"
        >
          {/* Scrim */}
          <motion.button
            type="button"
            aria-label="Close daily note"
            tabIndex={-1}
            variants={{ hidden: { opacity: 0 }, visible: { opacity: 1 } }}
            transition={{ duration: reduced ? 0.01 : 0.2, ease: [0.32, 0.72, 0, 1] }}
            onClick={onClose}
            className="absolute inset-0 cursor-default bg-black/55 backdrop-blur-[10px]"
          />

          {/* Fixed-size sheet: min(880px, 92vw) x min(720px, 90vh); full-screen on narrow */}
          <motion.div
            ref={panelRef}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Daily note"
            style={{ outline: "none" }}
            initial={springInitial}
            animate={reduced ? { opacity: 1 } : { opacity: 1, x: 0, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
            transition={
              reduced
                ? { duration: 0.01 }
                : { type: "spring", stiffness: 420, damping: 34, mass: 0.8 }
            }
            className={cn(
              "apple relative flex h-[100dvh] w-full flex-col overflow-hidden bg-surface text-ink outline-none focus:!outline-none focus-visible:!outline-none",
              "rounded-none border-0 shadow-overlay sm:h-[min(720px,90vh)] sm:w-[min(880px,92vw)] sm:rounded-[24px] sm:border sm:border-line",
            )}
          >
            {/* ZONE 1: Fixed Header */}
            <header className="shrink-0 border-b border-line-soft px-5 py-3 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-3 sm:flex-nowrap">
                {/* Left: date + NY time once + Saved tick */}
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-[17px] font-semibold leading-tight tracking-[-0.015em] text-ink">
                      {formatDateMedium(selectedDate)}
                    </h2>
                    <span
                      aria-live="polite"
                      className={cn(
                        "inline-flex items-center gap-1 text-[15px] font-medium transition-opacity duration-200",
                        saveState === "saved" || saveState === "offline-saved"
                          ? "opacity-100 text-profit"
                          : "opacity-0",
                      )}
                    >
                      <CheckIcon className="h-4 w-4" />
                      {saveState === "offline-saved" ? "Offline" : "Saved"}
                    </span>
                  </div>
                  <span className="text-[15px] leading-tight text-muted">NY time</span>
                </div>

                {/* Middle: Week strip with result dot per day */}
                <div className="order-3 flex w-full justify-center overflow-x-auto no-scrollbar sm:order-2 sm:w-auto sm:overflow-visible">
                  <WeekStrip
                    days={weekStrip}
                    selectedDate={selectedDate}
                    currency={currency}
                    hideBalances={hideBalances}
                    onSelectDate={setSelectedDate}
                    onShiftWeek={(delta) =>
                      setSelectedDate((cur) => {
                        const next = addDays(cur, delta);
                        const today = todayKey();
                        return next > today ? today : next;
                      })
                    }
                  />
                </div>

                {/* Right: Quiet neutral Today | Insights rail, then Close */}
                <div className="order-2 flex shrink-0 items-center gap-2 sm:order-3">
                  <div
                    role="tablist"
                    aria-label="Daily note view"
                    className="inline-flex items-center rounded-full border border-line bg-well/70 p-1"
                  >
                    {MODES.map((m) => {
                      const active = mode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setMode(m.id)}
                          className={cn(
                            "relative inline-flex h-8 items-center rounded-full px-3.5 text-[15px] font-medium transition-colors",
                            active ? "text-ink" : "text-muted hover:text-ink",
                          )}
                        >
                          {active && (
                            <motion.span
                              layoutId="dn-mode-pill"
                              transition={
                                reduced
                                  ? { duration: 0 }
                                  : { type: "spring", stiffness: 500, damping: 36 }
                              }
                              className="absolute inset-0 rounded-full border border-line-strong bg-raised shadow-sm"
                            />
                          )}
                          <span className="relative z-10">{m.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={reduced ? undefined : { scale: 0.94 }}
                    onClick={onClose}
                    aria-label="Close"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-well-hover hover:text-ink"
                  >
                    <XIcon className="h-5 w-5" />
                  </motion.button>
                </div>
              </div>
            </header>

            {/* ZONE 2: Fixed Top Rail (only active item is solid gold; dot only when input needed, never on Result) */}
            {mode === "today" && (
              <div className="shrink-0 border-b border-line-soft px-3 py-2.5 sm:px-6">
                <nav
                  aria-label="Daily note sections"
                  className="ap-dock ap-glass no-scrollbar !static !h-12 !max-w-full !items-center !p-1"
                >
                  {SCREENS.map((item) => {
                    const active = screen === item.id;
                    const needsInput = needsInputMap[item.id];
                    const accent = item.id === "result" ? resultAccentVar : item.accentVar;
                    const Icon = item.Icon;

                    return (
                      <button
                        key={item.id}
                        ref={(el) => {
                          railBtnRefs.current[item.id] = el;
                        }}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        onClick={() => goToScreen(item.id)}
                        className={cn(
                          "!inline-flex !h-10 !items-center !gap-1.5 !px-3 !text-[15px] !font-medium",
                          active ? "text-on-gold" : "text-muted hover:text-ink",
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="dn-top-rail-pill"
                            transition={
                              reduced
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 500, damping: 36 }
                            }
                            className="ap-thumb"
                          />
                        )}
                        <span className="relative z-10 inline-flex items-center gap-1.5">
                          <Icon
                            className="h-[17px] w-[17px] shrink-0"
                            style={active ? undefined : { color: accent }}
                          />
                          <span>{item.label}</span>
                          {needsInput && (
                            <span
                              aria-label="Needs input"
                              className={cn(
                                "h-1.5 w-1.5 shrink-0 rounded-full",
                                active ? "bg-on-gold/75" : "bg-gold",
                              )}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </nav>
              </div>
            )}

            {/* ZONE 3: Fixed-frame Content (vertically centred, >= 32px above footer) */}
            <div
              className="relative min-h-0 flex-1 overflow-hidden"
              onWheel={handleWheel}
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
            >
              <div className="relative h-full overflow-x-hidden overflow-y-auto px-5 py-6 pb-8 sm:px-10 sm:py-8">
                {mode === "insights" ? (
                  <InsightsStage
                    insights={insights}
                    currency={currency}
                    hideBalances={hideBalances}
                  />
                ) : (
                  <AnimatePresence mode="popLayout" initial={false} custom={direction}>
                    <motion.div
                      key={`${screen}-${selectedDate}`}
                      custom={direction}
                      variants={{
                        enter: (dir: number) =>
                          reduced ? { opacity: 0 } : { opacity: 0, x: dir * 36 },
                        center: { opacity: 1, x: 0 },
                        exit: (dir: number) =>
                          reduced ? { opacity: 0 } : { opacity: 0, x: -dir * 36 },
                      }}
                      initial="enter"
                      animate="center"
                      exit="exit"
                      transition={{
                        duration: reduced ? 0.01 : 0.25,
                        ease: [0.32, 0.72, 0, 1],
                      }}
                      className="min-h-full w-full"
                    >
                      {screen === "ready" && (
                        <ReadyScreen
                          note={draftNote}
                          carryOver={carryOver}
                          onChange={handleNoteChange}
                        />
                      )}
                      {screen === "result" && (
                        <ResultScreen
                          date={selectedDate}
                          daySummary={daySummary}
                          currency={currency}
                          hideBalances={hideBalances}
                        />
                      )}
                      {screen === "plan" && (
                        <PlanScreen
                          note={draftNote}
                          resolvedPlan={resolvedPlan}
                          onChange={handleNoteChange}
                          onCloseSheet={onClose}
                        />
                      )}
                      {screen === "rules" && (
                        <RulesScreen
                          note={draftNote}
                          config={config}
                          onChange={handleNoteChange}
                          onUpdateConfig={handleUpdateConfig}
                        />
                      )}
                      {screen === "mind" && (
                        <MindScreen
                          note={draftNote}
                          onChange={handleNoteChange}
                        />
                      )}
                      {screen === "mistakes" && (
                        <MistakesScreen
                          note={draftNote}
                          config={config}
                          daySummary={daySummary}
                          currency={currency}
                          hideBalances={hideBalances}
                          onChange={handleNoteChange}
                          onUpdateConfig={handleUpdateConfig}
                          onSaveChartImage={handleSaveChartImage}
                        />
                      )}
                      {screen === "next" && (
                        <NextScreen
                          note={draftNote}
                          onChange={handleNoteChange}
                        />
                      )}
                    </motion.div>
                  </AnimatePresence>
                )}
              </div>
            </div>

            {/* FOOTER: Back and quiet neutral Next (no 2/7 counter) */}
            {mode === "today" && (
              <footer className="flex shrink-0 items-center justify-between gap-4 border-t border-line-soft px-5 py-3 sm:px-10">
                <motion.button
                  type="button"
                  disabled={!prevScreen}
                  whileTap={reduced || !prevScreen ? undefined : { scale: 0.97 }}
                  onClick={() => stepScreen(-1)}
                  className={cn(
                    "inline-flex h-11 items-center gap-2 rounded-full px-4 text-[15px] font-medium transition-colors",
                    prevScreen
                      ? "text-ink hover:bg-well-hover"
                      : "cursor-not-allowed text-muted opacity-35",
                  )}
                >
                  <ArrowLeftIcon className="h-4 w-4" />
                  <span>{prevScreen ? prevScreen.label : "Back"}</span>
                </motion.button>

                <motion.button
                  type="button"
                  disabled={!nextScreen}
                  whileTap={reduced || !nextScreen ? undefined : { scale: 0.97 }}
                  onClick={() => stepScreen(1)}
                  className={cn(
                    "inline-flex h-11 items-center gap-2 rounded-full border px-5 text-[15px] font-medium transition-colors",
                    nextScreen
                      ? "border-line-strong bg-raised text-ink hover:bg-well-hover"
                      : "cursor-not-allowed border-line bg-well text-muted opacity-40",
                  )}
                >
                  <span>{nextScreen ? nextScreen.label : "Next"}</span>
                  <ArrowRightIcon className="h-4 w-4" />
                </motion.button>
              </footer>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
