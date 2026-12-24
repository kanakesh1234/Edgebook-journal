"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Logical,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import type { CandleData } from "@/lib/backtesting/data/types";
import type { ChartType, DrawingObject, Timeframe } from "@/lib/backtesting/types";
import type { ChartScaleState } from "@/lib/backtesting/layouts";
import { candleIdxAtOrBefore } from "@/lib/backtesting/engine/candle-aggregator";
import { consumeCycleSwitch, useBacktest } from "@/lib/backtesting/store";
import {
  applyPriceZoomSnapshot,
  capturePriceZoomSnapshot,
  type LogicalViewSnapshot,
  type PriceZoomSnapshot,
} from "@/lib/backtesting/scale-transfer";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import { useFormationMode } from "@/lib/backtesting/playback-fx";
import { clearLiveTick, getLiveExecutionPrice, publishLiveTick, setLiveTickPaused, snapPriceToTick } from "@/lib/backtesting/live-tick";
import { haptic } from "@/lib/haptics";
import { CandleAnimator } from "./candle-animator";
import RiskHandles, { type LiveHandle } from "./risk-handles";
import { SessionWindowShadePrimitive } from "./window-shade-primitive";
import {
  getQuantityRules,
  resolveSessionInstrumentSpec,
  sanitizeOrderQty,
} from "@/lib/backtesting/prop-challenge";
import { candleColorsFor, paletteFor, useChartAppearance } from "@/lib/backtesting/appearance";
import { formatMoney } from "@/lib/format";
import { useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { DrawingsPrimitive } from "./drawings/primitive";
import { DrawingController } from "./drawings/controller";
import { Projector, timeframeSeconds } from "./drawings/projector";
import { fmtPrice, fmtSigned } from "./drawings/render";
import { emitCrosshairSync, onChartCommand, onCrosshairSync } from "./chart-bus";
import { TOOLS } from "@/lib/backtesting/drawings/tools";
import { setPaneVisibleRange } from "@/lib/backtesting/sync-transport";
import { I } from "./tv-icons";
import ChartContextMenu, { type ContextTarget } from "./context-menu";
import DrawingToolbar from "./drawing-toolbar";
import { IndicatorLayer, IndicatorLegend } from "./indicators-layer";
import { useIndicators } from "@/lib/backtesting/indicator-store";
import { ConceptOverlayPrimitive } from "./concept-engine/overlay-primitive";
import { usePhoneLayout } from "./mobile-sheet";
import type { AutoDrawingRenderMeta } from "@/lib/concept-engine/auto-mark";
import type { CleanViewMode, DensityMode } from "@/lib/concept-engine/config";
import type { SmtFeedbackProfile } from "@/lib/concept-engine/smt-feedback";
import type { ConceptObject, ReactionEvent } from "@/lib/concept-engine/types";

/* New York wall-clock: lightweight-charts prints UTC unless told otherwise,
   and the whole app speaks America/New_York. */
const NY_TZ = "America/New_York";
const nyFmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { timeZone: NY_TZ, hour12: false, ...opts });
const fmtTick = {
  time: nyFmt({ hour: "2-digit", minute: "2-digit" }),
  timeSec: nyFmt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  day: nyFmt({ day: "numeric", month: "short" }),
  month: nyFmt({ month: "short" }),
  year: nyFmt({ year: "numeric" }),
  full: nyFmt({ weekday: "short", day: "numeric", month: "short", year: "2-digit", hour: "2-digit", minute: "2-digit" }),
};
const toDate = (t: Time) => new Date(Number(t) * 1000);
const nyTickMark = (time: Time, type: TickMarkType): string => {
  const d = toDate(time);
  switch (type) {
    case TickMarkType.Year: return fmtTick.year.format(d);
    case TickMarkType.Month: return fmtTick.month.format(d);
    case TickMarkType.DayOfMonth: return fmtTick.day.format(d);
    case TickMarkType.TimeWithSeconds: return fmtTick.timeSec.format(d);
    default: return fmtTick.time.format(d);
  }
};

const FONT = "-apple-system, BlinkMacSystemFont, 'Trebuchet MS', Roboto, Ubuntu, sans-serif";
const TV_BLUE = "#2962FF";

const clampCoord = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Logical bar index of `barTime` on the full timeline (O(1) when aligned). */
function tipLogicalIdx(times: readonly number[], barTime: number | undefined, fallbackIdx: number): number {
  if (barTime === undefined || times.length === 0) return fallbackIdx;
  if (fallbackIdx >= 0 && fallbackIdx < times.length && times[fallbackIdx] === barTime) return fallbackIdx;
  let lo = 0, hi = times.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (times[mid] === barTime) return mid;
    if (times[mid] < barTime) lo = mid + 1;
    else hi = mid - 1;
  }
  return fallbackIdx;
}

function coordLabelsFor(d: DrawingObject): string[] {
  if (d.type === "long-position" || d.type === "short-position") {
    return d.points.map((_, i) => (i === 0 ? "Entry" : i === 1 ? "Profit" : "Stop"));
  }
  if (d.points.length <= 1) return ["Price"];
  return d.points.map((_, i) => `Point ${i + 1}`);
}

interface ChartProps {
  /** Unique identifier of this chart pane in a multi-chart layout. */
  paneId?: string;
  /** Whether this pane is the focused pane for toolbars/shortcuts. */
  isActive?: boolean;
  /** True when multiple charts are part of the session layout. */
  isMulti?: boolean;
  /** True when this pane is currently expanded to full workspace. */
  isExpanded?: boolean;
  /** Called when user expands or restores this pane. */
  onToggleExpand?: () => void;
  /** Called when the user interacts with this pane so it becomes active. */
  onFocusPane?: () => void;
  /** Timeframe & display overrides for this pane (fall back to active store values). */
  timeframe?: Timeframe;
  chartType?: ChartType;
  scale?: ChartScaleState;
  /** True while lazily loading a symbol's data into this pane. */
  isLoading?: boolean;
  /** Bars drawn: context history + everything replayed so far. */
  candles: CandleData[];
  /** Times of every bar incl. not-yet-revealed ones (position drawings in the future). */
  allTimes: number[];
  symbol: string;
  /** First bar of the replay window — the chart re-frames when it changes. */
  anchorTime: number;
  tickSize?: number;
  concepts?: ConceptObject[];
  reactions?: ReactionEvent[];
  conceptsEnabled?: boolean;
  conceptDensity?: DensityMode;
  conceptCleanMode?: CleanViewMode;
  conceptStats?: { visibleCount: number; totalDetected: number } | null;
  showReactionNotes?: boolean;
  selectedConceptId?: string | null;
  onSelectConcept?: (concept: ConceptObject | null, pos?: { x: number; y: number }) => void;
  replayTime?: number;
  smtFeedbackProfile?: SmtFeedbackProfile | null;
  virtualDrawings?: DrawingObject[];
  autoMeta?: Map<string, AutoDrawingRenderMeta>;
  suppressedConceptIds?: Set<string>;
  autoVisibleConceptIds?: Set<string>;
  autoMarkStats?: { virtualCount: number; adoptedCount: number; deletedCount: number; smtVisibleCount: number; smtHiddenCount: number } | null;
  onAdoptVirtual?: (d: DrawingObject, patch?: Partial<DrawingObject>) => DrawingObject | null;
  onDeleteVirtual?: (virtualId: string) => void;
  onDeleteUserDrawing?: (drawingId: string) => void;
  onLearnDrawing?: (drawingId: string) => void;
  hasLearnForDrawing?: (drawingId: string) => boolean;
  onLoadMoreHistory?: () => void;
  onUpdatePositionRisk?: (positionOrderId: string, updates: { stopLoss?: number | null; takeProfit?: number | null }) => void;
  onUpdatePendingOrderPrice?: (orderId: string, price: number) => void;
}

type DraggableKind = "sl" | "tp" | "order";
interface DraggableLine {
  id: string; kind: DraggableKind; price: number; line: IPriceLine;
  /** Position context for SL/TP lines (live projected P&L while dragging). */
  entry?: number; long?: boolean; qty?: number;
}

/** Average true range of the last `n` bars — used to size a sensible default SL/TP. */
function atr(candles: CandleData[], n = 14): number {
  const k = Math.min(n, candles.length - 1);
  if (k <= 0) return 0;
  let sum = 0;
  for (let i = candles.length - k; i < candles.length; i++) {
    const c = candles[i], pc = candles[i - 1].close;
    sum += Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc));
  }
  return sum / k;
}

const isPriceType = (t: ChartType) => t === "line" || t === "area" || t === "baseline";

/** Extract real 1-second sub-candles inside [barStartSec, barStartSec + 60) via binary search. */
function sliceSubBars(sub1s: readonly CandleData[] | undefined, barStartSec: number): CandleData[] | undefined {
  if (!sub1s || sub1s.length === 0 || barStartSec <= 0) return undefined;
  const endSec = barStartSec + 60;
  let lo = 0;
  let hi = sub1s.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sub1s[mid].time < barStartSec) lo = mid + 1;
    else hi = mid;
  }
  if (lo >= sub1s.length || sub1s[lo].time >= endSec) return undefined;
  const out: CandleData[] = [];
  for (let i = lo; i < sub1s.length && sub1s[i].time < endSec; i++) out.push(sub1s[i]);
  return out.length >= 2 ? out : undefined;
}

function toPoint(type: ChartType, c: CandleData) {
  const time = c.time as UTCTimestamp;
  return isPriceType(type)
    ? { time, value: c.close }
    : { time, open: c.open, high: c.high, low: c.low, close: c.close };
}

const rgba = (hex: string, a: number) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** Derive exact lightweight-charts priceFormat from the instrument's tickSize. */
function priceFormatForTick(tick: number) {
  const safeTick = Number.isFinite(tick) && tick > 0 ? tick : 0.25;
  const str = safeTick.toFixed(8).replace(/0+$/, "");
  const dot = str.indexOf(".");
  const precision = dot >= 0 ? Math.max(2, str.length - dot - 1) : 2;
  return { type: "price" as const, precision, minMove: safeTick };
}

/* ------------------------------------------------------------------ */
/*  Position tags — live P&L pinned to each open position's entry line  */
/* ------------------------------------------------------------------ */

type LivePx = { px: number; time: number; at: number; paused?: boolean };

