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
  LIVE_SYNC_CHANNEL,
  flushQueuedLiveEnvelopes,
  mergeLiveDraftEnvelope,
  publishLiveDraftEnvelope,
  readStoredLiveEnvelope,
  resolvePendingOnBlur,
  valuesEqual,
  type FieldConflict,
  type LiveDraftEnvelope,
  type LivePlanFieldKey,
  type LivePlanFieldMap,
  type PendingRemoteField,
} from "@/lib/live-plan-sync";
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
import {
  computeTradeLifecycleMetrics,
  mergeLifecycleEvents,
  mergePriceSamples,
  type PriceSample,
  type TradeLifecycleEvent,
} from "@/lib/trade-lifecycle";
import { toast } from "@/components/ui/toast";
import { ImageUploader, type UploadItem } from "./image-uploader";
import { AutopsyBody, useAutopsy } from "./autopsy";
import { RiskMeter } from "./risk-meter";
import { WinOddsCard } from "./win-odds-card";
import { WinOddsRing } from "./win-odds-ring";
import type { PlanDraft } from "@/lib/prediction";
import { analyzePreTradeThought } from "@/lib/ai-brain";
import type { InterventionAction, PlanSnapshot } from "@/lib/minato/plan-intervention";
import { PlanIntervention } from "./plan-intervention";
import { usePlanIntervention } from "./use-plan-intervention";
import { useMacroCalendar } from "./use-macro-calendar";
import { getMacroEventsForDate } from "@/lib/macro-news";
import {
  detectNyKillZone,
} from "@/lib/trade-timing";
import { useMinatoReminders } from "@/lib/minato/reminders";
import { ruleStats, statFor } from "@/lib/rule-stats";
import { MISTAKE_CATEGORIES } from "@/lib/mistakes";
import {
  BinaryChoice,
  CheckRow,
  Collapse,
  Stepper,
  ChoiceCard,
  Disclosure,
  Hint,
  IconCheck,
  Label,
  PrimaryButton,
  QuietButton,
  Segmented,
  Reveal,
  SheetFrame,
  StepTitle,
  StepTransition,
  TextBox,
  useIsDesktop,
  type Rail,
  GlyphArrowIn,
  GlyphArrowOut,
  GlyphStop,
  GlyphTarget,
  IconTile,
  StatStrip,
} from "./flow-ui";
import {
  ExecutionPriceCard,
  LivePnlHero,
  computeAutoPnl,
} from "./trade-execution-fields";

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

