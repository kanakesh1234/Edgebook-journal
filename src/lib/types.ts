/* ------------------------------------------------------------------ */
/*  Domain model — single source of truth for journal data             */
/* ------------------------------------------------------------------ */

export type TradeDirection = "long" | "short";

/** Setup quality grade shared across Plan, Log trade, and Trade Autopsy. */
export type SetupQuality = "A+" | "A" | "B" | "C";

/** Post-trade reflection attached to an entry. All fields optional except stamps. */
export interface TradeReflection {
  wentWell?: string;
  wentPoorly?: string;
  /** What caused this outcome — the trigger behind the result. */
  cause?: string;
  /** null = not answered; true/false = explicit answer */
  followedSetup: boolean | null;
  followedRisk: boolean | null;
  /** What to improve / do differently next time. */
  lesson?: string;
  updatedAt: number;
}

/** A day without trading, explicitly recorded (part of the discipline system). */
export interface NoTradeLog {
  date: string; // YYYY-MM-DD
  reason?: string;
  createdAt: number;
}

/** Metadata for an uploaded screenshot. Binary lives in the image store. */
export interface EntryImage {
  id: string;
  name: string;
  width: number;
  height: number;
  size: number; // bytes
  /** Optional trader-written chart caption. */
  caption?: string;
}

/** Metadata for an attached trade screen recording. Binary lives in IndexedDB + Drive recordings/. */
export interface EntryVideo {
  id: string;
  name: string;
  mimeType: string;
  durationSec?: number;
  width?: number;
  height?: number;
  size: number; // bytes
  recordedAt?: number;
}

export type StopAdjustmentKind = "sl" | "tp";
export type StopAdjustmentMove = "initial" | "breakeven" | "trail" | "tighten" | "widen";
export type StopAdjustmentReason =
  | "breakeven"
  | "trail-structure"
  | "lock-profit"
  | "tighten-fear"
  | "widen-room"
  | "other";

export type ProfitLeftReason =
  | "trailed-tight"
  | "target-far"
  | "held-reversal"
  | "fear-exit"
  | "other";

/** One tracked SL or TP placement/trail step (e.g. SL1 -> SL2 -> SL3), with the trader's "why". */
export interface StopAdjustment {
  id: string;
  kind: StopAdjustmentKind;
  label: string;
  fromPrice: number | null;
  toPrice: number;
  move?: StopAdjustmentMove;
  reasonKey?: StopAdjustmentReason;
  note?: string;
  at: number;
  source?: "tradingview" | "manual";
}

/**
 * Canonical PRE-TRADE execution checklist item — completed BEFORE the trade
 * is recorded, persisted as historical evidence on the entry itself.
 * Labels are derived from the selected setup/plan; never hard-coded.
 */
export interface PreTradeChecklistItem {
  label: string;
  description?: string;
  confirmed: boolean;
}

export interface PartialExitFill {
  id?: string;
  symbol?: string;
  price: number;
  qty: number;
  pnl: number | null;
  at: number;
  time?: string | null;
  kind?: string | null;
  reason?: string | null;
}

export interface LinkedHedgeFill {
  id?: string;
  symbol: string;
  rootSymbol?: string;
  side: TradeDirection;
  price: number;
  qty: number;
  pnl: number | null;
  pointValue: number;
  at: number;
  time?: string | null;
  kind?: string | null;
}

