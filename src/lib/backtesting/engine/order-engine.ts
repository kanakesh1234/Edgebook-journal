/* ------------------------------------------------------------------ */
/*  Order execution engine — PHASE 1                                   */
/*                                                                      */
/*  Simulates order fills against historical candle data.               */
/*  Market orders fill IMMEDIATELY at the price you see (the current   */
/*  bar's close — the number on the Buy/Sell buttons). Limit/stop      */
/*  orders are checked against bars that are revealed afterwards.      */
/*  An order in the opposite direction of an open position closes it   */
/*  first (netting, like TradingView / futures prop accounts).         */
/*  Limit orders fill when price touches the limit level.              */
/*  Stop orders activate and fill when price reaches stop level.       */
/*                                                                      */
/*  P&L uses the correct futures contract specification from           */
/*  InstrumentSpec (tick size, tick value, point value).                */
/*  Commission and fees are applied per the instrument spec.           */
/* ------------------------------------------------------------------ */

import type { InstrumentSpec } from '../types';
import type { CandleData } from '../data/types';
import type { OrderSide, OrderType, OrderStatus } from '../types';

export type SimTradeEventType = 'sl_change' | 'tp_change' | 'add' | 'partial_exit';

export interface SimTradeEvent {
  type: SimTradeEventType;
  /** Wall-clock timestamp in epoch milliseconds. */
  at: number;
  /** Simulated market candle timestamp in UTC epoch seconds. */
  marketTime: number;
  oldPrice?: number | null;
  newPrice?: number | null;
  price?: number;
  quantity?: number;
  remainingQty?: number;
  avgEntryAfter?: number;
  realizedPnl?: number;
}

export interface SimOrder {
  id: string;
  symbol: string;
  side: OrderSide;
  type: OrderType;
  quantity: number;
  price: number | null; // limit/stop price, null for market
  stopLoss: number | null;
  takeProfit: number | null;
  status: OrderStatus;
  submittedAt: number; // epoch seconds
  filledAt: number | null;
  filledPrice: number | null;
  cancelledAt: number | null;
  setupId?: string | null;
  setupName?: string | null;
}

export interface SimTrade {
  id: string;
  orderId: string;
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryPrice: number;
  entryTime: number;
  exitPrice: number | null;
  exitTime: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  /**
   * Original stop loss set at entry (or first added after entry).
   * `undefined` on legacy trades recorded before this field existed ("original SL unknown").
   * `null` on trades recorded without any stop loss.
   */
  initialStopLoss?: number | null;
  /** Original take profit set at entry (or first added after entry). Never overwritten. */
  initialTakeProfit?: number | null;
  /** Wall-clock ms when SL was first added AFTER entry (null if set at entry or never set). */
  initialStopLossAddedAt?: number | null;
  /** Market candle UTC epoch sec when SL was first added AFTER entry. */
  initialStopLossAddedMarketTime?: number | null;
  /** Wall-clock ms when TP was first added AFTER entry (null if set at entry or never set). */
  initialTakeProfitAddedAt?: number | null;
  /** Market candle UTC epoch sec when TP was first added AFTER entry. */
  initialTakeProfitAddedMarketTime?: number | null;
  /** Chronological log of SL/TP changes, adds, and partial exits. */
  events?: SimTradeEvent[];
  /** Playbook / strategy setup used for this trade. */
  setupId?: string | null;
  setupName?: string | null;
  /** True when this trade row represents a partial close of a larger position. */
  isPartialExit?: boolean;
  grossPnl: number;
  commission: number;
  fees: number;
  netPnl: number;
  ticks: number;
  points: number;
  durationSeconds: number | null;
  mae: number; // Maximum Adverse Excursion
  mfe: number; // Maximum Favorable Excursion
}

