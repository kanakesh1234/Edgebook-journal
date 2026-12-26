/* ------------------------------------------------------------------ */
/*  Backtesting domain model — PHASE 1                                 */
/*                                                                      */
/*  Interfaces only. No engine, no data fetching, no persistence yet —  */
/*  those land in later phases. This file is the shared contract that  */
/*  the setup screen, and eventually the engine/chart/results screens, */
/*  all build against.                                                 */
/* ------------------------------------------------------------------ */

import type { AccountSessionClock, ConsistencyBasis, ConsistencyScope, CurrencyCode, TrailingBasis } from "../types";

/* --------------------------- Sessions & timezone --------------------------- */

/**
 * Built-in trading sessions. "custom" lets the user define their own
 * start/end window instead of a named session.
 *
 * All session math is IANA-timezone based (see sessions.ts) — never a
 * hard-coded UTC offset — so DST transitions resolve automatically.
 */
export type SessionId = "new-york" | "london" | "asia" | "custom";

export interface TradingSession {
  id: SessionId;
  label: string;
  /** IANA timezone the session's wall-clock hours are defined in. */
  timezone: string;
  /** Wall-clock start, "HH:mm", in `timezone`. Absent for "custom". */
  startTime?: string;
  /** Wall-clock end, "HH:mm", in `timezone`. Absent for "custom". */
  endTime?: string;
}

/* ------------------------------ Instruments ------------------------------ */

export type AssetClass = "futures" | "forex" | "crypto" | "stock";

/**
 * Contract economics. The engine (Phase 6/11) reads P&L math from here —
 * never hard-coded per-symbol in the UI or execution layer.
 */
export interface InstrumentSpec {
  symbol: string;
  name: string;
  exchange: string;
  assetClass: AssetClass;
  /** Minimum price increment, e.g. 0.25 for MNQ. */
  tickSize: number;
  /** Dollar value of one tick move, e.g. $0.50 for MNQ. */
  tickValue: number;
  /** Dollar value of one full point move (tickValue / tickSize * tickSize² shortcut: point value). */
  pointValue: number;
  currency: CurrencyCode;
  /** Round-turn commission per contract, in `currency`. */
  commissionPerContract: number;
  /** Exchange/regulatory fees per contract, in `currency`. */
  feesPerContract: number;
  /** IANA timezone the exchange's trading hours are quoted in. */
  timezone: string;
  /** Data-source symbol this maps to (e.g. LSE catalog symbol), resolved in Phase 2. */
  providerSymbol?: string;
}

/* ------------------------------ Account setup ------------------------------ */

export type AccountType = "personal" | "prop";

/** STATIC = measured from starting balance. TRAILING = high-water-mark walk. */
export type DrawdownMode = "static" | "trailing";

export interface ConsistencyRule {
  enabled: boolean;
  /** Maximum percentage of total profit that any single day can contribute. */
  maxDailyProfitPct: number;
}

export type PropStage = "evaluation" | "funded";

export interface PropPayoutPolicy {
  /** Trader profit share percentage (0-100), e.g. 90 for 90/10. */
  profitSplitPct: number;
  /** Optional tiered 100% split cap on initial net profits (e.g. Bulenox first $10,000), then reverts to profitSplitPct. */
  first100SplitCapUsd?: number | null;
  /** Optional cumulative profit threshold after which profit split steps up (e.g. TradeDay $4,000 -> 80%). */
  tieredSplitThresholdUsd?: number | null;
  /** Profit split % below `tieredSplitThresholdUsd` (e.g. TradeDay 50% below $4,000). */
  tieredSplitBelowPct?: number | null;
  /** Required profit buffer above starting balance before any withdrawal is eligible. 0 when none. */
  bufferUsd: number;
  /** Whether the buffer must stay untouched in the account after withdrawal (withdrawable = profit - bufferUsd). */
  keepBufferOnWithdrawal: boolean;
  /** Minimum gross payout request amount in USD. */
  minPayoutUsd: number;
  /** Optional maximum gross dollar cap per payout request. */
  maxPayoutUsd?: number | null;
  /** Optional maximum percentage of available/total cycle profit per request (e.g. 50 for 50%). */
  maxPayoutPctOfProfit?: number | null;
  /** Mandatory qualifying trading days in the current payout cycle. */
  minQualifyingDays: number;
  /** Minimum net profit required on a day for it to count as a qualifying day (0 = any traded/positive day >= 0; >0 = $X min). */
  minDayProfitUsd: number;
  /** Mandatory calendar days waiting period after first funded trade (or last payout) before withdrawing. */
  minCalendarDaysBetweenPayouts: number;
  /** Mandatory consistency limit % during funded/payout cycle since last payout (null if none). */
  payoutConsistencyPct?: number | null;
  /** Whether exact equality to payoutConsistencyPct counts as violation. */
  payoutConsistencyExactIsOver?: boolean;
  /** True if first payout locks trailing drawdown floor at startingBalance + lockLevelDeltaUsd. */
  payoutLocksFloor: boolean;
  /** Offset above startingBalance where floor locks on payout (e.g. 0 or 100). */
  lockLevelDeltaUsd: number;
  /** True when payouts reduce the drawdown tracking balance (standard unless firm uses static/other mechanics). */
  payoutsLowerDrawdownBalance?: boolean;
  /** Optional maximum simulated payouts before live account transition. */
  maxSimPayouts?: number | null;
  /** Optional inactivity limit in calendar days before the account is breached. */
  inactivityDays?: number | null;
  /** Official short summary note. */
  summary?: string;
}