export interface JournalEntry {
  id: string;
  /** Local trading date, `YYYY-MM-DD` (America/New_York). */
  date: string;
  /** Net profit & loss for the trade in account currency. */
  pnl: number;
  /** Realized risk-to-reward multiple, e.g. 2.5 = 2.5R. Null when not tracked. */
  rr: number | null;
  instrument: string;
  direction: TradeDirection | null;
  setup: string;
  notes: string;
  images: EntryImage[]; // max MAX_IMAGES_PER_ENTRY
  /** Optional trade screen recordings attached to this trade (max MAX_VIDEOS_PER_ENTRY). */
  videos?: EntryVideo[];
  /** Optional chart for a related/compare symbol. Kept separate from the trade's own evidence. */
  compareImage?: EntryImage;
  /** Structured post-trade reflection (optional; older entries may not have one). */
  reflection?: TradeReflection;
  /** Challenge this trade belongs to. */
  challengeId?: string;
  /** Canonical PlaybookSetup this trade was executed under (id reference, never a copy). */
  setupId?: string;
  /** Optional setup quality grade (A+ / A / B / C), shared across Plan, Log trade & Autopsy. */
  setupQuality?: SetupQuality | null;
  /** Pre-trade plan this trade executed (plan ↔ trade link, no duplication). */
  planId?: string;
  /** NY trading date key referencing `dailyPlans[planDate]` (reactive plan carry-forward). */
  planDate?: string;
  /** Time in ms between previous trade's exit (or entry if exit missing) and this trade's entry. */
  gapFromPreviousMs?: number | null;
  /** 1-based index of this trade within the NY trading day. */
  tradeIndexOfDay?: number | null;
  /** True when the trade was saved without chart or autopsy details ("complete later"). */
  incomplete?: boolean;
  /** Stable broker order/position ID for idempotent capture deduplication (TradingView / Vest). */
  brokerTradeId?: string;
  /** Origin of this trade record. */
  brokerSource?: "tradingview" | "vest" | "manual" | "csv";
  /** Commissions / fees paid on this trade in account currency, when available. */
  fees?: number | null;
  /**
   * Lessons this trade is linked to (id references only — the lesson itself lives in the Lessons store
   * and is never copied here, so nothing from a lesson reaches Minato through the journal).
   */
  lessonIds?: string[];
  /** Planned trade number within the day (1 or 2). */
  tradeNumber?: 1 | 2 | null;
  /** Entry / exit clock time in NY trading time, "HH:MM". */
  entryTime?: string;
  exitTime?: string;
  entryPrice?: number | null;
  exitPrice?: number | null;
  stopLoss?: number | null;
  /** Initial stop loss before any SL2/SL3 trailing or adjustments. */
  initialStopLoss?: number | null;
  /** Ordered log of SL/TP placements and trails (SL1 -> SL2 -> ...), with interactive reasons. */
  stopAdjustments?: StopAdjustment[];
  takeProfit?: number | null;
  /** Initial take profit before any TP adjustments. */
  initialTakeProfit?: number | null;
  /** Maximum unrealized profit achieved during the trade (account currency). */
  maxProfit?: number | null;
  /** Best favorable price reached during the trade. */
  maxProfitPrice?: number | null;
  /** Timestamp when peak profit was reached. */
  maxProfitAt?: number | null;
  /** Maximum unrealized loss (drawdown magnitude) experienced during the trade (account currency). */
  maxLoss?: number | null;
  /** Worst adverse price reached during the trade. */
  maxLossPrice?: number | null;
  /** Timestamp when worst drawdown was reached. */
  maxLossAt?: number | null;
  /** How/where the trade was closed, linking peak profit -> SL trail -> exit. */
  exitReason?: "tp" | "sl" | "trailed-sl" | "breakeven" | "manual" | null;
  /** Links the exit directly to a StopAdjustment step id (e.g. SL2) when trailed out. */
  exitLinkedStopId?: string | null;
  /** Quick reason & explanation for why realized profit fell short of peak profit. */
  profitLeftReasonKey?: ProfitLeftReason | null;
  profitLeftReason?: string | null;
  /** Trade quantity — contracts, shares, or lots. */
  quantity?: number | null;
  /** Individual partial exit fills for this instrument (never merged across symbols). */
  partialExits?: PartialExitFill[];
  /** Separate correlated cross-instrument hedge executions (e.g., NQ offsetting MNQ). */
  linkedHedges?: LinkedHedgeFill[];
  /** Realized P&L from closed partial fills while a position remains open or after close. */
  realizedPnl?: number | null;
  /** Unrealized P&L on remaining open exposure. */
  unrealizedPnl?: number | null;
  /** Human-readable hold duration (auto-computed or manually entered, e.g. "12m", "1h 15m"). */
  holdDuration?: string | null;
  /** Numeric hold time in minutes (auto-computed from entry/exit including midnight crossing, or manually edited). */
  holdMinutes?: number | null;
  /** Whether holdMinutes/holdDuration was auto-computed or manually entered. */
  holdTimeSource?: "auto" | "manual" | null;
  /** Execution playbook checklist (6/6 first trade, 7/7 second trade). */
  checklist?: TradeChecklist;
  /**
   * Canonical PRE-TRADE execution checklist — captured in the Plan Trade
   * flow BEFORE recording. Read-only historical evidence after the trade.
   * Replaces the legacy interactive post-trade checklist for new trades.
   */
  preTradeChecklist?: PreTradeChecklistItem[];
  /** Structured review data — setup, execution, psychology, outcome. */
  review?: TradeReviewData;
  /** Review lifecycle status (derived + persisted for calendar/list display). */
  reviewStatus?: ReviewStatus;
  /** Automatic macro economic calendar association (America/New_York, non-causal). */
  macroContext?: import("./macro-news").TradeMacroContext;
  /** Append-only chronological trade lifecycle event log (entry, SL/TP moves, partials, final exit). */
  tradeEvents?: import("./trade-lifecycle").TradeLifecycleEvent[];
  /** Compact per-minute high/low/close price samples during the trade (for MFE/MAE & partial evals). */
  pricePath?: import("./trade-lifecycle").PriceSample[];
  /** Compact per-minute high/low/close price samples after exit (default 30 min continuation window). */
  postExitPath?: import("./trade-lifecycle").PriceSample[];
  /** Configurable post-exit observation window in minutes (default 30). */
  postExitWindowMinutes?: number;
  /** Derived lifecycle & left-on-the-table metrics ready for Analytics. */
  lifecycleMetrics?: import("./trade-lifecycle").TradeLifecycleMetrics;
  /** Schema version (3 = silent-capture extension fields supported). */
  schemaVersion?: number;
  /** Legacy/extension alias for quantity. */
  size?: number | null;
  /** Extension alias for realized R multiple. */
  rMultiple?: number | null;
  /** Extension outcome label. */
  outcome?: "win" | "loss" | "breakeven";
  /** Psychology/execution tags emitted by the silent capture engine. */
  tags?: string[];
  /** True when a hard rule (e.g. widening SL) was broken. */
  ruleBroken?: boolean;
  /** True when quantity was added in the same direction (scale-in). */
  addedToPosition?: boolean;
  /** Origin metadata from the silent capture extension. */
  captureSource?: {
    platform: string;
    rawSymbol: string;
    pointValue: number;
    tickSize?: number | null;
    capturedAutomatically: boolean;
    timezone?: string;
    entryTimeMs: number;
    entryTimeUtc: string;
    entryTimeLocal: string;
    entryTimeNy?: string;
    exitTimeMs: number;
    exitTimeUtc: string;
    exitTimeLocal: string;
    exitTimeNy?: string;
  };
  /** Full reconstructed execution telemetry (entries, scale-ins, partials, SL/TP moves, timing, MFE/MAE). */
  execution?: {
    orderIds?: string[];
    entries: Array<{ price: number; qty: number; tsMs: number; tsUtc: string; tsLocal: string; isInitial: boolean; orderId?: string | null }>;
    initialEntryPrice: number;
    averageEntry: number;
    totalQuantity: number;
    finalExitPrice: number;
    exitReason: "SL" | "TP" | "MANUAL";
    exitContext?: {
      atKeyLevel?: boolean;
      liquiditySweep?: boolean;
      plannedLevel?: boolean;
      plannedDurationMs?: number | null;
      msSinceMae?: number | null;
      maeTimeMs?: number | null;
      mfeTimeMs?: number | null;
      timeFromMfeToExitMs?: number | null;
    } | null;
    riskPlan: {
      initialSl: number | null;
      initialTp: number | null;
      initialSlAddedAtMs?: number | null;
      initialTpAddedAtMs?: number | null;
      finalSl: number | null;
      finalTp: number | null;
      initialRiskPoints: number | null;
      initialRiskMoney: number | null;
      plannedRR: number | null;
    };
    slModifications: Array<{
      oldPrice: number | null;
      newPrice: number | null;
      fromPrice?: number | null;
      toPrice?: number | null;
      commitTime?: number;
      cancelled?: boolean;
      tsMs: number;
      tsUtc: string;
      tsLocal: string;
      dragStartTime?: number;
      dragDuration?: number;
      rawStepCount?: number;
      orderId?: string | null;
      marketPrice: number | null;
      trailed: boolean;
      widened: boolean;
      positionRelativeToEntry: "risk_reduced" | "breakeven" | "profit_locked" | "widened" | "cancelled";
      positionBand?: "BEYOND_ENTRY" | "AT_BREAK_EVEN" | "IN_PROFIT" | "CANCELLED";
      lockedPoints?: number;
      lockedR?: number;
      lockedDollars?: number;
      distancePoints?: number;
      distanceSignedPoints?: number;
      distanceDollars?: number;
      distanceR?: number | null;
      rProgressAtMove?: number | null;
      bestRSoFar?: number | null;
      worstRSoFar?: number | null;
      sizeLeft?: number;
      hasTpAtMove?: boolean;
      progressTowardTpPct: number | null;
      timeSinceEntryMs: number;
      timeGapSincePrevMs?: number | null;
      timeSinceLastActionMs?: number | null;
    }>;
    tpModifications: Array<{
      oldPrice: number | null;
      newPrice: number | null;
      fromPrice?: number | null;
      toPrice?: number | null;
      commitTime?: number;
      cancelled?: boolean;
      tsMs: number;
      tsUtc: string;
      tsLocal: string;
      dragStartTime?: number;
      dragDuration?: number;
      rawStepCount?: number;
      orderId?: string | null;
      marketPrice?: number | null;
      distancePoints?: number;
      distanceSignedPoints?: number;
      distanceR?: number | null;
      rProgressAtMove?: number | null;
      bestRSoFar?: number | null;
      worstRSoFar?: number | null;
      sizeLeft?: number;
      timeSinceEntryMs: number;
      timeGapSincePrevMs?: number | null;
      timeSinceLastActionMs?: number | null;
    }>;
    partials: Array<{
      partialNumber?: number;
      label?: string;
      price: number;
      level: number;
      qty: number;
      sizeBefore?: number;
      sizeLeft?: number;
      tsMs: number;
      tsUtc: string;
      tsLocal: string;
      points: number;
      pnl: number;
      lockedPnl?: number;
      rAtTime?: number | null;
      bestRSoFar?: number | null;
      worstRSoFar?: number | null;
      pctOfPositionClosed?: number;
      fees: number;
      atKeyLevel: boolean;
      liquiditySweep: boolean;
      plannedLevel: boolean;
      progressTowardTpPct: number | null;
      timeSinceEntryMs: number;
      timeSinceLastActionMs?: number | null;
      classification?: "PLANNED" | "FEAR" | "NEUTRAL";
      classificationLabel?: string;
      classificationEvidence?: string;
      runnerComparison?: {
        runnerExitPrice: number;
        runnerDiffPoints: number;
        runnerDiffDollars: number;
        runnerDiffR: number | null;
        summary: string;
      };
    }>;
    partialsPnlTotal: number;
    remainderQuantity: number;
    remainderPnl: number;
    scaleIns: Array<{
      scaleInNumber?: number;
      price: number;
      qty: number;
      sizeBefore?: number;
      sizeLeft?: number;
      tsMs: number;
      tsUtc: string;
      tsLocal: string;
      avgEntryAfter: number;
      marketPrice: number | null;
      unrealizedPointsAtAdd: number;
      rAtTime?: number | null;
      bestRSoFar?: number | null;
      worstRSoFar?: number | null;
      inProfitAtAdd: boolean;
      classification?: "CONVICTION" | "AVERAGING_RISK";
      classificationLabel?: string;
      slAtOrBeyondBeAtAdd: boolean;
      timeSinceEntryMs: number;
      timeSinceLastActionMs?: number | null;
    }>;
    addedToPosition: boolean;
    addedToPositionLabel: string | null;
    timing: {
      timeInTradeMs: number;
      timeToFirstSlMoveMs: number | null;
      timeToFirstPartialMs: number | null;
      timeBetweenActionsMs: number[];
      timeInProfitMs?: number;
      timeInDrawdownMs?: number;
      timeAtFlatMs?: number;
      timeFromMfeToExitMs?: number | null;
      msSinceMae?: number | null;
    };
    result: {
      grossPnl: number;
      fees: number;
      netPnl: number;
      rMultiple: number | null;
      mfe: { points: number; money: number; price: number; tsMs?: number | null };
      mae: { points: number; money: number; price: number; tsMs?: number | null };
      plannedVsActualExit: {
        plannedTp: number | null;
        plannedSl: number | null;
        actualExit: number;
        exitReason: "SL" | "TP" | "MANUAL";
        hitPlannedTp: boolean;
        hitPlannedSl: boolean;
        diffFromPlannedTpPoints: number | null;
        diffFromPlannedSlPoints: number | null;
        capturedPlannedMovePct: number | null;
      } | null;
    };
    pricePath?: Array<{ t: number; p: number }>;
    events?: Array<Record<string, unknown>>;
  };
  /** Rule-based psychology engine output generated silently on trade close. */
  psychology?: {
    verdict: string;
    disciplineScore: number;
    tooShort?: boolean;
    factualItems?: Array<{ label: string; detail: string; tone?: string }>;
    factors: Array<{ label: string; delta: number; detail: string }>;
    tags: string[];
    reasons: string[];
    evidence?: string[];
    primaryReason: string;
    chokedTrade: boolean;
    narrative: string;
  };
  /** Broker balance-history reconciliation metadata. */
  reconciliation?: {
    status: string;
    autoCorrected: boolean;
    checkedAt: string;
    deltas: Record<string, number> | null;
    matchedRows: Array<Record<string, unknown>>;
  };
  /** Persistent post-exit tracking against ORIGINAL SL and ORIGINAL TP (same-day + separate next-day). */
  postExitTracking?: PostExitTracking;
  /** Extension-side sync indicator. */
  syncStatus?: "pending" | "synced";
  createdAt: number;
  updatedAt: number;
}