export interface SimPosition {
  symbol: string;
  side: OrderSide;
  quantity: number;
  entryPrice: number;
  entryTime: number;
  stopLoss: number | null;
  takeProfit: number | null;
  initialStopLoss?: number | null;
  initialTakeProfit?: number | null;
  initialStopLossAddedAt?: number | null;
  initialStopLossAddedMarketTime?: number | null;
  initialTakeProfitAddedAt?: number | null;
  initialTakeProfitAddedMarketTime?: number | null;
  events?: SimTradeEvent[];
  setupId?: string | null;
  setupName?: string | null;
  unrealizedPnl: number;
  mae: number;
  mfe: number;
  orderId: string;
}

/** True when a trade predates initialStopLoss tracking and its original SL is unknown. */
export function isOriginalSlUnknown(trade: Pick<SimTrade, 'initialStopLoss'>): boolean {
  return trade.initialStopLoss === undefined;
}

let _nextId = 1;
function genId(prefix: string): string {
  return `${prefix}-${_nextId++}-${Date.now().toString(36)}`;
}

/**
 * Calculate P&L for a futures trade using the contract spec.
 * P&L = (exitPrice - entryPrice) * (pointValue / 1) * quantity * direction
 * where direction = 1 for long, -1 for short
 */
export function calculateFuturesPnl(
  entryPrice: number,
  exitPrice: number,
  quantity: number,
  side: OrderSide,
  spec: InstrumentSpec,
): { grossPnl: number; points: number; ticks: number; commission: number; fees: number; netPnl: number } {
  const direction = side === 'buy' ? 1 : -1;
  const points = (exitPrice - entryPrice) * direction;
  const ticks = Math.round(points / spec.tickSize);
  const grossPnl = points * spec.pointValue * quantity;
  const commission = spec.commissionPerContract * quantity;
  const fees = spec.feesPerContract * quantity;
  // Commission applies to both entry and exit (round turn)
  const netPnl = grossPnl - (commission + fees) * 2;
  return { grossPnl, points, ticks, commission: commission * 2, fees: fees * 2, netPnl };
}

/**
 * Order execution engine. Processes pending orders against candle data.
 */
export class OrderEngine {
  private _pendingOrders: SimOrder[] = [];
  private _filledOrders: SimOrder[] = [];
  private _openPositions: SimPosition[] = [];
  private _closedTrades: SimTrade[] = [];
  private _spec: InstrumentSpec;

  constructor(spec: InstrumentSpec) {
    this._spec = spec;
  }

  get pendingOrders(): SimOrder[] { return this._pendingOrders.map(o => ({ ...o })); }
  get filledOrders(): SimOrder[] { return this._filledOrders.map(o => ({ ...o })); }
  get openPositions(): SimPosition[] {
    return this._openPositions.map(p => ({
      ...p,
      ...(p.events ? { events: p.events.map(e => ({ ...e })) } : {}),
    }));
  }
  get closedTrades(): SimTrade[] {
    return this._closedTrades.map(t => ({
      ...t,
      ...(t.events ? { events: t.events.map(e => ({ ...e })) } : {}),
    }));
  }

  /**
   * Restore open positions, pending orders, and closed trades when re-opening a persisted session.
   * Never backfills or guesses `initialStopLoss` / `initialTakeProfit` on legacy records —
   * if `initialStopLoss` is `undefined`, it stays `undefined` ("original SL unknown").
   */
  hydrateState(state: {
    openPositions?: SimPosition[];
    pendingOrders?: SimOrder[];
    closedTrades?: SimTrade[];
  }): void {
    this._openPositions = (state.openPositions ?? []).map(p => ({
      ...p,
      ...(p.events ? { events: p.events.map(e => ({ ...e })) } : {}),
    }));
    this._pendingOrders = (state.pendingOrders ?? []).map(o => ({ ...o }));
    if (state.closedTrades !== undefined) {
      this._closedTrades = state.closedTrades.map(t => ({
        ...t,
        ...(t.events ? { events: t.events.map(e => ({ ...e })) } : {}),
      }));
    }
  }

