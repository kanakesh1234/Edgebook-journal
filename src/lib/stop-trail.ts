import type {
  JournalEntry,
  ProfitLeftReason,
  StopAdjustment,
  StopAdjustmentKind,
  StopAdjustmentMove,
  StopAdjustmentReason,
  TradeDirection,
} from "./types";
import { uid } from "./utils";

/* ------------------------------------------------------------------ */
/*  Stop-loss & take-profit trail helpers (SL1 -> SL2 -> SL3...)       */
/* ------------------------------------------------------------------ */

export interface StopReasonOption {
  key: StopAdjustmentReason;
  label: string;
  hint: string;
  tone: "good" | "warn" | "bad" | "plain";
}

export const STOP_REASON_OPTIONS: StopReasonOption[] = [
  { key: "breakeven", label: "Protected breakeven", hint: "Removed risk once price moved in your favor.", tone: "good" },
  { key: "trail-structure", label: "Trailed structure", hint: "Moved behind a new swing high/low or FVG.", tone: "good" },
  { key: "lock-profit", label: "Locked in profit", hint: "Secured realized gain near a key level.", tone: "good" },
  { key: "tighten-fear", label: "Tightened out of fear", hint: "Pulled stop closer from discomfort, not structure.", tone: "bad" },
  { key: "widen-room", label: "Gave more room", hint: "Widened stop beyond original invalidation.", tone: "bad" },
  { key: "other", label: "Other reason", hint: "Write a short note for your future self.", tone: "plain" },
];

export const PROFIT_LEFT_REASON_OPTIONS: { key: ProfitLeftReason; label: string; tone: "good" | "bad" | "plain" }[] = [
  { key: "trailed-tight", label: "Trailed SL too tight", tone: "bad" },
  { key: "target-far", label: "Target too far", tone: "bad" },
  { key: "held-reversal", label: "Held through reversal", tone: "bad" },
  { key: "fear-exit", label: "Closed early on fear", tone: "bad" },
  { key: "other", label: "Planned trail / other", tone: "plain" },
];

export function profitLeftReasonOption(key?: ProfitLeftReason | null) {
  if (!key) return null;
  return PROFIT_LEFT_REASON_OPTIONS.find((o) => o.key === key) ?? null;
}

export function stopReasonOption(key?: StopAdjustmentReason): StopReasonOption | null {
  if (!key) return null;
  return STOP_REASON_OPTIONS.find((o) => o.key === key) ?? null;
}

/** Classify how a stop loss moved relative to entry and prior stop. */
export function classifyStopMove(
  direction: TradeDirection | null,
  entryPrice: number | null,
  fromPrice: number | null,
  toPrice: number,
): StopAdjustmentMove {
  if (fromPrice === null) return "initial";
  const eps = Math.max(1e-6, Math.abs(toPrice) * 1e-6);
  if (entryPrice !== null && Math.abs(toPrice - entryPrice) <= eps) {
    return "breakeven";
  }
  if (!direction) {
    return toPrice > fromPrice ? "trail" : "widen";
  }
  const favorable = direction === "long" ? toPrice > fromPrice : toPrice < fromPrice;
  if (!favorable) return "widen";
  if (entryPrice !== null) {
    const pastEntry = direction === "long" ? toPrice > entryPrice : toPrice < entryPrice;
    return pastEntry ? "trail" : "tighten";
  }
  return "trail";
}

export function stopMoveLabel(move?: StopAdjustmentMove): string {
  switch (move) {
    case "initial":
      return "Initial stop";
    case "breakeven":
      return "Moved to breakeven";
    case "trail":
      return "Trailed into profit";
    case "tighten":
      return "Tightened stop";
    case "widen":
      return "Widened stop";
    default:
      return "Adjusted";
  }
}

/** Next label in sequence for a given kind ("SL1", "SL2", ... or "TP1", "TP2", ...). */
export function nextAdjustmentLabel(list: StopAdjustment[], kind: StopAdjustmentKind): string {
  const count = list.filter((a) => a.kind === kind).length;
  return `${kind.toUpperCase()}${count + 1}`;
}