function PositionTags({
  symbol, chartRef, seriesRef, candlesRef, livePxRef, pointValue, tick, epoch, onSetRisk,
}: {
  symbol: string;
  livePxRef: React.MutableRefObject<LivePx | null>;
  pointValue: number;
  chartRef: React.MutableRefObject<IChartApi | null>;
  seriesRef: React.MutableRefObject<ISeriesApi<SeriesType> | null>;
  candlesRef: React.MutableRefObject<CandleData[]>;
  tick: number;
  epoch: number;
  onSetRisk: (id: string, updates: { stopLoss?: number | null; takeProfit?: number | null }) => void;
}) {
  const positions = useBacktest((s) => s.openPositions).filter((p) => p.symbol === symbol);
  const status = useBacktest((s) => s.status);
  const accountState = useBacktest((s) => s.accountState);
  const isFailed = isSessionFailed(status, accountState);
  const closePosition = useBacktest((s) => s.closePositionForSymbol);
  const rootRef = useRef<HTMLDivElement>(null);
  const { isPhone } = usePhoneLayout();
  const isPhoneRef = useRef(isPhone);
  isPhoneRef.current = isPhone;
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const has = positions.length > 0;

  useEffect(() => {
    if (!isPhone || !expandedId) return;
    const onDown = (e: PointerEvent) => {
      if (rootRef.current?.contains(e.target as Node)) return;
      setExpandedId(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [isPhone, expandedId]);

  // Follow the entry price as the user scrolls / zooms / the scale autoscales, and let the P&L
  // glide with the forming candle (display only — the engine's number is the target it settles on).
  const glide = useRef(new Map<string, number>());
  useEffect(() => {
    if (!has) return;
    let raf = 0, prev = performance.now();
    const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const TAU = 300; // ms — trailing time constant: the number follows the candle a beat behind
    const loop = () => {
      const series = seriesRef.current, chart = chartRef.current, root = rootRef.current;
      const now = performance.now(), dt = Math.min(100, now - prev); prev = now;
      if (series && chart && root) {
        const phoneMode = isPhoneRef.current;
        const right = chart.priceScale("right").width() + (phoneMode ? 4 : 8);
        const h = chart.paneSize().height;
        let maxY = h - 16;
        if (phoneMode) {
          const replayEl = document.querySelector<HTMLElement>(".tv-replay");
          if (replayEl) {
            const rRect = replayEl.getBoundingClientRect();
            const rootRect = root.getBoundingClientRect();
            if (rRect.width > 0 && rRect.right > rootRect.right - 140) {
              const relTop = rRect.top - rootRect.top - 18;
              if (relTop > 40 && relTop < maxY) maxY = relTop;
            }
          }
        }
        const usedYs: number[] = [];
        for (const el of Array.from(root.children) as HTMLElement[]) {
          const y = series.priceToCoordinate(parseFloat(el.dataset.price || "NaN"));
          if (y === null || y < 0 || y > h) { el.style.display = "none"; continue; }
          let yy = Math.round(y);
          if (phoneMode) {
            yy = Math.max(24, Math.min(maxY, yy));
            for (const uy of usedYs) {
              if (Math.abs(yy - uy) < 28) yy = Math.max(24, Math.min(maxY, uy + 28));
            }
            usedYs.push(yy);
            el.dataset.renderedY = String(yy);
          }
          el.style.display = "flex";
          el.style.right = `${right}px`;
          el.style.transform = `translateY(${yy - 15}px)`;

          // ---- live, delayed P&L ----
          const id = el.dataset.id || "";
          const engine = parseFloat(el.dataset.pnl || "0");
          const entry = parseFloat(el.dataset.entry || "NaN");
          const dir = el.dataset.long === "1" ? 1 : -1;
          const qty = parseFloat(el.dataset.qty || "1");
          const cs = candlesRef.current, lastBar = cs[cs.length - 1];
          const lp = livePxRef.current;
          const live = lp && lastBar && lp.time === lastBar.time && (lp.paused || now - lp.at < 400) ? lp.px : null;
          // Exact live P&L against the position's true entry price when forming/paused mid-bar.
          const target = live !== null && Number.isFinite(entry) ? (live - entry) * dir * pointValue * qty : engine;
          let v = glide.current.get(id);
          if (v === undefined || reduce || !Number.isFinite(v)) v = target;
          else {
            v += (target - v) * (1 - Math.exp(-dt / (live !== null ? TAU : 150))); // settles faster once the candle is done
            if (Math.abs(target - v) < 0.005) v = target;
          }
          glide.current.set(id, v);
          const cents = Math.round(v * 100) / 100;
          const pnlEl = el.querySelector<HTMLElement>(".tv-ptag-pnl");
          if (pnlEl) {
            const txt = `${cents > 0 ? "+" : cents < 0 ? "−" : ""}${formatMoney(Math.abs(cents), "USD", { decimals: 2 })}`;
            if (pnlEl.textContent !== txt) pnlEl.textContent = txt;
            const cls = cents > 0 ? "up" : cents < 0 ? "down" : "";
            if (pnlEl.dataset.s !== cls) { pnlEl.dataset.s = cls; pnlEl.classList.toggle("up", cls === "up"); pnlEl.classList.toggle("down", cls === "down"); }
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [has, chartRef, seriesRef, candlesRef, livePxRef, pointValue, epoch]);

  if (!has) return null;

  const snapTo = (v: number) => Math.round(v / (tick || 0.25)) * (tick || 0.25);
  /** Default level: 1×ATR for the stop, 2×ATR for the target, measured from the current price. */
  const addRisk = (pos: (typeof positions)[number], kind: "sl" | "tp") => {
    const cs = candlesRef.current;
    const last = cs.at(-1)?.close ?? pos.entryPrice;
    const a = atr(cs) || (tick || 0.25) * 20;
    const long = pos.side === "buy";
    if (kind === "sl") {
      const px = long ? Math.min(pos.entryPrice, last) - a : Math.max(pos.entryPrice, last) + a;
      onSetRisk(pos.orderId, { stopLoss: snapTo(px) });
    } else {
      const px = long ? Math.max(pos.entryPrice, last) + 2 * a : Math.min(pos.entryPrice, last) - 2 * a;
      onSetRisk(pos.orderId, { takeProfit: snapTo(px) });
    }
  };

  return (
    <div ref={rootRef} className={`tv-ptags${isPhone ? " is-phone" : ""}`} onPointerDown={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      {positions.map((p) => {
        const long = p.side === "buy";
        const pnl = p.unrealizedPnl;
        const isExpanded = !isPhone || expandedId === p.orderId;
        return (
          <div
            key={p.orderId}
            data-price={p.entryPrice}
            data-entry={p.entryPrice}
            data-id={p.orderId}
            data-pnl={pnl}
            data-long={long ? "1" : "0"}
            data-qty={p.quantity}
            className={`tv-ptag${isPhone && !isExpanded ? " is-chip-compact" : ""}${isPhone && isExpanded ? " is-chip-expanded" : ""}`}
            onClick={isPhone ? () => setExpandedId((cur) => (cur === p.orderId ? null : p.orderId)) : undefined}
          >
            <span className="tv-ptag-pnl" />
            <span className="tv-ptag-side">{isPhone && !isExpanded ? (long ? "L" : "S") : (long ? "Long" : "Short")} <b>{p.quantity}</b></span>
            {!isFailed && (
              <>
                <button
                  type="button" className={`tv-ptag-btn sl${p.stopLoss ? " is-on" : ""}`}
                  data-tip={p.stopLoss ? "Remove stop loss" : "Add stop loss — then drag the line"} aria-label={p.stopLoss ? "Remove stop loss" : "Add stop loss"}
                  onClick={(e) => { e.stopPropagation(); if (p.stopLoss) onSetRisk(p.orderId, { stopLoss: null }); else addRisk(p, "sl"); }}
                >SL</button>
                <button
                  type="button" className={`tv-ptag-btn tp${p.takeProfit ? " is-on" : ""}`}
                  data-tip={p.takeProfit ? "Remove take profit" : "Add take profit — then drag the line"} aria-label={p.takeProfit ? "Remove take profit" : "Add take profit"}
                  onClick={(e) => { e.stopPropagation(); if (p.takeProfit) onSetRisk(p.orderId, { takeProfit: null }); else addRisk(p, "tp"); }}
                >TP</button>
                <button type="button" className="tv-ptag-btn close" data-tip="Close position at market" aria-label="Close position at market" onClick={(e) => { e.stopPropagation(); closePosition(symbol, p.orderId); }}><I name="close" size={12} /></button>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

export default function BacktestChart({
  paneId = "pane-1",
  isActive = true,
  isMulti = false,
  isExpanded = false,
  onToggleExpand,
  onFocusPane,
  timeframe: paneTimeframe,
  chartType: paneChartType,
  scale: paneScale,
  isLoading = false,
  candles,
  allTimes,
  symbol,
  anchorTime,
  tickSize = 0.25,
  concepts,
  reactions,
  conceptsEnabled = false,
  conceptDensity = "normal",
  conceptCleanMode = "clean",
  conceptStats = null,
  showReactionNotes = true,
  selectedConceptId = null,
  onSelectConcept,
  replayTime = 0,
  smtFeedbackProfile = null,
  virtualDrawings,
  autoMeta,
  suppressedConceptIds,
  autoVisibleConceptIds,
  autoMarkStats = null,
  onAdoptVirtual,
  onDeleteVirtual,
  onDeleteUserDrawing,
  onLearnDrawing,
  hasLearnForDrawing,
  onLoadMoreHistory,
  onUpdatePositionRisk,
  onUpdatePendingOrderPrice,
}: ChartProps) {
  /* ---------------- store ---------------- */
  const openPositions = useBacktest((s) => s.openPositions);
  const pendingOrders = useBacktest((s) => s.pendingOrders);
  const closedTrades = useBacktest((s) => s.closedTrades);
  const drawingsAll = useBacktest((s) => s.drawings);
  const alerts = useBacktest((s) => s.alerts);
  const tool = useBacktest((s) => s.activeDrawingTool);
  const selectedId = useBacktest((s) => s.selectedDrawingId);
  const drawingsHidden = useBacktest((s) => s.drawingsHidden);
  const storeScale = useBacktest((s) => s.scale);
  const storeChartType = useBacktest((s) => s.chartType);
  const storeTimeframe = useBacktest((s) => s.timeframe);
  const scale = paneScale ?? storeScale;
  const chartType = paneChartType ?? storeChartType;
  const timeframe = paneTimeframe ?? storeTimeframe;
  const selectingBar = useBacktest((s) => s.selectingBar);
  const status = useBacktest((s) => s.status);
  const accountState = useBacktest((s) => s.accountState);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const restartSession = useBacktest((s) => s.restartSession);
  const currentTime = useBacktest((s) => s.currentTime);
  const maxSeenTime = useBacktest((s) => s.maxSeenTime);
  const jumpToLiveCandle = useBacktest((s) => s.jumpToLiveCandle);
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const { isPhone, isPhonePortrait, isPhoneLandscape } = usePhoneLayout();
  const dailyWindow = useBacktest((s) => s.dailyWindow);
  const dataLoading = useBacktest((s) => s.dataLoading) || isLoading;
  const config = useBacktest((s) => s.config);
  const orderQty = useBacktest((s) => s.orderQty);
  const setOrderQty = useBacktest((s) => s.setOrderQty);
  const placeOrder = useBacktest((s) => s.placeOrder);
  const hasIndicators = useIndicators((s) => s.list.length > 0);

  const { resolved: theme } = useTheme();
  const appearance = useChartAppearance();
  const pal = useMemo(() => paletteFor(theme, appearance), [theme, appearance]);
  const spec = resolveSessionInstrumentSpec(symbol, config);
  const qtyRules = getQuantityRules(symbol, config);
  const drawings = useMemo(() => drawingsAll[symbol] || [], [drawingsAll, symbol]);

  /* ---------------- refs ---------------- */
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const timeGridSeriesRef = useRef<ISeriesApi<"Line"> | null>(null);
  const lastTimeGridRef = useRef<number[] | null>(null);
  const conceptPrimitiveRef = useRef<ConceptOverlayPrimitive | null>(null);
  const primitiveRef = useRef<DrawingsPrimitive | null>(null);
  const windowShadeRef = useRef<SessionWindowShadePrimitive | null>(null);
  const projRef = useRef<Projector | null>(null);
  const markersRef = useRef<{ setMarkers: (m: SeriesMarker<Time>[]) => void } | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const draggableRef = useRef<DraggableLine[]>([]);
  const dragRef = useRef<{ id: string; kind: DraggableKind; dy: number } | null>(null);
  const savedRangeRef = useRef<{ from: number; to: number } | null>(null);
  const dataKeyRef = useRef("");
  const lastSetRef = useRef<{ len: number; first: number; last: number; lastBar: CandleData | null; type: ChartType; symbol: string; timeframe: Timeframe } | null>(null);
  const lastTipIdxRef = useRef(-1);
  const lastLogicalViewRef = useRef<LogicalViewSnapshot | null>(null);
  const lastPriceZoomRef = useRef<PriceZoomSnapshot | null>(null);
  const prevRenderedRef = useRef<{ symbol: string; candles: CandleData[]; tipIdx: number; tickSize: number } | null>(null);
  const selectLineRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<CandleAnimator | null>(null);
  const sellPxRef = useRef<HTMLElement>(null);
  const buyPxRef = useRef<HTMLElement>(null);
  const liveRef = useRef<Record<string, LiveHandle>>({});
  const hoverRef = useRef<string | null>(null);
  const startDragRef = useRef<((id: string, kind: DraggableKind, e: React.PointerEvent) => void) | null>(null);
  const glideRef = useRef(0);
  const glideToRef = useRef<{ from: number; to: number } | null>(null);
  const formation = useFormationMode();
  const formationRef = useRef(formation); formationRef.current = formation;

  const timesRef = useRef(allTimes); timesRef.current = allTimes;
  const candlesRef = useRef(candles); candlesRef.current = candles;
  const barSecRef = useRef(timeframeSeconds(timeframe)); barSecRef.current = timeframeSeconds(timeframe);
  const tickRef = useRef(tickSize); tickRef.current = tickSize;
  const dailyWindowRef = useRef(dailyWindow); dailyWindowRef.current = dailyWindow;
  const livePxRef = useRef<LivePx | null>(null);
  const wasPlayingRef = useRef(playing);
  const pointValueRef = useRef(spec?.pointValue ?? 1); pointValueRef.current = spec?.pointValue ?? 1;
  const darkRef = useRef(pal.darkBg); darkRef.current = pal.darkBg;
  const symbolRef = useRef(symbol); symbolRef.current = symbol;
  const paneIdRef = useRef(paneId); paneIdRef.current = paneId;
  const isActiveRef = useRef(isActive); isActiveRef.current = isActive;
  const scaleRef = useRef(scale); scaleRef.current = scale;
  const focusCbRef = useRef(onFocusPane); focusCbRef.current = onFocusPane;
  const toggleExpandCbRef = useRef(onToggleExpand); toggleExpandCbRef.current = onToggleExpand;
  const canExpandRef = useRef(isMulti || isExpanded); canExpandRef.current = isMulti || isExpanded;
  const syncingCrosshairRef = useRef(false);
  const loadMoreCbRef = useRef(onLoadMoreHistory); loadMoreCbRef.current = onLoadMoreHistory;
  const riskCbRef = useRef(onUpdatePositionRisk); riskCbRef.current = onUpdatePositionRisk;
  const orderCbRef = useRef(onUpdatePendingOrderPrice); orderCbRef.current = onUpdatePendingOrderPrice;
  const virtualDrawingsRef = useRef<DrawingObject[]>(virtualDrawings ?? []); virtualDrawingsRef.current = virtualDrawings ?? [];
  const adoptVirtualCbRef = useRef(onAdoptVirtual); adoptVirtualCbRef.current = onAdoptVirtual;
  const deleteVirtualCbRef = useRef(onDeleteVirtual); deleteVirtualCbRef.current = onDeleteVirtual;
  const deleteUserDrawingCbRef = useRef(onDeleteUserDrawing); deleteUserDrawingCbRef.current = onDeleteUserDrawing;

  const [epoch, setEpoch] = useState(0);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [menu, setMenu] = useState<(ContextTarget & { clientX: number; clientY: number; lastPrice: number | null }) | null>(null);
  const [textEdit, setTextEdit] = useState<{ id: string; x: number; y: number; value: string } | null>(null);
  const [priceEdit, setPriceEdit] = useState<{
    id: string; title: string; x: number; y: number; labels: string[]; values: string[];
  } | null>(null);
  const textEditOpenedAtRef = useRef(0);
  const [qtyText, setQtyText] = useState(String(orderQty));
  useEffect(() => { setQtyText(String(orderQty)); }, [orderQty]);

  const controllerRef = useRef<DrawingController | null>(null);

  /* ---------------- init / re-init chart ---------------- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
        fontFamily: FONT,
        fontSize: 12,
        attributionLogo: true,
      },
      grid: {
        vertLines: { color: pal.grid, visible: appearance.gridVertical },
        horzLines: { color: pal.grid, visible: appearance.gridHorizontal },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: pal.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: pal.crosshairLabel },
        horzLine: { color: pal.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: pal.crosshairLabel },
      },
      rightPriceScale: { borderColor: pal.border, scaleMargins: { top: 0.12, bottom: 0.1 }, minimumWidth: 76, entireTextOnly: true },
      localization: { timeFormatter: (t: Time) => fmtTick.full.format(toDate(t)) },
      timeScale: {
        tickMarkFormatter: nyTickMark,
        borderColor: pal.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 12,
        barSpacing: 8,
        minBarSpacing: 0.4,
        shiftVisibleRangeOnNewBar: false, // EJ: the shift is done below, eased
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: {
        mouseWheel: true,
        pinch: true,
        axisPressedMouseMove: { time: true, price: true },
        axisDoubleClickReset: { time: true, price: true },
      },
    });

    const first = candlesRef.current[0]?.close ?? 0;
    const priceFormat = priceFormatForTick(tickRef.current);
    const cc = candleColorsFor(theme, appearance);
    const up = cc.up, down = cc.down;
    let series: ISeriesApi<SeriesType>;
    switch (chartType) {
      case "bar":
        series = chart.addSeries(BarSeries, { upColor: up, downColor: down, thinBars: false, priceFormat });
        break;
      case "line":
        series = chart.addSeries(LineSeries, { color: TV_BLUE, lineWidth: 2, priceFormat });
        break;
      case "area":
        series = chart.addSeries(AreaSeries, { lineColor: TV_BLUE, topColor: "rgba(41,98,255,0.28)", bottomColor: "rgba(41,98,255,0.02)", lineWidth: 2, priceFormat });
        break;
      case "baseline":
        series = chart.addSeries(BaselineSeries, {
          baseValue: { type: "price", price: first },
          topLineColor: up, bottomLineColor: down,
          topFillColor1: rgba(up, 0.28), topFillColor2: rgba(up, 0.05),
          bottomFillColor1: rgba(down, 0.05), bottomFillColor2: rgba(down, 0.28),
          lineWidth: 2,
          priceFormat,
        });
        break;
      case "hollow-candles":
        series = chart.addSeries(CandlestickSeries, {
          upColor: "rgba(0,0,0,0)", downColor: down,
          borderUpColor: cc.borderUp, borderDownColor: cc.borderDown,
          wickUpColor: cc.wickUp, wickDownColor: cc.wickDown,
          priceFormat,
        });
        break;
      default:
        series = chart.addSeries(CandlestickSeries, {
          upColor: up, downColor: down,
          borderUpColor: cc.borderUp, borderDownColor: cc.borderDown,
          wickUpColor: cc.wickUp, wickDownColor: cc.wickDown,
          priceFormat,
        });
    }

    const proj = new Projector({
      chart, series,
      getTimes: () => timesRef.current,
      getBarSec: () => barSecRef.current,
      getCandles: () => candlesRef.current,
    });
    const conceptPrimitive = new ConceptOverlayPrimitive({
      getProjector: () => proj,
      isDark: () => darkRef.current,
    });
    series.attachPrimitive(conceptPrimitive);

    const primitive = new DrawingsPrimitive({
      getProjector: () => proj,
      getTick: () => tickRef.current,
      getPointValue: () => pointValueRef.current,
      isDark: () => darkRef.current,
    });
    series.attachPrimitive(primitive);

    const windowShade = new SessionWindowShadePrimitive({
      getProjector: () => proj,
      getTimes: () => timesRef.current,
      getWindow: () => dailyWindowRef.current,
      getBarSec: () => barSecRef.current,
      isDark: () => darkRef.current,
    });
    series.attachPrimitive(windowShade);

    chart.subscribeCrosshairMove((param) => {
      if (syncingCrosshairRef.current) return;
      const t = param.time ? (param.time as number) : null;
      setHoverTime(t);
      // Only broadcast real pointer moves so programmatic sync never echoes back.
      if (param.sourceEvent !== undefined || t === null) {
        emitCrosshairSync({ sourcePaneId: paneIdRef.current, time: t });
      }
    });

    // Progressive infinite backward scroll + track tip-relative visible range for QR remote sync & symbol cycling.
    chart.timeScale().subscribeVisibleLogicalRangeChange((range) => {
      const cs = candlesRef.current;
      const tipIdx = tipLogicalIdx(timesRef.current, cs[cs.length - 1]?.time, Math.max(0, cs.length - 1));
      setPaneVisibleRange(paneIdRef.current, range ? { from: range.from, to: range.to } : null, tipIdx);
      if (!range || cs.length === 0) return;
      if (prevRenderedRef.current?.symbol === symbolRef.current && range.to > range.from && tipIdx >= 0) {
        lastLogicalViewRef.current = { span: range.to - range.from, rightOffset: range.to - tipIdx };
      }
      if (range.from < 20) {
        loadMoreCbRef.current?.();
      }
    });

    const controller = new DrawingController({
      container: el, chart, series, proj, primitive,
      getSymbol: () => symbolRef.current,
      getTick: () => tickRef.current,
      isActive: () => isActiveRef.current,
      getEnv: () => {
        const { w, h } = proj.paneSize();
        return { proj, w, h, tick: tickRef.current, pointValue: pointValueRef.current, dark: darkRef.current };
      },
      editText: (id) => {
        const d = (useBacktest.getState().drawings[symbolRef.current] || []).find((x) => x.id === id);
        const p = d && proj.toPt(d.points[0].time, d.points[0].price);
        if (d && p) {
          const { w, h } = proj.paneSize();
          textEditOpenedAtRef.current = performance.now();
          setTextEdit({
            id,
            x: clampCoord(p.x, 8, Math.max(8, w - 160)),
            y: clampCoord(p.y, 16, Math.max(16, h - 48)),
            value: d.text ?? "",
          });
        }
      },
      editDrawing: (id) => {
        const d =
          (useBacktest.getState().drawings[symbolRef.current] || []).find((x) => x.id === id) ??
          virtualDrawingsRef.current.find((x) => x.id === id);
        if (!d || d.points.length === 0) return;
        const p = proj.toPt(d.points[0].time, d.points[0].price);
        const { w, h } = proj.paneSize();
        const x = clampCoord(p ? p.x : w * 0.5, 12, Math.max(12, w - 260));
        const y = clampCoord(p ? p.y : h * 0.4, 12, Math.max(12, h - 220));
        const dot = String(tickRef.current || 0.25).indexOf(".");
        const dec = dot >= 0 ? Math.min(6, String(tickRef.current).length - dot - 1) : 2;
        setPriceEdit({
          id,
          title: d.label || (TOOLS[d.type]?.label ?? "Drawing"),
          x,
          y,
          labels: coordLabelsFor(d),
          values: d.points.map((pt) => pt.price.toFixed(Math.max(2, dec))),
        });
      },
      onBlankDblClick: () => {
        if (canExpandRef.current) toggleExpandCbRef.current?.();
      },
      pickBar: (time) => {
        const st = useBacktest.getState();
        st.setSelectingBar(false);
        if (time > st.currentTime) st.advanceTo(time);
      },
      getVirtualDrawings: () => virtualDrawingsRef.current,
      adoptVirtualDrawing: (vd, patch) => adoptVirtualCbRef.current?.(vd, patch) ?? null,
      deleteVirtualDrawing: (vid) => deleteVirtualCbRef.current?.(vid),
      onDeleteUserDrawing: (did) => deleteUserDrawingCbRef.current?.(did),
    });
    const detachController = controller.attach();

    let lastW = 0;
    let lastH = 0;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        if (w <= 0 || h <= 0) continue;
        const prevRange = lastW > 0 && lastH > 0 && (w !== lastW || h !== lastH)
          ? chart.timeScale().getVisibleLogicalRange()
          : null;
        lastW = w;
        lastH = h;
        chart.resize(w, h);
        // Keep zoom & replay position intact across portrait <-> landscape rotations.
        if (prevRange && Number.isFinite(prevRange.from) && Number.isFinite(prevRange.to) && prevRange.to > prevRange.from) {
          requestAnimationFrame(() => {
            if (chartRef.current === chart) {
              try { chart.timeScale().setVisibleLogicalRange(prevRange); } catch { /* ignore */ }
            }
          });
        }
      }
    });
    ro.observe(el);

    const syncAutoScale = () => {
      try {
        const ps = chart.priceScale("right");
        const liveAuto = ps.options().autoScale;
        const curScale = scaleRef.current;
        if (liveAuto !== curScale.auto) {
          useBacktest.getState().updatePane(paneIdRef.current, { scale: { ...curScale, auto: liveAuto } });
        }
        const rendered = prevRenderedRef.current;
        const lr = chart.timeScale().getVisibleLogicalRange();
        if (rendered && rendered.symbol === symbolRef.current && lr && lr.to > lr.from) {
          const livePriceRange = !liveAuto ? ps.getVisibleRange() : null;
          lastPriceZoomRef.current = capturePriceZoomSnapshot(
            liveAuto,
            livePriceRange ? { from: livePriceRange.from, to: livePriceRange.to } : null,
            rendered.candles,
            rendered.tipIdx,
            lr.from,
            lr.to,
            rendered.tickSize,
          );
        }
      } catch { /* chart already gone */ }
    };
    let axisActive = false;
    const onAxisDown = (e: Event) => {
      const pt = "touches" in e ? (e as TouchEvent).touches[0] : (e as MouseEvent);
      if (!pt) return;
      const rect = el.getBoundingClientRect();
      if (pt.clientX - rect.left >= chart.paneSize().width) axisActive = true;
    };
    const onAxisEnd = () => {
      if (!axisActive) return;
      axisActive = false;
      requestAnimationFrame(syncAutoScale);
    };
    const onAxisDbl = () => requestAnimationFrame(syncAutoScale);
    const onAxisWheel = (e: WheelEvent) => {
      const rect = el.getBoundingClientRect();
      if (e.clientX - rect.left >= chart.paneSize().width) requestAnimationFrame(syncAutoScale);
    };
    el.addEventListener("pointerdown", onAxisDown, { passive: true, capture: true });
    el.addEventListener("mousedown", onAxisDown, { passive: true, capture: true });
    el.addEventListener("touchstart", onAxisDown, { passive: true, capture: true });
    el.addEventListener("wheel", onAxisWheel, { passive: true, capture: true });
    el.addEventListener("dblclick", onAxisDbl, { passive: true });
    window.addEventListener("mouseup", onAxisEnd, { passive: true });
    window.addEventListener("touchend", onAxisEnd, { passive: true });
    window.addEventListener("touchcancel", onAxisEnd, { passive: true });

    const timeGridSeries = chart.addSeries(LineSeries, {
      color: "transparent",
      lineWidth: 1,
      priceLineVisible: false,
      lastValueVisible: false,
      crosshairMarkerVisible: false,
      autoscaleInfoProvider: () => null,
    });
    timeGridSeriesRef.current = timeGridSeries;

    chartRef.current = chart;
    seriesRef.current = series;
    conceptPrimitiveRef.current = conceptPrimitive;
    primitiveRef.current = primitive;
    windowShadeRef.current = windowShade;
    projRef.current = proj;
    controllerRef.current = controller;
    markersRef.current = null;
    priceLinesRef.current = [];
    lastSetRef.current = null;
    lastTimeGridRef.current = null;
    setEpoch((e) => e + 1);

    return () => {
      try { savedRangeRef.current = chart.timeScale().getVisibleLogicalRange(); } catch { /* chart already gone */ }
      animRef.current?.cancel();
      cancelAnimationFrame(glideRef.current); glideToRef.current = null;
      el.removeEventListener("pointerdown", onAxisDown, true);
      el.removeEventListener("mousedown", onAxisDown, true);
      el.removeEventListener("touchstart", onAxisDown, true);
      el.removeEventListener("wheel", onAxisWheel, true);
      el.removeEventListener("dblclick", onAxisDbl);
      window.removeEventListener("mouseup", onAxisEnd);
      window.removeEventListener("touchend", onAxisEnd);
      window.removeEventListener("touchcancel", onAxisEnd);
      detachController();
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      timeGridSeriesRef.current = null;
      lastTimeGridRef.current = null;
      conceptPrimitiveRef.current = null;
      primitiveRef.current = null;
      windowShadeRef.current = null;
      projRef.current = null;
      controllerRef.current = null;
      markersRef.current = null;
      priceLinesRef.current = [];
      draggableRef.current = [];
    };
  // Rebuilt when the look or series type changes; data effects re-run via `epoch`.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theme, chartType, appearance]);

  /* ---------------- instrument priceFormat & timeframe axis formatting ---------------- */
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    series.applyOptions({ priceFormat: priceFormatForTick(tickSize) });
  }, [tickSize, epoch]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const secs = timeframeSeconds(timeframe);
    chart.applyOptions({
      timeScale: {
        timeVisible: secs < 86400,
        secondsVisible: secs < 60,
      },
    });
  }, [timeframe, epoch]);

  /* ---------------- timeline + candle data ---------------- */
  useEffect(() => {
    const series = seriesRef.current;
    const chart = chartRef.current;
    const gridSeries = timeGridSeriesRef.current;
    if (!series || !chart) return;

    const ts = chart.timeScale();
    const key = `${symbol}|${timeframe}|${anchorTime}`;
    const prev = lastSetRef.current;
    const n = candles.length;
    const sameSeries = Boolean(prev && prev.type === chartType && prev.symbol === symbol && prev.timeframe === timeframe);
    const symbolChanged = !prev || prev.symbol !== symbol;
    const appended =
      sameSeries && prev !== null && n === prev.len + 1 &&
      candles[0].time === prev.first && candles[n - 2].time === prev.last;
    const updatedInPlace =
      sameSeries && prev !== null && n === prev.len && n > 0 &&
      candles[0].time === prev.first && candles[n - 1].time === prev.last;
    const prependedHistory = sameSeries && prev !== null && !appended && !updatedInPlace && n > prev.len && candles[0].time < prev.first;
    const jumpedToBar =
      sameSeries &&
      prev !== null &&
      !appended &&
      !updatedInPlace &&
      !prependedHistory &&
      !symbolChanged &&
      n > 0 &&
      candles[n - 1].time !== prev.last;
    const prevRangeBefore = prependedHistory ? ts.getVisibleLogicalRange() : null;
    const addedBars = prependedHistory && prev ? n - prev.len : 0;
    const willReframe = !dataLoading && key !== dataKeyRef.current;

    // Snapshot the outgoing symbol's time zoom/pan & relative price compression/expansion percentage
    // BEFORE touching gridSeries/series data (and even if the incoming symbol is temporarily empty/loading).
    const outgoing = prevRenderedRef.current;
    if (outgoing && outgoing.symbol !== symbol) {
      const liveLogical = ts.getVisibleLogicalRange();
      const prevTip = outgoing.tipIdx;
      if (liveLogical && prevTip >= 0 && liveLogical.to > liveLogical.from) {
        lastLogicalViewRef.current = {
          span: liveLogical.to - liveLogical.from,
          rightOffset: liveLogical.to - prevTip,
        };
      }
      try {
        const ps = chart.priceScale("right");
        const liveAuto = ps.options().autoScale;
        const livePriceRange = !liveAuto ? ps.getVisibleRange() : null;
        const logicalFrom = liveLogical ? liveLogical.from : prevTip - 60;
        const logicalTo = liveLogical ? liveLogical.to : prevTip + 12;
        lastPriceZoomRef.current = capturePriceZoomSnapshot(
          liveAuto,
          livePriceRange ? { from: livePriceRange.from, to: livePriceRange.to } : null,
          outgoing.candles,
          prevTip,
          logicalFrom,
          logicalTo,
          outgoing.tickSize,
        );
      } catch { /* price scale unavailable */ }
    }
    const keepCycleView = !dataLoading && n > 0 && (symbolChanged || willReframe) ? consumeCycleSwitch(paneIdRef.current, symbol) : false;

    // Sync forward timeline whitespace points BEFORE any logical-range math so
    // future market timestamps show on the time axis without revealing future prices.
    if (gridSeries && allTimes !== lastTimeGridRef.current) {
      const keepVisible = !willReframe && !prependedHistory && !savedRangeRef.current ? ts.getVisibleLogicalRange() : null;
      lastTimeGridRef.current = allTimes;
      gridSeries.setData(allTimes.length ? allTimes.map((t) => ({ time: t as UTCTimestamp })) : []);
      if (keepVisible) ts.setVisibleLogicalRange(keepVisible);
    }

    if (n === 0) {
      livePxRef.current = null;
      clearLiveTick(symbolRef.current);
      series.setData([]);
      lastSetRef.current = null;
      return;
    }

    const fx = formationRef.current;
    const stNow = useBacktest.getState();
    const prevLastBar = prev?.lastBar ?? null;
    const inPlaceChanged = Boolean(
      updatedInPlace &&
      prevLastBar &&
      (prevLastBar.close !== candles[n - 1].close ||
        prevLastBar.high !== candles[n - 1].high ||
        prevLastBar.low !== candles[n - 1].low),
    );
    const animateInPlace = inPlaceChanged && stNow.playing && stNow.speed < 1;
    const animate = (appended || animateInPlace) && fx !== "off" && typeof document !== "undefined" && !document.hidden &&
      !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    // Was the previous tip bar in view? Measured against candles (NOT allTimes) so
    // forward timestamps in timeGridSeries never break replay auto-follow.
    const prevTipIdx = appended ? tipLogicalIdx(allTimes, candles[n - 2].time, n - 2) : -1;
    const curTipIdx = tipLogicalIdx(allTimes, candles[n - 1].time, n - 1);
    const barShift = appended && prevTipIdx >= 0 ? Math.max(1, curTipIdx - prevTipIdx) : 1;
    const baseRange = glideToRef.current ?? ts.getVisibleLogicalRange();
    const follow = !!appended && baseRange !== null && prevTipIdx >= 0 && baseRange.to >= prevTipIdx - 0.5;

    if (animate) {
      // Sync visual candle formation with the unified live-tick execution price.
      if (!animRef.current) {
        animRef.current = new CandleAnimator((px, barTime) => {
          const st = useBacktest.getState();
          const paused = !!animRef.current?.isPaused;
          livePxRef.current = { px, time: barTime, at: performance.now(), paused };
          if (isActiveRef.current || !st.panes.some((p) => p.symbol === symbolRef.current && p.id === st.activePaneId)) {
            publishLiveTick(symbolRef.current, px, barTime, st.currentTime, paused);
            st.checkLiveTickBreach(symbolRef.current, px, barTime);
          }
          const t = fmtPrice(snapPriceToTick(px, tickRef.current));
          if (sellPxRef.current) sellPxRef.current.textContent = t;
          if (buyPxRef.current) buyPxRef.current.textContent = t;
        });
      }
      const interval = stNow.playing ? 1000 / stNow.speed : 1600;
      // Use (almost) the whole bar interval so one candle melts into the next, up to 60s real-time.
      const fillRatio = interval >= 4000 ? 0.99 : 0.97;
      const dur = Math.min(60_000, Math.max(80, interval * fillRatio));
      // Fetch real 1-second sub-candles on demand when playing at seconds-based speeds.
      if (stNow.playing && stNow.speed < 1 && stNow.currentTime > 0) {
        void stNow.ensureIntrabar1s(symbol, stNow.currentTime);
      }
      const subBars = interval >= 1500 && stNow.currentTime > 0
        ? sliceSubBars(stNow.subCandles[`${symbol}:1s`], stNow.currentTime)
        : undefined;
      const minuteBar = animateInPlace && stNow.currentTime > 0
        ? (() => {
            const base1m = stNow.allCandles[symbol];
            const idx = base1m ? candleIdxAtOrBefore(base1m, stNow.currentTime) : -1;
            return idx >= 0 && base1m[idx].time === stNow.currentTime ? base1m[idx] : null;
          })()
        : null;
      animRef.current.start(series, candles[n - 1], isPriceType(chartType), dur, fx, {
        subBars,
        barStartSec: stNow.currentTime || candles[n - 1].time,
        baseBar: animateInPlace ? prevLastBar : null,
        minuteBar,
      });
      if (follow && baseRange) {
        const ms = Math.min(900, Math.max(0, dur * 0.7));
        const targetRange = { from: baseRange.from + barShift, to: baseRange.to + barShift };
        if (ms < 160) {
          cancelAnimationFrame(glideRef.current);
          glideToRef.current = null;
          ts.setVisibleLogicalRange(targetRange);
        } else {
          cancelAnimationFrame(glideRef.current);
          const startRange = { from: baseRange.from, to: baseRange.to };
          const t0 = performance.now();
          let expectedTo = startRange.to;
          glideToRef.current = targetRange;
          ts.setVisibleLogicalRange(startRange);
          const step = (now: number) => {
            const liveRange = ts.getVisibleLogicalRange();
            if (!liveRange || Math.abs(liveRange.to - expectedTo) > 0.6) {
              glideToRef.current = null;
              return; // user took over
            }
            const k = Math.min(1, (now - t0) / ms);
            const ease = 0.5 - 0.5 * Math.cos(Math.PI * k);
            const delta = barShift * ease;
            expectedTo = startRange.to + delta;
            ts.setVisibleLogicalRange({ from: startRange.from + delta, to: expectedTo });
            if (k < 1) glideRef.current = requestAnimationFrame(step);
            else glideToRef.current = null;
          };
          glideRef.current = requestAnimationFrame(step);
        }
      }
    } else {
      animRef.current?.cancel();
      cancelAnimationFrame(glideRef.current); glideToRef.current = null;
      livePxRef.current = null;
      clearLiveTick(symbolRef.current);
      const settledTxt = fmtPrice(candles[n - 1].close);
      if (sellPxRef.current) sellPxRef.current.textContent = settledTxt;
      if (buyPxRef.current) buyPxRef.current.textContent = settledTxt;
      if (appended || updatedInPlace) {
        series.update(toPoint(chartType, candles[n - 1]) as never);
        if (appended && follow && baseRange) {
          ts.setVisibleLogicalRange({ from: baseRange.from + barShift, to: baseRange.to + barShift });
        }
      } else {
        if (symbolChanged && chartType === "baseline") {
          series.applyOptions({ baseValue: { type: "price", price: candles[0].close } } as never);
        }
        series.setData(candles.map((c) => toPoint(chartType, c)) as never);
      }
    }
    lastSetRef.current = { len: n, first: candles[0].time, last: candles[n - 1].time, lastBar: candles[n - 1], type: chartType, symbol, timeframe };
    lastTipIdxRef.current = curTipIdx;
    prevRenderedRef.current = { symbol, candles, tipIdx: curTipIdx, tickSize: tickRef.current };

    // Frame the view: on a new replay window / timeframe / symbol; preserve scroll offset when older history prepends.
    let appliedLogical: { from: number; to: number } | null = null;
    if (willReframe) {
      const keepRange = savedRangeRef.current && key === dataKeyRef.current;
      dataKeyRef.current = key;
      const idx = curTipIdx;
      const width = chart.paneSize().width || 900;
      const bars = Math.max(30, Math.floor(width / 8));
      const cycleLogical = keepCycleView ? lastLogicalViewRef.current : null;
      if (cycleLogical && cycleLogical.span > 0) {
        appliedLogical = {
          from: idx + cycleLogical.rightOffset - cycleLogical.span,
          to: idx + cycleLogical.rightOffset,
        };
      } else if (keepRange && savedRangeRef.current) {
        appliedLogical = savedRangeRef.current;
      } else {
        appliedLogical = { from: idx - bars * 0.72, to: idx + bars * 0.28 };
      }
      ts.setVisibleLogicalRange(appliedLogical);
    } else if (prependedHistory && prevRangeBefore && addedBars > 0) {
      appliedLogical = { from: prevRangeBefore.from + addedBars, to: prevRangeBefore.to + addedBars };
      ts.setVisibleLogicalRange(appliedLogical);
    } else if (jumpedToBar) {
      const width = chart.paneSize().width || 900;
      const defaultBars = Math.max(30, Math.floor(width / 8));
      const span = baseRange && baseRange.to > baseRange.from ? baseRange.to - baseRange.from : defaultBars;
      const rightOffset = Math.max(8, span * 0.28);
      appliedLogical = {
        from: curTipIdx + rightOffset - span,
        to: curTipIdx + rightOffset,
      };
      ts.setVisibleLogicalRange(appliedLogical);
    } else if (savedRangeRef.current) {
      appliedLogical = savedRangeRef.current;
      ts.setVisibleLogicalRange(appliedLogical);
    }

    // Carry over manual vertical price compression/expansion percentage across symbol cycles
    // (computed AFTER the new symbol's time logical range is set so we measure the exact visible bars).
    if (symbolChanged && !appended && !updatedInPlace) {
      const ps = chart.priceScale("right");
      const activeLogical = appliedLogical ?? ts.getVisibleLogicalRange() ?? { from: curTipIdx - 60, to: curTipIdx + 12 };
      const transferredRange = keepCycleView
        ? applyPriceZoomSnapshot(
            lastPriceZoomRef.current,
            candles,
            curTipIdx,
            activeLogical.from,
            activeLogical.to,
            tickRef.current,
          )
        : null;
      if (transferredRange) {
        ps.applyOptions({ autoScale: false });
        ps.setVisibleRange(transferredRange);
        if (scaleRef.current.auto) {
          useBacktest.getState().updatePane(paneIdRef.current, { scale: { ...scaleRef.current, auto: false } });
        }
        // Re-apply once on the next frame in case lightweight-charts completes post-setData layout asynchronously.
        const targetSym = symbol;
        requestAnimationFrame(() => {
          if (chartRef.current === chart && symbolRef.current === targetSym) {
            try {
              const rps = chart.priceScale("right");
              rps.applyOptions({ autoScale: false });
              rps.setVisibleRange(transferredRange);
            } catch { /* chart already gone */ }
          }
        });
      } else {
        ps.applyOptions({ autoScale: true });
        if (!scaleRef.current.auto) {
          useBacktest.getState().updatePane(paneIdRef.current, { scale: { ...scaleRef.current, auto: true } });
        }
      }
    }
    savedRangeRef.current = null;
  }, [candles, allTimes, epoch, chartType, symbol, timeframe, anchorTime, dataLoading]);

  /* ---------------- pause / resume & live speed rescaling ---------------- */
  useEffect(() => {
    const prev = wasPlayingRef.current;
    wasPlayingRef.current = playing;
    if (prev && !playing) {
      const frozenPx = animRef.current?.pause() ?? null;
      if (frozenPx !== null && livePxRef.current) {
        livePxRef.current.paused = true;
      }
      setLiveTickPaused(symbol, true);
    } else if (!prev && playing) {
      setLiveTickPaused(symbol, false);
      if (livePxRef.current) {
        livePxRef.current.paused = false;
        livePxRef.current.at = performance.now();
      }
      const interval = 1000 / Math.max(0.001, useBacktest.getState().speed);
      const fillRatio = interval >= 4000 ? 0.99 : 0.97;
      const dur = Math.min(60_000, Math.max(80, interval * fillRatio));
      animRef.current?.resume(dur);
    }
  }, [playing, symbol]);

  // Apply speed changes immediately to any in-flight forming candle without restarting or stalling.
  useEffect(() => {
    if (!animRef.current?.isActive) return;
    const interval = 1000 / Math.max(0.001, speed);
    const fillRatio = interval >= 4000 ? 0.99 : 0.97;
    const dur = Math.min(60_000, Math.max(80, interval * fillRatio));
    animRef.current.setDuration(dur);
  }, [speed, playing]);

  /* ---------------- concepts → primitive ---------------- */
  const selectConceptCbRef = useRef(onSelectConcept);
  selectConceptCbRef.current = onSelectConcept;

  useEffect(() => {
    conceptPrimitiveRef.current?.set({
      concepts: concepts ?? [],
      reactions: reactions ?? [],
      replayTime,
      chartTimeframe: timeframe,
      enabled: conceptsEnabled,
      density: conceptDensity,
      cleanMode: conceptCleanMode,
      showReactionNotes,
      selectedConceptId,
      smtFeedbackProfile,
      suppressedConceptIds: suppressedConceptIds ?? new Set(),
      autoVisibleConceptIds: autoVisibleConceptIds ?? new Set(),
    });
  }, [concepts, reactions, replayTime, timeframe, conceptsEnabled, conceptDensity, conceptCleanMode, showReactionNotes, selectedConceptId, smtFeedbackProfile, suppressedConceptIds, autoVisibleConceptIds, epoch]);

  /* ---------------- click-to-learn concept hit-test ---------------- */
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !conceptsEnabled) return;
    let downX = 0;
    let downY = 0;
    let active = false;

    const onDown = (e: PointerEvent) => {
      if (e.button !== 0 || dragRef.current) return;
      const st = useBacktest.getState();
      if (st.selectingBar) return;
      const t = st.activeDrawingTool;
      if (t !== "cursor" && t !== "crosshair" && t !== "dot" && t !== "pointer") return;
      downX = e.clientX;
      downY = e.clientY;
      active = true;
    };

    const onUp = (e: PointerEvent) => {
      if (!active) return;
      active = false;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 5) return;
      if (dragRef.current) return;
      const r = el.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const paneW = projRef.current?.paneSize().w ?? r.width;
      if (x < 0 || y < 0 || x >= paneW) return;
      // Never hijack clicks on user drawings
      if (controllerRef.current?.hitAt({ x, y })) return;
      const hit = conceptPrimitiveRef.current?.hitTestConcept(x, y) ?? null;
      selectConceptCbRef.current?.(hit, hit ? { x, y } : undefined);
    };

    el.addEventListener("pointerdown", onDown, { passive: true });
    el.addEventListener("pointerup", onUp, { passive: true });
    return () => {
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerup", onUp);
    };
  }, [conceptsEnabled, epoch]);

  /* ---------------- drawings → primitive ---------------- */
  useEffect(() => {
    primitiveRef.current?.set({
      drawings,
      virtualDrawings: conceptsEnabled ? (virtualDrawings ?? []) : [],
      autoMeta: conceptsEnabled ? (autoMeta ?? new Map()) : new Map(),
      selectedId: isActive ? selectedId : null,
      hidden: drawingsHidden,
    });
  }, [drawings, virtualDrawings, autoMeta, conceptsEnabled, selectedId, drawingsHidden, isActive, epoch]);

  // Repaint when bars (and therefore x-positions / autoscale) change.
  useEffect(() => {
    conceptPrimitiveRef.current?.repaint();
    primitiveRef.current?.repaint();
    windowShadeRef.current?.repaint();
  }, [candles, allTimes, dailyWindow, epoch]);

  /* ---------------- order / position / alert lines ---------------- */
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    if (dragRef.current) return; // never rebuild the line being dragged (replay may tick mid-drag)
    for (const l of priceLinesRef.current) { try { series.removePriceLine(l); } catch { /* gone */ } }
    priceLinesRef.current = [];
    draggableRef.current = [];

    for (const pos of openPositions) {
      if (pos.symbol !== symbol) continue;
      const long = pos.side === "buy";
      // Entry line: no title — the live P&L tag (PositionTags) sits on it instead.
      const entry = series.createPriceLine({
        price: pos.entryPrice, color: TV_BLUE, lineWidth: 1, lineStyle: LineStyle.Solid, axisLabelVisible: true, title: "",
      });
      priceLinesRef.current.push(entry);
      if (pos.stopLoss) {
        const l = series.createPriceLine({
          price: pos.stopLoss, color: "#F23645", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, lineVisible: false, title: "",
        });
        priceLinesRef.current.push(l);
        draggableRef.current.push({ id: pos.orderId, kind: "sl", price: pos.stopLoss, line: l, entry: pos.entryPrice, long, qty: pos.quantity });
      }
      if (pos.takeProfit) {
        const l = series.createPriceLine({
          price: pos.takeProfit, color: "#089981", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, lineVisible: false, title: "",
        });
        priceLinesRef.current.push(l);
        draggableRef.current.push({ id: pos.orderId, kind: "tp", price: pos.takeProfit, line: l, entry: pos.entryPrice, long, qty: pos.quantity });
      }
    }

    for (const o of pendingOrders) {
      if (o.symbol !== symbol || !o.price) continue;
      const l = series.createPriceLine({
        price: o.price, color: o.side === "buy" ? TV_BLUE : "#F23645", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, lineVisible: false, title: "",
      });
      priceLinesRef.current.push(l);
      draggableRef.current.push({ id: o.id, kind: "order", price: o.price, line: l });
    }

    for (const a of alerts) {
      if (a.symbol !== symbol || a.triggered) continue;
      priceLinesRef.current.push(series.createPriceLine({
        price: a.price, color: "#FF9800", lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: "Alert",
      }));
    }
  }, [openPositions, pendingOrders, alerts, symbol, epoch, spec?.pointValue]);

  /* ---------------- drag SL / TP / pending-order handles (EJ) ---------------- */
  useEffect(() => {
    const container = containerRef.current;
    const chart = chartRef.current;
    if (!container || !chart) return;

    const HIT_PX_MOUSE = 9;   // grab tolerance around a level with mouse
    const HIT_PX_TOUCH = 24;  // generous grab tolerance for finger / Apple Pencil
    const MAGNET_PX = 8;      // how close (in px) a target must be to pull the level
    let ownCursor = false;
    let activePointerId: number | null = null;
    let captureTarget: HTMLElement | null = null;
    const keyOf = (d: { kind: string; id: string }) => `${d.kind}:${d.id}`;
    const tk = () => tickRef.current || 0.25;
    const snapTick = (price: number) => Math.round(price / tk()) * tk();

    const near = (y: number, hitPx = HIT_PX_MOUSE): DraggableLine | null => {
      const series = seriesRef.current;
      if (!series) return null;
      let best: DraggableLine | null = null, bestD = hitPx + 0.01;
      for (const dl of draggableRef.current) {
        const c = series.priceToCoordinate(dl.price);
        if (c === null) continue;
        const d = Math.abs(c - y);
        if (d < bestD) { best = dl; bestD = d; }
      }
      return best;
    };

    /** Magnetic targets: visible highs / lows, the entry, last price and round numbers. */
    const findMagnet = (dl: DraggableLine, y: number): { price: number; label: string } | null => {
      const series = seriesRef.current;
      const cs = candlesRef.current;
      if (!series || cs.length === 0) return null;
      const lr = chart.timeScale().getVisibleLogicalRange();
      const from = Math.max(0, Math.floor(lr?.from ?? 0));
      const to = Math.min(cs.length - 1, Math.ceil(lr?.to ?? cs.length - 1));
      const found: { m: { price: number; label: string; d: number } | null } = { m: null };
      const test = (price: number, label: string, bias = 0) => {
        const c = series.priceToCoordinate(price);
        if (c === null) return;
        const d = Math.abs(c - y) + bias;
        if (d <= MAGNET_PX && (!found.m || d < found.m.d)) found.m = { price, label, d };
      };
      const step = Math.max(1, Math.ceil((to - from) / 700));
      for (let i = from; i <= to; i += step) { test(cs[i].high, "High"); test(cs[i].low, "Low"); }
      if (dl.entry !== undefined) test(dl.entry, "Entry", -1.5);
      test(cs[cs.length - 1].close, "Last", -0.5);
      const ref = cs[cs.length - 1].close;
      const rs = ref >= 10000 ? 100 : ref >= 1000 ? 50 : ref >= 100 ? 5 : 1;
      const raw = series.coordinateToPrice(y);
      if (raw !== null) test(Math.round(raw / rs) * rs, "Round", 2.5);
      const m = found.m as { price: number; label: string; d: number } | null;
      return m ? { price: m.price, label: m.label } : null;
    };

    const find = (d: { id: string; kind: DraggableKind }) =>
      draggableRef.current.find((x) => x.id === d.id && x.kind === d.kind);

    const restoreInteractions = (e?: PointerEvent) => {
      chart.applyOptions({
        handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
        handleScale: {
          mouseWheel: true,
          pinch: true,
          axisPressedMouseMove: { time: true, price: true },
          axisDoubleClickReset: { time: true, price: true },
        },
      });
      if (captureTarget && (e?.pointerId ?? activePointerId) !== null) {
        try { captureTarget.releasePointerCapture((e?.pointerId ?? activePointerId)!); } catch { /* ignore */ }
      }
      captureTarget = null;
      activePointerId = null;
      container.style.cursor = "";
      ownCursor = false;
    };

    const finish = (commit: boolean, e?: PointerEvent) => {
      const dragging = dragRef.current;
      if (!dragging) return;
      const dl = find(dragging);
      const key = keyOf(dragging);
      const live = liveRef.current[key];
      if (dl && live) {
        if (!commit) {
          dl.price = live.origin;
          dl.line.applyOptions({ price: live.origin });
          delete liveRef.current[key];
        } else if (Math.abs(dl.price - live.origin) > 1e-9) {
          live.dragging = false; live.magnet = null; live.settleAt = performance.now();
          if (dl.kind === "sl") riskCbRef.current?.(dl.id, { stopLoss: dl.price });
          else if (dl.kind === "tp") riskCbRef.current?.(dl.id, { takeProfit: dl.price });
          else orderCbRef.current?.(dl.id, dl.price);
          // If the store rejects the change, drop the held value so the handle returns home.
          window.setTimeout(() => { if (liveRef.current[key] === live) delete liveRef.current[key]; }, 700);
        } else {
          delete liveRef.current[key];
        }
      }
      dragRef.current = null;
      restoreInteractions(e);
    };

    const beginDrag = (hit: DraggableLine, clientY: number, pointerId: number, pointerType: string, targetEl?: HTMLElement | null) => {
      const r = container.getBoundingClientRect();
      const y = clientY - r.top;
      const lineY = seriesRef.current?.priceToCoordinate(hit.price) ?? y;
      // If the chip was collision-shifted on mobile, let the line track directly under the finger.
      const rawDy = y - lineY;
      const dy = Math.abs(rawDy) > 22 ? 0 : rawDy;
      dragRef.current = { id: hit.id, kind: hit.kind, dy };
      activePointerId = pointerId;
      liveRef.current[keyOf(hit)] = { price: hit.price, origin: hit.price, dragging: true, magnet: null, settleAt: 0 };
      chart.applyOptions({ handleScroll: false, handleScale: false });
      const cap = targetEl ?? container;
      captureTarget = cap;
      try { cap.setPointerCapture(pointerId); } catch { /* ignore */ }
      if (pointerType === "touch") haptic.selection();
      container.style.cursor = "grabbing";
      ownCursor = true;
    };

    startDragRef.current = (id, kind, e) => {
      const curSt = useBacktest.getState();
      if (isSessionFailed(curSt.status, curSt.accountState)) return;
      const hit = find({ id, kind });
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      beginDrag(hit, e.clientY, e.pointerId, e.pointerType, e.currentTarget as HTMLElement);
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0 && e.pointerType === "mouse") return;
      const curSt = useBacktest.getState();
      if (isSessionFailed(curSt.status, curSt.accountState)) return;
      const r = container.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (x >= chart.paneSize().width) return;
      const hitPx = e.pointerType === "touch" ? HIT_PX_TOUCH : HIT_PX_MOUSE;
      const hit = near(y, hitPx);
      if (!hit) return;
      e.preventDefault();
      e.stopPropagation();
      beginDrag(hit, e.clientY, e.pointerId, e.pointerType, container);
    };

    const move = (e: PointerEvent) => {
      const r = container.getBoundingClientRect();
      const y = e.clientY - r.top;
      const series = seriesRef.current;
      const dragging = dragRef.current;
      if (!dragging || !series) {
        if (e.pointerType === "mouse" && e.buttons === 0 && !controllerRef.current?.isCreating) {
          const t = useBacktest.getState().activeDrawingTool;
          const free = t === "cursor" || t === "crosshair" || t === "dot" || t === "pointer";
          const hit = free && e.clientX - r.left <= chart.paneSize().width ? near(y, HIT_PX_MOUSE) : null;
          hoverRef.current = hit ? keyOf(hit) : null;
          if (hit) { container.style.cursor = "ns-resize"; ownCursor = true; }
          else if (ownCursor) { container.style.cursor = ""; ownCursor = false; }
        }
        return;
      }
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      e.preventDefault();
      const dl = find(dragging);
      const live = liveRef.current[keyOf(dragging)];
      if (!dl || !live) return;
      const yy = y - dragging.dy;
      const raw = series.coordinateToPrice(yy);
      if (raw === null) return;

      let price = snapTick(raw);
      let magnet: { price: number; label: string } | null = null;
      if (!e.altKey) { // hold Alt for free, tick-only movement
        magnet = findMagnet(dl, yy);
        if (magnet) price = snapTick(magnet.price);
      }
      // Keep SL on the losing side and TP on the winning side of the current price,
      // otherwise the very next bar would close the trade instantly.
      const lastBar = candlesRef.current.at(-1);
      const lp = livePxRef.current;
      const lastPx = (lp && lastBar && lp.time === lastBar.time ? lp.px : undefined) ?? lastBar?.close;
      if (lastPx !== undefined && dl.long !== undefined && dl.kind !== "order") {
        const below = (dl.kind === "sl") === dl.long;
        const clamped = below ? Math.min(price, lastPx - tk()) : Math.max(price, lastPx + tk());
        if (clamped !== price) { price = clamped; magnet = null; }
      }
      if ((magnet?.label ?? "") !== (live.magnet?.label ?? "") || (magnet && live.magnet && magnet.price !== live.magnet.price)) {
        if (magnet) haptic.selection();
      }
      live.price = price;
      live.magnet = magnet;
      dl.price = price;
      dl.line.applyOptions({ price }); // keeps the price-axis label glued to the handle
    };

    const up = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      finish(true, e);
    };
    const cancel = (e: PointerEvent) => {
      if (activePointerId !== null && e.pointerId !== activePointerId) return;
      finish(false, e);
    };
    const leave = () => { hoverRef.current = null; if (ownCursor && !dragRef.current) { container.style.cursor = ""; ownCursor = false; } };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && dragRef.current) { e.stopPropagation(); finish(false); } };

    // Capture-phase pointerdown on container beats lightweight-charts' pan handler on touch lines.
    container.addEventListener("pointerdown", down, { capture: true });
    window.addEventListener("pointermove", move, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    container.addEventListener("pointerleave", leave);
    window.addEventListener("keydown", key, true);
    return () => {
      startDragRef.current = null;
      container.removeEventListener("pointerdown", down, { capture: true });
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      container.removeEventListener("pointerleave", leave);
      window.removeEventListener("keydown", key, true);
    };
  }, [epoch]);

  /* ---------------- trade markers ---------------- */
  useEffect(() => {
    const series = seriesRef.current;
    if (!series) return;
    const markers: SeriesMarker<Time>[] = [];
    const resolveBarTime = (utc: number): number | null => {
      const idx = candleIdxAtOrBefore(candles, utc);
      return idx >= 0 ? candles[idx].time : null;
    };
    for (const t of closedTrades) {
      if (t.symbol !== symbol) continue;
      const entryBarTime = resolveBarTime(t.entryTime);
      if (entryBarTime !== null) {
        markers.push({
          time: entryBarTime as UTCTimestamp,
          position: t.side === "buy" ? "belowBar" : "aboveBar",
          color: t.side === "buy" ? TV_BLUE : "#F23645",
          shape: t.side === "buy" ? "arrowUp" : "arrowDown",
          text: `${t.side === "buy" ? "Buy" : "Sell"} ${t.quantity}`,
        });
      }
      const exitBarTime = t.exitTime ? resolveBarTime(t.exitTime) : null;
      if (exitBarTime !== null) {
        markers.push({
          time: exitBarTime as UTCTimestamp,
          position: t.side === "buy" ? "aboveBar" : "belowBar",
          color: t.netPnl >= 0 ? "#089981" : "#F23645",
          shape: t.side === "buy" ? "arrowDown" : "arrowUp",
          text: `${t.netPnl >= 0 ? "+" : "−"}${formatMoney(Math.abs(t.netPnl))}`,
        });
      }
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    if (markersRef.current) markersRef.current.setMarkers(markers);
    else if (markers.length) markersRef.current = createSeriesMarkers(series, markers);
  }, [closedTrades, candles, symbol, epoch]);

  /* ---------------- price scale (%, log, auto, invert) ---------------- */
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const ps = chart.priceScale("right");
    const cur = ps.options();
    const nextMode =
      scale.mode === "log" ? PriceScaleMode.Logarithmic
        : scale.mode === "percent" ? PriceScaleMode.Percentage
          : PriceScaleMode.Normal;
    // Only pass fields that actually differ — passing `mode` unnecessarily invalidates a user-dragged price range.
    const opts: { mode?: PriceScaleMode; invertScale?: boolean; autoScale?: boolean } = {};
    if (cur.mode !== nextMode) opts.mode = nextMode;
    if (cur.invertScale !== scale.invert) opts.invertScale = scale.invert;
    if (cur.autoScale !== scale.auto) opts.autoScale = scale.auto;
    if (Object.keys(opts).length > 0) ps.applyOptions(opts);
  }, [scale, epoch]);

  /* ---------------- cursor flavour ---------------- */
  useEffect(() => {
    controllerRef.current?.cancel(tool);
    const chart = chartRef.current;
    const el = containerRef.current;
    if (!chart || !el) return;
    const lines = tool !== "dot" && tool !== "pointer";
    chart.applyOptions({
      crosshair: {
        vertLine: { visible: lines, labelVisible: true },
        horzLine: { visible: lines, labelVisible: true },
      },
    });
    el.classList.toggle("tv-cursor-dot", tool === "dot");
    el.style.cursor =
      selectingBar ? "col-resize"
        : tool === "zoom" ? "zoom-in"
          : tool === "eraser" ? "not-allowed"
            : tool && tool !== "cursor" && tool !== "crosshair" && tool !== "dot" && tool !== "pointer" ? "crosshair" : "";
  }, [tool, selectingBar, epoch]);

  useEffect(() => {
    controllerRef.current?.cancel();
  }, [symbol, timeframe]);

  /* ---------------- cross-pane crosshair time sync ---------------- */
  useEffect(() => {
    return onCrosshairSync((ev) => {
      if (ev.sourcePaneId === paneIdRef.current) return;
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series) return;
      syncingCrosshairRef.current = true;
      try {
        if (ev.time === null || candlesRef.current.length === 0) {
          chart.clearCrosshairPosition();
          setHoverTime(null);
        } else {
          const idx = candleIdxAtOrBefore(candlesRef.current, ev.time);
          if (idx >= 0) {
            const b = candlesRef.current[idx];
            chart.setCrosshairPosition(b.close, b.time as UTCTimestamp, series);
            setHoverTime(b.time);
          } else {
            chart.clearCrosshairPosition();
            setHoverTime(null);
          }
        }
      } finally {
        requestAnimationFrame(() => { syncingCrosshairRef.current = false; });
      }
    });
  }, []);

  /* ---------------- chart commands from toolbars ---------------- */
  useEffect(() => {
    return onChartCommand((cmd) => {
      const targetMatch = cmd.paneId ? cmd.paneId === paneIdRef.current : isActiveRef.current;
      if (!targetMatch) return;
      const chart = chartRef.current;
      const proj = projRef.current;
      if (!chart || !proj) return;
      const cs = candlesRef.current;
      const lastIdx = tipLogicalIdx(timesRef.current, cs[cs.length - 1]?.time, Math.max(0, cs.length - 1));
      const frame = (fromIdx: number) => {
        chart.timeScale().setVisibleLogicalRange({ from: fromIdx, to: lastIdx + 14 });
        const curScale = scaleRef.current;
        useBacktest.getState().updatePane(paneIdRef.current, { scale: { ...curScale, auto: true } });
        seriesRef.current?.priceScale().setAutoScale(true);
      };
      if (cmd.type === "reset") {
        const w = chart.paneSize().width || 900;
        const bars = Math.max(30, Math.floor(w / 8));
        chart.timeScale().setVisibleLogicalRange({ from: lastIdx - bars * 0.72, to: lastIdx + bars * 0.28 });
        useBacktest.getState().updatePane(paneIdRef.current, { scale: { mode: "normal", auto: true, invert: false } });
        chart.priceScale("right").applyOptions({ mode: PriceScaleMode.Normal, invertScale: false, autoScale: true });
      } else if (cmd.type === "scroll-latest") {
        const curLr = chart.timeScale().getVisibleLogicalRange();
        const w = chart.paneSize().width || 900;
        const span = curLr ? Math.max(15, curLr.to - curLr.from) : Math.max(30, Math.floor(w / 8));
        chart.timeScale().setVisibleLogicalRange({ from: lastIdx + 12 - span, to: lastIdx + 12 });
      } else if (cmd.type === "range") {
        if (cs.length === 0) return;
        const last = cs[cs.length - 1].time;
        let from = cs[0].time;
        if (cmd.seconds === "ytd") {
          from = Date.UTC(new Date(last * 1000).getUTCFullYear(), 0, 1) / 1000;
        } else if (cmd.seconds !== "all") {
          from = last - cmd.seconds;
        }
        if (cmd.seconds === "all" || from < cs[0].time) {
          loadMoreCbRef.current?.();
        }
        frame(Math.max(-5, Math.floor(proj.timeToLogical(from))));
      } else if (cmd.type === "goto") {
        const l = proj.timeToLogical(cmd.time);
        const half = Math.max(30, Math.floor((chart.paneSize().width || 900) / 16));
        chart.timeScale().setVisibleLogicalRange({ from: l - half, to: l + half });
      } else if (cmd.type === "screenshot") {
        const canvas = chart.takeScreenshot(true);
        if (cmd.mode === "download") {
          canvas.toBlob((blob) => {
            if (!blob) return;
            const a = document.createElement("a");
            a.href = URL.createObjectURL(blob);
            a.download = `${symbolRef.current}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.png`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 2000);
          });
        } else {
          canvas.toBlob((blob) => {
            if (!blob || !navigator.clipboard || typeof ClipboardItem === "undefined") return;
            void navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]).catch(() => undefined);
          });
        }
      }
    });
  }, []);

  /* ---------------- replay "Jump to" guide line ---------------- */
  useEffect(() => {
    const el = containerRef.current;
    const line = selectLineRef.current;
    if (!el || !line || !selectingBar) return;
    const move = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      line.style.transform = `translateX(${Math.round(e.clientX - r.left)}px)`;
      line.style.opacity = "1";
    };
    el.addEventListener("pointermove", move);
    return () => { el.removeEventListener("pointermove", move); line.style.opacity = "0"; };
  }, [selectingBar]);

  /* ---------------- right-click + touch long-press ---------------- */
  const openContextAt = useCallback((clientX: number, clientY: number) => {
    const el = containerRef.current, proj = projRef.current, series = seriesRef.current;
    if (!el || !proj || !series) return false;
    const r = el.getBoundingClientRect();
    const x = clientX - r.left, y = clientY - r.top;
    const { w, h } = proj.paneSize();
    if (x < 0 || y < 0 || x > w || y > h) return false;
    const raw = series.coordinateToPrice(y);
    if (raw === null) return false;
    const hit = controllerRef.current?.hitAt({ x, y });
    if (hit) useBacktest.getState().selectDrawing(hit.d.id);
    const tk = tickRef.current || 0.25;
    const st = useBacktest.getState();
    const instantLast =
      getLiveExecutionPrice(symbolRef.current, st.currentTime, tk) ??
      (candlesRef.current.at(-1)?.close ?? null);
    setMenu({
      price: Math.round(raw / tk) * tk,
      time: proj.xToTime(x) ?? 0,
      drawingId: hit?.d.id ?? null,
      clientX,
      clientY,
      lastPrice: instantLast,
    });
    return true;
  }, []);

  const onContextMenu = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    openContextAt(e.clientX, e.clientY);
  }, [openContextAt]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let timer = 0;
    let startX = 0;
    let startY = 0;
    const clear = () => {
      if (timer) { window.clearTimeout(timer); timer = 0; }
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "touch" || !e.isPrimary) { clear(); return; }
      const tool = useBacktest.getState().activeDrawingTool;
      if (tool !== "cursor" && tool !== "crosshair") return;
      if (dragRef.current) return;
      const rect = el.getBoundingClientRect();
      const paneW = projRef.current?.paneSize().w ?? rect.width;
      if (e.clientX - rect.left >= paneW) { clear(); return; }
      startX = e.clientX;
      startY = e.clientY;
      clear();
      timer = window.setTimeout(() => {
        timer = 0;
        if (dragRef.current) return;
        openContextAt(startX, startY);
      }, 520);
    };
    const move = (e: PointerEvent) => {
      if (!timer) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) clear();
    };
    el.addEventListener("pointerdown", down, { passive: true });
    el.addEventListener("pointermove", move, { passive: true });
    el.addEventListener("pointerup", clear, { passive: true });
    el.addEventListener("pointercancel", clear, { passive: true });
    return () => {
      clear();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", clear);
      el.removeEventListener("pointercancel", clear);
    };
  }, [openContextAt]);

  /* ---------------- legend ---------------- */
  const bar = useMemo(() => {
    if (candles.length === 0) return null;
    let idx = candles.length - 1;
    if (hoverTime !== null) {
      let lo = 0, hi = candles.length - 1, ans = -1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        if (candles[mid].time <= hoverTime) { ans = mid; lo = mid + 1; } else hi = mid - 1;
      }
      if (ans >= 0) idx = ans;
    }
    const c = candles[idx];
    const prevClose = idx > 0 ? candles[idx - 1].close : c.open;
    return { c, change: c.close - prevClose, pct: prevClose ? ((c.close - prevClose) / prevClose) * 100 : 0 };
  }, [candles, hoverTime]);

  const last = candles.length ? candles[candles.length - 1].close : null;
  const isFailed = isSessionFailed(status, accountState);
  const isRewound =
    !config?.journalReplay && !config?.replayTrade && maxSeenTime > 0 && currentTime < maxSeenTime;
  const canTrade =
    !isFailed &&
    !isRewound &&
    (status === "paused" || status === "running" || (status === "passed" && fundedContinuation));
  const { up: upCol, down: dnCol } = candleColorsFor(theme, appearance);
  const legendColor = bar ? (bar.c.close >= bar.c.open ? upCol : dnCol) : pal.text;
  const tfLabel = timeframe.replace(/^(\d+)m$/, "$1").replace("1D", "D");

  /* ---------------- text & price coordinate editors ---------------- */
  const commitText = (value: string) => {
    if (!textEdit) return;
    const st = useBacktest.getState();
    const v = value.trim();
    if (!v) st.removeDrawing(symbol, textEdit.id);
    else st.updateDrawing(symbol, textEdit.id, { text: v }, true);
    setTextEdit(null);
  };

  const commitPriceEdit = () => {
    if (!priceEdit) return;
    const st = useBacktest.getState();
    const userD = (st.drawings[symbol] || []).find((x) => x.id === priceEdit.id);
    const virtualD = userD ? null : (virtualDrawings ?? []).find((x) => x.id === priceEdit.id) ?? null;
    const d = userD ?? virtualD;
    if (!d) { setPriceEdit(null); return; }
    const nextPoints = d.points.map((pt, i) => {
      const parsed = parseFloat(priceEdit.values[i] ?? "");
      return Number.isFinite(parsed) ? { ...pt, price: snapPriceToTick(parsed, tickSize) } : pt;
    });
    if (virtualD) {
      onAdoptVirtual?.(virtualD, { points: nextPoints });
    } else {
      st.updateDrawing(symbol, priceEdit.id, { points: nextPoints }, true);
    }
    setPriceEdit(null);
  };

  const parsedQty = qtyRules.fractional ? Number(qtyText) : Math.floor(Number(qtyText));
  const qtyOk = qtyText.trim() !== "" && Number.isFinite(parsedQty) && parsedQty >= qtyRules.minQty;
  const commitQty = (raw: string) => {
    const next = sanitizeOrderQty(Number(raw), qtyRules);
    setOrderQty(next);
    setQtyText(String(next));
  };

  const showFloatingLegend = appearance.showLegend || (appearance.showTradePill && last !== null) || hasIndicators;

  return (
    <div
      ref={wrapRef}
      className="tv-chart-wrap"
      data-symbol={symbol}
      data-concept-view-mode={conceptsEnabled ? conceptCleanMode : "off"}
      data-concept-visible-count={conceptsEnabled ? (conceptStats?.visibleCount ?? concepts?.length ?? 0) : 0}
      data-concept-total-count={conceptsEnabled ? (conceptStats?.totalDetected ?? concepts?.length ?? 0) : 0}
      data-auto-mark-virtual-count={conceptsEnabled ? (autoMarkStats?.virtualCount ?? 0) : 0}
      data-auto-mark-adopted-count={conceptsEnabled ? (autoMarkStats?.adoptedCount ?? 0) : 0}
      data-auto-mark-deleted-count={conceptsEnabled ? (autoMarkStats?.deletedCount ?? 0) : 0}
      data-smt-visible-count={conceptsEnabled ? (autoMarkStats?.smtVisibleCount ?? 0) : 0}
      data-smt-hidden-count={conceptsEnabled ? (autoMarkStats?.smtHiddenCount ?? 0) : 0}
      style={{ background: pal.bg }}
      onPointerDownCapture={() => focusCbRef.current?.()}
    >
      <div ref={stageRef} className="tv-chart-stage" onContextMenu={onContextMenu}>
        <div ref={containerRef} className="tv-chart-canvas" />
        <IndicatorLayer chartRef={chartRef} candles={candles} epoch={epoch} />

        {/* Legend + quick trade (floating top-left directly on chart, like TradingView) */}
        {showFloatingLegend && (
          <div className="tv-legend" style={{ color: pal.text }}>
            {appearance.showLegend && (
              <div className={`tv-legend-row${isPhone ? " is-phone" : ""}`}>
                <span className="tv-legend-title">{isPhone ? symbol : (spec?.name ?? symbol)}</span>
                <span className="tv-legend-dot">·</span>
                <span className="tv-legend-meta">{tfLabel}</span>
                {!isPhone && spec?.exchange && (
                  <>
                    <span className="tv-legend-dot">·</span>
                    <span className="tv-legend-meta">{spec.exchange}</span>
                  </>
                )}
                {bar && !isPriceType(chartType) && (
                  <span className="tv-legend-ohlc" style={{ color: legendColor }}>
                    <span>O<b>{fmtPrice(bar.c.open)}</b></span>
                    <span>H<b>{fmtPrice(bar.c.high)}</b></span>
                    <span>L<b>{fmtPrice(bar.c.low)}</b></span>
                    <span>C<b>{fmtPrice(bar.c.close)}</b></span>
                    {!isPhone && <span>{fmtSigned(bar.change)} ({bar.pct >= 0 ? "+" : "−"}{Math.abs(bar.pct).toFixed(2)}%)</span>}
                  </span>
                )}
                {bar && isPriceType(chartType) && (
                  <span className="tv-legend-ohlc" style={{ color: legendColor }}>
                    <span>C<b>{fmtPrice(bar.c.close)}</b></span>
                    {!isPhone && <span>{fmtSigned(bar.change)} ({bar.pct >= 0 ? "+" : "−"}{Math.abs(bar.pct).toFixed(2)}%)</span>}
                  </span>
                )}
              </div>
            )}

            {appearance.showTradePill && last !== null && !isPhonePortrait && (
              <div className={`tv-pill${isPhoneLandscape ? " is-phone-landscape" : ""}`} onContextMenu={(e) => e.stopPropagation()}>
                {isFailed ? (
                  <div
                    style={{
                      height: 30,
                      padding: "0 10px",
                      borderRadius: 8,
                      border: "1px solid rgba(244,63,94,0.36)",
                      background: "rgba(244,63,94,0.14)",
                      color: "#FDA4AF",
                      fontSize: 11.5,
                      fontWeight: 600,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span>Failed · View only</span>
                    <button
                      type="button"
                      onClick={() => restartSession()}
                      style={{
                        height: 22,
                        padding: "0 8px",
                        borderRadius: 6,
                        border: "none",
                        background: "#E2B866",
                        color: "#111",
                        fontSize: 11,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      Restart
                    </button>
                  </div>
                ) : isRewound ? (
                  <button
                    type="button"
                    onClick={jumpToLiveCandle}
                    data-tip="Rewound — jump to live candle to trade"
                    style={{
                      height: 30,
                      padding: "0 12px",
                      borderRadius: 8,
                      border: "1px solid rgba(245,158,11,0.36)",
                      background: "rgba(245,158,11,0.16)",
                      color: "#FCD34D",
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: "pointer",
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: "#F59E0B" }} />
                    <span>Rewound · Live →</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button" disabled={!canTrade || !qtyOk} className="tv-pill-sell"
                      onClick={() => placeOrder("sell", orderQty, { symbol })} data-tip={`Sell ${orderQty} at market (Shift+S)`} aria-label={`Sell ${orderQty} at market`}
                    >
                      <b ref={sellPxRef}>{fmtPrice(last)}</b><span>SELL</span>
                    </button>
                    <input
                      aria-label={`Quantity (${qtyRules.unitLabel})`}
                      title={qtyRules.sizingHint ?? `${qtyRules.unitLabel}`}
                      className="tv-pill-qty"
                      type="number"
                      disabled={!canTrade}
                      inputMode={qtyRules.fractional ? "decimal" : "numeric"}
                      min={qtyRules.minQty}
                      step={qtyRules.fractional ? "any" : 1}
                      value={qtyText}
                      onPointerDown={(e) => e.stopPropagation()}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => {
                        const v = e.target.value;
                        setQtyText(v);
                        const n = qtyRules.fractional ? Number(v) : Math.floor(Number(v));
                        if (v.trim() !== "" && Number.isFinite(n) && n >= qtyRules.minQty) {
                          setOrderQty(sanitizeOrderQty(n, qtyRules));
                        }
                      }}
                      onBlur={() => commitQty(qtyText)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") { commitQty(qtyText); e.currentTarget.blur(); }
                      }}
                    />
                    <button
                      type="button" disabled={!canTrade || !qtyOk} className="tv-pill-buy"
                      onClick={() => placeOrder("buy", orderQty, { symbol })} data-tip={`Buy ${orderQty} at market (Shift+B)`} aria-label={`Buy ${orderQty} at market`}
                    >
                      <b ref={buyPxRef}>{fmtPrice(last)}</b><span>BUY</span>
                    </button>
                  </>
                )}
              </div>
            )}
            <IndicatorLegend candles={candles} onOpen={() => useIndicators.getState().setPanel(true)} />
          </div>
        )}

        {/* Live P&L tag on every open position + one-click SL / TP / close */}
        <PositionTags
          livePxRef={livePxRef} pointValue={spec?.pointValue ?? 1}
          symbol={symbol} chartRef={chartRef} seriesRef={seriesRef} candlesRef={candlesRef}
          tick={tickSize} epoch={epoch}
          onSetRisk={(id, u) => riskCbRef.current?.(id, u)}
        />

        {/* EJ risk handles: floating SL / TP / order labels, guides and zones */}
        <RiskHandles
          symbol={symbol} chartRef={chartRef} seriesRef={seriesRef} candlesRef={candlesRef}
          liveRef={liveRef} hoverRef={hoverRef} pointValue={spec?.pointValue ?? 1} epoch={epoch}
          onRemove={(id, kind) => riskCbRef.current?.(id, kind === "sl" ? { stopLoss: null } : { takeProfit: null })}
          onStartDrag={(id, kind, e) => startDragRef.current?.(id, kind, e)}
        />

        {/* Properties toolbar for the selected drawing (focused pane only) */}
        {isActive && (
          <DrawingToolbar
            symbol={symbol}
            virtualDrawings={conceptsEnabled ? virtualDrawings : undefined}
            onAdoptVirtual={onAdoptVirtual}
            onDeleteVirtual={onDeleteVirtual}
            onDeleteUserDrawing={onDeleteUserDrawing}
            onLearnSelected={onLearnDrawing}
            hasLearnForSelected={Boolean(selectedId && hasLearnForDrawing?.(selectedId))}
          />
        )}

        {/* Replay "Jump to" guide */}
        <div ref={selectLineRef} className={cn("tv-select-line", selectingBar && "is-on")}>
          <span>Click a bar to jump there</span>
        </div>

        {isLoading && candles.length === 0 && (
          <div className="ej-pane-loading" role="status" aria-live="polite">
            <span className="tv-spinner" style={{ width: 14, height: 14 }} />
            <span>{symbol}</span>
          </div>
        )}

        {textEdit && (
          <textarea
            autoFocus
            wrap="soft"
            className="tv-text-edit overflow-x-hidden whitespace-pre-wrap break-words"
            style={{ left: textEdit.x, top: textEdit.y - 12 }}
            defaultValue={textEdit.value}
            placeholder="Add text"
            onPointerDown={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.stopPropagation()}
            onBlur={(e) => {
              if (performance.now() - textEditOpenedAtRef.current < 140) {
                const target = e.currentTarget;
                requestAnimationFrame(() => target.focus());
                return;
              }
              commitText(e.target.value);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") { e.preventDefault(); setTextEdit(null); const st = useBacktest.getState(); if (!textEdit.value) st.removeDrawing(symbol, textEdit.id); }
              else if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText((e.target as HTMLTextAreaElement).value); }
            }}
          />
        )}

        {priceEdit && (
          <div
            className="ej-coord-pop"
            style={{ left: priceEdit.x, top: priceEdit.y }}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") setPriceEdit(null);
              else if (e.key === "Enter") { e.preventDefault(); commitPriceEdit(); }
            }}
          >
            <div className="ej-coord-head">
              <span>{priceEdit.title} · Coordinates</span>
              <button type="button" onClick={() => setPriceEdit(null)} aria-label="Close"><I name="close" size={14} /></button>
            </div>
            {priceEdit.labels.map((lbl, idx) => (
              <div key={idx} className="ej-coord-row">
                <label>{lbl}</label>
                <input
                  autoFocus={idx === 0}
                  type="number"
                  step={tickSize}
                  value={priceEdit.values[idx] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPriceEdit((prev) => prev ? { ...prev, values: prev.values.map((old, j) => (j === idx ? v : old)) } : null);
                  }}
                />
              </div>
            ))}
            <div className="ej-coord-actions">
              <button type="button" className="tv-btn" style={{ padding: "0 10px", height: 28 }} onClick={() => setPriceEdit(null)}>Cancel</button>
              <button type="button" className="tv-btn primary" style={{ padding: "0 12px", height: 28 }} onClick={commitPriceEdit}>Apply</button>
            </div>
          </div>
        )}

        {menu && (
          <ChartContextMenu
            target={menu}
            x={menu.clientX}
            y={menu.clientY}
            symbol={symbol}
            paneId={paneId}
            canExpand={isMulti || isExpanded}
            isExpanded={isExpanded}
            lastPrice={menu.lastPrice}
            virtualDrawings={conceptsEnabled ? virtualDrawings : undefined}
            onAdoptVirtual={onAdoptVirtual}
            onDeleteVirtual={onDeleteVirtual}
            onDeleteUserDrawing={onDeleteUserDrawing}
            onLearnDrawing={onLearnDrawing}
            onClose={() => setMenu(null)}
          />
        )}
      </div>
    </div>
  );
}

export type { DrawingObject, Logical };