export interface BacktestPayout {
  id: string;
  /** Replay clock epoch seconds when withdrawal was requested. */
  requestedAt: number;
  /** Wall-clock ms timestamp. */
  createdAt: number;
  grossAmount: number;
  profitSplitPct: number;
  netPayout: number;
  firmShare: number;
  balanceBefore: number;
  balanceAfter: number;
  drawdownFloorAfter: number | null;
  floorLockedAfter: boolean;
  cycleTradingDays: number;
  cycleProfitBefore: number;
}

export interface PersistedFundedState {
  promoted: boolean;
  promotedAt: number | null;
  /** Index into `trades` array where the funded stage begins (prior trades stay as evaluation history). */
  promotedTradeIndex: number;
  /** Preset ID of the chosen funded track if selected explicitly (e.g. XFA vs XFA Consistency). */
  fundedPresetId?: string | null;
  payouts: BacktestPayout[];
  /** Simulated payout requests (Requested -> Under review -> Approved -> Paid / Denied), persisted alongside the session in IndexedDB & Google Drive. */
  payoutRequests?: import("./payout-simulator/types").SessionPayoutRequest[];
}

export interface PropAccountRules {
  maxDrawdown: number;
  drawdownMode: DrawdownMode;
  dailyLossLimit: number | null;
  maxContracts: number | null;
  consistencyRule?: ConsistencyRule;
  /** Prop firm / preset metadata loaded from Trading Lab's canonical prop catalog. */
  presetId?: string | null;
  firmId?: string | null;
  firmName?: string | null;
  planName?: string | null;
  sizeLabel?: string | null;
  profitTarget?: number | null;
  trailingBasis?: TrailingBasis | null;
  lockLevelDelta?: number | null;
  payoutLocksFloor?: boolean;
  payoutsLowerDrawdownBalance?: boolean;
  dailyLossMode?: 'soft' | 'hard';
  dailyLossPctOfDayStart?: number | null;
  maxContractsRaw?: string | null;
  minTradingDays?: number | null;
  minDayProfit?: number | null;
  consistencyScope?: ConsistencyScope | null;
  consistencyBasis?: ConsistencyBasis | null;
  consistencyExactIsOver?: boolean;
  sessionClock?: AccountSessionClock;
  newsRestriction?: string | null;
  holdingRestriction?: string | null;
  inactivityDays?: number | null;
  payoutPolicy?: PropPayoutPolicy;
  rulesCustomized?: boolean;
}

/* -------------------------------- Timeframes -------------------------------- */

export const TIMEFRAMES = [
  "1s", "5s", "10s", "15s", "30s",
  "1m", "2m", "3m", "5m", "10m", "15m", "30m",
  "1h", "2h", "4h",
  "1D",
] as const;

export type Timeframe = (typeof TIMEFRAMES)[number];

export type DataResolution = 'tick' | '1s' | '5s' | '10s' | '15s' | '30s' | '1m' | '2m' | '3m' | '5m' | '10m' | '15m' | '30m' | '1h' | '2h' | '4h' | '1D';

/* -------------------------------- Backtest config -------------------------------- */

/**
 * A trade from the journal that this session replays. When present, the replay
 * executes the trader's real entry (price, SL, TP) and exit when the clock
 * reaches those bars, so the trade can be watched exactly as it happened.
 */