/** Append a new SL or TP adjustment cleanly, ignoring identical repeated prices. */
export function recordPriceAdjustment(
  list: StopAdjustment[],
  args: {
    kind: StopAdjustmentKind;
    toPrice: number;
    direction: TradeDirection | null;
    entryPrice: number | null;
    source?: "tradingview" | "manual";
    at?: number;
  },
): StopAdjustment[] {
  const { kind, toPrice, direction, entryPrice, source = "manual", at = Date.now() } = args;
  if (!Number.isFinite(toPrice) || toPrice <= 0) return list;

  const sameKind = list.filter((a) => a.kind === kind);
  const last = sameKind[sameKind.length - 1] ?? null;
  const eps = Math.max(1e-6, Math.abs(toPrice) * 1e-6);
  if (last && Math.abs(last.toPrice - toPrice) <= eps) {
    return list;
  }

  const fromPrice = last ? last.toPrice : null;
  const move: StopAdjustmentMove =
    kind === "sl"
      ? classifyStopMove(direction, entryPrice, fromPrice, toPrice)
      : fromPrice === null
        ? "initial"
        : "trail";

  const entry: StopAdjustment = {
    id: uid(kind),
    kind,
    label: nextAdjustmentLabel(list, kind),
    fromPrice,
    toPrice,
    move,
    at,
    source,
  };
  return [...list, entry];
}

/** Idempotently merge TradingView settled stopHistory (or scalar stopLoss fallback) without replaying prior steps. */
export function mergeTvStopHistory(
  prev: StopAdjustment[],
  args: {
    stopHistory: Array<{ kind: StopAdjustmentKind; price: number; at: number }>;
    stopLoss: number | null;
    prevFieldSl: number | null;
    direction: TradeDirection | null;
    entryPrice: number | null;
  },
): StopAdjustment[] {
  const { stopHistory, stopLoss, prevFieldSl, direction, entryPrice } = args;
  let base = prev;

  if (stopHistory.length === 0 && prev.filter((a) => a.kind === "sl").length === 0 && prevFieldSl !== null && stopLoss !== null && Math.abs(prevFieldSl - stopLoss) > 1e-6) {
    base = recordPriceAdjustment(base, {
      kind: "sl",
      toPrice: prevFieldSl,
      direction,
      entryPrice,
      source: "tradingview",
    });
  }

  if (stopHistory.length > 0) {
    const seenTvAtByKind: Record<StopAdjustmentKind, number> = { sl: -Infinity, tp: -Infinity };
    const seenKeys = new Set<string>();
    for (const a of base) {
      if (a.source === "tradingview") {
        seenKeys.add(`${a.kind}:${a.at}`);
        if (a.at > seenTvAtByKind[a.kind]) seenTvAtByKind[a.kind] = a.at;
      }
    }
    const ordered = [...stopHistory].sort((a, b) => a.at - b.at);
    for (const h of ordered) {
      const k = `${h.kind}:${h.at}`;
      if (seenKeys.has(k) || h.at <= seenTvAtByKind[h.kind]) continue;
      base = recordPriceAdjustment(base, {
        kind: h.kind,
        toPrice: h.price,
        direction,
        entryPrice,
        source: "tradingview",
        at: h.at,
      });
      seenKeys.add(k);
      if (h.at > seenTvAtByKind[h.kind]) seenTvAtByKind[h.kind] = h.at;
    }
    return base;
  }

  if (stopLoss !== null) {
    base = recordPriceAdjustment(base, {
      kind: "sl",
      toPrice: stopLoss,
      direction,
      entryPrice,
      source: "tradingview",
    });
  }
  return base;
}

/** Points moved in trade-favorable direction (positive = tightened/trailed, negative = widened). */
export function favorableMovePts(
  direction: TradeDirection | null,
  fromPrice: number | null,
  toPrice: number,
): number | null {
  if (fromPrice === null) return null;
  const raw = toPrice - fromPrice;
  if (!direction) return Math.abs(raw);
  return direction === "long" ? raw : -raw;
}

