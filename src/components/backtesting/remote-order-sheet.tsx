"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SYNC_MAX_ORDER_QTY,
  type RemoteOrderAction,
  type RemoteOrderRequest,
} from "@/lib/backtesting/sync-protocol";
import type { NyOpenChecklistState } from "@/lib/concept-engine/ny-open-checklist";

const HOLD_MS = 650;
const NY_TIME_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
});

function snapTick(price: number, tick: number): number {
  const safe = Number.isFinite(tick) && tick > 0 ? tick : 0.25;
  return Math.round(price / safe) * safe;
}

function fmtPrice(v: number, tick: number): string {
  const safe = Number.isFinite(tick) && tick > 0 ? tick : 0.25;
  const s = safe.toFixed(6).replace(/0+$/, "");
  const dot = s.indexOf(".");
  const prec = dot >= 0 ? Math.max(2, s.length - dot - 1) : 2;
  return v.toLocaleString("en-US", { minimumFractionDigits: prec, maximumFractionDigits: prec });
}

function fmtUsd(v: number): string {
  const sign = v >= 0 ? "+" : "−";
  return `${sign}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
}

export interface RemoteOrderSheetProps {
  action: RemoteOrderAction;
  symbol: string;
  marketPrice: number;
  tickSize: number;
  pointValue: number;
  replayTime: number;
  candleIndex: number;
  openPositionQty: number;
  openPositionSide: "buy" | "sell" | null;
  openPositionAvgEntry: number | null;
  openPositionPnl: number;
  checklist: NyOpenChecklistState | null;
  pausedForConfirm?: boolean;
  sending: boolean;
  onConfirm: (order: RemoteOrderRequest) => void;
  onCancel: () => void;
}

export default function RemoteOrderSheet({
  action,
  symbol,
  marketPrice,
  tickSize,
  pointValue,
  replayTime,
  candleIndex,
  openPositionQty,
  openPositionSide,
  openPositionAvgEntry,
  openPositionPnl,
  checklist,
  pausedForConfirm = false,
  sending,
  onConfirm,
  onCancel,
}: RemoteOrderSheetProps) {
  const safeTick = Number.isFinite(tickSize) && tickSize > 0 ? tickSize : 0.25;
  const safePointVal = Number.isFinite(pointValue) && pointValue > 0 ? pointValue : 20;
  const isEntry = action === "buy" || action === "sell";
  const isPartial = action === "partial_close";
  const isClose = action === "close";

  const maxQty = isPartial ? Math.max(1, openPositionQty) : SYNC_MAX_ORDER_QTY;
  const initialQty = isClose
    ? Math.max(1, openPositionQty)
    : isPartial
      ? Math.max(1, Math.floor(openPositionQty / 2))
      : 1;

  const [qty, setQty] = useState<number>(initialQty);
  const [selectedPartialChip, setSelectedPartialChip] = useState<string | null>(
    isPartial ? "50%" : null,
  );
  const [slText, setSlText] = useState<string>(() => {
    if (!isEntry || !Number.isFinite(marketPrice) || marketPrice <= 0) return "";
    const defaultStop = action === "buy"
      ? snapTick(marketPrice - safeTick * 20, safeTick)
      : snapTick(marketPrice + safeTick * 20, safeTick);
    return defaultStop.toFixed(2);
  });
  const [tpText, setTpText] = useState<string>(() => {
    if (!isEntry || !Number.isFinite(marketPrice) || marketPrice <= 0) return "";
    const defaultTarget = action === "buy"
      ? snapTick(marketPrice + safeTick * 60, safeTick)
      : snapTick(marketPrice - safeTick * 60, safeTick);
    return defaultTarget.toFixed(2);
  });

  // Deliberate press-and-hold confirmation state (650ms)
  const [holdProgress, setHoldProgress] = useState(0);
  const [holdHint, setHoldHint] = useState<string | null>(null);
  const holdStartRef = useRef<number | null>(null);
  const holdRafRef = useRef<number | null>(null);
  const submittedRef = useRef(false);

  const stopLoss = useMemo(() => {
    if (!isEntry) return null;
    const trimmed = slText.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  }, [isEntry, slText]);

  const takeProfit = useMemo(() => {
    if (!isEntry) return null;
    const trimmed = tpText.trim();
    if (!trimmed) return null;
    const n = Number(trimmed);
    return Number.isFinite(n) && n > 0 ? n : NaN;
  }, [isEntry, tpText]);

  const validationError = useMemo(() => {
    if (isClose || isPartial) {
      if (openPositionQty <= 0) return "No open position on this instrument.";
      if (isPartial && (qty < 1 || qty > openPositionQty)) {
        return `Partial size must be 1–${openPositionQty}.`;
      }
      return null;
    }
    if (qty < 1 || qty > SYNC_MAX_ORDER_QTY) return `Size must be 1–${SYNC_MAX_ORDER_QTY}.`;
    if (stopLoss !== null) {
      if (Number.isNaN(stopLoss)) return "Enter a valid stop-loss price.";
      if (action === "buy" && stopLoss >= marketPrice) return "Stop loss must be below entry for Buy.";
      if (action === "sell" && stopLoss <= marketPrice) return "Stop loss must be above entry for Sell.";
    }
    if (takeProfit !== null) {
      if (Number.isNaN(takeProfit)) return "Enter a valid target price.";
      if (action === "buy" && takeProfit <= marketPrice) return "Target must be above entry for Buy.";
      if (action === "sell" && takeProfit >= marketPrice) return "Target must be below entry for Sell.";
    }
    return null;
  }, [action, isClose, isPartial, marketPrice, openPositionQty, qty, stopLoss, takeProfit]);

  const riskMetrics = useMemo(() => {
    if (!isEntry || validationError) return null;
    const riskPts = stopLoss !== null && !Number.isNaN(stopLoss) ? Math.abs(marketPrice - stopLoss) : null;
    const rewardPts = takeProfit !== null && !Number.isNaN(takeProfit) ? Math.abs(takeProfit - marketPrice) : null;
    const riskUsd = riskPts !== null ? riskPts * safePointVal * qty : null;
    const rewardUsd = rewardPts !== null ? rewardPts * safePointVal * qty : null;
    const rr = riskPts && rewardPts && riskPts > 0 ? rewardPts / riskPts : null;
    return { riskPts, rewardPts, riskUsd, rewardUsd, rr };
  }, [isEntry, validationError, stopLoss, takeProfit, marketPrice, safePointVal, qty]);

  const biasConflict = useMemo(() => {
    if (!isEntry || !checklist?.direction) return false;
    return (action === "buy" && checklist.direction === "bearish") || (action === "sell" && checklist.direction === "bullish");
  }, [action, checklist?.direction, isEntry]);

  const cancelHold = useCallback((showShortTapHint: boolean) => {
    if (holdRafRef.current !== null) {
      cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    const wasHolding = holdStartRef.current !== null;
    holdStartRef.current = null;
    setHoldProgress(0);
    if (showShortTapHint && wasHolding && !submittedRef.current) {
      setHoldHint("Hold button for 0.65s to confirm order");
    }
  }, []);

  useEffect(() => {
    return () => {
      if (holdRafRef.current !== null) cancelAnimationFrame(holdRafRef.current);
    };
  }, []);

  const triggerSubmit = useCallback(() => {
    if (submittedRef.current || sending || validationError) return;
    submittedRef.current = true;
    setHoldProgress(1);
    setHoldHint(null);
    onConfirm({
      action,
      symbol,
      quantity: isClose ? openPositionQty : qty,
      expectedReplayTime: replayTime,
      expectedCandleIndex: candleIndex,
      stopLoss: isEntry && stopLoss !== null && !Number.isNaN(stopLoss) ? stopLoss : null,
      takeProfit: isEntry && takeProfit !== null && !Number.isNaN(takeProfit) ? takeProfit : null,
    });
  }, [action, candleIndex, isClose, isEntry, onConfirm, openPositionQty, qty, replayTime, sending, stopLoss, symbol, takeProfit, validationError]);

  const startHold = useCallback(() => {
    if (sending || validationError || submittedRef.current) return;
    setHoldHint(null);
    holdStartRef.current = performance.now();
    const tick = (now: number) => {
      if (holdStartRef.current === null) return;
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(1, elapsed / HOLD_MS);
      setHoldProgress(pct);
      if (pct >= 1) {
        holdStartRef.current = null;
        holdRafRef.current = null;
        triggerSubmit();
        return;
      }
      holdRafRef.current = requestAnimationFrame(tick);
    };
    holdRafRef.current = requestAnimationFrame(tick);
  }, [sending, triggerSubmit, validationError]);

  const nudgePrice = (which: "sl" | "tp", ticks: number) => {
    const curStr = which === "sl" ? slText : tpText;
    const base = Number(curStr) || marketPrice;
    const next = snapTick(Math.max(safeTick, base + ticks * safeTick), safeTick);
    if (which === "sl") setSlText(next.toFixed(2));
    else setTpText(next.toFixed(2));
  };

  const titleLabel =
    action === "buy"
      ? `Buy ${symbol}`
      : action === "sell"
        ? `Sell ${symbol}`
        : action === "partial_close"
          ? `Partial Close ${symbol}`
          : `Close ${symbol}`;

  const accentBtn =
    action === "buy"
      ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
      : action === "sell"
        ? "border-rose-400/50 bg-rose-500/20 text-rose-100"
        : "border-amber-400/50 bg-amber-500/20 text-amber-100";

  const progressFill =
    action === "buy"
      ? "bg-emerald-500/55"
      : action === "sell"
        ? "bg-rose-500/55"
        : "bg-amber-500/55";

  const timeEt = replayTime > 0 ? `${NY_TIME_FMT.format(new Date(replayTime * 1000))} ET` : "—";

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={`Confirm ${titleLabel}`}
      data-testid="remote-order-sheet"
    >
      <div
        className="w-full max-w-[420px] rounded-t-3xl border-t border-x border-white/[0.14] bg-[#0e1118]/98 px-4 pt-3.5 text-slate-100 shadow-[0_-20px_60px_rgba(0,0,0,0.75)]"
        style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 16px)" }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ${accentBtn}`}
            >
              {action === "partial_close" ? "PARTIAL" : action.toUpperCase()}
            </span>
            <div className="min-w-0">
              <div className="truncate text-[14px] font-semibold text-white">{titleLabel}</div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                Market @ {fmtPrice(marketPrice, safeTick)} · {timeEt}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            aria-label="Cancel order"
            className="flex h-11 w-11 items-center justify-center rounded-full text-[15px] text-slate-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        {/* Auto-pause notice while confirming */}
        {pausedForConfirm && (
          <div
            data-testid="remote-paused-for-confirm"
            className="mt-2.5 flex items-center gap-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 py-1.5 text-[11.5px] font-semibold text-amber-200"
          >
            <span className="h-2 w-2 shrink-0 rounded-full bg-amber-400" />
            <span>Replay paused while confirming</span>
          </div>
        )}

        {/* NY 9:30 Checklist Grade badge */}
        {checklist && (
          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11.5px]">
            <span className="text-slate-400">NY 9:30 Checklist</span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                checklist.grade === "A++"
                  ? "border-amber-400/45 bg-amber-400/20 text-amber-200"
                  : checklist.grade === "A"
                    ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-200"
                    : "border-white/15 bg-white/[0.05] text-slate-300"
              }`}
            >
              {checklist.grade !== "NONE"
                ? `${checklist.grade} · ${(checklist.direction ?? "").toUpperCase()}`
                : checklist.overallStatus.replace(/_/g, " ").toUpperCase()}
            </span>
          </div>
        )}

        {biasConflict && (
          <div className="mt-2 rounded-xl border border-amber-400/35 bg-amber-500/12 px-3 py-2 text-[11px] text-amber-200">
            Heads up: this order opposes the NY 9:30 checklist bias ({checklist?.direction?.toUpperCase()}).
          </div>
        )}

        {/* Position summary for Close / Partial */}
        {(isClose || isPartial) && openPositionQty > 0 && (
          <div className="mt-2.5 flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2 text-[11.5px]">
            <span className="text-slate-300">
              Open: <b>{openPositionSide?.toUpperCase()} {openPositionQty}</b>
              {openPositionAvgEntry !== null ? ` @ ${fmtPrice(openPositionAvgEntry, safeTick)}` : ""}
            </span>
            <span className={`font-mono font-semibold ${openPositionPnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
              {fmtUsd(openPositionPnl)}
            </span>
          </div>
        )}

        {/* Quantity selector */}
        {!isClose && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>Contracts</span>
              <span className="tabular-nums">Max {maxQty}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <button
                type="button"
                disabled={sending || qty <= 1}
                onClick={() => {
                  setSelectedPartialChip(null);
                  setQty((q) => Math.max(1, q - 1));
                }}
                aria-label="Decrease contracts"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-[18px] font-semibold text-white active:scale-[0.95] disabled:opacity-35"
              >
                −
              </button>
              <div
                data-testid="remote-order-qty"
                className="flex h-11 flex-1 items-center justify-center rounded-xl border border-white/12 bg-white/[0.04] text-[16px] font-bold tabular-nums text-white"
              >
                {qty}
              </div>
              <button
                type="button"
                disabled={sending || qty >= maxQty}
                onClick={() => {
                  setSelectedPartialChip(null);
                  setQty((q) => Math.min(maxQty, q + 1));
                }}
                aria-label="Increase contracts"
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/12 bg-white/[0.05] text-[18px] font-semibold text-white active:scale-[0.95] disabled:opacity-35"
              >
                +
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-4 gap-1.5">
              {isPartial
                ? [
                    { label: "25%", val: Math.max(1, Math.round(openPositionQty * 0.25)) },
                    { label: "50%", val: Math.max(1, Math.round(openPositionQty * 0.5)) },
                    { label: "75%", val: Math.max(1, Math.round(openPositionQty * 0.75)) },
                    { label: "All", val: openPositionQty },
                  ].map((chip) => {
                    const isSelected = selectedPartialChip === chip.label;
                    return (
                      <button
                        key={chip.label}
                        type="button"
                        disabled={sending}
                        aria-pressed={isSelected}
                        data-partial-chip={chip.label}
                        onClick={() => {
                          setSelectedPartialChip(chip.label);
                          setQty(Math.min(maxQty, Math.max(1, chip.val)));
                        }}
                        className={`h-9 rounded-lg border text-[11.5px] font-semibold ${
                          isSelected
                            ? "border-amber-400/50 bg-amber-500/20 text-amber-100"
                            : "border-white/10 bg-white/[0.03] text-slate-300"
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })
                : [1, 2, 5, 10].map((n) => (
                    <button
                      key={n}
                      type="button"
                      disabled={sending}
                      onClick={() => setQty(n)}
                      className={`h-9 rounded-lg border text-[11.5px] font-semibold tabular-nums ${
                        qty === n
                          ? "border-sky-400/50 bg-sky-500/20 text-sky-100"
                          : "border-white/10 bg-white/[0.03] text-slate-300"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
            </div>
          </div>
        )}

        {/* Planned Stop Loss & Target (Buy / Sell) */}
        {isEntry && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div>
              <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                <span>Stop Loss</span>
                {slText && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setSlText("")}
                    className="text-slate-400 underline hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="mt-1 flex items-center gap-1">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => nudgePrice("sl", -4)}
                  aria-label="Lower stop loss"
                  className="flex h-10 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[14px] text-white"
                >
                  −
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  step={safeTick}
                  value={slText}
                  disabled={sending}
                  onChange={(e) => setSlText(e.target.value)}
                  placeholder="None"
                  data-testid="remote-order-sl"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-rose-400/30 bg-rose-500/[0.06] px-2 text-center font-mono text-[12px] text-white outline-none focus:border-rose-400"
                />
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => nudgePrice("sl", 4)}
                  aria-label="Raise stop loss"
                  className="flex h-10 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[14px] text-white"
                >
                  +
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[10.5px] text-slate-400">
                <span>Target</span>
                {tpText && (
                  <button
                    type="button"
                    disabled={sending}
                    onClick={() => setTpText("")}
                    className="text-slate-400 underline hover:text-white"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="mt-1 flex items-center gap-1">
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => nudgePrice("tp", -4)}
                  aria-label="Lower target"
                  className="flex h-10 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[14px] text-white"
                >
                  −
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  step={safeTick}
                  value={tpText}
                  disabled={sending}
                  onChange={(e) => setTpText(e.target.value)}
                  placeholder="None"
                  data-testid="remote-order-tp"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-emerald-400/30 bg-emerald-500/[0.06] px-2 text-center font-mono text-[12px] text-white outline-none focus:border-emerald-400"
                />
                <button
                  type="button"
                  disabled={sending}
                  onClick={() => nudgePrice("tp", 4)}
                  aria-label="Raise target"
                  className="flex h-10 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[14px] text-white"
                >
                  +
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Live Planned R:R Strip */}
        {isEntry && riskMetrics && (
          <div
            data-testid="remote-order-rr"
            className="mt-2.5 grid grid-cols-3 gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2 text-center text-[11px]"
          >
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Risk</div>
              <div className="font-mono font-semibold text-rose-300">
                {riskMetrics.riskUsd !== null ? `−$${Math.round(riskMetrics.riskUsd)}` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Planned R:R</div>
              <div className="font-mono font-bold text-white">
                {riskMetrics.rr !== null ? `${riskMetrics.rr.toFixed(2)}R` : "—"}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider text-slate-400">Reward</div>
              <div className="font-mono font-semibold text-emerald-300">
                {riskMetrics.rewardUsd !== null ? `+$${Math.round(riskMetrics.rewardUsd)}` : "—"}
              </div>
            </div>
          </div>
        )}

        {validationError && (
          <p className="mt-2 text-center text-[11.5px] font-medium text-rose-300">{validationError}</p>
        )}

        {/* Deliberate Press-and-Hold Confirm Button (never fires on single tap) */}
        <div className="mt-3.5 flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={sending}
            className="h-12 rounded-2xl border border-white/12 bg-white/[0.05] px-4 text-[13px] font-semibold text-slate-200 active:scale-[0.97] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={sending || Boolean(validationError)}
            onPointerDown={(e) => {
              e.currentTarget.focus();
              e.preventDefault();
              startHold();
            }}
            onPointerUp={() => cancelHold(true)}
            onPointerLeave={() => cancelHold(false)}
            onPointerCancel={() => cancelHold(false)}
            onKeyDown={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                if (!e.repeat) startHold();
              }
            }}
            onKeyUp={(e) => {
              if (e.key === " " || e.key === "Enter") {
                e.preventDefault();
                cancelHold(true);
              }
            }}
            onBlur={() => cancelHold(false)}
            onContextMenu={(e) => e.preventDefault()}
            data-testid="remote-order-confirm-hold"
            className={`relative flex h-12 flex-1 items-center justify-center overflow-hidden rounded-2xl border text-[13.5px] font-bold tracking-tight select-none touch-none disabled:opacity-45 ${accentBtn}`}
          >
            <span
              className={`pointer-events-none absolute inset-y-0 left-0 transition-none ${progressFill}`}
              style={{ width: `${Math.round(holdProgress * 100)}%` }}
              aria-hidden="true"
            />
            <span className="relative z-10">
              {sending
                ? "Sending…"
                : holdProgress > 0.05
                  ? "Keep holding…"
                  : `Hold to Confirm ${action === "partial_close" ? "Partial" : action.toUpperCase()}`}
            </span>
          </button>
        </div>

        {holdHint && !sending && (
          <p
            data-testid="remote-order-hold-hint"
            className="mt-1.5 text-center text-[11px] font-medium text-amber-300"
          >
            {holdHint}
          </p>
        )}
      </div>
    </div>
  );
}