  /** Submit a new order. Market orders fill on the next candle. */
  submitOrder(
    side: OrderSide,
    type: OrderType,
    quantity: number,
    currentTime: number,
    price?: number,
    stopLoss?: number,
    takeProfit?: number,
    setup?: { setupId?: string | null; setupName?: string | null },
  ): SimOrder {
    const order: SimOrder = {
      id: genId('ord'),
      symbol: this._spec.symbol,
      side,
      type,
      quantity,
      price: price ?? null,
      stopLoss: stopLoss ?? null,
      takeProfit: takeProfit ?? null,
      status: 'pending',
      submittedAt: currentTime,
      filledAt: null,
      filledPrice: null,
      cancelledAt: null,
      setupId: setup?.setupId ?? null,
      setupName: setup?.setupName ?? null,
    };
    this._pendingOrders.push(order);
    return order;
  }

  /** Cancel a pending order. */
  cancelOrder(orderId: string, currentTime: number): boolean {
    const idx = this._pendingOrders.findIndex(o => o.id === orderId);
    if (idx === -1) return false;
    const order = this._pendingOrders[idx];
    order.status = 'cancelled';
    order.cancelledAt = currentTime;
    this._pendingOrders.splice(idx, 1);
    return true;
  }

  /**
   * Execute a market order RIGHT NOW at `price` (the current bar's close, i.e.
   * the price shown on the Buy/Sell buttons).
   *
   * Netting: an order against an open position first closes it (FIFO, partial
   * closes supported) and only the remainder opens a new position, so
   * Buy-then-Sell flattens instead of leaving a hedged long + short.
   * Returns the trades realised by closing opposite exposure.
   */
  executeMarket(
    side: OrderSide,
    quantity: number,
    price: number,
    time: number,
    stopLoss?: number,
    takeProfit?: number,
    setup?: { setupId?: string | null; setupName?: string | null },
  ): SimTrade[] {
    const order: SimOrder = {
      id: genId('ord'),
      symbol: this._spec.symbol,
      side,
      type: 'market',
      quantity,
      price: null,
      stopLoss: stopLoss ?? null,
      takeProfit: takeProfit ?? null,
      status: 'filled',
      submittedAt: time,
      filledAt: time,
      filledPrice: price,
      cancelledAt: null,
      setupId: setup?.setupId ?? null,
      setupName: setup?.setupName ?? null,
    };
    this._filledOrders.push(order);
    return this.applyFill(order, price, time);
  }

  /** Re-mark every open position to `price` (no SL/TP checks, no fills). */
  markToMarket(price: number): void {
    for (const pos of this._openPositions) {
      const dir = pos.side === 'buy' ? 1 : -1;
      pos.unrealizedPnl = (price - pos.entryPrice) * dir * this._spec.pointValue * pos.quantity;
    }
  }

  /** Total unrealised P&L of all open positions (as of the last mark). */
  get openPnl(): number {
    return this._openPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  }