/** Summarize SL adjustments for journal display and ExecutionReview syncing. */
export function summarizeStopTrail(
  adjustments: StopAdjustment[] | undefined,
  direction: TradeDirection | null,
  entryPrice: number | null,
): {
  slSteps: StopAdjustment[];
  tpSteps: StopAdjustment[];
  initialSl: number | null;
  finalSl: number | null;
  movedCount: number;
  trailedPts: number | null;
  summaryText: string | null;
} {
  const all = adjustments ?? [];
  const slSteps = all.filter((a) => a.kind === "sl");
  const tpSteps = all.filter((a) => a.kind === "tp");
  const initialSl = slSteps[0]?.toPrice ?? null;
  const finalSl = slSteps[slSteps.length - 1]?.toPrice ?? null;
  const movedCount = Math.max(0, slSteps.length - 1);
  const trailedPts =
    initialSl !== null && finalSl !== null && movedCount > 0
      ? favorableMovePts(direction, initialSl, finalSl)
      : null;

  const trailReasons = slSteps
    .slice(1)
    .map((s) => {
      const opt = stopReasonOption(s.reasonKey);
      const reason = s.note?.trim() || opt?.label || stopMoveLabel(s.move);
      return `${s.label} (${s.toPrice}): ${reason}`;
    });

  const summaryText =
    trailReasons.length > 0
      ? trailReasons.join(" · ")
      : movedCount > 0 && initialSl !== null && finalSl !== null
        ? `Moved stop from ${initialSl} to ${finalSl}${entryPrice !== null && Math.abs(finalSl - entryPrice) < 1e-4 ? " (breakeven)" : ""}`
        : null;

  return { slSteps, tpSteps, initialSl, finalSl, movedCount, trailedPts, summaryText };
}

/* ------------------------------------------------------------------ */
/*  TradingView live snapshot parsing                                  */
/* ------------------------------------------------------------------ */

export interface TradingViewSnapshot {
  instrument?: string | null;
  direction?: TradeDirection | null;
  entryPrice?: number | null;
  exitPrice?: number | null;
  exitOrderType?: "sl" | "tp" | "trailed-sl" | "partial" | "manual" | "unknown" | null;
  exitQty?: number | null;
  partialExits?: Array<{ id?: string; symbol?: string; price: number; qty: number; pnl: number | null; at: number; time?: string | null; kind?: string | null }>;
  linkedHedges?: Array<{ id?: string; symbol: string; rootSymbol?: string; side: TradeDirection; price: number; qty: number; pnl: number | null; pointValue: number; at: number; time?: string | null; kind?: string | null }>;
  realizedPnl?: number | null;
  unrealizedPnl?: number | null;
  netExposure?: {
    primarySymbol: string;
    primaryPointValue: number;
    primaryRemainingQty: number;
    netDollarPerPoint: number;
    netEquivalentPrimaryContracts: number;
  } | null;
  stopLoss?: number | null;
  takeProfit?: number | null;
  buyStop?: number | null;
  sellStop?: number | null;
  buyLimit?: number | null;
  sellLimit?: number | null;
  quantity?: number | null;
  pnl?: number | null;
  livePrice?: number | null;
  entryTime?: string | null;
  exitTime?: string | null;
  entryAt?: number | null;
  justClosed?: boolean;
  maxProfit?: number | null;
  maxProfitPrice?: number | null;
  maxProfitAt?: number | null;
  maxLoss?: number | null;
  maxLossPrice?: number | null;
  maxLossAt?: number | null;
  stopHistory?: Array<{ kind?: "sl" | "tp"; price: number; at: number }>;
  isOpen?: boolean;
  closedAt?: number | null;
  brokerTradeId?: string | null;
  brokerSource?: "tradingview" | "vest";
  fees?: number | null;
  sourceKind?: "position" | "order" | "ticket" | "header" | "bridge";
  capturedAt?: number;
  tradeEvents?: import("./trade-lifecycle").TradeLifecycleEvent[];
  pricePath?: import("./trade-lifecycle").PriceSample[];
  postExitPath?: import("./trade-lifecycle").PriceSample[];
  postExitWindowMinutes?: number;
}