export interface ReplayTradeRef {
  entryId: string;
  side: 'buy' | 'sell';
  quantity: number;
  /** Epoch seconds (UTC) of the entry / exit minute. */
  entryUtc: number;
  exitUtc: number | null;
  /** The prices the trader actually got. Null → fall back to the bar's close. */
  entryPrice: number | null;
  exitPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /** Net P&L recorded in the journal, for comparison once the replay finishes. */
  journalPnl: number;
  /** Short human label, e.g. "NQ Long ×1". */
  label: string;
  entryClock: string; // "09:31" (NY)
  exitClock: string | null;
}

export interface DailyTimeWindow {
  presetId: string;
  /** Wall-clock 24h "HH:MM" in `timeZone`. Ignored when `fullDay` is true. */
  startTime: string;
  /** Wall-clock 24h "HH:MM" in `timeZone`. Ignored when `fullDay` is true. */
  endTime: string;
  /** IANA timezone identifier, e.g. "America/New_York". */
  timeZone: string;
  /** True when replaying the entire trading day without time filtering. */
  fullDay: boolean;
  /** Automatically close open positions when a daily window ends. Defaults to true. */
  flattenAtEnd: boolean;
  /** Optional preset display label (e.g. "NY killzone" or custom preset name). */
  label?: string;
}

/** What the setup screen collects before a backtest can start. */
export interface BacktestConfig {
  instrumentSymbol: string;
  sessionName: string;
  /** Optional strategy / playbook setup ID linked at replay creation. */
  strategyId?: string | null;
  /** Snapshot of the strategy name when the session was saved. */
  strategyName?: string | null;
  instruments: string[];
  /** Legacy Market session ID (optional; kept for backward-compat with old saved sessions). */
  sessionId?: SessionId;
  /** Only used when sessionId === "custom". Wall-clock "HH:mm" in `customTimezone`. */
  customSession?: { startTime: string; endTime: string; timezone: string };
  /** Customizable daily time window. Missing on legacy sessions -> treated as Full day. */
  dailyWindow?: DailyTimeWindow;
  accountType: AccountType;
  startingBalance: number;
  currency: CurrencyCode;
  propRules?: PropAccountRules;
  /** Backtest period — stored as UTC ISO instants, entered by the user in the instrument's timezone. */
  periodStartUtc: string;
  periodEndUtc: string;
  timeframe: Timeframe;
  /** Set when this session was opened from a journal trade ("Replay this trade"). */
  replayTrade?: ReplayTradeRef;
  /** True for any throw-away replay launched from the Journal (both trade and day modes). */
  journalReplay?: boolean;
  /** Set when this session was opened from Learn -> "Let's practice" guided replay. */
  practiceReplay?: import("@/lib/practice/replay-examples").PracticeReplaySpec;
  /** Optional user-overridden purchase cost (USD) for backtest ROI tracking. */
  purchaseCostUsd?: number | null;
  /** Optional user-overridden funded activation fee paid (USD). */
  activationFeeUsd?: number | null;
  /** Number of evaluation resets/retries paid for this run. */
  resetsCount?: number | null;
}

/* -------------------------------- Backtest state -------------------------------- */

export type BacktestStatus = "ready" | "running" | "paused" | "completed" | "terminated" | "breached" | "failed" | "passed";

export interface BacktestState {
  id: string;
  userId: string;
  config: BacktestConfig;
  /** Current position of the replay clock, UTC ISO instant. Null until started. */
  currentReplayTimeUtc: string | null;
  status: BacktestStatus;
  /** Populated only when status is "terminated" or "breached". */
  terminationReason?: string;
  createdAt: number;
  updatedAt: number;
}

/* -------------------------------- Orders & trades -------------------------------- */
/* Defined now so later phases (engine, results, CSV export) share one shape   */
/* from the start — not created/modified by Phase 1 itself.                    */

export type OrderSide = "buy" | "sell";
export type OrderType = "market" | "limit" | "stop" | "stop-limit";
export type OrderStatus = "pending" | "filled" | "cancelled" | "rejected";

export interface BacktestOrder {
  orderId: string;
  backtestId: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  submittedAt: string; // UTC ISO
  filledAt: string | null;
  requestedPrice: number | null; // limit/stop trigger price, null for market
  filledPrice: number | null;
  stopPrice: number | null;
  limitPrice: number | null;
  status: OrderStatus;
  commission: number;
  fees: number;
  slippage: number;
}