  /**
   * Apply a fill: close opposite positions first (FIFO), open a new position
   * with whatever quantity is left. Returns trades realised by the closes.
   * Logs `'partial_exit'` events on partial closes and `'add'` events when
   * scaling into an existing same-direction position.
   */
  private applyFill(order: SimOrder, fillPrice: number, time: number): SimTrade[] {
    const trades: SimTrade[] = [];
    const roundQty = (q: number) => Math.round(q * 1e6) / 1e6;
    const QTY_EPS = 1e-8;
    let remaining = roundQty(order.quantity);
    const wallNow = Date.now();

    const opposing = this._openPositions
      .filter(p => p.side !== order.side)
      .sort((a, b) => a.entryTime - b.entryTime);
    for (const pos of opposing) {
      if (remaining <= QTY_EPS) break;
      const closeQty = roundQty(Math.min(pos.quantity, remaining));
      const isPartial = closeQty < pos.quantity - QTY_EPS;
      const remainQty = isPartial ? roundQty(pos.quantity - closeQty) : 0;

      if (isPartial) {
        const previewPnl = calculateFuturesPnl(pos.entryPrice, fillPrice, closeQty, pos.side, this._spec);
        const partialEv: SimTradeEvent = {
          type: 'partial_exit',
          at: wallNow,
          marketTime: time,
          price: fillPrice,
          quantity: closeQty,
          remainingQty: remainQty,
          realizedPnl: previewPnl.netPnl,
        };
        if (!pos.events) pos.events = [];
        pos.events.push(partialEv);
      }

      const trade = this.createTrade(pos, fillPrice, time, closeQty, isPartial);
      trades.push(trade);
      this._closedTrades.push(trade);
      if (!isPartial) {
        this._openPositions = this._openPositions.filter(p => p !== pos);
      } else {
        const ratio = remainQty / pos.quantity;
        pos.quantity = remainQty;
        pos.mae *= ratio;
        pos.mfe *= ratio;
        pos.unrealizedPnl *= ratio;
      }
      remaining = roundQty(remaining - closeQty);
    }

    if (remaining > QTY_EPS) {
      const sameSide = this._openPositions.filter(p => p.side === order.side);
      const newEvents: SimTradeEvent[] = [];
      if (sameSide.length > 0) {
        const prevQty = sameSide.reduce((s, p) => s + p.quantity, 0);
        const prevNotional = sameSide.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
        const totalQty = roundQty(prevQty + remaining);
        const avgEntryAfter = totalQty > 0 ? (prevNotional + fillPrice * remaining) / totalQty : fillPrice;
        const addEv: SimTradeEvent = {
          type: 'add',
          at: wallNow,
          marketTime: time,
          price: fillPrice,
          quantity: remaining,
          avgEntryAfter,
        };
        for (const existing of sameSide) {
          if (!existing.events) existing.events = [];
          existing.events.push({ ...addEv });
        }
        newEvents.push({ ...addEv });
      }

      this._openPositions.push({
        symbol: order.symbol,
        side: order.side,
        quantity: remaining,
        entryPrice: fillPrice,
        entryTime: time,
        stopLoss: order.stopLoss,
        takeProfit: order.takeProfit,
        initialStopLoss: order.stopLoss,
        initialTakeProfit: order.takeProfit,
        initialStopLossAddedAt: null,
        initialStopLossAddedMarketTime: null,
        initialTakeProfitAddedAt: null,
        initialTakeProfitAddedMarketTime: null,
        events: newEvents,
        setupId: order.setupId ?? null,
        setupName: order.setupName ?? null,
        unrealizedPnl: 0,
        mae: 0,
        mfe: 0,
        orderId: order.id,
      });
    }
    return trades;
  }

  /**
   * Modify the stop loss and/or take profit of an open position (e.g. from
   * dragging its line on the chart). Pass `null` to remove a level, pass
   * `undefined` to leave it unchanged.
   *
   * - `initialStopLoss` / `initialTakeProfit` are saved ONCE and never overwritten.
   * - If SL/TP was absent at entry (`null`) and added later, we record when
   *   (`initialStopLossAddedAt`, `initialStopLossAddedMarketTime`).
   * - Legacy positions with `initialStopLoss === undefined` are never backfilled.
   * - Every change is appended to `pos.events` with wall-clock time, market time,
   *   old price, and new price.
   */
  updatePositionRisk(
    positionOrderId: string,
    updates: { stopLoss?: number | null; takeProfit?: number | null },
    meta?: { marketTime?: number; wallTime?: number },
  ): boolean {
    const pos = this._openPositions.find(p => p.orderId === positionOrderId);
    if (!pos) return false;
    const at = meta?.wallTime ?? Date.now();
    const marketTime = meta?.marketTime ?? pos.entryTime;

    if (updates.stopLoss !== undefined) {
      const oldPrice = pos.stopLoss;
      const newPrice = updates.stopLoss;
      if (oldPrice !== newPrice) {
        if (pos.initialStopLoss === null && newPrice !== null) {
          pos.initialStopLoss = newPrice;
          pos.initialStopLossAddedAt = at;
          pos.initialStopLossAddedMarketTime = marketTime;
        }
        if (!pos.events) pos.events = [];
        pos.events.push({
          type: 'sl_change',
          at,
          marketTime,
          oldPrice,
          newPrice,
        });
        pos.stopLoss = newPrice;
      }
    }

    if (updates.takeProfit !== undefined) {
      const oldPrice = pos.takeProfit;
      const newPrice = updates.takeProfit;
      if (oldPrice !== newPrice) {
        if (pos.initialTakeProfit === null && newPrice !== null) {
          pos.initialTakeProfit = newPrice;
          pos.initialTakeProfitAddedAt = at;
          pos.initialTakeProfitAddedMarketTime = marketTime;
        }
        if (!pos.events) pos.events = [];
        pos.events.push({
          type: 'tp_change',
          at,
          marketTime,
          oldPrice,
          newPrice,
        });
        pos.takeProfit = newPrice;
      }
    }

    return true;
  }