export type PostExitExitType =
  | "original_sl"
  | "moved_sl"
  | "breakeven"
  | "profit_stop"
  | "tp"
  | "manual"
  | "partial";

export type PostExitFirstHit = "original_tp" | "original_sl" | "neither" | "unknown";

export interface PostExitWindowResult {
  status: "tracking" | "complete";
  firstHit: PostExitFirstHit | null;
  hitPrice: number | null;
  hitAtMs: number | null;
  timeToOutcomeMs: number | null;
  wentOnToTp: boolean | null;
  maxPastStopPoints: number;
  maxPastStopR: number | null;
  survivingStopSizeR: number | null;
  breakevenVerdict: "saved_loss" | "cut_winner" | "neither" | "unknown" | null;
  breakevenDeltaR: number | null;
  maxFavorableAfterExitPoints: number;
  maxFavorableAfterExitR: number | null;
  worstPullbackBeforePeakPoints: number;
  worstPullbackBeforePeakR: number | null;
  endClosePrice: number | null;
  endCloseR: number | null;
  untouchedResultR: number | null;
  finestResolution: string | null;
}

export interface PostExitLegRecord {
  legId: string;
  exitType: PostExitExitType;
  isPartial: boolean;
  partialIndex: number | null;
  qty: number;
  exitPrice: number;
  exitR: number | null;
  exitTimeMs: number;
  originalSl: number | null;
  originalTp: number | null;
  sameDay: PostExitWindowResult;
  nextDay: PostExitWindowResult;
}

export interface PostExitTracking {
  status: "tracking" | "complete";
  sameDayStatus: "tracking" | "complete";
  nextDayStatus: "tracking" | "complete";
  startedAtMs: number;
  updatedAtMs: number;
  exitType: PostExitExitType;
  originalSl: number | null;
  originalTp: number | null;
  main: PostExitLegRecord | null;
  partials: PostExitLegRecord[];
  firstHit: PostExitFirstHit | null;
  timeToOutcomeMs: number | null;
  untouchedResultR: number | null;
}

export interface JournalSettings {
  /** Display name used across the app (dashboard greeting, profile). Overrides the auth name when set. */
  fullName?: string;
  /** Canonical unique friend identifier (Connection ID) — never an email. */
  handle?: string;
  traderName: string;
  startingEquity: number;
  targetEquity: number;
  maxDrawdown: number;
  currency: CurrencyCode;
  /** Trading Lab rule set. Optional so v1 payloads import cleanly. */
  rules?: RuleSet;
  /** The trader's playbook — fully defined setups with entry/exit logic. */
  playbook?: PlaybookSetup[];
  /** The challenge the Home dashboard / calendar / MINATO are scoped to. */
  primaryChallengeId?: string | null;
  /** AI companion preferences. */
  aiPrefs?: AiPrefs;
  /** Persistent AI Brain trader profile synced to Google Drive (`journal.json`). */
  aiBrain?: AiBrainMemory;
  /** Trade Time Machine progression. Answers stay local to the journal; raw
   * trade evidence is never replaced or inferred by game state. */
  practiceProgress?: PracticeProgress;
  /** Matrix learning metadata, persisted separately from canonical trade evidence. */
  matrixProgress?: MatrixProgress;
  /** Trading challenges — distinct trading periods/objectives. */
  challenges?: Challenge[];
  /** Weekly / Monthly review write-ups (the numbers are always recomputed from trades, never stored). */
  reviews?: ReviewStore;
  /** Practice-page weekly write-ups, keyed by the Monday of the week (YYYY-MM-DD). */
  weeklyReviews?: Record<string, { wentWell?: string; focus?: string; updatedAt: number }>;
  /** The daily loss limit, set once per day from Home (date YYYY-MM-DD → amount in account currency). Locked once set. */
  dayLimits?: Record<string, number>;
  /**
   * EFFECTIVE-ONLY — filled in by scopeToPrimary() from the primary challenge
   * so computeStats uses its drawdown model. Never persisted or edited here;
   * unset means the default overall (live peak-to-current) behaviour.
   */
  drawdownMode?: DrawdownMode;
  trailingBasis?: TrailingBasis | null;
  drawdownFloor?: number | null;
  /** Fee & payout ledger entries across prop firms and accounts. */
  feeLedger?: FeeLedgerEntry[];
  /** Dismissed renewal reminder keys (`${challengeId}:${YYYY-MM}`). */
  dismissedRenewals?: Record<string, string>;
  /** Pass Odds: reveal full supported prop firm catalogue instead of filtering to created accounts. */
  showAllPropFirms?: boolean;
  /** User customisation schema for the Daily Bias & ICT Market Analysis system. */
  dailyBiasConfig?: import("./daily-bias").DailyBiasConfig;
  /** Personal trading rules & discipline progress tracker configuration. */
  disciplineRules?: DisciplineRulesConfig;
  /** Monthly streak freeze vault ("1/month up to 3 stored") & protected missed weekdays. */
  streakFreeze?: StreakFreezeState;
  /** Daily Note editable rules & mistake presets. */
  dailyNoteConfig?: import("./daily-note").DailyNoteConfig;
}

