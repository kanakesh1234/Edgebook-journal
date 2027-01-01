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
import { computePartialsNetPnl } from "@/lib/partial-exits";
import { toast } from "@/components/ui/toast";
import { ImageUploader, type UploadItem } from "./image-uploader";
import { useAutopsy, type ReviewFieldKey } from "./autopsy";
import { LogTradeStep } from "./log-review/LogTradeStep";
import { SegmentedControl } from "@/components/ui/apple";
import { ReviewStep } from "./log-review/ReviewStep";
import { LrActionButton } from "./log-review/LrActionButton";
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
  ChoiceCard,
  GlassCard,
  Hint,
  IconCheck,
  PrimaryButton,
  QuietButton,
  Segmented,
  SheetFrame,
  StepTitle,
  StepTransition,
  useIsDesktop,
  type Rail,
  IconTile,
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
                  : "border-line bg-well text-ink/90 hover:border-line-strong hover:bg-well-hover",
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
            className="mt-2 overflow-hidden rounded-[18px] border border-line-strong bg-surface/95 p-3 shadow-[0_18px_40px_-14px_rgba(24,18,8,0.18),inset_0_1px_0_var(--edge-top)] dark:shadow-[0_18px_40px_-14px_rgba(0,0,0,0.75),inset_0_1px_0_var(--edge-top)] backdrop-blur-2xl"
          >
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-faint">
                {activeGroup.time && activeGroup.time !== "all-day" ? `${activeGroup.time} NY` : "All day"}
              </span>
              <span className="text-[11px] tabular-nums text-faint">
                {activeGroup.events.length} {activeGroup.events.length === 1 ? "event" : "events"}
              </span>
            </div>
            <ul className="divide-y divide-line/60">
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
  const [reviewHighlight, setReviewHighlight] = useState<{ field: ReviewFieldKey | null; seq: number }>({ field: null, seq: 0 });
  const [tvSnapshot, setTvSnapshot] = useState<TradingViewSnapshot | null>(null);
  const [brokerSource, setBrokerSource] = useState<"tradingview" | "vest" | undefined>(undefined);
  const [brokerFees, setBrokerFees] = useState<number | null>(null);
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
  const [pnlManualOverride, setPnlManualOverride] = useState(false);
  const pnlEditedManuallyRef = useRef(false);
  const pnlSignManuallySetRef = useRef(false);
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
  const suggestedInstruments = useMemo(() => {
    const seen = new Set<string>([DEFAULT_INSTRUMENT]);
    const list = [DEFAULT_INSTRUMENT];
    for (const e of entries) {
      const raw = e.instrument?.trim().toUpperCase();
      if (!raw || raw === "—" || seen.has(raw)) continue;
      seen.add(raw);
      list.push(raw);
      if (list.length >= 4) break;
    }
    return list;
  }, [entries]);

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
    setReviewHighlight({ field: null, seq: 0 });
    setEntryAt(null);
    setClosedAt(null);
    setPartialExits([]);
    setLinkedHedges([]);
    setRealizedPnl(null);
    setUnrealizedPnl(null);
    setQuantity("1");
    setPnlManualOverride(false);
    pnlEditedManuallyRef.current = false;
    manualFieldEditsRef.current = {};
    activeTvTradeKeyRef.current = null;
    closedSessionTradeRef.current = false;
    pendingForceSyncRef.current = false;
    brokerTradeIdRef.current = null;
    brokerSourceRef.current = undefined;
    brokerFeesRef.current = null;
    setTvSnapshot(null);
    setBrokerSource(undefined);
    setBrokerFees(null);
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
      setPnlManualOverride(false);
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
      setTvSnapshot(null);
      setBrokerSource(undefined);
      setBrokerFees(null);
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
    setTvSnapshot(snap);
    if (resolved.brokerTradeId) brokerTradeIdRef.current = resolved.brokerTradeId;
    if (resolved.brokerSource) {
      brokerSourceRef.current = resolved.brokerSource;
      setBrokerSource(resolved.brokerSource);
    }
    if (resolved.fees != null) {
      brokerFeesRef.current = resolved.fees;
      setBrokerFees(resolved.fees);
    }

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
        const brokerLabel = (snap.brokerSource ?? brokerSourceRef.current) === "vest" ? "Vest Markets" : "TradingView";
        if (isSessionTrade) toast.success(`Synced from ${brokerLabel}`);
        else if (action !== "preserve-closed") toast.info(`No active trade on ${brokerLabel}`);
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
    pnlSignManuallySetRef.current = true;
    setPnlManualOverride(true);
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
  const initialStopN = useMemo(() => {
    const firstSl = stopAdjustments.find((a) => a.kind === "sl");
    return firstSl ? firstSl.toPrice : stopN;
  }, [stopAdjustments, stopN]);
  const hasTrailedStop = stopAdjustments.filter((a) => a.kind === "sl").length >= 2;
  const riskStopN = hasTrailedStop ? initialStopN : stopN;
  const levelNote = (() => {
    if (!direction || entryN === null) return null;
    if (riskStopN !== null && (isLong ? riskStopN >= entryN : riskStopN <= entryN)) return `Stop sits ${isLong ? "below" : "above"} entry.`;
    if (targetN !== null && (isLong ? targetN <= entryN : targetN >= entryN)) return `Target sits ${isLong ? "above" : "below"} entry.`;
    return null;
  })();
  const riskPts = entryN !== null && riskStopN !== null ? Math.abs(entryN - riskStopN) : null;
  const rewardPts = entryN !== null && targetN !== null ? Math.abs(targetN - entryN) : null;
  const movePts = direction && entryN !== null && exitN !== null ? (isLong ? exitN - entryN : entryN - exitN) : null;
  const partialsBreakdown = useMemo(
    () =>
      computePartialsNetPnl({
        direction,
        entryPrice: entryN,
        finalExitPrice: exitN,
        totalQty: Number.isFinite(quantityValue) ? quantityValue : 1,
        symbol: finalInstrument,
        partialExits,
      }),
    [direction, entryN, exitN, quantityValue, finalInstrument, partialExits],
  );
  useEffect(() => {
    if (partialExits.length === 0 || pnlManualOverride) return;
    if (partialsBreakdown.totalNetPnl === null) return;
    setPnl(String(partialsBreakdown.totalNetPnl));
  }, [partialExits.length, partialsBreakdown.totalNetPnl, pnlManualOverride]);
  useEffect(() => {
    if (partialExits.length > 0 && !pnlManualOverride) return;
    if (pnlSignManuallySetRef.current || movePts === null || movePts === 0) return;
    const shouldBeNeg = movePts < 0;
    setPnl((prev) => {
      const t = prev.trim();
      const unsigned = t.replace(/^-/, "");
      if (!unsigned) return shouldBeNeg ? "-" : "";
      return shouldBeNeg ? `-${unsigned}` : unsigned;
    });
  }, [movePts, partialExits.length, pnlManualOverride]);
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
          holdTimeSource:
            manualHoldMin.trim()
              ? "manual"
              : effectiveHoldMinutes !== null
                ? "auto"
                : live?.holdTimeSource ?? null,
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
                className="grid h-7 w-7 place-items-center rounded-full border border-line bg-well text-muted transition-colors hover:border-line-strong hover:bg-well-hover hover:text-ink"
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
                  className="absolute bottom-9 right-0 z-30 min-w-[136px] rounded-[14px] border border-line-strong bg-surface/95 p-1 shadow-[0_14px_32px_-8px_rgba(24,18,8,0.16)] dark:shadow-[0_14px_32px_-8px_rgba(0,0,0,0.7)] backdrop-blur-xl"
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
                        ? "bg-loss/15 text-loss"
                        : "text-muted hover:bg-well-hover hover:text-ink",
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
      <SegmentedControl
        layoutId="trade-mode-seg"
        size="slim"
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
                <span className="shrink-0 rounded-full bg-profit/14 px-2 py-0.5 text-[10.5px] font-semibold text-profit">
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
            {step === "trade" || step === "autopsy" ? (
              <LrActionButton
                shortcut={!embedded}
                disabled={!gate.ok}
                loading={saving || (step === "autopsy" && autopsy.saving)}
                success={step === "trade" && justSaved}
                onClick={onContinue}
                onDisabledClick={triggerMissingFieldPulse}
              >
                {continueLabel}
              </LrActionButton>
            ) : (
              <PrimaryButton
                shortcut={!embedded}
                disabled={!gate.ok}
                loading={saving}
                onClick={onContinue}
                onDisabledClick={triggerMissingFieldPulse}
              >
                {continueLabel}
              </PrimaryButton>
            )}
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
                          ? "border-profit/40 bg-profit/[0.14] text-profit"
                          : "border-line bg-well text-muted hover:border-gold/45 hover:bg-well-hover hover:text-ink",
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
                    className="inline-flex min-h-8 items-center gap-2 rounded-full border border-line bg-well px-3 py-1 text-[12px] font-medium text-ink backdrop-blur-xl transition-colors hover:border-gold/45 hover:bg-well-hover active:scale-[0.97]"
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
                      className="min-h-9 rounded-full border border-line bg-well px-3.5 py-1 text-[12.5px] font-medium text-muted backdrop-blur-xl transition-colors hover:border-line-strong hover:bg-well-hover hover:text-ink"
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
                      <div className="h-[3px] overflow-hidden rounded-full bg-line">
                        <div className="h-full rounded-full bg-profit transition-[width] duration-300" style={{ width: `${(confirmedRules / rules.length) * 100}%` }} />
                      </div>
                      <GlassCard className="divide-y divide-line/70">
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
                                "flex min-h-[52px] w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-well active:bg-well-hover",
                                checked && "bg-profit/[0.06]",
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className={cn(
                                    "mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-200",
                                    checked ? "border-profit bg-profit text-canvas" : "border-line-strong text-transparent",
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
                                <span className="mt-0.5 shrink-0 self-start rounded-full border border-line/70 bg-well px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted">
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
            <LogTradeStep
              embedded={embedded}
              createdId={createdId}
              mode={mode}
              sym={sym}
              currency={settings.currency}
              tradeDate={tradeDate}
              onTradeDateChange={setTradeDate}
              instrument={instrument}
              finalInstrument={finalInstrument}
              suggestedInstruments={suggestedInstruments}
              onInstrumentChange={(v) => {
                manualFieldEditsRef.current.instrument = true;
                setInstrument(v);
              }}
              pnl={pnl}
              pnlValue={pnlValue}
              pnlInvalid={pnlInvalid}
              isPnlNegative={isPnlNegative}
              pnlPulseSeq={pnlPulseSeq}
              onPnlChange={(nextPnl) => {
                pnlEditedManuallyRef.current = true;
                setPnlManualOverride(true);
                setPnl(nextPnl);
              }}
              onTogglePnlSign={togglePnlSign}
              onSetPnlSign={setPnlSign}
              pnlManualOverride={pnlManualOverride}
              partialsBreakdown={partialsBreakdown}
              onRecalculatePnlFromPartials={() => {
                setPnlManualOverride(false);
                pnlEditedManuallyRef.current = false;
                pnlSignManuallySetRef.current = false;
                if (partialsBreakdown.totalNetPnl !== null) {
                  setPnl(String(partialsBreakdown.totalNetPnl));
                }
              }}
              direction={direction}
              dirPulseSeq={dirPulseSeq}
              onDirectionChange={(v) => {
                manualFieldEditsRef.current.direction = true;
                setDirection(v);
              }}
              directionPnlMismatch={directionPnlMismatch}
              entryPrice={entryPrice}
              onEntryPriceChange={(v) => {
                manualFieldEditsRef.current.entryPrice = Boolean(v.trim());
                setEntryPrice(cleanPrice(v));
              }}
              onEntryPriceBlur={() => {
                if (entryPrice.trim()) setEntryPrice(formatPriceOnBlur(entryPrice));
              }}
              entryTime={entryTime}
              onEntryTimeChange={(t) => {
                manualFieldEditsRef.current.entryTime = true;
                setEntryTime(t);
              }}
              exitPrice={exitPrice}
              onExitPriceChange={(v) => {
                manualFieldEditsRef.current.exitPrice = Boolean(v.trim());
                setExitPrice(cleanPrice(v));
              }}
              onExitPriceBlur={() => {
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
              exitTime={exitTime}
              onExitTimeChange={(t) => {
                manualFieldEditsRef.current.exitTime = true;
                setExitTime(t);
              }}
              isValidExitTime={isValidExitTime}
              movePts={movePts}
              holdDurationLabel={holdDurationLabel}
              autoHoldMin={autoHoldMin}
              manualHoldMin={manualHoldMin}
              onManualHoldMinChange={setManualHoldMin}
              stopLoss={stopLoss}
              onStopLossChange={(v) => {
                manualFieldEditsRef.current.stopLoss = Boolean(v.trim());
                setStopLoss(cleanPrice(v));
              }}
              onStopLossBlur={() => {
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
              takeProfit={takeProfit}
              onTakeProfitChange={(v) => {
                manualFieldEditsRef.current.takeProfit = Boolean(v.trim());
                setTakeProfit(cleanPrice(v));
              }}
              onTakeProfitBlur={() => {
                if (takeProfit.trim()) setTakeProfit(formatPriceOnBlur(takeProfit));
              }}
              riskPts={riskPts}
              rewardPts={rewardPts}
              realizedR={realizedR}
              levelNote={levelNote}
              stopAdjustments={stopAdjustments}
              onStopAdjustmentsChange={setStopAdjustments}
              onCurrentStopChange={(s) => {
                manualFieldEditsRef.current.stopLoss = Boolean(s.trim());
                setStopLoss(cleanPrice(s));
              }}
              maxProfit={maxProfit}
              onMaxProfitChange={setMaxProfit}
              maxLoss={maxLoss}
              onMaxLossChange={setMaxLoss}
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
              quantity={quantity}
              quantityValue={quantityValue}
              onQuantityChange={(v) => {
                manualFieldEditsRef.current.quantity = true;
                setQuantity(v);
              }}
              onStepQuantity={stepQuantity}
              rr={rr}
              onRrChange={setRr}
              brokerSource={brokerSource}
              brokerFees={brokerFees}
              tvSnapshot={tvSnapshot}
              partialExits={partialExits}
              onPartialExitsChange={(nextPartials) => {
                setPnlManualOverride(false);
                pnlEditedManuallyRef.current = false;
                pnlSignManuallySetRef.current = false;
                setPartialExits(nextPartials);
              }}
              linkedHedges={linkedHedges}
              onSyncBroker={() => {
                haptic.selection();
                pendingForceSyncRef.current = true;
                postToEmbedHost("edgebook:request-tv-state", { force: true, sessionId: journalSessionRef.current });
              }}
              newsSlot={groupedTradeNews.length > 0 ? <CompactNewsStrip groups={groupedTradeNews} /> : undefined}
              winOddsSlot={playbook.length === 0 && !createdId ? <WinOddsCard draft={draftPlan} entries={entries} plans={plans} /> : undefined}
              importRows={importRows}
              importError={importError}
              onLoadImportFile={(f) => {
                void loadImportFile(f);
              }}
              onClearImport={() => {
                setImportRows(null);
                setImportError(null);
              }}
            />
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
            <ReviewStep
              a={autopsy}
              embedded={embedded}
              highlightField={reviewHighlight.field}
              highlightSeq={reviewHighlight.seq}
              onAddChart={() => go("chart")}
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