/** Infer exit reason (TP, Trailed SL, SL, Breakeven, Manual) from exit price vs levels and source execution reason. */
export function inferExitReason(args: {
  exitPrice: number | null;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  stopAdjustments?: StopAdjustment[];
  sourceReason?: string | null;
}): { exitReason: NonNullable<JournalEntry["exitReason"]>; exitLinkedStopId: string | null } | null {
  const { exitPrice, entryPrice, stopLoss, takeProfit, stopAdjustments, sourceReason } = args;
  if (exitPrice == null || !Number.isFinite(exitPrice)) return null;

  const ref = Math.max(1, Math.abs(exitPrice));
  const tol = Math.max(0.25, ref * 0.0008); // ~0.08% or 0.25 pt fill slippage tolerance
  const slSteps = (stopAdjustments ?? []).filter((a) => a.kind === "sl");
  const lastSl = slSteps[slSteps.length - 1] ?? null;

  if (sourceReason === "tp") {
    return { exitReason: "tp", exitLinkedStopId: null };
  }
  if (sourceReason === "trailed-sl") {
    return { exitReason: slSteps.length > 1 ? "trailed-sl" : "sl", exitLinkedStopId: lastSl?.id ?? null };
  }
  if (sourceReason === "sl") {
    return { exitReason: slSteps.length > 1 ? "trailed-sl" : "sl", exitLinkedStopId: lastSl?.id ?? null };
  }

  if (takeProfit != null && Math.abs(exitPrice - takeProfit) <= tol) {
    return { exitReason: "tp", exitLinkedStopId: null };
  }

  if (lastSl && Math.abs(exitPrice - lastSl.toPrice) <= tol) {
    return {
      exitReason: slSteps.length > 1 ? "trailed-sl" : "sl",
      exitLinkedStopId: lastSl.id,
    };
  }

  if (stopLoss != null && Math.abs(exitPrice - stopLoss) <= tol) {
    return {
      exitReason: slSteps.length > 1 ? "trailed-sl" : "sl",
      exitLinkedStopId: lastSl?.id ?? null,
    };
  }

  if (entryPrice != null && Math.abs(exitPrice - entryPrice) <= tol) {
    return { exitReason: "breakeven", exitLinkedStopId: null };
  }

  return { exitReason: "manual", exitLinkedStopId: null };
}

/** Compare peak unrealized profit achieved vs. realized closed P&L. */
export function computePeakCapture(
  maxProfit: number | null | undefined,
  closedPnl: number | null | undefined,
): { maxProfit: number; closedPnl: number; gaveBack: number; capturePct: number | null } | null {
  if (maxProfit == null || !Number.isFinite(maxProfit) || maxProfit <= 0) return null;
  const closed = closedPnl != null && Number.isFinite(closedPnl) ? closedPnl : 0;
  const gaveBack = Math.max(0, Math.round((maxProfit - closed) * 100) / 100);
  const capturePct = Math.round(Math.max(0, Math.min(100, (closed / maxProfit) * 100)));
  return { maxProfit, closedPnl: closed, gaveBack, capturePct };
}

/** Normalize TradingView ticker text (e.g. "MNQ1!", "CME_MINI:MNQ1!", "NQH2026") to concise symbol. */
export function normalizeTvSymbol(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let s = raw.trim().toUpperCase();
  if (!s) return null;
  if (s.includes(":")) s = s.split(":").pop() ?? s;
  s = s.replace(/\s+/g, "");
  // Strip continuous-contract suffix "1!" / "2!" cleanly
  s = s.replace(/[12]!$/, "");
  // Keep valid ticker characters only
  s = s.replace(/[^A-Z0-9._/-]/g, "");
  return s.length >= 1 && s.length <= 18 ? s : null;
}

export const FUTURES_POINT_VALUES: Record<string, number> = {
  MNQ: 2,
  NQ: 20,
  MES: 5,
  ES: 50,
  MYM: 0.5,
  YM: 5,
  M2K: 5,
  RTY: 50,
  MGC: 10,
  GC: 100,
  MCL: 100,
  CL: 1000,
};

/** Normalize a ticker to its root symbol (e.g. "CME_MINI:MNQZ2026" -> "MNQ", "NQ1!" -> "NQ"). */
export function normalizeRootSymbol(raw: string | null | undefined): string | null {
  const ticker = normalizeTvSymbol(raw);
  if (!ticker) return null;
  const root = ticker.replace(/[FGHJKMNQUVXZ]\d{1,4}$/, "");
  return root || ticker;
}

export function pointValueForSymbol(raw: string | null | undefined): number {
  const root = normalizeRootSymbol(raw);
  return root ? (FUTURES_POINT_VALUES[root] ?? 1) : 1;
}