  /**
   * Modify a still-pending order — its trigger price (limit/stop) and/or
   * its attached stop loss / take profit — before it fills.
   */
  updatePendingOrder(
    orderId: string,
    updates: { price?: number; stopLoss?: number | null; takeProfit?: number | null },
  ): boolean {
    const order = this._pendingOrders.find(o => o.id === orderId);
    if (!order) return false;
    if (updates.price !== undefined) order.price = updates.price;
    if (updates.stopLoss !== undefined) order.stopLoss = updates.stopLoss;
    if (updates.takeProfit !== undefined) order.takeProfit = updates.takeProfit;
    return true;
  }

  /** Close an open position at the given price. */
  closePosition(positionOrderId: string, exitPrice: number, exitTime: number): SimTrade | null {
    const idx = this._openPositions.findIndex(p => p.orderId === positionOrderId);
    if (idx === -1) return null;
    const pos = this._openPositions[idx];
    this._openPositions.splice(idx, 1);
    const trade = this.createTrade(pos, exitPrice, exitTime);
    this._closedTrades.push(trade);
    return trade;
  }

  /**
   * Process pending orders and open positions against a new candle.
   * Call this each time the clock advances.
   * Returns newly created trades from fills + SL/TP closures.
   */
  processCandle(candle: CandleData): SimTrade[] {
    const trades: SimTrade[] = [];

    // 1. Process pending orders
    const remaining: SimOrder[] = [];
    for (const order of this._pendingOrders) {
      const fillPrice = this.checkFill(order, candle);
      if (fillPrice !== null) {
        order.status = 'filled';
        order.filledAt = candle.time;
        order.filledPrice = fillPrice;
        this._filledOrders.push(order);

        // Close opposite exposure first, then open the remainder.
        trades.push(...this.applyFill(order, fillPrice, candle.time));
      } else {
        remaining.push(order);
      }
    }
    this._pendingOrders = remaining;

    // 2. Update open positions and check SL/TP
    const slTpTrades: SimTrade[] = [];
    const closedPositions: SimPosition[] = [];
    for (const pos of this._openPositions) {
      // Update unrealized P&L
      const dir = pos.side === 'buy' ? 1 : -1;
      const unrealizedPoints = (candle.close - pos.entryPrice) * dir;
      pos.unrealizedPnl = unrealizedPoints * this._spec.pointValue * pos.quantity;

      // Update MAE/MFE
      const adversePrice = pos.side === 'buy' ? candle.low : candle.high;
      const favorablePrice = pos.side === 'buy' ? candle.high : candle.low;
      const adversePoints = (adversePrice - pos.entryPrice) * dir;
      const favorablePoints = (favorablePrice - pos.entryPrice) * dir;
      pos.mae = Math.min(pos.mae, adversePoints * this._spec.pointValue * pos.quantity);
      pos.mfe = Math.max(pos.mfe, favorablePoints * this._spec.pointValue * pos.quantity);

      // Check stop loss
      if (pos.stopLoss !== null) {
        const slHit = pos.side === 'buy'
          ? candle.low <= pos.stopLoss
          : candle.high >= pos.stopLoss;
        if (slHit) {
          const t = this.createTrade(pos, pos.stopLoss, candle.time);
          trades.push(t); slTpTrades.push(t);
          closedPositions.push(pos);
          continue;
        }
      }

      // Check take profit
      if (pos.takeProfit !== null) {
        const tpHit = pos.side === 'buy'
          ? candle.high >= pos.takeProfit
          : candle.low <= pos.takeProfit;
        if (tpHit) {
          const t = this.createTrade(pos, pos.takeProfit, candle.time);
          trades.push(t); slTpTrades.push(t);
          closedPositions.push(pos);
          continue;
        }
      }
    }

    // Remove closed positions
    this._openPositions = this._openPositions.filter(p => !closedPositions.includes(p));

    // Record SL/TP closures (netting closes were recorded in applyFill).
    this._closedTrades.push(...slTpTrades);

    return trades;
  }