const IconPlus = () => (
  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden>
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const GlyphCamera = () => (
  <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h2l1.3-1.8a1.5 1.5 0 0 1 1.2-.6h2a1.5 1.5 0 0 1 1.2.6L15.5 6h2A2.5 2.5 0 0 1 20 8.5v9a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.5v-9Z" />
    <circle cx="12" cy="12.5" r="3.2" />
  </svg>
);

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
const fmtPts = (n: number) => String(Math.round(n * 100) / 100);
const minutesBetween = (a: string, b: string): number | null => {
  const m = (t: string) => {
    const x = /^(\d{2}):(\d{2})/.exec(t);
    return x ? Number(x[1]) * 60 + Number(x[2]) : null;
  };
  const s1 = m(a),
    s2 = m(b);
  return s1 === null || s2 === null || s2 < s1 ? null : s2 - s1;
};
const fmtHeld = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ""}`);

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
  const carriedPlanRef = useRef(false);
  const discardingRef = useRef(false);
  const draftSaveTimerRef = useRef<number | null>(null);
  const onResetFlowRef = useRef(onResetFlow);
  onResetFlowRef.current = onResetFlow;

  // Discipline gate: planning a 2nd (or later) trade after a loss stops at the plan until it is acknowledged.
  const today = todayKey();
  const todaysPlan = dailyPlans[today] ?? null;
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
  const [tradeEvents, setTradeEvents] = useState<TradeLifecycleEvent[]>([]);
  const [pricePath, setPricePath] = useState<PriceSample[]>([]);
  const [postExitPath, setPostExitPath] = useState<PriceSample[]>([]);
  const [postExitWindowMinutes, setPostExitWindowMinutes] = useState<number>(30);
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
  const [levelsOpen, setLevelsOpen] = useState(false);
  const [quantity, setQuantity] = useState("1");
  const [pnlDone, setPnlDone] = useState(false);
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
    setEntryAt(null);
    setClosedAt(null);
    setPartialExits([]);
    setLinkedHedges([]);
    setRealizedPnl(null);
    setUnrealizedPnl(null);
    setQuantity("1");
    setPnlDone(false);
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
    setTradeEvents([]);
    setPricePath([]);
    setPostExitPath([]);
    setPostExitWindowMinutes(30);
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
    setLevelsOpen(false);
    setImportRows(null);
    setImportError(null);
    setCreatedId(null);
    imagesRef.current = [];
    setImages([]);
    setSaving(false);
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
      setLevelsOpen(
        Boolean(
          cached.entryPrice ||
            cached.exitPrice ||
            cached.stopLoss ||
            cached.takeProfit ||
            cached.maxProfit ||
            cached.maxLoss ||
            cached.stopAdjustments?.length ||
            cached.profitLeftReasonKey,
        ),
      );
      setQuantity(cached.quantity || "1");
      setPnlDone(Boolean(cached.pnl));
      setImages((cached.images ?? []).map((meta) => ({ meta, blob: null })));
      setCreatedId(null);
      setSaving(false);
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
      setTradeEvents([]);
      setPricePath([]);
      setPostExitPath([]);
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
      setTradeEvents([]);
      setPricePath([]);
      setPostExitPath([]);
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
    if (resolved.tradeEvents.length > 0) {
      setTradeEvents((prev) => mergeLifecycleEvents(prev, resolved.tradeEvents));
    }
    if (resolved.pricePath.length > 0) {
      setPricePath((prev) => mergePriceSamples(prev, resolved.pricePath));
    }
    if (resolved.postExitPath.length > 0) {
      setPostExitPath((prev) => mergePriceSamples(prev, resolved.postExitPath));
    }
    if (resolved.postExitWindowMinutes != null) {
      setPostExitWindowMinutes(resolved.postExitWindowMinutes);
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

  /* ---------------- two-way live auto-sync (Plan & Record <-> Quick Plan overlay) ---------------- */
  const liveSourceIdRef = useRef<string>(uid(embedded ? "qp" : "site"));
  const liveRevRef = useRef<number>(0);
  const fieldTimestampsRef = useRef<Partial<Record<LivePlanFieldKey, number>>>({});
  const fieldWritersRef = useRef<Partial<Record<LivePlanFieldKey, string>>>({});
  const focusedFieldRef = useRef<LivePlanFieldKey | null>(null);
  const pendingRemoteRef = useRef<Partial<Record<LivePlanFieldKey, PendingRemoteField>>>({});
  const prevFieldsRef = useRef<LivePlanFieldMap | null>(null);
  const applyingRemoteRef = useRef<boolean>(false);
  const livePublishTimerRef = useRef<number | null>(null);
  const [activeConflicts, setActiveConflicts] = useState<FieldConflict[]>([]);
  const [offlinePendingCount, setOfflinePendingCount] = useState<number>(0);

  const liveFieldsSnapshot = useMemo<LivePlanFieldMap>(
    () => ({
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
      maxProfit,
      maxLoss,
      exitReason,
      profitLeftReasonKey,
      profitLeftReason,
    }),
    [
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
      maxProfit,
      maxLoss,
      exitReason,
      profitLeftReasonKey,
      profitLeftReason,
    ],
  );
  const liveFieldsRef = useRef<LivePlanFieldMap>(liveFieldsSnapshot);
  liveFieldsRef.current = liveFieldsSnapshot;

  const applyLiveFieldPatch = (patch: Partial<LivePlanFieldMap>) => {
    const keys = Object.keys(patch) as LivePlanFieldKey[];
    if (keys.length === 0) return;
    applyingRemoteRef.current = true;
    for (const k of keys) {
      const v = patch[k];
      switch (k) {
        case "thesis": setThesis(String(v ?? "")); break;
        case "dailyBias": if (v) setDailyBias(v as DailyBiasAnalysis); break;
        case "setupQuality": setSetupQuality((v as SetupQuality | null) ?? null); break;
        case "emotion": setEmotion((v as (typeof PLAN_EMOTIONS)[number] | "") ?? ""); break;
        case "emotionReason": setEmotionReason(String(v ?? "")); break;
        case "watch": if (Array.isArray(v)) setWatch(v as string[]); break;
        case "instrument": setInstrument(String(v ?? DEFAULT_INSTRUMENT)); break;
        case "draw": setDraw(String(v ?? "")); break;
        case "playbookId": setPlaybookId(String(v ?? "")); break;
        case "ruleStates": if (v && typeof v === "object") setRuleStates(v as Record<string, PlanRuleState>); break;
        case "pnl": setPnl(String(v ?? "")); break;
        case "direction": setDirection((v as TradeDirection | null) ?? null); break;
        case "tradeDate": if (typeof v === "string" && v) setTradeDate(v); break;
        case "rr": setRr(String(v ?? "")); break;
        case "entryTime": setEntryTime(String(v ?? "")); break;
        case "exitTime": setExitTime(String(v ?? "")); break;
        case "entryPrice": setEntryPrice(String(v ?? "")); break;
        case "exitPrice": setExitPrice(String(v ?? "")); break;
        case "stopLoss": setStopLoss(String(v ?? "")); break;
        case "takeProfit": setTakeProfit(String(v ?? "")); break;
        case "quantity": setQuantity(String(v ?? "1")); break;
        case "maxProfit": setMaxProfit(String(v ?? "")); break;
        case "maxLoss": setMaxLoss(String(v ?? "")); break;
        case "exitReason": setExitReason((v as JournalEntry["exitReason"]) ?? null); break;
        case "profitLeftReasonKey": setProfitLeftReasonKey((v as ProfitLeftReason | null) ?? null); break;
        case "profitLeftReason": setProfitLeftReason(String(v ?? "")); break;
      }
    }
    window.setTimeout(() => {
      applyingRemoteRef.current = false;
    }, 0);
  };

  const handleIncomingLiveEnvelope = (incoming: LiveDraftEnvelope | null | undefined) => {
    if (!incoming || incoming.v !== 1 || incoming.date !== todayKey()) return;
    if (incoming.sourceId === liveSourceIdRef.current) return;
    const merged = mergeLiveDraftEnvelope({
      localFields: liveFieldsRef.current,
      localTimestamps: fieldTimestampsRef.current,
      localWriters: fieldWritersRef.current,
      localSourceId: liveSourceIdRef.current,
      focusedField: focusedFieldRef.current,
      pendingRemote: pendingRemoteRef.current,
      incoming,
    });
    fieldTimestampsRef.current = merged.nextTimestamps;
    fieldWritersRef.current = merged.nextWriters;
    pendingRemoteRef.current = merged.nextPending;
    if (merged.conflicts.length > 0) {
      setActiveConflicts((prev) => {
        const byField = new Map<LivePlanFieldKey, FieldConflict>();
        for (const c of prev) byField.set(c.field, c);
        for (const c of merged.conflicts) byField.set(c.field, c);
        return Array.from(byField.values());
      });
    }
    if (Object.keys(merged.patch).length > 0) {
      applyLiveFieldPatch(merged.patch);
    }
  };
  const handleIncomingLiveEnvelopeRef = useRef(handleIncomingLiveEnvelope);
  handleIncomingLiveEnvelopeRef.current = handleIncomingLiveEnvelope;

  // Focus-lock: track active input field and merge deferred remote edits on blur
  useEffect(() => {
    if (!open) return;
    const ID_TO_FIELD: Record<string, LivePlanFieldKey> = {
      "flow-plan": "thesis",
      "flow-instrument": "instrument",
      "flow-pnl": "pnl",
      "flow-entry-price": "entryPrice",
      "flow-exit-price": "exitPrice",
      "flow-in": "entryTime",
      "flow-out": "exitTime",
      "flow-sl": "stopLoss",
      "flow-tp": "takeProfit",
      "flow-qty": "quantity",
      "flow-date": "tradeDate",
      "flow-rr": "rr",
    };
    const resolveField = (el: EventTarget | null): LivePlanFieldKey | null => {
      if (!(el instanceof HTMLElement)) return null;
      const attr = el.getAttribute("data-sync-field") as LivePlanFieldKey | null;
      if (attr) return attr;
      if (el.id && ID_TO_FIELD[el.id]) return ID_TO_FIELD[el.id]!;
      return null;
    };
    const onFocusIn = (e: FocusEvent) => {
      const key = resolveField(e.target);
      if (key) focusedFieldRef.current = key;
    };
    const onFocusOut = (e: FocusEvent) => {
      const key = resolveField(e.target) ?? focusedFieldRef.current;
      if (!key) return;
      if (focusedFieldRef.current === key) focusedFieldRef.current = null;
      const pending = pendingRemoteRef.current[key];
      if (!pending) return;
      delete pendingRemoteRef.current[key];
      const res = resolvePendingOnBlur({
        field: key,
        localValue: liveFieldsRef.current[key],
        localTs: fieldTimestampsRef.current[key] ?? 0,
        localWriter: fieldWritersRef.current[key] ?? liveSourceIdRef.current,
        pending,
      });
      if (res.nextTs !== undefined) fieldTimestampsRef.current[key] = res.nextTs;
      if (res.nextWriter !== undefined) fieldWritersRef.current[key] = res.nextWriter;
      if (res.conflict) {
        setActiveConflicts((prev) => [...prev.filter((c) => c.field !== key), res.conflict!]);
      }
      if (res.applyValue !== undefined) {
        applyLiveFieldPatch({ [key]: res.applyValue } as Partial<LivePlanFieldMap>);
      }
    };
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      focusedFieldRef.current = null;
    };
  }, [open]);

  // Subscribe to BroadcastChannel, storage, extension relay, and offline reconnect flush
  useEffect(() => {
    if (!open) return;
    const stored = readStoredLiveEnvelope(todayKey());
    if (stored) handleIncomingLiveEnvelopeRef.current(stored);

    let channel: BroadcastChannel | null = null;
    try {
      if ("BroadcastChannel" in window) {
        channel = new BroadcastChannel(LIVE_SYNC_CHANNEL);
        channel.onmessage = (ev) => {
          handleIncomingLiveEnvelopeRef.current(ev.data as LiveDraftEnvelope);
        };
      }
    } catch {
      /* ignore */
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== "edgebook:live-plan-envelope:v1" || !ev.newValue) return;
      try {
        handleIncomingLiveEnvelopeRef.current(JSON.parse(ev.newValue) as LiveDraftEnvelope);
      } catch {
        /* ignore */
      }
    };
    const onRemote = (ev: Event) => {
      const detail = (ev as CustomEvent<{ envelope?: LiveDraftEnvelope }>).detail;
      if (detail?.envelope) handleIncomingLiveEnvelopeRef.current(detail.envelope);
    };
    const doFlush = () => {
      const remaining = flushQueuedLiveEnvelopes({ embedded, postToHost: postToEmbedHost });
      setOfflinePendingCount(remaining);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") doFlush();
    };

    window.addEventListener("storage", onStorage);
    window.addEventListener("edgebook:live-draft-remote", onRemote);
    window.addEventListener("online", doFlush);
    window.addEventListener("edgebook:host-ready", doFlush);
    document.addEventListener("visibilitychange", onVisibility);
    doFlush();

    return () => {
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("edgebook:live-draft-remote", onRemote);
      window.removeEventListener("online", doFlush);
      window.removeEventListener("edgebook:host-ready", doFlush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [open, embedded]);

  // Publish local field diffs with per-field timestamps (debounced 180ms)
  useEffect(() => {
    if (!open || discardingRef.current || createdId || step === "autopsy" || step === "done") {
      prevFieldsRef.current = liveFieldsSnapshot;
      return;
    }
    if (!prevFieldsRef.current) {
      prevFieldsRef.current = liveFieldsSnapshot;
      return;
    }
    if (applyingRemoteRef.current) {
      prevFieldsRef.current = liveFieldsSnapshot;
      return;
    }
    const prev = prevFieldsRef.current;
    const changed: Partial<LivePlanFieldMap> = {};
    const changedTs: Partial<Record<LivePlanFieldKey, number>> = {};
    const changedWriters: Partial<Record<LivePlanFieldKey, string>> = {};
    const now = Date.now();
    for (const key of Object.keys(liveFieldsSnapshot) as LivePlanFieldKey[]) {
      if (!valuesEqual(prev[key], liveFieldsSnapshot[key])) {
        (changed as Record<string, unknown>)[key] = liveFieldsSnapshot[key];
        fieldTimestampsRef.current[key] = now;
        fieldWritersRef.current[key] = liveSourceIdRef.current;
        changedTs[key] = now;
        changedWriters[key] = liveSourceIdRef.current;
      }
    }
    prevFieldsRef.current = liveFieldsSnapshot;
    if (Object.keys(changed).length === 0) return;

    if (livePublishTimerRef.current !== null) window.clearTimeout(livePublishTimerRef.current);
    livePublishTimerRef.current = window.setTimeout(() => {
      livePublishTimerRef.current = null;
      if (discardingRef.current) return;
      const rev = ++liveRevRef.current;
      const env: LiveDraftEnvelope = {
        v: 1,
        opId: `${liveSourceIdRef.current}:${rev}:${Date.now()}`,
        rev,
        date: todayKey(),
        sourceId: liveSourceIdRef.current,
        origin: embedded ? "overlay" : "site",
        sentAt: Date.now(),
        fields: liveFieldsRef.current,
        fieldTimestamps: { ...fieldTimestampsRef.current },
        fieldWriters: { ...fieldWritersRef.current },
      };
      const ok = publishLiveDraftEnvelope(env, { embedded, postToHost: postToEmbedHost });
      setOfflinePendingCount(ok ? 0 : 1);
    }, 180);

    return () => {
      if (livePublishTimerRef.current !== null) {
        window.clearTimeout(livePublishTimerRef.current);
        livePublishTimerRef.current = null;
      }
    };
  }, [open, embedded, createdId, step, liveFieldsSnapshot]);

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
    postToEmbedHost("edgebook:state", {
      step,
      attachedCount: images.length,
      syncPhase: effectivePhase,
      syncMessage: syncStatus.message,
      pendingCount: syncStatus.pendingCount + offlinePendingCount,
      lastSyncedAt: syncStatus.lastSyncedAt,
      conflictCount: activeConflicts.length,
      conflictFields: activeConflicts.map((c) => c.field),
    });
  }, [
    embedded,
    open,
    step,
    images.length,
    effectivePhase,
    syncStatus.message,
    syncStatus.pendingCount,
    syncStatus.lastSyncedAt,
    offlinePendingCount,
    activeConflicts,
  ]);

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
  const manualReady = Number.isFinite(pnlValue);
  const quantityValue = quantity.trim() === "" ? NaN : Number(quantity);
  const quantityOk = Number.isFinite(quantityValue) && quantityValue > 0;
  const entryN = parsePrice(entryPrice),
    exitN = parsePrice(exitPrice),
    stopN = parsePrice(stopLoss),
    targetN = parsePrice(takeProfit);
  const isLong = direction === "long";
  const levelNote = (() => {
    if (!direction || entryN === null) return null;
    if (stopN !== null && (isLong ? stopN >= entryN : stopN <= entryN)) return `For a ${direction}, the stop sits ${isLong ? "below" : "above"} your entry.`;
    if (targetN !== null && (isLong ? targetN <= entryN : targetN >= entryN)) return `For a ${direction}, the target sits ${isLong ? "above" : "below"} your entry.`;
    return null;
  })();
  const riskPts = entryN !== null && stopN !== null ? Math.abs(entryN - stopN) : null;
  const rewardPts = entryN !== null && targetN !== null ? Math.abs(targetN - entryN) : null;
  const movePts = direction && entryN !== null && exitN !== null ? (isLong ? exitN - entryN : entryN - exitN) : null;
  const realizedR = movePts !== null && riskPts !== null && riskPts > 0 ? movePts / riskPts : null;
  const exactHold = exitN !== null ? formatHoldDurationMs(entryAt, closedAt) : null;
  const heldMin =
    exitN !== null
      ? exactHold?.minutes ?? (entryTime.trim() && exitTime.trim() ? minutesBetween(entryTime, exitTime) : null)
      : null;
  const effectiveHoldMinutes = heldMin;
  const holdDurationLabel = exactHold?.label ?? (heldMin !== null ? fmtHeld(heldMin) : null);
  const timeChronologyInvalid = Boolean(entryTime.trim() && exitTime.trim() && minutesBetween(entryTime, exitTime) === null);
  const autoPnl = useMemo(
    () =>
      computeAutoPnl({
        direction,
        entryPrice: entryN,
        exitPrice: exitN,
        quantity: quantityOk ? quantityValue : null,
        instrument: finalInstrument,
      }),
    [direction, entryN, exitN, quantityOk, quantityValue, finalInstrument],
  );
  useEffect(() => {
    if (autoPnl !== null && !pnlEditedManuallyRef.current && !activeTvTradeKeyRef.current) {
      setPnl(String(autoPnl));
    }
  }, [autoPnl]);
  const heroMetrics = useMemo(() => {
    const out: { label: string; value: string; tone?: "profit" | "loss" | "gold" }[] = [];
    if (movePts !== null) {
      out.push({
        label: "Move",
        value: `${movePts > 0 ? "+" : movePts < 0 ? "−" : ""}${fmtPts(Math.abs(movePts))} pts`,
        tone: movePts > 0 ? "profit" : movePts < 0 ? "loss" : undefined,
      });
    }
    if (realizedR !== null) {
      out.push({
        label: "R",
        value: `${realizedR > 0 ? "+" : realizedR < 0 ? "−" : ""}${Math.abs(realizedR).toFixed(2)}R`,
        tone: "gold",
      });
    }
    if (holdDurationLabel) {
      out.push({ label: "Held", value: holdDurationLabel });
    }
    return out;
  }, [movePts, realizedR, holdDurationLabel]);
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
  useEffect(() => {
    if (manualReady) setPnlDone(true);
  }, [manualReady]);
  useEffect(() => {
    if (entryPrice || exitPrice || stopLoss || takeProfit || maxProfit || maxLoss || stopAdjustments.length > 0) setLevelsOpen(true);
  }, [entryPrice, exitPrice, stopLoss, takeProfit, maxProfit, maxLoss, stopAdjustments.length]);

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
    tradeEvents: live.tradeEvents,
    pricePath: live.pricePath,
    postExitPath: live.postExitPath,
    postExitWindowMinutes: live.postExitWindowMinutes,
    lifecycleMetrics: live.lifecycleMetrics,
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
          ...(tradeEvents.length > 0 || pricePath.length > 0 || postExitPath.length > 0
            ? {
                tradeEvents: tradeEvents.length ? tradeEvents : live?.tradeEvents,
                pricePath: pricePath.length ? pricePath : live?.pricePath,
                postExitPath: postExitPath.length ? postExitPath : live?.postExitPath,
                postExitWindowMinutes,
                lifecycleMetrics: computeTradeLifecycleMetrics({
                  instrument: finalInstrument,
                  direction,
                  entryPrice: entryN,
                  exitPrice: exitN,
                  quantity: quantityValue,
                  initialSl: trail.initialSl ?? stopN,
                  initialTp: targetN,
                  events: tradeEvents.length ? tradeEvents : live?.tradeEvents,
                  pricePath: pricePath.length ? pricePath : live?.pricePath,
                  postExitPath: postExitPath.length ? postExitPath : live?.postExitPath,
                  postExitWindowMinutes,
                }),
              }
            : {}),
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

  const continueRef = useRef(onContinue);
  continueRef.current = onContinue;
  useEffect(() => {
    if (!open || lockOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        continueRef.current();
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
      <div className="space-y-2.5">
        <div>
          <p className="text-[14px] font-semibold tracking-[-0.01em] text-ink">{weekdayLong(today)}</p>
          <p className="mt-0.5 text-[12.5px] text-faint">{formatDateMedium(today)}</p>
        </div>
        <div
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium",
            activeConflicts.length > 0
              ? "bg-loss/15 text-loss"
              : isOffline
                ? "bg-ink/10 text-muted"
                : "bg-gold/14 text-gold",
          )}
          title={
            activeConflicts.length > 0
              ? `Conflict resolved by timestamp on: ${activeConflicts.map((c) => c.field).join(", ")}`
              : isOffline
                ? "Offline mode: your plan and charts are saved in browser cache and will sync automatically when internet returns."
                : "Every step is synced locally and with Google Drive."
          }
        >
          <span
            className={cn(
              "h-1.5 w-1.5 rounded-full",
              activeConflicts.length > 0
                ? "animate-pulse bg-loss"
                : isOffline
                  ? "bg-faint"
                  : "bg-gold-strong",
            )}
            aria-hidden
          />
          <span>
            {activeConflicts.length > 0
              ? `Conflict (${activeConflicts.length})`
              : isOffline
                ? "Offline · Queued"
                : "Synced"}
          </span>
        </div>
        {restoredFromCache && !createdId && (
          <div className="flex items-center justify-between text-[11.5px] text-muted">
            <span>Draft restored</span>
            <button
              type="button"
              onClick={() => {
                for (const item of images) {
                  void dataStore.deleteImage(item.meta.id).catch(() => undefined);
                }
                resetFresh();
              }}
              className="font-medium text-gold hover:underline"
            >
              Reset
            </button>
          </div>
        )}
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
    failed: "Sync failed",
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
        title={syncStatus.message ? `${syncStatus.message} — Click to retry` : "Sync failed — Click to retry Google Drive sync"}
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

  const sheet = (
    <SheetFrame
      embedded={embedded}
      rail={rail}
      onClose={handleAbortAndClose}
      onBack={inlineLock ? undefined : back ? () => go(back) : undefined}
      headerRight={embedded ? null : syncBadge}
      hint={
        inlineLock ? (
          <Hint text={thirdTrade ? "Third trade lockout" : "Discipline pause"} tone="muted" />
        ) : step === "done" ? null : (
          <div className="flex items-center gap-2 min-w-0">
            <Hint text={hintText} tone={hintTone} />
            {embedded && images.length > 0 && step !== "chart" && (
              <span className="shrink-0 rounded-full bg-gold/15 px-2 py-0.5 text-[10.5px] font-semibold text-gold">
                {images.length}/2 img
              </span>
            )}
          </div>
        )
      }
      actions={
        inlineLock ? (
          <>
            <QuietButton onClick={handleAbortAndClose}>Done for today</QuietButton>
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
            <PrimaryButton shortcut={!embedded} disabled={!gate.ok} loading={saving || (step === "autopsy" && autopsy.saving)} onClick={onContinue}>
              {continueLabel}
            </PrimaryButton>
          </>
        )
      }
    >
      {inlineLock ? (
        <div className="py-2">
          <div className="rounded-[20px] border border-loss/25 bg-raised p-4 shadow-panel">
            <div className="flex items-start gap-3">
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-loss/30 bg-loss/[0.08] text-loss">
                <ShieldIcon className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h2 className="text-[19px] font-semibold leading-tight tracking-[-0.02em] text-ink">
                  {thirdTrade ? "Time to stop for today" : "Pause before trade #2"}
                </h2>
                <p className="mt-1.5 text-[13px] leading-snug text-muted">
                  {thirdTrade ? (
                    <>
                      That&apos;s <strong className="text-loss">{lossesToday} losses</strong> today. A third trade is where tilt takes over. Step away and come back fresh tomorrow.
                    </>
                  ) : (
                    <>
                      You have <strong className="text-loss">1 loss</strong> today. Reset and review it first. Continue only if this is a fresh, planned setup.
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
                    ? "I'm trading beyond my 2-trade plan and I take responsibility."
                    : "I've reset and this trade follows my plan."
                }
              />
            </div>
          </div>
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
                </div>
              </motion.div>
              <div className={cn("space-y-4 transition-[padding] duration-200", planFocusActive ? "pt-1" : "pt-4")}>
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
                {!planFocusActive && (
                  <div className="rounded-[18px] border border-line bg-raised/90 p-3.5 space-y-3 sm:p-3 sm:space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="flow-instrument" className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                        Instrument
                      </label>
                      <input
                        id="flow-instrument"
                        data-sync-field="instrument"
                        value={instrument}
                        onChange={(e) => {
                          manualFieldEditsRef.current.instrument = true;
                          setInstrument(e.target.value.toUpperCase());
                        }}
                        placeholder="MNQ"
                        maxLength={16}
                        className="h-10 w-28 rounded-xl border border-line bg-canvas px-3 text-right text-[16px] font-semibold uppercase tracking-wide text-ink tabular-nums outline-none focus:border-gold/60 sm:h-7 sm:w-24 sm:rounded-lg sm:px-2 sm:text-[12.5px]"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:gap-1.5">
                      {(["MNQ", "NQ", "MES", "ES", "GC", "CL"] as const).map((symOpt) => (
                        <button
                          key={symOpt}
                          type="button"
                          onClick={() => {
                            haptic.selection();
                            manualFieldEditsRef.current.instrument = true;
                            setInstrument(symOpt);
                          }}
                          className={cn(
                            "h-10 min-w-[48px] rounded-full border px-3.5 text-[13px] font-semibold transition-colors sm:h-7 sm:min-w-0 sm:px-2.5 sm:text-[11.5px]",
                            finalInstrument === symOpt
                              ? "border-gold bg-gold text-on-gold"
                              : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink",
                          )}
                        >
                          {symOpt}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-line-soft pt-3 sm:pt-2.5">
                      <span className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                        Quality
                      </span>
                      <div className="flex items-center gap-2 sm:gap-1.5" role="radiogroup" aria-label="Setup quality">
                        {(["A+", "A", "B", "C"] as SetupQuality[]).map((q) => (
                          <button
                            key={q}
                            type="button"
                            role="radio"
                            aria-checked={setupQuality === q}
                            onClick={() => {
                              haptic.selection();
                              setSetupQuality(setupQuality === q ? null : q);
                            }}
                            className={cn(
                              "h-10 min-w-[44px] rounded-full border px-3 text-[13px] font-semibold transition-colors sm:h-7 sm:min-w-[34px] sm:px-2.5 sm:text-[11.5px]",
                              setupQuality === q
                                ? "border-gold bg-gold text-on-gold"
                                : "border-line bg-canvas text-muted hover:border-line-strong hover:text-ink",
                            )}
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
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
                    className="inline-flex min-h-8 items-center gap-2 rounded-full border border-line bg-raised px-3 py-1 text-[12px] font-medium text-ink transition-colors hover:border-gold/45 hover:bg-overlay active:scale-[0.97]"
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
                      className="min-h-9 rounded-full border border-line bg-raised px-3.5 py-1 text-[12.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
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
                      <div className="h-[3px] overflow-hidden rounded-full bg-line-soft">
                        <div className="h-full rounded-full bg-gold-strong transition-[width] duration-300" style={{ width: `${(confirmedRules / rules.length) * 100}%` }} />
                      </div>
                      <div className="divide-y divide-line-soft overflow-hidden rounded-[22px] border border-line bg-raised shadow-panel">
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
                                "flex w-full items-start justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-ink/[0.025] active:bg-ink/[0.05]",
                                checked && "bg-gold/[0.07]",
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-start gap-3">
                                <span
                                  className={cn(
                                    "mt-0.5 grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border transition-all duration-200",
                                    checked ? "border-gold-strong bg-gold-strong text-on-gold" : "border-line-strong text-transparent",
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
                                <span className="mt-0.5 shrink-0 self-start rounded-full bg-ink/[0.05] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-faint">
                                  {keptPct}% kept
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </Collapse>
                )}
              </AnimatePresence>
            </div>
          )}

          {step === "trade" && (
            <div className="space-y-6">
              {playbook.length === 0 && !createdId && <WinOddsCard draft={draftPlan} entries={entries} plans={plans} />}
              {!createdId && (
                <Segmented
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setSaveError(null);
                  }}
                  options={[
                    { id: "manual", label: "Manual" },
                    { id: "import", label: "Import CSV" },
                  ]}
                />
              )}

              {mode === "manual" && (
                <div className="space-y-6">
                  <LivePnlHero
                    id="flow-pnl"
                    sym={sym}
                    value={pnl}
                    onChange={(raw) => {
                      const cleaned = cleanNumber(raw);
                      pnlEditedManuallyRef.current = cleaned.trim() !== "";
                      setPnl(cleaned);
                    }}
                    autoFocus
                    invalid={pnlInvalid}
                    autoPnl={autoPnl}
                    isAutoSynced={autoPnl !== null && !pnlEditedManuallyRef.current}
                    onResetAuto={() => {
                      if (autoPnl !== null) {
                        pnlEditedManuallyRef.current = false;
                        setPnl(String(autoPnl));
                      }
                    }}
                    metrics={heroMetrics}
                  />

                  <div className="space-y-2.5">
                    <Label done={direction !== null}>Direction</Label>
                    <BinaryChoice
                      value={direction === null ? null : direction === "long"}
                      onChange={(v) => {
                        manualFieldEditsRef.current.direction = true;
                        setDirection(v ? "long" : "short");
                      }}
                      options={["Long", "Short"]}
                    />
                  </div>

                  <div className="space-y-2.5">
                    <Label done={entryN !== null && exitN !== null}>Entry &amp; exit</Label>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <ExecutionPriceCard
                        id="flow-entry-price"
                        title="Entry"
                        tone="gold"
                        glyph={<GlyphArrowIn />}
                        instrument={finalInstrument}
                        price={entryPrice}
                        onPrice={(v) => {
                          manualFieldEditsRef.current.entryPrice = Boolean(v.trim());
                          setEntryPrice(cleanPrice(v));
                        }}
                        time={entryTime}
                        onTime={(t) => {
                          manualFieldEditsRef.current.entryTime = true;
                          setEntryTime(t);
                        }}
                        timeId="flow-in"
                        timeInvalid={timeChronologyInvalid}
                      />
                      <ExecutionPriceCard
                        id="flow-exit-price"
                        title="Exit"
                        tone="neutral"
                        glyph={<GlyphArrowOut />}
                        instrument={finalInstrument}
                        price={exitPrice}
                        placeholder="—"
                        onPrice={(v) => {
                          manualFieldEditsRef.current.exitPrice = Boolean(v.trim());
                          setExitPrice(cleanPrice(v));
                        }}
                        onBlur={() => {
                          if (exitN !== null && !exitReason) {
                            const inf = inferExitReason({
                              exitPrice: exitN,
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
                        time={exitTime}
                        onTime={(t) => {
                          manualFieldEditsRef.current.exitTime = true;
                          setExitTime(t);
                        }}
                        timeId="flow-out"
                        timeInvalid={timeChronologyInvalid}
                        foot={
                          movePts !== null || heldMin !== null || exitReason ? (
                            <>
                              {movePts !== null && (
                                <span className={cn("font-medium", movePts > 0 && "text-profit", movePts < 0 && "text-loss")}>
                                  {movePts > 0 ? "+" : movePts < 0 ? "−" : ""}
                                  {fmtPts(Math.abs(movePts))} pts
                                </span>
                              )}
                              {movePts !== null && holdDurationLabel !== null && " · "}
                              {holdDurationLabel !== null && `held ${holdDurationLabel}`}
                              {exitReason && (
                                <>
                                  {(movePts !== null || holdDurationLabel !== null) && " · "}
                                  <span className="font-semibold uppercase tracking-[0.04em] text-muted">
                                    {exitReason === "sl"
                                      ? "STOP LOSS"
                                      : exitReason === "trailed-sl"
                                        ? "TRAILED SL"
                                        : exitReason === "tp"
                                          ? "TAKE PROFIT"
                                          : exitReason === "breakeven"
                                            ? "BREAKEVEN"
                                            : "MANUAL"}
                                  </span>
                                </>
                              )}
                            </>
                          ) : undefined
                        }
                      />
                    </div>
                    {timeChronologyInvalid && (
                      <p role="status" className="px-1 text-[12.5px] text-loss">
                        Exit time must be at or after entry time.
                      </p>
                    )}

                    {tradeDateHighImpactMacro.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                        {tradeDateHighImpactMacro.map((ev) => (
                          <span
                            key={ev.id}
                            className="inline-flex items-center gap-1.5 rounded-full bg-loss/[0.08] px-2.5 py-1 text-[12px] font-medium leading-none text-ink"
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-loss" aria-hidden />
                            <span>{ev.name}</span>
                            {ev.time && <span className="text-[11.5px] tabular-nums text-muted">{ev.time}</span>}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="space-y-3">
                    <div className="space-y-2.5">
                      <Label done={quantityOk} htmlFor="flow-qty">
                        Quantity
                      </Label>
                      <div className="flex items-center gap-3">
                        <div
                          onClick={() => document.getElementById("flow-qty")?.focus()}
                          className="flex h-14 min-w-0 flex-1 cursor-text items-center rounded-2xl border border-line bg-raised px-5 transition-colors duration-150 focus-within:border-gold/60"
                        >
                          <input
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
                            className="w-full min-w-0 border-0 bg-transparent p-0 text-[24px] font-semibold tracking-tight text-ink tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-muted/50"
                          />
                        </div>
                        <Stepper label="Quantity" onStep={stepQuantity} canDecrement={!(quantityValue <= 1)} />
                      </div>
                    </div>

                    {!levelsOpen ? (
                      <button
                        type="button"
                        onClick={() => setLevelsOpen(true)}
                        className="flex min-h-10 items-center gap-1.5 text-[14px] font-medium text-gold transition-opacity hover:opacity-80"
                      >
                        <IconPlus /> Add stop loss &amp; take profit
                      </button>
                    ) : (
                      <div className="space-y-3 pt-1">
                        <Label done={stopN !== null && targetN !== null}>Stop loss &amp; take profit</Label>
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <ExecutionPriceCard
                            id="flow-sl"
                            title="Stop loss"
                            tone="loss"
                            glyph={<GlyphStop />}
                            instrument={finalInstrument}
                            price={stopLoss}
                            onPrice={(v) => {
                              manualFieldEditsRef.current.stopLoss = Boolean(v.trim());
                              setStopLoss(cleanPrice(v));
                            }}
                            onBlur={() => {
                              if (stopN !== null && stopN > 0) {
                                setStopAdjustments((prev) =>
                                  recordPriceAdjustment(prev, {
                                    kind: "sl",
                                    toPrice: stopN,
                                    direction,
                                    entryPrice: entryN,
                                    source: "manual",
                                  }),
                                );
                              }
                            }}
                            invalid={levelNote !== null && stopN !== null && entryN !== null && (isLong ? stopN >= entryN : stopN <= entryN)}
                            foot={riskPts !== null ? `${fmtPts(riskPts)} pts from entry` : undefined}
                          />
                          <ExecutionPriceCard
                            id="flow-tp"
                            title="Take profit"
                            tone="profit"
                            glyph={<GlyphTarget />}
                            instrument={finalInstrument}
                            price={takeProfit}
                            onPrice={(v) => {
                              manualFieldEditsRef.current.takeProfit = Boolean(v.trim());
                              setTakeProfit(cleanPrice(v));
                            }}
                            invalid={levelNote !== null && targetN !== null && entryN !== null && (isLong ? targetN <= entryN : targetN >= entryN)}
                            foot={rewardPts !== null ? `${fmtPts(rewardPts)} pts from entry` : undefined}
                          />
                        </div>
                        {levelNote && (
                          <p role="status" className="px-1 text-[12.5px] text-loss">
                            {levelNote}
                          </p>
                        )}
                        {levelStats.length > 0 && <StatStrip stats={levelStats} />}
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
                    )}
                  </div>

                  {(pnlDone || maxProfit.trim() !== "" || maxLoss.trim() !== "" || exitN !== null) && (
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
                  )}

                  <div className="pt-7">
                    <Disclosure key={`more-detail-${resetSeq}`} label="More detail" defaultOpen={false}>
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2.5">
                          <Label htmlFor="flow-date">Day</Label>
                          <TextBox id="flow-date" type="date" max={todayKey()} value={tradeDate} onChange={(e) => setTradeDate(e.target.value)} />
                        </div>
                        <div className="space-y-2.5">
                          <Label htmlFor="flow-rr" hint={manualR === null && realizedR !== null ? "auto from your prices" : undefined}>
                            R multiple
                          </Label>
                          <TextBox
                            id="flow-rr"
                            inputMode="decimal"
                            placeholder={realizedR !== null ? realizedR.toFixed(2) : "2.5"}
                            value={rr}
                            onChange={(e) => setRr(cleanNumber(e.target.value))}
                            className="tabular-nums font-medium"
                          />
                        </div>
                      </div>
                    </Disclosure>
                  </div>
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
                        className="flex w-full flex-col items-center gap-1.5 rounded-[26px] border border-dashed border-line-strong bg-raised px-6 py-12 transition-colors hover:border-gold/60"
                      >
                        <span className="text-[16px] font-semibold text-ink">Choose a CSV</span>
                        <span className="text-[13px] text-muted">Broker or spreadsheet export</span>
                      </button>
                      {importError && <p className="px-1 text-[13px] text-loss">{importError}</p>}
                    </>
                  ) : (
                    <div className="space-y-3">
                      <p className="flex items-center gap-2 text-[14px] text-ink">
                        <span className="grid h-5 w-5 place-items-center rounded-full bg-gold/15 text-gold">
                          <IconCheck className="h-3 w-3" />
                        </span>
                        {importRows.length} {importRows.length === 1 ? "trade" : "trades"} ready
                        <button
                          type="button"
                          onClick={() => {
                            setImportRows(null);
                            setImportError(null);
                          }}
                          className="ml-auto text-[13px] font-medium text-gold hover:underline"
                        >
                          Change file
                        </button>
                      </p>
                      <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-raised">
                        {importRows.slice(0, 4).map((r, i) => (
                          <li key={i} className="flex items-center justify-between px-4 py-2.5 text-[14px]">
                            <span className="text-muted">
                              {r.date} · <span className="text-ink">{r.instrument}</span>
                            </span>
                            <span className={cn("tabular-nums font-semibold", r.pnl > 0 ? "text-profit" : r.pnl < 0 ? "text-loss" : "text-muted")}>
                              {r.pnl}
                            </span>
                          </li>
                        ))}
                        {importRows.length > 4 && <li className="px-4 py-2.5 text-[13px] text-faint">+{importRows.length - 4} more</li>}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {step === "chart" && (
            <div className="space-y-8">
              <StepTitle
                title="Add your chart"
                subtitle={importRows && importRows.length > 1 ? "Up to two screenshots, attached to the first trade." : "Screenshots & trade screen recording."}
              />
              {embedded && (
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    postToEmbedHost("edgebook:capture-request");
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-2xl border border-gold/40 bg-gold/[0.08] px-3.5 py-2.5 text-left transition-all hover:bg-gold/[0.14] active:scale-[0.99]"
                >
                  <span className="flex items-center gap-2.5">
                    <IconTile tile="bg-gradient-to-b from-gold-strong to-gold-deep" className="h-7 w-7 rounded-[8px]">
                      <GlyphCamera />
                    </IconTile>
                    <span>
                      <span className="block text-[13px] font-semibold text-ink">Capture TradingView chart</span>
                      <span className="block text-[11px] text-muted">Temporarily hides Quick Plan cleanly</span>
                    </span>
                  </span>
                  <kbd className="shrink-0 rounded-md border border-line-strong bg-surface/80 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">
                    ⌥⇧E
                  </kbd>
                </button>
              )}
              <ImageUploader items={images} onChange={updateImagesAndCache} max={MAX_IMAGES_PER_ENTRY} />
            </div>
          )}

          {step === "autopsy" && <AutopsyBody a={autopsy} onAddChart={() => go("chart")} />}

          {step === "done" && (
            <div className="flex min-h-[20rem] flex-col items-center justify-center text-center">
              <motion.div
                initial={{ scale: 0.6, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: "spring", stiffness: 380, damping: 22 }}
                className="grid h-16 w-16 place-items-center rounded-full bg-gold text-on-gold"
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
