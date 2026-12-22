"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
import { XIcon } from "@/components/ui/icons";
import { BeforeStage } from "./before-stage";
import { ReviewStage } from "./review-stage";
import { InsightsStage } from "./insights-stage";
import { WeekStrip } from "./week-strip";
import { buildDailyNoteSandboxData, type DailyNoteSandboxData } from "./daily-note-sandbox";

export type DailyNoteStage = "before" | "review" | "insights";

interface DailyNoteSheetProps {
  open: boolean;
  onClose: () => void;
  originRect?: DOMRect | null;
  sandboxMode?: boolean;
}

const STAGES: { id: DailyNoteStage; label: string }[] = [
  { id: "before", label: "Before" },
  { id: "review", label: "Review" },
  { id: "insights", label: "Insights" },
];

function weekdayIndex(key: string): number {
  return calendarUtcDate(key).getUTCDay();
}

export function DailyNoteSheet({ open, onClose, originRect, sandboxMode = false }: DailyNoteSheetProps) {
  const reduced = useReducedMotion();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const lastActiveRef = useRef<HTMLElement | null>(null);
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
    sandboxMode ? buildDailyNoteSandboxData() : null,
  );
  useEffect(() => {
    if (sandboxMode && !sandbox) {
      setSandbox(buildDailyNoteSandboxData());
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
  const [stage, setStage] = useState<DailyNoteStage>("review");
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "offline-saved">("idle");
  const saveTimerRef = useRef<number | null>(null);
  const clearTickRef = useRef<number | null>(null);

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
    if (!open) return;
    lastActiveRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const t = window.setTimeout(() => panelRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      lastActiveRef.current?.focus?.();
    };
  }, [open]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) window.clearTimeout(saveTimerRef.current);
      if (clearTickRef.current !== null) window.clearTimeout(clearTickRef.current);
    };
  }, []);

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
        setSandbox((prev) =>
          prev
            ? { ...prev, dailyNotes: { ...prev.dailyNotes, [nextNote.date]: nextNote } }
            : prev,
        );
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
        setSandbox((prev) => (prev ? { ...prev, config: nextConfig } : prev));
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

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          key="daily-note-root"
          className="fixed inset-0 z-[85] flex items-end justify-center p-0 sm:items-center sm:p-4"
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

          {/* Sheet — single surface level, wide 2-column desktop layout */}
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
              "relative flex max-h-[92dvh] w-full flex-col overflow-hidden border border-line bg-surface text-ink outline-none focus:!outline-none focus-visible:!outline-none",
              "rounded-t-[24px] pb-[var(--safe-bottom)] shadow-overlay sm:max-h-[88vh] sm:w-[min(1040px,92vw)] sm:rounded-[20px] sm:pb-0",
            )}
          >
            {/* Mobile grabber */}
            <div className="pt-2 sm:hidden">
              <div className="sheet-handle" />
            </div>

            {/* Compact single-row header: date, week strip, close */}
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-4 py-2 sm:flex-nowrap sm:gap-4 sm:px-6">
              <div className="flex items-center gap-2 shrink-0">
                <h2 className="font-display text-[15px] font-semibold tracking-tight text-ink">
                  {formatDateMedium(selectedDate)}
                </h2>
                {sandboxMode && (
                  <span className="rounded-md bg-well px-1.5 py-0.5 text-[11px] font-medium text-muted">
                    Test
                  </span>
                )}
                <span
                  aria-live="polite"
                  className={cn(
                    "inline-flex items-center gap-1 text-[11px] font-medium transition-opacity duration-200",
                    saveState === "saved" || saveState === "offline-saved"
                      ? "opacity-100 text-profit"
                      : "opacity-0",
                  )}
                >
                  <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 6L9 17l-5-5" />
                  </svg>
                  {saveState === "offline-saved" ? "Offline" : "Saved"}
                </span>
              </div>

              <div className="order-3 w-full overflow-x-auto sm:order-2 sm:flex sm:w-auto sm:justify-center sm:overflow-visible">
                <WeekStrip
                  days={weekStrip}
                  selectedDate={selectedDate}
                  currency={currency}
                  hideBalances={hideBalances}
                  onSelectDate={setSelectedDate}
                  onShiftWeek={(delta) => setSelectedDate((cur) => addDays(cur, delta))}
                />
              </div>

              <motion.button
                type="button"
                whileTap={reduced ? undefined : { scale: 0.94 }}
                onClick={onClose}
                aria-label="Close"
                className="order-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-well-hover hover:text-ink sm:order-3"
              >
                <XIcon className="h-4 w-4" />
              </motion.button>
            </header>

            {/* Sub-bar: small label-sized segmented control (32px) + timezone indicator */}
            <div className="flex items-center justify-between gap-4 border-b border-line-soft px-4 py-2 sm:px-6">
              <div
                role="tablist"
                aria-label="Daily note stage"
                className="inline-flex h-8 w-fit items-center gap-0.5 rounded-lg bg-well p-0.5"
                onKeyDown={(e) => {
                  const idx = STAGES.findIndex((s) => s.id === stage);
                  if (e.key === "ArrowRight") {
                    e.preventDefault();
                    setStage(STAGES[(idx + 1) % STAGES.length].id);
                  } else if (e.key === "ArrowLeft") {
                    e.preventDefault();
                    setStage(STAGES[(idx - 1 + STAGES.length) % STAGES.length].id);
                  }
                }}
              >
                {STAGES.map((tab) => {
                  const active = stage === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setStage(tab.id)}
                      className={cn(
                        "relative z-10 flex h-7 items-center justify-center rounded-md px-3 text-[13px] font-medium transition-colors",
                        active ? "text-ink" : "text-muted hover:text-ink",
                      )}
                    >
                      {active && (
                        <motion.span
                          layoutId="dn-stage-pill"
                          transition={
                            reduced
                              ? { duration: 0.01 }
                              : { type: "spring", stiffness: 520, damping: 38 }
                          }
                          className="absolute inset-0 -z-10 rounded-md bg-gold/[0.16] ring-1 ring-gold/40"
                        />
                      )}
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              <span className="num text-[11px] text-muted">Times in NY (EST/EDT)</span>
            </div>

            {/* Single scroll area with soft fade at the bottom */}
            <div className="relative min-h-0 flex-1 overflow-hidden">
              <div className="h-full overflow-y-auto px-4 pb-10 pt-6 sm:px-6">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${stage}-${selectedDate}`}
                    initial={reduced ? { opacity: 0 } : { opacity: 0, y: 4 }}
                    animate={reduced ? { opacity: 1 } : { opacity: 1, y: 0 }}
                    exit={reduced ? { opacity: 0 } : { opacity: 0, y: -3 }}
                    transition={{ duration: reduced ? 0.01 : 0.16, ease: [0.32, 0.72, 0, 1] }}
                  >
                    {stage === "before" && (
                      <BeforeStage
                        note={draftNote}
                        resolvedPlan={resolvedPlan}
                        carryOver={carryOver}
                        onChange={handleNoteChange}
                      />
                    )}
                    {stage === "review" && (
                      <ReviewStage
                        note={draftNote}
                        config={config}
                        resolvedPlan={resolvedPlan}
                        daySummary={daySummary}
                        currency={currency}
                        hideBalances={hideBalances}
                        onChange={handleNoteChange}
                        onUpdateConfig={handleUpdateConfig}
                        onSaveChartImage={handleSaveChartImage}
                      />
                    )}
                    {stage === "insights" && (
                      <InsightsStage
                        insights={insights}
                        currency={currency}
                        hideBalances={hideBalances}
                      />
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>

              {/* Soft bottom scroll fade */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-surface to-transparent"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
