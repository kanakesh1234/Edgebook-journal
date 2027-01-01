import type { PartialExitFill, TradeDirection } from "./types";
import { resolveInstrumentSpec } from "./backtesting/instruments";

export const PARTIAL_REASON_OPTIONS: { key: string; label: string }[] = [
  { key: "scale-1r", label: "Scale at 1R" },
  { key: "lock-profit", label: "Lock profit" },
  { key: "key-level", label: "Key level" },
  { key: "structure", label: "Structure" },
  { key: "manual", label: "Manual" },
];

/**
 * Normalize CME/continuous futures tickers (e.g. `CME_MINI:MNQ1!`, `MNQM26`, `ESH2026`, `NQZ5`)
 * to their root symbol so `resolveInstrumentSpec` returns the accurate `pointValue`.
 */
export function normalizeInstrumentRoot(symbol: string): string {
  const raw = symbol.trim().toUpperCase().replace(/^[A-Z0-9_]+:/, "");
  if (!raw) return "MNQ";
  // Continuous contracts: MNQ1!, ES1!, NQ1!
  const cont = raw.replace(/\d+!$/, "");
  // CME month-code + 1/2/4-digit year suffix (F,G,H,J,K,M,N,Q,U,V,X,Z)
  const futMatch = /^(MNQ|NQ|MES|ES|MYM|YM|M2K|RTY|MGC|GC|MCL|CL|SI|NG|HG|ZB|ZN|6E|6B|6J)[FGHJKMNQUVXZ]\d{1,4}$/.exec(cont);
  if (futMatch) return futMatch[1]!;
  return cont;
}

export function pointValueForSymbol(symbol: string): number {
  const root = normalizeInstrumentRoot(symbol);
  const spec = resolveInstrumentSpec(root);
  return Number.isFinite(spec.pointValue) && spec.pointValue > 0 ? spec.pointValue : 1;
}

export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export function computeLegPnl(params: {
  direction: TradeDirection | null;
  entryPrice: number | null;
  exitPrice: number | null;
  qty: number;
  pointValue: number;
}): number | null {
  const { direction, entryPrice, exitPrice, qty, pointValue } = params;
  if (!direction || entryPrice === null || exitPrice === null) return null;
  if (!Number.isFinite(entryPrice) || !Number.isFinite(exitPrice)) return null;
  if (!Number.isFinite(qty) || qty <= 0) return null;
  if (!Number.isFinite(pointValue) || pointValue <= 0) return null;
  const pts = direction === "long" ? exitPrice - entryPrice : entryPrice - exitPrice;
  return roundMoney(pts * qty * pointValue);
}

export interface PartialsPnlBreakdown {
  pointValue: number;
  partialPnls: (number | null)[];
  partialPnlSum: number;
  partialQtySum: number;
  remainingQty: number;
  finalExitPnl: number | null;
  /** Sum of realized partial P&Ls + final exit P&L, or null if no leg has a computable P&L. */
  totalNetPnl: number | null;
}

/**
 * Compute live realized P&L across all partial exits + remaining final exit.
 * - Each partial uses its computed leg P&L when entryPrice & direction are available,
 *   falling back to any stored `partial.pnl` (e.g. synced from broker).
 * - Remaining contracts (`Math.max(0, totalQty - sum(partial.qty))`) are priced at `finalExitPrice`.
 */
export function computePartialsNetPnl(params: {
  symbol: string;
  direction: TradeDirection | null;
  entryPrice: number | null;
  finalExitPrice: number | null;
  totalQty: number;
  partialExits: PartialExitFill[];
}): PartialsPnlBreakdown {
  const pointValue = pointValueForSymbol(params.symbol);
  const partialQtySum = roundMoney(
    params.partialExits.reduce((acc, p) => acc + (Number.isFinite(p.qty) && p.qty > 0 ? p.qty : 0), 0),
  );
  const safeTotalQty = Number.isFinite(params.totalQty) && params.totalQty > 0 ? params.totalQty : 0;
  const remainingQty = roundMoney(Math.max(0, safeTotalQty - partialQtySum));

  let hasAnyPnl = false;
  let partialPnlSum = 0;

  const partialPnls = params.partialExits.map((p) => {
    const computed = computeLegPnl({
      direction: params.direction,
      entryPrice: params.entryPrice,
      exitPrice: p.price,
      qty: p.qty,
      pointValue,
    });
    const leg = computed !== null ? computed : p.pnl != null && Number.isFinite(p.pnl) ? roundMoney(p.pnl) : null;
    if (leg !== null) {
      hasAnyPnl = true;
      partialPnlSum += leg;
    }
    return leg;
  });

  partialPnlSum = roundMoney(partialPnlSum);

  const finalExitPnl =
    remainingQty > 0
      ? computeLegPnl({
          direction: params.direction,
          entryPrice: params.entryPrice,
          exitPrice: params.finalExitPrice,
          qty: remainingQty,
          pointValue,
        })
      : null;

  if (finalExitPnl !== null) hasAnyPnl = true;

  const totalNetPnl = hasAnyPnl ? roundMoney(partialPnlSum + (finalExitPnl ?? 0)) : null;

  return {
    pointValue,
    partialPnls,
    partialPnlSum,
    partialQtySum,
    remainingQty,
    finalExitPnl,
    totalNetPnl,
  };
}