  /** Determine fill price based on order type and candle data. */
  private checkFill(order: SimOrder, candle: CandleData): number | null {
    switch (order.type) {
      case 'market':
        // Market orders fill at the candle's open price
        return candle.open;

      case 'limit': {
        if (order.price === null) return null;
        // Buy limit fills if price dips to or below the limit
        if (order.side === 'buy' && candle.low <= order.price) return order.price;
        // Sell limit fills if price rises to or above the limit
        if (order.side === 'sell' && candle.high >= order.price) return order.price;
        return null;
      }

      case 'stop': {
        if (order.price === null) return null;
        // Buy stop fills if price rises to or above the stop
        if (order.side === 'buy' && candle.high >= order.price) return order.price;
        // Sell stop fills if price drops to or below the stop
        if (order.side === 'sell' && candle.low <= order.price) return order.price;
        return null;
      }

      case 'stop-limit': {
        // Simplified: treat as stop for Phase 1
        if (order.price === null) return null;
        if (order.side === 'buy' && candle.high >= order.price) return order.price;
        if (order.side === 'sell' && candle.low <= order.price) return order.price;
        return null;
      }

      default:
        return null;
    }
  }

  private createTrade(
    pos: SimPosition,
    exitPrice: number,
    exitTime: number,
    quantity: number = pos.quantity,
    isPartialExit?: boolean,
  ): SimTrade {
    const pnl = calculateFuturesPnl(
      pos.entryPrice, exitPrice, quantity, pos.side, this._spec,
    );
    return {
      id: genId('trd'),
      orderId: pos.orderId,
      symbol: pos.symbol,
      side: pos.side,
      quantity,
      entryPrice: pos.entryPrice,
      entryTime: pos.entryTime,
      exitPrice,
      exitTime,
      stopLoss: pos.stopLoss,
      takeProfit: pos.takeProfit,
      ...(pos.initialStopLoss !== undefined ? { initialStopLoss: pos.initialStopLoss } : {}),
      ...(pos.initialTakeProfit !== undefined ? { initialTakeProfit: pos.initialTakeProfit } : {}),
      ...(pos.initialStopLossAddedAt !== undefined ? { initialStopLossAddedAt: pos.initialStopLossAddedAt } : {}),
      ...(pos.initialStopLossAddedMarketTime !== undefined ? { initialStopLossAddedMarketTime: pos.initialStopLossAddedMarketTime } : {}),
      ...(pos.initialTakeProfitAddedAt !== undefined ? { initialTakeProfitAddedAt: pos.initialTakeProfitAddedAt } : {}),
      ...(pos.initialTakeProfitAddedMarketTime !== undefined ? { initialTakeProfitAddedMarketTime: pos.initialTakeProfitAddedMarketTime } : {}),
      ...(pos.events !== undefined ? { events: pos.events.map(e => ({ ...e })) } : {}),
      ...(pos.setupId !== undefined ? { setupId: pos.setupId } : {}),
      ...(pos.setupName !== undefined ? { setupName: pos.setupName } : {}),
      ...(isPartialExit ? { isPartialExit: true } : {}),
      grossPnl: pnl.grossPnl,
      commission: pnl.commission,
      fees: pnl.fees,
      netPnl: pnl.netPnl,
      ticks: pnl.ticks,
      points: pnl.points,
      durationSeconds: exitTime - pos.entryTime,
      mae: pos.mae,
      mfe: pos.mfe,
    };
  }

  /** Reset all state. */
  reset(): void {
    this._pendingOrders = [];
    this._filledOrders = [];
    this._openPositions = [];
    this._closedTrades = [];
  }
}