export interface StreakFreezeState {
  /** Stored monthly streak freeze tokens (0..3). Granted 1 per calendar month up to 3. */
  stored: number;
  /** Last YYYY-MM calendar month when a freeze credit was granted. */
  lastGrantedMonth?: string;
  /** ISO weekdays (YYYY-MM-DD) covered by a freeze so a missed weekday keeps the streak intact. */
  frozenDates?: string[];
}

export interface ManualDisciplineRule {
  id: string;
  label: string;
  /** Weekdays 0 (Sun) .. 6 (Sat) when this rule applies. */
  days: number[];
  enabled: boolean;
}

export interface DisciplineRulesConfig {
  /** Scheduled trading weekdays 0 (Sun) .. 6 (Sat). Default [1,2,3,4,5] (Mon-Fri). */
  tradingDays: number[];
  /** Allowed NY trading hours window ("HH:MM" 24h ET). */
  tradingHours: { enabled: boolean; start: string; end: string };
  /** Start-my-day prep/journal cutoff ("HH:MM" 24h ET). */
  startMyDayCutoff: { enabled: boolean; time: string };
  /** Every trade must link to a setup / playbook. */
  requirePlaybook: boolean;
  /** Every trade must have a stop loss recorded. */
  requireStopLoss: boolean;
  /** Net loss limit per individual trade. */
  maxLossPerTrade: { enabled: boolean; mode: "usd" | "pct"; value: number };
  /** Combined daily net loss cap across ALL accounts (multi-account prop traders). */
  maxLossPerDayAllAccounts: { enabled: boolean; value: number };
  /** Trading-focused manual checklist rules. */
  manualRules: ManualDisciplineRule[];
  /** Daily manual rule checkoffs keyed by YYYY-MM-DD -> { [ruleId]: true/false }. */
  manualRuleChecks: Record<string, Record<string, boolean>>;
}

/* ------------------------------------------------------------------ */
/*  Reviews — what the trader WRITES about a week or a month           */
/*  Metrics are derived from trades on every render and never stored.  */
/* ------------------------------------------------------------------ */

export type ProcessGrade = "A" | "B" | "C" | "D";

/** Self-reported marks for one trading day inside a weekly review. */
export interface ReviewDayMark {
  grade?: ProcessGrade;
  /** A valid setup formed and was skipped. */
  skippedValid?: boolean;
  /** Held a bias against what price was doing. */
  biasLock?: boolean;
}

export interface ReviewNotes {
  /** Free-text answers keyed by prompt id (e.g. "best-day"). */
  text: Record<string, string>;
  /** Ordered lists keyed by id: "commitments", "lessons". */
  lists: Record<string, string[]>;
  /** Commitment check-offs made when the NEXT period is reviewed, keyed `${listId}:${index}`. */
  done: Record<string, boolean>;
  /** Weekly only: marks by trading date. */
  dayMarks: Record<string, ReviewDayMark>;
  /** Monthly only: remediation plan per recurring mistake key. */
  mistakePlans: Record<string, string>;
  updatedAt: number;
}

export interface ReviewStore {
  /** Keyed by the Monday of the week, YYYY-MM-DD. */
  weekly: Record<string, ReviewNotes>;
  /** Keyed by YYYY-MM. */
  monthly: Record<string, ReviewNotes>;
}

/* ------------------------------------------------------------------ */
/*  Challenges — distinct trading periods/objectives                   */
/* ------------------------------------------------------------------ */

export type DrawdownMode = "static" | "dynamic";

/**
 * DYNAMIC only — when the trailing floor moves up:
 *  - "eod":  floor updates from the qualifying end-of-day balance (after the day closes).
 *  - "live": floor moves immediately with every new equity high.
 * Absent on a dynamic challenge = "live" (the original behaviour).
 */
export type TrailingBasis = "eod" | "live";

export type AccountKind = "evaluation" | "funded" | "personal";
export type AccountStatus = "active" | "passed" | "failed" | "archived";
export type AccountSessionClock = "calendar" | "futures" | "cfd";
export type DailyLossMode = "soft" | "hard";
export type ConsistencyScope = "pass" | "payout";
export type ConsistencyBasis = "total_profit" | "profit_target" | "since_last_payout";

export interface DailyLossStep {
  kind: "balance_delta" | "lucid_scale" | "remove_on_lock";
  /** Balance gain above startingBalance that triggers the step (e.g. +3000 on Tradeify 50K). */
  triggerProfit?: number;
  /** New daily loss limit once triggered. */
  newLimit?: number;
  /** LucidScale: percentage of highest EOD profit close (e.g. 60). */
  pctOfBestClose?: number;
  /** LucidScale: EOD profit close threshold to activate scaling. */
  triggerCloseAbove?: number;
  /** True when a payout resets the step until balance crosses triggerProfit again (Tradeify). */
  resetsOnPayout?: boolean;
}

export type FeeEntryKind =
  | "eval_fee"
  | "reset"
  | "activation"
  | "subscription"
  | "payout"
  | "other_refund";

export interface FeeLedgerEntry {
  id: string;
  kind: FeeEntryKind;
  /** Positive dollar/currency amount. */
  amount: number;
  /** YYYY-MM-DD in America/New_York. */
  date: string;
  /** Linked challenge/account id, or null for firm-level costs. */
  challengeId?: string | null;
  firmName?: string;
  note?: string;
  autoSource?: "manual" | "renewal";
  createdAt: number;
  updatedAt: number;
}

export interface Challenge {
  id: string;
  name: string;
  notes?: string;
  startingBalance?: number | null;
  targetBalance?: number | null;
  /** STATIC: fixed floor (start − max DD). DYNAMIC: floor trails equity upward. */
  drawdownMode?: DrawdownMode;
  /** DYNAMIC only: EOD-trailing or live-trailing. Null/absent = live. */
  trailingBasis?: TrailingBasis | null;
  maxDrawdown?: number | null;
  /**
   * DYNAMIC only: absolute equity floor the trailing threshold can never
   * breach (broker "lock" level). Null = trail with no lock.
   */
  drawdownFloor?: number | null;
  startDate?: string;
  endDate?: string;
  dailyProfitTarget?: number | null;
  dailyLossLimit?: number | null;
  tradeLimit?: number | null;
  instruments?: string[];
  createdAt: number;
  updatedAt?: number;

