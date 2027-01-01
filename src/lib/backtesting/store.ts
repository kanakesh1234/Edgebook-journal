'use client';

/* ------------------------------------------------------------------ */
/*  Backtesting Zustand store — PHASE 1                                */
/*                                                                      */
/*  Coordinates the entire backtesting session: clock, data loading,  */
/*  order execution, account tracking, and UI state. All components   */
/*  in the backtesting workspace derive their state from this store.  */
/* ------------------------------------------------------------------ */

/** Non-persisted flag so chart view/scale state is preserved across ArrowUp/ArrowDown symbol cycling. */
let _cycleSwitchPending: { paneId: string; symbol: string; at: number } | null = null;
export function consumeCycleSwitch(paneId: string, symbol: string): boolean {
  if (!_cycleSwitchPending) return false;
  const fresh = Date.now() - _cycleSwitchPending.at < 15000;
  if (!fresh) {
    _cycleSwitchPending = null;
    return false;
  }
  if (_cycleSwitchPending.paneId === paneId && _cycleSwitchPending.symbol === symbol) {
    _cycleSwitchPending = null;
    return true;
  }
  return false;
}

import { create } from 'zustand';
import type {
  BacktestConfig,
  BacktestPayout,
  BacktestStatus,
  ConsistencyRule,
  Timeframe,
  ChartSettings,
  ChartType,
  DrawingObject,
  DrawingToolType,
  BacktestSessionSummary,
  DailyTimeWindow,
  PersistedFundedState,
  PriceAlert,
} from './types';
import type { CandleData } from './data/types';
import { OrderEngine, type SimTrade, type SimOrder, type SimPosition } from './engine/order-engine';
import { AccountTracker, type AccountState, type AccountConfig } from './engine/account-tracker';
import { isSessionFailed } from './engine/breach';
import { presetById } from '../prop-presets';
import { buildFundedAccountRulesFromEval, resolveBasePayoutPolicy } from '../prop-payout-policies';
import type { OrderSide, OrderType } from './types';
import type { PlaybackSpeed } from './engine/clock';
import type { PersistedSession } from './persistence';
import { resolveInstrumentSpec } from './instruments';
import {
  CHART_LAYOUTS,
  createDefaultPanes,
  DEFAULT_PANE_SCALE,
  type ChartLayoutId,
  type ChartPaneConfig,
  type ChartScaleState,
} from './layouts';
import { timeframeToSeconds } from './engine/candle-aggregator';
import {
  utcToNyDateKey,
  utcToSessionDateKey,
  navigateToNextSession,
  navigateToPreviousSession,
  utcToNyTimeStr,
} from './engine/session-manager';
import { uid } from '../utils';
import { barCovers, timeframeSec } from './journal-replay';
import { clearAllLiveTicks, getLiveExecutionPrice, snapPriceToTick } from './live-tick';
import {
  contractMiniEquivalent,
  getQuantityRules,
  isCfdPropSession,
  isMicroFuturesSymbol,
  isVestMarketsPerpSession,
  resolveEffectiveMaxContracts,
  resolveSessionInstrumentSpec,
  sanitizeOrderQty,
} from './prop-challenge';
import {
  DEFAULT_KILL_ZONE,
  findNextKillZoneStartUtc,
  formatKillZoneDayLabel,
  getKillZoneColor,
  getKillZoneLabel,
  isUtcInKillZone,
  presetForKillZone,
  type KillZoneConfig,
} from './kill-zones';
import {
  DEFAULT_DAILY_WINDOW,
  countMissingTradingDaysBetween,
  findAdjacentWindowSessionStart,
  findFirstWindowBar,
  findNextWindowBar,
  findPrevWindowBar,
  formatTimeWindowCompact,
  formatWindowTransitionToast,
  isUtcInDailyWindow,
  resolveWindowFromConfig,
} from './time-window';

function resolveActiveReplayWindow(
  dailyWindow: DailyTimeWindow,
  killZone: KillZoneConfig,
): DailyTimeWindow | null {
  if (!dailyWindow.fullDay) return dailyWindow;
  if (killZone.id !== 'off') {
    return {
      presetId: killZone.id,
      startTime: killZone.startHHMM,
      endTime: killZone.endHHMM,
      timeZone: killZone.timeZone,
      fullDay: false,
      flattenAtEnd: false,
    };
  }
  return null;
}

function sessionDateKeyForConfig(
  epochSec: number,
  config?: Pick<BacktestConfig, 'propRules'> | null,
): string {
  if (!epochSec || epochSec <= 0) return '';
  return utcToSessionDateKey(epochSec, config?.propRules?.sessionClock ?? 'calendar');
}

function remainingOpenPnlAcrossEngines(): number {
  let total = 0;
  for (const eng of Object.values(engineRegistry.orderEngines)) {
    total += eng.openPnl;
  }
  return total;
}

function flattenOpenPositionsAtTime(
  instruments: string[],
  allCandles: Record<string, CandleData[]>,
  closeTime: number,
  config?: Pick<BacktestConfig, 'propRules'> | null,
) {
  const dateKey = sessionDateKeyForConfig(closeTime, config);
  for (const sym of instruments) {
    const engine = engineRegistry.orderEngines[sym];
    if (!engine || engine.openPositions.length === 0) continue;
    const spec = resolveInstrumentSpec(sym);
    const bar = candleAtTime(allCandles[sym], closeTime);
    const closePx =
      getLiveExecutionPrice(sym, closeTime, spec.tickSize) ?? bar?.close ?? null;
    for (const pos of [...engine.openPositions]) {
      const trade = engine.closePosition(pos.orderId, closePx ?? pos.entryPrice, closeTime);
      if (trade) {
        engineRegistry.accountTracker?.recordTrade(
          trade,
          dateKey || sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, config),
          remainingOpenPnlAcrossEngines(),
        );
      }
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Engine registry — lives outside Zustand state.                    */
/*                                                                      */
/*  OrderEngine/AccountTracker are stateful class instances, not       */
/*  plain data — they don't belong in a reactive store. The store      */
/*  keeps derived snapshots (accountState, closedTrades, ...) while    */
/*  this registry holds the actual simulation objects that produce     */
/*  those snapshots. One OrderEngine per instrument (contract specs    */
/*  differ), one shared AccountTracker for the whole session.          */
/* ------------------------------------------------------------------ */
/** Index of the last candle with time <= t, or -1 (O(log N) on sorted candles). */
function idxAtOrBefore(candles: CandleData[] | undefined, time: number): number {
  if (!candles || candles.length === 0) return -1;
  let lo = 0, hi = candles.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time <= time) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

/** First candle with time > t, or null (O(log N)). */
function firstCandleAfter(candles: CandleData[] | undefined, time: number): CandleData | null {
  if (!candles || candles.length === 0) return null;
  let lo = 0, hi = candles.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].time > time) { ans = mid; hi = mid - 1; } else lo = mid + 1;
  }
  return ans >= 0 ? candles[ans] : null;
}

/** Exact candle at `time`, or null (O(log N)). */
function candleAtTime(candles: CandleData[] | undefined, time: number): CandleData | null {
  const idx = idxAtOrBefore(candles, time);
  return idx >= 0 && candles![idx].time === time ? candles![idx] : null;
}

/** Close of the last bar at or before `time` (the price the Buy/Sell buttons show). */
function priceAt(candles: CandleData[] | undefined, time: number): number | null {
  const ans = idxAtOrBefore(candles, time);
  return ans >= 0 ? candles![ans].close : null;
}

/** Id of the position the journal-trade script opened (so it can close exactly that one). */
let scriptPositionId: string | null = null;

/**
 * On resume: open positions aren't persisted, so a trade whose entry the clock
 * has already passed can't be re-created — leave the user in free practice.
 */
function resumeTradeScript(
  config: BacktestConfig, tradeCount: number, clock: number, tf: string,
): 'off' | 'pending' | 'done' {
  const t = config.replayTrade;
  if (!t) return 'off';
  if (tradeCount > 0) return 'done';
  if (clock > 0 && clock + timeframeSec(tf) > t.entryUtc) return 'done';
  return 'pending';
}

const engineRegistry: {
  orderEngines: Record<string, OrderEngine>;
  accountTracker: AccountTracker | null;
} = {
  orderEngines: {},
  accountTracker: null,
};

