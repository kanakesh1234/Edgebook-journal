"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useApp, type EntryDraft } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import {
  MAX_VIDEOS_PER_ENTRY,
  PLAN_EMOTIONS,
  setupRules,
  type JournalEntry,
  type LinkedHedgeFill,
  type PartialExitFill,
  type PlanRuleState,
  type ProfitLeftReason,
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
  flushOfflineVideos,
  getSyncState,
  getSyncStatus,
  loadPlanDraftCache,
  savePlanDraftCache,
  subscribeSyncState,
  subscribeSyncStatus,
  type SyncPhase,
} from "@/lib/services/storage";
import { currencySymbol, formatDateMedium, formatNyParts, todayKey, weekdayLong } from "@/lib/format";
import { dayLimitFor } from "@/lib/risk";
import { Modal } from "@/components/ui/modal";
import { ShieldIcon } from "@/components/ui/icons";
import { Sym } from "@/components/journal/symbols";
import { cn, uid } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { dropImageUrl, processImageFile } from "@/lib/images";
import { dropVideoUrl, processVideoFile, primeVideoUrl } from "@/lib/videos";
import { useVideoUrls } from "@/lib/hooks";
import {
  clearLatestTvSnapshot,
  postToEmbedHost,
  setActiveEmbedJournalSession,
  stopAndWaitForEmbedVideo,
  subscribeEmbedRecorderState,
  subscribeEmbedScreenshots,
  subscribeEmbedTvSnapshot,
  subscribeEmbedVideos,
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
import { PeakProfitLinkCard, StopTrailInteractive, VideoRecorderPanel, type VideoUploadItem } from "./stop-trail-card";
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
import { useForexFactoryNews } from "./use-forexfactory-news";
import { useMinatoReminders } from "@/lib/minato/reminders";
import { ruleStats, statFor } from "@/lib/rule-stats";
import { MISTAKE_CATEGORIES } from "@/lib/mistakes";
import { recurringMistakes, thisWeekStart } from "@/lib/weekly";
import {
  BinaryChoice,
  CheckRow,
  Collapse,
  Stepper,
  ChoiceCard,
  Chip,
  Disclosure,
  FLOW_EXPAND,
  Hint,
  IconCheck,
  Label,
  PrimaryButton,
  QuietButton,
  Segmented,
  Reveal,
  SheetFrame,
  Stagger,
  StepTitle,
  StepTransition,
  TextBlock,
  TextBox,
  ThoughtTextarea,
  useIsDesktop,
  type Rail,
  GlyphArrowIn,
  GlyphArrowOut,
  GlyphFlag,
  GlyphStop,
  GlyphTarget,
  GlyphTimer,
  IconTile,
  TicketCard,
  TimeField,
  StatStrip,
} from "./flow-ui";

/**
 * PLAN & RECORD — one calm, continuous ritual with offline-first browser caching.
 *
 *   plan → thought → setup (+ its rules) → trade → chart → autopsy → done
 */
type StepId = "plan" | "thought" | "setup" | "trade" | "chart" | "autopsy" | "done";
type NewsEvent = { id: string; name: string; time: string };
type ThoughtKind = "thought" | "idea" | "impulse";
type ThoughtItem = { id: string; text: string; kind?: ThoughtKind };
type ImportRow = { date: string; pnl: number; rr: number | null; instrument: string; direction: TradeDirection | null; setup: string; notes: string; entryTime: string | null };

const RAIL_LABEL: Record<StepId, string> = {
  plan: "Plan",
  thought: "Thought",
  setup: "Setup",
  trade: "Log trade",
  chart: "Chart",
  autopsy: "Review",
  done: "Done",
};

const PRIMARY_EMOTIONS = PLAN_EMOTIONS.slice(0, 6);
const MORE_EMOTIONS = PLAN_EMOTIONS.slice(6);

const label = (e: string) => e.charAt(0) + e.slice(1).toLowerCase();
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
const GlyphBolt = () => (
  <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M13 3 5.5 13.5h5.5L10 21l8.5-11.5H13L13 3Z" />
  </svg>
);
const GlyphSparkBulb = () => (
  <svg viewBox="0 0 24 24" className="h-[17px] w-[17px]" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.6.5 1.1 1.3 1.3 2.1h5c.2-.8.7-1.6 1.3-2.1A6 6 0 0 0 12 3Z" />
  </svg>
);

const NEXT_KIND: Record<ThoughtKind, ThoughtKind> = {
  thought: "impulse",
  impulse: "idea",
  idea: "thought",
};

/** Infers the Apple squircle icon tile & tag for a thought, idea, or impulse line. */
function thoughtVisual(text: string, manualKind?: ThoughtKind): { kind: ThoughtKind; tile: string; glyph: React.ReactNode; tag: string } {
  const t = text.toLowerCase();
  const detected: ThoughtKind =
    manualKind ??
    (/\b(fomo|urge|impulse|rush|chase|early|revenge|hesitat|fear|greed|anxious|tempt|force)\b/.test(t)
      ? "impulse"
      : /\b(idea|if|sweep|fvg|smt|target|retest|setup|displacement|level|draw)\b/.test(t)
        ? "idea"
        : "thought");

  if (detected === "impulse") {
    return {
      kind: "impulse",
      tile: "bg-gradient-to-b from-[#ff9f0a] to-[#d97706]",
      glyph: <GlyphBolt />,
      tag: "Impulse",
    };
  }
  if (detected === "idea") {
    if (/\b(invalid|cut|stop|sl|abort)\b/.test(t)) {
      return { kind: "idea", tile: "bg-loss", glyph: <GlyphStop />, tag: "Guard" };
    }
    if (/\b(wait|sit|hands|patience|chop)\b/.test(t)) {
      return { kind: "idea", tile: "bg-[#5e5ce6]", glyph: <GlyphTimer />, tag: "Patience" };
    }
    if (/\b(target|tp|runner|high|low)\b/.test(t) && !/\bsweep\b/.test(t)) {
      return { kind: "idea", tile: "bg-profit", glyph: <GlyphFlag />, tag: "Target" };
    }
    return {
      kind: "idea",
      tile: "bg-gradient-to-b from-gold-strong to-gold-deep",
      glyph: <GlyphSparkBulb />,
      tag: "Idea",
    };
  }
  return {
    kind: "thought",
    tile: "bg-gradient-to-b from-[#6e6ce8] to-[#5250c9]",
    glyph: <GlyphTarget />,
    tag: "Thought",
  };
}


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

/**
 * Pacing for the progressive question reveal inside the Plan step. The flow waits a beat after you
 * pause typing (`REVEAL_SETTLE_MS`) or tap an answer (`REVEAL_AFTER_PICK_MS`) before the next question
 * slides in — enough time to breathe, not so long it feels like the app is thinking.
 */
const REVEAL_SETTLE_MS = 900;
const REVEAL_AFTER_PICK_MS = 500;

function useSettledReveal(text: string, alreadyAnsweredDownstream: boolean, open: boolean, minChars = 3, delayMs = REVEAL_SETTLE_MS): { settled: boolean } {
  const [latched, setLatched] = useState(false);
  useEffect(() => {
    if (!open) setLatched(false);
  }, [open]);

  const trimmed = text.trim();
  useEffect(() => {
    if (alreadyAnsweredDownstream) {
      setLatched(true);
      return;
    }
    if (trimmed.length < minChars) return;
    const timer = window.setTimeout(() => setLatched(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [trimmed, alreadyAnsweredDownstream, minChars, delayMs]);

  return {
    settled: latched || alreadyAnsweredDownstream,
  };
}

/** Latch a flag a beat after it turns true, so tapping an answer chip reveals the follow-up question with intent. */
function useDelayedFlag(flag: boolean, open: boolean, delayMs = REVEAL_AFTER_PICK_MS): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!open || !flag) {
      setOn(false);
      return;
    }
    const timer = window.setTimeout(() => setOn(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [flag, open, delayMs]);
  return on;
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
  const settings = useApp((s) => s.settings);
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
  const discardingRef = useRef(false);
  const draftSaveTimerRef = useRef<number | null>(null);
  const onResetFlowRef = useRef(onResetFlow);
  onResetFlowRef.current = onResetFlow;

  // Discipline gate: planning a 2nd (or later) trade after a loss stops at the plan until it is acknowledged.
  const today = todayKey();
  const lossesToday = useMemo(() => entries.filter((e) => e.date === today && e.pnl < 0).length, [entries, today]);
  const [lockChecked, setLockChecked] = useState(false);
  const [lockAck, setLockAck] = useState(false);
  const lockOpen = open && step === "plan" && lossesToday >= 1 && !lockAck;
  const thirdTrade = lossesToday >= 2;

  // plan & thought state
  const [thesis, setThesis] = useState("");
  const [emotion, setEmotion] = useState<(typeof PLAN_EMOTIONS)[number] | "">("");
  const [moreEmotions, setMoreEmotions] = useState(false);
  const [emotionReason, setEmotionReason] = useState("");
  const [newsAnswer, setNewsAnswer] = useState<boolean | null>(null);
  const [newsEvents, setNewsEvents] = useState<NewsEvent[]>([]);
  const [thoughts, setThoughts] = useState<ThoughtItem[]>([{ id: "th-1", text: "" }]);
  const [watch, setWatch] = useState<string[]>([]);
  const [moreWatch, setMoreWatch] = useState(false);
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
  const [tvSnapshot, setTvSnapshot] = useState<TradingViewSnapshot | null>(null);
  const [tvDismissed, setTvDismissed] = useState(false);
  const [importRows, setImportRows] = useState<ImportRow[] | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const importRef = useRef<HTMLInputElement>(null);

  // after the trade exists
  const [createdId, setCreatedId] = useState<string | null>(null);
  const createdIdRef = useRef<string | null>(createdId);
  createdIdRef.current = createdId;
  const [images, setImages] = useState<UploadItem[]>([]);
  const [videos, setVideos] = useState<VideoUploadItem[]>([]);
  const [recState, setRecState] = useState<{ active: boolean; elapsedSec: number }>({ active: false, elapsedSec: 0 });
  const localRecRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; micStream: MediaStream | null; timer: number; startAt: number; chunks: Blob[] } | null>(null);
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
  const nonEmptyThoughts = useMemo(() => thoughts.map((t) => t.text.trim()).filter(Boolean), [thoughts]);
  const combinedThoughtsText = useMemo(() => nonEmptyThoughts.join(" · "), [nonEmptyThoughts]);

  /** Everything the trader has planned so far, in the shape the outlook & AI Brain read. */
  const draftPlan: PlanDraft = useMemo(
    () => ({
      date: todayKey(),
      setupId: playbookId || undefined,
      setupName: selectedPlaybook?.name,
      emotion: emotion || undefined,
      emotionReason: emotionReason.trim() || undefined,
      thesis,
      draw: draw.trim() || nonEmptyThoughts[0] || undefined,
      invalidation: nonEmptyThoughts[1] || undefined,
      breakPlan: combinedThoughtsText || undefined,
      news: newsAnswer ? newsEvents.filter((e) => e.name.trim()).map((e) => e.name.trim()) : [],
      maxLoss: dayLimit ?? undefined,
      watch: watch.map((k) => MISTAKE_CATEGORIES.find((c) => c.key === k)?.label ?? k),
      confirmedRules: rules.filter((_, i) => ruleStates[String(i)] === "ready").map((r) => r.text || ""),
      skippedRules: rules.filter((_, i) => ruleStates[String(i)] !== "ready").map((r) => r.text || ""),
      ruleTotal: rules.length,
    }),
    [playbookId, selectedPlaybook, emotion, emotionReason, thesis, draw, nonEmptyThoughts, combinedThoughtsText, newsAnswer, newsEvents, dayLimit, watch, rules, ruleStates],
  );

  /** Silent background AI analysis — ranks mistake chips without cluttering the screen. */
  const brainRead = useMemo(
    () =>
      analyzePreTradeThought(
        {
          date: today,
          thesis,
          emotion: emotion || undefined,
          emotionReason,
          newsEvents: newsAnswer ? newsEvents.filter((e) => e.name.trim()) : [],
          instrument: finalInstrument,
          draw: draw.trim() || nonEmptyThoughts[0] || "",
          invalidation: nonEmptyThoughts[1] || "",
          breakPlan: combinedThoughtsText,
          playbookId: playbookId || undefined,
          playbookName: selectedPlaybook?.name,
        },
        entries,
        plans,
        playbook,
        settings.aiBrain,
      ),
    [today, thesis, emotion, emotionReason, newsAnswer, newsEvents, finalInstrument, draw, nonEmptyThoughts, combinedThoughtsText, playbookId, selectedPlaybook?.name, entries, plans, playbook, settings.aiBrain],
  );

  // Silently pre-select the #1 highest-confidence mistake trap in the background when entering Thought
  useEffect(() => {
    if (step === "thought" && !autoWatchApplied && watch.length === 0 && brainRead.suggestedWatch.length > 0) {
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
      thoughts: nonEmptyThoughts,
      emotion: emotion || undefined,
      emotionReason: emotionReason.trim() || undefined,
      setupId: playbookId || undefined,
      setupName: selectedPlaybook?.name,
      rules: rules.map((r, i) => ({ text: r.text || `Rule ${i + 1}`, confirmed: ruleStates[String(i)] === "ready" })),
      watch,
    }),
    [today, thesis, nonEmptyThoughts, emotion, emotionReason, playbookId, selectedPlaybook?.name, rules, ruleStates, watch],
  );
  // Only on the checklist step, never while picking a setup or behind the discipline lock. Silent until the journal holds enough data.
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
    () => (playbook.length ? ["plan", "thought", "setup", "trade", "chart", "autopsy", "done"] : ["plan", "thought", "trade", "chart", "autopsy", "done"]),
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
    if (a.id === "edit-thought") go("thought");
    else if (a.id === "edit-plan") go("plan");
    else if (a.id === "watch") setWatch((w) => (w.includes(a.mistakeKey) ? w : [...w, a.mistakeKey]));
    nudge.resolve();
  };

  const suggestedInstruments = useMemo(() => {
    const seen: string[] = [DEFAULT_INSTRUMENT];
    for (const e of [...entries].sort((a, b) => b.createdAt - a.createdAt)) {
      const i = e.instrument?.trim().toUpperCase();
      if (i && i !== "—" && !seen.includes(i)) seen.push(i);
      if (seen.length === 4) break;
    }
    return seen;
  }, [entries]);

  // Smooth delayed question reveals — each next question waits a beat before sliding in.
  const thesisReveal = useSettledReveal(thesis, emotion !== "", open, 3, REVEAL_SETTLE_MS);
  const reasonReveal = useSettledReveal(emotionReason, newsAnswer !== null, open, 3, REVEAL_SETTLE_MS);

  const showFeeling = thesisReveal.settled;
  // The reason question follows the feeling chips with a short, deliberate pause rather than instantly.
  const showReason = useDelayedFlag(emotion !== "" || emotionReason.trim().length > 0, open);
  const showNews = reasonReveal.settled;

  // Minato ForexFactory Major-Impact News check & autofill
  const ffNews = useForexFactoryNews(today, open);
  const [ffAutofilled, setFfAutofilled] = useState(false);

  // Trigger Minato's Apple HIG pre-trade reminder pop-up when the trader opens Plan a Trade
  useEffect(() => {
    if (open) {
      useMinatoReminders.getState().triggerContextReminders("Before You Plan");
    } else {
      setFfAutofilled(false);
    }
  }, [open]);

  // Autofill News Events from Minato's ForexFactory check ONLY if there are Major-Impact (Red-Folder) events
  const applyForexFactoryToPlan = (events: typeof ffNews.events) => {
    if (events.length > 0) {
      setNewsAnswer(true);
      setNewsEvents(
        events.map((e) => ({
          id: e.id || uid("ev"),
          name: `${e.currency ? `${e.currency} ` : ""}${e.name}`,
          time: e.time,
        })),
      );
    } else {
      setNewsAnswer(false);
      setNewsEvents([]);
    }
    setFfAutofilled(true);
  };

  useEffect(() => {
    if (!open || ffNews.loading || ffAutofilled) return;
    // Autofill when the user hasn't manually typed custom events yet
    const hasCustomEvents = newsEvents.some((e) => e.name.trim().length > 0);
    if (newsAnswer === null || (!hasCustomEvents && ffNews.hasMajorNews)) {
      applyForexFactoryToPlan(ffNews.events);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ffNews.loading, ffNews.hasMajorNews, ffNews.events, ffAutofilled]);

  // Listen for live "edgebook:forexfactory-news" events dispatched when asking Minato in chat
  useEffect(() => {
    if (!open || typeof window === "undefined") return;
    const onFfEvent = (ev: Event) => {
      const detail = (ev as CustomEvent<{ date?: string; events?: typeof ffNews.events }>).detail;
      if (detail && Array.isArray(detail.events)) {
        applyForexFactoryToPlan(detail.events);
      }
    };
    window.addEventListener("edgebook:forexfactory-news", onFfEvent);
    return () => window.removeEventListener("edgebook:forexfactory-news", onFfEvent);
  }, [open]);

  const askMinatoForexFactory = async () => {
    haptic.selection();
    const res = await ffNews.refresh();
    if (res) {
      applyForexFactoryToPlan(res.events);
    }
  };

  const chooseNews = (v: boolean) => {
    setNewsAnswer(v);
    if (v && newsEvents.length === 0) {
      if (ffNews.events.length > 0) {
        setNewsEvents(
          ffNews.events.map((e) => ({
            id: e.id || uid("ev"),
            name: `${e.currency ? `${e.currency} ` : ""}${e.name}`,
            time: e.time,
          })),
        );
      } else {
        setNewsEvents([{ id: uid("ev"), name: "", time: "" }]);
      }
    }
  };
  const patchEvent = (id: string, patch: Partial<NewsEvent>) => setNewsEvents((l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));

  const patchThought = (id: string, text: string) => setThoughts((list) => list.map((t) => (t.id === id ? { ...t, text } : t)));
  const cycleThoughtKind = (id: string, currentKind: ThoughtKind) => {
    haptic.selection();
    setThoughts((list) => list.map((t) => (t.id === id ? { ...t, kind: NEXT_KIND[currentKind] } : t)));
  };
  const addThought = (initialText = "") => setThoughts((list) => [...list, { id: uid("th"), text: initialText }]);
  const removeThought = (id: string) =>
    setThoughts((list) => (list.length > 1 ? list.filter((t) => t.id !== id) : [{ id: list[0]!.id, text: "" }]));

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
    setLockAck(false);
    setLockChecked(false);
    setThesis("");
    setEmotion("");
    setMoreEmotions(false);
    setEmotionReason("");
    setNewsAnswer(null);
    setNewsEvents([]);
    setFfAutofilled(false);
    setThoughts([{ id: uid("th"), text: "" }]);
    setInstrument(DEFAULT_INSTRUMENT);
    setDraw("");
    setWatch([]);
    setMoreWatch(false);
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
    setTvSnapshot(null);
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
    setLevelsOpen(false);
    setTvDismissed(false);
    setImportRows(null);
    setImportError(null);
    setCreatedId(null);
    imagesRef.current = [];
    videosRef.current = [];
    setImages([]);
    setVideos([]);
    setRecState({ active: false, elapsedSec: 0 });
    setSaving(false);
    setSaveError(null);
    planIdRef.current = null;
    planCreatedAtRef.current = null;
  };

  const abortLocalRecording = () => {
    const active = localRecRef.current;
    if (!active) return;
    localRecRef.current = null;
    window.clearInterval(active.timer);
    active.recorder.onstop = null;
    active.recorder.ondataavailable = null;
    try {
      if (active.recorder.state !== "inactive") active.recorder.stop();
    } catch { /* ignore */ }
    active.stream.getTracks().forEach((t) => t.stop());
    active.micStream?.getTracks().forEach((t) => t.stop());
    setRecState({ active: false, elapsedSec: 0 });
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
    abortLocalRecording();

    const curStep = stepRef.current;
    const curCreatedId = createdIdRef.current;
    const curPlanId = planIdRef.current;

    if (curStep !== "done") {
      const imgIds = new Set<string>(imagesRef.current.map((i) => i.meta.id));
      const vidIds = new Set<string>(videosRef.current.map((v) => v.meta.id));
      if (curCreatedId) {
        const entry = useApp.getState().entries.find((e) => e.id === curCreatedId);
        for (const img of entry?.images ?? []) imgIds.add(img.id);
        if (entry?.compareImage) imgIds.add(entry.compareImage.id);
        for (const vid of entry?.videos ?? []) vidIds.add(vid.id);
        void useApp.getState().deleteEntry(curCreatedId).catch(() => undefined);
      }
      for (const id of imgIds) {
        dropImageUrl(id);
        void dataStore.deleteImage(id).catch(() => undefined);
      }
      for (const id of vidIds) {
        dropVideoUrl(id);
        void dataStore.deleteVideo(id).catch(() => undefined);
      }
      if (curPlanId) {
        void useApp.getState().deletePlan(curPlanId).catch(() => undefined);
      }
    }

    resetFresh();
  };

  /**
   * When the user clicks the top-right close (×) button at any point before finishing (`step !== "done"`),
   * auto-delete everything cached in the browser and stored in Google Drive for this in-progress session,
   * and reset completely fresh.
   */
  const handleAbortAndClose = () => {
    haptic.selection();
    discardSession();
    onClose();
  };

  // Initialize or restore unfinished draft from browser cache when modal opens
  useEffect(() => {
    if (!open) return;
    discardingRef.current = false;
    const cached = loadPlanDraftCache(todayKey());
    if (cached) {
      setStep(cached.step);
      setDir(1);
      setThesis(cached.thesis ?? "");
      setEmotion((cached.emotion as (typeof PLAN_EMOTIONS)[number]) || "");
      setMoreEmotions(false);
      setEmotionReason(cached.emotionReason ?? "");
      setNewsAnswer(cached.newsAnswer ?? null);
      setNewsEvents(cached.newsEvents ?? []);
      setThoughts(cached.thoughts?.length ? cached.thoughts : [{ id: uid("th"), text: "" }]);
      setWatch(cached.watch ?? []);
      setMoreWatch(false);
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
      setVideos((cached.videos ?? []).map((meta) => ({ meta, blob: null })));
      setCreatedId(null);
      setSaving(false);
      setSaveError(null);
      if (cached.newsAnswer !== null && cached.newsAnswer !== undefined) {
        setFfAutofilled(true);
      }
      setRestoredFromCache(true);
      return;
    }
    resetFresh();
  }, [open]);

  // Persist every change of an in-progress plan & images to browser cache (IndexedDB + localStorage) so offline drops never lose data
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

  const videosRef = useRef(videos);
  videosRef.current = videos;
  const videoUrls = useVideoUrls(videos.map((v) => v.meta.id));

  const attachRecordedFile = async (file: File, meta?: { durationSec?: number; recordedAt?: number }) => {
    if (videosRef.current.length >= MAX_VIDEOS_PER_ENTRY) {
      toast.info(`Already ${MAX_VIDEOS_PER_ENTRY} recordings attached`, "Remove one before adding another.");
      return;
    }
    try {
      const processed = await processVideoFile(file, meta);
      primeVideoUrl(processed.meta.id, processed.blob);
      const next = [...videosRef.current, { meta: processed.meta, blob: processed.blob }].slice(0, MAX_VIDEOS_PER_ENTRY);
      videosRef.current = next;
      setVideos(next);
      void dataStore.putVideo(processed.meta.id, processed.blob).catch(() => undefined);
      haptic.success();
      toast.success("Recording attached", "Will auto-play when you open this trade in Journal.");
    } catch {
      toast.error("Couldn't attach recording");
    }
  };
  const attachVideoRef = useRef(attachRecordedFile);
  attachVideoRef.current = attachRecordedFile;

  const removeVideo = (id: string) => {
    setVideos((prev) => prev.filter((v) => v.meta.id !== id));
    void dataStore.deleteVideo(id).catch(() => undefined);
  };

  // Accept clean screenshots captured by the Safari Quick Plan extension (Option+Shift+E / camera button)
  // AND clipboard image pastes (⌘V) on any step (Steps 1–5) when ImageUploader is not currently mounted.
  const recentEmbedImgRef = useRef<{ sig: string; at: number }>({ sig: "", at: 0 });
  useEffect(() => {
    if (!embedded || !open) return;

    const attachEmbedImage = async (file: File, label: "captured" | "pasted") => {
      const now = Date.now();
      const sig = `${file.size}:${file.type}`;
      if (sig === recentEmbedImgRef.current.sig && now - recentEmbedImgRef.current.at < 800) return;
      recentEmbedImgRef.current = { sig, at: now };

      const current = imagesRef.current;
      if (current.length >= 2) {
        toast.info("Already 2 charts attached", "Remove one before adding another.");
        return;
      }
      try {
        const processed = await processImageFile(file);
        const next = [...imagesRef.current, { meta: processed.meta, blob: processed.blob }].slice(0, 2);
        imagesRef.current = next;
        updateImagesRef.current(next);
        haptic.success();
        toast.success(label === "pasted" ? "Screenshot pasted" : "Chart captured", `${next.length}/2 attached to this trade.`);
      } catch {
        toast.error("Couldn't attach screenshot");
      }
    };

    const unsubScreenshots = subscribeEmbedScreenshots((file) => {
      void attachEmbedImage(file, "captured");
    });

    const onEmbedPaste = (e: ClipboardEvent) => {
      if (e.defaultPrevented) return;
      // Yield to mounted ImageUploader (Step 5 or expanded Step 2) to prevent duplicate attachments.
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

  // Accept screen recordings captured by the TradingView extension (Option+Shift+R / record button)
  useEffect(() => {
    if (!embedded || !open) return;
    const unsubVid = subscribeEmbedVideos((file, meta) => {
      void attachVideoRef.current(file, meta);
    });
    const unsubRec = subscribeEmbedRecorderState((st) => setRecState(st));
    return () => {
      unsubVid();
      unsubRec();
    };
  }, [embedded, open]);

  // Live TradingView snapshot sync: auto-fills Entry, Buy/Sell Stop, SL, TP, Qty, and tracks SL1 -> SL2 trails
  const activeTvTradeKeyRef = useRef<string | null>(null);
  const closedSessionTradeRef = useRef(false);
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
      // Freshly verified no open position: blank position-derived fields while preserving manual entries
      activeTvTradeKeyRef.current = null;
      closedSessionTradeRef.current = false;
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
      // Strict trade isolation: wipe previous trade's execution state before applying the new position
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
      setLevelsOpen(true);
    }
    if (resolved.entryTime && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-in", editedManually: ed.entryTime, force })) {
      setEntryTime(resolved.entryTime);
    }
    if (resolved.entryAt != null) setEntryAt(resolved.entryAt);
    if (isCurrentSessionClose) {
      if (resolved.closedAt != null) setClosedAt(resolved.closedAt);
      if (resolved.exitPrice !== null && shouldApplyLiveFieldUpdate({ activeElementId: activeElId, fieldId: "flow-exit-price", editedManually: ed.exitPrice, force })) {
        setExitPrice(String(resolved.exitPrice));
        setLevelsOpen(true);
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
      setLevelsOpen(true);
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
      setLevelsOpen(true);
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
      setTvSnapshot((prev) => (isSessionTrade ? snap : action === "preserve-closed" ? prev : null));
      const forced = pendingForceSyncRef.current;
      if (forced) pendingForceSyncRef.current = false;
      applyTvSnapshotToFields(snap, { force: forced });
      if (forced) {
        if (isSessionTrade) toast.success("Synced from TradingView");
        else if (action !== "preserve-closed") toast.info("No active trade on TradingView");
      }
    });
  }, [embedded, open, step]);

  const toggleRecording = async () => {
    if (embedded) {
      postToEmbedHost("edgebook:toggle-recording");
      return;
    }
    // Standalone web app fallback using getDisplayMedia + microphone voice
    const active = localRecRef.current;
    if (active) {
      window.clearInterval(active.timer);
      if (active.recorder.state !== "inactive") active.recorder.stop();
      active.stream.getTracks().forEach((t) => t.stop());
      active.micStream?.getTracks().forEach((t) => t.stop());
      localRecRef.current = null;
      setRecState({ active: false, elapsedSec: 0 });
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === "undefined") {
      toast.error("Screen recording isn't supported in this browser");
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 20 } }, audio: false });
      let voiceStream: MediaStream | null = null;
      if (navigator.mediaDevices?.getUserMedia) {
        try {
          voiceStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false });
        } catch { /* mic denied or unavailable */ }
      }
      const combined = new MediaStream([
        ...displayStream.getVideoTracks(),
        ...(voiceStream ? voiceStream.getAudioTracks() : []),
      ]);
      const mime = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm", "video/mp4"].find((m) =>
        MediaRecorder.isTypeSupported(m),
      );
      const recorder = new MediaRecorder(
        combined,
        mime
          ? { mimeType: mime, videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 }
          : { videoBitsPerSecond: 750_000, audioBitsPerSecond: 64_000 },
      );
      const chunks: Blob[] = [];
      const startAt = Date.now();
      recorder.ondataavailable = (ev) => { if (ev.data.size > 0) chunks.push(ev.data); };
      recorder.onstop = () => {
        const dur = Math.max(1, Math.round((Date.now() - startAt) / 1000));
        const finalMime = recorder.mimeType || mime || "video/webm";
        const blob = new Blob(chunks, { type: finalMime });
        if (blob.size > 0) {
          const ext = finalMime.includes("mp4") ? "mp4" : "webm";
          const ny = formatNyParts(startAt);
          void attachVideoRef.current(new File([blob], `Trade recording ${ny.hh}.${ny.mm}.${ny.ss} NY.${ext}`, { type: finalMime }), {
            durationSec: dur,
            recordedAt: Date.now(),
          });
        }
        if (localRecRef.current) {
          window.clearInterval(localRecRef.current.timer);
          localRecRef.current.stream.getTracks().forEach((t) => t.stop());
          localRecRef.current.micStream?.getTracks().forEach((t) => t.stop());
          localRecRef.current = null;
        }
        setRecState({ active: false, elapsedSec: 0 });
      };
      displayStream.getVideoTracks().forEach((t) => t.addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
      }));
      recorder.start(1000);
      const timer = window.setInterval(() => {
        setRecState({ active: true, elapsedSec: Math.max(0, Math.floor((Date.now() - startAt) / 1000)) });
      }, 1000);
      localRecRef.current = { recorder, stream: displayStream, micStream: voiceStream, timer, startAt, chunks };
      setRecState({ active: true, elapsedSec: 0 });
    } catch {
      /* user cancelled picker */
    }
  };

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
    postToEmbedHost("edgebook:state", { step, attachedCount: images.length + videos.length, syncPhase: effectivePhase });
  }, [embedded, open, step, images.length, videos.length, effectivePhase]);

  useEffect(() => {
    if (!open || discardingRef.current || createdId || step === "autopsy" || step === "done") return;
    if (draftSaveTimerRef.current !== null) window.clearTimeout(draftSaveTimerRef.current);
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      if (discardingRef.current) return;
      savePlanDraftCache({
        date: todayKey(),
        updatedAt: Date.now(),
        step: step === "plan" || step === "thought" || step === "setup" || step === "trade" || step === "chart" ? step : "plan",
        thesis,
        emotion,
        emotionReason,
        newsAnswer,
        newsEvents,
        thoughts,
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
        videos: videos.map((v) => v.meta),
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
    emotion,
    emotionReason,
    newsAnswer,
    newsEvents,
    thoughts,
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
    videos,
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

  // Mistakes worth watching today: AI Brain ranks silently in the background.
  const aiSuggestedMap = useMemo(() => new Map(brainRead.suggestedWatch.map((s) => [s.key as string, s])), [brainRead.suggestedWatch]);
  const watchOptions = useMemo(() => {
    const rec = new Map(recurringMistakes(entries, thisWeekStart()).map((r) => [r.key as string, r.weeks]));
    return MISTAKE_CATEGORIES.filter((c) => c.key !== "other")
      .map((c) => ({
        ...c,
        weeks: rec.get(c.key) ?? 0,
        ai: aiSuggestedMap.get(c.key) ?? null,
      }))
      .sort((a, b) => (b.ai?.confidence ?? 0) - (a.ai?.confidence ?? 0) || b.weeks - a.weeks);
  }, [entries, aiSuggestedMap]);

  const primaryWatchOptions = useMemo(
    () => watchOptions.filter((o, idx) => idx < 4 || watch.includes(o.key)),
    [watchOptions, watch],
  );
  const extraWatchOptions = useMemo(
    () => watchOptions.filter((o, idx) => idx >= 4 && !watch.includes(o.key)),
    [watchOptions, watch],
  );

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
  const holdDurationLabel = exactHold?.label ?? (heldMin !== null ? fmtHeld(heldMin) : null);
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
        if (!thesis.trim()) return { ok: false, hint: "Write your plan to continue" };
        if (!emotion) return { ok: false, hint: "Pick how you feel" };
        if (newsAnswer === null) return { ok: false, hint: "Any news or events today?" };
        if (newsAnswer && !newsEvents.some((e) => e.name.trim())) return { ok: false, hint: "Name the event, or choose No news" };
        return { ok: true, hint: null };
      case "thought":
        return {
          ok: true,
          hint:
            nonEmptyThoughts.length > 0
              ? `${nonEmptyThoughts.length} ${nonEmptyThoughts.length === 1 ? "note" : "notes"} recorded${images.length ? ` · ${images.length} chart` : ""}`
              : "Write a thought or continue",
        };
      case "setup":
        if (!playbookId) return { ok: false, hint: "Choose a setup" };
        return { ok: true, hint: skippedRules > 0 ? `${skippedRules} rule${skippedRules === 1 ? "" : "s"} unchecked — recorded as-is` : "All setup rules confirmed" };
      case "trade":
        if (mode === "import") return importRows?.length ? { ok: true, hint: null } : { ok: false, hint: "Choose a file to import" };
        if (!pnlText) return { ok: false, hint: "Enter the net P&L" };
        if (pnlInvalid) return { ok: false, hint: "Numbers only — negative for a loss" };
        if (!direction) return { ok: false, hint: "Choose long or short" };
        if (!quantityOk) return { ok: false, hint: "Enter the quantity" };
        return { ok: true, hint: null };
      case "chart":
        return images.length || videos.length || recState.active ? { ok: true, hint: null } : { ok: false, hint: "Add a chart or recording, or skip for now" };
      case "autopsy":
        return autopsy.ready ? { ok: true, hint: null } : { ok: false, hint: autopsy.hint };
      default:
        return { ok: true, hint: null };
    }
  })();

  /* ---------------- persistence ---------------- */
  const buildPlan = (): TradePlan => ({
    id: (planIdRef.current ??= uid(`pl-${Date.now().toString(36)}`)),
    date: todayKey(),
    challengeId: useApp.getState().settings.primaryChallengeId ?? challenges[0]?.id ?? undefined,
    playbookId: playbookId || undefined,
    playbookName: selectedPlaybook?.name,
    playbookVersion: selectedPlaybook?.version,
    instrument: finalInstrument || undefined,
    bias: "either",
    preSessionProcess: combinedThoughtsText || undefined,
    thesis: thesis.trim(),
    drawOnLiquidity: draw.trim() || nonEmptyThoughts[0] || undefined,
    invalidation: nonEmptyThoughts[1] || undefined,
    expectedSetup: selectedPlaybook?.name,
    emotionalState: emotion || undefined,
    emotionalNote: emotionReason.trim() || undefined,
    whatCouldBreakPlan: combinedThoughtsText || undefined,
    watchMistakes: watch.length ? watch : undefined,
    maxLoss: dayLimit ?? undefined,
    newsEvents: newsAnswer ? newsEvents.filter((e) => e.name.trim()).map((e) => ({ name: e.name.trim(), time: e.time || undefined })) : [],
    rules: rules.map((r, i) => ({
      label: r.text ? `Rule ${i + 1}: ${r.text}` : `Rule ${i + 1}`,
      state: ruleStates[String(i)] === "ready" ? "ready" : "skipped",
      note: r.description,
    })),
    preTradeScreenshotIds: images.map((i) => i.meta.id),
    status: "executed",
    createdAt: (planCreatedAtRef.current ??= Date.now()),
    updatedAt: Date.now(),
  });

  const challengeId = () => useApp.getState().settings.primaryChallengeId ?? challenges[0]?.id ?? undefined;

  const draftFromEntry = (live: JournalEntry, patch: Partial<EntryDraft>): EntryDraft => ({
    date: live.date,
    pnl: live.pnl,
    rr: live.rr,
    instrument: live.instrument,
    direction: live.direction,
    setup: live.setup,
    setupId: live.setupId,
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
      const planWrite = useApp.getState().savePlan(plan);
      if (mode === "manual") {
        const live =
          (createdId ? useApp.getState().entries.find((e) => e.id === createdId) : undefined) ??
          useApp.getState().entries.find((e) => e.planId === plan.id);
        const blobs = new Map<string, Blob>();
        for (const item of images) if (item.blob) blobs.set(item.meta.id, item.blob);
        for (const item of videos) if (item.blob) blobs.set(item.meta.id, item.blob);
        const trail = summarizeStopTrail(stopAdjustments, direction, entryN);
        const leftOptLabel = profitLeftReasonKey ? profitLeftReasonOption(profitLeftReasonKey)?.label : null;
        const leftCombinedReason = [leftOptLabel, profitLeftReason.trim() || null].filter(Boolean).join(" · ");
        const draft: EntryDraft = {
          date: tradeDate <= todayKey() ? tradeDate : todayKey(),
          pnl: Math.round(pnlValue * 100) / 100,
          rr: manualR ?? (realizedR !== null ? Math.round(realizedR * 100) / 100 : null),
          instrument: finalInstrument,
          direction,
          setup: selectedPlaybook?.name ?? "",
          setupId: playbookId || undefined,
          notes: live?.notes || combinedThoughtsText || "",
          images: images.length ? images.map((i) => i.meta) : (live?.images ?? []),
          videos: videos.length ? videos.map((v) => v.meta) : (live?.videos ?? []),
          compareImage: live?.compareImage,
          challengeId: challengeId(),
          planId: plan.id,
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
          holdDuration: holdDurationLabel ?? live?.holdDuration ?? null,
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
      setTvSnapshot(null);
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
        setImportError("No valid rows found in that file.");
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
      setImportError("Couldn't read that file — try re-exporting it.");
    }
  };

  const stopActiveRecordingFile = async (): Promise<{ file: File; meta?: { durationSec?: number; recordedAt?: number } } | null> => {
    if (!recState.active) return null;
    if (embedded) {
      return stopAndWaitForEmbedVideo(6000);
    }
    const active = localRecRef.current;
    if (!active) return null;
    return new Promise((resolve) => {
      const origStop = active.recorder.onstop;
      active.recorder.onstop = () => {
        const dur = Math.max(1, Math.round((Date.now() - active.startAt) / 1000));
        const mime = active.recorder.mimeType || "video/webm";
        const blob = new Blob(active.chunks, { type: mime });
        window.clearInterval(active.timer);
        active.stream.getTracks().forEach((t) => t.stop());
        active.micStream?.getTracks().forEach((t) => t.stop());
        localRecRef.current = null;
        setRecState({ active: false, elapsedSec: 0 });
        if (blob.size > 0) {
          const ext = mime.includes("mp4") ? "mp4" : "webm";
          const ny = formatNyParts(active.startAt);
          resolve({ file: new File([blob], `Trade recording ${ny.hh}.${ny.mm}.${ny.ss} NY.${ext}`, { type: mime }), meta: { durationSec: dur, recordedAt: Date.now() } });
        } else {
          void origStop;
          resolve(null);
        }
      };
      if (active.recorder.state !== "inactive") active.recorder.stop();
      else resolve(null);
    });
  };

  const saveCharts = async () => {
    const live = createdId ? useApp.getState().entries.find((e) => e.id === createdId) : undefined;
    if (!live) {
      if (recState.active) await stopActiveRecordingFile();
      go("autopsy");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const blobs = new Map<string, Blob>();
      for (const item of images) if (item.blob) blobs.set(item.meta.id, item.blob);
      let nextVideos = [...videos];
      for (const item of nextVideos) if (item.blob) blobs.set(item.meta.id, item.blob);

      // Automatically stop any running recording when moving from Charts -> Autopsy
      if (recState.active && nextVideos.length < MAX_VIDEOS_PER_ENTRY) {
        const recorded = await stopActiveRecordingFile();
        if (recorded) {
          try {
            const processed = await processVideoFile(recorded.file, recorded.meta);
            primeVideoUrl(processed.meta.id, processed.blob);
            nextVideos = [...nextVideos, { meta: processed.meta, blob: processed.blob }].slice(0, MAX_VIDEOS_PER_ENTRY);
            videosRef.current = nextVideos;
            setVideos(nextVideos);
            blobs.set(processed.meta.id, processed.blob);
          } catch { /* keep proceeding if video processing fails */ }
        }
      }

      await useApp.getState().updateEntryFast(
        live.id,
        draftFromEntry(live, { images: images.map((i) => i.meta), videos: nextVideos.map((v) => v.meta) }),
        blobs,
      );
      go("autopsy");
    } catch {
      setSaveError("Couldn't save the chart — try again.");
    } finally {
      setSaving(false);
    }
  };

  const completeAutopsy = async () => {
    if (!(await autopsy.submit())) return;
    setSaving(true);
    try {
      // 1. Safety fallback if a screen recording was still active during Autopsy
      if (recState.active) {
        const recorded = await stopActiveRecordingFile();
        if (recorded && createdId) {
          const live = useApp.getState().entries.find((e) => e.id === createdId);
          if (live && (live.videos?.length ?? 0) < MAX_VIDEOS_PER_ENTRY) {
            try {
              const processed = await processVideoFile(recorded.file, recorded.meta);
              primeVideoUrl(processed.meta.id, processed.blob);
              const nextVids = [...(live.videos ?? []), processed.meta].slice(0, MAX_VIDEOS_PER_ENTRY);
              await useApp.getState().updateEntry(
                live.id,
                draftFromEntry(live, { videos: nextVids }),
                new Map([[processed.meta.id, processed.blob]]),
              );
            } catch { /* keep cached in IDB if Drive transiently fails */ }
          }
        }
      }

      // 2. Flush any cached screenshots / recordings / journal writes to Google Drive safely
      await Promise.allSettled([flushOfflineImages(), flushOfflineVideos()]);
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

  const onContinue = () => {
    if (!gate.ok || saving) return;
    if (step === "plan" || step === "thought" || step === "setup") go(next(step));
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
            isOffline ? "bg-gold/15 text-gold-deep dark:text-gold" : "bg-profit/12 text-profit",
          )}
          title={
            isOffline
              ? "Offline mode: your plan and charts are saved in browser cache and will sync to Google Drive automatically when internet returns."
              : "Every step is cached locally and synced with Google Drive."
          }
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", isOffline ? "animate-pulse bg-gold-strong" : "bg-profit")} aria-hidden />
          <span>{isOffline ? "Offline · Cached locally" : "Drive + local cache"}</span>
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
                for (const item of videos) {
                  void dataStore.deleteVideo(item.meta.id).catch(() => undefined);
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
      headerRight={syncBadge}
      hint={
        inlineLock ? (
          <Hint text={thirdTrade ? "Third trade lockout" : "Discipline pause"} tone="muted" />
        ) : step === "done" ? null : (
          <div className="flex items-center gap-2 min-w-0">
            <Hint text={hintText} tone={hintTone} />
            {embedded && images.length > 0 && step !== "chart" && (
              <span className="shrink-0 rounded-full bg-profit/12 px-2 py-0.5 text-[10.5px] font-semibold text-profit">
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
              <QuietButton disabled={saving} onClick={() => go("autopsy")}>
                Skip for now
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
                <StepTitle title="What's the plan?" subtitle="A sentence or two is plenty." />
                <div className="space-y-2.5 pt-7">
                  <Label done={thesisReveal.settled && thesis.trim().length > 0} htmlFor="flow-plan">
                    Your read
                  </Label>
                  <TextBlock
                    id="flow-plan"
                    autoFocus
                    value={thesis}
                    onChange={(e) => setThesis(e.target.value)}
                    placeholder="What do you expect, and why?"
                    className="lg:min-h-32"
                  />
                </div>
                <AnimatePresence initial={false}>
                  {showFeeling && (
                    <Reveal key="plan-feeling" delay={0.08}>
                      <div className="space-y-3">
                        <Label done={emotion !== ""}>How are you feeling?</Label>
                        <Stagger className="flex flex-wrap gap-2" delay={0.05}>
                          {PRIMARY_EMOTIONS.map((e) => (
                            <Chip key={e} selected={emotion === e} onClick={() => setEmotion(emotion === e ? "" : e)}>
                              {label(e)}
                            </Chip>
                          ))}
                          {(moreEmotions || MORE_EMOTIONS.includes(emotion as never)) &&
                            MORE_EMOTIONS.map((e) => (
                              <Chip key={e} selected={emotion === e} onClick={() => setEmotion(emotion === e ? "" : e)}>
                                {label(e)}
                              </Chip>
                            ))}
                          {!moreEmotions && !MORE_EMOTIONS.includes(emotion as never) && (
                            <Chip selected={false} onClick={() => setMoreEmotions(true)}>
                              More…
                            </Chip>
                          )}
                        </Stagger>
                      </div>
                    </Reveal>
                  )}
                  {showReason && (
                    <Reveal key="plan-reason" focus delay={0.08}>
                      <div className="space-y-2.5">
                        <Label hint="optional" done={reasonReveal.settled && emotionReason.trim().length > 0} htmlFor="flow-reason">
                          {emotion ? `What's behind feeling ${label(emotion).toLowerCase()}?` : "What's behind that feeling?"}
                        </Label>
                        <TextBlock id="flow-reason" maxLength={280} value={emotionReason} onChange={(e) => setEmotionReason(e.target.value)} placeholder="A few words is plenty." />
                      </div>
                    </Reveal>
                  )}
                  {showNews && (
                    <Reveal key="plan-news" delay={0.08}>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <Label
                            done={newsAnswer !== null}
                            hint={
                              ffNews.loading
                                ? "checking…"
                                : ffNews.hasMajorNews
                                  ? `${ffNews.events.length} major today`
                                  : undefined
                            }
                          >
                            Any news or events today?
                          </Label>
                          <button
                            type="button"
                            onClick={() => void askMinatoForexFactory()}
                            disabled={ffNews.loading}
                            title="Refresh major news from ForexFactory"
                            aria-label="Refresh major news"
                            className="inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px] font-medium text-muted transition-colors hover:bg-ink/[0.05] hover:text-ink active:scale-95 disabled:opacity-40"
                          >
                            <svg
                              viewBox="0 0 24 24"
                              className={cn("h-3.5 w-3.5", ffNews.loading && "animate-spin")}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden
                            >
                              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                              <path d="M21 3v6h-6" />
                            </svg>
                            <span>Sync</span>
                          </button>
                        </div>

                        <Stagger className="flex flex-wrap gap-2" delay={0.05}>
                          <Chip selected={newsAnswer === true} onClick={() => chooseNews(true)}>
                            Yes
                          </Chip>
                          <Chip selected={newsAnswer === false} onClick={() => chooseNews(false)}>
                            No news
                          </Chip>
                        </Stagger>
                        <AnimatePresence initial={false}>
                          {newsAnswer && (
                            <Collapse key="news-list">
                              <ul className="mt-1 divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-raised">
                                <AnimatePresence initial={false}>
                                  {newsEvents.map((ev) => (
                                    <motion.li key={ev.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={FLOW_EXPAND} className="overflow-hidden">
                                      <div className="flex items-center gap-2 px-4 py-2.5 transition-colors focus-within:bg-gold/[0.04]">
                                        <input
                                          autoFocus
                                          aria-label="Event name"
                                          value={ev.name}
                                          onChange={(e) => patchEvent(ev.id, { name: e.target.value })}
                                          placeholder="Event name, e.g. CPI, FOMC"
                                          maxLength={80}
                                          className="min-w-0 flex-1 bg-transparent py-1.5 text-[16px] text-ink outline-none placeholder:text-faint"
                                        />
                                        <input
                                          type="time"
                                          aria-label="Event time"
                                          value={ev.time}
                                          onChange={(e) => patchEvent(ev.id, { time: e.target.value })}
                                          className="shrink-0 rounded-lg bg-ink/[0.05] px-2.5 py-1.5 text-[15px] tabular-nums text-ink outline-none transition-colors hover:bg-ink/[0.08] focus:bg-ink/[0.08]"
                                        />
                                        {newsEvents.length > 1 && (
                                          <button
                                            type="button"
                                            aria-label="Remove event"
                                            onClick={() => setNewsEvents((l) => l.filter((x) => x.id !== ev.id))}
                                            className="shrink-0 rounded-lg p-1.5 text-faint/50 outline-none transition-all hover:bg-loss/10 hover:text-loss focus-visible:ring-2 focus-visible:ring-loss/30 active:scale-90"
                                          >
                                            <Sym name="trash" className="h-4 w-4" strokeWidth={1.8} />
                                          </button>
                                        )}
                                      </div>
                                    </motion.li>
                                  ))}
                                </AnimatePresence>
                                <li>
                                  <button
                                    type="button"
                                    onClick={() => setNewsEvents((l) => [...l, { id: uid("ev"), name: "", time: "" }])}
                                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-[15px] font-medium text-gold transition-colors hover:bg-gold/[0.05]"
                                  >
                                    <IconPlus /> Add event
                                  </button>
                                </li>
                              </ul>
                            </Collapse>
                          )}
                        </AnimatePresence>
                      </div>
                    </Reveal>
                  )}
                </AnimatePresence>
              </div>
            )}

            {step === "thought" && (
              <div>
                <StepTitle
                  title="Before you enter"
                  subtitle="Note any thought or impulse."
                />

                {/* Apple-style thought list */}
                <div className="space-y-2.5 pt-7">
                  <Label done={nonEmptyThoughts.length > 0}>Your mind right now</Label>

                  <ul className="divide-y divide-line-soft overflow-hidden rounded-[22px] border border-line bg-raised shadow-panel">
                    <AnimatePresence initial={false}>
                      {thoughts.map((th, idx) => {
                        const vis = thoughtVisual(th.text, th.kind);
                        return (
                          <motion.li
                            key={th.id}
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: "auto" }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={FLOW_EXPAND}
                            className="overflow-hidden"
                          >
                            <div className="flex gap-3 px-4 py-3.5 transition-colors focus-within:bg-gold/[0.04]">
                              <button
                                type="button"
                                onClick={() => cycleThoughtKind(th.id, vis.kind)}
                                title={`${vis.tag} — tap to change`}
                                className="mt-0.5 shrink-0 self-start rounded-[9px] outline-none transition-transform active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/50"
                              >
                                <IconTile tile={vis.tile}>{vis.glyph}</IconTile>
                              </button>
                              <div className="min-w-0 flex-1">
                                <ThoughtTextarea
                                  autoFocus={idx === thoughts.length - 1}
                                  aria-label={`Thought or impulse ${idx + 1}`}
                                  value={th.text}
                                  onChange={(e) => patchThought(th.id, e.target.value)}
                                  onKeyDown={(e) => {
                                    if (e.key === "Enter" && !e.shiftKey && !e.metaKey && !e.ctrlKey && th.text.trim()) {
                                      e.preventDefault();
                                      addThought();
                                    }
                                  }}
                                  placeholder={
                                    idx === 0
                                      ? "Write a thought or impulse…"
                                      : "Another…"
                                  }
                                  maxLength={280}
                                />
                              </div>
                              {thoughts.length > 1 && (
                                <button
                                  type="button"
                                  aria-label="Remove thought"
                                  onClick={() => removeThought(th.id)}
                                  className="mt-0.5 shrink-0 self-start rounded-lg p-1.5 text-faint/50 outline-none transition-all hover:bg-loss/10 hover:text-loss focus-visible:ring-2 focus-visible:ring-loss/30 active:scale-90"
                                >
                                  <Sym name="trash" className="h-4 w-4" strokeWidth={1.8} />
                                </button>
                              )}
                            </div>
                          </motion.li>
                        );
                      })}
                    </AnimatePresence>
                    <li>
                      <button
                        type="button"
                        onClick={() => addThought()}
                        className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left text-[14.5px] font-medium text-gold transition-colors hover:bg-gold/[0.05]"
                      >
                        <IconPlus /> Add another
                      </button>
                    </li>
                  </ul>
                </div>

                {/* Optional extras — tucked away, Apple-clean */}
                <div className="pt-6">
                  <Disclosure
                    key={`add-more-${resetSeq}`}
                    label="Add more"
                    defaultOpen={false}
                  >
                    <div className="space-y-6 pt-1">
                      {/* Chart snapshot */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2.5">
                            <IconTile tile="bg-gradient-to-b from-[#0ea5e9] to-[#0284c7]" className="h-6 w-6 rounded-[7px]">
                              <GlyphCamera />
                            </IconTile>
                            <Label done={images.length > 0}>
                              Chart snapshot
                            </Label>
                          </div>
                          {images.length > 0 && <span className="text-[12px] font-medium text-profit">{images.length}/2</span>}
                        </div>
                        <ImageUploader items={images} onChange={updateImagesAndCache} max={2} variant="apple" />
                      </div>

                      {/* Guard against */}
                      <div className="space-y-2.5">
                        <Label done={watch.length > 0}>
                          Guard against
                        </Label>
                        <div className="flex flex-wrap gap-2">
                          {primaryWatchOptions.map((o) => {
                            const isSelected = watch.includes(o.key);
                            return (
                              <Chip
                                key={o.key}
                                tone="gold"
                                selected={isSelected}
                                onClick={() => setWatch((w) => (w.includes(o.key) ? w.filter((k) => k !== o.key) : [...w, o.key]))}
                              >
                                <span>{o.label}</span>
                              </Chip>
                            );
                          })}
                          {moreWatch &&
                            extraWatchOptions.map((o) => {
                              const isSelected = watch.includes(o.key);
                              return (
                                <Chip
                                  key={o.key}
                                  tone="gold"
                                  selected={isSelected}
                                  onClick={() => setWatch((w) => (w.includes(o.key) ? w.filter((k) => k !== o.key) : [...w, o.key]))}
                                >
                                  <span>{o.label}</span>
                                </Chip>
                              );
                            })}
                          {!moreWatch && extraWatchOptions.length > 0 && (
                            <Chip selected={false} onClick={() => setMoreWatch(true)}>
                              More…
                            </Chip>
                          )}
                        </div>
                      </div>

                      {/* Instrument & Key level */}
                      <div className="grid gap-4 border-t border-line-soft pt-5 sm:grid-cols-2">
                        <div className="space-y-2.5">
                          <Label htmlFor="flow-instrument">Instrument</Label>
                          <TextBox
                            id="flow-instrument"
                            value={instrument}
                            onChange={(e) => {
                              manualFieldEditsRef.current.instrument = true;
                              setInstrument(e.target.value.toUpperCase());
                            }}
                            placeholder="MNQ"
                          />
                          {suggestedInstruments.length > 1 && (
                            <div className="flex flex-wrap gap-1.5">
                              {suggestedInstruments.map((i) => (
                                <button
                                  key={i}
                                  type="button"
                                  onClick={() => {
                                    haptic.selection();
                                    manualFieldEditsRef.current.instrument = true;
                                    setInstrument(i);
                                  }}
                                  className={cn(
                                    "rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors",
                                    finalInstrument === i
                                      ? "border-gold/55 bg-gold/12 text-gold-deep dark:text-gold"
                                      : "border-line bg-raised text-muted hover:text-ink",
                                  )}
                                >
                                  {i}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                        <div className="space-y-2.5">
                          <Label htmlFor="flow-draw">Key level</Label>
                          <TextBox
                            id="flow-draw"
                            value={draw}
                            onChange={(e) => setDraw(e.target.value)}
                            placeholder="London low, 15m FVG…"
                          />
                        </div>
                      </div>
                    </div>
                  </Disclosure>
                </div>
              </div>
            )}

            {step === "setup" && (
              <div className="space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0 flex-1 basis-[12rem]">
                    <StepTitle title={selectedPlaybook ? selectedPlaybook.name : "Pick your setup"} subtitle={selectedPlaybook ? `${confirmedRules} of ${rules.length} rules confirmed` : "Select the playbook setup you are trading."} />
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {playbook.length > 1 && selectedPlaybook && !pickingSetup && (
                      <button
                        type="button"
                        onClick={() => setPickingSetup(true)}
                        className="rounded-full border border-line bg-raised px-3 py-1 text-[12.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
                      >
                        Change setup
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
                          <div className="h-full rounded-full bg-profit transition-[width] duration-300" style={{ width: `${(confirmedRules / rules.length) * 100}%` }} />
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
                                  checked && "bg-profit/[0.05]",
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
                                    <span className={cn("block break-words whitespace-normal leading-snug text-[14.5px] font-medium", checked ? "text-ink" : "text-ink/90")}>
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
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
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
                    </div>
                    {embedded && mode === "manual" && (
                      <button
                        type="button"
                        aria-label="Sync with TradingView"
                        title="Sync with TradingView"
                        onClick={() => {
                          haptic.selection();
                          pendingForceSyncRef.current = true;
                          postToEmbedHost("edgebook:request-tv-state", { force: true, sessionId: journalSessionRef.current });
                        }}
                        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-strong/80 bg-raised/90 px-3 text-[12px] font-semibold tracking-[-0.01em] text-ink shadow-[0_1px_3px_rgb(0_0_0/0.12),inset_0_1px_0_rgb(255_255_255/0.06)] backdrop-blur-md transition-all hover:border-gold/50 hover:bg-ink/[0.06] active:scale-[0.96]"
                      >
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" className="text-gold-strong" aria-hidden>
                          <path d="M13.5 8a5.5 5.5 0 1 1-1.38-3.65" />
                          <path d="M13.5 2.5v2.75H10.75" />
                        </svg>
                        <span>Sync</span>
                      </button>
                    )}
                  </div>
                )}

                {mode === "manual" && (
                  <div>
                    <div
                      onClick={() => document.getElementById("flow-pnl")?.focus()}
                      className="cursor-text rounded-[26px] border border-line bg-raised px-6 py-7 text-center transition-[border-color,box-shadow] duration-150 focus-within:border-gold/50 focus-within:ring-4 focus-within:ring-gold/10"
                    >
                      <Label htmlFor="flow-pnl">Net P&amp;L</Label>
                      <div className="mt-3 flex items-baseline justify-center gap-1.5">
                        <span className="text-[28px] text-faint">{sym}</span>
                        <input
                          id="flow-pnl"
                          inputMode="decimal"
                          enterKeyHint="next"
                          autoComplete="off"
                          value={pnl}
                          onChange={(e) => {
                            pnlEditedManuallyRef.current = true;
                            setPnl(cleanNumber(e.target.value));
                          }}
                          placeholder="0.00"
                          aria-invalid={pnlInvalid || undefined}
                          style={{ width: `${Math.max(pnl.length, 4)}ch` }}
                          className={cn(
                            "max-w-full border-0 bg-transparent p-0 text-center text-[44px] font-semibold tracking-[-0.03em] tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-faint/60",
                            pnlValue > 0 && "text-profit",
                            pnlValue < 0 && "text-loss",
                            pnlInvalid && "text-loss",
                          )}
                        />
                      </div>
                      <p className="mt-2 min-h-5 text-[12.5px] text-faint">
                        {pnlInvalid ? <span className="text-loss">Numbers only — negative for a loss</span> : "Negative for a loss"}
                      </p>
                    </div>

                    {(pnlDone || direction !== null) && (
                      <Reveal>
                        <div className="space-y-3">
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
                      </Reveal>
                    )}

                    {direction !== null && (
                      <Reveal>
                        <div className="space-y-3">
                          <Label hint="price & NY time · optional" done={entryN !== null && exitN !== null}>
                            Entry &amp; exit
                          </Label>
                          <div className="grid grid-cols-2 gap-3">
                            <TicketCard
                              id="flow-entry-price"
                              title="Entry"
                              tile="bg-gradient-to-b from-gold-strong to-gold-deep"
                              glyph={<GlyphArrowIn />}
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
                            />
                            <TicketCard
                              id="flow-exit-price"
                              title="Exit"
                              tile="bg-gradient-to-b from-[#8f99a8] to-[#667085]"
                              glyph={<GlyphArrowOut />}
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

                          {/* Minimal Major-Impact News Pills on the Log Trade step (only when major news exists) */}
                          {!ffNews.loading && ffNews.hasMajorNews && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {ffNews.events.map((ev) => (
                                <span
                                  key={ev.id}
                                  className="inline-flex items-center gap-1.5 rounded-full bg-loss/[0.08] px-2.5 py-1 text-[12px] font-medium leading-none text-ink"
                                >
                                  <span className="h-1.5 w-1.5 rounded-full bg-loss" aria-hidden />
                                  <span>{ev.name}</span>
                                  <span className="text-[11.5px] tabular-nums text-muted">{ev.time}</span>
                                </span>
                              ))}
                            </div>
                          )}

                          <AnimatePresence initial={false}>
                            {!levelsOpen && (
                              <Collapse key="add-levels">
                                <button type="button" onClick={() => setLevelsOpen(true)} className="flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-gold transition-opacity hover:opacity-80">
                                  <IconPlus /> Add stop loss &amp; take profit
                                </button>
                              </Collapse>
                            )}
                          </AnimatePresence>
                        </div>
                      </Reveal>
                    )}

                    {direction !== null && levelsOpen && (
                      <Reveal>
                        <div className="space-y-3">
                          <Label hint="optional" done={stopN !== null && targetN !== null}>
                            Stop loss &amp; take profit
                          </Label>
                          <div className="grid grid-cols-2 gap-3">
                            <TicketCard
                              id="flow-sl"
                              title="Stop loss"
                              tile="bg-loss"
                              glyph={<GlyphStop />}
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
                              foot={riskPts !== null ? `${fmtPts(riskPts)} pts from entry` : ""}
                            />
                            <TicketCard
                              id="flow-tp"
                              title="Take profit"
                              tile="bg-profit"
                              glyph={<GlyphTarget />}
                              price={takeProfit}
                              onPrice={(v) => {
                                manualFieldEditsRef.current.takeProfit = Boolean(v.trim());
                                setTakeProfit(cleanPrice(v));
                              }}
                              invalid={levelNote !== null && targetN !== null && entryN !== null && (isLong ? targetN <= entryN : targetN >= entryN)}
                              foot={rewardPts !== null ? `${fmtPts(rewardPts)} pts from entry` : ""}
                            />
                          </div>
                          <AnimatePresence initial={false}>
                            {levelNote && (
                              <Collapse key="level-note">
                                <p role="status" className="px-1 text-[13px] text-loss">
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
                      </Reveal>
                    )}

                    {direction !== null && (pnlDone || maxProfit.trim() !== "" || maxLoss.trim() !== "" || exitN !== null) && (
                      <Reveal>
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
                      </Reveal>
                    )}

                    {direction !== null && (
                      <Reveal delay={0.12}>
                        <div className="space-y-3">
                          <Label done={quantityOk} hint="contracts, shares or lots" htmlFor="flow-qty">
                            Quantity
                          </Label>
                          <div className="flex items-center gap-3">
                            <div
                              onClick={() => document.getElementById("flow-qty")?.focus()}
                              className="flex h-14 min-w-0 flex-1 cursor-text items-center rounded-2xl border border-line bg-raised px-5 transition-[border-color,box-shadow] duration-150 focus-within:border-gold/50 focus-within:ring-4 focus-within:ring-gold/10"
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
                                className="w-full min-w-0 border-0 bg-transparent p-0 text-[26px] font-semibold tracking-tight text-ink tabular-nums !shadow-none !outline-none !ring-0 placeholder:text-faint/60"
                              />
                            </div>
                            <Stepper label="Quantity" onStep={stepQuantity} canDecrement={!(quantityValue <= 1)} />
                          </div>
                        </div>
                      </Reveal>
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
                          <span className="grid h-5 w-5 place-items-center rounded-full bg-profit/15 text-profit">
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
                <VideoRecorderPanel
                  videos={videos}
                  onRemove={removeVideo}
                  embedded={embedded}
                  recording={recState.active}
                  elapsedSec={recState.elapsedSec}
                  onToggleRecord={() => void toggleRecording()}
                  videoUrls={videoUrls}
                />
                <ImageUploader items={images} onChange={updateImagesAndCache} max={2} />
              </div>
            )}

            {step === "autopsy" && <AutopsyBody a={autopsy} onAddChart={() => go("chart")} />}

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
                <p className="mt-2 max-w-[22rem] text-[15px] leading-snug text-muted">
                  {isOffline
                    ? "Saved on this device. It syncs when you're back online."
                    : "Process noted — the outcome is just data."}
                </p>
                {autopsy.risk && (
                  <motion.div
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1], delay: 0.15 }}
                    className="mt-6 w-full max-w-[24rem] text-left"
                  >
                    <RiskMeter risk={autopsy.risk} currency={settings.currency} label="Today vs your limit" />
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
                    Talk it through with MINATO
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
                {thirdTrade ? "Time to stop for today" : "Pause before trade #2"}
              </h2>
              <p className="mt-2 text-[15px] leading-snug text-muted">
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
          <div className="mt-6">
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
          <div className="mt-6 flex items-center justify-end gap-2">
            <QuietButton onClick={handleAbortAndClose}>Close — I&apos;m done for today</QuietButton>
            <PrimaryButton disabled={!lockChecked} onClick={() => setLockAck(true)}>
              {thirdTrade ? "Proceed anyway" : "Continue to plan"}
            </PrimaryButton>
          </div>
        </div>
      </Modal>
    </>
  );
}