  /* ---- Step 1 Prop Account Engine fields (all optional for backward compat) ---- */
  accountKind?: AccountKind;
  accountStatus?: AccountStatus;
  accountNumber?: string;
  firmId?: string;
  firmName?: string;
  planName?: string;
  presetId?: string;
  presetVerifiedAt?: string;
  /** Legacy challenges without this field default to "calendar" (NY Calendar Day). */
  sessionClock?: AccountSessionClock;
  /** Opening P&L accrued before logging in EdgeBook ("Already trading"). */
  priorPnl?: number | null;
  /** Known current max-loss floor from firm dashboard when joining mid-account. */
  initialFloor?: number | null;
  /** Lock level expressed as dollars above startingBalance (e.g. 0 or 100). */
  lockLevelDelta?: number | null;
  /** First payout locks trailing floor straight to lock level. */
  payoutLocksFloor?: boolean;
  /** True for most firms; false ONLY for gross-profit drawdown firms (e.g. TradeDay Quick Pay Funded). */
  payoutsLowerDrawdownBalance?: boolean;
  dailyLossMode?: DailyLossMode;
  dailyLossOptional?: boolean;
  dailyLossPctOfDayStart?: number | null;
  dailyLossSteps?: DailyLossStep[];
  consistencyLimitPct?: number | null;
  consistencyScope?: ConsistencyScope;
  consistencyBasis?: ConsistencyBasis;
  consistencyExactIsOver?: boolean;
  consistencyWarningOnly?: boolean;
  /** Eval: min trading days to pass. Funded: payout days required per cycle. */
  minTradingDays?: number | null;
  /** Funded payout day minimum profit (e.g. $150+ on Topstep XFA). */
  minDayProfit?: number | null;
  /** Monthly subscription/renewal billing day (1..31). */
  billingDayOfMonth?: number | null;
  billingAmount?: number | null;
  renewalDisabled?: boolean;
  /** Explicit payout profit split % (defaults to 90 when unknown). */
  profitSplitPct?: number | null;
  /** Minimum payout withdrawal threshold (USD) in Funded stage. */
  minPayoutUsd?: number | null;
  /** Maximum calendar days allowed without a trade before inactivity breach. */
  inactivityDays?: number | null;
  /** Plan classification track for display clarity ("evaluation" | "instant" | "funded"). */
  planTrack?: "evaluation" | "instant" | "funded";
  /** Verified contract cap text when provided by the firm (e.g. "5 minis" or "4"). */
  maxContracts?: string | null;
  /** Optional plan reset fee (account currency) for ledger / fee guidance. */
  resetFee?: number | null;
  /** Optional funded activation fee (account currency). */
  activationFee?: number | null;
  /** Rule field keys manually overridden away from the selected preset. */
  overriddenFields?: string[];
}

/* ------------------------------------------------------------------ */
/*  Pre-trade plans — "what I intend to do if my setup appears"        */
/*  A plan is NOT a trade. No entry/exit/P&L is required or expected.  */
/* ------------------------------------------------------------------ */

export type PlanStatus =
  | "planned"
  | "ready"
  | "active"
  | "executed"
  | "not_executed"
  | "invalidated"
  | "cancelled";

export const PLAN_EMOTIONS = [
  "CALM", "FOCUSED", "CONFIDENT", "UNCERTAIN", "FOMO", "ANXIOUS",
  "FRUSTRATED", "REVENGE-PRONE", "TIRED", "DISTRACTED", "OTHER",
] as const;

/** Pre-trade checklist rule state — planning defines WHAT MUST HAPPEN, not what did. */
/** "skipped" = the trader chose to go ahead without confirming this rule (rules are optional; skipping is tracked, not blocked). */
export type PlanRuleState = "waiting" | "expected" | "ready" | "invalidated" | "skipped";

export interface PlanRule {
  label: string;
  state: PlanRuleState;
  note?: string;
}

export interface TradePlan {
  id: string;
  userId?: string; // informational; server isolation is by session
  date: string; // planned trading day YYYY-MM-DD
  challengeId?: string;
  playbookId?: string;
  playbookName?: string;
  playbookVersion?: number;
  /** Optional setup quality grade (A+ / A / B / C). */
  setupQuality?: SetupQuality | null;
  /** NY kill zone label captured when the plan was saved (e.g. "NY Kill Zone" | "Outside Kill Zone"). */
  killZone?: string | null;
  instrument?: string;
  bias?: "long" | "short" | "either";
  /** Free-form pre-session / pre-trade process written by the trader. */
  preSessionProcess?: string;
  /** "What is price likely to do today?" — stored exactly as written. */
  thesis: string;
  /** Structured 3-level Daily Bias & Living Market Narrative (additive, optional). */
  dailyBias?: import("./daily-bias").DailyBiasAnalysis;
  drawOnLiquidity?: string;
  drawLevel?: string;
  liquidityObservations?: string;
  importantLevels?: string;
  mustHappenBeforeEntry?: string;
  invalidation?: string;
  expectedSetup?: string;
  expectedTarget?: string;
  emotionalState?: (typeof PLAN_EMOTIONS)[number];
  emotionalNote?: string;
  whatCouldBreakPlan?: string;
  /** Mistake keys the trader chose to watch for today. */
  watchMistakes?: string[];
  /** The most the trader will accept losing today (account currency). */
  maxLoss?: number;
  /** News events listed in the plan; `time` is HH:MM. */
  newsEvents?: { name: string; time?: string }[];
  rules: PlanRule[];
  /** Execution-checklist confirmations from the pre-trade analysis stage. */
  executionChecklist?: PreTradeChecklistItem[];
  executionConfirmedAt?: number;
  preTradeScreenshotIds?: string[];
  status: PlanStatus;
  linkedTradeId?: string;
  createdAt: number;
  updatedAt: number;
}

/* ------------------------------------------------------------------ */
/*  Trade review — checklist, execution, psychology, process           */
/* ------------------------------------------------------------------ */

export type ReviewStatus = "not_reviewed" | "in_progress" | "reviewed" | "incomplete";

export interface ChecklistItem {
  answer: boolean | null;
  note?: string;
}

/** Execution playbook checklist — 6/6 for trade #1, 7/7 for trade #2. */
export interface TradeChecklist {
  /** Planned trade number within the day. */
  tradeNumber: 1 | 2;
  /** R1 — 9:33 AM rule (no entry before 9:33 AM EST). */
  r1Time?: ChecklistItem;
  /** R2 — Environment gate: clean delivery vs manipulative wicks. */
  r2Environment?: ChecklistItem;
  /** R3 — Liquidity sweep: exact high/low + timestamp. */
  r3LiquiditySweep?: ChecklistItem;
  /** R4 — Institutional manipulation confirmed after the sweep. */
  r4Manipulation?: ChecklistItem;
  /** R5 — Clear draw on liquidity / target levels before entry. */
  r5Target?: ChecklistItem;
  /** R6 — SMT divergence at key structural levels. */
  r6Smt?: ChecklistItem;
  /** R7 — Second trade only: new SMT after minor liquidity (3-candle divergence). */
  r7NewSmt?: ChecklistItem;
}

