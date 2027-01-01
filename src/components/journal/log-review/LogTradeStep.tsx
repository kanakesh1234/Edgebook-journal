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
  recordPriceAdjustment,
  stopMoveLabel,
  stopReasonOption,
  summarizeStopTrail,
  type TradingViewSnapshot,
} from "@/lib/stop-trail";
import {
  PARTIAL_REASON_OPTIONS,
  computeLegPnl,
  type PartialsPnlBreakdown,
} from "@/lib/partial-exits";
import { formatDateMedium, formatSignedMoney, nyHhmm, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn, uid } from "@/lib/utils";
import {
  TimeField,
  currentNyTimeHHMM,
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
import { GlassCard, InsetGroup, InsetRow, Pill, SegmentedControl, SPRING_PRESS } from "@/components/ui/apple";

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
  pnlManualOverride: boolean;
  partialsBreakdown: PartialsPnlBreakdown;
  onRecalculatePnlFromPartials: () => void;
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
  maxLoss: string;
  onMaxLossChange: (v: string) => void;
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
  onPartialExitsChange: (next: PartialExitFill[]) => void;
  linkedHedges: LinkedHedgeFill[];
  onSyncBroker: () => void;
  newsSlot?: React.ReactNode;
  winOddsSlot?: React.ReactNode;
  importRows: ImportRowPreview[] | null;
  importError: string | null;
  onLoadImportFile: (file: File) => void;
  onClearImport: () => void;
}

const EXPAND = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

