"use client";

import "./tokens.css";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type {
  JournalEntry,
  LinkedHedgeFill,
  PartialExitFill,
  ProfitLeftReason,
  StopAdjustment,
  StopAdjustmentReason,
  TradeDirection,
} from "@/lib/types";
import {
  PROFIT_LEFT_REASON_OPTIONS,
  STOP_REASON_OPTIONS,
  computePeakCapture,
  favorableMovePts,
  inferExitReason,
  recordPriceAdjustment,
  stopMoveLabel,
  stopReasonOption,
  summarizeStopTrail,
  type TradingViewSnapshot,
} from "@/lib/stop-trail";
import { formatDateMedium, formatSignedMoney, nyHhmm, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import {
  TimeField,
  formatThousandsLive,
  mapCaretAfterCommas,
} from "../flow-ui";
import {
  IconAlert,
  IconCheckMark,
  IconChevron,
  IconClock,
  IconPlus,
  IconSync,
  IconTrail,
  IconUpload,
} from "./icons";
import { usePaletteOverride } from "./usePaletteOverride";

export interface ImportRowPreview {
  date: string;
  pnl: number;
  rr: number | null;
  instrument: string;
  direction: TradeDirection | null;
  setup: string;
  notes: string;
  entryTime: string | null;
}

export interface LogTradeStepProps {
  embedded: boolean;
  createdId: string | null;
  mode: "manual" | "import";
  sym: string;
  currency: string;
  tradeDate: string;
  onTradeDateChange: (v: string) => void;
  instrument: string;
  finalInstrument: string;
  suggestedInstruments: string[];
  onInstrumentChange: (v: string) => void;
  pnl: string;
  pnlValue: number;
  pnlInvalid: boolean;
  isPnlNegative: boolean;
  pnlPulseSeq: number;
  onPnlChange: (v: string) => void;
  onTogglePnlSign: () => void;
  onSetPnlSign: (neg: boolean) => void;
  direction: TradeDirection | null;
  dirPulseSeq: number;
  onDirectionChange: (d: TradeDirection) => void;
  directionPnlMismatch: string | null;
  entryPrice: string;
  onEntryPriceChange: (v: string) => void;
  onEntryPriceBlur: () => void;
  entryTime: string;
  onEntryTimeChange: (v: string) => void;
  exitPrice: string;
  onExitPriceChange: (v: string) => void;
  onExitPriceBlur: () => void;
  exitTime: string;
  onExitTimeChange: (v: string) => void;
  isValidExitTime: (candidate: string) => boolean;
  movePts: number | null;
  holdDurationLabel: string | null;
  autoHoldMin: number | null;
  manualHoldMin: string;
  onManualHoldMinChange: (v: string) => void;
  stopLoss: string;
  onStopLossChange: (v: string) => void;
  onStopLossBlur: () => void;
  takeProfit: string;
  onTakeProfitChange: (v: string) => void;
  onTakeProfitBlur: () => void;
  riskPts: number | null;
  rewardPts: number | null;
  realizedR: number | null;
  levelNote: string | null;
  stopAdjustments: StopAdjustment[];
  onStopAdjustmentsChange: (next: StopAdjustment[]) => void;
  onCurrentStopChange: (v: string) => void;
  maxProfit: string;
  onMaxProfitChange: (v: string) => void;
  maxProfitPrice: string;
  onMaxProfitPriceChange: (v: string) => void;
  maxLoss: string;
  onMaxLossChange: (v: string) => void;
  maxLossPrice: string;
  onMaxLossPriceChange: (v: string) => void;
  exitReason: JournalEntry["exitReason"];
  onExitReasonChange: (v: JournalEntry["exitReason"]) => void;
  exitLinkedStopId: string | null;
  onExitLinkedStopIdChange: (id: string | null) => void;
  profitLeftReasonKey: ProfitLeftReason | null;
  onProfitLeftReasonKeyChange: (v: ProfitLeftReason | null) => void;
  profitLeftReason: string;
  onProfitLeftReasonChange: (v: string) => void;
  quantity: string;
  quantityValue: number;
  onQuantityChange: (v: string) => void;
  onStepQuantity: (delta: number) => void;
  rr: string;
  onRrChange: (v: string) => void;
  brokerSource?: "tradingview" | "vest";
  brokerFees: number | null;
  tvSnapshot: TradingViewSnapshot | null;
  partialExits: PartialExitFill[];
  linkedHedges: LinkedHedgeFill[];
  onSyncBroker: () => void;
  newsSlot?: React.ReactNode;
  winOddsSlot?: React.ReactNode;
  importRows: ImportRowPreview[] | null;
  importError: string | null;
  onLoadImportFile: (file: File) => void;
  onClearImport: () => void;
}

const SPRING = { type: "spring" as const, stiffness: 420, damping: 34, mass: 0.85 };
const EXPAND = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

const cleanNumber = (v: string) => v.replace(/[^\d.\-−]/g, "").replace("−", "-");
const parsePrice = (v: string): number | null => {
  const t = v.trim();
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
};
const fmtPts = (n: number) => String(Math.round(n * 100) / 100);
const fmtAtTime = (ts?: number) => (ts && Number.isFinite(ts) ? `${nyHhmm(ts)} NY` : null);

const EXIT_REASON_OPTIONS: { key: NonNullable<JournalEntry["exitReason"]>; label: string }[] = [
  { key: "tp", label: "Hit TP" },
  { key: "trailed-sl", label: "Trailed SL" },
  { key: "sl", label: "Stop Loss" },
  { key: "breakeven", label: "Breakeven" },
  { key: "manual", label: "Manual" },
];

export function LogTradeStep(props: LogTradeStepProps) {
  const { palette, grayscale } = usePaletteOverride();
  const reduceMotion = useReducedMotion();
  const inputRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);

  const [pnlFocused, setPnlFocused] = useState(false);
  const [tweenDisplay, setTweenDisplay] = useState<string | null>(null);
  const prevNumRef = useRef<number | null>(Number.isFinite(props.pnlValue) ? props.pnlValue : null);

  const [holdEditOpen, setHoldEditOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [addingSl, setAddingSl] = useState(false);
  const [nextSlInput, setNextSlInput] = useState("");
  const [editingSlId, setEditingSlId] = useState<string | null>(null);
  const [showAllSlSteps, setShowAllSlSteps] = useState(false);

  const hasExcursionData = Boolean(
    props.maxProfit.trim() ||
      props.maxLoss.trim() ||
      props.exitReason ||
      props.profitLeftReasonKey ||
      props.profitLeftReason.trim(),
  );
  const [excursionOpen, setExcursionOpen] = useState(hasExcursionData);

  // Auto-expand excursion when data arrives (e.g., from Vest Markets / TradingView extension)
  useEffect(() => {
    if (hasExcursionData) setExcursionOpen(true);
  }, [hasExcursionData]);

  // Autofocus P&L input on mount in manual mode
  useEffect(() => {
    if (props.mode !== "manual") return;
    const t = window.setTimeout(() => {
      if (document.activeElement === document.body || !document.activeElement) {
        inputRef.current?.focus();
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [props.mode]);

  // Smooth rAF tween on programmatic / sign changes
  useEffect(() => {
    const nextNum = Number.isFinite(props.pnlValue) ? props.pnlValue : null;
    const prevNum = prevNumRef.current;
    prevNumRef.current = nextNum;

    if (pnlFocused || reduceMotion || nextNum === null || prevNum === null || nextNum === prevNum) {
      setTweenDisplay(null);
      return;
    }
    let raf = 0;
    const start = performance.now();
    const dur = 220;
    const hasDecimals = Math.abs(nextNum % 1) > 1e-6;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / dur);
      const eased = 1 - Math.pow(1 - t, 3);
      const cur = prevNum + (nextNum - prevNum) * eased;
      const abs = Math.abs(cur);
      const rounded = hasDecimals ? abs.toFixed(2) : String(Math.round(abs));
      const sign = cur < -1e-6 ? "\u2212" : "";
      setTweenDisplay(`${sign}${props.sym}${formatThousandsLive(rounded)}`);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setTweenDisplay(null);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [props.pnlValue, pnlFocused, reduceMotion, props.sym]);

  const entryN = parsePrice(props.entryPrice);
  const exitN = parsePrice(props.exitPrice);
  const stopN = parsePrice(props.stopLoss);
  const targetN = parsePrice(props.takeProfit);
  const isLong = props.direction === "long";

  const slSteps = props.stopAdjustments.filter((a) => a.kind === "sl");
  const trail = summarizeStopTrail(props.stopAdjustments, props.direction, entryN);
  const activeSlPrompt =
    slSteps.find((s) => s.id === editingSlId) ??
    [...slSteps].reverse().find((s, idx) => idx === 0 && s.fromPrice !== null && !s.reasonKey);

  const canCollapseMiddle = slSteps.length > 4;
  const hiddenSlice = canCollapseMiddle ? slSteps.slice(1, -2) : [];
  const middleHasActive = Boolean(activeSlPrompt && hiddenSlice.some((s) => s.id === activeSlPrompt.id));
  const visibleSlSteps =
    canCollapseMiddle && !showAllSlSteps && !middleHasActive
      ? [slSteps[0]!, ...slSteps.slice(-2)]
      : slSteps;

  const maxP = props.maxProfit.trim() === "" ? null : Number(props.maxProfit);
  const capture = computePeakCapture(maxP, Number.isFinite(props.pnlValue) ? props.pnlValue : null);
  const showProfitLeftPrompt = Boolean(
    (capture && capture.gaveBack > 0) || props.profitLeftReasonKey || props.profitLeftReason.trim(),
  );

  const brokerLabel =
    props.brokerSource === "vest"
      ? "Vest Markets"
      : props.brokerSource === "tradingview"
        ? "TradingView"
        : null;
  const stepSourceTag = props.brokerSource === "vest" ? "Vest" : "TV";

  const commitNewSl = () => {
    const num = Number(nextSlInput.trim());
    if (!Number.isFinite(num) || num <= 0) return;
    haptic.selection();
    let base = props.stopAdjustments;
    if (slSteps.length === 0 && stopN !== null && Math.abs(stopN - num) > 1e-6) {
      base = recordPriceAdjustment(base, {
        kind: "sl",
        toPrice: stopN,
        direction: props.direction,
        entryPrice: entryN,
        source: "manual",
      });
    }
    const next = recordPriceAdjustment(base, {
      kind: "sl",
      toPrice: num,
      direction: props.direction,
      entryPrice: entryN,
      source: "manual",
    });
    props.onStopAdjustmentsChange(next);
    props.onCurrentStopChange(String(num));
    const newest = next.filter((a) => a.kind === "sl").pop();
    if (newest) setEditingSlId(newest.id);
    setNextSlInput("");
    setAddingSl(false);
  };

  const setSlReason = (id: string, reasonKey: StopAdjustmentReason) => {
    haptic.selection();
    props.onStopAdjustmentsChange(
      props.stopAdjustments.map((a) => (a.id === id ? { ...a, reasonKey } : a)),
    );
    if (reasonKey !== "other") setEditingSlId(null);
  };

  const setSlNote = (id: string, note: string) => {
    props.onStopAdjustmentsChange(
      props.stopAdjustments.map((a) => (a.id === id ? { ...a, note } : a)),
    );
  };

  const unsignedRaw = props.pnl.replace(/^-/, "");
  const formattedUnsigned = formatThousandsLive(unsignedRaw);
  const prefix = `${props.isPnlNegative ? "\u2212" : ""}${props.sym}`;
  const fullDisplay = unsignedRaw || props.isPnlNegative ? `${prefix}${formattedUnsigned}` : "";
  const shownPnl = !pnlFocused && tweenDisplay !== null ? tweenDisplay : fullDisplay;

  const clampCaretToDigits = (el: HTMLInputElement) => {
    const minPos = prefix.length;
    if ((el.selectionStart ?? 0) < minPos && el.selectionStart === el.selectionEnd) {
      try {
        el.setSelectionRange(minPos, minPos);
      } catch {
        // ignore
      }
    }
  };

  const pnlColor = props.pnlInvalid
    ? "var(--lr-loss)"
    : props.pnlValue > 0
      ? "var(--lr-profit)"
      : props.pnlValue < 0 || props.isPnlNegative
        ? "var(--lr-loss)"
        : "var(--lr-text-primary)";

  const rrRatio =
    props.riskPts !== null && props.riskPts > 0 && props.rewardPts !== null
      ? `1 : ${(props.rewardPts / props.riskPts).toFixed(1)}`
      : null;

  const liveMetrics = [
    props.movePts !== null
      ? {
          k: "Move",
          v: `${props.movePts > 0 ? "+" : props.movePts < 0 ? "\u2212" : ""}${fmtPts(Math.abs(props.movePts))} pts`,
          color:
            props.movePts > 0
              ? "var(--lr-profit)"
              : props.movePts < 0
                ? "var(--lr-loss)"
                : "var(--lr-text-primary)",
        }
      : null,
    props.realizedR !== null
      ? {
          k: "Realized",
          v: `${props.realizedR > 0 ? "+" : props.realizedR < 0 ? "\u2212" : ""}${Math.abs(props.realizedR).toFixed(2)}R`,
          color:
            props.realizedR > 0
              ? "var(--lr-profit)"
              : props.realizedR < 0
                ? "var(--lr-loss)"
                : "var(--lr-text-primary)",
        }
      : rrRatio
        ? { k: "Plan R:R", v: rrRatio, color: "var(--lr-text-primary)" }
        : null,
    props.holdDurationLabel
      ? { k: "Hold", v: props.holdDurationLabel, color: "var(--lr-text-primary)" }
      : null,
    trail.movedCount > 0
      ? {
          k: "SL Trail",
          v: `${trail.movedCount}×${trail.trailedPts !== null ? ` (${trail.trailedPts >= 0 ? "+" : "\u2212"}${fmtPts(Math.abs(trail.trailedPts))})` : ""}`,
          color:
            trail.trailedPts !== null && trail.trailedPts >= 0
              ? "var(--lr-profit)"
              : trail.trailedPts !== null
                ? "var(--lr-loss)"
                : "var(--lr-text-primary)",
        }
      : null,
    capture?.capturePct != null
      ? {
          k: "Kept",
          v: `${capture.capturePct}%`,
          color: capture.capturePct >= 60 ? "var(--lr-profit)" : "var(--lr-accent-bright)",
        }
      : null,
  ].filter(Boolean) as { k: string; v: string; color: string }[];

  return (
    <div
      className={cn("lr-scope lr-ambient-layer space-y-5 pb-6", !props.embedded && "lr-wide")}
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      {/* 1. Header row: Title + Date/Instrument + Broker Sync */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h2 className="text-[24px] font-semibold tracking-[-0.025em] leading-tight" style={{ color: "var(--lr-text-primary)" }}>
              Log trade
            </h2>
            <span
              className="rounded-full px-2.5 py-0.5 text-[12px] font-medium tabular-nums"
              style={{
                background: "var(--lr-bg-elevated)",
                border: "1px solid var(--lr-border)",
                color: "var(--lr-text-secondary)",
              }}
            >
              {props.finalInstrument} · {formatDateMedium(props.tradeDate)}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {brokerLabel && (
            <span
              className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12px] font-medium"
              style={{
                background: "var(--lr-accent-bg)",
                border: "1px solid var(--lr-accent-border)",
                color: "var(--lr-accent-bright)",
              }}
            >
              <span
                className="h-1.5 w-1.5 rounded-full"
                style={{ background: "var(--lr-accent-bright)" }}
                aria-hidden
              />
              <span>{brokerLabel}</span>
              {props.brokerFees != null && props.brokerFees > 0 && (
                <span className="tabular-nums opacity-80">
                  · {props.sym}{props.brokerFees.toFixed(2)} fee
                </span>
              )}
            </span>
          )}
          {!props.createdId && props.embedded && props.mode === "manual" && (
            <button
              type="button"
              aria-label={brokerLabel ? `Sync with ${brokerLabel}` : "Sync with broker"}
              title={brokerLabel ? `Sync with ${brokerLabel}` : "Sync with Vest Markets / TradingView"}
              onClick={props.onSyncBroker}
              className="lr-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium active:scale-[0.97]"
            >
              <IconSync className="h-3.5 w-3.5" style={{ color: "var(--lr-accent-bright)" }} />
              <span>Sync</span>
            </button>
          )}
        </div>
      </div>

      {props.newsSlot}
      {props.winOddsSlot}

      {props.mode === "manual" ? (
        <div className="space-y-4">
          {/* 2. Hero Card — Result (P&L) + Direction + Live Summary */}
          <div className="lr-card p-5">
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-center">
              {/* P&L Hero Input */}
              <div className="lg:col-span-7">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="flow-pnl" className="lr-section-label">
                    Net Result
                  </label>
                  {/* Loss | Profit sign toggle */}
                  <div
                    id="flow-pnl-sign"
                    role="radiogroup"
                    aria-label="Outcome sign"
                    className="inline-flex rounded-lg p-0.5"
                    style={{
                      background: "var(--lr-bg-input)",
                      border: "1px solid var(--lr-border)",
                    }}
                  >
                    {(["loss", "profit"] as const).map((signId) => {
                      const active = signId === "loss" ? props.isPnlNegative : !props.isPnlNegative;
                      return (
                        <button
                          key={signId}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => props.onSetPnlSign(signId === "loss")}
                          className="rounded-[6px] px-2.5 py-1 text-[12px] font-semibold transition-all focus-visible:outline-none"
                          style={
                            active
                              ? {
                                  background: signId === "loss" ? "var(--lr-loss-bg)" : "var(--lr-profit-bg)",
                                  color: signId === "loss" ? "var(--lr-loss)" : "var(--lr-profit)",
                                }
                              : { color: "var(--lr-text-muted)" }
                          }
                        >
                          {signId === "loss" ? "Loss" : "Profit"}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <motion.div
                  key={`pnl-pulse-${props.pnlPulseSeq}`}
                  animate={props.pnlPulseSeq > 0 ? { x: [0, -4, 4, -2, 0] } : undefined}
                  transition={{ duration: 0.28 }}
                  onClick={() => inputRef.current?.focus()}
                  className="mt-2 cursor-text rounded-xl px-1 py-1"
                  style={
                    props.pnlPulseSeq > 0 && (!props.pnl.trim() || props.pnlInvalid)
                      ? { boxShadow: "0 0 0 2px var(--lr-loss-border)" }
                      : undefined
                  }
                >
                  <input
                    ref={inputRef}
                    id="flow-pnl"
                    aria-label="Profit or loss amount"
                    inputMode="decimal"
                    enterKeyHint="next"
                    autoComplete="off"
                    spellCheck={false}
                    value={shownPnl}
                    placeholder={`${props.sym}0.00`}
                    aria-invalid={props.pnlInvalid || undefined}
                    onFocus={(e) => {
                      setPnlFocused(true);
                      setTweenDisplay(null);
                      const el = e.currentTarget;
                      if (el.value) {
                        requestAnimationFrame(() => {
                          try {
                            el.setSelectionRange(el.value.length, el.value.length);
                          } catch {
                            // ignore
                          }
                        });
                      }
                    }}
                    onBlur={() => setPnlFocused(false)}
                    onClick={(e) => {
                      if (e.currentTarget.value) clampCaretToDigits(e.currentTarget);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "-" || e.key === "\u2212") {
                        e.preventDefault();
                        props.onTogglePnlSign();
                        return;
                      }
                      if (e.key === "+") {
                        e.preventDefault();
                        if (props.isPnlNegative) props.onSetPnlSign(false);
                        return;
                      }
                      if (e.key === "Backspace") {
                        const el = e.currentTarget;
                        if (el.selectionStart === el.selectionEnd && (el.selectionStart ?? 0) <= prefix.length) {
                          if (!unsignedRaw && props.isPnlNegative) {
                            e.preventDefault();
                            props.onPnlChange("");
                            return;
                          }
                          if (unsignedRaw) {
                            e.preventDefault();
                            return;
                          }
                        }
                      }
                      if (e.key === "Enter") {
                        e.preventDefault();
                        if (!props.direction) {
                          document.querySelector<HTMLButtonElement>("#flow-direction-control button")?.focus();
                        } else {
                          document.getElementById("flow-entry-price")?.focus();
                        }
                      }
                    }}
                    onChange={(e) => {
                      const input = e.currentTarget;
                      const rawVal = input.value;
                      const caret = input.selectionStart ?? rawVal.length;
                      const beforeCaret = rawVal.slice(0, caret);
                      const digitsBefore = beforeCaret.replace(/[^\d.]/g, "").length;
                      const cleanedDigits = cleanNumber(rawVal).replace(/^-/, "");
                      const nextPnl = cleanedDigits
                        ? props.isPnlNegative
                          ? `-${cleanedDigits}`
                          : cleanedDigits
                        : props.isPnlNegative
                          ? "-"
                          : "";
                      props.onPnlChange(nextPnl);
                      const formatted = formatThousandsLive(cleanedDigits);
                      const nextPrefix = cleanedDigits || props.isPnlNegative ? prefix : "";
                      const nextCaret = nextPrefix.length + mapCaretAfterCommas(formatted, digitsBefore);
                      requestAnimationFrame(() => {
                        if (document.activeElement === input) {
                          try {
                            input.setSelectionRange(nextCaret, nextCaret);
                          } catch {
                            // ignore
                          }
                        }
                      });
                    }}
                    className="w-full border-0 bg-transparent p-0 text-left text-[44px] sm:text-[50px] font-semibold leading-[1.05] tracking-[-0.035em] tabular-nums transition-colors duration-200 !shadow-none !outline-none !ring-0"
                    style={{ color: pnlColor, caretColor: "var(--lr-accent-bright)" }}
                  />
                </motion.div>
                {props.pnlInvalid && (
                  <p role="alert" className="mt-1 text-[12.5px] font-medium" style={{ color: "var(--lr-loss)" }}>
                    Numbers only
                  </p>
                )}
              </div>

              {/* Direction + Live Metric Summary */}
              <div className="space-y-3 lg:col-span-5 lg:border-l lg:pl-5" style={{ borderColor: "var(--lr-border)" }}>
                <div className="flex items-center justify-between">
                  <span className="lr-section-label">Direction</span>
                  <span className="text-[11px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                    L / S
                  </span>
                </div>
                <motion.div
                  key={`dir-pulse-${props.dirPulseSeq}`}
                  animate={props.dirPulseSeq > 0 && !props.direction ? { x: [0, -3, 3, 0] } : undefined}
                  transition={{ duration: 0.26 }}
                  id="flow-direction-control"
                  role="radiogroup"
                  aria-label="Direction"
                  className="grid grid-cols-2 gap-2 rounded-xl p-1"
                  style={{
                    background: "var(--lr-bg-input)",
                    border:
                      props.dirPulseSeq > 0 && !props.direction
                        ? "1px solid var(--lr-accent-border)"
                        : "1px solid var(--lr-border)",
                  }}
                >
                  {(["long", "short"] as const).map((d) => {
                    const active = props.direction === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          haptic.selection();
                          props.onDirectionChange(d);
                        }}
                        className="relative h-10 rounded-[9px] text-[14px] font-semibold transition-all duration-150 focus-visible:outline-none active:scale-[0.98]"
                        style={
                          active
                            ? {
                                background: d === "long" ? "var(--lr-profit-bg)" : "var(--lr-loss-bg)",
                                border: `1px solid ${d === "long" ? "var(--lr-profit-border)" : "var(--lr-loss-border)"}`,
                                color: d === "long" ? "var(--lr-profit)" : "var(--lr-loss)",
                              }
                            : {
                                border: "1px solid transparent",
                                color: "var(--lr-text-secondary)",
                              }
                        }
                      >
                        {d === "long" ? "Long" : "Short"}
                      </button>
                    );
                  })}
                </motion.div>

                {liveMetrics.length > 0 && (
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 pt-1">
                    {liveMetrics.map((m) => (
                      <div key={m.k} className="min-w-0">
                        <span className="block text-[10.5px] font-medium uppercase tracking-[0.05em]" style={{ color: "var(--lr-text-muted)" }}>
                          {m.k}
                        </span>
                        <span className="text-[13.5px] font-semibold tabular-nums" style={{ color: m.color }}>
                          {m.v}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quiet non-blocking contradiction warning */}
            <AnimatePresence initial={false}>
              {props.directionPnlMismatch && (
                <motion.div
                  key="dir-mismatch"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={EXPAND}
                  className="overflow-hidden"
                >
                  <div
                    role="note"
                    className="mt-4 flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px]"
                    style={{
                      background: "var(--lr-accent-bg)",
                      border: "1px solid var(--lr-accent-border)",
                      color: "var(--lr-text-secondary)",
                    }}
                  >
                    <IconAlert className="h-4 w-4 shrink-0" style={{ color: "var(--lr-accent-bright)" }} />
                    <span>{props.directionPnlMismatch}</span>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 3. Two-Column Mental Flow Grid */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* LEFT COLUMN: Execution (When & How) + Position (Instrument, Size, Details) */}
            <div className="space-y-4 lg:col-span-7">
              {/* Execution Card */}
              <section className="lr-card p-4 space-y-3.5" aria-label="Execution prices and times">
                <div className="flex items-center justify-between">
                  <h3 className="lr-section-label">Execution</h3>
                  <button
                    type="button"
                    aria-expanded={holdEditOpen}
                    onClick={() => {
                      haptic.selection();
                      setHoldEditOpen((v) => {
                        const next = !v;
                        if (next) requestAnimationFrame(() => document.getElementById("flow-hold-min")?.focus());
                        return next;
                      });
                    }}
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium tabular-nums transition-colors"
                    style={{
                      background: "var(--lr-bg-elevated)",
                      border: "1px solid var(--lr-border)",
                      color: props.holdDurationLabel ? "var(--lr-text-primary)" : "var(--lr-text-muted)",
                    }}
                  >
                    <IconClock className="h-3.5 w-3.5 opacity-75" />
                    <span>{props.holdDurationLabel ?? "Hold time"}</span>
                  </button>
                </div>

                {/* Entry & Exit side-by-side */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {/* Entry */}
                  <div className="lr-card-subtle p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="flow-entry-price" className="lr-field-label">
                        Entry
                      </label>
                      <TimeField
                        id="flow-in"
                        label="Entry time"
                        variant="inline"
                        value={props.entryTime}
                        onChange={props.onEntryTimeChange}
                        onEnterNext={() => document.getElementById("flow-exit-price")?.focus()}
                        tradingDateLabel={formatDateMedium(props.tradeDate)}
                      />
                    </div>
                    <input
                      id="flow-entry-price"
                      aria-label="Entry price"
                      inputMode="decimal"
                      enterKeyHint="next"
                      autoComplete="off"
                      value={props.entryPrice}
                      onChange={(e) => props.onEntryPriceChange(e.target.value)}
                      onBlur={props.onEntryPriceBlur}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          document.getElementById("flow-exit-price")?.focus();
                        }
                      }}
                      placeholder="0.00"
                      className="lr-input w-full px-3 py-2 text-[16px] font-semibold tabular-nums"
                    />
                  </div>

                  {/* Exit */}
                  <div className="lr-card-subtle p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="flow-exit-price" className="lr-field-label">
                        Exit
                      </label>
                      <TimeField
                        id="flow-out"
                        label="Exit time"
                        variant="inline"
                        value={props.exitTime}
                        onChange={props.onExitTimeChange}
                        validateTime={props.isValidExitTime}
                        tradingDateLabel={formatDateMedium(props.tradeDate)}
                      />
                    </div>
                    <input
                      id="flow-exit-price"
                      aria-label="Exit price"
                      inputMode="decimal"
                      enterKeyHint="next"
                      autoComplete="off"
                      value={props.exitPrice}
                      onChange={(e) => props.onExitPriceChange(e.target.value)}
                      onBlur={props.onExitPriceBlur}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          document.getElementById("flow-sl")?.focus();
                        }
                      }}
                      placeholder="—"
                      className="lr-input w-full px-3 py-2 text-[16px] font-semibold tabular-nums"
                    />
                  </div>
                </div>

                {/* Inline Hold-Time Override */}
                <AnimatePresence initial={false}>
                  {holdEditOpen && (
                    <motion.div
                      key="hold-override"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={EXPAND}
                      className="overflow-hidden"
                    >
                      <div
                        className="flex items-center justify-between gap-3 rounded-xl px-3 py-2.5"
                        style={{
                          background: "var(--lr-bg-elevated)",
                          border: "1px solid var(--lr-border)",
                        }}
                      >
                        <label htmlFor="flow-hold-min" className="text-[12.5px] font-medium" style={{ color: "var(--lr-text-secondary)" }}>
                          Hold duration (minutes)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="flow-hold-min"
                            aria-label="Override hold time in minutes"
                            inputMode="numeric"
                            autoComplete="off"
                            value={props.manualHoldMin}
                            onChange={(e) => props.onManualHoldMinChange(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
                            placeholder={props.autoHoldMin !== null ? String(props.autoHoldMin) : "0"}
                            className="lr-input w-20 px-2.5 py-1 text-right text-[14px] font-semibold tabular-nums"
                          />
                          {props.manualHoldMin.trim() && (
                            <button
                              type="button"
                              onClick={() => {
                                haptic.selection();
                                props.onManualHoldMinChange("");
                              }}
                              className="text-[12px] font-medium hover:underline"
                              style={{ color: "var(--lr-accent-bright)" }}
                            >
                              Reset
                            </button>
                          )}
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>

              {/* Position Card — Instrument + Quantity (Restored to visible) + Rare Details */}
              <section className="lr-card p-4 space-y-3.5" aria-label="Instrument and size">
                <h3 className="lr-section-label">Position</h3>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  {/* Instrument */}
                  <div className="space-y-2 sm:col-span-7">
                    <label htmlFor="flow-instrument" className="lr-field-label block">
                      Instrument
                    </label>
                    <input
                      id="flow-instrument"
                      value={props.instrument}
                      onChange={(e) => props.onInstrumentChange(e.target.value.toUpperCase())}
                      placeholder="MNQ"
                      className="lr-input w-full px-3 py-2 text-[14.5px] font-semibold uppercase tracking-[0.02em]"
                    />
                    {props.suggestedInstruments.length > 1 && (
                      <div className="flex flex-wrap gap-1.5">
                        {props.suggestedInstruments.map((inst) => (
                          <button
                            key={inst}
                            type="button"
                            data-selected={props.finalInstrument === inst}
                            onClick={() => {
                              haptic.selection();
                              props.onInstrumentChange(inst);
                            }}
                            className="lr-pill rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold"
                          >
                            {inst}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Quantity */}
                  <div className="space-y-2 sm:col-span-5">
                    <label htmlFor="flow-qty" className="lr-field-label block">
                      Quantity
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={props.quantityValue <= 1}
                        onClick={() => {
                          haptic.selection();
                          props.onStepQuantity(-1);
                        }}
                        className="lr-pill grid h-[38px] w-9 shrink-0 place-items-center rounded-[10px] text-[16px] font-medium disabled:opacity-35"
                      >
                        −
                      </button>
                      <input
                        id="flow-qty"
                        inputMode="decimal"
                        enterKeyHint="done"
                        autoComplete="off"
                        value={props.quantity}
                        onChange={(e) => props.onQuantityChange(e.target.value.replace(/[^\d.]/g, ""))}
                        placeholder="1"
                        className="lr-input min-w-0 flex-1 px-2 py-2 text-center text-[15px] font-semibold tabular-nums"
                      />
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => {
                          haptic.selection();
                          props.onStepQuantity(1);
                        }}
                        className="lr-pill grid h-[38px] w-9 shrink-0 place-items-center rounded-[10px] text-[16px] font-medium"
                      >
                        +
                      </button>
                    </div>
                  </div>
                </div>

                {/* Progressive inline disclosure for genuinely rare fields: Date & Manual R */}
                <div className="border-t pt-3" style={{ borderColor: "var(--lr-border)" }}>
                  <button
                    type="button"
                    aria-expanded={moreOpen}
                    onClick={() => {
                      haptic.selection();
                      setMoreOpen((v) => !v);
                    }}
                    className="flex w-full items-center justify-between text-[12.5px] font-medium transition-colors"
                    style={{ color: "var(--lr-text-secondary)" }}
                  >
                    <span>Date &amp; R multiple</span>
                    <span className="flex items-center gap-2 text-[12px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                      <span>
                        {[
                          props.tradeDate !== todayKey() ? formatDateMedium(props.tradeDate) : null,
                          props.rr.trim() ? `${props.rr}R` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      <IconChevron className={cn("h-3.5 w-3.5 transition-transform duration-200", moreOpen && "rotate-180")} />
                    </span>
                  </button>

                  <AnimatePresence initial={false}>
                    {moreOpen && (
                      <motion.div
                        key="more-details"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={EXPAND}
                        className="overflow-hidden"
                      >
                        <div className="grid grid-cols-2 gap-3 pt-3">
                          <div className="space-y-1.5">
                            <label htmlFor="flow-date" className="lr-field-label block">
                              Trade date
                            </label>
                            <input
                              id="flow-date"
                              type="date"
                              max={todayKey()}
                              value={props.tradeDate}
                              onChange={(e) => props.onTradeDateChange(e.target.value)}
                              className="lr-input w-full px-3 py-2 text-[13.5px] font-medium tabular-nums"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label htmlFor="flow-rr" className="lr-field-label block">
                              R multiple
                            </label>
                            <input
                              id="flow-rr"
                              inputMode="decimal"
                              value={props.rr}
                              onChange={(e) => props.onRrChange(cleanNumber(e.target.value))}
                              placeholder={props.realizedR !== null ? props.realizedR.toFixed(2) : "2.5"}
                              className="lr-input w-full px-3 py-2 text-[14px] font-semibold tabular-nums"
                            />
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </section>
            </div>

            {/* RIGHT COLUMN: Risk (SL / TP + Restored Trailing SL + Reason) & Excursion (MFE / MAE) */}
            <div className="space-y-4 lg:col-span-5">
              {/* Risk & Trailing SL Card (ALWAYS VISIBLE) */}
              <section className="lr-card p-4 space-y-3.5" aria-label="Risk and trailing stop loss">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="lr-section-label">Risk &amp; Trailing SL</h3>
                  {rrRatio && (
                    <span className="text-[12px] font-semibold tabular-nums" style={{ color: "var(--lr-text-secondary)" }}>
                      {rrRatio}
                    </span>
                  )}
                </div>

                {/* SL & TP inputs */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between">
                      <label htmlFor="flow-sl" className="lr-field-label">
                        Stop loss
                      </label>
                      {props.riskPts !== null && (
                        <span className="text-[11px] tabular-nums" style={{ color: "var(--lr-loss)" }}>
                          {fmtPts(props.riskPts)} pts
                        </span>
                      )}
                    </div>
                    <input
                      id="flow-sl"
                      inputMode="decimal"
                      autoComplete="off"
                      value={props.stopLoss}
                      onChange={(e) => props.onStopLossChange(e.target.value)}
                      onBlur={props.onStopLossBlur}
                      placeholder="0.00"
                      aria-invalid={
                        Boolean(
                          props.levelNote &&
                            stopN !== null &&
                            entryN !== null &&
                            (isLong ? stopN >= entryN : stopN <= entryN),
                        ) || undefined
                      }
                      className="lr-input w-full px-3 py-2 text-[15px] font-semibold tabular-nums"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between">
                      <label htmlFor="flow-tp" className="lr-field-label">
                        Take profit
                      </label>
                      {props.rewardPts !== null && (
                        <span className="text-[11px] tabular-nums" style={{ color: "var(--lr-profit)" }}>
                          {fmtPts(props.rewardPts)} pts
                        </span>
                      )}
                    </div>
                    <input
                      id="flow-tp"
                      inputMode="decimal"
                      autoComplete="off"
                      value={props.takeProfit}
                      onChange={(e) => props.onTakeProfitChange(e.target.value)}
                      onBlur={props.onTakeProfitBlur}
                      placeholder="0.00"
                      aria-invalid={
                        Boolean(
                          props.levelNote &&
                            targetN !== null &&
                            entryN !== null &&
                            (isLong ? targetN <= entryN : targetN >= entryN),
                        ) || undefined
                      }
                      className="lr-input w-full px-3 py-2 text-[15px] font-semibold tabular-nums"
                    />
                  </div>
                </div>

                {props.levelNote && (
                  <p role="status" className="text-[12px] font-medium" style={{ color: "var(--lr-loss)" }}>
                    {props.levelNote}
                  </p>
                )}

                {/* Trailing SL Log (Restored — Always Accessible!) */}
                <div className="border-t pt-3 space-y-2.5" style={{ borderColor: "var(--lr-border)" }}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <IconTrail className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--lr-accent-bright)" }} />
                      <span className="whitespace-nowrap text-[12.5px] font-semibold" style={{ color: "var(--lr-text-primary)" }}>
                        Stop trail
                      </span>
                      <span
                        className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                        style={
                          trail.movedCount > 0
                            ? {
                                background:
                                  trail.trailedPts !== null && trail.trailedPts < 0
                                    ? "var(--lr-loss-bg)"
                                    : "var(--lr-profit-bg)",
                                color:
                                  trail.trailedPts !== null && trail.trailedPts < 0
                                    ? "var(--lr-loss)"
                                    : "var(--lr-profit)",
                              }
                            : {
                                background: "var(--lr-bg-elevated)",
                                color: "var(--lr-text-muted)",
                              }
                        }
                      >
                        {trail.movedCount} {trail.movedCount === 1 ? "move" : "moves"}
                      </span>
                    </div>

                    {!addingSl && (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          setAddingSl(true);
                        }}
                        className="lr-pill inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold active:scale-95"
                      >
                        <IconPlus className="h-3 w-3" />
                        <span>{slSteps.length === 0 ? "Trail SL" : `SL${slSteps.length + 1}`}</span>
                      </button>
                    )}
                  </div>

                  {/* Initial -> Final summary strip */}
                  {slSteps.length >= 2 && trail.initialSl !== null && trail.finalSl !== null && (
                    <div
                      className="flex items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] tabular-nums"
                      style={{
                        background: "var(--lr-bg-elevated)",
                        color: "var(--lr-text-secondary)",
                      }}
                    >
                      <span>
                        {slSteps[0]!.label} <strong style={{ color: "var(--lr-text-primary)" }}>{trail.initialSl}</strong>
                        {" \u2192 "}
                        {slSteps[slSteps.length - 1]!.label}{" "}
                        <strong style={{ color: "var(--lr-text-primary)" }}>{trail.finalSl}</strong>
                      </span>
                      {trail.trailedPts !== null && (
                        <span
                          className="font-semibold"
                          style={{ color: trail.trailedPts >= 0 ? "var(--lr-profit)" : "var(--lr-loss)" }}
                        >
                          {trail.trailedPts >= 0 ? "+" : "\u2212"}
                          {fmtPts(Math.abs(trail.trailedPts))} pts
                        </span>
                      )}
                    </div>
                  )}

                  {/* Inline SL adder */}
                  <AnimatePresence initial={false}>
                    {addingSl && (
                      <motion.div
                        key="add-sl"
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: "auto" }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={EXPAND}
                        className="overflow-hidden"
                      >
                        <div className="flex items-center gap-1.5 pt-0.5">
                          <span className="shrink-0 text-[12px] font-semibold" style={{ color: "var(--lr-accent-bright)" }}>
                            SL{slSteps.length === 0 ? 2 : slSteps.length + 1}
                          </span>
                          <input
                            autoFocus
                            inputMode="decimal"
                            value={nextSlInput}
                            onChange={(e) => setNextSlInput(e.target.value.replace(/[^\d.]/g, ""))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                commitNewSl();
                              } else if (e.key === "Escape") {
                                setAddingSl(false);
                              }
                            }}
                            placeholder={stopN != null ? `Was ${stopN}` : "New SL price"}
                            className="lr-input min-w-0 flex-1 px-2.5 py-1.5 text-[13.5px] font-semibold tabular-nums"
                          />
                          <button
                            type="button"
                            onClick={commitNewSl}
                            disabled={!nextSlInput.trim()}
                            className="rounded-lg px-3 py-1.5 text-[12px] font-semibold disabled:opacity-40"
                            style={{
                              background: "var(--lr-accent)",
                              color: "var(--lr-accent-on)",
                            }}
                          >
                            Add
                          </button>
                          <button
                            type="button"
                            onClick={() => setAddingSl(false)}
                            className="px-1.5 py-1.5 text-[12px]"
                            style={{ color: "var(--lr-text-muted)" }}
                          >
                            ×
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Recorded SL steps + interactive reason drawer */}
                  {slSteps.length > 0 && (
                    <ul className="space-y-1.5">
                      {visibleSlSteps.map((s, idx) => {
                        const pts = favorableMovePts(props.direction, s.fromPrice, s.toPrice);
                        const opt = stopReasonOption(s.reasonKey);
                        const isEditing = activeSlPrompt?.id === s.id;
                        const needsReason = s.fromPrice !== null && !opt && !s.note?.trim();
                        const showExpandMiddleBtn = canCollapseMiddle && !showAllSlSteps && !middleHasActive && idx === 1;
                        const timeStr = fmtAtTime(s.at);

                        return (
                          <li key={s.id}>
                            {showExpandMiddleBtn && (
                              <button
                                type="button"
                                onClick={() => setShowAllSlSteps(true)}
                                className="mb-1.5 w-full rounded-lg py-1 text-center text-[11.5px] font-medium"
                                style={{
                                  background: "var(--lr-bg-elevated)",
                                  color: "var(--lr-text-muted)",
                                }}
                              >
                                Show {hiddenSlice.length} earlier {hiddenSlice.length === 1 ? "move" : "moves"}
                              </button>
                            )}
                            <div
                              className="rounded-xl p-2.5 transition-colors"
                              style={{
                                background: "var(--lr-bg-elevated)",
                                border: needsReason
                                  ? "1px solid var(--lr-accent-border)"
                                  : "1px solid var(--lr-border)",
                              }}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  haptic.selection();
                                  setEditingSlId(isEditing ? null : s.id);
                                }}
                                className="w-full text-left"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className="rounded px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums"
                                      style={{
                                        background: "var(--lr-bg-input)",
                                        color: "var(--lr-text-primary)",
                                      }}
                                    >
                                      {s.label}
                                    </span>
                                    <span className="text-[13.5px] font-semibold tabular-nums" style={{ color: "var(--lr-text-primary)" }}>
                                      {s.toPrice}
                                    </span>
                                    {pts !== null && (
                                      <span
                                        className="text-[11px] font-semibold tabular-nums"
                                        style={{ color: pts >= 0 ? "var(--lr-profit)" : "var(--lr-loss)" }}
                                      >
                                        {pts >= 0 ? "+" : "\u2212"}
                                        {fmtPts(Math.abs(pts))}
                                      </span>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {s.source === "tradingview" && (
                                      <span
                                        className="rounded px-1.5 py-0.5 text-[10px] font-semibold"
                                        style={{
                                          background: "var(--lr-accent-bg)",
                                          color: "var(--lr-accent-bright)",
                                        }}
                                      >
                                        {stepSourceTag}
                                      </span>
                                    )}
                                    {timeStr && (
                                      <span className="text-[10.5px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                                        {timeStr}
                                      </span>
                                    )}
                                    <IconChevron
                                      className={cn("h-3 w-3 transition-transform", isEditing && "rotate-180")}
                                      style={{ color: "var(--lr-text-muted)" }}
                                    />
                                  </div>
                                </div>

                                <div className="mt-1 flex items-center justify-between gap-2 text-[11.5px]">
                                  <span
                                    className="truncate"
                                    style={{
                                      color: needsReason
                                        ? "var(--lr-accent-bright)"
                                        : s.note?.trim() || opt?.label
                                          ? "var(--lr-text-secondary)"
                                          : "var(--lr-text-muted)",
                                    }}
                                  >
                                    {s.note?.trim() || opt?.label || (needsReason ? "Why did you move it?" : stopMoveLabel(s.move))}
                                  </span>
                                  {s.fromPrice !== null && (
                                    <span className="shrink-0 tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                                      from {s.fromPrice}
                                    </span>
                                  )}
                                </div>
                              </button>

                              {/* Inline Reason Picker */}
                              <AnimatePresence initial={false}>
                                {isEditing && (
                                  <motion.div
                                    key="why"
                                    initial={{ opacity: 0, height: 0 }}
                                    animate={{ opacity: 1, height: "auto" }}
                                    exit={{ opacity: 0, height: 0 }}
                                    transition={EXPAND}
                                    className="overflow-hidden"
                                  >
                                    <div className="mt-2.5 space-y-2 border-t pt-2.5" style={{ borderColor: "var(--lr-border)" }}>
                                      <div className="flex flex-wrap gap-1.5">
                                        {STOP_REASON_OPTIONS.map((o) => (
                                          <button
                                            key={o.key}
                                            type="button"
                                            data-selected={s.reasonKey === o.key}
                                            data-tone={o.tone === "good" ? "profit" : undefined}
                                            onClick={() => setSlReason(s.id, o.key)}
                                            className="lr-pill rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                                          >
                                            {o.label}
                                          </button>
                                        ))}
                                      </div>
                                      <input
                                        value={s.note ?? ""}
                                        maxLength={140}
                                        onChange={(e) => setSlNote(s.id, e.target.value)}
                                        placeholder="Note why you moved it…"
                                        className="lr-input w-full px-2.5 py-1.5 text-[12.5px]"
                                      />
                                      {(s.reasonKey || s.note?.trim()) && (
                                        <div className="flex justify-end">
                                          <button
                                            type="button"
                                            onClick={() => setEditingSlId(null)}
                                            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold"
                                            style={{
                                              background: "var(--lr-accent-bg)",
                                              color: "var(--lr-accent-bright)",
                                            }}
                                          >
                                            <IconCheckMark className="h-3 w-3" /> Done
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </motion.div>
                                )}
                              </AnimatePresence>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              {/* Excursion & Exit Card (MFE / MAE — auto-expands on data) */}
              <section className="lr-card p-4" aria-label="Excursion and exit">
                <button
                  type="button"
                  aria-expanded={excursionOpen}
                  onClick={() => {
                    haptic.selection();
                    setExcursionOpen((v) => !v);
                  }}
                  className="flex w-full items-center justify-between gap-2 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="lr-section-label">MFE / MAE &amp; Exit</span>
                    {capture?.capturePct != null && (
                      <span
                        className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                        style={{
                          background: capture.capturePct >= 60 ? "var(--lr-profit-bg)" : "var(--lr-accent-bg)",
                          color: capture.capturePct >= 60 ? "var(--lr-profit)" : "var(--lr-accent-bright)",
                        }}
                      >
                        {capture.capturePct}% kept
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[12px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                    {!excursionOpen && (props.maxProfit.trim() || props.maxLoss.trim()) && (
                      <span>
                        {[
                          props.maxProfit.trim() ? `+${props.sym}${props.maxProfit}` : null,
                          props.maxLoss.trim() ? `\u2212${props.sym}${props.maxLoss.replace(/^-/, "")}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    )}
                    <IconChevron className={cn("h-3.5 w-3.5 transition-transform duration-200", excursionOpen && "rotate-180")} />
                  </div>
                </button>

                <AnimatePresence initial={false}>
                  {excursionOpen && (
                    <motion.div
                      key="excursion-body"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={EXPAND}
                      className="overflow-hidden"
                    >
                      <div className="mt-3.5 space-y-3.5 border-t pt-3.5" style={{ borderColor: "var(--lr-border)" }}>
                        <div className="grid grid-cols-2 gap-2.5">
                          <label className="space-y-1">
                            <span className="lr-field-label block">MFE ({props.sym})</span>
                            <input
                              inputMode="decimal"
                              value={props.maxProfit}
                              onChange={(e) => props.onMaxProfitChange(e.target.value.replace(/[^\d.]/g, ""))}
                              placeholder="0.00"
                              className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                              style={{ color: props.maxProfit ? "var(--lr-profit)" : undefined }}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="lr-field-label block">Peak price</span>
                            <input
                              inputMode="decimal"
                              value={props.maxProfitPrice}
                              onChange={(e) => props.onMaxProfitPriceChange(e.target.value.replace(/[^\d.]/g, ""))}
                              placeholder="—"
                              className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="lr-field-label block">MAE ({props.sym})</span>
                            <input
                              inputMode="decimal"
                              value={props.maxLoss}
                              onChange={(e) => props.onMaxLossChange(e.target.value.replace(/[^\d.]/g, ""))}
                              placeholder="0.00"
                              className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                              style={{ color: props.maxLoss ? "var(--lr-loss)" : undefined }}
                            />
                          </label>
                          <label className="space-y-1">
                            <span className="lr-field-label block">Worst price</span>
                            <input
                              inputMode="decimal"
                              value={props.maxLossPrice}
                              onChange={(e) => props.onMaxLossPriceChange(e.target.value.replace(/[^\d.]/g, ""))}
                              placeholder="—"
                              className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                            />
                          </label>
                        </div>

                        {/* Exit Reason */}
                        <div className="space-y-2">
                          <span className="lr-field-label block">
                            Exit type{exitN != null ? ` · ${exitN}` : ""}
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {EXIT_REASON_OPTIONS.map((o) => (
                              <button
                                key={o.key}
                                type="button"
                                data-selected={props.exitReason === o.key}
                                data-tone={o.key === "tp" || o.key === "trailed-sl" ? "profit" : undefined}
                                onClick={() => {
                                  haptic.selection();
                                  const next = props.exitReason === o.key ? null : o.key;
                                  props.onExitReasonChange(next);
                                  if (next !== "trailed-sl" && next !== "sl") props.onExitLinkedStopIdChange(null);
                                  else if (slSteps.length > 0 && !props.exitLinkedStopId) {
                                    props.onExitLinkedStopIdChange(slSteps[slSteps.length - 1]!.id);
                                  }
                                }}
                                className="lr-pill rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                              >
                                {o.label}
                              </button>
                            ))}
                          </div>

                          {(props.exitReason === "trailed-sl" || props.exitReason === "sl") && slSteps.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="text-[11px]" style={{ color: "var(--lr-text-muted)" }}>
                                Linked stop:
                              </span>
                              {slSteps.map((s) => (
                                <button
                                  key={s.id}
                                  type="button"
                                  data-selected={props.exitLinkedStopId === s.id}
                                  onClick={() => {
                                    haptic.selection();
                                    props.onExitLinkedStopIdChange(props.exitLinkedStopId === s.id ? null : s.id);
                                  }}
                                  className="lr-pill rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                                >
                                  {s.label} ({s.toPrice})
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Profit-left reason */}
                        {showProfitLeftPrompt && (
                          <div className="space-y-2 border-t pt-3" style={{ borderColor: "var(--lr-border)" }}>
                            <span className="lr-field-label block">
                              {capture && capture.gaveBack > 0
                                ? `Left ${formatSignedMoney(capture.gaveBack, props.currency as never)} on table — why?`
                                : "Exit reason"}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {PROFIT_LEFT_REASON_OPTIONS.map((o) => (
                                <button
                                  key={o.key}
                                  type="button"
                                  data-selected={props.profitLeftReasonKey === o.key}
                                  data-tone={o.tone === "good" ? "profit" : undefined}
                                  onClick={() => {
                                    haptic.selection();
                                    props.onProfitLeftReasonKeyChange(props.profitLeftReasonKey === o.key ? null : o.key);
                                  }}
                                  className="lr-pill rounded-full px-2.5 py-1 text-[11.5px] font-medium"
                                >
                                  {o.label}
                                </button>
                              ))}
                            </div>
                            <input
                              value={props.profitLeftReason}
                              maxLength={180}
                              onChange={(e) => props.onProfitLeftReasonChange(e.target.value)}
                              placeholder="Note on exit timing…"
                              className="lr-input w-full px-2.5 py-1.5 text-[12.5px]"
                            />
                          </div>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </section>

              {/* Synced Partial Exits / Linked Hedges summary (only when broker extension captured them) */}
              {(props.partialExits.length > 0 || props.linkedHedges.length > 0) && (
                <section className="lr-card p-3.5 space-y-1.5 text-[12px]">
                  <span className="lr-section-label block">Broker fills</span>
                  {props.partialExits.length > 0 && (
                    <p style={{ color: "var(--lr-text-secondary)" }}>
                      {props.partialExits.length} partial {props.partialExits.length === 1 ? "exit" : "exits"} synced
                    </p>
                  )}
                  {props.linkedHedges.length > 0 && (
                    <p style={{ color: "var(--lr-text-secondary)" }}>
                      {props.linkedHedges.length} linked {props.linkedHedges.length === 1 ? "hedge" : "hedges"} synced
                    </p>
                  )}
                </section>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* CSV Import Mode */
        <div className="lr-card p-6 space-y-4">
          <input
            ref={importRef}
            type="file"
            accept=".csv,.txt,.tsv,text/csv,text/plain"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) props.onLoadImportFile(f);
              e.target.value = "";
            }}
          />
          {!props.importRows ? (
            <>
              <button
                type="button"
                onClick={() => importRef.current?.click()}
                className="flex w-full flex-col items-center gap-2 rounded-2xl border border-dashed px-6 py-12 transition-colors"
                style={{
                  borderColor: "var(--lr-border-strong)",
                  background: "var(--lr-bg-elevated)",
                }}
              >
                <IconUpload className="h-5 w-5" style={{ color: "var(--lr-accent-bright)" }} />
                <span className="text-[15px] font-semibold" style={{ color: "var(--lr-text-primary)" }}>
                  Choose CSV export
                </span>
                <span className="text-[12.5px]" style={{ color: "var(--lr-text-muted)" }}>
                  Broker or spreadsheet file
                </span>
              </button>
              {props.importError && (
                <p className="text-[13px] font-medium" style={{ color: "var(--lr-loss)" }}>
                  {props.importError}
                </p>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-[14px]">
                <span className="flex items-center gap-2 font-semibold" style={{ color: "var(--lr-text-primary)" }}>
                  <span
                    className="grid h-5 w-5 place-items-center rounded-full"
                    style={{ background: "var(--lr-profit-bg)", color: "var(--lr-profit)" }}
                  >
                    <IconCheckMark className="h-3 w-3" />
                  </span>
                  {props.importRows.length} {props.importRows.length === 1 ? "trade" : "trades"} ready
                </span>
                <button
                  type="button"
                  onClick={props.onClearImport}
                  className="text-[13px] font-medium hover:underline"
                  style={{ color: "var(--lr-accent-bright)" }}
                >
                  Change file
                </button>
              </div>
              <ul
                className="divide-y overflow-hidden rounded-xl"
                style={{
                  background: "var(--lr-bg-elevated)",
                  border: "1px solid var(--lr-border)",
                  borderColor: "var(--lr-border)",
                }}
              >
                {props.importRows.slice(0, 4).map((r, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between px-4 py-2.5 text-[13.5px]"
                    style={{ borderColor: "var(--lr-border)" }}
                  >
                    <span style={{ color: "var(--lr-text-secondary)" }}>
                      {r.date} · <strong style={{ color: "var(--lr-text-primary)" }}>{r.instrument}</strong>
                    </span>
                    <span
                      className="font-semibold tabular-nums"
                      style={{
                        color: r.pnl > 0 ? "var(--lr-profit)" : r.pnl < 0 ? "var(--lr-loss)" : "var(--lr-text-muted)",
                      }}
                    >
                      {r.pnl}
                    </span>
                  </li>
                ))}
                {props.importRows.length > 4 && (
                  <li className="px-4 py-2 text-[12.5px]" style={{ color: "var(--lr-text-muted)" }}>
                    +{props.importRows.length - 4} more
                  </li>
                )}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