export function checklistItems(c: TradeChecklist): { id: string; label: string; item: ChecklistItem }[] {
  const defs: [string, string, ChecklistItem | undefined][] = [
    ["r1Time", "9:33 AM rule — no entry before 9:33 AM EST", c.r1Time],
    ["r2Environment", "Environment gate — clean candle-body delivery", c.r2Environment],
    ["r3LiquiditySweep", "Liquidity sweep — exact high/low + timestamp", c.r3LiquiditySweep],
    ["r4Manipulation", "Manipulation confirmed after the sweep", c.r4Manipulation],
    ["r5Target", "Clear draw on liquidity / target levels", c.r5Target],
    ["r6Smt", "SMT divergence at key structural levels", c.r6Smt],
    ...(c.tradeNumber === 2 ? ([["r7NewSmt", "New SMT after minor liquidity — 3-candle divergence", c.r7NewSmt]] as [string, string, ChecklistItem | undefined][]) : []),
  ];
  return defs.map(([id, label, item]) => ({ id, label, item: item ?? { answer: null } }));
}

export function checklistScore(c: TradeChecklist): { confirmed: number; required: number } {
  const items = checklistItems(c);
  return {
    confirmed: items.filter((i) => i.item.answer === true).length,
    required: items.length,
  };
}

/** Execution review — how the trade was actually taken. */
export interface ExecutionReview {
  whyEntered?: string;
  planned?: boolean | null;
  correctTime?: boolean | null;
  followedStop?: boolean | null;
  movedStop?: boolean | null;
  movedStopReason?: string;
  exitedEarly?: boolean | null;
  exitedEarlyReason?: string;
  chased?: boolean | null;
}

/** Psychology review — emotional state around the trade. */
export interface PsychologyReview {
  emotionAfter?: string;
  emotionBefore?: string;
  convictionOrUrgency?: "conviction" | "urgency" | "";
  fomo?: boolean | null;
  revenge?: boolean | null;
  fearExit?: boolean | null;
  makeItBack?: boolean | null;
  notes?: string;
}

/** Outcome vs process — a win can be a process failure; a loss can be a process success. */
export interface OutcomeReview {
  followedPlan?: boolean | null;
  goodTradeDespiteLoss?: boolean | null;
  badTradeDespiteWin?: boolean | null;
  processVerdict?: "a-plus" | "process-success" | "process-failure" | "";
  notes?: string;
}

/**
 * One mistake tag on a trade (see lib/tagging). "Filed" tags count in the Journal and the Weekly Review.
 * `support` is derived from how many independent voters agreed — it is never a number a model reported about itself.
 */
export interface MistakeTagRecord {
  key: string;
  primary: boolean;
  /** How it got on the trade: the trader's own pick, or machine agreement. */
  source: "you" | "preset" | "ai" | "rules";
  /** Independent voters that agreed: "you", "data" (a measured fact), "rules", and one "ai:<model>" per model. */
  voters: string[];
  support: number;
  /** Verbatim quotes from the trader's own words (or a measured fact) that justify the tag. */
  evidence: { src: string; role: string; quote: string }[];
  /** The trader confirmed it with one tap. */
  confirmed?: boolean;
}

/** What the tagger concluded and could not conclude. Suggestions are NOT filed until the trader confirms them. */
export interface MistakeTagging {
  v: 1;
  verdict: "filed" | "suggested" | "unsure" | "none";
  suggestions: MistakeTagRecord[];
  /** The trader's quick-pick disagrees with what they wrote — usually a mis-tap. */
  conflict?: { declared: string; better: string; quote?: string };
  models: string[];
  /** True when no AI answered and the offline rules decided alone. */
  degraded: boolean;
  /** Why no AI answered (shown to the trader), when `degraded`. */
  reason?: string;
  at: number;
  /** The trader has looked at the suggestions (confirmed, changed or dismissed them). */
  reviewed?: boolean;
}

export interface TradeReviewData {
  plannedVsActual?: {
    followedChecklist?: boolean | null;
    deviations?: string;
    notes?: string;
  };
  playbookRef?: { name: string; version: number };
  concepts?: {
    used: string[];
    learned?: string;
    improve?: string;
  };
  compareInsight?: string;
  followUp?: {
    strongestEvidence?: string;
    biggestMistake?: string;
    conceptApplied?: string;
    conceptMisunderstood?: string;
    watchNext?: string;
    mistake?: string;
    mistakeNote?: string;
    /** Free-text mistake name, used when `mistake` is "other". */
    mistakeOther?: string;
    mistakeCategory?: string;
    mistakeCategorySource?: "preset" | "ai" | "rules" | "you";
    mistakeCategoryConfidence?: number;
    /** Every FILED mistake tag, primary first (mistakeCategory always equals the primary). Added by lib/tagging. */
    tags?: MistakeTagRecord[];
    /** The tagger's full verdict, including suggestions waiting for the trader. */
    tagging?: MistakeTagging;
    /** Final data-backed audit of the trade (news window, limit, size, trade count…), stored with the review. */
    audit?: {
      key: string;
      confidence: number;
      reason: string;
      objective: boolean;
      source: "ai" | "rules";
      flags: string[];
      at: number;
    };
    blunderLevel?: 0 | 1 | 2 | 3;
  };
  setup?: {
    liquiditySwept?: string;
    sweepTimestamp?: string;
    smtEvidence?: string;
    targetDescription?: string;
    manipulationIdentified?: string;
  };
  checklist?: TradeChecklist;
  execution?: ExecutionReview;
  psychology?: PsychologyReview;
  outcome?: OutcomeReview;
  postLossGate?: {
    emotionalState?: string;
    immediateThoughts?: string;
    fomo?: boolean | null;
    revenge?: boolean | null;
    urgency?: boolean | null;
    intendedNextAction?: string;
    acknowledgedAt: number;
  };
  prematureEntryAcknowledgedAt?: number;
  reviewedAt?: number;
}

/** Derive review status — REVIEWED requires evidence, checklist, execution, psychology, outcome. */
export function reviewStatusOf(entry: Pick<JournalEntry, "review" | "reflection" | "images" | "checklist"> & { preTradeChecklist?: PreTradeChecklistItem[] }): ReviewStatus {
  const hasChecklist =
    (!!entry.checklist && checklistScore(entry.checklist).confirmed > 0) ||
    (!!entry.preTradeChecklist && entry.preTradeChecklist.some((i) => i.confirmed));
  const hasReflection = !!entry.reflection;
  const hasExecution = !!entry.review?.execution && Object.values(entry.review.execution).some((v) => v != null && v !== "");
  const hasPsychology = !!entry.review?.psychology && Object.values(entry.review.psychology).some((v) => v != null && v !== "");
  const hasOutcome = !!entry.review?.outcome && Object.values(entry.review.outcome).some((v) => v != null && v !== "");
  const hasEvidence = entry.images.length > 0;

  if (!hasChecklist && !hasReflection && !hasExecution && !hasPsychology && !hasOutcome) return "not_reviewed";
  if (hasChecklist && hasReflection && hasExecution && hasPsychology && hasOutcome && hasEvidence) return "reviewed";
  if (!hasEvidence) return "incomplete"; // attempted review without screenshot evidence
  return "in_progress";
}

/* ------------------------------------------------------------------ */
/*  Playbook — the trader's defined setups and strategy                */
/* ------------------------------------------------------------------ */

/** Rule phase inside a setup checklist. Defaults to "entry" when omitted. */
export type PlaybookRuleCategory = "entry" | "management" | "exit";