/** Calculate net index-point dollar exposure ($/pt) across a primary position and correlated cross-instrument hedges. */
export function computeExposureWithHedges(args: {
  primarySymbol: string | null | undefined;
  primaryDirection: TradeDirection | null;
  primaryRemainingQty: number;
  hedges: Array<{ symbol: string; side: TradeDirection; qty: number; pointValue?: number }>;
}): {
  primarySymbol: string;
  primaryPointValue: number;
  primaryRemainingQty: number;
  netDollarPerPoint: number;
  netEquivalentPrimaryContracts: number;
} {
  const primaryRoot = normalizeRootSymbol(args.primarySymbol) ?? "UNKNOWN";
  const primaryPt = pointValueForSymbol(primaryRoot);
  const sign = args.primaryDirection === "long" ? 1 : args.primaryDirection === "short" ? -1 : 0;
  const primaryDollarPerPt = sign * Math.max(0, args.primaryRemainingQty) * primaryPt;
  const hedgeDollarPerPt = args.hedges.reduce((sum, h) => {
    const hPt = h.pointValue ?? pointValueForSymbol(h.symbol);
    const hSign = h.side === "long" ? 1 : -1;
    return sum + hSign * Math.max(0, h.qty) * hPt;
  }, 0);
  const netDollarPerPoint = Math.round((primaryDollarPerPt + hedgeDollarPerPt) * 100) / 100;
  const netEquivalentPrimaryContracts = primaryPt > 0 ? Math.round((netDollarPerPoint / primaryPt) * 1000) / 1000 : 0;
  return {
    primarySymbol: primaryRoot,
    primaryPointValue: primaryPt,
    primaryRemainingQty: args.primaryRemainingQty,
    netDollarPerPoint,
    netEquivalentPrimaryContracts,
  };
}

/** Classify an incoming TradingView snapshot against current Step 4 session state. */
export function resolveStep4SyncAction(args: {
  snap: TradingViewSnapshot;
  activeTradeKey: string | null;
  hasClosedSessionTrade: boolean;
}): "open" | "close" | "preserve-closed" | "clear" | "ignore" {
  const { snap, activeTradeKey, hasClosedSessionTrade } = args;
  if (!snap || typeof snap.isOpen !== "boolean") return "ignore";
  const resolved = resolveSnapshotLevels(snap);
  if (snap.isOpen === true && snap.sourceKind === "position" && resolved.entryPrice !== null && resolved.direction !== null) {
    return "open";
  }
  if (snap.isOpen === false && resolved.justClosed && snap.sourceKind === "position" && resolved.exitPrice !== null && activeTradeKey !== null) {
    return "close";
  }
  if (hasClosedSessionTrade) return "preserve-closed";
  return "clear";
}

/** Guard against live polling overwriting an input while the user's caret/focus is inside it. */
export function shouldApplyLiveFieldUpdate(args: {
  activeElementId: string | null | undefined;
  fieldId: string;
  editedManually?: boolean;
  force?: boolean;
}): boolean {
  if (args.activeElementId && args.activeElementId === args.fieldId) return false;
  if (args.force) return true;
  return !args.editedManually;
}

/** Format exact holding duration from actual entry/exit epoch timestamps. */
export function formatHoldDurationMs(entryAt: number | null | undefined, closedAt: number | null | undefined): { minutes: number; label: string } | null {
  if (entryAt == null || closedAt == null || !Number.isFinite(entryAt) || !Number.isFinite(closedAt) || closedAt < entryAt) return null;
  const totalSec = Math.round((closedAt - entryAt) / 1000);
  const minutes = Math.round(totalSec / 60);
  if (totalSec < 60) return { minutes: 0, label: `${totalSec}s` };
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return { minutes, label: h > 0 ? (m > 0 ? `${h}h ${m}m` : `${h}h`) : `${m}m` };
}