export interface BacktestTrade {
  tradeId: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryTime: string; // UTC ISO
  entryPrice: number;
  exitTime: string | null;
  exitPrice: number | null;
  entryType: OrderType;
  exitType: OrderType | null;
  stopLoss: number | null;
  takeProfit: number | null;
  grossPnl: number;
  commission: number;
  fees: number;
  slippage: number;
  netPnl: number;
  points: number;
  ticks: number;
  durationSeconds: number | null;
  balanceAfter: number;
  equityAfter: number;
  drawdownAfter: number;
  session: SessionId;
  timezone: string;
}

export interface BacktestSessionSummary {
  id: string;
  sessionName: string;
  strategyId?: string | null;
  strategyName?: string | null;
  firmId?: string | null;
  firmName?: string | null;
  planName?: string | null;
  sizeLabel?: string | null;
  failureReason?: string | null;
  challengeOutcome?: 'passed' | 'failed' | null;
  instruments: string[];
  dateRange: { start: string; end: string };
  sessionWindow: { startTime: string; endTime: string; timeZone?: string; fullDay?: boolean };
  windowLabel?: string | null;
  windowPresetId?: string | null;
  startingBalance: number;
  endingBalance: number;
  netPnl: number;
  winRate: number;
  totalTrades: number;
  profitFactor: number;
  maxDrawdown: number;
  maxDailyLoss: number;
  accountType: AccountType;
  status: BacktestStatus;
  stage?: PropStage;
  payoutCount?: number;
  totalWithdrawnNet?: number;
  timeframe: Timeframe;
  lastModified: number;
  createdAt: number;
}

export type ChartType = 'candlestick' | 'hollow-candles' | 'bar' | 'line' | 'area' | 'baseline';

export interface ChartColors {
  bullBody: string;
  bearBody: string;
  bullWick: string;
  bearWick: string;
  bullBorder: string;
  bearBorder: string;
  background: string;
  gridLines: string;
  crosshair: string;
  text: string;
}

export interface ChartSettings {
  chartType: ChartType;
  colors: ChartColors;
  showGrid: boolean;
  showVerticalGrid: boolean;
  showHorizontalGrid: boolean;
}

export const DEFAULT_CHART_COLORS_DARK: ChartColors = {
  bullBody: '#26a69a',
  bearBody: '#ef5350',
  bullWick: '#26a69a',
  bearWick: '#ef5350',
  bullBorder: '#26a69a',
  bearBorder: '#ef5350',
  background: '#131722',
  gridLines: '#1e222d',
  crosshair: '#758696',
  text: '#d1d4dc',
};

export const DEFAULT_CHART_COLORS_LIGHT: ChartColors = {
  bullBody: '#26a69a',
  bearBody: '#ef5350',
  bullWick: '#26a69a',
  bearWick: '#ef5350',
  bullBorder: '#26a69a',
  bearBorder: '#ef5350',
  background: '#ffffff',
  gridLines: '#e1e3eb',
  crosshair: '#9598a1',
  text: '#131722',
};

export type DrawingToolType =
  // original tools (persisted sessions may contain these)
  | 'horizontal-line' | 'trend-line' | 'ray' | 'rectangle' | 'price-range'
  // lines
  | 'info-line' | 'extended-line' | 'horizontal-ray' | 'vertical-line' | 'cross-line' | 'parallel-channel' | 'arrow'
  // fib / forecasting / measure
  | 'fib-retracement' | 'long-position' | 'short-position' | 'date-range' | 'date-price-range' | 'measure'
  // shapes & annotation
  | 'brush' | 'ellipse' | 'triangle' | 'text' | 'emoji';

export type DrawingLineStyle = 'solid' | 'dashed' | 'dotted';

export interface DrawingObject {
  id: string;
  type: DrawingToolType;
  /** Points are stored as { time: number (UTC epoch seconds), price: number } */
  points: Array<{ time: number; price: number }>;
  color: string;
  lineWidth: number;
  label?: string;
  /** Stroke style. Absent on older sessions → solid. */
  lineStyle?: DrawingLineStyle;
  /** 0..1 opacity of the filled area (shapes, ranges, positions). */
  fillOpacity?: number;
  /** Text for text drawings. */
  text?: string;
  fontSize?: number;
  /** Glyph for emoji drawings. */
  emoji?: string;
  locked?: boolean;
  hidden?: boolean;
  /** Removed automatically on the next click (Measure tool). */
  temp?: boolean;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  price: number;
  /** Direction the price has to cross: "up" = rises to price, "down" = falls to price. */
  direction: 'up' | 'down';
  triggered: boolean;
  triggeredAt?: number;
}
