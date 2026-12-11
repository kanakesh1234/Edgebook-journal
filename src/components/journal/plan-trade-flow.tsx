"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp, type EntryDraft } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import {
  MAX_IMAGES_PER_ENTRY,
  PLAN_EMOTIONS,
  setupRules,
  type JournalEntry,
  type LinkedHedgeFill,
  type PartialExitFill,
  type PlanRuleState,
  type ProfitLeftReason,
  type SetupQuality,
  type StopAdjustment,
  type TradeDirection,
  type TradePlan,
} from "@/lib/types";
import {
  clearAllDraftCaches,
  clearPlanDraftCache,
  dataStore,
  DriveSyncError,
  flushOfflineImages,
  getSyncState,
  getSyncStatus,
  loadPlanDraftCache,
  savePlanDraftCache,
  subscribeSyncState,
  subscribeSyncStatus,
  type SyncPhase,
} from "@/lib/services/storage";
import { currencySymbol, formatDateMedium, formatNyParts, todayKey, weekdayLong } from "@/lib/format";
import {
  emptyDailyBiasAnalysis,
  ensureInitialSnapshot,
  hasDailyBiasContent,
  inferPlanBiasFromDailyBias,
  recordConfirmedBiasLearning,
  resolveDailyBiasConfig,
  synthesizeThesisFromDailyBias,
  type DailyBiasAnalysis,
  type DailyBiasConfig,
} from "@/lib/daily-bias";
import { DailyBiasPanel } from "./daily-bias-panel";
import { dayLimitFor } from "@/lib/risk";
import { Modal } from "@/components/ui/modal";
import { ShieldIcon } from "@/components/ui/icons";
import { cn, uid } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { dropImageUrl, processImageFile } from "@/lib/images";
import {
  clearLatestTvSnapshot,
  postToEmbedHost,
  setActiveEmbedJournalSession,
  subscribeEmbedScreenshots,
  subscribeEmbedTvSnapshot,
} from "@/lib/embed-bridge";
import {
  formatHoldDurationMs,
  inferExitReason,
  mergeTvStopHistory,
  profitLeftReasonOption,
  recordPriceAdjustment,
  resolveSnapshotLevels,
  resolveStep4SyncAction,
  shouldApplyLiveFieldUpdate,
  summarizeStopTrail,
  type TradingViewSnapshot,
} from "@/lib/stop-trail";
import { PeakProfitLinkCard, StopTrailInteractive } from "./stop-trail-card";
import { toast } from "@/components/ui/toast";
import { ImageUploader, type UploadItem } from "./image-uploader";
import { AutopsyBody, useAutopsy, type ReviewFieldKey } from "./autopsy";
import { RiskMeter } from "./risk-meter";
import { WinOddsCard } from "./win-odds-card";
import { WinOddsRing } from "./win-odds-ring";
import type { PlanDraft } from "@/lib/prediction";
import { analyzePreTradeThought } from "@/lib/ai-brain";
import type { InterventionAction, PlanSnapshot } from "@/lib/minato/plan-intervention";
import { PlanIntervention } from "./plan-intervention";
import { usePlanIntervention } from "./use-plan-intervention";
import { useMacroCalendar } from "./use-macro-calendar";
import { getMacroEventsForDate, groupMacroEventsByTime, type MacroTimeGroup } from "@/lib/macro-news";
import {
  detectNyKillZone,
  findPreviousDayPlan,
} from "@/lib/trade-timing";
import { useMinatoReminders } from "@/lib/minato/reminders";
import { ruleStats, statFor } from "@/lib/rule-stats";
import { MISTAKE_CATEGORIES } from "@/lib/mistakes";
import {
  CheckRow,
  Collapse,
  Stepper,
  ChoiceCard,
  GlassCard,
  Hint,
  IconCheck,
  InsetDisclosureRow,
  InsetGroup,
  Label,
  PrimaryButton,
  QuietButton,
  Segmented,
  SegmentedControl,
  SettingsTile,
  SheetFrame,
  StepTitle,
  StepTransition,
  TextBox,
  TimeField,
  useIsDesktop,
  type Rail,
  GlyphArrowIn,
  GlyphArrowOut,
  GlyphArrowUp,
  GlyphArrowDown,
  GlyphMore,
  GlyphShield,
  GlyphTarget,
  GlyphTimer,
  IconTile,
  StatStrip,
  formatThousandsLive,
  mapCaretAfterCommas,
} from "./flow-ui";

/**
 * PLAN & RECORD — calm, continuous ritual with offline-first browser caching.
 *
 *   plan → setup (+ its rules) → trade → chart → autopsy → done
 */
type StepId = "plan" | "setup" | "trade" | "chart" | "autopsy" | "done";
type ImportRow = { date: string; pnl: number; rr: number | null; instrument: string; direction: TradeDirection | null; setup: string; notes: string; entryTime: string | null };

const RAIL_LABEL: Record<StepId, string> = {
  plan: "Plan",
  setup: "Setup",
  trade: "Log trade",
  chart: "Chart",
  autopsy: "Review",
  done: "Done",
};

const GlyphCamera = () => (
  <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.3-1.8a1.5 1.5 0 0 1 1.2-.6h2a1.5 1.5 0 0 1 1.2.6L15.5 6h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z" />
    <circle cx="12" cy="12.5" r="3.2" />
  </svg>
);