/** Derive effective entry/SL/TP numbers from a TradingView snapshot (respecting Buy Stop / Sell Stop). */
export function resolveSnapshotLevels(snap: TradingViewSnapshot): {
  instrument: string | null;
  direction: TradeDirection | null;
  entryPrice: number | null;
  exitPrice: number | null;
  exitOrderType: "sl" | "tp" | "trailed-sl" | "partial" | "manual" | "unknown" | null;
  exitQty: number | null;
  partialExits: Array<{ id?: string; symbol?: string; price: number; qty: number; pnl: number | null; at: number; time?: string | null; kind?: string | null }>;
  linkedHedges: Array<{ id?: string; symbol: string; rootSymbol?: string; side: TradeDirection; price: number; qty: number; pnl: number | null; pointValue: number; at: number; time?: string | null; kind?: string | null }>;
  realizedPnl: number | null;
  unrealizedPnl: number | null;
  netExposure: TradingViewSnapshot["netExposure"];
  entryTime: string | null;
  exitTime: string | null;
  entryAt: number | null;
  closedAt: number | null;
  justClosed: boolean;
  stopLoss: number | null;
  takeProfit: number | null;
  quantity: number | null;
  pnl: number | null;
  maxProfit: number | null;
  maxProfitPrice: number | null;
  maxProfitAt: number | null;
  maxLoss: number | null;
  maxLossPrice: number | null;
  maxLossAt: number | null;
  stopHistory: Array<{ kind: "sl" | "tp"; price: number; at: number }>;
  pendingStopLabel: string | null;
  brokerTradeId: string | null;
  brokerSource: "tradingview" | "vest" | null;
  fees: number | null;
  tradeEvents: import("./trade-lifecycle").TradeLifecycleEvent[];
  pricePath: import("./trade-lifecycle").PriceSample[];
  postExitPath: import("./trade-lifecycle").PriceSample[];
  postExitWindowMinutes: number | null;
} {
  const instrument = normalizeTvSymbol(snap.instrument);
  const direction = snap.direction ?? null;
  const entryPrice = snap.entryPrice ?? null;
  let pendingStopLabel: string | null = null;

  // Never let pending entry stops populate direction or entryPrice when no actual position is open
  if (snap.isOpen && entryPrice != null) {
    if (snap.buyStop != null && direction === "long") {
      pendingStopLabel = `Buy Stop ${snap.buyStop}`;
    } else if (snap.sellStop != null && direction === "short") {
      pendingStopLabel = `Sell Stop ${snap.sellStop}`;
    }
  }

  // Map separate Buy/Sell Stop & Limit orders to SL and TP ONLY when an active position is open
  let stopLoss = snap.stopLoss ?? null;
  let takeProfit = snap.takeProfit ?? null;
  const live = snap.livePrice != null && Number.isFinite(snap.livePrice) ? snap.livePrice : null;
  if (snap.isOpen && entryPrice != null) {
    if (direction === "long") {
      if (stopLoss == null && snap.sellStop != null && Number.isFinite(snap.sellStop)) {
        const belowEntry = snap.sellStop < entryPrice;
        const trailedInProfit = live !== null && snap.sellStop >= entryPrice && snap.sellStop < live;
        if (belowEntry || trailedInProfit) stopLoss = snap.sellStop;
      }
      if (takeProfit == null && snap.sellLimit != null && Number.isFinite(snap.sellLimit) && snap.sellLimit > entryPrice) {
        takeProfit = snap.sellLimit;
      }
    } else if (direction === "short") {
      if (stopLoss == null && snap.buyStop != null && Number.isFinite(snap.buyStop)) {
        const aboveEntry = snap.buyStop > entryPrice;
        const trailedInProfit = live !== null && snap.buyStop <= entryPrice && snap.buyStop > live;
        if (aboveEntry || trailedInProfit) stopLoss = snap.buyStop;
      }
      if (takeProfit == null && snap.buyLimit != null && Number.isFinite(snap.buyLimit) && snap.buyLimit < entryPrice) {
        takeProfit = snap.buyLimit;
      }
    }
  }

  return {
    instrument,
    direction,
    entryPrice,
    exitPrice: snap.exitPrice ?? null,
    exitOrderType: snap.exitOrderType ?? null,
    exitQty: snap.exitQty ?? null,
    partialExits: snap.partialExits ?? [],
    linkedHedges: snap.linkedHedges ?? [],
    realizedPnl: snap.realizedPnl ?? null,
    unrealizedPnl: snap.unrealizedPnl ?? null,
    netExposure: snap.netExposure ?? null,
    entryTime: snap.entryTime ?? null,
    exitTime: snap.exitTime ?? null,
    entryAt: snap.entryAt ?? null,
    closedAt: snap.closedAt ?? null,
    justClosed: Boolean(snap.justClosed),
    stopLoss,
    takeProfit,
    quantity: snap.quantity ?? null,
    pnl: snap.pnl ?? null,
    maxProfit: snap.maxProfit ?? null,
    maxProfitPrice: snap.maxProfitPrice ?? null,
    maxProfitAt: snap.maxProfitAt ?? null,
    maxLoss: snap.maxLoss ?? null,
    maxLossPrice: snap.maxLossPrice ?? null,
    maxLossAt: snap.maxLossAt ?? null,
    stopHistory: (snap.stopHistory ?? []).map((h) => ({ kind: h.kind ?? "sl", price: h.price, at: h.at })),
    pendingStopLabel,
    brokerTradeId: snap.brokerTradeId ?? null,
    brokerSource: snap.brokerSource ?? null,
    fees: snap.fees ?? null,
    tradeEvents: snap.tradeEvents ?? [],
    pricePath: snap.pricePath ?? [],
    postExitPath: snap.postExitPath ?? [],
    postExitWindowMinutes: snap.postExitWindowMinutes ?? null,
  };
}