/** Lifecycle stage of a playbook setup. Synced with legacy `active` boolean. */
export type PlaybookStage = "live" | "testing" | "archived";

export type PlaybookExampleKind = "a_plus" | "trap" | "missed";
export const MAX_PLAYBOOK_EXAMPLES_PER_KIND = 100;

/** Chart blueprint, trap, or missed-setup screenshot stored in EdgeBook's image store (never base64 in journal.json). */
export interface PlaybookExample {
  imageId: string;
  kind: PlaybookExampleKind;
  caption?: string;
  sourceTradeId?: string;
  createdAt: number;
}

/** Edgewonk-style ghost / missed-A+ trade log attached to a setup. */
export interface PlaybookMissedTrade {
  id: string;
  date: string;
  instrument: string;
  potentialR?: number | null;
  potentialPnl?: number | null;
  reason?: string;
  createdAt: number;
}

/** A single user-defined rule inside a setup. Canonical — referenced, never duplicated into trades. */
export interface PlaybookRule {
  id: string;
  text: string;
  description?: string;
  /** Rule phase: entry, management, or exit. Defaults to "entry". */
  category?: PlaybookRuleCategory;
  /** True = Must-Have requirement; false/undefined = optional Confluence. */
  required?: boolean;
}

export interface PlaybookSetup {
  id: string;
  name: string;
  /** Optional accent dot color for selectors & tags. */
  color?: string;
  purpose?: string;
  /** The idea behind the setup — where the edge comes from. */
  strategy?: string;
  /** User-defined rules (unlimited). Preferred over entryConditions. */
  rules?: PlaybookRule[];
  /** Legacy: conditions that must be true before entering (one per line = one rule). */
  entryConditions?: string;
  /** What kills the trade / the idea. */
  invalidation?: string;
  /** Targets, stop placement, management rules. */
  exitRules?: string;
  minRR?: number | null;
  /** Preferred sessions, e.g. "London open", "NY". */
  sessions?: string[];
  instruments?: string[];
  notes?: string;
  active?: boolean;
  /** Lifecycle stage ("live" | "testing" | "archived"). Defaults to "live" (or "archived" if active === false). */
  stage?: PlaybookStage;
  /** Up to 4 annotated A+ blueprint / trap chart examples (stored by imageId in the image store). */
  examples?: PlaybookExample[];
  /** Missed A+ ("left on table") ghost trade log for this setup. */
  missedTrades?: PlaybookMissedTrade[];
  /**
   * Version safety: bumped on every edit. Trades reference the version that
   * applied at execution time so historical interpretation never shifts.
   */
  version: number;
  createdAt: number;
  updatedAt: number;
}

/** Resolve canonical setup stage with backward compatibility for legacy `active`. */
export function setupStage(setup: Pick<PlaybookSetup, "stage" | "active"> | null | undefined): PlaybookStage {
  if (!setup) return "live";
  if (setup.stage === "live" || setup.stage === "testing" || setup.stage === "archived") return setup.stage;
  if (setup.active === false) return "archived";
  return "live";
}

/**
 * Canonical rule list for a setup. Migrates legacy setups transparently:
 * when `rules` is absent, rules are derived from `entryConditions` lines.
 */