/** Card-free Apple HIG Hero P&L input: single centered text run, real minus, natural caret, rAF tween on programmatic/sign changes. */
function HeroPnlInput({
  pnl,
  sym,
  isNegative,
  pnlValue,
  pnlInvalid,
  pulseSeq,
  onChangeRaw,
  onToggleSign,
  onSetSign,
  onEnterNext,
}: {
  pnl: string;
  sym: string;
  isNegative: boolean;
  pnlValue: number;
  pnlInvalid: boolean;
  pulseSeq: number;
  onChangeRaw: (nextPnl: string) => void;
  onToggleSign: () => void;
  onSetSign: (neg: boolean) => void;
  onEnterNext: () => void;
}) {
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [tweenDisplay, setTweenDisplay] = useState<string | null>(null);
  const prevNumRef = useRef<number | null>(Number.isFinite(pnlValue) ? pnlValue : null);

  useEffect(() => {
    const nextNum = Number.isFinite(pnlValue) ? pnlValue : null;
    const prevNum = prevNumRef.current;
    prevNumRef.current = nextNum;

    if (focused || reduceMotion || nextNum === null || prevNum === null || nextNum === prevNum) {
      setTweenDisplay(null);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const dur = 240;
    const hasDecimals = Math.abs(nextNum % 1) > 1e-6;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = prevNum + (nextNum - prevNum) * eased;
      const abs = Math.abs(cur);
      const rounded = hasDecimals ? abs.toFixed(2) : String(Math.round(abs));
      const sign = cur < -1e-6 ? "\u2212" : "";
      setTweenDisplay(`${sign}${sym}${formatThousandsLive(rounded)}`);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setTweenDisplay(null);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [pnlValue, focused, reduceMotion, sym]);

  const unsignedRaw = pnl.replace(/^-/, "");
  const formattedUnsigned = formatThousandsLive(unsignedRaw);
  const prefix = `${isNegative ? "\u2212" : ""}${sym}`;
  const fullDisplay = unsignedRaw || isNegative ? `${prefix}${formattedUnsigned}` : "";
  const shownValue = !focused && tweenDisplay !== null ? tweenDisplay : fullDisplay;

  const clampCaretToDigits = (el: HTMLInputElement) => {
    const minPos = prefix.length;
    if ((el.selectionStart ?? 0) < minPos && el.selectionStart === el.selectionEnd) {
      try {
        el.setSelectionRange(minPos, minPos);
      } catch {
        // ignore
      }
    }
  };

  const toneClass = pnlInvalid
    ? "text-[#FF453A]"
    : pnlValue > 0
      ? "text-[#30D158]"
      : pnlValue < 0 || isNegative
        ? "text-[#FF453A]"
        : "text-ink";

  return (
    <div className="flex flex-col items-center py-3 text-center">
      <motion.div
        key={`pnl-pulse-${pulseSeq}`}
        animate={pulseSeq > 0 ? { scale: [1, 1.02, 1] } : undefined}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        onClick={() => inputRef.current?.focus()}
        className={cn(
          "w-full cursor-text rounded-[14px] px-2 py-1 transition-shadow duration-200",
          pulseSeq > 0 && (!pnl.trim() || pnlInvalid) && "ring-2 ring-[#FF453A]/60",
        )}
      >
        <input
          ref={inputRef}
          id="flow-pnl"
          aria-label="Profit or loss amount"
          inputMode="decimal"
          enterKeyHint="next"
          autoComplete="off"
          spellCheck={false}
          value={shownValue}
          placeholder={`${sym}0`}
          aria-invalid={pnlInvalid || undefined}
          onFocus={(e) => {
            setFocused(true);
            setTweenDisplay(null);
            const el = e.currentTarget;
            if (el.value) {
              requestAnimationFrame(() => {
                try {
                  el.setSelectionRange(el.value.length, el.value.length);
                } catch {
                  // ignore
                }
              });
            }
          }}
          onBlur={() => setFocused(false)}
          onClick={(e) => {
            if (e.currentTarget.value) clampCaretToDigits(e.currentTarget);
          }}
          onKeyDown={(e) => {
            if (e.key === "-" || e.key === "\u2212") {
              e.preventDefault();
              onToggleSign();
              return;
            }
            if (e.key === "+") {
              e.preventDefault();
              if (isNegative) onSetSign(false);
              return;
            }
            if (e.key === "Backspace") {
              const el = e.currentTarget;
              if (el.selectionStart === el.selectionEnd && (el.selectionStart ?? 0) <= prefix.length) {
                if (!unsignedRaw && isNegative) {
                  e.preventDefault();
                  onChangeRaw("");
                  return;
                }
                if (unsignedRaw) {
                  e.preventDefault();
                  return;
                }
              }
            }
            if (e.key === "Enter") {
              e.preventDefault();
              onEnterNext();
            }
          }}
          onChange={(e) => {
            const input = e.currentTarget;
            const rawVal = input.value;
            const caret = input.selectionStart ?? rawVal.length;
            const beforeCaret = rawVal.slice(0, caret);
            const digitsBefore = beforeCaret.replace(/[^\d.]/g, "").length;
            const cleanedDigits = cleanNumber(rawVal).replace(/^-/, "");
            const nextPnl = cleanedDigits ? (isNegative ? `-${cleanedDigits}` : cleanedDigits) : isNegative ? "-" : "";
            onChangeRaw(nextPnl);
            const formatted = formatThousandsLive(cleanedDigits);
            const nextPrefix = cleanedDigits || isNegative ? prefix : "";
            const nextCaret = nextPrefix.length + mapCaretAfterCommas(formatted, digitsBefore);
            requestAnimationFrame(() => {
              if (document.activeElement === input) {
                try {
                  input.setSelectionRange(nextCaret, nextCaret);
                } catch {
                  // ignore
                }
              }
            });
          }}
          className={cn(
            "w-full border-0 bg-transparent p-0 text-center text-[56px] sm:text-[64px] font-semibold leading-[1.06] tracking-[-0.03em] tabular-nums caret-[#D8B36A] transition-colors duration-200 !shadow-none !outline-none !ring-0 placeholder:text-ink/25 dark:placeholder:text-white/20",
            toneClass,
          )}
        />
      </motion.div>
      {pnlInvalid && (
        <p role="alert" className="mt-1 text-[13px] text-[#FF453A]">
          Numbers only
        </p>
      )}
      <div className="mt-3 w-[184px]">
        <SegmentedControl
          id="flow-pnl-sign"
          fullWidth
          layoutId="pnl-sign-seg"
          label="Outcome sign"
          value={isNegative ? "loss" : "profit"}
          onChange={(v) => {
            if (!v) return;
            onSetSign(v === "loss");
          }}
          options={[
            { id: "loss", label: "Loss" },
            { id: "profit", label: "Profit" },
          ]}
        />
      </div>
    </div>
  );
}

const MONO_TILE = "bg-ink/[0.07] !text-ink dark:bg-white/[0.08] dark:!text-white/85";
const stripAutoThesis = (raw?: string | null) => (!raw || /^Daily Bias:\s/i.test(raw.trim()) ? "" : raw);

const cleanNumber = (v: string) => v.replace(/[^\d.\-−]/g, "").replace("−", "-");
const DEFAULT_INSTRUMENT = "MNQ";
const cleanPrice = (v: string) => {
  const t = v.replace(/[^\d.]/g, "");
  const [a = "", ...rest] = t.split(".");
  return rest.length ? `${a}.${rest.join("").slice(0, 5)}` : a;
};
const parsePrice = (v: string): number | null => {
  const t = v.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const formatPriceOnBlur = (v: string): string => {
  const n = parsePrice(v);
  if (n === null) return "";
  const raw = v.trim();
  if (raw.includes(".")) {
    const decimals = raw.split(".")[1]?.length ?? 0;
    if (decimals > 2) return String(Number(n.toFixed(5)));
  }
  return n.toFixed(2);
};
const fmtPts = (n: number) => String(Math.round(n * 100) / 100);
const minutesBetween = (a: string, b: string): number | null => {
  const m = (t: string) => {
    const x = /^(\d{1,2}):(\d{2})/.exec(t.trim());
    return x ? Number(x[1]) * 60 + Number(x[2]) : null;
  };
  const s1 = m(a),
    s2 = m(b);
  if (s1 === null || s2 === null) return null;
  return s2 >= s1 ? s2 - s1 : 1440 - s1 + s2;
};
const fmtHeld = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}`);

const impactDotTone = (impact: string | undefined) => {
  const norm = (impact ?? "").toLowerCase();
  if (norm === "high") return "bg-loss";
  if (norm === "medium") return "bg-gold-strong";
  return "bg-amber-300/80";
};

/** Minimal horizontally scrollable news strip with grouped same-time pills + Liquid Glass popover. */
function CompactNewsStrip({ groups }: { groups: MacroTimeGroup[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openKey) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpenKey(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpenKey(null);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [openKey]);

  if (groups.length === 0) return null;
  const activeGroup = openKey ? groups.find((g) => g.time === openKey) ?? null : null;

  return (
    <div ref={wrapRef} className="relative">
      <div
        role="region"
        aria-label="Macro events"
        className="flex items-center gap-2 overflow-x-auto pb-0.5 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {groups.map((g) => {
          const groupKey = g.time || "all-day";
          const isOpen = openKey === groupKey;
          const single = g.events.length === 1 ? g.events[0]! : null;
          const label = single
            ? `${single.currency ? `${single.currency} ` : ""}${single.name}`
            : `${g.events.length} events`;
          return (
            <button
              key={groupKey}
              type="button"
              aria-expanded={isOpen}
              onClick={() => {
                haptic.selection();
                setOpenKey((cur) => (cur === groupKey ? null : groupKey));
              }}
              className={cn(
                "inline-flex min-h-9 shrink-0 items-center gap-2 rounded-full border px-3 py-1.5 text-[12px] font-medium leading-none backdrop-blur-xl transition-all duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/50",
                isOpen
                  ? "border-gold/45 bg-gold/[0.1] text-ink"
                  : "border-white/[0.08] bg-white/[0.04] text-ink/90 hover:border-white/[0.16] hover:bg-white/[0.07]",
              )}
            >
              <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", impactDotTone(g.impact))} aria-hidden />
              <span className="max-w-[14rem] truncate">{label}</span>
              {g.time && g.time !== "all-day" && (
                <>
                  <span className="text-faint/60" aria-hidden>·</span>
                  <span className="tabular-nums text-muted">{g.time}</span>
                </>
              )}
            </button>
          );
        })}
      </div>

      <AnimatePresence>
        {activeGroup && (
          <motion.div
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            role="dialog"
            aria-label="Scheduled macro events"
            className="mt-2 overflow-hidden rounded-[18px] border border-white/[0.1] bg-[#16171a]/95 p-3 shadow-[0_18px_40px_-14px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-2xl"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                {activeGroup.time && activeGroup.time !== "all-day" ? `${activeGroup.time} NY` : "All day"}
              </span>
              <span className="text-[11px] tabular-nums text-faint">
                {activeGroup.events.length} {activeGroup.events.length === 1 ? "event" : "events"}
              </span>
            </div>
            <ul className="divide-y divide-white/[0.06]">
              {activeGroup.events.map((ev) => (
                <li key={ev.id} className="flex items-center justify-between gap-3 px-1 py-2 text-[12.5px]">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", impactDotTone(ev.impact))} aria-hidden />
                    {ev.currency && <span className="shrink-0 font-semibold text-muted">{ev.currency}</span>}
                    <span className="truncate text-ink">{ev.name}</span>
                  </span>
                  {ev.forecast && (
                    <span className="shrink-0 tabular-nums text-[11.5px] text-faint">{ev.forecast}</span>
                  )}
                </li>
              ))}
            </ul>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const DEFAULT_SYNC_STATUS = { phase: "synced" as SyncPhase, message: null, pendingCount: 0, lastSyncedAt: null };
const getSyncSnapshotServer = () => DEFAULT_SYNC_STATUS;

export function PlanTradeFlow({
  open,
  onClose,
  embedded = false,
  onResetFlow,
}: {
  open: boolean;
  onClose: () => void;
  embedded?: boolean;
  onResetFlow?: (reason: "discard" | "finish") => void;
}) {
  const entries = useApp((s) => s.entries);
  const plans = useApp((s) => s.plans);
  const dailyPlans = useApp((s) => s.dailyPlans);
  const settings = useApp((s) => s.settings);
  const macroCalendar = useApp((s) => s.macroCalendar);
  const dayLimit = dayLimitFor(todayKey(), plans, settings.dayLimits);
  const playbook = settings.playbook ?? [];
  const challenges = settings.challenges ?? [];
  const sym = currencySymbol(settings.currency);
  const syncState = useSyncExternalStore(subscribeSyncState, getSyncState, () => "synced");
  const syncStatus = useSyncExternalStore(subscribeSyncStatus, getSyncStatus, getSyncSnapshotServer);

  const desktopScreen = useIsDesktop();
  const desktop = embedded ? false : desktopScreen;
  const [step, setStep] = useState<StepId>("plan");
  const stepRef = useRef<StepId>(step);
  stepRef.current = step;
  const [dir, setDir] = useState<1 | -1>(1);
  const [resetSeq, setResetSeq] = useState(0);
  const [restoredFromCache, setRestoredFromCache] = useState(false);
  const [copiedYesterday, setCopiedYesterday] = useState(false);
  const [pnlPulseSeq, setPnlPulseSeq] = useState(0);
  const [dirPulseSeq, setDirPulseSeq] = useState(0);
  const [showHoldOverride, setShowHoldOverride] = useState(false);
  const [reviewHighlight, setReviewHighlight] = useState<{ field: ReviewFieldKey | null; seq: number }>({ field: null, seq: 0 });
  const [railMenuOpen, setRailMenuOpen] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const carriedPlanRef = useRef(false);
  const discardingRef = useRef(false);
  const draftSaveTimerRef = useRef<number | null>(null);
  const onResetFlowRef = useRef(onResetFlow);
  onResetFlowRef.current = onResetFlow;

  // Discipline gate: planning a 2nd (or later) trade after a loss stops at the plan until it is acknowledged.
  const today = todayKey();
  const todaysPlan = dailyPlans[today] ?? null;
  const previousDayPlan = useMemo(
    () => (todaysPlan ? null : findPreviousDayPlan(today, dailyPlans, plans)),
    [today, todaysPlan, dailyPlans, plans],
  );
  const lossesToday = useMemo(() => entries.filter((e) => e.date === today && e.pnl < 0).length, [entries, today]);
  const [lockChecked, setLockChecked] = useState(false);
  const [lockAck, setLockAck] = useState(false);
  const lockOpen = open && step === "plan" && lossesToday >= 1 && !lockAck;
  const thirdTrade = lossesToday >= 2;

  const dailyBiasConfig = useMemo(() => resolveDailyBiasConfig(settings.dailyBiasConfig), [settings.dailyBiasConfig]);
  const historicalBiasReads = useMemo(
    () => plans.map((p) => p.dailyBias?.current ?? p.dailyBias?.initialSnapshot?.read ?? null).filter(Boolean),
    [plans],
  );
  const saveDailyBiasConfig = (next: DailyBiasConfig) => {
    void useApp.getState().updateSettings({ dailyBiasConfig: next });
  };

  // plan state
  const reduceMotion = useReducedMotion();
  const [planFocusActive, setPlanFocusActive] = useState(false);
  const [dailyBias, setDailyBias] = useState<DailyBiasAnalysis>(() => emptyDailyBiasAnalysis(resolveDailyBiasConfig(useApp.getState().settings.dailyBiasConfig)));
  const [setupQuality, setSetupQuality] = useState<SetupQuality | null>(null);

  useEffect(() => {
    if (step !== "plan") setPlanFocusActive(false);
  }, [step]);
  const [thesis, setThesis] = useState("");
  const [emotion, setEmotion] = useState<(typeof PLAN_EMOTIONS)[number] | "">("");
  const [emotionReason, setEmotionReason] = useState("");
  const [watch, setWatch] = useState<string[]>([]);
  const [autoWatchApplied, setAutoWatchApplied] = useState(false);
  const [instrument, setInstrument] = useState(DEFAULT_INSTRUMENT);
  const [draw, setDraw] = useState("");

  // setup + rules
  const [playbookId, setPlaybookId] = useState("");
  const [ruleStates, setRuleStates] = useState<Record<string, PlanRuleState>>({});
  const [pickingSetup, setPickingSetup] = useState(false);

  // trade
  const [mode, setMode] = useState<"manual" | "import">("manual");
  const [pnl, setPnl] = useState("");
  const [direction, setDirection] = useState<TradeDirection | null>(null);
  const [tradeDate, setTradeDate] = useState(todayKey());
  const [rr, setRr] = useState("");
  const [entryTime, setEntryTime] = useState("");
  const [exitTime, setExitTime] = useState("");
  const [manualHoldMin, setManualHoldMin] = useState("");
  const [entryPrice, setEntryPrice] = useState("");
  const [exitPrice, setExitPrice] = useState("");
  const [entryAt, setEntryAt] = useState<number | null>(null);
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const [partialExits, setPartialExits] = useState<PartialExitFill[]>([]);
  const [linkedHedges, setLinkedHedges] = useState<LinkedHedgeFill[]>([]);
  const [realizedPnl, setRealizedPnl] = useState<number | null>(null);
  const [unrealizedPnl, setUnrealizedPnl] = useState<number | null>(null);
  const [stopLoss, setStopLoss] = useState("");
  const [takeProfit, setTakeProfit] = useState("");
  const [stopAdjustments, setStopAdjustments] = useState<StopAdjustment[]>([]);
  const [maxProfit, setMaxProfit] = useState("");
  const [maxProfitPrice, setMaxProfitPrice] = useState("");
  const [maxProfitAt, setMaxProfitAt] = useState<number | null>(null);
  const [maxLoss, setMaxLoss] = useState("");
  const [maxLossPrice, setMaxLossPrice] = useState("");
  const [maxLossAt, setMaxLossAt] = useState<number | null>(null);
  const [exitReason, setExitReason] = useState<JournalEntry["exitReason"]>(null);
  const [exitLinkedStopId, setExitLinkedStopId] = useState<string | null>(null);
  const [profitLeftReasonKey, setProfitLeftReasonKey] = useState<ProfitLeftReason | null>(null);
  const [profitLeftReason, setProfitLeftReason] = useState("");
  const [quantity, setQuantity] = useState("1");
  const pnlEditedManuallyRef = useRef(false);
  const manualFieldEditsRef = useRef<{
    instrument?: boolean;
    direction?: boolean;
    entryPrice?: boolean;
    exitPrice?: boolean;
    entryTime?: boolean;
    exitTime?: boolean;
    stopLoss?: boolean;
    takeProfit?: boolean;
    quantity?: boolean;
    exitReason?: boolean;
  }>({});
  const [importRows, setImportRows] = useState<ImportRow[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  // after the trade exists
  const [createdId, setCreatedId] = useState<string | null>(null);
  const createdIdRef = useRef<string | null>(createdId);
  createdIdRef.current = createdId;
  const [images, setImages] = useState<UploadItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const autopsy = useAutopsy(createdId, open && createdId !== null);
  const planIdRef = useRef<string | null>(null);
  const planCreatedAtRef = useRef<number | null>(null);

  const selectedPlaybook = playbook.find((p) => p.id === playbookId);
  const rules = useMemo(() => setupRules(selectedPlaybook), [selectedPlaybook]);
  const confirmedRules = rules.filter((_, i) => ruleStates[String(i)] === "ready").length;
  const skippedRules = rules.length - confirmedRules;
  const history = useMemo(() => ruleStats(plans, entries), [plans, entries]);

  const finalInstrument = instrument.trim().toUpperCase() || DEFAULT_INSTRUMENT;

  const hasBiasInput = useMemo(() => hasDailyBiasContent(dailyBias.current), [dailyBias.current]);
  const effectiveThesis = useMemo(
    () => thesis.trim() || synthesizeThesisFromDailyBias(dailyBias.current),
    [thesis, dailyBias.current],
  );

  // Automatic background macro calendar sync (singleton guarded, single fetch)
  useMacroCalendar();

  const todayHighImpactMacro = useMemo(
    () => getMacroEventsForDate(macroCalendar.events, today, finalInstrument, false),
    [macroCalendar.events, today, finalInstrument],
  );
  const tradeDateHighImpactMacro = useMemo(
    () => getMacroEventsForDate(macroCalendar.events, tradeDate, finalInstrument, false),
    [macroCalendar.events, tradeDate, finalInstrument],
  );
  const groupedTradeNews = useMemo(
    () => groupMacroEventsByTime(tradeDateHighImpactMacro),
    [tradeDateHighImpactMacro],
  );
  const autoPlanNewsEvents = useMemo(
    () =>
      todayHighImpactMacro.map((ev) => ({
        name: ev.currency ? `${ev.currency} ${ev.name}` : ev.name,
        time: ev.time || undefined,
      })),
    [todayHighImpactMacro],
  );

  /** Everything the trader has planned so far, in the shape the outlook & AI Brain read. */
  const draftPlan: PlanDraft = useMemo(
    () => ({
      date: todayKey(),
      setupId: playbookId || undefined,
      setupName: selectedPlaybook?.name,
      emotion: emotion || undefined,
      emotionReason: emotionReason.trim() || undefined,
      thesis: effectiveThesis,
      draw: dailyBias.current.delivery?.drawOnLiquidity?.trim() || draw.trim() || undefined,
      invalidation: dailyBias.current.delivery?.invalidation?.trim() || undefined,
      news: autoPlanNewsEvents.map((e) => e.name),
      maxLoss: dayLimit ?? undefined,
      watch: watch.map((k) => MISTAKE_CATEGORIES.find((c) => c.key === k)?.label ?? k),
      confirmedRules: rules.filter((_, i) => ruleStates[String(i)] === "ready").map((r) => r.text || ""),
      skippedRules: rules.filter((_, i) => ruleStates[String(i)] !== "ready").map((r) => r.text || ""),
      ruleTotal: rules.length,
    }),
    [playbookId, selectedPlaybook, emotion, emotionReason, effectiveThesis, dailyBias.current.delivery, draw, autoPlanNewsEvents, dayLimit, watch, rules, ruleStates],
  );

  /** Silent background AI analysis — ranks mistake risks without cluttering the screen. */
  const brainRead = useMemo(
    () =>
      analyzePreTradeThought(
        {
          date: today,
          thesis: effectiveThesis,
          emotion: emotion || undefined,
          emotionReason,
          newsEvents: autoPlanNewsEvents,
          instrument: finalInstrument,
          draw: dailyBias.current.delivery?.drawOnLiquidity?.trim() || draw.trim() || "",
          invalidation: dailyBias.current.delivery?.invalidation?.trim() || "",
          breakPlan: "",
          playbookId: playbookId || undefined,
          playbookName: selectedPlaybook?.name,
        },
        entries,
        plans,
        playbook,
        settings.aiBrain,
      ),
    [today, effectiveThesis, dailyBias.current.delivery, emotion, emotionReason, autoPlanNewsEvents, finalInstrument, draw, playbookId, selectedPlaybook?.name, entries, plans, playbook, settings.aiBrain],
  );

  // Silently pre-select high-confidence mistake traps when entering Setup
  useEffect(() => {
    if (step === "setup" && !autoWatchApplied && watch.length === 0 && brainRead.suggestedWatch.length > 0) {
      const topKeys = brainRead.suggestedWatch.filter((s) => s.confidence >= 0.72).slice(0, 2).map((s) => s.key);
      if (topKeys.length > 0) {
        setWatch(topKeys);
        setAutoWatchApplied(true);
      }
    }
  }, [step, autoWatchApplied, watch.length, brainRead.suggestedWatch]);

  /** What Minato may read for the contextual popup: only what the trader has entered so far in this plan. */
  const nudgeSnapshot = useMemo<PlanSnapshot>(
    () => ({
      date: today,
      thesis,
      thoughts: [],
      emotion: emotion || undefined,
      emotionReason: emotionReason.trim() || undefined,
      setupId: playbookId || undefined,
      setupName: selectedPlaybook?.name,
      rules: rules.map((r, i) => ({ text: r.text || `Rule ${i + 1}`, confirmed: ruleStates[String(i)] === "ready" })),
      watch,
    }),
    [today, thesis, emotion, emotionReason, playbookId, selectedPlaybook?.name, rules, ruleStates, watch],
  );
  const nudge = usePlanIntervention({
    active: open && step === "setup" && !!selectedPlaybook && !pickingSetup && !lockOpen,
    sitting: open,
    snapshot: nudgeSnapshot,
    entries,
    plans,
    settings,
    sym,
  });

  const order: StepId[] = useMemo(
    () => (playbook.length ? ["plan", "setup", "trade", "chart", "autopsy", "done"] : ["plan", "trade", "chart", "autopsy", "done"]),
    [playbook.length],
  );
  const go = (to: StepId) => {
    setDir(order.indexOf(to) >= order.indexOf(step) ? 1 : -1);
    setSaveError(null);
    setStep(to);
  };
  const prev = (s: StepId): StepId | null => {
    const i = order.indexOf(s);
    return i > 0 ? order[i - 1]! : null;
  };
  const next = (s: StepId): StepId => order[Math.min(order.length - 1, order.indexOf(s) + 1)]!;
  const onNudgeAction = (a: InterventionAction) => {
    if (a.id === "edit-thought" || a.id === "edit-plan") go("plan");
    else if (a.id === "watch") setWatch((w) => (w.includes(a.mistakeKey) ? w : [...w, a.mistakeKey]));
    nudge.resolve();
  };

  // Trigger Minato's Apple HIG pre-trade reminder pop-up when the trader opens Plan a Trade
  useEffect(() => {
    if (open) {
      useMinatoReminders.getState().triggerContextReminders("Before You Plan");
    }
  }, [open]);

  const resetFresh = () => {
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    clearAllDraftCaches();
    clearLatestTvSnapshot();
    closedSessionTradeRef.current = false;
    const nextSession = uid("jrn");
    journalSessionRef.current = nextSession;
    setActiveEmbedJournalSession(nextSession);
    setResetSeq((n) => n + 1);
    setRestoredFromCache(false);
    setStep("plan");
    setDir(1);
    setPlanFocusActive(false);
    setLockAck(false);
    setLockChecked(false);
    setDailyBias(emptyDailyBiasAnalysis(resolveDailyBiasConfig(useApp.getState().settings.dailyBiasConfig)));
    setSetupQuality(null);
    setThesis("");
    setEmotion("");
    setEmotionReason("");
    setInstrument(DEFAULT_INSTRUMENT);
    setDraw("");
    setWatch([]);
    setAutoWatchApplied(false);
    const only = useApp.getState().settings.playbook ?? [];
    setPlaybookId(only.length === 1 ? only[0]!.id : "");
    setRuleStates({});
    setPickingSetup(false);
    setMode("manual");
    setPnl("");
    setDirection(null);
    setTradeDate(todayKey());
    setRr("");
    setEntryTime("");
    setExitTime("");
    setManualHoldMin("");
    setShowHoldOverride(false);
    setReviewHighlight({ field: null, seq: 0 });
    setEntryAt(null);
    setClosedAt(null);
    setPartialExits([]);
    setLinkedHedges([]);
    setRealizedPnl(null);
    setUnrealizedPnl(null);
    setQuantity("1");
    pnlEditedManuallyRef.current = false;
    manualFieldEditsRef.current = {};
    activeTvTradeKeyRef.current = null;
    closedSessionTradeRef.current = false;
    pendingForceSyncRef.current = false;
    brokerTradeIdRef.current = null;
    brokerSourceRef.current = undefined;
    brokerFeesRef.current = null;
    setEntryPrice("");
    setExitPrice("");
    setStopLoss("");
    setTakeProfit("");
    setStopAdjustments([]);
    setMaxProfit("");
    setMaxProfitPrice("");
    setMaxProfitAt(null);
    setMaxLoss("");
    setMaxLossPrice("");
    setMaxLossAt(null);
    setExitReason(null);
    setExitLinkedStopId(null);
    setProfitLeftReasonKey(null);
    setProfitLeftReason("");
    setImportRows(null);
    setImportError(null);
    setCreatedId(null);
    imagesRef.current = [];
    setImages([]);
    setSaving(false);
    setJustSaved(false);
    setSaveError(null);
    planIdRef.current = null;
    planCreatedAtRef.current = null;
  };

  const discardSession = () => {
    discardingRef.current = true;
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    clearAllDraftCaches();
    clearLatestTvSnapshot();
    closedSessionTradeRef.current = false;
    const nextSession = uid("jrn");
    journalSessionRef.current = nextSession;
    setActiveEmbedJournalSession(nextSession);

    const curStep = stepRef.current;
    const curCreatedId = createdIdRef.current;
    const curPlanId = planIdRef.current;

    if (curStep !== "done") {
      const imgIds = new Set<string>(imagesRef.current.map((i) => i.meta.id));
      if (curCreatedId) {
        const entry = useApp.getState().entries.find((e) => e.id === curCreatedId);
        for (const img of entry?.images ?? []) imgIds.add(img.id);
        if (entry?.compareImage) imgIds.add(entry.compareImage.id);
        void useApp.getState().deleteEntry(curCreatedId).catch(() => undefined);
      }
      for (const id of imgIds) {
        dropImageUrl(id);
        void dataStore.deleteImage(id).catch(() => undefined);
      }
      if (curPlanId && !carriedPlanRef.current) {
        void useApp.getState().deletePlan(curPlanId).catch(() => undefined);
      }
    }

    carriedPlanRef.current = false;
    resetFresh();
  };

  const handleAbortAndClose = () => {
    haptic.selection();
    discardSession();
    onClose();
  };

  const hydrateFromDailyPlan = (plan: TradePlan, opts?: { copyOnly?: boolean }) => {
    const cfg = resolveDailyBiasConfig(useApp.getState().settings.dailyBiasConfig);
    if (plan.dailyBias) {
      setDailyBias(
        opts?.copyOnly
          ? { ...emptyDailyBiasAnalysis(cfg), current: { ...plan.dailyBias.current }, updatedAt: Date.now() }
          : plan.dailyBias,
      );
    } else {
      setDailyBias(emptyDailyBiasAnalysis(cfg));
    }
    setSetupQuality(plan.setupQuality ?? null);
    setThesis(stripAutoThesis(plan.thesis));
    setEmotion((plan.emotionalState as (typeof PLAN_EMOTIONS)[number]) || "");
    setEmotionReason(plan.emotionalNote ?? "");
    setInstrument(plan.instrument || DEFAULT_INSTRUMENT);
    setDraw(plan.drawOnLiquidity ?? "");
    if (!opts?.copyOnly) {
      planIdRef.current = plan.id;
      planCreatedAtRef.current = plan.createdAt;
      carriedPlanRef.current = true;
    }
  };

  // Initialize or restore unfinished draft from browser cache when modal opens
  useEffect(() => {
    if (!open) return;
    discardingRef.current = false;
    setCopiedYesterday(false);
    const cached = loadPlanDraftCache(todayKey());
    if (cached) {
      const validStep: StepId =
        cached.step === "plan" || cached.step === "setup" || cached.step === "trade" || cached.step === "chart"
          ? cached.step
          : "plan";
      setStep(validStep);
      setDir(1);
      setDailyBias(
        cached.dailyBias ??
          emptyDailyBiasAnalysis(resolveDailyBiasConfig(useApp.getState().settings.dailyBiasConfig)),
      );
      setSetupQuality(cached.setupQuality ?? null);
      setThesis(stripAutoThesis(cached.thesis));
      setEmotion((cached.emotion as (typeof PLAN_EMOTIONS)[number]) || "");
      setEmotionReason(cached.emotionReason ?? "");
      setWatch(cached.watch ?? []);
      setAutoWatchApplied(Boolean(cached.watch?.length));
      setInstrument(cached.instrument || DEFAULT_INSTRUMENT);
      setDraw(cached.draw ?? "");
      const only = useApp.getState().settings.playbook ?? [];
      setPlaybookId(cached.playbookId || (only.length === 1 ? only[0]!.id : ""));
      setRuleStates(cached.ruleStates ?? {});
      setPickingSetup(false);
      setMode("manual");
      setPnl(cached.pnl ?? "");
      setDirection(cached.direction ?? null);
      setTradeDate(cached.tradeDate || todayKey());
      setRr(cached.rr ?? "");
      setEntryTime(cached.entryTime || "");
      setExitTime(cached.exitTime || "");
      setEntryAt(null);
      setClosedAt(null);
      setPartialExits([]);
      setLinkedHedges([]);
      setRealizedPnl(null);
      setUnrealizedPnl(null);
      setEntryPrice(cached.entryPrice ?? "");
      setExitPrice(cached.exitPrice ?? "");
      setStopLoss(cached.stopLoss ?? "");
      setTakeProfit(cached.takeProfit ?? "");
      setStopAdjustments(cached.stopAdjustments ?? []);
      setMaxProfit(cached.maxProfit ?? "");
      setMaxProfitPrice(cached.maxProfitPrice ?? "");
      setMaxProfitAt(null);
      setMaxLoss(cached.maxLoss ?? "");
      setMaxLossPrice(cached.maxLossPrice ?? "");
      setMaxLossAt(null);
      setExitReason(cached.exitReason ?? null);
      setExitLinkedStopId(cached.exitLinkedStopId ?? null);
      setProfitLeftReasonKey(cached.profitLeftReasonKey ?? null);
      setProfitLeftReason(cached.profitLeftReason ?? "");
      setQuantity(cached.quantity || "1");
      setImages((cached.images ?? []).map((meta) => ({ meta, blob: null })));
      setCreatedId(null);
      setSaving(false);
      setJustSaved(false);
      setSaveError(null);
      setRestoredFromCache(true);
      return;
    }
    resetFresh();
    const existingDayPlan = useApp.getState().dailyPlans[todayKey()];
    if (existingDayPlan) {
      hydrateFromDailyPlan(existingDayPlan);
      const hasPlaybook = (useApp.getState().settings.playbook ?? []).length > 0;
      setStep(hasPlaybook ? "setup" : "trade");
    }
  }, [open]);

  const updateImagesAndCache = (nextImages: UploadItem[]) => {
    setImages(nextImages);
    for (const item of nextImages) {
      if (item.blob) {
        void dataStore.putImage(item.meta.id, item.blob).catch((err) => {
          if (err instanceof DriveSyncError && err.status === 400) {
            toast.error("Couldn't process image", err.message);
          }
        });
      }
    }
  };

  const imagesRef = useRef(images);
  imagesRef.current = images;
  const updateImagesRef = useRef(updateImagesAndCache);
  updateImagesRef.current = updateImagesAndCache;

  const recentEmbedImgRef = useRef<{ sig: string; at: number }>({ sig: "", at: 0 });
  useEffect(() => {
    if (!embedded || !open) return;

    const attachEmbedImage = async (file: File, label: "captured" | "pasted") => {
      const now = Date.now();
      const sig = `${file.size}:${file.type}`;
      if (sig === recentEmbedImgRef.current.sig && now - recentEmbedImgRef.current.at < 800) return;
      recentEmbedImgRef.current = { sig, at: now };

      const current = imagesRef.current;
      if (current.length >= MAX_IMAGES_PER_ENTRY) {
        toast.info(`Already ${MAX_IMAGES_PER_ENTRY} charts attached`, "Remove one before adding another.");
        return;
      }
      try {
        const processed = await processImageFile(file);
        const next = [...imagesRef.current, { meta: processed.meta, blob: processed.blob }].slice(0, MAX_IMAGES_PER_ENTRY);
        imagesRef.current = next;
        updateImagesRef.current(next);
        haptic.success();
        toast.success(label === "pasted" ? "Screenshot pasted" : "Chart captured", `${next.length}/${MAX_IMAGES_PER_ENTRY} attached to this trade.`);
      } catch {
        toast.error("Couldn't attach screenshot");
      }
    };

    const unsubScreenshots = subscribeEmbedScreenshots((file) => {
      void attachEmbedImage(file, "captured");
    });

    const onEmbedPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      if (document.querySelector('[data-paste-target="true"]')) return;
      const data = e.clipboardData;
      if (!data) return;
      const files: File[] = [];
      for (const item of Array.from(data.items ?? [])) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) files.push(f);
        }
      }
      if (files.length === 0) {
        for (const f of Array.from(data.files ?? [])) {
          if (f.type.startsWith("image/")) files.push(f);
        }
      }
      if (files.length === 0) return;
      const target = e.target;
      const isEditableTarget =
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target instanceof HTMLTextAreaElement ||
          (target instanceof HTMLInputElement && target.type !== "file"));
      if (isEditableTarget && data.types?.includes("text/plain")) return;

      e.preventDefault();
      const { hh, mm } = formatNyParts(Date.now());
      files.slice(0, 2).forEach((f, idx) => {
        const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
        const named =
          f.name && !/^image\.(png|jpe?g|gif|webp)$/i.test(f.name)
            ? f
            : new File([f], `Pasted screenshot ${hh}.${mm} NY${idx ? `-${idx + 1}` : ""}.${ext}`, { type: f.type });
        void attachEmbedImage(named, "pasted");
      });
    };

    document.addEventListener("paste", onEmbedPaste);
    return () => {
      unsubScreenshots();
      document.removeEventListener("paste", onEmbedPaste);
    };
  }, [embedded, open]);

  // Live TradingView snapshot sync
  const activeTvTradeKeyRef = useRef<string | null>(null);
  const closedSessionTradeRef = useRef(false);
  const brokerTradeIdRef = useRef<string | null>(null);
  const brokerSourceRef = useRef<"tradingview" | "vest" | undefined>(undefined);
  const brokerFeesRef = useRef<number | null>(null);
  const journalSessionRef = useRef<string>(uid("jrn"));
  const pendingForceSyncRef = useRef(false);
  const tvSyncStateRef = useRef({ instrument, direction, entryPrice, exitPrice, entryTime, exitTime, stopLoss, takeProfit, quantity, pnl, maxProfit, maxLoss, stopAdjustments, exitReason });
  tvSyncStateRef.current = { instrument, direction, entryPrice, exitPrice, entryTime, exitTime, stopLoss, takeProfit, quantity, pnl, maxProfit, maxLoss, stopAdjustments, exitReason };

  const applyTvSnapshotToFields = (snap: TradingViewSnapshot, { force = false }: { force?: boolean } = {}) => {
    const action = resolveStep4SyncAction({
      snap,
      activeTradeKey: activeTvTradeKeyRef.current,
      hasClosedSessionTrade: closedSessionTradeRef.current,
    });
    if (action === "ignore" || action === "preserve-closed") return;
    const resolved = resolveSnapshotLevels(snap);
    const isVerifiedOpen = action === "open";
    const isCurrentSessionClose = action === "close";
    const ed = manualFieldEditsRef.current;
    const activeElId = typeof document !== "undefined" ? document.activeElement?.id ?? null : null;

    if (action === "clear") {
      activeTvTradeKeyRef.current = null;
      closedSessionTradeRef.current = false;
      brokerTradeIdRef.current = null;
      brokerSourceRef.current = undefined;
      brokerFeesRef.current = null;
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-pnl", editedManually: pnlEditedManuallyRef.current })) {
        setPnl("");
      }
      if (!ed.direction) setDirection(null);
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-entry-price", editedManually: ed.entryPrice })) {
        setEntryPrice("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-in", editedManually: ed.entryTime })) {
        setEntryTime("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-exit-price", editedManually: ed.exitPrice })) {
        setExitPrice("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-out", editedManually: ed.exitTime })) {
        setExitTime("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-sl", editedManually: ed.stopLoss })) {
        setStopLoss("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-tp", editedManually: ed.takeProfit })) {
        setTakeProfit("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-qty", editedManually: ed.quantity })) {
        setQuantity("1");
      }
      if (!ed.exitReason) {
        setExitReason(null);
        setExitLinkedStopId(null);
      }
      setEntryAt(null);
      setClosedAt(null);
      setPartialExits([]);
      setLinkedHedges([]);
      setRealizedPnl(null);
      setUnrealizedPnl(null);
      setRr("");
      setMaxProfit("");
      setMaxProfitPrice("");
      setMaxProfitAt(null);
      setMaxLoss("");
      setMaxLossPrice("");
      setMaxLossAt(null);
      setStopAdjustments((prev) => prev.filter((a) => a.source !== "tradingview"));
      return;
    }

    const nextTradeKey =
      isVerifiedOpen && (resolved.entryPrice !== null || resolved.instrument)
        ? `${resolved.instrument ?? ""}:${resolved.direction ?? ""}:${resolved.entryPrice ?? ""}:${resolved.entryTime ?? ""}`
        : null;
    if (isVerifiedOpen && nextTradeKey && ((activeTvTradeKeyRef.current && nextTradeKey !== activeTvTradeKeyRef.current) || closedSessionTradeRef.current)) {
      closedSessionTradeRef.current = false;
      pnlEditedManuallyRef.current = false;
      manualFieldEditsRef.current = {};
      setPnl("");
      setRr("");
      setExitPrice("");
      setExitTime("");
      setEntryAt(null);
      setClosedAt(null);
      setPartialExits([]);
      setLinkedHedges([]);
      setRealizedPnl(null);
      setUnrealizedPnl(null);
      setStopLoss("");
      setTakeProfit("");
      setStopAdjustments([]);
      setMaxProfit("");
      setMaxProfitPrice("");
      setMaxProfitAt(null);
      setMaxLoss("");
      setMaxLossPrice("");
      setMaxLossAt(null);
      setExitReason(null);
      setExitLinkedStopId(null);
      setProfitLeftReasonKey(null);
      setProfitLeftReason("");
    }
    if (nextTradeKey) activeTvTradeKeyRef.current = nextTradeKey;
    if (isCurrentSessionClose) closedSessionTradeRef.current = true;
    if (resolved.brokerTradeId) brokerTradeIdRef.current = resolved.brokerTradeId;
    if (resolved.brokerSource) brokerSourceRef.current = resolved.brokerSource;
    if (resolved.fees != null) brokerFeesRef.current = resolved.fees;

    const cur = tvSyncStateRef.current;
    if (force) {
      pnlEditedManuallyRef.current = false;
      manualFieldEditsRef.current = {};
    }

    if (resolved.instrument && (force || !ed.instrument)) {
      setInstrument(resolved.instrument);
    }
    if (resolved.direction && (force || !ed.direction)) {
      setDirection(resolved.direction);
    }
    if (resolved.entryPrice !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-entry-price", editedManually: ed.entryPrice, force })) {
      setEntryPrice(String(resolved.entryPrice));
    }
    if (resolved.entryTime && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-in", editedManually: ed.entryTime, force })) {
      setEntryTime(resolved.entryTime);
    }
    if (resolved.entryAt != null) setEntryAt(resolved.entryAt);
    if (isCurrentSessionClose) {
      if (resolved.closedAt != null) setClosedAt(resolved.closedAt);
      if (resolved.exitPrice !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-exit-price", editedManually: ed.exitPrice, force })) {
        setExitPrice(String(resolved.exitPrice));
      }
      if (resolved.exitTime && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-out", editedManually: ed.exitTime, force })) {
        setExitTime(resolved.exitTime);
      }
    } else if (isVerifiedOpen) {
      setClosedAt(null);
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-exit-price", editedManually: ed.exitPrice })) {
        setExitPrice("");
      }
      if (shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-out", editedManually: ed.exitTime })) {
        setExitTime("");
      }
    }
    setPartialExits(resolved.partialExits);
    setLinkedHedges(resolved.linkedHedges);
    setRealizedPnl(resolved.realizedPnl);
    setUnrealizedPnl(resolved.unrealizedPnl);

    if (resolved.takeProfit !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-tp", editedManually: ed.takeProfit, force })) {
      setTakeProfit(String(resolved.takeProfit));
    }
    if (resolved.quantity !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-qty", editedManually: ed.quantity, force })) {
      setQuantity(String(resolved.quantity));
    }
    if (resolved.pnl !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-pnl", editedManually: pnlEditedManuallyRef.current, force })) {
      setPnl(String(Math.round(resolved.pnl * 100) / 100));
    }
    if (resolved.maxProfit !== null && resolved.maxProfit > 0) {
      const prevMax = cur.maxProfit.trim() ? Number(cur.maxProfit) : 0;
      if (force || resolved.maxProfit > prevMax) {
        setMaxProfit(String(Math.round(resolved.maxProfit * 100) / 100));
        if (resolved.maxProfitPrice !== null) setMaxProfitPrice(String(resolved.maxProfitPrice));
        if (resolved.maxProfitAt !== null) setMaxProfitAt(resolved.maxProfitAt);
      }
    }
    if (resolved.maxLoss !== null && resolved.maxLoss > 0) {
      const prevLoss = cur.maxLoss.trim() ? Number(cur.maxLoss) : 0;
      if (force || resolved.maxLoss > prevLoss) {
        setMaxLoss(String(Math.round(resolved.maxLoss * 100) / 100));
        if (resolved.maxLossPrice !== null) setMaxLossPrice(String(resolved.maxLossPrice));
        if (resolved.maxLossAt !== null) setMaxLossAt(resolved.maxLossAt);
      }
    }
    if (resolved.stopLoss !== null || resolved.stopHistory.length > 0) {
      const latestSl = resolved.stopLoss ?? resolved.stopHistory[resolved.stopHistory.length - 1]?.price ?? null;
      const prevSlNum = parsePrice(cur.stopLoss);
      if (
        latestSl !== null &&
        shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-sl", editedManually: ed.stopLoss, force }) &&
        (force || !cur.stopLoss.trim() || (prevSlNum !== null && Math.abs(prevSlNum - latestSl) > 1e-6))
      ) {
        setStopLoss(String(latestSl));
      }
      setStopAdjustments((prev) =>
        mergeTvStopHistory(prev, {
          stopHistory: resolved.stopHistory,
          stopLoss: resolved.stopLoss,
          prevFieldSl: prevSlNum,
          direction: resolved.direction ?? cur.direction,
          entryPrice: resolved.entryPrice ?? parsePrice(cur.entryPrice),
        }),
      );
    }
    if (resolved.exitPrice !== null && (force || !ed.exitReason)) {
      const inferred = inferExitReason({
        exitPrice: resolved.exitPrice,
        entryPrice: resolved.entryPrice ?? parsePrice(cur.entryPrice),
        stopLoss: resolved.stopLoss ?? parsePrice(cur.stopLoss),
        takeProfit: resolved.takeProfit ?? parsePrice(cur.takeProfit),
        stopAdjustments: cur.stopAdjustments,
        sourceReason: resolved.exitOrderType,
      });
      if (inferred) {
        setExitReason(inferred.exitReason);
        setExitLinkedStopId(inferred.exitLinkedStopId);
      }
    }
  };

  useEffect(() => {
    if (!embedded) return;
    const onDiscard = () => {
      discardSession();
      onResetFlowRef.current?.("discard");
    };
    window.addEventListener("edgebook:discard-trade-draft", onDiscard);
    return () => window.removeEventListener("edgebook:discard-trade-draft", onDiscard);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [embedded]);

  useEffect(() => {
    if (!embedded || !open || discardingRef.current || step !== "trade") return;
    setActiveEmbedJournalSession(journalSessionRef.current);
    postToEmbedHost("edgebook:request-tv-state", { sessionId: journalSessionRef.current });
    return subscribeEmbedTvSnapshot((snap) => {
      if (discardingRef.current) return;
      const snapSessionId = (snap as TradingViewSnapshot & { sessionId?: string }).sessionId;
      if (snapSessionId && snapSessionId !== journalSessionRef.current) return;
      const action = resolveStep4SyncAction({
        snap,
        activeTradeKey: activeTvTradeKeyRef.current,
        hasClosedSessionTrade: closedSessionTradeRef.current,
      });
      const isSessionTrade = action === "open" || action === "close";
      const forced = pendingForceSyncRef.current;
      if (forced) pendingForceSyncRef.current = false;
      applyTvSnapshotToFields(snap, { force: forced });
      if (forced) {
        if (isSessionTrade) toast.success("Synced from TradingView");
        else if (action !== "preserve-closed") toast.info("No active trade on TradingView");
      }
    });
  }, [embedded, open, step]);

  const effectivePhase: SyncPhase =
    saving || syncStatus.phase === "saving"
      ? "saving"
      : syncStatus.phase === "syncing"
        ? "syncing"
        : syncStatus.phase === "failed"
          ? "failed"
          : syncStatus.phase === "saved"
            ? "saved"
            : "synced";

  useEffect(() => {
    if (!embedded || !open) return;
    postToEmbedHost("edgebook:state", { step, attachedCount: images.length, syncPhase: effectivePhase });
  }, [embedded, open, step, images.length, effectivePhase]);

  useEffect(() => {
    if (!open || discardingRef.current || createdId || step === "autopsy" || step === "done") return;
    if (draftSaveTimerRef.current !== null) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      if (discardingRef.current) return;
      savePlanDraftCache({
        date: todayKey(),
        updatedAt: Date.now(),
        step: step === "plan" || step === "setup" || step === "trade" || step === "chart" ? step : "plan",
        thesis,
        dailyBias,
        setupQuality,
        emotion,
        emotionReason,
        newsAnswer: null,
        newsEvents: [],
        watch,
        instrument,
        draw,
        playbookId,
        ruleStates,
        pnl,
        direction,
        tradeDate,
        rr,
        entryTime,
        exitTime,
        entryPrice,
        exitPrice,
        stopLoss,
        takeProfit,
        quantity,
        images: images.map((i) => i.meta),
        stopAdjustments,
        maxProfit,
        maxProfitPrice,
        maxLoss,
        maxLossPrice,
        exitReason,
        exitLinkedStopId,
        profitLeftReasonKey,
        profitLeftReason,
      });
    }, 150);
    return () => {
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
      }
    };
  }, [
    open,
    createdId,
    step,
    thesis,
    dailyBias,
    setupQuality,
    emotion,
    emotionReason,
    watch,
    instrument,
    draw,
    playbookId,
    ruleStates,
    pnl,
    direction,
    tradeDate,
    rr,
    entryTime,
    exitTime,
    entryPrice,
    exitPrice,
    stopLoss,
    takeProfit,
    quantity,
    images,
    stopAdjustments,
    maxProfit,
    maxProfitPrice,
    maxLoss,
    maxLossPrice,
    exitReason,
    exitLinkedStopId,
    profitLeftReasonKey,
    profitLeftReason,
  ]);

  /* ---------------- gating + quiet hints per step ---------------- */
  const pnlText = pnl.trim();
  const pnlValue = pnlText === "" ? NaN : Number(pnlText);
  const pnlInvalid = pnlText !== "" && !Number.isFinite(pnlValue);
  const isPnlNegative = pnlText.startsWith("-");
  const setPnlSign = (neg: boolean) => {
    haptic.selection();
    pnlEditedManuallyRef.current = true;
    setPnl((prev) => {
      const t = prev.trim();
      const unsigned = t.replace(/^-/, "");
      if (neg) return unsigned ? `-${unsigned}` : "-";
      return unsigned;
    });
  };
  const togglePnlSign = () => setPnlSign(!isPnlNegative);
  const quantityValue = quantity.trim() === "" ? NaN : Number(quantity);
  const quantityOk = Number.isFinite(quantityValue) && quantityValue > 0;
  const entryN = parsePrice(entryPrice),
    exitN = parsePrice(exitPrice),
    stopN = parsePrice(stopLoss),
    targetN = parsePrice(takeProfit);
  const isLong = direction === "long";
  const levelNote = (() => {
    if (!direction || entryN === null) return null;
    if (stopN !== null && (isLong ? stopN >= entryN : stopN <= entryN)) return `Stop sits ${isLong ? "below" : "above"} entry.`;
    if (targetN !== null && (isLong ? targetN <= entryN : targetN >= entryN)) return `Target sits ${isLong ? "above" : "below"} entry.`;
    return null;
  })();
  const riskPts = entryN !== null && stopN !== null ? Math.abs(entryN - stopN) : null;
  const rewardPts = entryN !== null && targetN !== null ? Math.abs(targetN - entryN) : null;
  const movePts = direction && entryN !== null && exitN !== null ? (isLong ? exitN - entryN : entryN - exitN) : null;
  const directionPnlMismatch = (() => {
    if (!direction || movePts === null || !Number.isFinite(pnlValue) || pnlValue === 0 || movePts === 0) return null;
    if (movePts > 0 && pnlValue < 0) {
      return `${direction === "long" ? "Long" : "Short"} with +${fmtPts(Math.abs(movePts))} pts usually nets a profit — check P&L sign or fees.`;
    }
    if (movePts < 0 && pnlValue > 0) {
      return `${direction === "long" ? "Long" : "Short"} with \u2212${fmtPts(Math.abs(movePts))} pts usually nets a loss — check P&L sign or direction.`;
    }
    return null;
  })();
  const realizedR = movePts !== null && riskPts !== null && riskPts > 0 ? movePts / riskPts : null;
  const exactHold = exitN !== null ? formatHoldDurationMs(entryAt, closedAt) : null;
  const timeHeldMin = entryTime.trim() && exitTime.trim() ? minutesBetween(entryTime, exitTime) : null;
  const autoHoldMin = exitN !== null ? exactHold?.minutes ?? timeHeldMin : timeHeldMin;
  const parsedManualHold = manualHoldMin.trim() ? Number(manualHoldMin) : null;
  const effectiveHoldMinutes =
    parsedManualHold !== null && Number.isFinite(parsedManualHold) && parsedManualHold >= 0
      ? Math.round(parsedManualHold)
      : autoHoldMin;
  const holdDurationLabel =
    parsedManualHold !== null && Number.isFinite(parsedManualHold) && parsedManualHold >= 0
      ? fmtHeld(Math.round(parsedManualHold))
      : exactHold?.label ?? (autoHoldMin !== null ? fmtHeld(autoHoldMin) : null);
  const isValidExitTime = (candidate: string): boolean => {
    if (!entryTime.trim() || !candidate.trim()) return true;
    const toSecs = (t: string) => {
      const [h = 0, m = 0, s = 0] = t.split(":").map(Number);
      return h * 3600 + m * 60 + s;
    };
    const a = toSecs(entryTime);
    const b = toSecs(candidate);
    if (b >= a) return true;
    // Allow midnight crossing (e.g. 23:57 -> 00:03 or overnight sessions)
    if (a >= 18 * 3600 && b <= 12 * 3600) return true;
    return false;
  };
  const levelStats = [
    riskPts !== null ? { k: "Risk", v: `${fmtPts(riskPts)} pts` } : null,
    rewardPts !== null ? { k: "Reward", v: `${fmtPts(rewardPts)} pts` } : null,
    riskPts !== null && riskPts > 0 && rewardPts !== null ? { k: "R : R", v: `1 : ${(rewardPts / riskPts).toFixed(1)}` } : null,
    realizedR !== null
      ? {
          k: "Realized",
          v: `${realizedR > 0 ? "+" : realizedR < 0 ? "−" : ""}${Math.abs(realizedR).toFixed(2)}R`,
          tone: realizedR > 0 ? ("profit" as const) : realizedR < 0 ? ("loss" as const) : undefined,
        }
      : null,
  ].filter((x): x is { k: string; v: string; tone?: "profit" | "loss" } => x !== null);
  const manualR = rr.trim() !== "" && Number.isFinite(Number(rr)) ? Number(rr) : null;
  const stepQuantity = (delta: number) => {
    manualFieldEditsRef.current.quantity = true;
    setQuantity((prev) => {
      const n = Number(prev);
      const base = Number.isFinite(n) ? n : 0;
      return String(Math.max(1, Math.round((base + delta) * 100) / 100));
    });
  };

  const gate: { ok: boolean; hint: string | null } = (() => {
    switch (step) {
      case "plan":
        if (!thesis.trim() && !hasBiasInput) return { ok: false, hint: "Select bias or write a read" };
        return { ok: true, hint: null };
      case "setup":
        if (!playbookId) return { ok: false, hint: "Choose a setup" };
        return { ok: true, hint: skippedRules > 0 ? `${skippedRules} unchecked` : null };
      case "trade":
        if (mode === "import") return importRows?.length ? { ok: true, hint: null } : { ok: false, hint: "Choose a CSV" };
        if (!pnlText) return { ok: false, hint: "Enter P&L" };
        if (pnlInvalid) return { ok: false, hint: "Numbers only" };
        if (!direction) return { ok: false, hint: "Choose direction" };
        if (!quantityOk) return { ok: false, hint: "Enter quantity" };
        return { ok: true, hint: null };
      case "chart":
        return { ok: true, hint: null };
      case "autopsy":
        return autopsy.ready ? { ok: true, hint: null } : { ok: false, hint: autopsy.hint };
      default:
        return { ok: true, hint: null };
    }
  })();

  /* ---------------- persistence ---------------- */
  const buildPlan = (): TradePlan => {
    const frozenBias = ensureInitialSnapshot(dailyBias, thesis);
    const hasStructuredBias = hasDailyBiasContent(frozenBias.current) || Boolean(frozenBias.initialSnapshot);
    return {
      id: (planIdRef.current ??= uid(`pl-${Date.now().toString(36)}`)),
      date: todayKey(),
      challengeId: useApp.getState().settings.primaryChallengeId ?? challenges[0]?.id ?? undefined,
      playbookId: playbookId || undefined,
      playbookName: selectedPlaybook?.name,
      playbookVersion: selectedPlaybook?.version,
      setupQuality: setupQuality ?? null,
      killZone: todaysPlan?.killZone ?? detectNyKillZone(),
      instrument: finalInstrument || undefined,
      bias: inferPlanBiasFromDailyBias(frozenBias.current),
      thesis: thesis.trim() || synthesizeThesisFromDailyBias(frozenBias.current),
      drawOnLiquidity: frozenBias.current.delivery?.drawOnLiquidity?.trim() || draw.trim() || undefined,
      invalidation: frozenBias.current.delivery?.invalidation?.trim() || undefined,
      expectedSetup: selectedPlaybook?.name,
      emotionalState: emotion || undefined,
      emotionalNote: emotionReason.trim() || undefined,
      watchMistakes: watch.length ? watch : undefined,
      maxLoss: dayLimit ?? undefined,
      newsEvents: autoPlanNewsEvents,
      rules: rules.map((r, i) => ({
        label: r.text ? `Rule ${i + 1}: ${r.text}` : `Rule ${i + 1}`,
        state: ruleStates[String(i)] === "ready" ? "ready" : "skipped",
        note: r.description,
      })),
      preTradeScreenshotIds: images.map((i) => i.meta.id),
      dailyBias: hasStructuredBias ? frozenBias : undefined,
      status: "executed",
      createdAt: (planCreatedAtRef.current ??= Date.now()),
      updatedAt: Date.now(),
    };
  };

  const challengeId = () => useApp.getState().settings.primaryChallengeId ?? challenges[0]?.id ?? undefined;

  const draftFromEntry = (live: JournalEntry, patch: Partial<EntryDraft>): EntryDraft => ({
    date: live.date,
    pnl: live.pnl,
    rr: live.rr,
    instrument: live.instrument,
    direction: live.direction,
    setup: live.setup,
    setupId: live.setupId,
    setupQuality: live.setupQuality ?? null,
    notes: live.notes,
    images: live.images,
    videos: live.videos,
    compareImage: live.compareImage,
    challengeId: live.challengeId,
    tradeNumber: live.tradeNumber ?? null,
    entryTime: live.entryTime,
    exitTime: live.exitTime,
    entryPrice: live.entryPrice,
    exitPrice: live.exitPrice,
    stopLoss: live.stopLoss,
    initialStopLoss: live.initialStopLoss,
    stopAdjustments: live.stopAdjustments,
    takeProfit: live.takeProfit,
    maxProfit: live.maxProfit,
    maxProfitPrice: live.maxProfitPrice,
    maxProfitAt: live.maxProfitAt,
    maxLoss: live.maxLoss,
    maxLossPrice: live.maxLossPrice,
    maxLossAt: live.maxLossAt,
    exitReason: live.exitReason,
    exitLinkedStopId: live.exitLinkedStopId,
    profitLeftReasonKey: live.profitLeftReasonKey,
    profitLeftReason: live.profitLeftReason,
    quantity: live.quantity,
    ...patch,
  });

  const saveTrade = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      const plan = buildPlan();
      carriedPlanRef.current = true;
      const planWrite = useApp.getState().saveDailyPlan(plan);
      if (plan.dailyBias?.current) {
        const learnedCfg = recordConfirmedBiasLearning(dailyBiasConfig, plan.dailyBias.current);
        if (learnedCfg !== dailyBiasConfig) {
          void useApp.getState().updateSettings({ dailyBiasConfig: learnedCfg });
        }
      }
      if (mode === "manual") {
        const live = createdId ? useApp.getState().entries.find((e) => e.id === createdId) : undefined;
        const blobs = new Map<string, Blob>();
        for (const item of images) if (item.blob) blobs.set(item.meta.id, item.blob);
        const trail = summarizeStopTrail(stopAdjustments, direction, entryN);
        const leftOptLabel = profitLeftReasonKey ? profitLeftReasonOption(profitLeftReasonKey)?.label : null;
        const leftCombinedReason = [leftOptLabel, profitLeftReason.trim() || null].filter(Boolean).join(" · ");
        const effectiveDate = tradeDate <= todayKey() ? tradeDate : todayKey();
        const draft: EntryDraft = {
          date: effectiveDate,
          pnl: Math.round(pnlValue * 100) / 100,
          rr: manualR ?? (realizedR !== null ? Math.round(realizedR * 100) / 100 : null),
          instrument: finalInstrument,
          direction,
          setup: selectedPlaybook?.name ?? "",
          setupId: playbookId || undefined,
          setupQuality: setupQuality ?? null,
          notes: live?.notes || "",
          images: images.length ? images.map((i) => i.meta) : (live?.images ?? []),
          videos: live?.videos ?? [],
          compareImage: live?.compareImage,
          challengeId: challengeId(),
          planId: plan.id,
          planDate: effectiveDate,
          incomplete: true,
          entryTime: entryTime.trim() || undefined,
          exitTime: exitTime.trim() || undefined,
          entryPrice: entryN,
          exitPrice: exitN,
          stopLoss: stopN,
          initialStopLoss: trail.initialSl ?? stopN,
          stopAdjustments: stopAdjustments.length ? stopAdjustments : undefined,
          takeProfit: targetN,
          maxProfit: maxProfit.trim() ? Number(maxProfit) : null,
          maxProfitPrice: maxProfitPrice.trim() ? Number(maxProfitPrice) : null,
          maxProfitAt: maxProfitAt ?? null,
          maxLoss: maxLoss.trim() ? Number(maxLoss) : null,
          maxLossPrice: maxLossPrice.trim() ? Number(maxLossPrice) : null,
          maxLossAt: maxLossAt ?? null,
          exitReason: exitReason ?? null,
          exitLinkedStopId: exitLinkedStopId ?? null,
          profitLeftReasonKey: profitLeftReasonKey ?? null,
          profitLeftReason: profitLeftReason.trim() || null,
          quantity: quantityValue,
          partialExits: partialExits.length ? partialExits : undefined,
          linkedHedges: linkedHedges.length ? linkedHedges : undefined,
          realizedPnl,
          unrealizedPnl,
          brokerTradeId: brokerTradeIdRef.current ?? undefined,
          brokerSource: brokerSourceRef.current,
          fees: brokerFeesRef.current,
          holdDuration: holdDurationLabel ?? live?.holdDuration ?? null,
          holdMinutes: effectiveHoldMinutes ?? live?.holdMinutes ?? null,
          ...(trail.movedCount > 0 || leftCombinedReason
            ? {
                review: {
                  ...live?.review,
                  execution: {
                    ...live?.review?.execution,
                    ...(trail.movedCount > 0
                      ? { movedStop: true, movedStopReason: trail.summaryText ?? live?.review?.execution?.movedStopReason }
                      : {}),
                    ...(leftCombinedReason
                      ? { exitedEarly: true, exitedEarlyReason: leftCombinedReason }
                      : {}),
                  },
                },
              }
            : {}),
          preTradeChecklist: rules.length
            ? rules.map((r, i) => ({
                label: r.text || `Rule ${i + 1}`,
                description: r.description,
                confirmed: ruleStates[String(i)] === "ready",
              }))
            : undefined,
        };
        const saved = live
          ? await useApp.getState().updateEntry(live.id, draft, blobs)
          : await useApp.getState().createEntry(draft, blobs);
        await planWrite;
        setCreatedId(saved.id);
      } else if (importRows?.length) {
        const created = await useApp.getState().createEntries(
          importRows.map((row, i) => ({
            date: row.date,
            pnl: row.pnl,
            rr: row.rr,
            instrument: row.instrument?.trim() && row.instrument.trim() !== "—" ? row.instrument : DEFAULT_INSTRUMENT,
            direction: row.direction,
            setup: row.setup || selectedPlaybook?.name || "",
            setupId: row.setup ? undefined : playbookId || undefined,
            setupQuality: setupQuality ?? null,
            notes: row.notes,
            entryTime: row.entryTime ?? undefined,
            images: [] as JournalEntry["images"],
            challengeId: challengeId(),
            planId: i === 0 ? plan.id : undefined,
            reviewStatus: "not_reviewed" as const,
          })),
        );
        await planWrite;
        setCreatedId(created[0]?.id ?? null);
      } else {
        await planWrite;
      }
      clearPlanDraftCache();
      clearLatestTvSnapshot();
      closedSessionTradeRef.current = false;
      const nextSession = uid("jrn");
      journalSessionRef.current = nextSession;
      setActiveEmbedJournalSession(nextSession);
      postToEmbedHost("edgebook:trade-saved");
      setRestoredFromCache(false);
      haptic.success();
      setJustSaved(true);
      await new Promise((r) => window.setTimeout(r, 420));
      setJustSaved(false);
      go("chart");
    } catch {
      setSaveError("Couldn't save — try again.");
    } finally {
      setSaving(false);
    }
  };

  const loadImportFile = async (file: File) => {
    setImportError(null);
    try {
      const text = await file.text();
      await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      const { parseTradesCsv } = await import("@/lib/csv-import");
      const result = parseTradesCsv(text);
      if (result.error) {
        setImportError(result.error);
        setImportRows(null);
        return;
      }
      if (result.rows.length === 0) {
        setImportError("No valid rows found.");
        return;
      }
      setImportRows(
        result.rows.map((r) => ({
          date: r.date,
          pnl: r.pnl,
          rr: r.rr,
          instrument: r.instrument,
          direction: r.direction,
          setup: r.setup,
          notes: r.notes,
          entryTime: r.entryTime,
        })),
      );
    } catch {
      setImportError("Couldn't read that file.");
    }
  };

  const saveCharts = async () => {
    const live = createdId ? useApp.getState().entries.find((e) => e.id === createdId) : undefined;
    if (!live) {
      go("autopsy");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const blobs = new Map<string, Blob>();
      for (const item of images) if (item.blob) blobs.set(item.meta.id, item.blob);

      await useApp.getState().updateEntryFast(
        live.id,
        draftFromEntry(live, { images: images.map((i) => i.meta) }),
        blobs,
      );
      go("autopsy");
    } catch {
      setSaveError("Couldn't save chart — try again.");
    } finally {
      setSaving(false);
    }
  };

  const completeAutopsy = async () => {
    if (!(await autopsy.submit())) return;
    setSaving(true);
    try {
      await Promise.allSettled([flushOfflineImages()]);
      await useApp.getState().retryDriveSync({ silent: true }).catch(() => undefined);

      clearAllDraftCaches();
      if (embedded) {
        discardingRef.current = true;
        resetFresh();
        postToEmbedHost("edgebook:finish-and-collapse");
        onResetFlowRef.current?.("finish");
      } else {
        go("done");
      }
    } finally {
      setSaving(false);
    }
  };

  const finishIncomplete = () => {
    haptic.selection();
    clearAllDraftCaches();
    if (embedded) {
      discardingRef.current = true;
      resetFresh();
      postToEmbedHost("edgebook:finish-and-collapse");
      onResetFlowRef.current?.("finish");
    } else {
      go("done");
    }
  };

  const onContinue = () => {
    if (!gate.ok || saving) return;
    if (step === "plan") {
      const frozen = ensureInitialSnapshot(dailyBias, thesis);
      if (frozen !== dailyBias) setDailyBias(frozen);
      carriedPlanRef.current = true;
      void useApp.getState().saveDailyPlan(buildPlan());
      go(next(step));
    } else if (step === "setup") go(next(step));
    else if (step === "trade") void saveTrade();
    else if (step === "chart") void saveCharts();
    else if (step === "autopsy") void completeAutopsy();
    else handleAbortAndClose();
  };

  const continueLabel =
    step === "trade"
      ? mode === "import" && importRows
        ? `Import ${importRows.length}`
        : "Save trade"
      : step === "autopsy"
        ? "Finish"
        : step === "done"
          ? "Done"
          : "Continue";
  const back = step === "plan" || step === "done" ? null : step === "chart" ? (mode === "manual" ? "trade" : null) : step === "autopsy" ? "chart" : prev(step);

  const triggerMissingFieldPulse = () => {
    if (step === "autopsy") {
      if (autopsy.firstUnanswered) {
        haptic.error();
        setReviewHighlight((prev) => ({ field: autopsy.firstUnanswered, seq: prev.seq + 1 }));
      }
      return;
    }
    if (step !== "trade" || mode !== "manual") return;
    if (!pnlText || pnlInvalid) {
      haptic.error();
      setPnlPulseSeq((n) => n + 1);
      document.getElementById("flow-pnl")?.focus();
    } else if (!direction) {
      haptic.error();
      setDirPulseSeq((n) => n + 1);
      const dirBtn = document.querySelector<HTMLButtonElement>("#flow-direction-control button");
      dirBtn?.focus();
    }
  };

  const continueRef = useRef(onContinue);
  continueRef.current = onContinue;
  const pulseRef = useRef(triggerMissingFieldPulse);
  pulseRef.current = triggerMissingFieldPulse;
  const gateOkRef = useRef(gate.ok);
  gateOkRef.current = gate.ok;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    if (!open || lockOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        if (!gateOkRef.current && (stepRef.current === "trade" || stepRef.current === "autopsy")) {
          pulseRef.current();
        } else {
          continueRef.current();
        }
        return;
      }
      if (stepRef.current === "trade" && modeRef.current === "manual" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const t = e.target as HTMLElement | null;
        const editing = Boolean(t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT"));
        if (!editing) {
          if (e.key === "l" || e.key === "L") {
            e.preventDefault();
            haptic.selection();
            manualFieldEditsRef.current.direction = true;
            setDirection("long");
          } else if (e.key === "s" || e.key === "S") {
            e.preventDefault();
            haptic.selection();
            manualFieldEditsRef.current.direction = true;
            setDirection("short");
          }
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, lockOpen]);

  const isOffline = syncState === "offline-cached";

  const rail: Rail = {
    steps: order.filter((s) => s !== "done").map((id) => ({ id, label: RAIL_LABEL[id] })),
    current: step,
    aside: (
      <div className="relative flex items-end justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-medium tracking-[-0.01em] text-ink/75 dark:text-white/70">{weekdayLong(today)}</p>
          <p className="mt-0.5 text-[12px] text-ink/45 dark:text-white/40">{formatDateMedium(today)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {!createdId && (
            <div className="relative">
              <button
                type="button"
                aria-label="Draft options"
                aria-expanded={railMenuOpen}
                title="Draft options"
                onClick={() => {
                  haptic.selection();
                  setRailMenuOpen((v) => !v);
                  setConfirmReset(false);
                }}
                className="grid h-7 w-7 place-items-center rounded-full border border-white/[0.07] bg-white/[0.03] text-muted transition-colors hover:border-white/[0.14] hover:text-ink"
              >
                <svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden>
                  <circle cx="3.5" cy="8" r="1.3" />
                  <circle cx="8" cy="8" r="1.3" />
                  <circle cx="12.5" cy="8" r="1.3" />
                </svg>
              </button>
              {railMenuOpen && (
                <div
                  role="menu"
                  className="absolute bottom-9 right-0 z-30 min-w-[136px] rounded-[14px] border border-white/[0.1] bg-[#16161d]/95 p-1 shadow-[0_14px_32px_-8px_rgba(0,0,0,0.7)] backdrop-blur-xl"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (!confirmReset) {
                        setConfirmReset(true);
                        return;
                      }
                      for (const item of images) {
                        void dataStore.deleteImage(item.meta.id).catch(() => undefined);
                      }
                      setRailMenuOpen(false);
                      setConfirmReset(false);
                      resetFresh();
                    }}
                    className={cn(
                      "flex w-full items-center justify-between rounded-[10px] px-2.5 py-2 text-left text-[12px] font-medium transition-colors",
                      confirmReset
                        ? "bg-[#FF453A]/15 text-[#FF453A]"
                        : "text-muted hover:bg-white/[0.06] hover:text-ink",
                    )}
                  >
                    <span>{confirmReset ? "Confirm reset" : "Reset draft"}</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    ),
  };

  const hintText = saveError ?? autopsy.error ?? gate.hint;
  const hintTone = saveError || autopsy.error ? "warn" : "muted";
  const inlineLock = embedded && lockOpen;

  const syncLabel: Record<SyncPhase, string> = {
    saving: "Saving",
    saved: "Saved",
    syncing: "Syncing",
    synced: "Synced",
    failed: "Failed",
  };

  const syncDotClass =
    effectivePhase === "saving" || effectivePhase === "syncing"
      ? "animate-pulse bg-gold-strong"
      : effectivePhase === "failed"
        ? "bg-loss"
        : effectivePhase === "saved"
          ? "bg-gold"
          : "bg-profit";

  const syncBadge = embedded ? (
    effectivePhase === "failed" ? (
      <button
        type="button"
        data-testid="qp-sync-status"
        data-sync-phase={effectivePhase}
        onClick={() => {
          haptic.selection();
          setSaveError(null);
          void useApp.getState().retryDriveSync();
        }}
        title={syncStatus.message ? `${syncStatus.message} — Click to retry` : "Sync failed — Click to retry"}
        className="inline-flex h-6 items-center gap-1.5 rounded-full border border-loss/35 bg-loss/10 px-2 text-[10.5px] font-semibold text-loss transition-colors hover:bg-loss/16 active:scale-95"
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", syncDotClass)} aria-hidden />
        <span>{syncLabel[effectivePhase]}</span>
      </button>
    ) : (
      <span
        role="status"
        aria-live="polite"
        data-testid="qp-sync-status"
        data-sync-phase={effectivePhase}
        title={syncStatus.message ?? "Saved locally and synced with Google Drive"}
        className={cn(
          "inline-flex h-6 items-center gap-1.5 rounded-full border px-2 text-[10.5px] font-medium transition-colors",
          effectivePhase === "saving" || effectivePhase === "syncing"
            ? "border-gold/35 bg-gold/10 text-gold-deep dark:text-gold"
            : effectivePhase === "saved"
              ? "border-line-strong bg-ink/[0.04] text-muted"
              : "border-profit/25 bg-profit/[0.08] text-profit",
        )}
      >
        <span className={cn("h-1.5 w-1.5 rounded-full", syncDotClass)} aria-hidden />
        <span>{syncLabel[effectivePhase]}</span>
      </span>
    )
  ) : null;

  const tradeModeControl =
    step === "trade" && !createdId && !inlineLock ? (
      <Segmented
        layoutId="trade-mode-seg"
        compact
        label="Entry mode"
        value={mode}
        onChange={(m) => {
          setMode(m);
          setSaveError(null);
        }}
        options={[
          { id: "manual", label: "Manual" },
          { id: "import", label: "Import" },
        ]}
      />
    ) : null;

  const sheet = (
    <SheetFrame
      embedded={embedded}
      rail={rail}
      onClose={handleAbortAndClose}
      onBack={inlineLock ? undefined : back ? () => go(back) : undefined}
      headerRight={
        tradeModeControl || syncBadge ? (
          <div className="flex items-center gap-2">
            {tradeModeControl}
            {syncBadge}
          </div>
        ) : undefined
      }
      hint={
        inlineLock ? null : step === "done" ? null : (
          (saveError || autopsy.error || (embedded && images.length > 0 && step !== "chart")) ? (
            <div className="flex min-w-0 items-center gap-2">
              {(saveError || autopsy.error) && <Hint text={saveError ?? autopsy.error} tone="warn" />}
              {embedded && images.length > 0 && step !== "chart" && (
                <span className="shrink-0 rounded-full bg-[#30D158]/14 px-2 py-0.5 text-[10.5px] font-semibold text-[#30D158]">
                  {images.length}/2
                </span>
              )}
            </div>
          ) : null
        )
      }
      actions={
        inlineLock ? (
          <>
            <QuietButton onClick={handleAbortAndClose}>Done</QuietButton>
            <PrimaryButton shortcut={false} disabled={!lockChecked} onClick={() => setLockAck(true)}>
              {thirdTrade ? "Proceed" : "Continue"}
            </PrimaryButton>
          </>
        ) : (
          <>
            {step === "chart" && (
              <QuietButton disabled={saving} onClick={finishIncomplete}>
                Complete later
              </QuietButton>
            )}
            {step === "autopsy" && (
              <QuietButton disabled={saving || autopsy.saving} onClick={finishIncomplete}>
                Complete later
              </QuietButton>
            )}
            <PrimaryButton
              shortcut={!embedded}
              disabled={!gate.ok}
              loading={saving || (step === "autopsy" && autopsy.saving)}
              success={step === "trade" && justSaved}
              onClick={onContinue}
              onDisabledClick={triggerMissingFieldPulse}
            >
              {continueLabel}
            </PrimaryButton>
          </>
        )
      }
    >
      {inlineLock ? (
        <div className="py-2">
          <GlassCard className="border-loss/25 p-4">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-loss/30 bg-loss/[0.08] text-loss">
                <ShieldIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[19px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                  {thirdTrade ? "Stop for today" : "Pause before trade #2"}
                </h2>
                <p className="mt-1.5 text-[13px] leading-snug text-muted">
                  {thirdTrade ? (
                    <>
                      <strong className="text-loss">{lossesToday} losses</strong> today. Step away and return fresh tomorrow.
                    </>
                  ) : (
                    <>
                      <strong className="text-loss">1 loss</strong> today. Continue only if this is a fresh, planned setup.
                    </>
                  )}
                </p>
              </div>
            </div>
            <div className="mt-4">
              <CheckRow
                checked={lockChecked}
                onClick={() => setLockChecked((v) => !v)}
                title={
                  thirdTrade
                    ? "I'm trading beyond my 2-trade limit."
                    : "I've reset and this follows my plan."
                }
              />
            </div>
          </GlassCard>
        </div>
      ) : (
        <StepTransition stepKey={step} dir={dir}>
          {step === "plan" && (
            <div>
              <motion.div
                initial={false}
                animate={planFocusActive ? { height: 0, opacity: 0 } : { height: "auto", opacity: 1 }}
                transition={reduceMotion ? { duration: 0.14 } : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                className="overflow-hidden"
                aria-hidden={planFocusActive || undefined}
              >
                <div className="flex items-center justify-between gap-3">
                  <StepTitle title="Plan" />
                  {previousDayPlan && (
                    <button
                      type="button"
                      aria-label={copiedYesterday ? "Copied yesterday's plan" : "Copy yesterday's plan"}
                      title={copiedYesterday ? "Copied yesterday's plan" : "Copy yesterday's plan"}
                      onClick={() => {
                        haptic.selection();
                        hydrateFromDailyPlan(previousDayPlan, { copyOnly: true });
                        setCopiedYesterday(true);
                        window.setTimeout(() => setCopiedYesterday(false), 1800);
                      }}
                      className={cn(
                        "grid h-9 w-9 shrink-0 place-items-center rounded-full border backdrop-blur-xl transition-all active:scale-[0.95]",
                        copiedYesterday
                          ? "border-[#30D158]/40 bg-[#30D158]/[0.14] text-[#30D158]"
                          : "border-white/[0.09] bg-white/[0.04] text-muted hover:border-gold/45 hover:text-ink",
                      )}
                    >
                      {copiedYesterday ? (
                        <IconCheck className="h-4 w-4" />
                      ) : (
                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
                          <path d="M3 3v5h5" />
                          <path d="M12 7v5l3 2" />
                        </svg>
                      )}
                    </button>
                  )}
                </div>
              </motion.div>
              <div className={cn("space-y-6 transition-[padding] duration-200", planFocusActive ? "pt-1" : "pt-5")}>
                <DailyBiasPanel
                  analysis={dailyBias}
                  onChangeAnalysis={setDailyBias}
                  quickRead={thesis}
                  onChangeQuickRead={setThesis}
                  config={dailyBiasConfig}
                  onSaveConfig={saveDailyBiasConfig}
                  historicalReads={historicalBiasReads}
                  embedded={embedded}
                  executionState={emotion}
                  onChangeExecutionState={(v) => setEmotion(v as (typeof PLAN_EMOTIONS)[number] | "")}
                  executionStateNote={emotionReason}
                  onChangeExecutionStateNote={setEmotionReason}
                  onFocusModeChange={setPlanFocusActive}
                />
              </div>
            </div>
          )}

          {step === "setup" && (
            <div className="space-y-5">
              {(todaysPlan || hasBiasInput) && (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      go("plan");
                    }}
                    className="inline-flex min-h-8 items-center gap-2 rounded-full border border-white/[0.09] bg-white/[0.04] px-3 py-1 text-[12px] font-medium text-ink backdrop-blur-xl transition-colors hover:border-gold/45 hover:bg-white/[0.07] active:scale-[0.97]"
                  >
                    <span
                      className={cn(
                        "h-1.5 w-1.5 rounded-full",
                        dailyBias.current.dailyBias?.id === "bullish"
                          ? "bg-profit"
                          : dailyBias.current.dailyBias?.id === "bearish"
                            ? "bg-loss"
                            : "bg-gold-strong",
                      )}
                      aria-hidden
                    />
                    <span>Plan</span>
                    {dailyBias.current.dailyBias?.label && (
                      <span className="text-muted">· {dailyBias.current.dailyBias.label}</span>
                    )}
                  </button>
                </div>
              )}
              <div className="flex flex-wrap items-start justify-between gap-2.5">
                <div className="min-w-0 flex-1 basis-[12rem]">
                  <StepTitle
                    title={selectedPlaybook ? selectedPlaybook.name : "Setup"}
                    subtitle={selectedPlaybook ? `${confirmedRules}/${rules.length}` : undefined}
                  />
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {playbook.length > 1 && selectedPlaybook && !pickingSetup && (
                    <button
                      type="button"
                      onClick={() => setPickingSetup(true)}
                      className="min-h-9 rounded-full border border-white/[0.08] bg-white/[0.04] px-3.5 py-1 text-[12.5px] font-medium text-muted backdrop-blur-xl transition-colors hover:border-white/[0.16] hover:text-ink"
                    >
                      Change
                    </button>
                  )}
                  {selectedPlaybook && !pickingSetup && <WinOddsRing draft={draftPlan} entries={entries} plans={plans} />}
                </div>
              </div>

              {(!selectedPlaybook || pickingSetup) && (
                <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Setup">
                  {playbook.map((p) => {
                    const n = setupRules(p).length;
                    return (
                      <ChoiceCard
                        key={p.id}
                        selected={playbookId === p.id}
                        title={p.name}
                        meta={`${n} ${n === 1 ? "rule" : "rules"}`}
                        onClick={() => {
                          setPlaybookId(p.id);
                          setRuleStates({});
                          setPickingSetup(false);
                        }}
                      />
                    );
                  })}
                </div>
              )}

              <PlanIntervention inline={embedded} item={nudge.current} onAction={onNudgeAction} onDismiss={nudge.dismiss} onMute={nudge.mute} />

              <AnimatePresence initial={false}>
                {selectedPlaybook && rules.length > 0 && (
                  <Collapse key={selectedPlaybook.id}>
                    <div className="space-y-2.5 pb-1">
                      <div className="h-[3px] overflow-hidden rounded-full bg-white/[0.08]">
                        <div className="h-full rounded-full bg-profit transition-[width] duration-300" style={{ width: `${(confirmedRules / rules.length) * 100}%` }} />
                      </div>
                      <GlassCard className="divide-y divide-white/[0.06]">
                        {rules.map((r, i) => {
                          const checked = ruleStates[String(i)] === "ready";
                          const h = statFor(history, playbookId, r.text || `Rule ${i + 1}`);
                          const keptPct = h && h.planned >= 3 ? Math.round(((h.planned - h.skipped) / h.planned) * 100) : null;
                          return (
                            <button
                              key={i}
                              type="button"
                              role="checkbox"
                              aria-checked={checked}
                              onClick={() => {
                                haptic.selection();
                                setRuleStates({ ...ruleStates, [String(i)]: checked ? "waiting" : "ready" });
                              }}
                              className={cn(
                                "flex min-h-[52px] w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/[0.03] active:bg-white/[0.05]",
                                checked && "bg-profit/[0.06]",
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className={cn(
                                    "mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-200",
                                    checked ? "border-profit bg-profit text-canvas" : "border-white/[0.16] text-transparent",
                                  )}
                                >
                                  <IconCheck className="h-3 w-3" />
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className={cn("block break-words whitespace-normal text-[14.5px] font-medium leading-snug", checked ? "text-ink" : "text-ink/90")}>
                                    {r.text || `Rule ${i + 1}`}
                                  </span>
                                  {r.description && (
                                    <span className="mt-0.5 block break-words whitespace-normal text-[12px] leading-relaxed text-muted">
                                      {r.description}
                                    </span>
                                  )}
                                </span>
                              </div>
                              {keptPct !== null && (
                                <span className="mt-0.5 shrink-0 self-start rounded-full bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-faint">
                                  {keptPct}%
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </GlassCard>
                    </div>
                  </Collapse>
                )}
              </AnimatePresence>
            </div>
          )}

          {step === "trade" && (
            <div className="space-y-6 pb-8">
              {/* 1. Large Title + Subtitle */}
              <div className="flex items-start justify-between gap-3">
                <StepTitle title="Log trade" subtitle={`${formatDateMedium(tradeDate)} · ${finalInstrument}`} />
                {!createdId && embedded && mode === "manual" && (
                  <button
                    type="button"
                    aria-label="Sync with TradingView"
                    title="Sync with TradingView"
                    onClick={() => {
                      haptic.selection();
                      pendingForceSyncRef.current = true;
                      postToEmbedHost("edgebook:request-tv-state", { force: true, sessionId: journalSessionRef.current });
                    }}
                    className="mt-1 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink/[0.06] px-3 text-[13px] font-medium text-ink transition-colors hover:bg-ink/[0.1] active:scale-[0.97] dark:bg-[#2C2C2E] dark:text-white/85"
                  >
                    <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                      <path d="M13.5 8a5.5 5.5 0 1 1-1.38-3.65" />
                      <path d="M13.5 2.5v2.75H10.75" />
                    </svg>
                    <span>Sync</span>
                  </button>
                )}
              </div>

              {groupedTradeNews.length > 0 && <CompactNewsStrip groups={groupedTradeNews} />}
              {playbook.length === 0 && !createdId && <WinOddsCard draft={draftPlan} entries={entries} plans={plans} />}

              {mode === "manual" && (
                <div className="space-y-6">
                  {/* 2. Card-free Hero P&L + Loss|Profit SegmentedControl */}
                  <HeroPnlInput
                    pnl={pnl}
                    sym={sym}
                    isNegative={isPnlNegative}
                    pnlValue={pnlValue}
                    pnlInvalid={pnlInvalid}
                    pulseSeq={pnlPulseSeq}
                    onChangeRaw={(nextPnl) => {
                      pnlEditedManuallyRef.current = true;
                      setPnl(nextPnl);
                    }}
                    onToggleSign={togglePnlSign}
                    onSetSign={setPnlSign}
                    onEnterNext={() => {
                      if (!direction) {
                        document.querySelector<HTMLButtonElement>("#flow-direction-control button")?.focus();
                      } else {
                        document.getElementById("flow-entry-price")?.focus();
                      }
                    }}
                  />

                  {/* 3. Full-width Long|Short SegmentedControl (no conflicting arrows; semantic label tint only when selected) */}
                  <div className="space-y-2">
                    <motion.div
                      key={`dir-pulse-${dirPulseSeq}`}
                      animate={dirPulseSeq > 0 && !direction ? { scale: [1, 1.015, 1] } : undefined}
                      transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className={cn(
                        "rounded-[10px] transition-shadow duration-200",
                        dirPulseSeq > 0 && !direction && "ring-2 ring-[#D8B36A]/65",
                      )}
                    >
                      <SegmentedControl
                        id="flow-direction-control"
                        fullWidth
                        layoutId="trade-direction-seg"
                        label="Direction"
                        value={direction}
                        onChange={(v) => {
                          if (!v) return;
                          manualFieldEditsRef.current.direction = true;
                          setDirection(v);
                        }}
                        options={[
                          { id: "long", label: "Long", tone: "profit" },
                          { id: "short", label: "Short", tone: "loss" },
                        ]}
                      />
                    </motion.div>

                    {/* Non-blocking footnote when direction + points disagree with P&L sign */}
                    <AnimatePresence initial={false}>
                      {directionPnlMismatch && (
                        <Collapse key="dir-pnl-mismatch">
                          <p role="note" className="px-1 text-[13px] leading-[1.38] text-ink/60 dark:text-white/60">
                            {directionPnlMismatch}
                          </p>
                        </Collapse>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* 4. Inset group: Execution (Entry / Exit / Hold time) */}
                  <InsetGroup title="Execution">
                    {/* Entry row */}
                    <div
                      onClick={() => document.getElementById("flow-entry-price")?.focus()}
                      className="flex min-h-[56px] cursor-text items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <SettingsTile hue="blue">
                          <GlyphArrowIn />
                        </SettingsTile>
                        <div className="min-w-0">
                          <label htmlFor="flow-entry-price" className="block text-[15px] font-medium leading-[1.25] text-ink">
                            Entry
                          </label>
                          <div onClick={(e) => e.stopPropagation()} className="mt-0.5">
                            <TimeField
                              id="flow-in"
                              label="Entry time"
                              variant="inline"
                              value={entryTime}
                              onChange={(t) => {
                                manualFieldEditsRef.current.entryTime = true;
                                setEntryTime(t);
                              }}
                              onEnterNext={() => document.getElementById("flow-exit-price")?.focus()}
                              tradingDateLabel={formatDateMedium(tradeDate)}
                            />
                          </div>
                        </div>
                      </div>
                      <input
                        id="flow-entry-price"
                        aria-label="Entry price"
                        inputMode="decimal"
                        enterKeyHint="next"
                        autoComplete="off"
                        value={entryPrice}
                        onChange={(e) => {
                          manualFieldEditsRef.current.entryPrice = Boolean(e.target.value.trim());
                          setEntryPrice(cleanPrice(e.target.value));
                        }}
                        onBlur={() => {
                          if (entryPrice.trim()) setEntryPrice(formatPriceOnBlur(entryPrice));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            document.getElementById("flow-exit-price")?.focus();
                          }
                        }}
                        placeholder="0.00"
                        className="w-[128px] shrink-0 border-0 bg-transparent p-0 text-right text-[17px] font-medium tabular-nums text-ink !shadow-none !outline-none !ring-0 placeholder:text-ink/30 dark:placeholder:text-white/30"
                      />
                    </div>

                    {/* Exit row */}
                    <div
                      onClick={() => document.getElementById("flow-exit-price")?.focus()}
                      className="flex min-h-[56px] cursor-text items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.02]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <SettingsTile hue="orange">
                          <GlyphArrowOut />
                        </SettingsTile>
                        <div className="min-w-0">
                          <label htmlFor="flow-exit-price" className="block text-[15px] font-medium leading-[1.25] text-ink">
                            Exit
                          </label>
                          <div onClick={(e) => e.stopPropagation()} className="mt-0.5">
                            <TimeField
                              id="flow-out"
                              label="Exit time"
                              variant="inline"
                              value={exitTime}
                              onChange={(t) => {
                                manualFieldEditsRef.current.exitTime = true;
                                setExitTime(t);
                              }}
                              validateTime={isValidExitTime}
                              tradingDateLabel={formatDateMedium(tradeDate)}
                            />
                          </div>
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end">
                        <input
                          id="flow-exit-price"
                          aria-label="Exit price"
                          inputMode="decimal"
                          enterKeyHint="done"
                          autoComplete="off"
                          value={exitPrice}
                          onChange={(e) => {
                            manualFieldEditsRef.current.exitPrice = Boolean(e.target.value.trim());
                            setExitPrice(cleanPrice(e.target.value));
                          }}
                          onBlur={() => {
                            const formatted = exitPrice.trim() ? formatPriceOnBlur(exitPrice) : "";
                            if (formatted) setExitPrice(formatted);
                            const parsedExit = parsePrice(formatted || exitPrice);
                            if (parsedExit !== null && !exitReason) {
                              const inf = inferExitReason({
                                exitPrice: parsedExit,
                                entryPrice: entryN,
                                stopLoss: stopN,
                                takeProfit: targetN,
                                stopAdjustments,
                              });
                              if (inf) {
                                setExitReason(inf.exitReason);
                                setExitLinkedStopId(inf.exitLinkedStopId);
                              }
                            }
                          }}
                          placeholder="—"
                          className="w-[128px] border-0 bg-transparent p-0 text-right text-[17px] font-medium tabular-nums text-ink !shadow-none !outline-none !ring-0 placeholder:text-ink/30 dark:placeholder:text-white/30"
                        />
                        {(movePts !== null || exitReason) && (
                          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] leading-[1.2] tabular-nums">
                            {movePts !== null && (
                              <span
                                className={cn(
                                  "font-medium",
                                  movePts > 0
                                    ? "text-[#30D158]"
                                    : movePts < 0
                                      ? "text-[#FF453A]"
                                      : "text-ink/60 dark:text-white/60",
                                )}
                              >
                                {movePts > 0 ? "+" : movePts < 0 ? "\u2212" : ""}
                                {fmtPts(Math.abs(movePts))} pts
                              </span>
                            )}
                            {exitReason && (
                              <span className="text-ink/45 dark:text-white/45">
                                {movePts !== null ? "· " : ""}
                                {exitReason === "sl"
                                  ? "SL"
                                  : exitReason === "trailed-sl"
                                    ? "Trailed SL"
                                    : exitReason === "tp"
                                      ? "TP"
                                      : exitReason === "breakeven"
                                        ? "BE"
                                        : "Manual"}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Hold time row (auto-derived, tap-to-override as separate field) */}
                    <div>
                      <button
                        type="button"
                        aria-expanded={showHoldOverride}
                        onClick={() => {
                          haptic.selection();
                          setShowHoldOverride((v) => {
                            const nextOpen = !v;
                            if (nextOpen) {
                              requestAnimationFrame(() => document.getElementById("flow-hold-min")?.focus());
                            }
                            return nextOpen;
                          });
                        }}
                        className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-black/[0.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D8B36A]/55 dark:hover:bg-white/[0.02]"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <SettingsTile hue="indigo">
                            <GlyphTimer />
                          </SettingsTile>
                          <div className="min-w-0">
                            <span className="block text-[15px] font-medium leading-[1.25] text-ink">Hold time</span>
                            <span className="mt-0.5 block text-[13px] leading-[1.2] text-ink/50 dark:text-white/50">
                              {manualHoldMin.trim() ? "Overridden" : autoHoldMin !== null ? "Auto · tap to override" : "Tap to set"}
                            </span>
                          </div>
                        </div>
                        <span className="shrink-0 text-[17px] font-medium tabular-nums text-ink">
                          {holdDurationLabel ?? "—"}
                        </span>
                      </button>
                      <AnimatePresence initial={false}>
                        {showHoldOverride && (
                          <Collapse key="hold-override">
                            <div className="flex items-center justify-between gap-3 border-t border-black/[0.06] px-4 py-2.5 dark:border-white/[0.08]">
                              <label htmlFor="flow-hold-min" className="pl-[40px] text-[13px] text-ink/60 dark:text-white/60">
                                Override (minutes)
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  id="flow-hold-min"
                                  aria-label="Override hold time in minutes"
                                  inputMode="numeric"
                                  autoComplete="off"
                                  value={manualHoldMin}
                                  onChange={(e) => setManualHoldMin(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
                                  placeholder={autoHoldMin !== null ? String(autoHoldMin) : "0"}
                                  className="w-20 rounded-[8px] bg-black/[0.06] px-2.5 py-1 text-right text-[15px] font-medium tabular-nums text-ink focus:outline-none focus:ring-2 focus:ring-[#D8B36A]/55 dark:bg-[#1C1C1E] placeholder:text-ink/30 dark:placeholder:text-white/30"
                                />
                                {manualHoldMin.trim() && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      haptic.selection();
                                      setManualHoldMin("");
                                    }}
                                    className="text-[13px] font-medium text-ink/60 transition-colors hover:text-ink dark:text-white/60 dark:hover:text-white"
                                  >
                                    Reset
                                  </button>
                                )}
                              </div>
                            </div>
                          </Collapse>
                        )}
                      </AnimatePresence>
                    </div>
                  </InsetGroup>

                  {/* 5. Inset group of disclosure rows: SL / TP, MFE / MAE, More */}
                  <InsetGroup>
                    <InsetDisclosureRow
                      key={`sl-tp-${resetSeq}`}
                      title="SL / TP"
                      icons={
                        <>
                          <SettingsTile hue="red"><GlyphShield /></SettingsTile>
                          <SettingsTile hue="green"><GlyphTarget /></SettingsTile>
                        </>
                      }
                      hasValue={stopN !== null || targetN !== null}
                      summary={
                        [stopN !== null ? `SL ${stopLoss}` : null, targetN !== null ? `TP ${takeProfit}` : null]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                      defaultOpen={false}
                    >
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 divide-x divide-black/[0.08] dark:divide-white/[0.1]">
                          <div className="pr-3">
                            <label htmlFor="flow-sl" className="block text-[13px] text-ink/60 dark:text-white/60">
                              Stop loss
                            </label>
                            <input
                              id="flow-sl"
                              inputMode="decimal"
                              autoComplete="off"
                              value={stopLoss}
                              onChange={(e) => {
                                manualFieldEditsRef.current.stopLoss = Boolean(e.target.value.trim());
                                setStopLoss(cleanPrice(e.target.value));
                              }}
                              onBlur={() => {
                                const formatted = stopLoss.trim() ? formatPriceOnBlur(stopLoss) : "";
                                if (formatted) setStopLoss(formatted);
                                const parsedStop = parsePrice(formatted || stopLoss);
                                if (parsedStop !== null && parsedStop > 0) {
                                  setStopAdjustments((prev) =>
                                    recordPriceAdjustment(prev, {
                                      kind: "sl",
                                      toPrice: parsedStop,
                                      direction,
                                      entryPrice: entryN,
                                      source: "manual",
                                    }),
                                  );
                                }
                              }}
                              placeholder="0.00"
                              aria-invalid={Boolean(levelNote && stopN !== null && entryN !== null && (isLong ? stopN >= entryN : stopN <= entryN)) || undefined}
                              className="mt-1 w-full border-0 bg-transparent p-0 text-[17px] font-medium tabular-nums text-ink !shadow-none !outline-none !ring-0 placeholder:text-ink/30 dark:placeholder:text-white/30"
                            />
                            {riskPts !== null && (
                              <span className="mt-0.5 block text-[13px] tabular-nums text-ink/50 dark:text-white/50">
                                {fmtPts(riskPts)} pts
                              </span>
                            )}
                          </div>
                          <div className="pl-3">
                            <label htmlFor="flow-tp" className="block text-[13px] text-ink/60 dark:text-white/60">
                              Take profit
                            </label>
                            <input
                              id="flow-tp"
                              inputMode="decimal"
                              autoComplete="off"
                              value={takeProfit}
                              onChange={(e) => {
                                manualFieldEditsRef.current.takeProfit = Boolean(e.target.value.trim());
                                setTakeProfit(cleanPrice(e.target.value));
                              }}
                              onBlur={() => {
                                if (takeProfit.trim()) setTakeProfit(formatPriceOnBlur(takeProfit));
                              }}
                              placeholder="0.00"
                              aria-invalid={Boolean(levelNote && targetN !== null && entryN !== null && (isLong ? targetN <= entryN : targetN >= entryN)) || undefined}
                              className="mt-1 w-full border-0 bg-transparent p-0 text-[17px] font-medium tabular-nums text-ink !shadow-none !outline-none !ring-0 placeholder:text-ink/30 dark:placeholder:text-white/30"
                            />
                            {rewardPts !== null && (
                              <span className="mt-0.5 block text-[13px] tabular-nums text-ink/50 dark:text-white/50">
                                {fmtPts(rewardPts)} pts
                              </span>
                            )}
                          </div>
                        </div>
                        <AnimatePresence initial={false}>
                          {levelNote && (
                            <Collapse key="level-note">
                              <p role="status" className="text-[13px] text-[#FF453A]">
                                {levelNote}
                              </p>
                            </Collapse>
                          )}
                        </AnimatePresence>
                        <AnimatePresence initial={false}>
                          {levelStats.length > 0 && (
                            <Collapse key="level-stats">
                              <StatStrip stats={levelStats} />
                            </Collapse>
                          )}
                        </AnimatePresence>
                        <StopTrailInteractive
                          adjustments={stopAdjustments}
                          onChange={setStopAdjustments}
                          direction={direction}
                          entryPrice={entryN}
                          currentStopPrice={stopN}
                          onCurrentStopChange={(s) => {
                            manualFieldEditsRef.current.stopLoss = Boolean(s.trim());
                            setStopLoss(cleanPrice(s));
                          }}
                        />
                      </div>
                    </InsetDisclosureRow>

                    <InsetDisclosureRow
                      key={`mfe-mae-${resetSeq}`}
                      title="MFE / MAE"
                      icons={
                        <>
                          <SettingsTile hue="green"><GlyphArrowUp /></SettingsTile>
                          <SettingsTile hue="red"><GlyphArrowDown /></SettingsTile>
                        </>
                      }
                      hasValue={Boolean(maxProfit.trim() || maxLoss.trim())}
                      summary={
                        [
                          maxProfit.trim() ? `+${sym}${maxProfit}` : null,
                          maxLoss.trim() ? `\u2212${sym}${maxLoss.replace(/^-/, "")}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                      defaultOpen={false}
                    >
                      <PeakProfitLinkCard
                        maxProfit={maxProfit}
                        onMaxProfitChange={setMaxProfit}
                        maxProfitPrice={maxProfitPrice}
                        onMaxProfitPriceChange={setMaxProfitPrice}
                        maxLoss={maxLoss}
                        onMaxLossChange={setMaxLoss}
                        maxLossPrice={maxLossPrice}
                        onMaxLossPriceChange={setMaxLossPrice}
                        closedPnl={Number.isFinite(pnlValue) ? pnlValue : null}
                        exitPrice={exitN}
                        exitReason={exitReason}
                        onExitReasonChange={(r) => {
                          manualFieldEditsRef.current.exitReason = true;
                          setExitReason(r);
                        }}
                        exitLinkedStopId={exitLinkedStopId}
                        onExitLinkedStopIdChange={setExitLinkedStopId}
                        profitLeftReasonKey={profitLeftReasonKey}
                        onProfitLeftReasonKeyChange={setProfitLeftReasonKey}
                        profitLeftReason={profitLeftReason}
                        onProfitLeftReasonChange={setProfitLeftReason}
                        stopAdjustments={stopAdjustments}
                        sym={sym}
                      />
                    </InsetDisclosureRow>

                    <InsetDisclosureRow
                      key={`more-detail-${resetSeq}`}
                      title="More"
                      icons={<SettingsTile hue="gray"><GlyphMore /></SettingsTile>}
                      hasValue={quantity !== "1" || Boolean(rr.trim()) || tradeDate !== todayKey() || finalInstrument !== DEFAULT_INSTRUMENT}
                      summary={
                        [
                          finalInstrument !== DEFAULT_INSTRUMENT ? finalInstrument : null,
                          quantity !== "1" ? `Qty ${quantity}` : null,
                          rr.trim() ? `${rr}R` : null,
                          tradeDate !== todayKey() ? formatDateMedium(tradeDate) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || undefined
                      }
                      defaultOpen={false}
                    >
                      <div className="space-y-4">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label htmlFor="flow-instrument">Instrument</Label>
                            <TextBox
                              id="flow-instrument"
                              value={instrument}
                              onChange={(e) => {
                                manualFieldEditsRef.current.instrument = true;
                                setInstrument(e.target.value.toUpperCase());
                              }}
                              placeholder={DEFAULT_INSTRUMENT}
                              className="font-medium uppercase"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="flow-qty">Quantity</Label>
                            <div className="flex items-center gap-2">
                              <TextBox
                                id="flow-qty"
                                inputMode="decimal"
                                enterKeyHint="done"
                                autoComplete="off"
                                value={quantity}
                                onChange={(e) => {
                                  manualFieldEditsRef.current.quantity = true;
                                  setQuantity(e.target.value.replace(/[^\d.]/g, ""));
                                }}
                                placeholder="1"
                                className="font-medium tabular-nums"
                              />
                              <Stepper label="Quantity" onStep={stepQuantity} canDecrement={!(quantityValue <= 1)} />
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label htmlFor="flow-date">Day</Label>
                            <TextBox id="flow-date" type="date" max={todayKey()} value={tradeDate} onChange={(e) => setTradeDate(e.target.value)} />
                          </div>
                          <div className="space-y-1.5">
                            <Label htmlFor="flow-rr" hint={manualR === null && realizedR !== null ? "Auto" : undefined}>
                              R multiple
                            </Label>
                            <TextBox
                              id="flow-rr"
                              inputMode="decimal"
                              placeholder={realizedR !== null ? realizedR.toFixed(2) : "2.5"}
                              value={rr}
                              onChange={(e) => setRr(cleanNumber(e.target.value))}
                              className="font-medium tabular-nums"
                            />
                          </div>
                        </div>
                      </div>
                    </InsetDisclosureRow>
                  </InsetGroup>
                </div>
              )}

              {mode === "import" && (
                <div className="space-y-4">
                  <input
                    ref={importRef}
                    type="file"
                    accept=".csv,.txt,.tsv,text/csv,text/plain"
                    hidden
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void loadImportFile(f);
                      e.target.value = "";
                    }}
                  />
                  {!importRows ? (
                    <>
                      <button
                        type="button"
                        onClick={() => importRef.current?.click()}
                        className="flex w-full flex-col items-center gap-1.5 rounded-[26px] border border-dashed border-white/[0.14] bg-white/[0.03] px-6 py-12 backdrop-blur-xl transition-colors hover:border-gold/55"
                      >
                        <span className="text-[16px] font-semibold text-ink">Choose CSV</span>
                        <span className="text-[12.5px] text-muted">Broker export</span>
                      </button>
                      {importError && <p className="px-1 text-[13px] text-loss">{importError}</p>}
                    </>
                  ) : (
                    <div className="space-y-3">
                      <p className="flex items-center gap-2 text-[14px] text-ink">
                        <span className="grid h-5 w-5 place-items-center rounded-full bg-profit/15 text-profit">
                          <IconCheck className="h-3 w-3" />
                        </span>
                        {importRows.length} {importRows.length === 1 ? "trade" : "trades"}
                        <button
                          type="button"
                          onClick={() => {
                            setImportRows(null);
                            setImportError(null);
                          }}
                          className="ml-auto text-[13px] font-medium text-gold hover:underline"
                        >
                          Change
                        </button>
                      </p>
                      <GlassCard>
                        <ul className="divide-y divide-white/[0.06]">
                          {importRows.slice(0, 4).map((r, i) => (
                            <li key={i} className="flex items-center justify-between px-4 py-2.5 text-[14px]">
                              <span className="text-muted">
                                {r.date} · <span className="text-ink">{r.instrument}</span>
                              </span>
                              <span className={cn("font-semibold tabular-nums", r.pnl > 0 ? "text-profit" : r.pnl < 0 ? "text-loss" : "text-muted")}>
                                {r.pnl}
                              </span>
                            </li>
                          ))}
                          {importRows.length > 4 && <li className="px-4 py-2.5 text-[13px] text-faint">+{importRows.length - 4} more</li>}
                        </ul>
                      </GlassCard>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {step === "chart" && (
            <div className="space-y-6">
              <StepTitle title="Chart" />
              {embedded && (
                <button
                  type="button"
                  aria-label="Capture TradingView chart"
                  onClick={() => {
                    haptic.selection();
                    postToEmbedHost("edgebook:capture-request");
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/[0.08] px-3.5 py-2.5 text-left transition-all hover:bg-gold/[0.14] active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2.5">
                    <IconTile tile={MONO_TILE} className="h-7 w-7 rounded-[8px]">
                      <GlyphCamera />
                    </IconTile>
                    <span className="text-[13px] font-semibold text-ink">Capture chart</span>
                  </span>
                  <kbd className="shrink-0 rounded-md border border-line-strong bg-surface/80 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">
                    ⌥⇧E
                  </kbd>
                </button>
              )}
              <ImageUploader items={images} onChange={updateImagesAndCache} max={MAX_IMAGES_PER_ENTRY} />
            </div>
          )}

          {step === "autopsy" && (
            <AutopsyBody
              a={autopsy}
              onAddChart={() => go("chart")}
              highlightField={reviewHighlight.field}
              highlightSeq={reviewHighlight.seq}
            />
          )}

          {step === "done" && (
            <div className="flex min-h-[20rem] flex-col items-center justify-center text-center">
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 22 }}
                className="grid h-16 w-16 place-items-center rounded-full bg-gradient-to-b from-gold-strong to-gold-deep text-on-gold shadow-[0_12px_28px_-10px_var(--gold-strong)]"
              >
                <IconCheck className="h-7 w-7" />
              </motion.div>
              <h2 className="mt-7 text-[32px] font-semibold tracking-[-0.025em] text-ink">Logged.</h2>
              <p className="mt-2 max-w-[22rem] text-[14.5px] leading-snug text-muted">
                {isOffline ? "Saved offline. Will sync automatically." : "Saved to your journal."}
              </p>
              {autopsy.risk && (
                <motion.div
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
                  className="mt-6 w-full max-w-[24rem] text-left"
                >
                  <RiskMeter risk={autopsy.risk} currency={settings.currency} label="Today vs limit" />
                </motion.div>
              )}
              {createdId && (
                <button
                  type="button"
                  onClick={() => {
                    if (embedded) {
                      window.open("/minato", "_blank", "noopener,noreferrer");
                    } else {
                      useUi.getState().openMinatoWithTrade(createdId);
                      onClose();
                    }
                  }}
                  className="mt-6 text-[14px] font-medium text-gold hover:underline"
                >
                  Review with MINATO
                </button>
              )}
            </div>
          )}
        </StepTransition>
      )}
    </SheetFrame>
  );

  return (
    <>
      {embedded ? (
        open ? sheet : null
      ) : (
        <Modal open={open} onClose={handleAbortAndClose} size={desktop ? "xl" : "md"} label="Plan and record a trade">
          {sheet}
        </Modal>
      )}

      {/* Stop at the plan: a 2nd trade after a loss needs a pause; a 3rd needs a lockout. */}
      <Modal open={!embedded && lockOpen} onClose={handleAbortAndClose} size="md" label={thirdTrade ? "Third trade lockout" : "Second trade after a loss"}>
        <div className="px-6 py-6 sm:px-8">
          <div className="flex items-start gap-3.5">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-loss/30 bg-loss/[0.08] text-loss">
              <ShieldIcon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[22px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                {thirdTrade ? "Stop for today" : "Pause before trade #2"}
              </h2>
              <p className="mt-2 text-[15px] leading-snug text-muted">
                {thirdTrade ? (
                  <>
                    <strong className="text-loss">{lossesToday} losses</strong> today. Step away and return fresh tomorrow.
                  </>
                ) : (
                  <>
                    <strong className="text-loss">1 loss</strong> today. Continue only if this is a fresh, planned setup.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="mt-6">
            <CheckRow
              checked={lockChecked}
              onClick={() => setLockChecked((v) => !v)}
              title={
                thirdTrade
                  ? "I'm trading beyond my 2-trade limit."
                  : "I've reset and this follows my plan."
              }
            />
          </div>
          <div className="mt-6 flex items-center justify-end gap-2">
            <QuietButton onClick={handleAbortAndClose}>Done for today</QuietButton>
            <PrimaryButton disabled={!lockChecked} onClick={() => setLockAck(true)}>
              {thirdTrade ? "Proceed" : "Continue"}
            </PrimaryButton>
          </div>
        </div>
      </Modal>
    </>
  );
}