const cleanNumber = (v: string) => v.replace(/[^\d.\-−]/g, "").replace("−", "-");
const cleanPriceInput = (v: string) => {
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
const fmtAtTime = (ts?: number, explicit?: string | null) => {
  if (explicit && explicit.trim()) return `${explicit.trim()} NY`;
  return ts && Number.isFinite(ts) ? `${nyHhmm(ts)} NY` : null;
};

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
  const holdPopRef = useRef<HTMLDivElement>(null);

  const [pnlFocused, setPnlFocused] = useState(false);
  const [tweenDisplay, setTweenDisplay] = useState<string | null>(null);
  const prevNumRef = useRef<number | null>(Number.isFinite(props.pnlValue) ? props.pnlValue : null);

  const [holdEditOpen, setHoldEditOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  // Stop trail state
  const [addingSl, setAddingSl] = useState(false);
  const [nextSlInput, setNextSlInput] = useState("");
  const [editingSlId, setEditingSlId] = useState<string | null>(null);
  const [showAllSlSteps, setShowAllSlSteps] = useState(false);

  // Partial exits state
  const [partialFormOpen, setPartialFormOpen] = useState(false);
  const [editingPartialIdx, setEditingPartialIdx] = useState<number | null>(null);
  const [partialPrice, setPartialPrice] = useState("");
  const [partialQty, setPartialQty] = useState("1");
  const [partialTime, setPartialTime] = useState("");
  const [partialReason, setPartialReason] = useState("");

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

  // Close top hold-time popover on outside click or Escape
  useEffect(() => {
    if (!holdEditOpen) return;
    const onDown = (e: MouseEvent) => {
      if (holdPopRef.current && !holdPopRef.current.contains(e.target as Node)) {
        setHoldEditOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setHoldEditOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [holdEditOpen]);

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

  // Smooth rAF tween on programmatic / sign / partial-auto changes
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
      setTweenDisplay(formatThousandsLive(rounded));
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

  const removeSlStep = (id: string) => {
    haptic.selection();
    const next = props.stopAdjustments.filter((a) => a.id !== id);
    props.onStopAdjustmentsChange(next);
    const lastSl = next.filter((a) => a.kind === "sl").pop();
    if (lastSl) props.onCurrentStopChange(String(lastSl.toPrice));
    if (editingSlId === id) setEditingSlId(null);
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

  // Partial exits CRUD
  const openAddPartial = () => {
    haptic.selection();
    setEditingPartialIdx(null);
    setPartialPrice("");
    setPartialQty("1");
    setPartialTime(props.exitTime || props.entryTime || currentNyTimeHHMM());
    setPartialReason("");
    setPartialFormOpen(true);
  };

  const openEditPartial = (idx: number) => {
    const p = props.partialExits[idx];
    if (!p) return;
    haptic.selection();
    setEditingPartialIdx(idx);
    setPartialPrice(String(p.price));
    setPartialQty(String(p.qty));
    setPartialTime(p.time || (p.at ? nyHhmm(p.at) : ""));
    setPartialReason(p.reason ?? "");
    setPartialFormOpen(true);
  };

  const closePartialForm = () => {
    setPartialFormOpen(false);
    setEditingPartialIdx(null);
  };

  const draftPartialPriceN = parsePrice(partialPrice);
  const draftPartialQtyN = parsePrice(partialQty);
  const draftPartialPnl =
    draftPartialPriceN !== null && draftPartialQtyN !== null && draftPartialQtyN > 0
      ? computeLegPnl({
          direction: props.direction,
          entryPrice: entryN,
          exitPrice: draftPartialPriceN,
          qty: draftPartialQtyN,
          pointValue: props.partialsBreakdown.pointValue,
        })
      : null;

  const commitPartial = () => {
    if (draftPartialPriceN === null || draftPartialPriceN <= 0) return;
    if (draftPartialQtyN === null || draftPartialQtyN <= 0) return;
    haptic.selection();
    const existing = editingPartialIdx !== null ? props.partialExits[editingPartialIdx] : undefined;
    const fill: PartialExitFill = {
      id: existing?.id ?? uid("px"),
      symbol: props.finalInstrument,
      price: draftPartialPriceN,
      qty: draftPartialQtyN,
      pnl: draftPartialPnl,
      at: existing?.at ?? Date.now(),
      time: partialTime.trim() || null,
      kind: existing?.kind ?? "manual",
      reason: partialReason.trim() || null,
    };
    const next =
      editingPartialIdx !== null
        ? props.partialExits.map((item, idx) => (idx === editingPartialIdx ? fill : item))
        : [...props.partialExits, fill];
    props.onPartialExitsChange(next);
    closePartialForm();
  };

  const removePartial = (idx: number) => {
    haptic.selection();
    const next = props.partialExits.filter((_, i) => i !== idx);
    props.onPartialExitsChange(next);
    if (editingPartialIdx === idx) closePartialForm();
  };

  const unsignedRaw = props.pnl.replace(/^-/, "");
  const formattedUnsigned = formatThousandsLive(unsignedRaw);
  const shownPnl = !pnlFocused && tweenDisplay !== null ? tweenDisplay : formattedUnsigned;
  const hasAnyPnl = Boolean(unsignedRaw || props.isPnlNegative);

  const pnlColor = props.pnlInvalid
    ? "var(--lr-loss)"
    : props.pnlValue > 0
      ? "var(--lr-profit)"
      : props.pnlValue < 0 || props.isPnlNegative
        ? "var(--lr-loss)"
        : "var(--lr-text-primary)";

  const heroGlow =
    props.pnlValue > 0
      ? "radial-gradient(60% 90% at 15% 40%, color-mix(in srgb, var(--profit) 9%, transparent), transparent 75%)"
      : props.pnlValue < 0 || props.isPnlNegative
        ? "radial-gradient(60% 90% at 15% 40%, color-mix(in srgb, var(--loss) 9%, transparent), transparent 75%)"
        : "none";

  const rrRatio =
    props.riskPts !== null && props.riskPts > 0 && props.rewardPts !== null
      ? `1 : ${(props.rewardPts / props.riskPts).toFixed(1)}`
      : null;

  const canManualEditHold = props.autoHoldMin === null || Boolean(props.manualHoldMin.trim());
  const hasAutoPartialsPnl =
    props.partialExits.length > 0 && props.partialsBreakdown.totalNetPnl !== null;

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
      className="lr-scope lr-ambient-layer space-y-4 pb-6"
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      {/* 1. Header row: Title + Quiet Context Caption + Top Hold Time Readout + Broker Sync */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2
            className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.03em] leading-tight"
            style={{ color: "var(--lr-text-primary)" }}
          >
            Log trade
          </h2>
          <p className="mt-0.5 text-[13px] font-medium tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
            {[
              props.finalInstrument,
              formatDateMedium(props.tradeDate),
              props.direction ? (props.direction === "long" ? "Long" : "Short") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {/* Top Hold Time Readout (auto-calculated; click-to-edit popover ONLY when times are missing or overridden) */}
          {props.mode === "manual" && (
            <div ref={holdPopRef} className="relative">
              {canManualEditHold ? (
                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                  transition={SPRING_PRESS}
                  aria-expanded={holdEditOpen}
                  aria-label={
                    props.holdDurationLabel
                      ? `Hold time ${props.holdDurationLabel}, edit minutes`
                      : "Set hold time manually"
                  }
                  onClick={() => {
                    haptic.selection();
                    setHoldEditOpen((v) => !v);
                  }}
                  data-selected={Boolean(props.manualHoldMin.trim()) || holdEditOpen}
                  className="lr-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium tabular-nums"
                >
                  <IconClock className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--lr-accent-bright)" }} />
                  <span>{props.holdDurationLabel ?? "Hold time"}</span>
                </motion.button>
              ) : (
                <span
                  role="status"
                  aria-label={`Hold time ${props.holdDurationLabel}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-semibold tabular-nums"
                  style={{
                    background: "var(--lr-bg-surface)",
                    border: "1px solid var(--lr-border)",
                    color: "var(--lr-text-primary)",
                  }}
                >
                  <IconClock className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--lr-accent-bright)" }} />
                  <span>{props.holdDurationLabel}</span>
                </span>
              )}

              <AnimatePresence>
                {holdEditOpen && canManualEditHold && (
                  <motion.div
                    initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
                    animate={reduceMotion ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
                    exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.97 }}
                    transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                    role="dialog"
                    aria-label="Edit hold time"
                    className="lr-card absolute right-0 top-10 z-40 w-56 p-3 shadow-2xl"
                    style={{
                      background: "var(--lr-bg-elevated)",
                      backdropFilter: "blur(24px)",
                      WebkitBackdropFilter: "blur(24px)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2 pb-2">
                      <label htmlFor="flow-hold-min" className="lr-section-label">
                        Hold time (min)
                      </label>
                      {props.manualHoldMin.trim() && (
                        <button
                          type="button"
                          onClick={() => {
                            haptic.selection();
                            props.onManualHoldMinChange("");
                            setHoldEditOpen(false);
                          }}
                          className="text-[11.5px] font-semibold hover:underline"
                          style={{ color: "var(--lr-accent-bright)" }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        id="flow-hold-min"
                        autoFocus
                        inputMode="numeric"
                        autoComplete="off"
                        value={props.manualHoldMin}
                        onChange={(e) =>
                          props.onManualHoldMinChange(e.target.value.replace(/[^\d]/g, "").slice(0, 4))
                        }
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            setHoldEditOpen(false);
                          }
                        }}
                        placeholder="e.g. 12"
                        className="lr-input min-w-0 flex-1 px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          setHoldEditOpen(false);
                        }}
                        className="rounded-lg px-3 py-1.5 text-[12px] font-semibold"
                        style={{
                          background: "var(--lr-accent)",
                          color: "var(--lr-accent-on)",
                        }}
                      >
                        Done
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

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
                  · {props.sym}
                  {props.brokerFees.toFixed(2)} fee
                </span>
              )}
            </span>
          )}
          {!props.createdId && props.embedded && props.mode === "manual" && (
            <motion.button
              type="button"
              whileTap={reduceMotion ? undefined : { scale: 0.96 }}
              transition={SPRING_PRESS}
              aria-label={brokerLabel ? `Sync with ${brokerLabel}` : "Sync with broker"}
              title={brokerLabel ? `Sync with ${brokerLabel}` : "Sync with Vest Markets / TradingView"}
              onClick={props.onSyncBroker}
              className="lr-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium"
            >
              <IconSync className="h-3.5 w-3.5" style={{ color: "var(--lr-accent-bright)" }} />
              <span>Sync</span>
            </motion.button>
          )}
        </div>
      </div>

      {props.newsSlot}
      {props.winOddsSlot}

      {props.mode === "manual" ? (
        <div className="space-y-4">
          {/* 2. Hero Card — Net Result (P&L) + Direction + Live Metrics */}
          <GlassCard
            padding="md"
            className="space-y-4 transition-[background-image] duration-300"
            style={{ backgroundImage: heroGlow }}
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-12 sm:items-center">
              {/* P&L Hero Input */}
              <div className="sm:col-span-7">
                <div className="flex items-center justify-between gap-2">
                  <label htmlFor="flow-pnl" className="lr-section-label">
                    Net Result
                  </label>
                  {hasAutoPartialsPnl ? (
                    props.pnlManualOverride ? (
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          props.onRecalculatePnlFromPartials();
                        }}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums transition-opacity hover:opacity-90"
                        style={{
                          background: "var(--lr-accent-bg)",
                          color: "var(--lr-accent-bright)",
                        }}
                      >
                        Recalc {formatSignedMoney(props.partialsBreakdown.totalNetPnl!, props.currency as never)}
                      </button>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                        style={{
                          background: "var(--lr-accent-bg)",
                          color: "var(--lr-accent-bright)",
                        }}
                      >
                        Auto · Partials
                      </span>
                    )
                  ) : (
                    <span className="text-[11px]" style={{ color: "var(--lr-text-muted)" }}>
                      Tap sign or − to flip
                    </span>
                  )}
                </div>

                <motion.div
                  key={`pnl-pulse-${props.pnlPulseSeq}`}
                  animate={props.pnlPulseSeq > 0 ? { x: [0, -4, 4, -2, 0] } : undefined}
                  transition={{ duration: 0.28 }}
                  onClick={() => inputRef.current?.focus()}
                  className="mt-1.5 flex cursor-text items-baseline rounded-xl px-1 py-1"
                  style={
                    props.pnlPulseSeq > 0 && (!props.pnl.trim() || props.pnlInvalid)
                      ? { boxShadow: "0 0 0 2px var(--lr-loss-border)" }
                      : undefined
                  }
                >
                  <button
                    type="button"
                    aria-label={
                      props.isPnlNegative
                        ? "Outcome is negative, click to switch to positive"
                        : "Outcome is positive, click to switch to negative"
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      haptic.selection();
                      props.onTogglePnlSign();
                      inputRef.current?.focus();
                    }}
                    className="inline-flex shrink-0 select-none items-baseline rounded-md px-0.5 text-[42px] sm:text-[46px] font-semibold leading-[1.15] tracking-[-0.035em] transition-colors duration-200 hover:bg-well-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/55"
                    style={{
                      color: hasAnyPnl ? pnlColor : "var(--lr-text-placeholder)",
                      opacity: props.isPnlNegative ? 1 : 0.45,
                    }}
                  >
                    {props.isPnlNegative ? "\u2212" : "+"}
                  </button>
                  <span
                    aria-hidden
                    className="shrink-0 select-none pr-0.5 text-[42px] sm:text-[46px] font-semibold leading-[1.15] tracking-[-0.035em] transition-colors duration-200"
                    style={{ color: hasAnyPnl ? pnlColor : "var(--lr-text-placeholder)" }}
                  >
                    {props.sym}
                  </span>
                  <input
                    ref={inputRef}
                    id="flow-pnl"
                    aria-label="Profit or loss amount"
                    inputMode="decimal"
                    enterKeyHint="next"
                    autoComplete="off"
                    spellCheck={false}
                    value={shownPnl}
                    placeholder="0.00"
                    aria-invalid={props.pnlInvalid || undefined}
                    onFocus={() => {
                      setPnlFocused(true);
                      setTweenDisplay(null);
                    }}
                    onBlur={() => setPnlFocused(false)}
                    onKeyDown={(e) => {
                      if (e.key === "-" || e.key === "\u2212") {
                        e.preventDefault();
                        haptic.selection();
                        props.onTogglePnlSign();
                        return;
                      }
                      if (e.key === "+") {
                        e.preventDefault();
                        if (props.isPnlNegative) {
                          haptic.selection();
                          props.onSetPnlSign(false);
                        }
                        return;
                      }
                      if (e.key === "Backspace") {
                        const el = e.currentTarget;
                        if (el.selectionStart === 0 && el.selectionEnd === 0 && props.isPnlNegative) {
                          e.preventDefault();
                          haptic.selection();
                          props.onSetPnlSign(false);
                          return;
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
                      const nextCaret = mapCaretAfterCommas(formatted, digitsBefore);
                      if (formatted !== rawVal || nextCaret !== caret) {
                        requestAnimationFrame(() => {
                          if (document.activeElement === input) {
                            try {
                              input.setSelectionRange(nextCaret, nextCaret);
                            } catch {
                              // ignore
                            }
                          }
                        });
                      }
                    }}
                    className="min-w-0 flex-1 border-0 bg-transparent p-0 text-left !text-[42px] sm:!text-[46px] font-semibold !leading-[1.15] tracking-[-0.035em] tabular-nums transition-colors duration-200 placeholder:!text-[42px] sm:placeholder:!text-[46px] placeholder:font-semibold placeholder:!leading-[1.15] placeholder:tracking-[-0.035em] placeholder:text-[var(--lr-text-placeholder)] !shadow-none !outline-none !ring-0"
                    style={{ color: pnlColor, caretColor: "var(--lr-accent)" }}
                  />
                </motion.div>
                {props.pnlInvalid && (
                  <p role="alert" className="mt-1 text-[12.5px] font-medium" style={{ color: "var(--lr-loss)" }}>
                    Numbers only
                  </p>
                )}
              </div>

              {/* Direction */}
              <div
                className="space-y-2.5 sm:col-span-5 sm:border-l sm:pl-4"
                style={{ borderColor: "var(--lr-border)" }}
              >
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
                  className={cn(
                    "rounded-[12px]",
                    props.dirPulseSeq > 0 && !props.direction && "ring-2 ring-gold/55",
                  )}
                >
                  <SegmentedControl
                    value={props.direction}
                    label="Direction"
                    layoutId="lr-direction-thumb"
                    size="md"
                    fullWidth
                    onChange={(d) => props.onDirectionChange(d)}
                    options={[
                      { id: "long", label: "Long", tone: "profit" },
                      { id: "short", label: "Short", tone: "loss" },
                    ]}
                  />
                </motion.div>
              </div>
            </div>

            {liveMetrics.length > 0 && (
              <div
                className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-3"
                style={{ borderColor: "var(--lr-border)" }}
              >
                {liveMetrics.map((m) => (
                  <div key={m.k} className="min-w-0">
                    <span
                      className="block text-[10.5px] font-medium uppercase tracking-[0.05em]"
                      style={{ color: "var(--lr-text-muted)" }}
                    >
                      {m.k}
                    </span>
                    <span className="text-[13.5px] font-semibold tabular-nums" style={{ color: m.color }}>
                      {m.v}
                    </span>
                  </div>
                ))}
              </div>
            )}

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
                    className="flex items-center gap-2 rounded-xl px-3 py-2 text-[12.5px]"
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
          </GlassCard>

          {/* 3. Execution 2x2 Grid — Entry, Exit, Stop Loss (SL), Take Profit (TP) with identical GlassCard proportions */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="lr-section-label">Execution</h3>
              {rrRatio && (
                <span className="text-[12px] font-semibold tabular-nums" style={{ color: "var(--lr-text-secondary)" }}>
                  Plan {rrRatio}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" aria-label="Entry, exit, stop loss, and take profit">
              {/* Row 1, Col 1: Entry */}
              <GlassCard padding="sm" className="flex flex-col justify-between space-y-2.5">
                <div className="flex min-h-[26px] items-center justify-between gap-2">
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
              </GlassCard>

              {/* Row 1, Col 2: Exit */}
              <GlassCard padding="sm" className="flex flex-col justify-between space-y-2.5">
                <div className="flex min-h-[26px] items-center justify-between gap-2">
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
              </GlassCard>

              {/* Row 2, Col 1: Stop Loss (SL) — exact same card size, GlassCard style & input proportions */}
              <GlassCard padding="sm" className="flex flex-col justify-between space-y-2.5">
                <div className="flex min-h-[26px] items-center justify-between gap-2">
                  <label htmlFor="flow-sl" className="lr-field-label">
                    Stop loss
                  </label>
                  {props.riskPts !== null && (
                    <span className="text-[12px] font-medium tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                      {fmtPts(props.riskPts)} pts risk
                    </span>
                  )}
                </div>
                <input
                  id="flow-sl"
                  aria-label="Stop loss price"
                  inputMode="decimal"
                  enterKeyHint="next"
                  autoComplete="off"
                  value={props.stopLoss}
                  onChange={(e) => props.onStopLossChange(e.target.value)}
                  onBlur={props.onStopLossBlur}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      document.getElementById("flow-tp")?.focus();
                    }
                  }}
                  placeholder="0.00"
                  aria-invalid={
                    Boolean(
                      props.levelNote &&
                        stopN !== null &&
                        entryN !== null &&
                        (isLong ? stopN >= entryN : stopN <= entryN),
                    ) || undefined
                  }
                  className="lr-input w-full px-3 py-2 text-[16px] font-semibold tabular-nums"
                />
              </GlassCard>

              {/* Row 2, Col 2: Take Profit (TP) — exact same card size, GlassCard style & input proportions */}
              <GlassCard padding="sm" className="flex flex-col justify-between space-y-2.5">
                <div className="flex min-h-[26px] items-center justify-between gap-2">
                  <label htmlFor="flow-tp" className="lr-field-label">
                    Take profit
                  </label>
                  {props.rewardPts !== null && (
                    <span className="text-[12px] font-medium tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                      {fmtPts(props.rewardPts)} pts target
                    </span>
                  )}
                </div>
                <input
                  id="flow-tp"
                  aria-label="Take profit price"
                  inputMode="decimal"
                  enterKeyHint="done"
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
                  className="lr-input w-full px-3 py-2 text-[16px] font-semibold tabular-nums"
                />
              </GlassCard>
            </div>

            {props.levelNote && (
              <p role="status" className="text-[12px] font-medium" style={{ color: "var(--lr-loss)" }}>
                {props.levelNote}
              </p>
            )}
          </GlassCard>

          {/* 4. Trailing Stop Loss Card */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <IconTrail className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--lr-accent-bright)" }} />
                <h3 className="lr-section-label">Stop trail</h3>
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
                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                  transition={SPRING_PRESS}
                  onClick={() => {
                    haptic.selection();
                    setAddingSl(true);
                  }}
                  className="lr-pill inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold"
                >
                  <IconPlus className="h-3 w-3" />
                  <span>{slSteps.length === 0 ? "Trail SL" : `Add SL${slSteps.length + 1}`}</span>
                </motion.button>
              )}
            </div>

            {/* Initial -> Final summary strip */}
            {slSteps.length >= 2 && trail.initialSl !== null && trail.finalSl !== null && (
              <div
                className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px] tabular-nums"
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
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="shrink-0 text-[12px] font-semibold" style={{ color: "var(--lr-accent-bright)" }}>
                      SL{slSteps.length === 0 ? 2 : slSteps.length + 1}
                    </span>
                    <input
                      autoFocus
                      aria-label="New trailed stop loss price"
                      inputMode="decimal"
                      value={nextSlInput}
                      onChange={(e) => setNextSlInput(cleanPriceInput(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          commitNewSl();
                        } else if (e.key === "Escape") {
                          setAddingSl(false);
                        }
                      }}
                      placeholder={stopN != null ? `Was ${stopN}` : "New SL price"}
                      className="lr-input min-w-0 flex-1 px-3 py-1.5 text-[14px] font-semibold tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={commitNewSl}
                      disabled={!nextSlInput.trim()}
                      className="rounded-xl px-3.5 py-1.5 text-[12.5px] font-semibold disabled:opacity-40"
                      style={{
                        background: "var(--lr-accent)",
                        color: "var(--lr-accent-on)",
                      }}
                    >
                      Add
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel adding stop trail"
                      onClick={() => setAddingSl(false)}
                      className="px-2 py-1.5 text-[13px]"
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
              <ul className="space-y-2">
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
                          className="mb-2 w-full rounded-xl py-1.5 text-center text-[11.5px] font-medium"
                          style={{
                            background: "var(--lr-bg-elevated)",
                            color: "var(--lr-text-muted)",
                          }}
                        >
                          Show {hiddenSlice.length} earlier {hiddenSlice.length === 1 ? "move" : "moves"}
                        </button>
                      )}
                      <div
                        className="rounded-[14px] p-3 transition-colors"
                        style={{
                          background: "var(--lr-bg-elevated)",
                          border: needsReason
                            ? "1px solid var(--lr-accent-border)"
                            : "1px solid var(--lr-border)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              haptic.selection();
                              setEditingSlId(isEditing ? null : s.id);
                            }}
                            className="flex min-w-0 flex-1 items-center justify-between gap-2 text-left"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span
                                className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums"
                                style={{
                                  background: "var(--lr-bg-input)",
                                  color: "var(--lr-text-primary)",
                                }}
                              >
                                {s.label}
                              </span>
                              <span className="text-[14px] font-semibold tabular-nums" style={{ color: "var(--lr-text-primary)" }}>
                                {s.toPrice}
                              </span>
                              {pts !== null && (
                                <span
                                  className="text-[11.5px] font-semibold tabular-nums"
                                  style={{ color: pts >= 0 ? "var(--lr-profit)" : "var(--lr-loss)" }}
                                >
                                  {pts >= 0 ? "+" : "\u2212"}
                                  {fmtPts(Math.abs(pts))} pts
                                </span>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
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
                                <span className="text-[11px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                                  {timeStr}
                                </span>
                              )}
                              <IconChevron
                                className={cn("h-3.5 w-3.5 transition-transform", isEditing && "rotate-180")}
                                style={{ color: "var(--lr-text-muted)" }}
                              />
                            </div>
                          </button>

                          {s.source !== "tradingview" && (
                            <button
                              type="button"
                              aria-label={`Remove ${s.label}`}
                              onClick={() => removeSlStep(s.id)}
                              className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-[13px] transition-colors hover:bg-well-hover"
                              style={{ color: "var(--lr-text-muted)" }}
                            >
                              ×
                            </button>
                          )}
                        </div>

                        <div className="mt-1 flex items-center justify-between gap-2 text-[12px]">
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
                            {s.note?.trim() || opt?.label || (needsReason ? "Tap to add reason" : stopMoveLabel(s.move))}
                          </span>
                          {s.fromPrice !== null && (
                            <span className="shrink-0 tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                              from {s.fromPrice}
                            </span>
                          )}
                        </div>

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
                                    <Pill
                                      key={o.key}
                                      size="xs"
                                      selected={s.reasonKey === o.key}
                                      tone={o.tone === "good" ? "profit" : "gold"}
                                      onClick={() => setSlReason(s.id, o.key)}
                                    >
                                      {o.label}
                                    </Pill>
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
          </GlassCard>

          {/* 5. Partial Exits (Partials) Card with Live Net P&L Auto-Math */}
          <GlassCard padding="md" className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <h3 className="lr-section-label">Partial exits</h3>
                {props.partialExits.length > 0 && (
                  <span
                    className="whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                    style={{
                      background: "var(--lr-accent-bg)",
                      color: "var(--lr-accent-bright)",
                    }}
                  >
                    {props.partialExits.length} {props.partialExits.length === 1 ? "partial" : "partials"}
                  </span>
                )}
              </div>

              {!partialFormOpen && (
                <motion.button
                  type="button"
                  whileTap={reduceMotion ? undefined : { scale: 0.96 }}
                  transition={SPRING_PRESS}
                  onClick={openAddPartial}
                  className="lr-pill inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold"
                >
                  <IconPlus className="h-3 w-3" />
                  <span>Add partial</span>
                </motion.button>
              )}
            </div>

            {/* Inline Add / Edit Partial Exit Form */}
            <AnimatePresence initial={false}>
              {partialFormOpen && (
                <motion.div
                  key="partial-form"
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={EXPAND}
                  className="overflow-hidden"
                >
                  <div
                    className="space-y-3 rounded-[15px] p-3.5"
                    style={{
                      background: "var(--lr-bg-elevated)",
                      border: "1px solid var(--lr-border-strong)",
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold" style={{ color: "var(--lr-accent-bright)" }}>
                        {editingPartialIdx !== null ? `Edit partial #${editingPartialIdx + 1}` : `Partial #${props.partialExits.length + 1}`}
                      </span>
                      {draftPartialPnl !== null && (
                        <span
                          className="text-[12.5px] font-semibold tabular-nums"
                          style={{
                            color:
                              draftPartialPnl > 0
                                ? "var(--lr-profit)"
                                : draftPartialPnl < 0
                                  ? "var(--lr-loss)"
                                  : "var(--lr-text-primary)",
                          }}
                        >
                          {formatSignedMoney(draftPartialPnl, props.currency as never)}
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                      <div className="space-y-1">
                        <label htmlFor="partial-price" className="lr-field-label block">
                          Exit price
                        </label>
                        <input
                          id="partial-price"
                          autoFocus
                          inputMode="decimal"
                          value={partialPrice}
                          onChange={(e) => setPartialPrice(cleanPriceInput(e.target.value))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitPartial();
                            } else if (e.key === "Escape") {
                              closePartialForm();
                            }
                          }}
                          placeholder={props.entryPrice || "0.00"}
                          className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                        />
                      </div>

                      <div className="space-y-1">
                        <label htmlFor="partial-qty" className="lr-field-label block">
                          Qty / contracts
                        </label>
                        <input
                          id="partial-qty"
                          inputMode="decimal"
                          value={partialQty}
                          onChange={(e) => setPartialQty(e.target.value.replace(/[^\d.]/g, ""))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              commitPartial();
                            } else if (e.key === "Escape") {
                              closePartialForm();
                            }
                          }}
                          placeholder="1"
                          className="lr-input w-full px-2.5 py-1.5 text-[14px] font-semibold tabular-nums"
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="lr-field-label block">Time (NY)</span>
                        <div className="lr-input flex h-[34px] items-center px-2">
                          <TimeField
                            id="partial-time"
                            label="Partial exit time"
                            variant="inline"
                            value={partialTime}
                            onChange={setPartialTime}
                            tradingDateLabel={formatDateMedium(props.tradeDate)}
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="flex flex-wrap gap-1.5">
                        {PARTIAL_REASON_OPTIONS.map((o) => (
                          <Pill
                            key={o.key}
                            size="xs"
                            selected={partialReason === o.label}
                            tone="gold"
                            onClick={() => {
                              haptic.selection();
                              setPartialReason(partialReason === o.label ? "" : o.label);
                            }}
                          >
                            {o.label}
                          </Pill>
                        ))}
                      </div>
                      <input
                        aria-label="Partial exit reason"
                        value={partialReason}
                        maxLength={120}
                        onChange={(e) => setPartialReason(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            commitPartial();
                          }
                        }}
                        placeholder="Reason (e.g. Scale at 1R, Key level)…"
                        className="lr-input w-full px-2.5 py-1.5 text-[12.5px]"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-0.5">
                      <button
                        type="button"
                        onClick={closePartialForm}
                        className="rounded-lg px-3 py-1.5 text-[12.5px] font-medium"
                        style={{ color: "var(--lr-text-muted)" }}
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!draftPartialPriceN || !draftPartialQtyN}
                        onClick={commitPartial}
                        className="rounded-xl px-4 py-1.5 text-[12.5px] font-semibold disabled:opacity-40"
                        style={{
                          background: "var(--lr-accent)",
                          color: "var(--lr-accent-on)",
                        }}
                      >
                        {editingPartialIdx !== null ? "Update" : "Add partial"}
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Recorded Partials List */}
            {props.partialExits.length > 0 && (
              <div className="space-y-2">
                <ul className="space-y-1.5">
                  {props.partialExits.map((p, idx) => {
                    const legPnl = props.partialsBreakdown.partialPnls[idx] ?? null;
                    const timeStr = fmtAtTime(p.at, p.time);
                    return (
                      <li
                        key={p.id ?? `partial-${idx}`}
                        className="flex items-center justify-between gap-3 rounded-[14px] px-3 py-2.5"
                        style={{
                          background: "var(--lr-bg-elevated)",
                          border: "1px solid var(--lr-border)",
                        }}
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[13.5px] tabular-nums">
                            <span
                              className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold"
                              style={{
                                background: "var(--lr-bg-input)",
                                color: "var(--lr-text-muted)",
                              }}
                            >
                              P{idx + 1}
                            </span>
                            <strong style={{ color: "var(--lr-text-primary)" }}>{p.price}</strong>
                            <span style={{ color: "var(--lr-text-secondary)" }}>× {p.qty}</span>
                            {timeStr && (
                              <span className="text-[11.5px]" style={{ color: "var(--lr-text-muted)" }}>
                                · {timeStr}
                              </span>
                            )}
                          </div>
                          {p.reason && (
                            <p className="mt-0.5 truncate text-[12px]" style={{ color: "var(--lr-text-muted)" }}>
                              {p.reason}
                            </p>
                          )}
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                          {legPnl !== null && (
                            <span
                              className="text-[13.5px] font-semibold tabular-nums"
                              style={{
                                color:
                                  legPnl > 0
                                    ? "var(--lr-profit)"
                                    : legPnl < 0
                                      ? "var(--lr-loss)"
                                      : "var(--lr-text-primary)",
                              }}
                            >
                              {formatSignedMoney(legPnl, props.currency as never)}
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={`Edit partial ${idx + 1}`}
                            onClick={() => openEditPartial(idx)}
                            className="rounded-md px-1.5 py-0.5 text-[11.5px] font-medium transition-colors hover:bg-well-hover"
                            style={{ color: "var(--lr-text-secondary)" }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            aria-label={`Remove partial ${idx + 1}`}
                            onClick={() => removePartial(idx)}
                            className="grid h-6 w-6 place-items-center rounded-full text-[13px] transition-colors hover:bg-well-hover"
                            style={{ color: "var(--lr-text-muted)" }}
                          >
                            ×
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>

                {/* Live Partials + Final Exit P&L Breakdown */}
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-[12px] tabular-nums"
                  style={{
                    background: "var(--lr-bg-elevated)",
                    color: "var(--lr-text-secondary)",
                  }}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      Partials ({props.partialsBreakdown.partialQtySum}):{" "}
                      <strong
                        style={{
                          color:
                            props.partialsBreakdown.partialPnlSum > 0
                              ? "var(--lr-profit)"
                              : props.partialsBreakdown.partialPnlSum < 0
                                ? "var(--lr-loss)"
                                : "var(--lr-text-primary)",
                        }}
                      >
                        {formatSignedMoney(props.partialsBreakdown.partialPnlSum, props.currency as never)}
                      </strong>
                    </span>
                    {props.partialsBreakdown.remainingQty > 0 && (
                      <span>
                        Final ({props.partialsBreakdown.remainingQty}):{" "}
                        <strong
                          style={{
                            color:
                              props.partialsBreakdown.finalExitPnl != null && props.partialsBreakdown.finalExitPnl > 0
                                ? "var(--lr-profit)"
                                : props.partialsBreakdown.finalExitPnl != null && props.partialsBreakdown.finalExitPnl < 0
                                  ? "var(--lr-loss)"
                                  : "var(--lr-text-primary)",
                          }}
                        >
                          {props.partialsBreakdown.finalExitPnl !== null
                            ? formatSignedMoney(props.partialsBreakdown.finalExitPnl, props.currency as never)
                            : "—"}
                        </strong>
                      </span>
                    )}
                  </div>
                  {props.partialsBreakdown.totalNetPnl !== null && (
                    <span>
                      Net:{" "}
                      <strong
                        style={{
                          color:
                            props.partialsBreakdown.totalNetPnl > 0
                              ? "var(--lr-profit)"
                              : props.partialsBreakdown.totalNetPnl < 0
                                ? "var(--lr-loss)"
                                : "var(--lr-text-primary)",
                        }}
                      >
                        {formatSignedMoney(props.partialsBreakdown.totalNetPnl, props.currency as never)}
                      </strong>
                    </span>
                  )}
                </div>

                {props.partialsBreakdown.remainingQty === 0 && exitN !== null && (
                  <p className="text-[11.5px]" style={{ color: "var(--lr-text-muted)" }}>
                    All {props.partialsBreakdown.partialQtySum} contracts closed in partials — increase Quantity below to include the final exit.
                  </p>
                )}
              </div>
            )}

            {props.linkedHedges.length > 0 && (
              <p className="text-[12px]" style={{ color: "var(--lr-text-secondary)" }}>
                {props.linkedHedges.length} linked {props.linkedHedges.length === 1 ? "hedge" : "hedges"} synced
              </p>
            )}
          </GlassCard>

          {/* 6. Position Card — Instrument + Quantity + Rare Details */}
          <GlassCard padding="md" className="space-y-3.5">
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
                      <Pill
                        key={inst}
                        size="xs"
                        selected={props.finalInstrument === inst}
                        tone="gold"
                        onClick={() => {
                          haptic.selection();
                          props.onInstrumentChange(inst);
                        }}
                      >
                        {inst}
                      </Pill>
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
                  <motion.button
                    type="button"
                    whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                    transition={SPRING_PRESS}
                    aria-label="Decrease quantity"
                    disabled={props.quantityValue <= 1}
                    onClick={() => {
                      haptic.selection();
                      props.onStepQuantity(-1);
                    }}
                    className="lr-pill grid h-[38px] w-9 shrink-0 place-items-center rounded-[10px] text-[16px] font-medium disabled:opacity-35"
                  >
                    −
                  </motion.button>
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
                  <motion.button
                    type="button"
                    whileTap={reduceMotion ? undefined : { scale: 0.94 }}
                    transition={SPRING_PRESS}
                    aria-label="Increase quantity"
                    onClick={() => {
                      haptic.selection();
                      props.onStepQuantity(1);
                    }}
                    className="lr-pill grid h-[38px] w-9 shrink-0 place-items-center rounded-[10px] text-[16px] font-medium"
                  >
                    +
                  </motion.button>
                </div>
              </div>
            </div>

            {/* Progressive inline disclosure for Date & Manual R */}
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
          </GlassCard>

          {/* 7. MFE / MAE & Exit Card — Money values ONLY (no Peak/Worst price fields) */}
          <GlassCard padding="md">
            <button
              type="button"
              aria-expanded={excursionOpen}
              onClick={() => {
                haptic.selection();
                setExcursionOpen((v) => !v);
              }}
              className="flex w-full items-center justify-between gap-2 text-left"
            >
              <div className="flex min-w-0 items-center gap-2">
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
                    <InsetGroup>
                      <InsetRow label={`MFE (${props.sym})`} hint="Max favorable move in money">
                        <input
                          aria-label={`MFE (${props.sym})`}
                          inputMode="decimal"
                          value={props.maxProfit}
                          onChange={(e) => props.onMaxProfitChange(e.target.value.replace(/[^\d.]/g, ""))}
                          placeholder="0.00"
                          className="lr-input w-28 px-2.5 py-1.5 text-right text-[14px] font-semibold tabular-nums"
                          style={{ color: props.maxProfit ? "var(--lr-profit)" : undefined }}
                        />
                      </InsetRow>
                      <InsetRow label={`MAE (${props.sym})`} hint="Max adverse move in money">
                        <input
                          aria-label={`MAE (${props.sym})`}
                          inputMode="decimal"
                          value={props.maxLoss}
                          onChange={(e) => props.onMaxLossChange(e.target.value.replace(/[^\d.]/g, ""))}
                          placeholder="0.00"
                          className="lr-input w-28 px-2.5 py-1.5 text-right text-[14px] font-semibold tabular-nums"
                          style={{ color: props.maxLoss ? "var(--lr-loss)" : undefined }}
                        />
                      </InsetRow>
                    </InsetGroup>

                    {/* Exit Reason */}
                    <div className="space-y-2">
                      <span className="lr-field-label block">
                        Exit type{exitN != null ? ` · ${exitN}` : ""}
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        {EXIT_REASON_OPTIONS.map((o) => (
                          <Pill
                            key={o.key}
                            size="xs"
                            selected={props.exitReason === o.key}
                            tone={o.key === "tp" || o.key === "trailed-sl" ? "profit" : o.key === "sl" ? "loss" : "gold"}
                            onClick={() => {
                              haptic.selection();
                              const next = props.exitReason === o.key ? null : o.key;
                              props.onExitReasonChange(next);
                              if (next !== "trailed-sl" && next !== "sl") props.onExitLinkedStopIdChange(null);
                              else if (slSteps.length > 0 && !props.exitLinkedStopId) {
                                props.onExitLinkedStopIdChange(slSteps[slSteps.length - 1]!.id);
                              }
                            }}
                          >
                            {o.label}
                          </Pill>
                        ))}
                      </div>

                      {(props.exitReason === "trailed-sl" || props.exitReason === "sl") && slSteps.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <span className="text-[11px]" style={{ color: "var(--lr-text-muted)" }}>
                            Linked stop:
                          </span>
                          {slSteps.map((s) => (
                            <Pill
                              key={s.id}
                              size="xs"
                              selected={props.exitLinkedStopId === s.id}
                              tone="gold"
                              onClick={() => {
                                haptic.selection();
                                props.onExitLinkedStopIdChange(props.exitLinkedStopId === s.id ? null : s.id);
                              }}
                            >
                              {s.label} ({s.toPrice})
                            </Pill>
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
                            <Pill
                              key={o.key}
                              size="xs"
                              selected={props.profitLeftReasonKey === o.key}
                              tone={o.tone === "good" ? "profit" : "gold"}
                              onClick={() => {
                                haptic.selection();
                                props.onProfitLeftReasonKeyChange(props.profitLeftReasonKey === o.key ? null : o.key);
                              }}
                            >
                              {o.label}
                            </Pill>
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
          </GlassCard>
        </div>
      ) : (
        /* CSV Import Mode */
        <GlassCard padding="lg" className="space-y-4">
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
        </GlassCard>
      )}
    </div>
  );
}