function buildAccountConfig(config: BacktestConfig, fundedContinuation = false): AccountConfig {
  const pr = config.propRules;
  const preset = presetById(pr?.presetId);
  const isFunded =
    config.accountType === 'prop' &&
    (fundedContinuation ||
      preset?.accountKind === 'funded' ||
      Boolean(pr?.payoutPolicy));

  const payoutPolicy =
    config.accountType === 'prop' && pr
      ? pr.payoutPolicy ??
        (isFunded
          ? resolveBasePayoutPolicy({
              presetId: pr.presetId,
              firmId: pr.firmId,
              planName: pr.planName,
              startingBalance: config.startingBalance,
              maxDrawdown: pr.maxDrawdown,
              lockLevelDelta: pr.lockLevelDelta,
              payoutLocksFloor: pr.payoutLocksFloor,
              payoutsLowerDrawdownBalance: pr.payoutsLowerDrawdownBalance,
              minTradingDays: pr.minTradingDays,
              minDayProfit: pr.minDayProfit,
              consistencyLimitPct: pr.consistencyRule?.enabled ? pr.consistencyRule.maxDailyProfitPct : null,
              consistencyScope: pr.consistencyScope,
              consistencyExactIsOver: pr.consistencyExactIsOver,
            })
          : null)
      : null;

  return {
    startingBalance: config.startingBalance,
    accountType: config.accountType,
    maxDrawdown: pr?.maxDrawdown ?? null,
    drawdownMode: pr?.drawdownMode ?? 'static',
    trailingBasis: pr?.trailingBasis ?? null,
    lockLevelDelta: pr?.lockLevelDelta ?? null,
    payoutLocksFloor: pr?.payoutLocksFloor ?? payoutPolicy?.payoutLocksFloor ?? false,
    payoutsLowerDrawdownBalance:
      pr?.payoutsLowerDrawdownBalance ?? payoutPolicy?.payoutsLowerDrawdownBalance ?? true,
    dailyLossLimit: pr?.dailyLossLimit ?? null,
    dailyLossMode: pr?.dailyLossMode ?? 'soft',
    profitTarget: isFunded ? null : (pr?.profitTarget ?? null),
    minTradingDays: pr?.minTradingDays ?? null,
    consistencyRule: pr?.consistencyRule ?? null,
    consistencyScope: pr?.consistencyScope ?? null,
    consistencyBasis: pr?.consistencyBasis ?? null,
    consistencyExactIsOver: pr?.consistencyExactIsOver,
    sessionClock: pr?.sessionClock,
    inactivityDays: pr?.inactivityDays ?? payoutPolicy?.inactivityDays ?? null,
    stage: isFunded ? 'funded' : 'evaluation',
    payoutPolicy,
    fundedContinuation: isFunded,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Backwards-compatible recovery for sessions previously affected by the
 * `syncEngineState()` bug where `trades` was wiped to `[]` while `accountState`
 * still held real balance / net P&L / trade counts. Re-synthesizes fallback
 * summary trades matching exact balance, win/loss count, largest win/loss,
 * and trading days so AccountTracker and OrderEngine stay healed on re-save.
 */
function synthesizeLegacyRecoveredTrades(
  saved: AccountState,
  symbol: string,
  anchorTimeSec: number,
): SimTrade[] {
  const count = Math.max(0, Math.floor(saved.totalTrades || 0));
  if (count <= 0) return [];

  const realizedPnl = round2(saved.balance - saved.startingBalance);
  const spec = resolveInstrumentSpec(symbol);
  const pointValue = spec.pointValue || 1;
  const tickSize = spec.tickSize || 0.25;
  const baseTime = anchorTimeSec > 0 ? anchorTimeSec : Math.floor(Date.now() / 1000);

  let wins = Math.max(0, Math.min(count, Math.floor(saved.winCount || 0)));
  let losses = Math.max(0, Math.min(count - wins, Math.floor(saved.lossCount || 0)));
  if (wins + losses < count) {
    if (realizedPnl > 0) wins += count - wins - losses;
    else losses += count - wins - losses;
  }

  const pnls: number[] = [];
  if (count === 1) {
    pnls.push(realizedPnl);
  } else if (wins > 0 && losses === 0) {
    const lw = saved.largestWin > 0 && saved.largestWin < realizedPnl ? round2(saved.largestWin) : null;
    if (lw != null && wins > 1) {
      pnls.push(lw);
      const rem = round2(realizedPnl - lw);
      const each = round2(rem / (wins - 1));
      for (let i = 1; i < wins; i++) pnls.push(each);
    } else {
      const each = round2(realizedPnl / wins);
      for (let i = 0; i < wins; i++) pnls.push(each);
    }
  } else if (losses > 0 && wins === 0) {
    const ll = saved.largestLoss < 0 && saved.largestLoss > realizedPnl ? round2(saved.largestLoss) : null;
    if (ll != null && losses > 1) {
      pnls.push(ll);
      const rem = round2(realizedPnl - ll);
      const each = round2(rem / (losses - 1));
      for (let i = 1; i < losses; i++) pnls.push(each);
    } else {
      const each = round2(realizedPnl / losses);
      for (let i = 0; i < losses; i++) pnls.push(each);
    }
  } else {
    const minWinSum = Math.max(saved.largestWin > 0 ? saved.largestWin : 0, wins);
    const maxLossSum = Math.min(saved.largestLoss < 0 ? saved.largestLoss : 0, -losses);
    let winSum: number;
    let lossSum: number;
    if (minWinSum + maxLossSum <= realizedPnl) {
      lossSum = round2(maxLossSum);
      winSum = round2(realizedPnl - lossSum);
    } else {
      winSum = round2(minWinSum);
      lossSum = round2(realizedPnl - winSum);
    }
    if (wins === 1) {
      pnls.push(winSum);
    } else {
      const lw = saved.largestWin > 0 && saved.largestWin < winSum ? round2(saved.largestWin) : round2(winSum / wins);
      pnls.push(lw);
      const rem = round2(winSum - lw);
      const each = round2(rem / (wins - 1));
      for (let i = 1; i < wins; i++) pnls.push(each);
    }
    if (losses === 1) {
      pnls.push(lossSum);
    } else {
      const ll = saved.largestLoss < 0 && saved.largestLoss > lossSum ? round2(saved.largestLoss) : round2(lossSum / losses);
      pnls.push(ll);
      const rem = round2(lossSum - ll);
      const each = round2(rem / (losses - 1));
      for (let i = 1; i < losses; i++) pnls.push(each);
    }
  }

  const currentSum = round2(pnls.reduce((s, v) => s + v, 0));
  const diff = round2(realizedPnl - currentSum);
  if (Math.abs(diff) > 0 && pnls.length > 0) {
    pnls[pnls.length - 1] = round2(pnls[pnls.length - 1] + diff);
  }

  const days = Math.max(1, Math.min(count, Math.floor(saved.tradingDays || 1)));
  return pnls.map((netPnl, idx) => {
    const dayOffset = days - 1 - (idx % days);
    const exitTime = baseTime - dayOffset * 86400 - (count - 1 - idx) * 60;
    const points = netPnl / pointValue;
    const ticks = Math.round(points / tickSize);
    return {
      id: `recovered-${idx + 1}-${baseTime}`,
      orderId: `recovered-ord-${idx + 1}`,
      symbol,
      side: netPnl >= 0 ? 'buy' : 'sell',
      quantity: 1,
      entryPrice: 0,
      entryTime: exitTime - 60,
      exitPrice: 0,
      exitTime,
      stopLoss: null,
      takeProfit: null,
      grossPnl: netPnl,
      commission: 0,
      fees: 0,
      netPnl,
      ticks,
      points,
      durationSeconds: 60,
      mae: Math.min(0, netPnl),
      mfe: Math.max(0, netPnl),
    };
  });
}

function createEnginesForInstruments(instruments: string[], config: BacktestConfig, fundedContinuation = false): void {
  engineRegistry.orderEngines = {};
  for (const symbol of instruments) {
    engineRegistry.orderEngines[symbol] = new OrderEngine(resolveSessionInstrumentSpec(symbol, config));
  }
  engineRegistry.accountTracker = new AccountTracker(buildAccountConfig(config, fundedContinuation));
}

export interface BacktestStoreState {
  /* --- Session --- */
  sessionId: string | null;
  config: BacktestConfig | null;
  status: BacktestStatus;

  /* --- Clock --- */
  currentTime: number; // UTC epoch seconds
  /** Furthest candle timestamp revealed in this session (prevents hindsight trading on rewind). */
  maxSeenTime: number;
  /** Number of blocked order attempts while rewound behind maxSeenTime. */
  rewindBlockedAttempts: number;
  playing: boolean;
  speed: PlaybackSpeed;
  clockProgress: number; // 0..1

  /* --- Data --- */
  /** Candle data per instrument, keyed by symbol. Only candles up to currentTime are "visible". */
  candleData: Record<string, CandleData[]>;
  /** All loaded candles (including future — hidden from chart). */
  allCandles: Record<string, CandleData[]>;
  /** Current data resolution (what we actually received). */
  dataResolution: string;
  dataLoading: boolean;
  dataError: string | null;
  /** Non-blocking notice (partial data, one symbol missing). */
  dataWarning: string | null;

  /* --- Instruments --- */
  instruments: string[];
  activeInstrument: string;

  /* --- Trading --- */
  pendingOrders: SimOrder[];
  openPositions: SimPosition[];
  closedTrades: SimTrade[];

  /* --- Account --- */
  accountState: AccountState | null;

  /* --- Chart --- */
  chartSettings: ChartSettings;
  timeframe: Timeframe;
  chartType: ChartType;

  /* --- Multi-chart panes --- */
  layout: ChartLayoutId;
  activePaneId: string;
  expandedPaneId: string | null;
  panes: ChartPaneConfig[];
  /** Hourly left-hand context bars per symbol (always strictly < replay start hour). */
  hourlyHistoryCandles: Record<string, CandleData[]>;
  /** Daily left-hand context bars per symbol (always strictly < replay start day). */
  dailyHistoryCandles: Record<string, CandleData[]>;
  /** Progressive backward history fetch flags keyed by `${symbol}:${tier}`. */
  historyLoadingMore: Record<string, boolean>;
  /** True once the data source returns no older bars for `${symbol}:${tier}`. */
  historyExhausted: Record<string, boolean>;
  /** Sub-minute candle cache keyed by `${symbol}:${tf}` when a pane selects < 1m. */
  subCandles: Record<string, CandleData[]>;
  /** Status of on-demand 1-second intrabar fetches keyed by `${symbol}:${utcDay}`. */
  intrabar1sStatus: Record<string, 'loading' | 'ready' | 'unavailable'>;
  /** True while lazily loading a symbol added via pane picker or ArrowUp/Down. */
  symbolLoading: Record<string, boolean>;

  /* --- Drawings --- */
  drawings: Record<string, DrawingObject[]>; // per instrument
  activeDrawingTool: ActiveTool;
  selectedDrawingId: string | null;
  drawingsLocked: boolean;
  drawingsHidden: boolean;
  magnetMode: 'off' | 'weak' | 'strong';
  stayInDrawing: boolean;
  activeEmoji: string;
  /** Last style used per tool — new drawings start with it (TradingView does the same). */
  toolStyles: Partial<Record<DrawingToolType, Partial<DrawingObject>>>;
  /** Undo/redo stacks of drawing snapshots, per instrument. */
  drawHistory: { past: Record<string, DrawingObject[][]>; future: Record<string, DrawingObject[][]> };

  /* --- Chart extras --- */
  orderQty: number;
  alerts: PriceAlert[];
  alertNotice: { id: string; text: string } | null;
  /** Journal-trade replay progress: off (none / disabled) → pending → open → done. */
  tradeScript: 'off' | 'pending' | 'open' | 'done';
  scale: { mode: 'normal' | 'log' | 'percent'; auto: boolean; invert: boolean };
  /** Bars before the replay window, shown so there is context to the left (never traded). */
  historyCandles: Record<string, CandleData[]>;
  /** Replay "Jump to" is waiting for a bar click. */
  selectingBar: boolean;
  tradePanelOpen: boolean;
  /** Active Kill Zone filter for replay (auto-advances across days/weekends/holidays). */
  killZone: KillZoneConfig;
  /** Session-level configurable daily replay time window. */
  dailyWindow: DailyTimeWindow;
  skippedWindowNoticeShown: boolean;
  /** Subtle transient pill shown when Kill Zone or Daily Window auto-jumps to the next trading day. */
  killZoneTransition: { id: string; label: string; zoneName: string; color: string } | null;

  /* --- Results --- */
  showResults: boolean;
  fundedContinuation: boolean;
  fundedStage: PersistedFundedState | null;
  orderViolation: { id: string; message: string } | null;

  /* --- Session list --- */
  sessions: BacktestSessionSummary[];
  sessionsLoading: boolean;

  /* --- Actions --- */
  /** Initialize a new backtest session. */
  initSession: (config: BacktestConfig) => void;
  /** Load a saved session. */
  loadSession: (sessionId: string) => Promise<void>;
  /** Save current session state. */
  saveSession: () => Promise<void>;
  /** Load session list for the landing page. */
  loadSessionList: () => Promise<void>;
  /** Delete a session. */
  deleteSession: (id: string) => Promise<void>;
  /** Bulk delete multiple sessions. */
  deleteSessions: (ids: string[]) => Promise<void>;

  /** Set candle data for an instrument. */
  setCandleData: (symbol: string, candles: CandleData[]) => void;
  /** Update visible candles based on current time. */
  updateVisibleCandles: () => void;

  /** Switch active instrument. */
  switchInstrument: (symbol: string) => void;
  /** Switch to next instrument in watchlist (wrap-around). */
  nextInstrument: () => void;
  /** Switch to previous instrument in watchlist (wrap-around). */
  prevInstrument: () => void;
  /** Cycle active pane symbol through the futures watchlist. */
  cyclePaneSymbol: (dir: 1 | -1) => void;
  /** Switch multi-chart pane layout. */
  setLayout: (layout: ChartLayoutId) => void;
  /** Focus a pane so toolbars, hotkeys, and scale controls target it. */
  setActivePane: (paneId: string) => void;
  /** Temporarily expand one pane in multi-chart mode to full workspace. */
  expandPane: (paneId: string) => void;
  /** Restore the multi-chart layout from expanded view. */
  restoreLayout: () => void;
  /** Toggle expand/restore for one pane when a multi-chart layout is active. */
  toggleExpandPane: (paneId: string) => void;
  /** Patch a pane's symbol/timeframe/chartType/scale. */
  updatePane: (paneId: string, patch: Partial<ChartPaneConfig>) => void;
  /** Ensure base 1m data, order engine, and context history exist for `symbol`. */
  ensureSymbolLoaded: (symbol: string) => Promise<void>;
  /** Lazy-load sub-minute candles (< 1m) for a pane when selected. */
  ensureSubCandles: (symbol: string, tf: Timeframe) => Promise<void>;
  /** Lazy-load real 1-second candles for the UTC day around `atTimeSec` for live candle formation. */
  ensureIntrabar1s: (symbol: string, atTimeSec: number) => Promise<void>;

  /** Clock controls. */
  setPlaying: (playing: boolean) => void;
  setSpeed: (speed: PlaybackSpeed) => void;
  setCurrentTime: (time: number) => void;
  advanceClock: () => void;
  stepBack: () => void;
  /** Jump back to the furthest seen candle so honest live trading resumes. */
  jumpToLiveCandle: () => void;

  /** Set timeframe (with re-aggregation from base data). */
  setTimeframe: (tf: Timeframe) => void;
  /** Change timeframe mid-session (re-fetches if needed). */
  changeTimeframe: (tf: Timeframe) => void;
  /** Set chart type. */
  setChartType: (ct: ChartType) => void;

  /** Trading. */
  addTrade: (trade: SimTrade) => void;
  setAccountState: (state: AccountState) => void;
  setPendingOrders: (orders: SimOrder[]) => void;
  setOpenPositions: (positions: SimPosition[]) => void;
  /** Submit a market/limit/stop order against the given symbol's engine (defaults to the active instrument). */
  placeOrder: (
    side: OrderSide,
    quantity: number,
    opts?: { symbol?: string; type?: OrderType; price?: number; stopLoss?: number; takeProfit?: number },
  ) => void;
  /**
   * Close at the current candle's close. With `orderId`: just that position.
   * Without: every open position of the symbol (flatten).
   */
  closePositionForSymbol: (symbol?: string, orderId?: string) => void;
  /** Cancel a pending order. */
  cancelPendingOrder: (symbol: string, orderId: string) => void;
  /** Drag-to-modify an open position's stop loss / take profit. */
  updatePositionRisk: (
    symbol: string,
    positionOrderId: string,
    updates: { stopLoss?: number | null; takeProfit?: number | null },
  ) => void;
  /** Drag-to-modify a pending order's trigger price and/or SL/TP. */
  updatePendingOrder: (
    symbol: string,
    orderId: string,
    updates: { price?: number; stopLoss?: number | null; takeProfit?: number | null },
  ) => void;
  /** Re-sync store's trading/account snapshots from the engine registry. */
  syncEngineState: (opts?: { breachPrice?: number | null; skipAutoSave?: boolean }) => void;
  /** Run the shared equity breach check on a live forming tick; returns true if breached. */
  checkLiveTickBreach: (symbol: string, price: number, barTime: number) => boolean;

  /** Drawings. */
  addDrawing: (symbol: string, drawing: DrawingObject) => void;
  removeDrawing: (symbol: string, drawingId: string) => void;
  setActiveDrawingTool: (tool: ActiveTool) => void;
  clearDrawings: (symbol: string) => void;
  selectDrawing: (id: string | null) => void;
  /** Patch a drawing. `record` pushes an undo snapshot first (false while dragging). */
  updateDrawing: (symbol: string, id: string, patch: Partial<DrawingObject>, record?: boolean) => void;
  /** Push one undo snapshot (call once at the start of a drag). */
  beginDrawingEdit: (symbol: string) => void;
  cloneDrawing: (symbol: string, id: string) => string | null;
  removeTempDrawings: (symbol: string) => void;
  undoDrawing: (symbol: string) => void;
  redoDrawing: (symbol: string) => void;
  setToolStyle: (tool: DrawingToolType, patch: Partial<DrawingObject>) => void;
  setDrawingsLocked: (v: boolean) => void;
  setDrawingsHidden: (v: boolean) => void;
  setMagnetMode: (m: 'off' | 'weak' | 'strong') => void;
  setStayInDrawing: (v: boolean) => void;
  setActiveEmoji: (e: string) => void;

  /** Chart extras. */
  setOrderQty: (q: number) => void;
  addAlert: (symbol: string, price: number, direction: 'up' | 'down') => void;
  removeAlert: (id: string) => void;
  clearAlertNotice: () => void;
  /** Turn the journal-trade script on (auto-play my trade) or off (trade it myself). Only before the entry fires. */
  setTradeScript: (enabled: boolean) => void;
  setScale: (patch: Partial<{ mode: 'normal' | 'log' | 'percent'; auto: boolean; invert: boolean }>) => void;
  setSelectingBar: (v: boolean) => void;
  setTradePanelOpen: (v: boolean) => void;
  setKillZone: (patch: Partial<KillZoneConfig>) => void;
  clearKillZoneTransition: () => void;
  /** Fast-forward the replay (through the order engine, bar by bar) to a bar time. Forward only. */
  advanceTo: (time: number) => void;
  /** Fetch bars before the replay window for left-hand context. Never throws. */
  loadHistory: (onlySymbols?: string[]) => Promise<void>;
  /** Progressively fetch older historical bars before the earliest loaded bar. Never throws. */
  loadMoreHistory: (symbol: string, timeframe: Timeframe) => Promise<void>;

  /** Session navigation. */
  navigateNextDay: () => Promise<void>;
  navigatePrevDay: () => Promise<void>;
  endSession: () => void;
  setShowResults: (show: boolean) => void;
  continueFundedSimulation: () => void;
  promoteToFunded: (fundedPresetId?: string | null) => Promise<void>;
  requestPayout: (grossAmount: number) => Promise<{ ok: true; payout: BacktestPayout } | { ok: false; error: string }>;
  syncPayoutRequests: (requests: import('./payout-simulator/types').SessionPayoutRequest[]) => Promise<void>;
  updateConsistencyRule: (rule: ConsistencyRule | null) => Promise<void>;
  restartSession: () => void;
  clearOrderViolation: () => void;

  /** Session status. */
  setStatus: (status: BacktestStatus) => void;
  setDataLoading: (loading: boolean) => void;
  setDataError: (error: string | null) => void;
  setDataWarning: (warning: string | null) => void;

  /** Reset everything. */
  reset: () => void;
}

/** Everything the left toolbar can arm: a drawing, a cursor flavour, the eraser or box-zoom. */
export type ActiveTool = DrawingToolType | 'cursor' | 'crosshair' | 'dot' | 'pointer' | 'eraser' | 'zoom' | null;

const HISTORY_CAP = 60;
const TRADE_PANEL_STORAGE_PREFIX = 'edgebook.backtesting.tradePanelOpen.';

function readSessionTradePanelOpen(sessionId: string | null): boolean {
  if (!sessionId || typeof window === 'undefined') return false;
  try {
    return window.sessionStorage.getItem(TRADE_PANEL_STORAGE_PREFIX + sessionId) === '1';
  } catch {
    return false;
  }
}

function writeSessionTradePanelOpen(sessionId: string | null, open: boolean): void {
  if (!sessionId || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(TRADE_PANEL_STORAGE_PREFIX + sessionId, open ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

/** How far back (calendar days) initial left-hand context reaches, by timeframe. */
function lookbackDays(tf: string): number {
  const m = /^(\d+)(s|m|h|d|w)$/i.exec(tf.trim());
  if (!m) return 5;
  const n = Number(m[1]);
  const unit = m[2].toLowerCase();
  const secs = unit === 's' ? n : unit === 'm' ? n * 60 : unit === 'h' ? n * 3600 : unit === 'd' ? n * 86400 : n * 604800;
  if (secs <= 60) return 5;
  if (secs <= 300) return 7;
  if (secs <= 900) return 14;
  if (secs <= 3600) return 180;
  if (secs <= 14400) return 365;
  return 3650;
}

/** Merge two candle arrays chronologically without duplicate timestamps (newer wins on collision). */
function mergeCandlesUnique(older: readonly CandleData[], newer: readonly CandleData[]): CandleData[] {
  const map = new Map<number, CandleData>();
  for (const c of older) map.set(c.time, c);
  for (const c of newer) map.set(c.time, c);
  return Array.from(map.values()).sort((a, b) => a.time - b.time);
}

const DEFAULT_CHART_SETTINGS: ChartSettings = {
  chartType: 'candlestick',
  colors: {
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
  },
  showGrid: true,
  showVerticalGrid: true,
  showHorizontalGrid: true,
};

const INITIAL_ACCOUNT_STATE: AccountState = {
  startingBalance: 0,
  balance: 0,
  equity: 0,
  openPnl: 0,
  dailyPnl: 0,
  netPnl: 0,
  totalTrades: 0,
  winCount: 0,
  lossCount: 0,
  winRate: 0,
  profitFactor: 0,
  maxDrawdown: 0,
  currentDrawdown: 0,
  largestWin: 0,
  largestLoss: 0,
  peakEquity: 0,
  stage: 'evaluation',
  payouts: [],
  totalWithdrawnGross: 0,
  totalWithdrawnNet: 0,
  totalFirmSplitPaid: 0,
  payoutEligibility: null,
  drawdownThreshold: null,
  drawdownRemaining: null,
  floorLocked: false,
  dailyLossRemaining: null,
  dailyLossMode: 'soft',
  dailyLossPaused: false,
  dailyLossPausedDate: null,
  consistencyPct: null,
  consistencyWarning: null,
  consistencyViolated: false,
  consistencyMoreProfitNeeded: null,
  tradingDays: 0,
  targetProgressPct: null,
  breached: false,
  breachInfo: null,
  passed: false,
  passInfo: null,
};

type SetFn = (partial: Partial<BacktestStoreState> | ((s: BacktestStoreState) => Partial<BacktestStoreState>)) => void;

/** Snapshot one instrument's drawings onto its undo stack (and drop its redo stack). */
function pushDrawHistory(set: SetFn, get: () => BacktestStoreState, symbol: string) {
  const snap = get().drawings[symbol] || [];
  set(s => ({
    drawHistory: {
      past: { ...s.drawHistory.past, [symbol]: [...(s.drawHistory.past[symbol] || []), snap].slice(-HISTORY_CAP) },
      future: { ...s.drawHistory.future, [symbol]: [] },
    },
  }));
}

export const useBacktest = create<BacktestStoreState>((set, get) => ({
  // Session
  sessionId: null,
  config: null,
  status: 'ready',

  // Clock
  currentTime: 0,
  maxSeenTime: 0,
  rewindBlockedAttempts: 0,
  playing: false,
  speed: 1,
  clockProgress: 0,

  // Data
  candleData: {},
  allCandles: {},
  dataResolution: '1m',
  dataLoading: false,
  dataError: null,
  dataWarning: null,

  // Instruments
  instruments: [],
  activeInstrument: '',

  // Trading
  pendingOrders: [],
  openPositions: [],
  closedTrades: [],

  // Account
  accountState: null,

  // Chart
  chartSettings: DEFAULT_CHART_SETTINGS,
  timeframe: '1m',
  chartType: 'candlestick',

  // Multi-chart panes
  layout: '1',
  activePaneId: 'pane-1',
  expandedPaneId: null,
  panes: [{ id: 'pane-1', symbol: '', timeframe: '1m', chartType: 'candlestick', scale: { ...DEFAULT_PANE_SCALE } }],
  hourlyHistoryCandles: {},
  dailyHistoryCandles: {},
  historyLoadingMore: {},
  historyExhausted: {},
  subCandles: {},
  intrabar1sStatus: {},
  symbolLoading: {},

  // Drawings
  drawings: {},
  activeDrawingTool: 'cursor',
  selectedDrawingId: null,
  drawingsLocked: false,
  drawingsHidden: false,
  magnetMode: 'off',
  stayInDrawing: false,
  activeEmoji: '⭐',
  toolStyles: {},
  drawHistory: { past: {}, future: {} },

  // Chart extras
  orderQty: 1,
  alerts: [],
  alertNotice: null,
  tradeScript: 'off',
  scale: { mode: 'normal', auto: true, invert: false },
  historyCandles: {},
  selectingBar: false,
  tradePanelOpen: false,
  killZone: { ...DEFAULT_KILL_ZONE },
  dailyWindow: { ...DEFAULT_DAILY_WINDOW },
  skippedWindowNoticeShown: false,
  killZoneTransition: null,

  // Results & Challenge outcome
  showResults: false,
  fundedContinuation: false,
  fundedStage: null,
  orderViolation: null,

  // Sessions
  sessions: [],
  sessionsLoading: false,

  // --- Actions ---

  initSession: (config) => {
    const instruments = config.instruments?.length ? config.instruments : [config.instrumentSymbol];
    const preset = presetById(config.propRules?.presetId);
    const startsFunded =
      config.accountType === 'prop' &&
      (preset?.accountKind === 'funded' || Boolean(config.propRules?.payoutPolicy));
    const initialFundedStage: PersistedFundedState | null = startsFunded
      ? {
          promoted: true,
          promotedAt: null,
          promotedTradeIndex: 0,
          fundedPresetId: config.propRules?.presetId ?? null,
          payouts: [],
        }
      : null;
    createEnginesForInstruments(instruments, config, startsFunded);
    scriptPositionId = null;
    set({
      sessionId: uid('bt'),
      config,
      status: 'ready',
      instruments,
      activeInstrument: instruments[0],
      timeframe: config.timeframe,
      chartType: 'candlestick',
      scale: { ...DEFAULT_PANE_SCALE },
      layout: '1',
      activePaneId: 'pane-1',
      expandedPaneId: null,
      panes: [{
        id: 'pane-1',
        symbol: instruments[0],
        timeframe: config.timeframe,
        chartType: 'candlestick',
        scale: { ...DEFAULT_PANE_SCALE },
      }],
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      historyLoadingMore: {},
      historyExhausted: {},
      subCandles: {},
      intrabar1sStatus: {},
      symbolLoading: {},
      currentTime: 0,
      maxSeenTime: 0,
      rewindBlockedAttempts: 0,
      playing: false,
      speed: 1,
      clockProgress: 0,
      candleData: {},
      allCandles: {},
      dataLoading: false,
      dataError: null,
      dataWarning: null,
      pendingOrders: [],
      openPositions: [],
      closedTrades: [],
      fundedContinuation: startsFunded,
      fundedStage: initialFundedStage,
      orderViolation: null,
      drawings: Object.fromEntries(instruments.map(s => [s, []])),
      selectedDrawingId: null,
      drawHistory: { past: {}, future: {} },
      alerts: [],
      alertNotice: null,
      tradeScript: config.replayTrade ? 'pending' : 'off',
      tradePanelOpen: false,
      historyCandles: {},
      dailyWindow: resolveWindowFromConfig(config),
      skippedWindowNoticeShown: false,
      killZoneTransition: null,
      accountState: engineRegistry.accountTracker?.state ?? {
        ...INITIAL_ACCOUNT_STATE,
        startingBalance: config.startingBalance,
        balance: config.startingBalance,
        equity: config.startingBalance,
        peakEquity: config.startingBalance,
      },
    });
  },

  loadSession: async (sessionId) => {
    const [{ loadBacktestSession }, { loadSessionRequests }, { advanceAllRequestsByTimestamp }] = await Promise.all([
      import('./persistence'),
      import('./payout-simulator/storage'),
      import('./payout-simulator/lifecycle'),
    ]);
    const session = await loadBacktestSession(sessionId);
    if (!session) return;
    const baseInstruments = session.config.instruments?.length
      ? session.config.instruments
      : [session.config.instrumentSymbol];
    const fallbackTf = (session.timeframe || session.config.timeframe) as Timeframe;
    const fallbackChartType = session.chartSettings?.chartType || 'candlestick';
    const restoredPanes: ChartPaneConfig[] = session.panes?.length
      ? session.panes.map((p, idx) => ({
          id: p.id || `pane-${idx + 1}`,
          symbol: p.symbol || session.activeInstrument || baseInstruments[0],
          timeframe: (p.timeframe || fallbackTf) as Timeframe,
          chartType: (p.chartType || fallbackChartType) as ChartType,
          // Like TradingView, always reset price scale auto-fit cleanly on page refresh.
          scale: { ...DEFAULT_PANE_SCALE, ...(p.scale || {}), auto: true },
        }))
      : [{
          id: 'pane-1',
          symbol: session.activeInstrument || baseInstruments[0],
          timeframe: fallbackTf,
          chartType: fallbackChartType,
          scale: { ...DEFAULT_PANE_SCALE },
        }];
    const activePaneId = restoredPanes.some((p) => p.id === session.activePaneId)
      ? (session.activePaneId as string)
      : restoredPanes[0].id;
    const activePane = restoredPanes.find((p) => p.id === activePaneId) ?? restoredPanes[0];

    // Backwards-compatible recovery: if an earlier save wiped `trades: []` while `accountState`
    // still holds real balance/P&L/trade count, reconstruct fallback summary trades instead of zeroing.
    const rawTrades = Array.isArray(session.trades) ? session.trades : [];
    const savedAccount = session.accountState;
    const anchorTimeSec =
      session.clockPosition > 0
        ? session.clockPosition
        : Math.floor((session.updatedAt || session.createdAt || Date.now()) / 1000);
    const needsLegacyRecovery =
      rawTrades.length === 0 && (savedAccount?.totalTrades ?? 0) > 0;
    const effectiveTrades: SimTrade[] = needsLegacyRecovery && savedAccount
      ? synthesizeLegacyRecoveredTrades(savedAccount, activePane.symbol, anchorTimeSec)
      : rawTrades;

    const instruments = Array.from(
      new Set([
        ...baseInstruments,
        ...restoredPanes.map((p) => p.symbol),
        ...effectiveTrades.map((t) => t.symbol).filter(Boolean),
      ]),
    );

    const fundedStage = session.fundedStage?.promoted ? session.fundedStage : null;
    const legacyContinuation = !fundedStage && session.status === 'passed';
    const hydratedFunded = Boolean(fundedStage?.promoted);

    createEnginesForInstruments(instruments, session.config, hydratedFunded);
    scriptPositionId = null;

    const mergedSimRequests = advanceAllRequestsByTimestamp(
      loadSessionRequests(session.id, fundedStage?.payoutRequests),
      Date.now(),
    ).requests;
    const deductedSimRequests = mergedSimRequests
      .filter((r) => r.outcome === 'paid' || r.outcome === 'active')
      .sort((a, b) => a.createdAtMs - b.createdAtMs);

    if (engineRegistry.accountTracker) {
      if (fundedStage?.promoted) {
        engineRegistry.accountTracker.promoteToFunded(
          buildAccountConfig(session.config, true),
          fundedStage.promotedAt ?? undefined,
        );
        const startIdx = needsLegacyRecovery
          ? 0
          : Math.max(0, Math.min(effectiveTrades.length, fundedStage.promotedTradeIndex ?? 0));
        const fundedTrades = effectiveTrades.slice(startIdx);
        const payouts = [...(fundedStage.payouts ?? [])].sort((a, b) => a.requestedAt - b.requestedAt);
        let pIdx = 0;
        for (const trade of fundedTrades) {
          const tradeTime = trade.exitTime ?? trade.entryTime;
          while (pIdx < payouts.length && payouts[pIdx].requestedAt < tradeTime) {
            const po = payouts[pIdx++];
            engineRegistry.accountTracker.requestPayout(po.grossAmount, po.requestedAt, false);
          }
          engineRegistry.accountTracker.recordTrade(
            trade,
            sessionDateKeyForConfig(tradeTime, session.config),
          );
        }
        while (pIdx < payouts.length) {
          const po = payouts[pIdx++];
          engineRegistry.accountTracker.requestPayout(po.grossAmount, po.requestedAt, false);
        }
      } else {
        for (const trade of effectiveTrades) {
          engineRegistry.accountTracker.recordTrade(
            trade,
            sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, session.config),
          );
        }
        if (needsLegacyRecovery && savedAccount) {
          engineRegistry.accountTracker.hydratePeaksAndReevaluate(
            savedAccount.peakEquity,
            savedAccount.peakEquity,
            anchorTimeSec,
          );
        }
        if (legacyContinuation && !engineRegistry.accountTracker.state.passed) {
          engineRegistry.accountTracker.enableFundedContinuation();
        }
      }

      // Replay simulated payout requests into AccountTracker balance so breach check sees true equity.
      for (const req of deductedSimRequests) {
        engineRegistry.accountTracker.applyExternalPayoutDeduction(
          req.grossAmount,
          Math.floor(req.createdAtMs / 1000),
          req.outcome === 'paid' ? req.traderNetUsd : 0,
          req.outcome === 'paid' ? req.firmShareUsd : 0,
        );
      }

      // Preserve exact persisted breach details (time, price, rule) if already saved as failed.
      if ((session.status === 'failed' || session.status === 'breached') && savedAccount?.breachInfo) {
        engineRegistry.accountTracker.restoreBreach(savedAccount.breachInfo);
      } else {
        engineRegistry.accountTracker.checkBreach(anchorTimeSec, null);
      }
    }

    const savedPositions = session.openPositions ?? [];
    const savedOrders = session.pendingOrders ?? [];
    for (const sym of instruments) {
      const eng = engineRegistry.orderEngines[sym];
      if (!eng) continue;
      eng.hydrateState({
        openPositions: savedPositions.filter((p) => p.symbol === sym),
        pendingOrders: savedOrders.filter((o) => o.symbol === sym),
        closedTrades: effectiveTrades.filter((t) => t.symbol === sym),
      });
    }
    const sanitizedDrawings: Record<string, DrawingObject[]> = {};
    for (const [sym, list] of Object.entries(session.drawings || {})) {
      if (Array.isArray(list)) sanitizedDrawings[sym] = list.filter((d) => d && !d.temp);
    }

    const trackerState = engineRegistry.accountTracker?.state ?? session.accountState;
    const wasAlreadySavedFailed = session.status === 'failed' || session.status === 'breached';
    const detectedLegacyBreachOnLoad = !wasAlreadySavedFailed && Boolean(trackerState?.breached);
    const evaluatedStatus: BacktestStatus =
      trackerState?.breached || wasAlreadySavedFailed
        ? 'failed'
        : !hydratedFunded && trackerState && !trackerState.breached && trackerState.passed && session.status !== 'passed'
          ? 'passed'
          : session.status;

    set({
      sessionId: session.id,
      config: session.config,
      status: evaluatedStatus,
      instruments,
      activeInstrument: activePane.symbol,
      currentTime: session.clockPosition,
      maxSeenTime: Math.max(session.maxSeenTime ?? 0, session.clockPosition ?? 0),
      rewindBlockedAttempts: session.rewindBlockedAttempts ?? 0,
      openPositions: savedPositions,
      pendingOrders: savedOrders,
      closedTrades: effectiveTrades,
      accountState: trackerState,
      chartSettings: session.chartSettings || DEFAULT_CHART_SETTINGS,
      drawings: sanitizedDrawings,
      toolStyles: (session.toolStyles as BacktestStoreState['toolStyles']) || {},
      selectedDrawingId: null,
      drawHistory: { past: {}, future: {} },
      alerts: session.alerts || [],
      fundedContinuation: hydratedFunded,
      fundedStage,
      orderViolation: null,
      dailyWindow: resolveWindowFromConfig(session.config),
      skippedWindowNoticeShown: false,
      killZoneTransition: null,
      tradeScript: resumeTradeScript(session.config, effectiveTrades.length, session.clockPosition, activePane.timeframe),
      tradePanelOpen: readSessionTradePanelOpen(session.id),
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      historyLoadingMore: {},
      historyExhausted: {},
      subCandles: {},
      intrabar1sStatus: {},
      symbolLoading: {},
      layout: session.layout ?? '1',
      activePaneId,
      expandedPaneId: null,
      panes: restoredPanes,
      timeframe: activePane.timeframe,
      chartType: activePane.chartType,
      scale: { ...activePane.scale },
      speed: (session.playbackSpeed || 1) as PlaybackSpeed,
      playing: false,
    });
    get().syncEngineState({ skipAutoSave: detectedLegacyBreachOnLoad });
    if (needsLegacyRecovery || (!detectedLegacyBreachOnLoad && evaluatedStatus !== session.status)) {
      void get().saveSession();
    }
  },

  saveSession: async () => {
    const state = get();
    if (!state.sessionId || !state.config || state.config.journalReplay || state.config.replayTrade) return;
    const { saveBacktestSession, sanitizeDrawingsForSave } = await import('./persistence');
    const session: PersistedSession = {
      id: state.sessionId,
      config: state.config,
      status: state.status,
      clockPosition: state.currentTime,
      maxSeenTime: Math.max(state.maxSeenTime, state.currentTime),
      rewindBlockedAttempts: state.rewindBlockedAttempts,
      activeInstrument: state.activeInstrument,
      trades: state.closedTrades,
      openPositions: state.openPositions,
      pendingOrders: state.pendingOrders,
      accountState: state.accountState || INITIAL_ACCOUNT_STATE,
      fundedStage: state.fundedStage ?? undefined,
      chartSettings: state.chartSettings,
      drawings: sanitizeDrawingsForSave(state.drawings),
      toolStyles: state.toolStyles,
      alerts: state.alerts,
      timeframe: state.timeframe,
      playbackSpeed: state.speed,
      layout: state.layout,
      activePaneId: state.activePaneId,
      panes: state.panes,
      createdAt: Date.now(), // will be overwritten if already exists
      updatedAt: Date.now(),
    };
    await saveBacktestSession(session);
  },

  loadSessionList: async () => {
    if (get().sessions.length === 0) set({ sessionsLoading: true });
    try {
      const { listBacktestSessions, sessionToSummary, syncBacktestsWithCloud } = await import('./persistence');
      // 1. This device first (instant). Journal replays are swept out here and never listed.
      const local = await listBacktestSessions();
      set({ sessions: local.map(sessionToSummary), sessionsLoading: false });
      // 2. Sync Google Drive in the background so clicks/navigation never wait on a Drive round-trip.
      void syncBacktestsWithCloud().then(async (changed) => {
        if (!changed) return;
        const merged = await listBacktestSessions();
        set({ sessions: merged.map(sessionToSummary) });
      });
    } catch {
      set({ sessionsLoading: false });
    }
  },

  deleteSession: async (id) => {
    await get().deleteSessions([id]);
  },

  deleteSessions: async (ids) => {
    if (ids.length === 0) return;
    const { deleteBacktestSessions } = await import('./persistence');
    await deleteBacktestSessions(ids);
    const idSet = new Set(ids);
    const curId = get().sessionId;
    if (curId && idSet.has(curId)) get().reset();
    set(s => ({ sessions: s.sessions.filter(ss => !idSet.has(ss.id)) }));
  },

  setCandleData: (symbol, candles) => {
    set(s => ({
      allCandles: { ...s.allCandles, [symbol]: candles },
    }));
  },

  updateVisibleCandles: () => {
    const { allCandles, currentTime } = get();
    const visible: Record<string, CandleData[]> = {};
    for (const [sym, candles] of Object.entries(allCandles)) {
      const idx = idxAtOrBefore(candles, currentTime);
      visible[sym] = idx >= 0 ? candles.slice(0, idx + 1) : [];
    }
    set({ candleData: visible });
  },

  switchInstrument: (symbol) => {
    const st = get();
    if (st.instruments.length > 0 && !st.instruments.includes(symbol)) return;
    st.updatePane(st.activePaneId, { symbol });
  },

  nextInstrument: () => {
    get().cyclePaneSymbol(1);
  },

  prevInstrument: () => {
    get().cyclePaneSymbol(-1);
  },

  cyclePaneSymbol: (dir) => {
    const st = get();
    const watchlist = st.instruments;
    if (watchlist.length === 0) return;
    if (watchlist.length === 1) {
      if (st.activeInstrument !== watchlist[0]) {
        _cycleSwitchPending = { paneId: st.activePaneId, symbol: watchlist[0], at: Date.now() };
        st.updatePane(st.activePaneId, { symbol: watchlist[0] });
      }
      return;
    }
    const idx = watchlist.indexOf(st.activeInstrument);
    const next = idx < 0 ? 0 : (idx + dir + watchlist.length) % watchlist.length;
    const nextSym = watchlist[next];
    _cycleSwitchPending = { paneId: st.activePaneId, symbol: nextSym, at: Date.now() };
    st.updatePane(st.activePaneId, { symbol: nextSym });
  },

  setLayout: (layout) => {
    const st = get();
    const def = CHART_LAYOUTS.find((l) => l.id === layout) ?? CHART_LAYOUTS[0];
    const watchlist = st.instruments.length > 0 ? st.instruments : [st.activeInstrument].filter(Boolean);
    const nextPanes = createDefaultPanes(
      def.count,
      st.panes,
      st.activeInstrument || st.instruments[0] || watchlist[0],
      st.timeframe,
      st.chartType,
      st.scale,
      watchlist,
    );
    const nextActiveId = nextPanes.some((p) => p.id === st.activePaneId)
      ? st.activePaneId
      : nextPanes[0].id;
    const activePane = nextPanes.find((p) => p.id === nextActiveId) ?? nextPanes[0];
    set({
      layout,
      panes: nextPanes,
      activePaneId: nextActiveId,
      expandedPaneId: null,
      activeInstrument: activePane.symbol,
      timeframe: activePane.timeframe,
      chartType: activePane.chartType,
      scale: { ...activePane.scale },
    });
    for (const p of nextPanes) {
      void get().ensureSymbolLoaded(p.symbol);
      if (timeframeToSeconds(p.timeframe) < 60) {
        void get().ensureSubCandles(p.symbol, p.timeframe);
      }
    }
  },

  setActivePane: (paneId) => {
    const st = get();
    const pane = st.panes.find((p) => p.id === paneId);
    if (!pane) return;
    set({
      activePaneId: paneId,
      selectedDrawingId: null,
      activeInstrument: pane.symbol,
      timeframe: pane.timeframe,
      chartType: pane.chartType,
      scale: { ...pane.scale },
    });
  },

  expandPane: (paneId) => {
    const st = get();
    if (st.layout === '1' || st.panes.length <= 1) return;
    const pane = st.panes.find((p) => p.id === paneId);
    if (!pane) return;
    set({
      expandedPaneId: paneId,
      activePaneId: paneId,
      selectedDrawingId: null,
      activeInstrument: pane.symbol,
      timeframe: pane.timeframe,
      chartType: pane.chartType,
      scale: { ...pane.scale },
    });
  },

  restoreLayout: () => {
    if (get().expandedPaneId !== null) set({ expandedPaneId: null });
  },

  toggleExpandPane: (paneId) => {
    const st = get();
    if (st.expandedPaneId === paneId) st.restoreLayout();
    else st.expandPane(paneId);
  },

  updatePane: (paneId, patch) => {
    const st = get();
    const idx = st.panes.findIndex((p) => p.id === paneId);
    if (idx < 0) return;
    const prevPane = st.panes[idx];
    const nextPane: ChartPaneConfig = {
      ...prevPane,
      ...patch,
      scale: patch.scale ? { ...prevPane.scale, ...patch.scale } : prevPane.scale,
    };
    const nextPanes = st.panes.map((p, i) => (i === idx ? nextPane : p));
    const isActive = paneId === st.activePaneId;
    set({
      panes: nextPanes,
      ...(isActive ? {
        activeInstrument: nextPane.symbol,
        timeframe: nextPane.timeframe,
        chartType: nextPane.chartType,
        scale: { ...nextPane.scale },
      } : {}),
    });
    if (patch.symbol && patch.symbol !== prevPane.symbol) {
      void get().ensureSymbolLoaded(patch.symbol);
    }
    const targetTf = nextPane.timeframe;
    const targetSecs = timeframeToSeconds(targetTf);
    if (targetSecs < 60) {
      void get().ensureSubCandles(nextPane.symbol, targetTf);
    } else if (targetSecs >= 3600 && targetSecs < 86400 && (get().hourlyHistoryCandles[nextPane.symbol]?.length ?? 0) === 0) {
      void get().loadMoreHistory(nextPane.symbol, targetTf);
    }
  },

  ensureSymbolLoaded: async (symbol) => {
    const st = get();
    if (!symbol || !st.config?.periodStartUtc || !st.config?.periodEndUtc) return;
    if (!st.instruments.includes(symbol)) {
      if (!engineRegistry.orderEngines[symbol]) {
        engineRegistry.orderEngines[symbol] = new OrderEngine(resolveSessionInstrumentSpec(symbol, st.config));
      }
      set((s) => ({
        instruments: s.instruments.includes(symbol) ? s.instruments : [...s.instruments, symbol],
        drawings: s.drawings[symbol] ? s.drawings : { ...s.drawings, [symbol]: [] },
      }));
    }
    if ((get().allCandles[symbol]?.length ?? 0) > 0 || get().symbolLoading[symbol]) return;

    set((s) => ({ symbolLoading: { ...s.symbolLoading, [symbol]: true } }));
    try {
      const { loadSymbolCandles } = await import('./data/loader');
      const skipCache = Boolean(st.config.journalReplay || st.config.replayTrade);
      const r = await loadSymbolCandles(
        symbol,
        '1m',
        st.config.periodStartUtc,
        st.config.periodEndUtc,
        {
          skipCache,
          onChunk: (partial) => {
            set((s) => {
              const revIdx = idxAtOrBefore(partial, s.currentTime);
              return {
                allCandles: { ...s.allCandles, [symbol]: partial },
                candleData: { ...s.candleData, [symbol]: revIdx >= 0 ? partial.slice(0, revIdx + 1) : [] },
                symbolLoading: { ...s.symbolLoading, [symbol]: false },
              };
            });
          },
        },
      );
      set((s) => {
        const nextAll = { ...s.allCandles, [symbol]: r.candles };
        const revIdx = idxAtOrBefore(r.candles, s.currentTime);
        return {
          allCandles: nextAll,
          candleData: { ...s.candleData, [symbol]: revIdx >= 0 ? r.candles.slice(0, revIdx + 1) : [] },
          symbolLoading: { ...s.symbolLoading, [symbol]: false },
        };
      });
      void get().loadHistory([symbol]);
    } catch {
      set((s) => ({ symbolLoading: { ...s.symbolLoading, [symbol]: false } }));
    }
  },

  ensureSubCandles: async (symbol, tf) => {
    const st = get();
    if (!symbol || timeframeToSeconds(tf) >= 60) return;
    if (!st.config?.periodStartUtc || !st.config?.periodEndUtc) return;
    const key = `${symbol}:${tf}`;
    if ((st.subCandles[key]?.length ?? 0) > 0 || st.symbolLoading[key]) return;

    set((s) => ({ symbolLoading: { ...s.symbolLoading, [key]: true } }));
    try {
      const { loadSymbolCandles } = await import('./data/loader');
      const skipCache = Boolean(st.config.journalReplay || st.config.replayTrade);
      const r = await loadSymbolCandles(
        symbol,
        tf,
        st.config.periodStartUtc,
        st.config.periodEndUtc,
        { skipCache },
      );
      set((s) => ({
        subCandles: { ...s.subCandles, [key]: r.candles },
        symbolLoading: { ...s.symbolLoading, [key]: false },
      }));
    } catch {
      set((s) => ({ symbolLoading: { ...s.symbolLoading, [key]: false } }));
    }
  },

  ensureIntrabar1s: async (symbol, atTimeSec) => {
    const st = get();
    if (!symbol || !Number.isFinite(atTimeSec) || atTimeSec <= 0) return;
    if (!st.config?.periodStartUtc || !st.config?.periodEndUtc) return;
    const dayStart = Math.floor(atTimeSec / 86400) * 86400;
    const dayKey = `${symbol}:${dayStart}`;
    const existingStatus = st.intrabar1sStatus[dayKey];
    if (existingStatus === 'loading' || existingStatus === 'ready' || existingStatus === 'unavailable') return;

    set((s) => ({ intrabar1sStatus: { ...s.intrabar1sStatus, [dayKey]: 'loading' } }));
    try {
      const { loadSymbolCandles } = await import('./data/loader');
      const skipCache = Boolean(st.config.journalReplay || st.config.replayTrade);
      const periodStartSec = Math.floor(Date.parse(st.config.periodStartUtc) / 1000);
      const periodEndSec = Math.floor(Date.parse(st.config.periodEndUtc) / 1000);
      const fetchStart = Math.max(dayStart, Number.isFinite(periodStartSec) ? periodStartSec : dayStart);
      const fetchEnd = Math.min(dayStart + 86400, Number.isFinite(periodEndSec) ? periodEndSec : dayStart + 86400);
      if (fetchEnd <= fetchStart) {
        set((s) => ({ intrabar1sStatus: { ...s.intrabar1sStatus, [dayKey]: 'unavailable' } }));
        return;
      }
      let r = await loadSymbolCandles(
        symbol,
        '1s',
        new Date(fetchStart * 1000).toISOString(),
        new Date(fetchEnd * 1000).toISOString(),
        { skipCache },
      );
      if (r.candles.length === 0) {
        r = await loadSymbolCandles(
          symbol,
          '5s',
          new Date(fetchStart * 1000).toISOString(),
          new Date(fetchEnd * 1000).toISOString(),
          { skipCache },
        );
      }
      const subKey = `${symbol}:1s`;
      if (r.candles.length > 0) {
        set((s) => ({
          subCandles: {
            ...s.subCandles,
            [subKey]: mergeCandlesUnique(s.subCandles[subKey] || [], r.candles),
          },
          intrabar1sStatus: { ...s.intrabar1sStatus, [dayKey]: 'ready' },
        }));
      } else {
        set((s) => ({ intrabar1sStatus: { ...s.intrabar1sStatus, [dayKey]: 'unavailable' } }));
      }
    } catch {
      set((s) => ({ intrabar1sStatus: { ...s.intrabar1sStatus, [dayKey]: 'unavailable' } }));
    }
  },

  setPlaying: (playing) => {
    const { status, fundedContinuation } = get();
    if (playing && (status === 'failed' || status === 'breached' || (status === 'passed' && !fundedContinuation))) {
      return;
    }
    set({ playing });
  },
  setSpeed: (speed) => set({ speed }),
  setCurrentTime: (time) =>
    set((s) => ({
      currentTime: time,
      maxSeenTime: Math.max(s.maxSeenTime, time),
    })),

  advanceClock: () => {
    const {
      allCandles,
      activeInstrument,
      currentTime,
      instruments,
      killZone,
      dailyWindow,
      skippedWindowNoticeShown,
      status,
      fundedContinuation,
    } = get();
    if (status === 'failed' || status === 'breached' || (status === 'passed' && !fundedContinuation)) {
      if (get().playing) set({ playing: false });
      return;
    }
    const candles = allCandles[activeInstrument] || [];
    const nextCandle = firstCandleAfter(candles, currentTime);
    if (nextCandle) {
      const activeWin = resolveActiveReplayWindow(dailyWindow, killZone);
      // Daily Window / Kill Zone filter: if next bar exits the active window, jump straight to next window start.
      if (activeWin && !isUtcInDailyWindow(nextCandle.time, activeWin)) {
        const isConfiguredWindow = !dailyWindow.fullDay;
        if (isConfiguredWindow && dailyWindow.flattenAtEnd && currentTime > 0) {
          flattenOpenPositionsAtTime(instruments, allCandles, currentTime, get().config);
        }

        const jumpUtc = findNextWindowBar(candles, currentTime, activeWin);
        if (jumpUtc === null) {
          set({ playing: false, status: 'completed' });
          get().syncEngineState();
          return;
        }
        clearAllLiveTicks();

        // Only evaluate skipped bars for ad-hoc toolbar Kill Zone; configured Daily Windows skip out-of-window bars cleanly.
        if (!isConfiguredWindow) {
          const hasActiveOrders =
            Object.values(engineRegistry.orderEngines).some(
              (e) => e.openPositions.length > 0 || e.pendingOrders.length > 0,
            );
          if (hasActiveOrders) {
            const startIdx = idxAtOrBefore(candles, currentTime) + 1;
            const endIdx = idxAtOrBefore(candles, jumpUtc);
            for (let i = Math.max(0, startIdx); i <= endIdx; i++) {
              const t = candles[i].time;
              for (const symbol of instruments) {
                const engine = engineRegistry.orderEngines[symbol];
                if (!engine) continue;
                const bar = candleAtTime(allCandles[symbol], t);
                if (bar) {
                  const trades = engine.processCandle(bar);
                  for (const trade of trades) {
                    engineRegistry.accountTracker?.recordTrade(
                      trade,
                      sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, get().config),
                      remainingOpenPnlAcrossEngines(),
                    );
                  }
                }
              }
            }
          }
        }

        let totalOpenPnl = 0;
        let anyOpen = false;
        for (const sym of instruments) {
          const engine = engineRegistry.orderEngines[sym];
          if (!engine) continue;
          const bar = candleAtTime(allCandles[sym], jumpUtc);
          if (bar) engine.markToMarket(bar.close);
          if (engine.openPositions.length > 0) anyOpen = true;
          totalOpenPnl += engine.openPnl;
        }

        const missedDays = isConfiguredWindow
          ? countMissingTradingDaysBetween(currentTime, jumpUtc, activeWin.timeZone)
          : 0;
        const shouldWarnSkipped = isConfiguredWindow && missedDays > 0 && !skippedWindowNoticeShown;
        const baseLabel = isConfiguredWindow
          ? formatWindowTransitionToast(jumpUtc, dailyWindow)
          : formatKillZoneDayLabel(jumpUtc, killZone);
        const label = shouldWarnSkipped
          ? `${baseLabel} · skipped day with no data`
          : baseLabel;

        set((s) => ({
          currentTime: jumpUtc,
          maxSeenTime: Math.max(s.maxSeenTime, jumpUtc),
          ...(shouldWarnSkipped ? { skippedWindowNoticeShown: true } : {}),
          killZoneTransition: {
            id: uid('kz'),
            label,
            zoneName: isConfiguredWindow
              ? formatTimeWindowCompact(dailyWindow)
              : getKillZoneLabel(killZone),
            color: isConfiguredWindow ? '#D8B36A' : getKillZoneColor(killZone),
          },
        }));
        const jumpDateKey = sessionDateKeyForConfig(jumpUtc, get().config);
        engineRegistry.accountTracker?.setOpenPnl(totalOpenPnl, jumpUtc, jumpDateKey, anyOpen);
        get().updateVisibleCandles();
        get().syncEngineState();
        return;
      }

      runTradeScript(nextCandle.time, 'pre');
      const curConfig = get().config;
      const barDateKey = sessionDateKeyForConfig(nextCandle.time, curConfig);
      // Process every instrument's engine against its candle at (or up to)
      // the new time — the clock is global, so all engines step together.
      let totalOpenPnl = 0;
      let anyOpen = false;
      for (const symbol of instruments) {
        const engine = engineRegistry.orderEngines[symbol];
        if (!engine) continue;
        const symbolCandles = allCandles[symbol] || [];
        const candle = candleAtTime(symbolCandles, nextCandle.time);
        if (candle) {
          const trades = engine.processCandle(candle);
          for (const trade of trades) {
            engineRegistry.accountTracker?.recordTrade(
              trade,
              sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, curConfig),
              remainingOpenPnlAcrossEngines(),
            );
          }
        }
        if (engine.openPositions.length > 0) anyOpen = true;
        totalOpenPnl += engine.openPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
      }
      engineRegistry.accountTracker?.setOpenPnl(totalOpenPnl, nextCandle.time, barDateKey, anyOpen, nextCandle.close);

      set((s) => ({ currentTime: nextCandle.time, maxSeenTime: Math.max(s.maxSeenTime, nextCandle.time) }));
      get().updateVisibleCandles();
      runTradeScript(nextCandle.time, 'post');
      get().syncEngineState();

      // Price alerts: fire when this bar's range reaches the level, then pause (like TradingView).
      const pendingAlerts = get().alerts.filter((a) => !a.triggered);
      if (pendingAlerts.length) {
        let fired: PriceAlert | null = null;
        const nextAlerts = get().alerts.map((a) => {
          if (a.triggered) return a;
          const bar = candleAtTime(allCandles[a.symbol], nextCandle.time);
          if (!bar) return a;
          const hit = a.direction === 'up' ? bar.high >= a.price : bar.low <= a.price;
          if (!hit) return a;
          fired = fired ?? a;
          return { ...a, triggered: true, triggeredAt: nextCandle.time };
        });
        if (fired) {
          const f = fired as PriceAlert;
          set({
            alerts: nextAlerts,
            playing: false,
            alertNotice: { id: uid('alert'), text: `${f.symbol} crossed ${f.price.toFixed(2)}` },
          });
        }
      }
    } else {
      set({ playing: false, status: 'completed' });
    }
  },

  stepBack: () => {
    const { allCandles, activeInstrument, currentTime, dailyWindow, killZone, status } = get();
    if (status === 'failed' || status === 'breached') return;
    const candles = allCandles[activeInstrument] || [];
    const activeWin = resolveActiveReplayWindow(dailyWindow, killZone);
    const prevTime = activeWin
      ? findPrevWindowBar(candles, currentTime, activeWin)
      : (() => {
          const prevIdx = idxAtOrBefore(candles, currentTime - 1);
          return prevIdx >= 0 ? candles[prevIdx].time : null;
        })();
    if (prevTime !== null) {
      clearAllLiveTicks();
      // Note: stepping back does not unwind engine fills — historical
      // order simulation is forward-only, same as a real replay tape.
      // Keep maxSeenTime at the furthest candle seen to block hindsight trades.
      set((s) => ({ currentTime: prevTime, maxSeenTime: Math.max(s.maxSeenTime, currentTime) }));
      get().updateVisibleCandles();
    }
  },

  jumpToLiveCandle: () => {
    const { maxSeenTime, currentTime } = get();
    if (maxSeenTime <= 0 || currentTime >= maxSeenTime) return;
    clearAllLiveTicks();
    set({ playing: false, currentTime: maxSeenTime, orderViolation: null });
    get().updateVisibleCandles();
    get().syncEngineState();
  },

  setTimeframe: (tf) => get().changeTimeframe(tf),
  setChartType: (ct) => {
    const st = get();
    st.updatePane(st.activePaneId, { chartType: ct });
  },

  addTrade: (trade) => set(s => ({ closedTrades: [...s.closedTrades, trade] })),
  setAccountState: (state) => set({ accountState: state }),
  setPendingOrders: (orders) => set({ pendingOrders: orders }),
  setOpenPositions: (positions) => set({ openPositions: positions }),

  placeOrder: (side, quantity, opts) => {
    const { activeInstrument, currentTime, status, config, fundedContinuation, accountState } = get();
    if (isSessionFailed(status, accountState)) return;
    if (status !== 'paused' && status !== 'running' && !(status === 'passed' && fundedContinuation)) return;
    const symbol = opts?.symbol ?? activeInstrument;
    const engine = engineRegistry.orderEngines[symbol];
    if (!engine || quantity <= 0) return;

    const { maxSeenTime } = get();
    if (!config?.journalReplay && !config?.replayTrade && maxSeenTime > 0 && currentTime < maxSeenTime) {
      set((s) => ({
        rewindBlockedAttempts: s.rewindBlockedAttempts + 1,
        orderViolation: {
          id: uid('viol'),
          message: 'Rewound — jump to live candle to place orders',
        },
      }));
      return;
    }

    if (config?.accountType === 'prop' && engineRegistry.accountTracker?.state.dailyLossPaused) {
      set({
        orderViolation: {
          id: uid('viol'),
          message: 'Daily loss limit reached (soft) — trading paused until next session',
        },
      });
      return;
    }

    // Enforce Prop max contracts rule on opening/adding orders (reducing opposite side is allowed).
    // CFD firms (e.g. FundingPips, FTMO) use fractional lot sizing rather than CME contract caps.
    if (config?.accountType === 'prop' && config.propRules && !isCfdPropSession(config)) {
      const cap = resolveEffectiveMaxContracts(config.propRules, symbol);
      const miniCap = resolveEffectiveMaxContracts(config.propRules);
      if (cap !== null && cap > 0) {
        const sameSideQty = engine.openPositions
          .filter((p) => p.side === side)
          .reduce((s, p) => s + p.quantity, 0);
        const oppQty = engine.openPositions
          .filter((p) => p.side !== side)
          .reduce((s, p) => s + p.quantity, 0);
        const projectedQty = Math.max(0, sameSideQty + quantity - oppQty);
        if (projectedQty > cap) {
          set({
            orderViolation: {
              id: uid('viol'),
              message: `Max contracts exceeded (${projectedQty} > ${cap} allowed${isMicroFuturesSymbol(symbol) ? ' micros' : ''})`,
            },
          });
          return;
        }

        // Also enforce combined mini-equivalent exposure across all CME futures instruments (10 micros = 1 mini).
        // Vest Markets index perps and CFD firms use leverage/lots rather than CME contract caps.
        const spec = resolveSessionInstrumentSpec(symbol, config);
        if (!isVestMarketsPerpSession(config) && !isCfdPropSession(config) && spec.assetClass === 'futures' && miniCap !== null && miniCap > 0) {
          const currentSymbolNet = Math.abs(sameSideQty - oppQty);
          const otherFuturesMinis = Object.entries(engineRegistry.orderEngines).reduce((sum, [sym, eng]) => {
            if (sym === symbol) return sum;
            if (resolveSessionInstrumentSpec(sym, config).assetClass !== 'futures') return sum;
            const netSymQty = eng.openPositions.reduce((q, p) => q + p.quantity, 0);
            return sum + contractMiniEquivalent(sym, netSymQty);
          }, 0);
          const projectedTotalMinis =
            otherFuturesMinis + contractMiniEquivalent(symbol, Math.max(currentSymbolNet, projectedQty));
          if (projectedTotalMinis > miniCap + 1e-9) {
            set({
              orderViolation: {
                id: uid('viol'),
                message: `Max contracts exceeded (${projectedTotalMinis.toFixed(1).replace(/\.0$/, '')} > ${miniCap} mini-equivalent allowed)`,
              },
            });
            return;
          }
        }
      }
    }

    const type = opts?.type ?? 'market';
    const orderDateKey = sessionDateKeyForConfig(currentTime, config);
    if (orderDateKey) engineRegistry.accountTracker?.markDayActive(orderDateKey);
    if (type === 'market') {
      // Fill immediately at the exact live forming price displayed on screen
      // when active, falling back to the settled bar close when idle/paused at close.
      const spec = resolveInstrumentSpec(symbol);
      const price =
        opts?.price !== undefined && Number.isFinite(opts.price)
          ? snapPriceToTick(opts.price, spec.tickSize)
          : getLiveExecutionPrice(symbol, currentTime, spec.tickSize) ??
            priceAt(get().allCandles[symbol], currentTime);
      if (price === null) return;
      const trades = engine.executeMarket(side, quantity, price, currentTime, opts?.stopLoss, opts?.takeProfit);
      if (engine.openPositions.length > 0) {
        engine.markToMarket(price);
      }
      for (const trade of trades) {
        engineRegistry.accountTracker?.recordTrade(
          trade,
          sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, config),
          remainingOpenPnlAcrossEngines(),
        );
      }
    } else {
      // Limit / stop orders rest until a bar that is revealed AFTER now touches
      // them (a bar that has already printed must not fill them retroactively).
      engine.submitOrder(side, type, quantity, currentTime, opts?.price, opts?.stopLoss, opts?.takeProfit);
    }
    get().syncEngineState();
  },

  closePositionForSymbol: (symbol, orderId) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) return;
    const { activeInstrument, currentTime, allCandles, config } = st;
    const sym = symbol ?? activeInstrument;
    const engine = engineRegistry.orderEngines[sym];
    if (!engine) return;
    const targets = orderId
      ? engine.openPositions.filter((p) => p.orderId === orderId)
      : engine.openPositions;
    if (targets.length === 0) return;
    const spec = resolveInstrumentSpec(sym);
    const price =
      getLiveExecutionPrice(sym, currentTime, spec.tickSize) ??
      priceAt(allCandles[sym], currentTime);
    for (const pos of targets) {
      const trade = engine.closePosition(pos.orderId, price ?? pos.entryPrice, currentTime);
      if (trade) {
        engineRegistry.accountTracker?.recordTrade(
          trade,
          sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, config),
          remainingOpenPnlAcrossEngines(),
        );
      }
    }
    get().syncEngineState({ breachPrice: price });
  },

  cancelPendingOrder: (symbol, orderId) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) return;
    const engine = engineRegistry.orderEngines[symbol];
    if (!engine) return;
    engine.cancelOrder(orderId, st.currentTime);
    get().syncEngineState();
  },

  /** Drag-to-modify a position's stop loss / take profit on the chart. */
  updatePositionRisk: (symbol, positionOrderId, updates) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) return;
    const engine = engineRegistry.orderEngines[symbol];
    if (!engine) return;
    engine.updatePositionRisk(positionOrderId, updates);
    get().syncEngineState();
  },

  /** Drag-to-modify a pending order's trigger price and/or SL/TP. */
  updatePendingOrder: (symbol, orderId, updates) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) return;
    const engine = engineRegistry.orderEngines[symbol];
    if (!engine) return;
    engine.updatePendingOrder(orderId, updates);
    get().syncEngineState();
  },

  checkLiveTickBreach: (symbol, price, barTime) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) return true;
    const tracker = engineRegistry.accountTracker;
    if (!tracker || st.config?.accountType !== 'prop') return false;
    const engine = engineRegistry.orderEngines[symbol];
    if (!engine || engine.openPositions.length === 0) return false;
    if (!Number.isFinite(price)) return false;

    engine.markToMarket(price);
    let totalOpenPnl = 0;
    let anyOpen = false;
    for (const eng of Object.values(engineRegistry.orderEngines)) {
      if (eng.openPositions.length > 0) anyOpen = true;
      totalOpenPnl += eng.openPnl;
    }
    const tickTime = barTime > 0 ? barTime : st.currentTime;
    const dateKey = sessionDateKeyForConfig(tickTime, st.config);
    tracker.setOpenPnl(totalOpenPnl, tickTime, dateKey, anyOpen, price);
    if (tracker.state.breached) {
      get().syncEngineState({ breachPrice: price });
      return true;
    }
    return false;
  },

  syncEngineState: (opts) => {
    const { orderEngines, accountTracker } = engineRegistry;
    const st = get();
    const { allCandles, currentTime, config, instruments, fundedContinuation } = st;
    const dateKey = sessionDateKeyForConfig(currentTime, config);
    const hasLoadedCandles = Object.values(allCandles).some((c) => c && c.length > 0);

    // Mark every open position to current price when candles are loaded; otherwise preserve persisted unrealizedPnl.
    let triggerPrice: number | null = opts?.breachPrice ?? null;
    {
      let totalOpenPnl = 0;
      let anyOpen = false;
      for (const [sym, engine] of Object.entries(orderEngines)) {
        const spec = resolveInstrumentSpec(sym);
        const px =
          getLiveExecutionPrice(sym, currentTime, spec.tickSize) ??
          priceAt(allCandles[sym], currentTime);
        if (px !== null) {
          engine.markToMarket(px);
          if (sym === st.activeInstrument && triggerPrice == null) triggerPrice = px;
        }
        if (engine.openPositions.length > 0) anyOpen = true;
        totalOpenPnl += engine.openPnl;
      }
      if (hasLoadedCandles || anyOpen || (accountTracker?.state.openPnl ?? 0) !== totalOpenPnl) {
        accountTracker?.setOpenPnl(totalOpenPnl, currentTime, dateKey, anyOpen, triggerPrice);
      }
    }

    let nextStatusPatch: Partial<BacktestStoreState> = {};

    // Soft daily loss limit: flatten open positions & cancel pending orders for the rest of the day without failing the account.
    if (hasLoadedCandles && accountTracker?.state.dailyLossPaused && !accountTracker.state.breached) {
      let flattenedAny = false;
      for (const sym of instruments) {
        const engine = orderEngines[sym];
        if (!engine) continue;
        const spec = resolveInstrumentSpec(sym);
        const closePx =
          getLiveExecutionPrice(sym, currentTime, spec.tickSize) ??
          priceAt(allCandles[sym], currentTime);
        for (const pos of [...engine.openPositions]) {
          const trade = engine.closePosition(pos.orderId, closePx ?? pos.entryPrice, currentTime);
          if (trade) {
            flattenedAny = true;
            accountTracker.recordTrade(
              trade,
              dateKey || sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, config),
              remainingOpenPnlAcrossEngines(),
            );
          }
        }
        for (const ord of [...engine.pendingOrders]) {
          flattenedAny = true;
          engine.cancelOrder(ord.id, currentTime);
        }
      }
      if (flattenedAny) {
        accountTracker.setOpenPnl(0, currentTime, dateKey, false, triggerPrice);
        nextStatusPatch = {
          orderViolation: {
            id: uid('viol'),
            message: 'Daily loss limit reached (soft) — positions flattened, paused until next session',
          },
        };
      }
    }

    // Prop rule enforcement: Breach immediately liquidates open positions, cancels orders, freezes replay & shows sheet.
    if (accountTracker?.state.breached && st.status !== 'failed' && st.status !== 'breached') {
      if (hasLoadedCandles) {
        for (const sym of instruments) {
          const engine = orderEngines[sym];
          if (!engine) continue;
          const spec = resolveInstrumentSpec(sym);
          const closePx =
            (sym === st.activeInstrument && opts?.breachPrice != null ? opts.breachPrice : null) ??
            getLiveExecutionPrice(sym, currentTime, spec.tickSize) ??
            priceAt(allCandles[sym], currentTime);
          for (const pos of [...engine.openPositions]) {
            const trade = engine.closePosition(pos.orderId, closePx ?? pos.entryPrice, currentTime);
            if (trade) {
              accountTracker.recordTrade(
                trade,
                dateKey || sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, config),
                remainingOpenPnlAcrossEngines(),
              );
            }
          }
          for (const ord of [...engine.pendingOrders]) {
            engine.cancelOrder(ord.id, currentTime);
          }
        }
        accountTracker.setOpenPnl(0, currentTime, dateKey, false, triggerPrice);
      }
      clearAllLiveTicks();
      nextStatusPatch = {
        playing: false,
        status: 'failed',
        showResults: true,
      };
    } else if (
      accountTracker?.state.passed &&
      !fundedContinuation &&
      st.status !== 'passed'
    ) {
      clearAllLiveTicks();
      nextStatusPatch = {
        playing: false,
        status: 'passed',
        showResults: hasLoadedCandles,
      };
    }

    const pendingOrders = Object.values(orderEngines).flatMap((e) => e.pendingOrders);
    const openPositions = Object.values(orderEngines).flatMap((e) => e.openPositions);
    const closedTrades = Object.values(orderEngines)
      .flatMap((e) => e.closedTrades)
      .sort((a, b) => (a.exitTime ?? 0) - (b.exitTime ?? 0));

    set({
      pendingOrders,
      openPositions,
      closedTrades,
      accountState: accountTracker ? accountTracker.state : st.accountState,
      ...nextStatusPatch,
    });

    if (
      !opts?.skipAutoSave &&
      (nextStatusPatch.status === 'failed' || nextStatusPatch.status === 'passed') &&
      !config?.journalReplay &&
      !config?.replayTrade
    ) {
      void get().saveSession();
    }
  },

  addDrawing: (symbol, drawing) => {
    if (!drawing.temp) pushDrawHistory(set, get, symbol);
    set(s => ({
      drawings: { ...s.drawings, [symbol]: [...(s.drawings[symbol] || []), drawing] },
    }));
  },

  removeDrawing: (symbol, drawingId) => {
    pushDrawHistory(set, get, symbol);
    set(s => ({
      drawings: { ...s.drawings, [symbol]: (s.drawings[symbol] || []).filter(d => d.id !== drawingId) },
      selectedDrawingId: s.selectedDrawingId === drawingId ? null : s.selectedDrawingId,
    }));
  },

  setActiveDrawingTool: (tool) => {
    // Leaving a tool abandons any temporary measure drawings and clears the selection ring.
    const st = get();
    let cleanedDrawings = st.drawings;
    for (const [sym, list] of Object.entries(st.drawings)) {
      if (list.some(d => d.temp)) {
        if (cleanedDrawings === st.drawings) cleanedDrawings = { ...st.drawings };
        cleanedDrawings[sym] = list.filter(d => !d.temp);
      }
    }
    set({
      activeDrawingTool: tool,
      selectedDrawingId: tool && tool !== 'cursor' ? null : st.selectedDrawingId,
      drawings: cleanedDrawings,
    });
  },

  clearDrawings: (symbol) => {
    pushDrawHistory(set, get, symbol);
    set(s => ({ drawings: { ...s.drawings, [symbol]: [] }, selectedDrawingId: null }));
  },

  selectDrawing: (id) => set({ selectedDrawingId: id }),

  updateDrawing: (symbol, id, patch, record = true) => {
    if (record) pushDrawHistory(set, get, symbol);
    set(s => ({
      drawings: {
        ...s.drawings,
        [symbol]: (s.drawings[symbol] || []).map(d => (d.id === id ? { ...d, ...patch } : d)),
      },
    }));
  },

  beginDrawingEdit: (symbol) => pushDrawHistory(set, get, symbol),

  cloneDrawing: (symbol, id) => {
    const st = get();
    const src = (st.drawings[symbol] || []).find(d => d.id === id);
    if (!src) return null;
    const pane = st.panes.find(p => p.id === st.activePaneId) ?? st.panes.find(p => p.symbol === symbol);
    const tfSec = timeframeToSeconds(pane?.timeframe || st.timeframe);
    const dt = (tfSec > 0 ? tfSec : 60) * 3;
    const copy: DrawingObject = {
      ...src,
      id: uid('drw'),
      locked: false,
      points: src.points.map(p => ({ time: p.time + dt, price: p.price })),
    };
    pushDrawHistory(set, get, symbol);
    set(s => ({
      drawings: { ...s.drawings, [symbol]: [...(s.drawings[symbol] || []), copy] },
      selectedDrawingId: copy.id,
    }));
    return copy.id;
  },

  removeTempDrawings: (symbol) => {
    const list = get().drawings[symbol] || [];
    if (!list.some(d => d.temp)) return;
    set(s => ({ drawings: { ...s.drawings, [symbol]: list.filter(d => !d.temp) } }));
  },

  undoDrawing: (symbol) => {
    const { drawHistory, drawings } = get();
    const past = drawHistory.past[symbol] || [];
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    set(s => ({
      drawings: { ...s.drawings, [symbol]: prev },
      selectedDrawingId: null,
      drawHistory: {
        past: { ...s.drawHistory.past, [symbol]: past.slice(0, -1) },
        future: { ...s.drawHistory.future, [symbol]: [...(s.drawHistory.future[symbol] || []), drawings[symbol] || []] },
      },
    }));
  },

  redoDrawing: (symbol) => {
    const { drawHistory, drawings } = get();
    const future = drawHistory.future[symbol] || [];
    if (future.length === 0) return;
    const next = future[future.length - 1];
    set(s => ({
      drawings: { ...s.drawings, [symbol]: next },
      selectedDrawingId: null,
      drawHistory: {
        past: { ...s.drawHistory.past, [symbol]: [...(s.drawHistory.past[symbol] || []), drawings[symbol] || []] },
        future: { ...s.drawHistory.future, [symbol]: future.slice(0, -1) },
      },
    }));
  },

  setToolStyle: (tool, patch) => set(s => ({ toolStyles: { ...s.toolStyles, [tool]: { ...s.toolStyles[tool], ...patch } } })),
  setDrawingsLocked: (v) => set({ drawingsLocked: v }),
  setDrawingsHidden: (v) => set(s => ({
    drawingsHidden: v,
    selectedDrawingId: v ? null : s.selectedDrawingId,
    // Showing again also revives anything hidden one-by-one, so nothing can stay invisible forever.
    drawings: v ? s.drawings : Object.fromEntries(Object.entries(s.drawings).map(([k, list]) => [k, list.map(d => (d.hidden ? { ...d, hidden: false } : d))])),
  })),
  setMagnetMode: (m) => set({ magnetMode: m }),
  setStayInDrawing: (v) => set({ stayInDrawing: v }),
  setActiveEmoji: (e) => set({ activeEmoji: e }),

  setOrderQty: (q) =>
    set((s) => ({
      orderQty: sanitizeOrderQty(q, getQuantityRules(s.activeInstrument, s.config)),
    })),

  addAlert: (symbol, price, direction) => set(s => ({
    alerts: [...s.alerts, { id: uid('alert'), symbol, price, direction, triggered: false }],
  })),
  removeAlert: (id) => set(s => ({ alerts: s.alerts.filter(a => a.id !== id) })),
  clearAlertNotice: () => set({ alertNotice: null }),

  setTradeScript: (enabled) => {
    const { tradeScript, config } = get();
    if (!config?.replayTrade) return;
    // Only meaningful before the entry fires; once the trade is live / done, leave it.
    if (enabled && tradeScript === 'off') set({ tradeScript: 'pending' });
    else if (!enabled && tradeScript === 'pending') set({ tradeScript: 'off' });
  },

  setScale: (patch) => {
    const st = get();
    const active = st.panes.find((p) => p.id === st.activePaneId);
    const nextScale: ChartScaleState = { ...(active?.scale ?? st.scale), ...patch };
    st.updatePane(st.activePaneId, { scale: nextScale });
  },
  setSelectingBar: (v) => set({ selectingBar: v }),
  setTradePanelOpen: (v) => {
    writeSessionTradePanelOpen(get().sessionId, v);
    set({ tradePanelOpen: v });
  },

  advanceTo: (time) => {
    clearAllLiveTicks();
    set({ playing: false });
    const st0 = get();
    if (st0.status === 'failed' || st0.status === 'breached' || (st0.status === 'passed' && !st0.fundedContinuation)) {
      return;
    }
    const candles = st0.allCandles[st0.activeInstrument] || [];
    const targetIdx = idxAtOrBefore(candles, time);
    if (targetIdx < 0) return;

    const instruments = st0.instruments;
    let curIdx = idxAtOrBefore(candles, st0.currentTime);
    if (curIdx >= targetIdx) return;

    let alerts = st0.alerts;
    let alertNotice = st0.alertNotice;
    let curTime = st0.currentTime;
    const activeWin = resolveActiveReplayWindow(st0.dailyWindow, st0.killZone);
    let prevBarInWin = activeWin ? isUtcInDailyWindow(curTime, activeWin) : true;

    while (curIdx < targetIdx) {
      curIdx++;
      const nextCandle = candles[curIdx];
      if (!nextCandle) break;
      const t = nextCandle.time;
      const inWin = activeWin ? isUtcInDailyWindow(t, activeWin) : true;

      if (activeWin && !inWin) {
        if (prevBarInWin && !st0.dailyWindow.fullDay && st0.dailyWindow.flattenAtEnd && curTime > 0) {
          flattenOpenPositionsAtTime(instruments, st0.allCandles, curTime, st0.config);
        }
        prevBarInWin = false;
        continue;
      }
      prevBarInWin = true;
      curTime = t;
      const barDateKey = sessionDateKeyForConfig(curTime, st0.config);

      runTradeScript(curTime, 'pre');
      let totalOpenPnl = 0;
      let anyOpen = false;
      for (const symbol of instruments) {
        const engine = engineRegistry.orderEngines[symbol];
        if (!engine) continue;
        const bar = candleAtTime(st0.allCandles[symbol], curTime);
        if (bar) {
          const trades = engine.processCandle(bar);
          for (const trade of trades) {
            engineRegistry.accountTracker?.recordTrade(
              trade,
              sessionDateKeyForConfig(trade.exitTime ?? trade.entryTime, st0.config),
              remainingOpenPnlAcrossEngines(),
            );
          }
        }
        if (engine.openPositions.length > 0) anyOpen = true;
        totalOpenPnl += engine.openPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
      }
      engineRegistry.accountTracker?.setOpenPnl(totalOpenPnl, curTime, barDateKey, anyOpen, nextCandle.close);
      set((s) => ({ currentTime: curTime, maxSeenTime: Math.max(s.maxSeenTime, curTime) }));
      runTradeScript(curTime, 'post');

      const pendingAlerts = alerts.filter((a) => !a.triggered);
      if (pendingAlerts.length) {
        let fired: PriceAlert | null = null;
        alerts = alerts.map((a) => {
          if (a.triggered) return a;
          const bar = candleAtTime(st0.allCandles[a.symbol], curTime);
          if (!bar) return a;
          const hit = a.direction === 'up' ? bar.high >= a.price : bar.low <= a.price;
          if (!hit) return a;
          fired = fired ?? a;
          return { ...a, triggered: true, triggeredAt: curTime };
        });
        if (fired) {
          const f = fired as PriceAlert;
          alertNotice = { id: uid('alert'), text: `${f.symbol} crossed ${f.price.toFixed(2)}` };
          break;
        }
      }

      if (engineRegistry.accountTracker?.state?.breached || (engineRegistry.accountTracker?.state?.passed && !st0.fundedContinuation)) {
        break;
      }
    }

    set((s) => ({
      currentTime: curTime,
      maxSeenTime: Math.max(s.maxSeenTime, curTime),
      alerts,
      alertNotice,
    }));
    get().updateVisibleCandles();
    get().syncEngineState();
  },

  loadHistory: async (onlySymbols) => {
    try {
      const { config, instruments, allCandles, panes } = get();
      if (!config) return;
      const { loadSymbolCandles } = await import('./data/loader');
      const skipCache = Boolean(config.journalReplay || config.replayTrade);
      const targets = onlySymbols?.length ? onlySymbols : instruments;
      const days1m = lookbackDays('1m');
      const days1h = lookbackDays('4h');
      const days1d = lookbackDays('1D');

      await Promise.all(targets.map(async (symbol) => {
        const first = (allCandles[symbol] || [])[0]?.time;
        if (!first) return;
        const firstHourBucket = Math.floor(first / 3600) * 3600;
        const firstDayBucket = Math.floor(first / 86400) * 86400;
        const start1mIso = new Date((first - days1m * 86400) * 1000).toISOString();
        const end1mIso = new Date(first * 1000).toISOString();
        const start1dIso = new Date((firstDayBucket - days1d * 86400) * 1000).toISOString();
        const end1dIso = new Date(firstDayBucket * 1000).toISOString();
        const needsHourly = panes.some((p) => p.symbol === symbol && timeframeToSeconds(p.timeframe) >= 3600 && timeframeToSeconds(p.timeframe) < 86400);

        const [res1m, res1d, res1h] = await Promise.all([
          loadSymbolCandles(symbol, '1m', start1mIso, end1mIso, { skipCache }),
          loadSymbolCandles(symbol, '1D', start1dIso, end1dIso, { skipCache }),
          needsHourly
            ? loadSymbolCandles(
                symbol,
                '1h',
                new Date((firstHourBucket - days1h * 86400) * 1000).toISOString(),
                new Date(firstHourBucket * 1000).toISOString(),
                { skipCache },
              )
            : Promise.resolve(null),
        ]);

        // Session may have moved on (day navigation) while we waited.
        if ((get().allCandles[symbol] || [])[0]?.time !== first) return;
        set(s => ({
          historyCandles: {
            ...s.historyCandles,
            [symbol]: mergeCandlesUnique(res1m.candles.filter(c => c.time < first), s.historyCandles[symbol] || []),
          },
          dailyHistoryCandles: {
            ...s.dailyHistoryCandles,
            [symbol]: mergeCandlesUnique(res1d.candles.filter(c => c.time < firstDayBucket), s.dailyHistoryCandles[symbol] || []),
          },
          ...(res1h ? {
            hourlyHistoryCandles: {
              ...s.hourlyHistoryCandles,
              [symbol]: mergeCandlesUnique(res1h.candles.filter(c => c.time < firstHourBucket), s.hourlyHistoryCandles[symbol] || []),
            },
          } : {}),
        }));
      }));
    } catch {
      /* context bars are optional — a failed fetch must never break the replay */
    }
  },

  loadMoreHistory: async (symbol, timeframe) => {
    try {
      const st = get();
      if (!symbol || !st.config) return;
      const secs = timeframeToSeconds(timeframe);
      if (secs < 60) return;
      const tier: '1m' | '1h' | '1D' = secs >= 86400 ? '1D' : secs >= 3600 ? '1h' : '1m';
      const key = `${symbol}:${tier}`;
      if (st.historyLoadingMore[key] || st.historyExhausted[key]) return;

      const anchorFirst = (st.allCandles[symbol] || [])[0]?.time;
      if (!anchorFirst) return;

      const existing = tier === '1D'
        ? (st.dailyHistoryCandles[symbol] || [])
        : tier === '1h'
          ? (st.hourlyHistoryCandles[symbol] || [])
          : (st.historyCandles[symbol] || []);

      const defaultEnd = tier === '1D'
        ? Math.floor(anchorFirst / 86400) * 86400
        : tier === '1h'
          ? Math.floor(anchorFirst / 3600) * 3600
          : anchorFirst;
      const endSec = existing.length > 0 ? existing[0].time : defaultEnd;
      const stepDays = tier === '1D' ? 3650 : tier === '1h' ? 365 : 14;
      const startSec = Math.max(0, endSec - stepDays * 86400);
      if (startSec >= endSec) {
        set(s => ({ historyExhausted: { ...s.historyExhausted, [key]: true } }));
        return;
      }

      set(s => ({ historyLoadingMore: { ...s.historyLoadingMore, [key]: true } }));
      const { loadSymbolCandles } = await import('./data/loader');
      const skipCache = Boolean(st.config.journalReplay || st.config.replayTrade);
      const res = await loadSymbolCandles(
        symbol,
        tier,
        new Date(startSec * 1000).toISOString(),
        new Date(endSec * 1000).toISOString(),
        { skipCache },
      );

      // Abort if session moved to another day while loading.
      if ((get().allCandles[symbol] || [])[0]?.time !== anchorFirst) {
        set(s => ({ historyLoadingMore: { ...s.historyLoadingMore, [key]: false } }));
        return;
      }

      const older = res.candles.filter((c) => c.time < endSec);
      if (older.length === 0) {
        set(s => ({
          historyLoadingMore: { ...s.historyLoadingMore, [key]: false },
          historyExhausted: { ...s.historyExhausted, [key]: true },
        }));
        return;
      }

      set(s => {
        if (tier === '1D') {
          return {
            dailyHistoryCandles: { ...s.dailyHistoryCandles, [symbol]: mergeCandlesUnique(older, s.dailyHistoryCandles[symbol] || []) },
            historyLoadingMore: { ...s.historyLoadingMore, [key]: false },
          };
        }
        if (tier === '1h') {
          return {
            hourlyHistoryCandles: { ...s.hourlyHistoryCandles, [symbol]: mergeCandlesUnique(older, s.hourlyHistoryCandles[symbol] || []) },
            historyLoadingMore: { ...s.historyLoadingMore, [key]: false },
          };
        }
        return {
          historyCandles: { ...s.historyCandles, [symbol]: mergeCandlesUnique(older, s.historyCandles[symbol] || []) },
          historyLoadingMore: { ...s.historyLoadingMore, [key]: false },
        };
      });
    } catch {
      const secs = timeframeToSeconds(timeframe);
      const tier = secs >= 86400 ? '1D' : secs >= 3600 ? '1h' : '1m';
      set(s => ({ historyLoadingMore: { ...s.historyLoadingMore, [`${symbol}:${tier}`]: false } }));
    }
  },

  navigateNextDay: async () => {
    const state = get();
    if (!state.config || isSessionFailed(state.status, state.accountState)) return;
    if (!state.dailyWindow.fullDay) {
      const candles = state.allCandles[state.activeInstrument] || [];
      const nextStart = findAdjacentWindowSessionStart(candles, state.currentTime, 1, state.dailyWindow);
      if (nextStart !== null) {
        clearAllLiveTicks();
        if (state.dailyWindow.flattenAtEnd && state.currentTime > 0) {
          flattenOpenPositionsAtTime(state.instruments, state.allCandles, state.currentTime);
        }
        set((s) => ({
          playing: false,
          currentTime: nextStart,
          maxSeenTime: Math.max(s.maxSeenTime, nextStart),
          killZoneTransition: {
            id: uid('kz'),
            label: formatWindowTransitionToast(nextStart, state.dailyWindow),
            zoneName: formatTimeWindowCompact(state.dailyWindow),
            color: '#D8B36A',
          },
        }));
        get().updateVisibleCandles();
        get().syncEngineState();
        return;
      }
    }
    const session = state.config.sessionId === 'custom' ? state.config.customSession : undefined;
    const startTime = !state.dailyWindow.fullDay ? state.dailyWindow.startTime : session?.startTime || '09:30';
    const endTime = !state.dailyWindow.fullDay ? state.dailyWindow.endTime : session?.endTime || '16:00';
    const currentDateKey = state.currentTime
      ? utcToNyDateKey(state.currentTime)
      : state.config.periodStartUtc?.slice(0, 10) || '';
    const nextSession = navigateToNextSession(currentDateKey, startTime, endTime);
    if (!nextSession) return;

    // Check if within config's end date
    const periodEndSec = state.config.periodEndUtc
      ? Math.floor(new Date(state.config.periodEndUtc).getTime() / 1000)
      : Infinity;
    if (nextSession.startUtc > periodEndSec) return;

    // Fetch base 1m data for the new day before wiping current context/sub-minute data
    clearAllLiveTicks();
    set({ dataLoading: true, playing: false });
    const syms = state.instruments;
    const { loadSymbolCandles } = await import('./data/loader');
    const newStartUtc = new Date(nextSession.startUtc * 1000).toISOString();
    const newEndUtc = new Date(nextSession.endUtc * 1000).toISOString();

    const results = await Promise.all(
      syms.map((symbol) => loadSymbolCandles(symbol, '1m', newStartUtc, newEndUtc)),
    );
    const failed = results.filter((r) => r.candles.length === 0);
    const anchor = results.find((r) => r.candles.length > 0);
    if (anchor) {
      // Replace every symbol (empty ones too) so no symbol shows another day's candles.
      for (const r of results) get().setCandleData(r.symbol, r.candles);
      set((s) => ({
        currentTime: anchor.candles[0].time,
        maxSeenTime: Math.max(s.maxSeenTime, anchor.candles[0].time),
        dataLoading: false,
        dataError: null,
        dataWarning: failed.length ? failed.map((r) => r.error).join(' ') : (results.find((r) => r.warning)?.warning ?? null),
        status: 'paused',
        historyCandles: {},
        hourlyHistoryCandles: {},
        dailyHistoryCandles: {},
        historyLoadingMore: {},
        historyExhausted: {},
        subCandles: {},
        tradeScript: get().tradeScript === 'done' ? 'done' : 'off',
      }));
      get().updateVisibleCandles();
      for (const p of get().panes) {
        if (timeframeToSeconds(p.timeframe) < 60) void get().ensureSubCandles(p.symbol, p.timeframe);
      }
      void get().saveSession();
      void get().loadHistory();
    } else {
      // Keep the day the user is on; explain why we didn't move (weekend, holiday, no data).
      set({ dataLoading: false, dataWarning: results[0]?.error ?? 'No data for that session.' });
    }
  },

  navigatePrevDay: async () => {
    const state = get();
    if (!state.config || isSessionFailed(state.status, state.accountState)) return;
    if (!state.dailyWindow.fullDay) {
      const candles = state.allCandles[state.activeInstrument] || [];
      const prevStart = findAdjacentWindowSessionStart(candles, state.currentTime, -1, state.dailyWindow);
      if (prevStart !== null) {
        clearAllLiveTicks();
        set((s) => ({
          playing: false,
          currentTime: prevStart,
          maxSeenTime: Math.max(s.maxSeenTime, state.currentTime),
          killZoneTransition: {
            id: uid('kz'),
            label: formatWindowTransitionToast(prevStart, state.dailyWindow),
            zoneName: formatTimeWindowCompact(state.dailyWindow),
            color: '#D8B36A',
          },
        }));
        get().updateVisibleCandles();
        get().syncEngineState();
        return;
      }
    }
    const session = state.config.sessionId === 'custom' ? state.config.customSession : undefined;
    const startTime = !state.dailyWindow.fullDay ? state.dailyWindow.startTime : session?.startTime || '09:30';
    const endTime = !state.dailyWindow.fullDay ? state.dailyWindow.endTime : session?.endTime || '16:00';
    const currentDateKey = state.currentTime
      ? utcToNyDateKey(state.currentTime)
      : state.config.periodStartUtc?.slice(0, 10) || '';
    const prevSession = navigateToPreviousSession(currentDateKey, startTime, endTime);
    if (!prevSession) return;

    const periodStartSec = state.config.periodStartUtc
      ? Math.floor(new Date(state.config.periodStartUtc).getTime() / 1000)
      : 0;
    if (prevSession.endUtc < periodStartSec) return;

    clearAllLiveTicks();
    set({ dataLoading: true, playing: false });
    const syms = state.instruments;
    const { loadSymbolCandles } = await import('./data/loader');
    const newStartUtc = new Date(prevSession.startUtc * 1000).toISOString();
    const newEndUtc = new Date(prevSession.endUtc * 1000).toISOString();

    const results = await Promise.all(
      syms.map((symbol) => loadSymbolCandles(symbol, '1m', newStartUtc, newEndUtc)),
    );
    const failed = results.filter((r) => r.candles.length === 0);
    const anchor = results.find((r) => r.candles.length > 0);
    if (anchor) {
      for (const r of results) get().setCandleData(r.symbol, r.candles);
      set((s) => ({
        currentTime: anchor.candles[0].time,
        maxSeenTime: Math.max(s.maxSeenTime, state.currentTime),
        dataLoading: false,
        dataError: null,
        dataWarning: failed.length ? failed.map((r) => r.error).join(' ') : (results.find((r) => r.warning)?.warning ?? null),
        status: 'paused',
        historyCandles: {},
        hourlyHistoryCandles: {},
        dailyHistoryCandles: {},
        historyLoadingMore: {},
        historyExhausted: {},
        subCandles: {},
        tradeScript: get().tradeScript === 'done' ? 'done' : 'off',
      }));
      get().updateVisibleCandles();
      for (const p of get().panes) {
        if (timeframeToSeconds(p.timeframe) < 60) void get().ensureSubCandles(p.symbol, p.timeframe);
      }
      void get().saveSession();
      void get().loadHistory();
    } else {
      set({ dataLoading: false, dataWarning: results[0]?.error ?? 'No data for that session.' });
    }
  },

  changeTimeframe: (tf) => {
    const st = get();
    st.updatePane(st.activePaneId, { timeframe: tf });
  },

  endSession: () => {
    clearAllLiveTicks();
    set({ playing: false, status: 'completed', showResults: true });
    if (!get().config?.journalReplay && !get().config?.replayTrade) get().saveSession();
  },

  setShowResults: (show) => set({ showResults: show }),

  clearOrderViolation: () => set({ orderViolation: null }),

  continueFundedSimulation: () => {
    engineRegistry.accountTracker?.enableFundedContinuation();
    set({
      fundedContinuation: true,
      status: 'paused',
      showResults: false,
      accountState: engineRegistry.accountTracker?.state ?? get().accountState,
    });
  },

  updateConsistencyRule: async (rule) => {
    const st = get();
    if (!st.config || st.config.accountType !== 'prop' || !st.config.propRules) return;
    const nextConfig: BacktestConfig = {
      ...st.config,
      propRules: {
        ...st.config.propRules,
        consistencyRule: rule ?? undefined,
      },
    };
    engineRegistry.accountTracker?.updateConsistencyRule(rule, st.currentTime);
    const nextAccount = engineRegistry.accountTracker?.state ?? st.accountState;
    const nextStatus: BacktestStatus =
      nextAccount && !nextAccount.breached && !st.fundedContinuation && nextAccount.passed
        ? 'passed'
        : st.status === 'passed' && nextAccount && !nextAccount.passed && !st.fundedContinuation
          ? 'paused'
          : st.status;
    set({
      config: nextConfig,
      accountState: nextAccount,
      status: nextStatus,
    });
    await get().saveSession();
  },

  promoteToFunded: async (fundedPresetId) => {
    const st = get();
    if (!st.config || st.config.accountType !== 'prop' || !st.config.propRules) return;
    if (st.accountState?.breached) return;
    clearAllLiveTicks();

    // Close any lingering evaluation positions cleanly before promoting
    if (st.openPositions.length > 0 && st.currentTime > 0) {
      flattenOpenPositionsAtTime(st.instruments, st.allCandles, st.currentTime, st.config);
    }
    for (const sym of st.instruments) {
      const eng = engineRegistry.orderEngines[sym];
      if (eng) eng.hydrateState({ openPositions: [], pendingOrders: [] });
    }

    const { rules: fundedRules, fundedPreset } = buildFundedAccountRulesFromEval(
      st.config.propRules,
      st.config.startingBalance,
      fundedPresetId,
    );
    const nextConfig: BacktestConfig = {
      ...st.config,
      propRules: fundedRules,
    };

    const nextFundedStage: PersistedFundedState = {
      promoted: true,
      promotedAt: st.currentTime || Math.floor(Date.now() / 1000),
      promotedTradeIndex: st.closedTrades.length,
      fundedPresetId: fundedPreset?.id ?? fundedRules.presetId ?? null,
      payouts: [],
    };

    engineRegistry.accountTracker?.promoteToFunded(
      buildAccountConfig(nextConfig, true),
      nextFundedStage.promotedAt ?? undefined,
    );

    const allClosed: SimTrade[] = [...st.closedTrades];
    for (const sym of st.instruments) {
      const engTrades = engineRegistry.orderEngines[sym]?.closedTrades ?? [];
      for (const t of engTrades) {
        if (!allClosed.some((c) => c.id === t.id)) allClosed.push(t);
      }
    }
    nextFundedStage.promotedTradeIndex = allClosed.length;

    set({
      config: nextConfig,
      closedTrades: allClosed,
      openPositions: [],
      pendingOrders: [],
      fundedContinuation: true,
      fundedStage: nextFundedStage,
      status: 'paused',
      playing: false,
      showResults: false,
      accountState: engineRegistry.accountTracker?.state ?? st.accountState,
    });
    await get().saveSession();
  },

  requestPayout: async (grossAmount) => {
    const st = get();
    if (isSessionFailed(st.status, st.accountState)) {
      return { ok: false, error: 'Account is failed — payouts are disabled.' };
    }
    const tracker = engineRegistry.accountTracker;
    if (!tracker) {
      return { ok: false, error: 'Session account tracker is not initialized.' };
    }
    const res = tracker.requestPayout(
      grossAmount,
      st.currentTime || Math.floor(Date.now() / 1000),
      st.openPositions.length > 0,
    );
    if (!res.ok) return res;

    const currentStage: PersistedFundedState = st.fundedStage ?? {
      promoted: true,
      promotedAt: null,
      promotedTradeIndex: 0,
      fundedPresetId: st.config?.propRules?.presetId ?? null,
      payouts: [],
    };
    const nextStage: PersistedFundedState = {
      ...currentStage,
      promoted: true,
      payouts: [...currentStage.payouts, res.payout],
    };

    set({
      fundedStage: nextStage,
      fundedContinuation: true,
      accountState: tracker.state,
    });
    get().syncEngineState();
    await get().saveSession();
    return res;
  },

  syncPayoutRequests: async (requests) => {
    const st = get();
    if (!st.sessionId || !st.config) return;
    const { mergePayoutRequestLists } = await import('./payout-simulator/lifecycle');
    const currentStage: PersistedFundedState = st.fundedStage ?? {
      promoted: Boolean(st.accountState?.stage === 'funded'),
      promotedAt: null,
      promotedTradeIndex: 0,
      fundedPresetId: st.config.propRules?.presetId ?? null,
      payouts: [],
      payoutRequests: [],
    };
    const prevDeductedIds = new Set(
      (currentStage.payoutRequests ?? [])
        .filter((r) => r.outcome === 'paid' || r.outcome === 'active')
        .map((r) => r.id),
    );
    const merged = mergePayoutRequestLists(requests, currentStage.payoutRequests);
    const nextStage: PersistedFundedState = {
      ...currentStage,
      payoutRequests: merged,
    };
    if (engineRegistry.accountTracker) {
      for (const req of merged) {
        if ((req.outcome === 'paid' || req.outcome === 'active') && !prevDeductedIds.has(req.id)) {
          engineRegistry.accountTracker.applyExternalPayoutDeduction(
            req.grossAmount,
            Math.floor(req.createdAtMs / 1000),
            req.outcome === 'paid' ? req.traderNetUsd : 0,
            req.outcome === 'paid' ? req.firmShareUsd : 0,
          );
        }
      }
    }
    set({ fundedStage: nextStage });
    get().syncEngineState();
    await get().saveSession();
    try {
      const { listBacktestSessions, sessionToSummary } = await import('./persistence');
      const local = await listBacktestSessions();
      set({ sessions: local.map(sessionToSummary) });
    } catch {
      // ignore list refresh failure
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('edgebook:backtest-updated'));
    }
  },

  restartSession: () => {
    const st = get();
    if (!st.config) return;
    clearAllLiveTicks();
    const rawCandles = st.allCandles[st.activeInstrument] ?? [];
    const win = resolveWindowFromConfig(st.config);
    const firstBarTime = (!win.fullDay ? findFirstWindowBar(rawCandles, win) : null) ?? rawCandles[0]?.time ?? 0;
    const preset = presetById(st.config.propRules?.presetId);
    const startsFunded =
      st.config.accountType === 'prop' &&
      (preset?.accountKind === 'funded' || Boolean(st.config.propRules?.payoutPolicy));
    createEnginesForInstruments(st.instruments, st.config, startsFunded);
    scriptPositionId = null;
    set({
      status: 'paused',
      playing: false,
      currentTime: firstBarTime,
      maxSeenTime: firstBarTime,
      rewindBlockedAttempts: 0,
      pendingOrders: [],
      openPositions: [],
      closedTrades: [],
      accountState: engineRegistry.accountTracker?.state ?? null,
      showResults: false,
      fundedContinuation: startsFunded,
      fundedStage: startsFunded
        ? {
            promoted: true,
            promotedAt: null,
            promotedTradeIndex: 0,
            fundedPresetId: st.config.propRules?.presetId ?? null,
            payouts: [],
          }
        : null,
      orderViolation: null,
      skippedWindowNoticeShown: false,
    });
    st.updateVisibleCandles();
    void st.saveSession();
  },

  setKillZone: (patch) => {
    const st = get();
    let next: KillZoneConfig = { ...st.killZone, ...patch };
    if (patch.id && patch.id !== 'off' && patch.id !== 'custom') {
      const preset = presetForKillZone(patch.id);
      if (preset) {
        next = {
          id: preset.id,
          startHHMM: patch.startHHMM ?? preset.startHHMM,
          endHHMM: patch.endHHMM ?? preset.endHHMM,
          timeZone: patch.timeZone ?? preset.timeZone,
        };
      }
    }
    set({ killZone: next });
    // If enabling a Kill Zone while currently outside it, jump immediately to the next matching window.
    if (next.id !== 'off' && st.currentTime > 0 && !isUtcInKillZone(st.currentTime, next)) {
      const candles = st.allCandles[st.activeInstrument] || [];
      const jumpUtc = findNextKillZoneStartUtc(candles, st.currentTime, next);
      if (jumpUtc !== null) {
        clearAllLiveTicks();
        set((s) => ({
          currentTime: jumpUtc,
          maxSeenTime: Math.max(s.maxSeenTime, jumpUtc),
          killZoneTransition: {
            id: uid('kz'),
            label: formatKillZoneDayLabel(jumpUtc, next),
            zoneName: getKillZoneLabel(next),
            color: getKillZoneColor(next),
          },
        }));
        get().updateVisibleCandles();
        get().syncEngineState();
      }
    }
  },

  clearKillZoneTransition: () => set({ killZoneTransition: null }),

  setStatus: (status) => set({ status }),
  setDataLoading: (loading) => set({ dataLoading: loading }),
  setDataError: (error) => set({ dataError: error }),
  setDataWarning: (warning) => set({ dataWarning: warning }),

  reset: () => {
    clearAllLiveTicks();
    engineRegistry.orderEngines = {};
    engineRegistry.accountTracker = null;
    set({
      sessionId: null,
      config: null,
      status: 'ready',
      currentTime: 0,
      maxSeenTime: 0,
      rewindBlockedAttempts: 0,
      playing: false,
      speed: 1,
      clockProgress: 0,
      candleData: {},
      allCandles: {},
      dataResolution: '1m',
      dataLoading: false,
      dataError: null,
      dataWarning: null,
      instruments: [],
      activeInstrument: '',
      pendingOrders: [],
      openPositions: [],
      closedTrades: [],
      fundedContinuation: false,
      orderViolation: null,
      accountState: null,
      drawings: {},
      activeDrawingTool: 'cursor',
      selectedDrawingId: null,
      drawHistory: { past: {}, future: {} },
      alerts: [],
      alertNotice: null,
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      historyLoadingMore: {},
      historyExhausted: {},
      subCandles: {},
      intrabar1sStatus: {},
      symbolLoading: {},
      layout: '1',
      activePaneId: 'pane-1',
      expandedPaneId: null,
      panes: [{ id: 'pane-1', symbol: '', timeframe: '1m', chartType: 'candlestick', scale: { ...DEFAULT_PANE_SCALE } }],
      selectingBar: false,
      killZone: { ...DEFAULT_KILL_ZONE },
      dailyWindow: { ...DEFAULT_DAILY_WINDOW },
      skippedWindowNoticeShown: false,
      killZoneTransition: null,
      showResults: false,
      fundedStage: null,
    });
  },
}));