export function setupRules(setup: Pick<PlaybookSetup, "rules" | "entryConditions"> | null | undefined): PlaybookRule[] {
  if (!setup) return [];
  if (setup.rules && setup.rules.length > 0) return setup.rules;
  return (setup.entryConditions ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((text, i) => ({ id: `legacy-${i}`, text }));
}

export interface AiPrefs {
  /** May the companion read journal notes/reflections when building context? */
  includeNotes: boolean;
  /** Preferred maximum size for a single MINATO reply. The selected provider still enforces its own technical ceiling. */
  responseTokenLimit?: number;
}

/**
 * Persistent AI Brain trader profile stored in `settings.aiBrain` inside Google Drive (`journal.json`).
 * Synthesizes everything from Plan -> Thought -> Setup -> Trade -> Autopsy so the AI understands
 * the trader better every day and retains cumulative insights across devices and sessions.
 */
export interface AiBrainDailyRecord {
  date: string;
  trades: number;
  netPnl: number;
  dominantEmotion?: string;
  mainMistake?: string;
  planFollowedRate?: number | null;
  summary: string;
  updatedAt: number;
}

export interface AiBrainMemory {
  v: 1;
  updatedAt: number;
  totalTradesAnalyzed: number;
  reviewedTradesAnalyzed: number;
  plansAnalyzed: number;
  calibrationPct: number;
  tier: "Seed" | "Calibrating" | "Calibrated" | "High-Precision";
  /** Personal phrase/word -> mistake count matrix learned from the trader's own notes and autopsies. */
  learnedVocabulary: Record<string, Record<string, number>>;
  /** Emotional state -> outcomes and mistake frequencies. */
  emotionProfile: Record<string, { n: number; wins: number; netPnl: number; topMistakes: Record<string, number> }>;
  /** Setup name/id -> outcomes and mistake frequencies. */
  setupProfile: Record<string, { n: number; wins: number; netPnl: number; topMistakes: Record<string, number> }>;
  /** Plan-to-Autopsy alignment metrics. */
  planToAutopsy: {
    linkedCount: number;
    followedPlanCount: number;
    watchPreventedCount: number;
    watchRepeatedCount: number;
  };
  /** Rolling 60-day daily trader understanding log. */
  dailyUnderstandings: AiBrainDailyRecord[];
  /** Minato's learning layer: day briefs, commitments, held feelings, saved insights and the personal risk net. */
  minato?: import("./minato/brain-ml").MinatoBrain;
}

export interface PracticeProgress {
  xp: number;
  streak: number;
  lastMissionDate?: string;
  masteryByTag?: Record<string, number>;
  completedMissionDates?: string[];
  /** A single missed mission can be protected without resetting momentum. */
  freezeDays?: number;
  futureSelfPredictions?: { date: string; rule: string; createdAt: number; outcome?: "hit" | "miss" }[];
  /** Rules captured by Minato's first-session interview. These power Kunai
   * drills before a trader has enough journal evidence for trade replays. */
  seedLessons?: string[];
  /** Number of missions cleared without a miss; displayed as earned domino sets. */
  perfectSets?: number;
  /** Local accuracy history used to prioritize weak drills without inventing trade data. */
  modePerformance?: Record<string, { correct: number; attempts: number }>;
  /** Variants already shown to the trader. Kept small so practice history is
   * useful without becoming a second copy of the journal. */
  seenQuestions?: { factId: string; format: string; variant: number; date: string }[];
  /** Evidence-validated AI batches. The client may reuse these while offline. */
  questionBank?: { key: string; cards: unknown[]; createdAt: number }[];
  mathDuel?: { ratings?: Record<string, { level: 1 | 2 | 3 | 4; weakRounds: number }>; recentSignatures?: string[]; dailyAwards?: Record<string, number>; lastRunDate?: string };
  /** Per-day practice totals (YYYY-MM-DD). Powers the Home arcade card so it
   * always matches what the Practise page recorded. Trimmed to ~45 days. */
  dailyStats?: Record<string, { xp: number; correct: number; total: number }>;
  /** No-repeat ledger. `done` = hashes of questions answered correctly (never asked again);
   * `missed` = hashes of questions last answered wrong (allowed to come back until answered right). */
  ledger?: { done: string[]; missed: string[] };
  /** Spaced revision for questions about MISTAKE trades. Keyed by question hash (see ledger.fpKey).
   * A right answer on a blunder trade is not retired for good: it moves up a box and comes back on `due`.
   * `box` 0 = just missed (due now), 1–4 = growing gaps, 5 = mastered (retired). `trade` lets a deleted trade's entries be purged. */
  revision?: Record<string, { box: number; due: string; trade?: string }>;
  /** Auto-scaling arena ladder (Solo-Leveling style): one open-ended level per mode.
   * `fails` counts consecutive failed rounds (two in a row drops a level). */
  arena?: {
    levels?: Record<string, number>;
    fails?: Record<string, number>;
    best?: Record<string, number>;
    /** Best correct count in one round at the CURRENT level (resets when the level changes). Drives the progress meter. */
    levelBest?: Record<string, number>;
  };
}

export type MatrixScreenshotRole = "pre-entry" | "management" | "exit";
export type MatrixChartPrediction = "long" | "short" | "skip";

/** A study-mode prediction attached to a chart, never to the trade evidence. */
export interface MatrixPredictionRecord {
  imageId: string;
  prediction: MatrixChartPrediction;
  recordedAt: number;
}

export interface MatrixAttemptRecord {
  accuracy: number;
  completedOn: string;
  correct?: number;
  total?: number;
  durationSeconds?: number;
  questions?: MatrixAttemptQuestionResult[];
  /** The rule set used for this completed attempt. Older attempts are Classic. */
  mode?: "classic" | "time-attack" | "what-if" | "pro";
}

export interface MatrixAttemptQuestionResult {
  signature: string;
  type: string;
  prompt: string;
  answer: string | number | null;
  expected: string | number;
  correct: boolean;
  explanation: string;
}

/** Matrix-only learning metadata. Trade evidence itself remains on JournalEntry. */
export interface MatrixTradeState {
  bookmarked?: boolean;
  imageRoles?: Record<string, MatrixScreenshotRole>;
  /** Predictions made while studying pre-entry screenshots. */
  chartPredictions?: Record<string, MatrixPredictionRecord>;
  /** Asked-question signatures, used to keep Matrix retries fresh. */
  questionSignatures?: string[];
  attempts?: MatrixAttemptRecord[];
  stars?: 0 | 1 | 2 | 3;
  dueOn?: string;
}

export interface MatrixProgress {
  xp: number;
  tokens: number;
  /** Global Matrix history. Unlike per-trade state, this prevents retries on
   * other trades from reusing a question signature. */
  questionSignatures?: string[];
  topicMastery?: Record<string, { correct: number; total: number }>;
  takeaways?: Array<{ signature: string; text: string; createdAt: number }>;
  tradeStates?: Record<string, MatrixTradeState>;
}

/* ------------------------------------------------------------------ */
/*  Trading Lab — the trader's personal operating manual               */
/* ------------------------------------------------------------------ */

export type RuleKind = "risk" | "setup" | "behavior";

export interface RuleDef {
  /** Stable id, e.g. "risk.max-daily-loss". */
  id: string;
  kind: RuleKind;
  label: string;
  description: string;
  enabled: boolean;
  params: Record<string, number | string | string[]>;
}

export interface RuleSet {
  rules: RuleDef[];
}

export function defaultRuleSet(): RuleSet {
  return {
    rules: [
      {
        id: "risk.max-daily-loss",
        kind: "risk",
        label: "Maximum daily loss",
        description: "Stop trading for the day when the net loss reaches this amount.",
        enabled: true,
        params: { limit: 300 },
      },
      {
        id: "risk.max-trades-per-day",
        kind: "risk",
        label: "Maximum trades per day",
        description: "Overtrading is the most expensive habit there is. Cap the count.",
        enabled: true,
        params: { maxTrades: 5 },
      },
      {
        id: "risk.max-consecutive-losses",
        kind: "risk",
        label: "Consecutive-loss stop",
        description: "After this many losing days in a row, step away and review.",
        enabled: true,
        params: { max: 3 },
      },
      {
        id: "risk.min-rr",
        kind: "risk",
        label: "Minimum R:R",
        description: "Trades recorded below this R multiple break the plan (checked when R is tracked).",
        enabled: false,
        params: { min: 2 },
      },
      {
        id: "setup.allowed-instruments",
        kind: "setup",
        label: "Allowed instruments",
        description: "Only trade these symbols. Leave empty to allow anything.",
        enabled: false,
        params: { instruments: [] as string[] },
      },
      {
        id: "setup.allowed-setups",
        kind: "setup",
        label: "Allowed setups",
        description: "Only take setups from your playbook. Leave empty to allow anything.",
        enabled: false,
        params: { setups: [] as string[] },
      },
      {
        id: "behavior.trade-your-setup",
        kind: "behavior",
        label: "Trade your setup",
        description: "Broken when one of your reflections marks the setup as not followed.",
        enabled: true,
        params: {},
      },
      {
        id: "behavior.respect-risk-rules",
        kind: "behavior",
        label: "Respect your risk rules",
        description: "Broken when one of your reflections marks risk as not respected.",
        enabled: true,
        params: {},
      },
      {
        id: "behavior.name-your-setups",
        kind: "behavior",
        label: "Name every setup",
        description: "Every trade should carry a named setup — no anonymous trades.",
        enabled: false,
        params: {},
      },
    ],
  };
}

export const CURRENCIES = ["USD", "EUR", "GBP", "INR", "JPY"] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const CURRENCY_SYMBOLS: Record<CurrencyCode, string> = {
  USD: "$",
  EUR: "\u20AC",
  GBP: "\u00A3",
  INR: "\u20B9",
  JPY: "\u00A5",
};

export const MAX_IMAGES_PER_ENTRY = 10;
export const MAX_VIDEOS_PER_ENTRY = 2;

export function defaultSettings(): JournalSettings {
  return {
    traderName: "",
    startingEquity: 10000,
    targetEquity: 20000,
    maxDrawdown: 2000,
    currency: "USD",
    rules: defaultRuleSet(),
    playbook: [],
    aiPrefs: { includeNotes: true },
  };
}

/* ------------------------------------------------------------------ */
/*  Derived analytics                                                  */
/* ------------------------------------------------------------------ */

export interface DayResult {
  date: string;
  pnl: number;
  trades: number;
}

export interface EquityPoint {
  date: string;
  equity: number;
  pnl: number;
}

export interface JournalStats {
  tradeCount: number;
  tradingDays: number;
  totalPnl: number;

  winningDays: number;
  losingDays: number;
  breakEvenDays: number;
  winRate: number; // 0..1 across days with a non-zero result

  avgDayPnl: number;
  bestDay: DayResult | null;
  worstDay: DayResult | null;
  avgRR: number | null;
  rrCoverage: number; // fraction of entries with R:R recorded

  daily: DayResult[]; // ascending by date
  equityCurve: EquityPoint[];

  currentEquity: number;
  peakEquity: number;
  drawdown: number; // absolute currency from peak
  drawdownPct: number;
  drawdownBudgetUsed: number; // fraction of maxDrawdown consumed
  /** Current drawdown floor / cushion (equity − floor). Null without a challenge model or max drawdown. */
  drawdownFloor: number | null;
  drawdownCushion: number | null;

  remainingToTarget: number;
  targetProgress: number; // 0..1
}