/* ------------------------------------------------------------------ */
/*  Journal-trade script                                                */
/*                                                                      */
/*  Session opened from a journal entry ("Replay this trade"): when the */
/*  clock reaches the bar containing the trader's entry, execute their  */
/*  REAL entry (price + SL/TP); when it reaches the exit bar, close at  */
/*  their REAL exit price. Runs bar by bar, so jump-to / fast speeds    */
/*  behave exactly like pressing play.                                  */
/* ------------------------------------------------------------------ */
function runTradeScript(barTime: number, phase: 'pre' | 'post'): void {
  const st = useBacktest.getState();
  const ref = st.config?.replayTrade;
  if (!ref || (st.tradeScript !== 'pending' && st.tradeScript !== 'open')) return;
  const symbol = st.config!.instrumentSymbol;
  const engine = engineRegistry.orderEngines[symbol];
  if (!engine) return;
  const bar = candleAtTime(st.allCandles[symbol], barTime);
  if (!bar) return;

  const barSec = timeframeSec(st.dataResolution || '1m');
  const record = (trades: ReturnType<OrderEngine['executeMarket']>) => {
    for (const t of trades) {
      engineRegistry.accountTracker?.recordTrade(
        t,
        sessionDateKeyForConfig(t.exitTime ?? t.entryTime, st.config),
        remainingOpenPnlAcrossEngines(),
      );
    }
  };

  // The exit runs BEFORE the engine processes its bar ('pre'), so a wick on that bar
  // can't stop the trade out at the SL instead of the price the trader really got.
  const exitIfDue = () => {
    if (useBacktest.getState().tradeScript !== 'open' || !barCovers(bar.time, barSec, ref.exitUtc ?? Infinity, null)) return;
    const pos = engine.openPositions.find((p) => p.orderId === scriptPositionId);
    if (pos) {
      const trade = engine.closePosition(pos.orderId, ref.exitPrice ?? bar.close, bar.time);
      if (trade) record([trade]);
    } // else: the real SL/TP already closed it on an earlier bar — nothing left to do.
    scriptPositionId = null;
    // Pause so the result is on screen the moment the trade ends.
    useBacktest.setState({ tradeScript: 'done', playing: false });
  };
  if (phase === 'pre') { exitIfDue(); return; }

  // 1) Entry — only on the bar that contains the entry minute (or right after a data gap).
  if (st.tradeScript === 'pending') {
    const lateOk = Math.max(5 * barSec, 300);
    if (!barCovers(bar.time, barSec, ref.entryUtc, lateOk)) return;
    const price = ref.entryPrice ?? bar.close;
    record(engine.executeMarket(ref.side, ref.quantity, price, bar.time, ref.stopLoss ?? undefined, ref.takeProfit ?? undefined));
    scriptPositionId = engine.openPositions.at(-1)?.orderId ?? null;
    useBacktest.setState({ tradeScript: ref.exitUtc ? 'open' : 'done' });
  }

  // 2) Exit on the same bar is fine too (scalps that last seconds).
  exitIfDue();
}
