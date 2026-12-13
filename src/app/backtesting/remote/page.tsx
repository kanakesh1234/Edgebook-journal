"use client";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  AreaSeries,
  BarSeries,
  BaselineSeries,
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  PriceScaleMode,
  TickMarkType,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type SeriesMarker,
  type SeriesType,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import {
  backtestSyncTransport,
  getOrCreateSyncClientId,
  type BacktestSyncSnapshot,
  type RemoteConnectionState,
  type SyncRevokeReason,
  type SyncTransportMode,
} from "@/lib/backtesting/sync-transport";
import {
  applySyncPayload,
  mapHostViewportToRemote,
  type SyncViewportRange,
} from "@/lib/backtesting/sync-protocol";
import { CATALOG, compute } from "@/lib/backtesting/indicators";
import { candleIdxAtOrBefore } from "@/lib/backtesting/engine/candle-aggregator";
import { DrawingsPrimitive } from "@/components/backtesting/drawings/primitive";
import { Projector, timeframeSeconds } from "@/components/backtesting/drawings/projector";
import { ConceptOverlayPrimitive } from "@/components/backtesting/concept-engine/overlay-primitive";
import ConceptLearnPopover from "@/components/backtesting/concept-engine/concept-learn-popover";
import { filterConceptsForDisplay } from "@/lib/backtesting/sync-concepts";
import type { DensityMode } from "@/lib/concept-engine/config";
import type { ConceptCategory } from "@/lib/concept-engine/types";
import { countPastExamples, findAnotherExample } from "@/lib/concept-engine/mentor-knowledge";
import type { ChecklistStepStatus } from "@/lib/concept-engine/ny-open-checklist";
import {
  DEFAULT_APPEARANCE,
  candleColorsFor,
  paletteFor,
} from "@/lib/backtesting/appearance";
import type { ChartType } from "@/lib/backtesting/types";
import type { CandleData } from "@/lib/backtesting/data/types";

const SPEEDS: number[] = [1, 2, 5, 10, 20];
const DENSITY_OPTIONS: { id: DensityMode; label: string }[] = [
  { id: "minimal", label: "Minimal" },
  { id: "normal", label: "Normal" },
  { id: "full", label: "Full" },
];
const LAYER_TOGGLES: { id: ConceptCategory; label: string }[] = [
  { id: "fvg", label: "FVGs" },
  { id: "blocks", label: "Blocks / DSB" },
  { id: "liquidity", label: "Liquidity" },
  { id: "structure", label: "Structure" },
  { id: "smt", label: "SMT" },
  { id: "sessions", label: "Sessions" },
];
const DEFAULT_CATEGORIES: Record<ConceptCategory, boolean> = {
  liquidity: true,
  fvg: true,
  blocks: true,
  structure: true,
  smt: true,
  sessions: true,
};

interface LocalDisplayOverride {
  density?: DensityMode;
  categories?: Partial<Record<ConceptCategory, boolean>>;
  showReactionNotes?: boolean;
}
const NY_TZ = "America/New_York";
const nyFmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: NY_TZ, hour12: false, ...opts });
const fmtTick = {
  time: nyFmt({ hour: "2-digit", minute: "2-digit" }),
  timeSec: nyFmt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  day: nyFmt({ day: "numeric", month: "short" }),
  month: nyFmt({ month: "short" }),
  year: nyFmt({ year: "numeric" }),
  full: nyFmt({ weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }),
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

const isPriceType = (t: ChartType) => t === "line" || t === "area" || t === "baseline";

function toPoint(type: ChartType, c: CandleData) {
  const time = c.time as UTCTimestamp;
  return isPriceType(type)
    ? { time, value: c.close }
    : { time, open: c.open, high: c.high, low: c.low, close: c.close };
}

function priceFormatForTick(tick: number) {
  const safeTick = Number.isFinite(tick) && tick > 0 ? tick : 0.25;
  const str = safeTick.toFixed(8).replace(/0+$/, "");
  const dot = str.indexOf(".");
  const precision = dot >= 0 ? Math.max(2, str.length - dot - 1) : 2;
  return { type: "price" as const, precision, minMove: safeTick };
}

function rgba(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

interface MemoIndicatorEntry {
  type: "line" | "hist";
  color: string;
  width: number;
  paramsSig: string;
  series: ISeriesApi<SeriesType>;
  lastTime: number;
}

function checklistStatusBadge(status: ChecklistStepStatus) {
  switch (status) {
    case "met":
      return { label: "MET", cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30" };
    case "waiting":
      return { label: "WAIT", cls: "bg-amber-500/15 text-amber-300 border-amber-500/30" };
    case "failed":
      return { label: "FAIL", cls: "bg-rose-500/15 text-rose-400 border-rose-500/30" };
    default:
      return { label: "SOON", cls: "bg-slate-500/15 text-slate-400 border-slate-500/25" };
  }
}

function resolveViewport(s: BacktestSyncSnapshot): SyncViewportRange | null {
  if (s.viewport) return s.viewport;
  if (s.visibleRange && Number.isFinite(s.visibleRange.from) && Number.isFinite(s.visibleRange.to)) {
    const span = s.visibleRange.to - s.visibleRange.from;
    return {
      from: s.visibleRange.from,
      to: s.visibleRange.to,
      fromOffset: -span * 0.8,
      toOffset: span * 0.2,
      revision: 0,
    };
  }
  return null;
}

function RemoteChartInner() {
  const searchParams = useSearchParams();
  const token = searchParams.get("t") ?? "";

  const [conn, setConn] = useState<RemoteConnectionState>(token ? "connecting" : "ended");
  const [syncMode, setSyncMode] = useState<SyncTransportMode>("sse");
  const [revokeReason, setRevokeReason] = useState<SyncRevokeReason | null>(token ? null : "not_found");
  const [snap, setSnap] = useState<BacktestSyncSnapshot | null>(null);
  const [lastLagMs, setLastLagMs] = useState<number | null>(null);
  const [lastPayloadBytes, setLastPayloadBytes] = useState<number>(0);
  const [lastUpdateKind, setLastUpdateKind] = useState<"full" | "delta">("full");
  const [resyncCount, setResyncCount] = useState(0);
  const [viewMode, setViewMode] = useState<"sync" | "free">("sync");
  const [cmdNotice, setCmdNotice] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [seenExampleIds, setSeenExampleIds] = useState<string[]>([]);
  const [checklistDrawerOpen, setChecklistDrawerOpen] = useState(false);
  const [layersDrawerOpen, setLayersDrawerOpen] = useState(false);
  const [localDisplayOverride, setLocalDisplayOverride] = useState<LocalDisplayOverride | null>(null);
  const [dismissedReviewId, setDismissedReviewId] = useState<string | null>(null);
  const syncModeRef = useRef<SyncTransportMode>("sse");
  syncModeRef.current = syncMode;

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const seriesTypeRef = useRef<ChartType | null>(null);
  const primitiveRef = useRef<DrawingsPrimitive | null>(null);
  const conceptPrimitiveRef = useRef<ConceptOverlayPrimitive | null>(null);
  const markersRef = useRef<{ setMarkers: (m: SeriesMarker<Time>[]) => void } | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const indicatorMapRef = useRef<Map<string, MemoIndicatorEntry>>(new Map());
  const darkBgRef = useRef<boolean>(true);
  const initialSnapRef = useRef<BacktestSyncSnapshot | null>(null);
  const clientIdRef = useRef<string>("");
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Authoritative merged state & incremental update metadata
  const stateRef = useRef<BacktestSyncSnapshot | null>(null);
  const lastApplyRef = useRef<{ mode: "full" | "delta"; appliedCandles: CandleData[]; seq: number }>({
    mode: "full",
    appliedCandles: [],
    seq: 0,
  });
  const renderedMetaRef = useRef<{
    symbol: string;
    timeframe: string;
    chartType: ChartType;
    len: number;
    firstTime: number;
    lastTime: number;
  } | null>(null);
  const seriesBarCountRef = useRef<number>(0);
  const lastViewportKeyRef = useRef<string>("");
  const lastContextKeyRef = useRef<string>("");
  const lastResyncReqAtRef = useRef<number>(0);
  const viewModeRef = useRef<"sync" | "free">("sync");
  viewModeRef.current = viewMode;

  const candlesRef = useRef<CandleData[]>([]);
  const barSecRef = useRef<number>(300);
  const tickRef = useRef<number>(0.25);
  const pointValueRef = useRef<number>(20);

  if (snap && !initialSnapRef.current) {
    initialSnapRef.current = snap;
  }

  const resolvedTheme = snap?.theme ?? "dark";
  const resolvedAppearance = snap?.appearance ?? DEFAULT_APPEARANCE;
  const pal = useMemo(() => paletteFor(resolvedTheme, resolvedAppearance), [resolvedTheme, resolvedAppearance]);
  const cc = useMemo(() => candleColorsFor(resolvedTheme, resolvedAppearance), [resolvedTheme, resolvedAppearance]);
  darkBgRef.current = pal.darkBg;

  const flashNotice = useCallback((msg: string) => {
    setCmdNotice(msg);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setCmdNotice(null), 2600);
  }, []);

  const requestHostResync = useCallback(() => {
    if (!token) return;
    const now = Date.now();
    if (now - lastResyncReqAtRef.current < 1_000) return;
    lastResyncReqAtRef.current = now;
    setResyncCount((c) => c + 1);
    void backtestSyncTransport.sendControl(
      token,
      { type: "request-resync", lastSeq: stateRef.current?.seq ?? 0 },
      { clientId: clientIdRef.current || undefined, mode: syncModeRef.current },
    );
  }, [token]);

  const applyHostViewportNow = useCallback((targetSnap: BacktestSyncSnapshot | null) => {
    const chart = chartRef.current;
    if (!chart || !targetSnap || targetSnap.candles.length === 0) return;
    const renderedCount = seriesBarCountRef.current || targetSnap.candles.length;
    const mapped = mapHostViewportToRemote(resolveViewport(targetSnap), renderedCount);
    if (!mapped) return;
    chart.timeScale().setVisibleLogicalRange(mapped);
  }, []);

  const handleToggleViewMode = useCallback(() => {
    if (viewModeRef.current === "sync") {
      setViewMode("free");
    } else {
      setViewMode("sync");
      lastViewportKeyRef.current = "";
      applyHostViewportNow(stateRef.current);
    }
  }, [applyHostViewportNow]);

  // Fetch initial snapshot first so we learn the server transport mode ("sse" vs "poll")
  // and initial revision before subscribing, mounting the chart ONCE with zero flash.
  useEffect(() => {
    if (!token) {
      setConn("ended");
      setRevokeReason("not_found");
      return;
    }
    const clientId = getOrCreateSyncClientId();
    clientIdRef.current = clientId;
    let cancelled = false;
    let unsub: (() => void) | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const ingestSnapshot = (incoming: BacktestSyncSnapshot) => {
      const result = applySyncPayload(stateRef.current, incoming);
      if (result.status === "ignored_stale") return;
      if (result.needsResync || !result.state) {
        requestHostResync();
        return;
      }
      stateRef.current = result.state;
      const mode: "full" | "delta" = result.updateMode === "delta" ? "delta" : "full";
      lastApplyRef.current = {
        mode,
        appliedCandles: result.appliedCandles,
        seq: result.state.seq ?? 0,
      };
      setLastUpdateKind(mode);
      try {
        setLastPayloadBytes(JSON.stringify(incoming).length);
      } catch {
        /* ignore */
      }
      if (typeof incoming.sentAt === "number") {
        setLastLagMs(Math.max(0, Date.now() - incoming.sentAt));
      }
      setSnap(result.state);
    };

    const connectWithRetry = async (attempt = 0) => {
      const res = await backtestSyncTransport.fetchInitialSnapshot(token, clientId);
      if (cancelled) return;
      if (res.status === "expired") {
        setRevokeReason("expired");
        setConn("ended");
        return;
      }
      if (res.status === "not_found") {
        if (attempt < 2) {
          retryTimer = setTimeout(() => { void connectWithRetry(attempt + 1); }, 600 * (attempt + 1));
          return;
        }
        setRevokeReason("not_found");
        setConn("ended");
        return;
      }
      setRevokeReason(null);
      const resolvedMode: SyncTransportMode = res.mode ?? "sse";
      syncModeRef.current = resolvedMode;
      setSyncMode(resolvedMode);
      if (res.snapshot) {
        ingestSnapshot(res.snapshot);
        setConn("connected");
      }
      const clientHandlers = {
        onSnapshot: ingestSnapshot,
        onRevoked: (reason: SyncRevokeReason) => {
          setRevokeReason(reason);
          setConn("ended");
        },
        onConnectionChange: (state: RemoteConnectionState) => setConn(state),
        onFallbackMode: (nextMode: SyncTransportMode) => {
          if (cancelled || syncModeRef.current === nextMode) return;
          syncModeRef.current = nextMode;
          setSyncMode(nextMode);
          unsub?.();
          unsub = backtestSyncTransport.subscribeClient(
            token,
            clientHandlers,
            nextMode,
            0,
            clientId,
          );
        },
      };
      unsub = backtestSyncTransport.subscribeClient(
        token,
        clientHandlers,
        resolvedMode,
        res.rev ?? 0,
        clientId,
      );
    };

    void connectWithRetry(0);

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      unsub?.();
    };
  }, [token, reconnectNonce, requestHostResync]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    };
  }, []);

  const hasInitialSnap = snap !== null;

  // Create chart ONLY AFTER the first snapshot arrives (zero flash of defaults)
  useEffect(() => {
    if (!hasInitialSnap) return;
    const el = containerRef.current;
    const init = initialSnapRef.current;
    if (!el || !init) return;

    const initTheme = init.theme ?? "dark";
    const initApp = init.appearance ?? DEFAULT_APPEARANCE;
    const initPal = paletteFor(initTheme, initApp);

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: initPal.bg },
        textColor: initPal.text,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', sans-serif",
        fontSize: 11,
        attributionLogo: false,
      },
      grid: {
        vertLines: { color: initPal.grid, visible: initApp.gridVertical },
        horzLines: { color: initPal.grid, visible: initApp.gridHorizontal },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: initPal.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: initPal.crosshairLabel },
        horzLine: { color: initPal.crosshair, width: 1, style: LineStyle.Dashed, labelBackgroundColor: initPal.crosshairLabel },
      },
      rightPriceScale: { borderColor: initPal.border, scaleMargins: { top: 0.12, bottom: 0.12 }, minimumWidth: 68 },
      localization: { timeFormatter: (t: Time) => fmtTick.full.format(toDate(t)) },
      timeScale: {
        tickMarkFormatter: nyTickMark,
        borderColor: initPal.border,
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 8,
        barSpacing: 7,
        minBarSpacing: 1,
        shiftVisibleRangeOnNewBar: false,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: { time: true, price: true } },
    });

    // Detect manual user pan/zoom gestures (auto Free Pan) and clean taps (Click-to-Learn)
    let dragging = false;
    let moved = false;
    let startX = 0;
    let startY = 0;
    const enterFreePan = () => {
      if (viewModeRef.current === "sync") setViewMode("free");
    };
    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        moved = true;
        enterFreePan();
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = dragging && !moved;
      dragging = false;
      if (!wasTap) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      const hit = conceptPrimitiveRef.current?.hitTestConcept(x, y) ?? null;
      if (hit) {
        setSelectedConceptId(hit.id);
        setSeenExampleIds([hit.id]);
        setChecklistDrawerOpen(false);
        setLayersDrawerOpen(false);
      }
    };
    const onPointerCancel = () => { dragging = false; };
    const onWheel = () => { enterFreePan(); };

    el.addEventListener("pointerdown", onPointerDown, { passive: true });
    el.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerCancel, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: true });

    chartRef.current = chart;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.resize(entry.contentRect.width, entry.contentRect.height);
      }
    });
    ro.observe(el);

    return () => {
      el.removeEventListener("pointerdown", onPointerDown);
      el.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      seriesTypeRef.current = null;
      primitiveRef.current = null;
      conceptPrimitiveRef.current = null;
      markersRef.current = null;
      priceLinesRef.current = [];
      indicatorMapRef.current.clear();
      renderedMetaRef.current = null;
      seriesBarCountRef.current = 0;
    };
  }, [hasInitialSnap]);

  // Sync merged snapshot into lightweight-charts using incremental series.update,
  // memoized overlay indicators, and live host viewport tracking.
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !snap) return;

    candlesRef.current = snap.candles;
    barSecRef.current = timeframeSeconds(snap.timeframe);
    tickRef.current = snap.tickSize || 0.25;
    pointValueRef.current = snap.pointValue || 20;

    // Reset to Sync View on symbol/timeframe change so the new chart frames immediately
    const contextKey = `${snap.symbol}|${snap.timeframe}|${snap.chartType}`;
    if (lastContextKeyRef.current && lastContextKeyRef.current !== contextKey) {
      lastViewportKeyRef.current = "";
      if (viewModeRef.current !== "sync") setViewMode("sync");
    }
    lastContextKeyRef.current = contextKey;

    // Live-sync theme & appearance palette without recreating the chart
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: pal.bg },
        textColor: pal.text,
      },
      grid: {
        vertLines: { color: pal.grid, visible: resolvedAppearance.gridVertical },
        horzLines: { color: pal.grid, visible: resolvedAppearance.gridHorizontal },
      },
      crosshair: {
        vertLine: { color: pal.crosshair, labelBackgroundColor: pal.crosshairLabel },
        horzLine: { color: pal.crosshair, labelBackgroundColor: pal.crosshairLabel },
      },
      rightPriceScale: { borderColor: pal.border },
      timeScale: {
        borderColor: pal.border,
        timeVisible: barSecRef.current < 86400,
        secondsVisible: barSecRef.current < 60,
      },
    });

    // Live-sync price scale (normal / log / percent, auto, invert)
    if (snap.scale) {
      const nextMode =
        snap.scale.mode === "log"
          ? PriceScaleMode.Logarithmic
          : snap.scale.mode === "percent"
            ? PriceScaleMode.Percentage
            : PriceScaleMode.Normal;
      chart.priceScale("right").applyOptions({
        mode: nextMode,
        autoScale: snap.scale.auto,
        invertScale: snap.scale.invert,
      });
    }

    // Ensure main series matches chartType
    let recreatedSeries = false;
    if (!seriesRef.current || seriesTypeRef.current !== snap.chartType) {
      recreatedSeries = true;
      if (seriesRef.current) {
        try { chart.removeSeries(seriesRef.current); } catch { /* ignore */ }
      }
      const priceFormat = priceFormatForTick(tickRef.current);
      let series: ISeriesApi<SeriesType>;
      switch (snap.chartType) {
        case "bar":
          series = chart.addSeries(BarSeries, { upColor: cc.up, downColor: cc.down, priceFormat });
          break;
        case "line":
          series = chart.addSeries(LineSeries, { color: "#2962FF", lineWidth: 2, priceFormat });
          break;
        case "area":
          series = chart.addSeries(AreaSeries, { lineColor: "#2962FF", topColor: "rgba(41,98,255,0.28)", bottomColor: "rgba(41,98,255,0.02)", lineWidth: 2, priceFormat });
          break;
        case "baseline":
          series = chart.addSeries(BaselineSeries, {
            baseValue: { type: "price", price: snap.candles[0]?.close ?? 0 },
            topLineColor: cc.up,
            bottomLineColor: cc.down,
            topFillColor1: rgba(cc.up, 0.28),
            topFillColor2: rgba(cc.up, 0.05),
            bottomFillColor1: rgba(cc.down, 0.05),
            bottomFillColor2: rgba(cc.down, 0.28),
            lineWidth: 2,
            priceFormat,
          });
          break;
        case "hollow-candles":
          series = chart.addSeries(CandlestickSeries, {
            upColor: "rgba(0,0,0,0)",
            downColor: cc.down,
            borderUpColor: cc.borderUp,
            borderDownColor: cc.borderDown,
            wickUpColor: cc.wickUp,
            wickDownColor: cc.wickDown,
            priceFormat,
          });
          break;
        default:
          series = chart.addSeries(CandlestickSeries, {
            upColor: cc.up,
            downColor: cc.down,
            borderUpColor: cc.borderUp,
            borderDownColor: cc.borderDown,
            wickUpColor: cc.wickUp,
            wickDownColor: cc.wickDown,
            priceFormat,
          });
      }

      const proj = new Projector({
        chart,
        series,
        getTimes: () => candlesRef.current.map((c) => c.time),
        getBarSec: () => barSecRef.current,
        getCandles: () => candlesRef.current,
      });
      const primitive = new DrawingsPrimitive({
        getProjector: () => proj,
        getTick: () => tickRef.current,
        getPointValue: () => pointValueRef.current,
        isDark: () => darkBgRef.current,
      });
      series.attachPrimitive(primitive);

      const conceptPrimitive = new ConceptOverlayPrimitive({
        getProjector: () => proj,
        isDark: () => darkBgRef.current,
      });
      series.attachPrimitive(conceptPrimitive);

      seriesRef.current = series;
      seriesTypeRef.current = snap.chartType;
      primitiveRef.current = primitive;
      conceptPrimitiveRef.current = conceptPrimitive;
      markersRef.current = null;
      priceLinesRef.current = [];
      renderedMetaRef.current = null;
      seriesBarCountRef.current = 0;
    }

    const series = seriesRef.current;
    if (!series) return;

    // Keep candle colors & price format in sync when appearance changes
    if (snap.chartType === "candlestick") {
      series.applyOptions({
        upColor: cc.up,
        downColor: cc.down,
        borderUpColor: cc.borderUp,
        borderDownColor: cc.borderDown,
        wickUpColor: cc.wickUp,
        wickDownColor: cc.wickDown,
        priceFormat: priceFormatForTick(tickRef.current),
      } as never);
    } else if (snap.chartType === "hollow-candles") {
      series.applyOptions({
        upColor: "rgba(0,0,0,0)",
        downColor: cc.down,
        borderUpColor: cc.borderUp,
        borderDownColor: cc.borderDown,
        wickUpColor: cc.wickUp,
        wickDownColor: cc.wickDown,
        priceFormat: priceFormatForTick(tickRef.current),
      } as never);
    } else if (snap.chartType === "bar") {
      series.applyOptions({
        upColor: cc.up,
        downColor: cc.down,
        priceFormat: priceFormatForTick(tickRef.current),
      } as never);
    } else {
      series.applyOptions({ priceFormat: priceFormatForTick(tickRef.current) });
    }

    // Incremental candle update via series.update() on deltas, full setData() only when required
    const prevRendered = renderedMetaRef.current;
    const applyInfo = lastApplyRef.current;
    const n = snap.candles.length;
    const canIncremental =
      !recreatedSeries &&
      applyInfo.mode === "delta" &&
      prevRendered !== null &&
      prevRendered.len > 0 &&
      n >= prevRendered.len &&
      prevRendered.symbol === snap.symbol &&
      prevRendered.timeframe === snap.timeframe &&
      prevRendered.chartType === snap.chartType &&
      snap.candles[0].time >= prevRendered.firstTime &&
      applyInfo.appliedCandles.length > 0 &&
      applyInfo.appliedCandles[0].time >= prevRendered.lastTime;

    if (canIncremental) {
      let runningLastTime = prevRendered.lastTime;
      for (const c of applyInfo.appliedCandles) {
        series.update(toPoint(snap.chartType, c) as never);
        if (c.time > runningLastTime) {
          seriesBarCountRef.current += 1;
          runningLastTime = c.time;
        }
      }
    } else {
      series.setData(snap.candles.map((c) => toPoint(snap.chartType, c)) as never);
      seriesBarCountRef.current = n;
    }

    const renderedCount = seriesBarCountRef.current || n;
    const lastBarTime = n > 0 ? snap.candles[n - 1].time : 0;

    renderedMetaRef.current = n > 0
      ? {
          symbol: snap.symbol,
          timeframe: snap.timeframe,
          chartType: snap.chartType,
          len: n,
          firstTime: snap.candles[0].time,
          lastTime: lastBarTime,
        }
      : null;

    // Live host viewport sync when in Sync View mode (follows host pan/zoom AND live replay bar)
    if (n > 0 && viewModeRef.current === "sync") {
      const vp = resolveViewport(snap);
      const vpKey = `${snap.symbol}|${snap.timeframe}|${renderedCount}|${lastBarTime}|${vp?.revision ?? 0}|${vp ? Math.round(vp.fromOffset * 10) : "x"}|${vp ? Math.round(vp.toOffset * 10) : "x"}`;
      if (lastViewportKeyRef.current !== vpKey) {
        lastViewportKeyRef.current = vpKey;
        const mapped = mapHostViewportToRemote(vp, renderedCount);
        if (mapped) {
          chart.timeScale().setVisibleLogicalRange(mapped);
        }
      }
    }

    // Update drawings primitive
    primitiveRef.current?.set({
      drawings: snap.drawings ?? [],
      selectedId: null,
      hidden: Boolean(snap.drawingsHidden),
    });
    primitiveRef.current?.repaint();

    // Update M3 Concept Engine + SMT + Reaction Notes overlay primitive (with optional local override)
    const overlay = snap.conceptOverlay ?? null;
    const overlayVisible = Boolean(
      overlay && overlay.enabled && (overlay.mode === "learn" || overlay.practiceRevealed),
    );
    const activeDensity: DensityMode = localDisplayOverride?.density ?? overlay?.density ?? "normal";
    const activeCategories: Record<ConceptCategory, boolean> = {
      ...DEFAULT_CATEGORIES,
      ...(overlay?.categories ?? {}),
      ...(localDisplayOverride?.categories ?? {}),
    };
    const activeShowReactions = localDisplayOverride?.showReactionNotes ?? overlay?.showReactionNotes ?? true;
    const filteredOverlay = overlayVisible && overlay
      ? filterConceptsForDisplay(overlay.concepts, overlay.reactions, {
          density: activeDensity,
          categories: activeCategories,
          showReactionNotes: activeShowReactions,
        })
      : { concepts: [], reactions: [] };
    conceptPrimitiveRef.current?.set({
      concepts: filteredOverlay.concepts,
      reactions: filteredOverlay.reactions,
      replayTime: snap.currentTime,
      chartTimeframe: snap.timeframe,
      enabled: overlayVisible,
      density: activeDensity,
      showReactionNotes: activeShowReactions,
      selectedConceptId,
    });

    // Memoized overlay indicators — update in place without per-tick removeSeries/addSeries teardown
    const visibleOverlays = (snap.indicators ?? []).filter((ind) => ind.visible && !CATALOG[ind.kind]?.pane);
    const activeKeys = new Set<string>();
    const indMap = indicatorMapRef.current;

    for (const ind of visibleOverlays) {
      const lines = compute(ind.kind, ind.params, snap.candles);
      const paramsSig = JSON.stringify(ind.params ?? {});
      lines.forEach((ln, lineIdx) => {
        const key = `${ind.id}:${ind.kind}:${lineIdx}`;
        activeKeys.add(key);
        const wantType: "line" | "hist" = ln.type === "hist" ? "hist" : "line";
        const color = ln.color ?? ind.color;
        const width = (ln.width ?? 1.5) as 1 | 2 | 3 | 4;

        let entry = indMap.get(key);
        const needRecreate = !entry || entry.type !== wantType;
        if (needRecreate) {
          if (entry) {
            try { chart.removeSeries(entry.series); } catch { /* ignore */ }
          }
          const created = wantType === "hist"
            ? chart.addSeries(HistogramSeries, {
                priceScaleId: "",
                priceLineVisible: false,
                lastValueVisible: false,
              })
            : chart.addSeries(LineSeries, {
                color,
                lineWidth: width,
                priceLineVisible: false,
                lastValueVisible: false,
                crosshairMarkerVisible: false,
              });
          if (wantType === "hist") {
            created.priceScale().applyOptions({ scaleMargins: { top: 0.82, bottom: 0 } });
          }
          entry = { type: wantType, color, width, paramsSig, series: created, lastTime: 0 };
          indMap.set(key, entry);
        } else if (entry && wantType === "line" && (entry.color !== color || entry.width !== width)) {
          entry.series.applyOptions({ color, lineWidth: width } as never);
          entry.color = color;
          entry.width = width;
        }

        if (!entry) return;
        const canUpdateInd =
          !needRecreate &&
          canIncremental &&
          entry.paramsSig === paramsSig &&
          entry.lastTime > 0 &&
          n > 0;

        if (canUpdateInd) {
          // Update only trailing points >= entry.lastTime via series.update()
          let startIdx = n - 1;
          while (startIdx > 0 && snap.candles[startIdx].time > entry.lastTime) startIdx--;
          let updatedAny = false;
          for (let i = startIdx; i < n; i++) {
            const v = ln.values[i];
            if (v === null || v === undefined) continue;
            const t = snap.candles[i].time;
            if (t < entry.lastTime) continue;
            if (wantType === "hist") {
              entry.series.update({ time: t as UTCTimestamp, value: v, color: ln.colors?.[i] ?? color } as never);
            } else {
              entry.series.update({ time: t as UTCTimestamp, value: v } as never);
            }
            entry.lastTime = t;
            updatedAny = true;
          }
          if (!updatedAny) {
            // Keep existing data intact when latest bar has null value
          }
        } else {
          if (wantType === "hist") {
            const pts = snap.candles
              .map((c, i) => (ln.values[i] === null ? null : { time: c.time as UTCTimestamp, value: ln.values[i] as number, color: ln.colors?.[i] ?? color }))
              .filter((x): x is { time: UTCTimestamp; value: number; color: string } => x !== null);
            entry.series.setData(pts);
            entry.lastTime = pts.length > 0 ? Number(pts[pts.length - 1].time) : 0;
          } else {
            const pts = snap.candles
              .map((c, i) => (ln.values[i] === null ? null : { time: c.time as UTCTimestamp, value: ln.values[i] as number }))
              .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);
            entry.series.setData(pts);
            entry.lastTime = pts.length > 0 ? Number(pts[pts.length - 1].time) : 0;
          }
          entry.paramsSig = paramsSig;
        }
      });
    }

    for (const [key, entry] of indMap.entries()) {
      if (!activeKeys.has(key)) {
        try { chart.removeSeries(entry.series); } catch { /* ignore */ }
        indMap.delete(key);
      }
    }

    // Update open position price lines
    for (const pl of priceLinesRef.current) {
      try { series.removePriceLine(pl); } catch { /* ignore */ }
    }
    priceLinesRef.current = [];
    for (const pos of snap.positions ?? []) {
      if (pos.symbol !== snap.symbol) continue;
      priceLinesRef.current.push(
        series.createPriceLine({
          price: pos.entryPrice,
          color: "#0A84FF",
          lineWidth: 1,
          lineStyle: LineStyle.Solid,
          axisLabelVisible: true,
          title: pos.side === "buy" ? "Long" : "Short",
        }),
      );
      if (pos.stopLoss) {
        priceLinesRef.current.push(
          series.createPriceLine({
            price: pos.stopLoss,
            color: "#FF453A",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "SL",
          }),
        );
      }
      if (pos.takeProfit) {
        priceLinesRef.current.push(
          series.createPriceLine({
            price: pos.takeProfit,
            color: "#30D158",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            axisLabelVisible: true,
            title: "TP",
          }),
        );
      }
    }

    // Update trade markers
    const markers: SeriesMarker<Time>[] = [];
    const resolveBarTime = (utc: number): number | null => {
      const idx = candleIdxAtOrBefore(snap.candles, utc);
      return idx >= 0 ? snap.candles[idx].time : null;
    };
    for (const t of snap.trades ?? []) {
      if (t.symbol !== snap.symbol) continue;
      const entryT = resolveBarTime(t.entryTime);
      if (entryT !== null) {
        markers.push({
          time: entryT as UTCTimestamp,
          position: t.side === "buy" ? "belowBar" : "aboveBar",
          color: t.side === "buy" ? "#0A84FF" : "#FF453A",
          shape: t.side === "buy" ? "arrowUp" : "arrowDown",
          text: `${t.side === "buy" ? "B" : "S"}${t.quantity}`,
        });
      }
      const exitT = t.exitTime ? resolveBarTime(t.exitTime) : null;
      if (exitT !== null) {
        markers.push({
          time: exitT as UTCTimestamp,
          position: t.side === "buy" ? "aboveBar" : "belowBar",
          color: t.netPnl >= 0 ? "#30D158" : "#FF453A",
          shape: t.side === "buy" ? "arrowDown" : "arrowUp",
          text: `${t.netPnl >= 0 ? "+" : "−"}$${Math.abs(Math.round(t.netPnl))}`,
        });
      }
    }
    markers.sort((a, b) => (a.time as number) - (b.time as number));
    if (markersRef.current) markersRef.current.setMarkers(markers);
    else if (markers.length) markersRef.current = createSeriesMarkers(series, markers);
  }, [snap, pal, cc, resolvedAppearance.gridVertical, resolvedAppearance.gridHorizontal, selectedConceptId, localDisplayOverride]);

  const conceptOverlay = snap?.conceptOverlay ?? null;
  const conceptEnabled = Boolean(conceptOverlay?.enabled);
  const isPracticeMode = Boolean(conceptEnabled && conceptOverlay?.mode === "practice");
  const hiddenForPractice = Boolean(isPracticeMode && !conceptOverlay?.practiceRevealed);
  const conceptOverlayVisible = conceptEnabled && !hiddenForPractice;

  const effectiveDensity: DensityMode = localDisplayOverride?.density ?? conceptOverlay?.density ?? "normal";
  const effectiveCategories = useMemo<Record<ConceptCategory, boolean>>(
    () => ({
      ...DEFAULT_CATEGORIES,
      ...(conceptOverlay?.categories ?? {}),
      ...(localDisplayOverride?.categories ?? {}),
    }),
    [conceptOverlay?.categories, localDisplayOverride?.categories],
  );
  const effectiveShowReactions = localDisplayOverride?.showReactionNotes ?? conceptOverlay?.showReactionNotes ?? true;
  const hasLocalOverride = Boolean(
    localDisplayOverride &&
      (localDisplayOverride.density !== undefined ||
        localDisplayOverride.showReactionNotes !== undefined ||
        (localDisplayOverride.categories && Object.keys(localDisplayOverride.categories).length > 0)),
  );

  const displayedOverlay = useMemo(() => {
    if (!conceptOverlayVisible || !conceptOverlay) return { concepts: [], reactions: [] };
    return filterConceptsForDisplay(conceptOverlay.concepts, conceptOverlay.reactions, {
      density: effectiveDensity,
      categories: effectiveCategories,
      showReactionNotes: effectiveShowReactions,
    });
  }, [conceptOverlayVisible, conceptOverlay, effectiveDensity, effectiveCategories, effectiveShowReactions]);

  const selectedConcept = useMemo(() => {
    if (!conceptOverlayVisible || !selectedConceptId) return null;
    return displayedOverlay.concepts.find((c) => c.id === selectedConceptId) ?? null;
  }, [conceptOverlayVisible, selectedConceptId, displayedOverlay.concepts]);

  const selectedConceptReactions = useMemo(() => {
    if (!selectedConcept) return [];
    return displayedOverlay.reactions.filter((r) => r.conceptId === selectedConcept.id);
  }, [selectedConcept, displayedOverlay.reactions]);

  const pastExampleCount = useMemo(() => {
    if (!selectedConcept || !snap) return 0;
    return countPastExamples(displayedOverlay.concepts, selectedConcept, snap.currentTime);
  }, [selectedConcept, displayedOverlay.concepts, snap]);

  const handleShowAnotherExample = useCallback(() => {
    if (!selectedConcept || !snap) return;
    const next = findAnotherExample(
      displayedOverlay.concepts,
      selectedConcept,
      snap.currentTime,
      new Set(seenExampleIds),
    );
    if (!next) return;
    setSelectedConceptId(next.id);
    setSeenExampleIds((prev) => (prev.includes(next.id) ? [next.id] : [...prev, next.id]));
    const idx = candleIdxAtOrBefore(snap.candles, next.startTime);
    if (idx >= 0 && chartRef.current) {
      setViewMode("free");
      chartRef.current.timeScale().setVisibleLogicalRange({ from: idx - 25, to: idx + 25 });
    }
  }, [selectedConcept, displayedOverlay.concepts, snap, seenExampleIds]);

  const smtCount = useMemo(
    () => displayedOverlay.concepts.filter((c) => c.type === "smt_divergence").length,
    [displayedOverlay.concepts],
  );

  const showSingleInstrumentSmtHint = Boolean(
    conceptOverlayVisible && effectiveCategories.smt && !conceptOverlay?.pairedSymbol,
  );

  const checklist = conceptOverlay?.checklist ?? null;
  const liveCoach = conceptOverlay?.liveCoach ?? null;
  const closedReview =
    conceptOverlay?.closedReview && conceptOverlay.closedReview.tradeId !== dismissedReviewId
      ? conceptOverlay.closedReview
      : null;

  const checklistPillText = hiddenForPractice
    ? "PRAC"
    : !checklist
      ? "9:30"
      : checklist.grade !== "NONE"
        ? checklist.grade
        : checklist.overallStatus === "no_valid_setup"
          ? "NO"
          : checklist.overallStatus === "settling"
            ? "SET"
            : checklist.overallStatus === "pre_open"
              ? "PRE"
              : "9:30";

  const checklistPillTone = hiddenForPractice
    ? "border-amber-400/35 bg-amber-500/15 text-amber-200"
    : checklist?.grade === "A++"
      ? "border-amber-400/45 bg-amber-400/20 text-amber-200"
      : checklist?.grade === "A"
        ? "border-emerald-400/40 bg-emerald-500/20 text-emerald-300"
        : checklist?.overallStatus === "no_valid_setup"
          ? "border-rose-400/35 bg-rose-500/15 text-rose-300"
          : "border-sky-400/30 bg-sky-500/15 text-sky-200";

  const lastCandle = snap?.candles.at(-1) ?? null;
  const lastPriceStr = useMemo(() => {
    if (!lastCandle) return "—";
    return lastCandle.close.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, [lastCandle]);

  const send = (control: Parameters<typeof backtestSyncTransport.sendControl>[1]) => {
    if (!token || conn === "ended") return;
    void backtestSyncTransport
      .sendControl(token, control, { clientId: clientIdRef.current || undefined, mode: syncModeRef.current })
      .then((res) => {
        if (!res.ok && res.message) flashNotice(res.message);
      });
  };

  const cycleSpeed = () => {
    const cur = snap?.speed ?? 1;
    const idx = SPEEDS.indexOf(cur);
    const next = SPEEDS[(idx + 1) % SPEEDS.length];
    send({ type: "set-speed", speed: next });
  };

  const statusColor =
    conn === "connected"
      ? "#30D158"
      : conn === "ended" || conn === "disconnected"
        ? "#FF453A"
        : "#FF9F0A";

  const statusLabel =
    conn === "connected"
      ? "Connected"
      : conn === "reconnecting"
        ? "Reconnecting…"
        : conn === "disconnected"
          ? "Disconnected"
          : conn === "ended"
            ? revokeReason === "expired"
              ? "QR expired"
              : "Disconnected"
            : "Connecting…";

  const endedMessage =
    revokeReason === "expired"
      ? "QR code expired — scan a new QR on desktop"
      : revokeReason === "ended"
        ? "Disconnected by host"
        : "Session not found — scan a new QR on desktop";

  const surfaceBg = snap ? pal.bg : "#0B0B0F";
  const pillGlass = pal.darkBg
    ? "border-white/[0.11] bg-[#141418]/84 text-white"
    : "border-black/[0.08] bg-white/88 text-[#15130f]";

  const pairedSymbols = useMemo(() => {
    const list = snap?.availablePanes?.map((p) => p.symbol).filter(Boolean) ?? [];
    return Array.from(new Set(list));
  }, [snap?.availablePanes]);

  return (
    <div
      className="relative flex h-[100dvh] w-screen flex-col overflow-hidden select-none transition-colors duration-200"
      style={{
        backgroundColor: surfaceBg,
        color: pal.darkBg ? "#ffffff" : "#15130f",
        fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'SF Pro Text', sans-serif",
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
    >
      {/* Full-bleed chart canvas (mounted only once initial snapshot arrives) */}
      {hasInitialSnap ? (
        <div ref={containerRef} className="h-full w-full" />
      ) : (
        /* Liquid Glass zero-flash skeleton while initial snapshot loads */
        <div className="flex h-full w-full flex-col items-center justify-center gap-4 px-6 text-center">
          <div className="flex items-end gap-1.5 h-24 opacity-40" aria-hidden="true">
            {[36, 52, 44, 68, 58, 76, 62, 84, 70, 64, 78, 54].map((h, i) => (
              <span
                key={i}
                className="w-1.5 rounded-full bg-white/25 animate-pulse"
                style={{ height: `${h}%`, animationDelay: `${i * 65}ms` }}
              />
            ))}
          </div>
          <div
            data-sync-status={conn}
            className="flex items-center gap-2.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-[13px] font-medium text-white/85 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.1)]"
          >
            <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: statusColor }} />
            <span>{conn === "ended" ? endedMessage : statusLabel}</span>
          </div>
        </div>
      )}

      {/* Top-left floating Liquid Glass symbol + price + connection status pill */}
      {hasInitialSnap && (
        <div
          data-sync-status={conn}
          data-sync-mode={syncMode}
          data-slow-connection={syncMode === "poll" ? "true" : "false"}
          data-sync-lag-ms={lastLagMs ?? ""}
          data-sync-payload-bytes={lastPayloadBytes}
          data-sync-seq={snap.seq ?? ""}
          data-sync-kind={lastUpdateKind}
          data-sync-view-mode={viewMode}
          data-sync-resync-count={resyncCount}
          data-sync-replay-time={snap.currentTime}
          data-sync-last-bar={lastCandle?.time ?? ""}
          data-sync-concepts-enabled={conceptEnabled ? "true" : "false"}
          data-sync-concept-count={displayedOverlay.concepts.length}
          data-sync-smt-count={smtCount}
          data-sync-reaction-count={displayedOverlay.reactions.length}
          data-sync-grade={checklist?.grade ?? "NONE"}
          data-sync-local-density={effectiveDensity}
          data-sync-local-override={hasLocalOverride ? "true" : "false"}
          data-sync-practice-hidden={hiddenForPractice ? "true" : "false"}
          className={`fixed left-3 z-20 flex max-w-[calc(100vw-138px)] items-center gap-1.5 rounded-full border px-2.5 py-1.5 backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.28)] ${pillGlass}`}
          style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        >
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${conn === "reconnecting" ? "animate-pulse" : ""}`}
            style={{ backgroundColor: statusColor }}
          />
          <span className="text-[12px] font-semibold tracking-[-0.01em] whitespace-nowrap">
            {`${snap.symbol} · ${snap.timeframe}`}
          </span>
          {lastCandle && (
            <span className="text-[12px] font-medium tabular-nums opacity-75 whitespace-nowrap">
              {lastPriceStr}
            </span>
          )}
          <span
            className="text-[11px] font-medium whitespace-nowrap"
            style={{ color: statusColor }}
          >
            {statusLabel}
          </span>
          {syncMode === "poll" && (
            <span
              data-testid="remote-slow-connection"
              className="shrink-0 rounded-full border border-[#FF9F0A]/35 bg-[#FF9F0A]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#FFD60A] whitespace-nowrap"
            >
              Slow connection
            </span>
          )}
          {pairedSymbols.length > 1 && (
            <span className="hidden sm:inline text-[11px] opacity-55 whitespace-nowrap">
              {pairedSymbols.join(" + ")}
            </span>
          )}
          {conn === "disconnected" && (
            <button
              type="button"
              onClick={() => setReconnectNonce((n) => n + 1)}
              className="ml-1 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-white/25"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Top-right one-tap Free Pan / Re-sync View toggle */}
      {hasInitialSnap && conn !== "ended" && (
        <button
          type="button"
          onClick={handleToggleViewMode}
          aria-pressed={viewMode === "free"}
          data-testid="remote-view-toggle"
          className={`fixed right-3 z-20 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.28)] transition active:scale-[0.95] ${
            viewMode === "free"
              ? "border-[#FACC15]/45 bg-[#FACC15]/20 text-[#FDE047]"
              : pillGlass
          }`}
          style={{ top: "calc(env(safe-area-inset-top) + 12px)" }}
        >
          <span
            className="h-1.5 w-1.5 rounded-full shrink-0"
            style={{ backgroundColor: viewMode === "free" ? "#FACC15" : "#30D158" }}
          />
          <span>{viewMode === "free" ? "Re-sync View" : "Free Pan"}</span>
        </button>
      )}

      {/* Command feedback toast (e.g. rate limited or offline) */}
      {cmdNotice && (
        <div
          role="status"
          className="fixed left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#FF9F0A]/30 bg-[#141418]/92 px-3.5 py-1.5 text-[12px] font-medium text-[#FFD60A] backdrop-blur-xl shadow-[0_12px_28px_rgba(0,0,0,0.5)]"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 74px)" }}
        >
          {cmdNotice}
        </div>
      )}

      {/* Single-instrument SMT hint (matches host behavior when no paired symbol is loaded) */}
      {showSingleInstrumentSmtHint && conn !== "ended" && (
        <div
          data-testid="remote-smt-hint"
          className={`fixed left-3 z-20 rounded-full border px-2.5 py-1 text-[10.5px] font-medium backdrop-blur-xl ${pillGlass}`}
          style={{ top: "calc(env(safe-area-inset-top) + 48px)" }}
        >
          Load a second instrument to see SMT
        </div>
      )}

      {/* Practice Mode floating Reveal & Compare / Hide Concepts pill */}
      {isPracticeMode && conn !== "ended" && !selectedConcept && !checklistDrawerOpen && !layersDrawerOpen && (
        <button
          type="button"
          onClick={() => send({ type: "set-practice-reveal", revealed: !conceptOverlay?.practiceRevealed })}
          data-testid="remote-practice-reveal"
          className={`fixed right-3 z-20 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.32)] transition active:scale-[0.95] ${
            hiddenForPractice
              ? "border-amber-400/50 bg-amber-500/25 text-amber-100"
              : "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
          }`}
          style={{ top: "calc(env(safe-area-inset-top) + 48px)" }}
        >
          <span>{hiddenForPractice ? "Reveal & Compare" : "Hide Concepts"}</span>
        </button>
      )}

      {/* Touch-friendly Click-to-Learn bottom sheet */}
      {selectedConcept && conn !== "ended" && (
        <div
          className="pointer-events-none fixed inset-x-3 z-40"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 74px)" }}
        >
          <div className="pointer-events-auto relative">
            <ConceptLearnPopover
              concept={selectedConcept}
              reactions={selectedConceptReactions}
              pastExampleCount={pastExampleCount}
              onShowAnotherExample={handleShowAnotherExample}
              onClose={() => setSelectedConceptId(null)}
              presentation="sheet"
            />
          </div>
        </div>
      )}

      {/* M3 Local Density & Layers Override Sheet (strictly local to remote; never mutates host) */}
      {conceptEnabled && layersDrawerOpen && conn !== "ended" && (
        <section
          aria-label="Local Concept Display Settings"
          data-testid="remote-layers-drawer"
          className="fixed inset-x-3 z-30 max-h-[54dvh] overflow-y-auto rounded-2xl border border-white/[0.13] bg-[#0d111a]/95 p-3.5 text-slate-100 shadow-[0_20px_56px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div>
              <div className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-semibold tracking-tight text-white">Remote Display</span>
                {hasLocalOverride && (
                  <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-200">
                    LOCAL
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[10.5px] text-slate-400">
                Local to this device — host chart stays unchanged.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              {hasLocalOverride && (
                <button
                  type="button"
                  onClick={() => setLocalDisplayOverride(null)}
                  data-testid="remote-layers-reset"
                  className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10.5px] font-semibold text-slate-200 hover:bg-white/12"
                >
                  Match Host
                </button>
              )}
              <button
                type="button"
                onClick={() => setLayersDrawerOpen(false)}
                aria-label="Close Remote Display Settings"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[12px] text-slate-400 hover:bg-white/10 hover:text-white"
              >
                ✕
              </button>
            </div>
          </div>

          <div className="mt-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Density</div>
            <div className="mt-1.5 grid grid-cols-3 gap-1.5">
              {DENSITY_OPTIONS.map((opt) => {
                const active = effectiveDensity === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`remote-density-${opt.id}`}
                    onClick={() =>
                      setLocalDisplayOverride((prev) => ({
                        ...prev,
                        density: opt.id,
                      }))
                    }
                    className={`h-9 rounded-xl border text-[11.5px] font-semibold transition active:scale-[0.97] ${
                      active
                        ? "border-sky-400/55 bg-sky-500/20 text-sky-100"
                        : "border-white/10 bg-white/[0.03] text-slate-300 hover:bg-white/[0.07]"
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Layers</div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              {LAYER_TOGGLES.map((layer) => {
                const on = effectiveCategories[layer.id];
                return (
                  <button
                    key={layer.id}
                    type="button"
                    data-testid={`remote-layer-${layer.id}`}
                    aria-pressed={on}
                    onClick={() =>
                      setLocalDisplayOverride((prev) => ({
                        ...prev,
                        categories: {
                          ...(prev?.categories ?? {}),
                          [layer.id]: !on,
                        },
                      }))
                    }
                    className={`flex h-9 items-center justify-between rounded-xl border px-2.5 text-[11.5px] font-medium transition active:scale-[0.97] ${
                      on
                        ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
                        : "border-white/10 bg-white/[0.03] text-slate-400"
                    }`}
                  >
                    <span>{layer.label}</span>
                    <span className="text-[10px] font-semibold">{on ? "ON" : "OFF"}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-2.5">
            <button
              type="button"
              data-testid="remote-layer-reactions"
              aria-pressed={effectiveShowReactions}
              onClick={() =>
                setLocalDisplayOverride((prev) => ({
                  ...prev,
                  showReactionNotes: !effectiveShowReactions,
                }))
              }
              className={`flex h-9 w-full items-center justify-between rounded-xl border px-3 text-[11.5px] font-medium transition active:scale-[0.97] ${
                effectiveShowReactions
                  ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
                  : "border-white/10 bg-white/[0.03] text-slate-400"
              }`}
            >
              <span>Reaction Notes</span>
              <span className="text-[10px] font-semibold">{effectiveShowReactions ? "ON" : "OFF"}</span>
            </button>
          </div>
        </section>
      )}

      {/* M3 Guided NY 9:30 Open Checklist + Trade Coach Drawer */}
      {conceptEnabled && checklistDrawerOpen && conn !== "ended" && (
        <section
          aria-label="NY 9:30 Checklist and Trade Coach"
          data-testid="remote-checklist-drawer"
          className="fixed inset-x-3 z-30 max-h-[56dvh] overflow-y-auto rounded-2xl border border-white/[0.13] bg-[#0d111a]/95 p-3.5 text-slate-100 shadow-[0_20px_56px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 76px)" }}
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="text-[12.5px] font-semibold tracking-tight text-white">
                  NY 9:30 Checklist
                </span>
                <span className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide ${checklistPillTone}`}>
                  {hiddenForPractice
                    ? "PRACTICE"
                    : checklist?.grade !== "NONE" && checklist
                      ? checklist.grade
                      : checklist?.overallStatus === "no_valid_setup"
                        ? "NO SETUP"
                        : checklist?.overallStatus === "settling"
                          ? "SETTLE"
                          : checklist?.overallStatus === "pre_open"
                            ? "PRE-OPEN"
                            : "SCAN"}
                </span>
              </div>
              <p className="mt-0.5 truncate text-[10.5px] text-slate-400">
                {snap?.symbol}
                {conceptOverlay?.pairedSymbol ? ` ↔ ${conceptOverlay.pairedSymbol}` : " · Single instrument"}
                {conceptOverlay?.density ? ` · ${conceptOverlay.density}` : ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setChecklistDrawerOpen(false)}
              aria-label="Close NY 9:30 Checklist"
              className="flex h-7 w-7 items-center justify-center rounded-full text-[12px] text-slate-400 hover:bg-white/10 hover:text-white"
            >
              ✕
            </button>
          </div>

          {hiddenForPractice ? (
            <div className="mt-2.5 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11.5px] leading-snug text-amber-200">
              <p>Practice Mode active — read the chart first, then reveal to compare against the teaching layer.</p>
              <button
                type="button"
                onClick={() => send({ type: "set-practice-reveal", revealed: true })}
                data-testid="remote-drawer-reveal"
                className="mt-2.5 flex h-9 w-full items-center justify-center rounded-xl border border-amber-400/50 bg-amber-400/20 text-[12px] font-semibold text-amber-100 transition active:scale-[0.98]"
              >
                Reveal &amp; Compare
              </button>
            </div>
          ) : checklist ? (
            <>
              <div className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
                <div className="text-[11.5px] font-semibold text-white">{checklist.headline}</div>
                {checklist.noSetupReason && (
                  <p className="mt-1 text-[10.5px] leading-snug text-rose-300/90">
                    {checklist.noSetupReason}
                  </p>
                )}
                {checklist.htfConflictSummary && (
                  <div className="mt-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] leading-snug text-amber-200">
                    <b>HTF SMT Conflict:</b> {checklist.htfConflictSummary}
                  </div>
                )}
              </div>

              {liveCoach && (
                <div className="mt-2.5 rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-sky-200">
                      Live Coach · {liveCoach.symbol} {liveCoach.side.toUpperCase()}
                    </span>
                    {liveCoach.liveR !== null && (
                      <span
                        className={`font-mono text-[10.5px] font-semibold ${
                          liveCoach.liveR >= 0 ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {liveCoach.liveR >= 0 ? "+" : ""}
                        {liveCoach.liveR.toFixed(2)}R
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[10.5px] text-slate-200">{liveCoach.stopNote}</p>
                  <div className="mt-1.5 flex flex-wrap gap-2 font-mono text-[10px] text-slate-300">
                    <span>SL: {liveCoach.actualStop !== null ? liveCoach.actualStop.toFixed(2) : "None"}</span>
                    {liveCoach.plannedRR !== null && <span>Plan R:R: {liveCoach.plannedRR.toFixed(1)}R</span>}
                  </div>
                  {liveCoach.partials.length > 0 && (
                    <div className="mt-1.5 space-y-0.5 border-t border-white/10 pt-1.5 text-[10px]">
                      {liveCoach.partials.map((p) => (
                        <div key={p.conceptId} className="flex items-center justify-between text-slate-200">
                          <span className={p.reached ? "text-emerald-300 line-through" : ""}>
                            {p.reached ? "✓ " : "○ "}
                            {p.label}
                          </span>
                          <span className="font-mono text-slate-300">
                            {p.price.toFixed(2)} ({p.rr.toFixed(1)}R)
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {closedReview && (
                <div className="mt-2.5 rounded-xl border border-violet-400/30 bg-violet-500/10 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-violet-200">
                      Trade Review · {closedReview.planFollowed}
                    </span>
                    <button
                      type="button"
                      onClick={() => setDismissedReviewId(closedReview.tradeId)}
                      className="text-[10px] text-slate-400 hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                  <p className="mt-1 text-[10.5px] font-medium text-white">{closedReview.summary}</p>
                  <ul className="mt-1.5 space-y-0.5 text-[10px] text-slate-300">
                    <li>· <b>Entry:</b> {closedReview.entryVerdict}</li>
                    <li>· <b>Stop:</b> {closedReview.stopVerdict}</li>
                    <li>· <b>Partials:</b> {closedReview.partialsVerdict}</li>
                    {closedReview.rrAchieved !== null && (
                      <li>
                        · <b>R:R:</b> {closedReview.rrAchieved >= 0 ? "+" : ""}
                        {closedReview.rrAchieved.toFixed(2)}R
                      </li>
                    )}
                  </ul>
                </div>
              )}

              <ol className="mt-2.5 space-y-1.5">
                {checklist.steps.map((st) => {
                  const badge = checklistStatusBadge(st.status);
                  return (
                    <li
                      key={st.number}
                      className="rounded-xl border border-white/8 bg-white/[0.025] px-2.5 py-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-200">
                          {st.number}. {st.title}
                        </span>
                        <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                      <p className="mt-1 text-[10.5px] leading-snug text-slate-300">{st.reason}</p>
                    </li>
                  );
                })}
              </ol>
            </>
          ) : null}
        </section>
      )}

      {/* Bottom floating Liquid Glass replay dock */}
      {conn !== "ended" && snap && (
        <div
          className="fixed left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/[0.12] bg-[#141418]/84 p-1.5 backdrop-blur-2xl shadow-[0_16px_40px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.12)]"
          style={{ bottom: "calc(env(safe-area-inset-bottom) + 14px)" }}
        >
          <button
            type="button"
            onClick={() => send({ type: "step-back" })}
            aria-label="Step back"
            className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition hover:bg-white/[0.08] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M10.5 3.5L6 8L10.5 12.5M4.5 3.5V12.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <button
            type="button"
            onClick={() => send({ type: "toggle-play" })}
            aria-label={snap.playing ? "Pause" : "Play"}
            className="flex h-11 w-11 items-center justify-center rounded-full text-[#0B0B0F] transition active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            style={{
              background: snap.playing
                ? "linear-gradient(180deg, #34D399, #10B981)"
                : "linear-gradient(180deg, #FACC15, #EAB308)",
              boxShadow: snap.playing
                ? "0 4px 16px rgba(16,185,129,0.4)"
                : "0 4px 16px rgba(234,179,8,0.4)",
            }}
          >
            {snap.playing ? (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <rect x="3.5" y="3" width="3.2" height="10" rx="1" />
                <rect x="9.3" y="3" width="3.2" height="10" rx="1" />
              </svg>
            ) : (
              <svg width="15" height="15" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M4.5 3.2C4.5 2.66 5.09 2.32 5.56 2.6L13.1 7.15C13.55 7.42 13.55 8.08 13.1 8.35L5.56 12.9C5.09 13.18 4.5 12.84 4.5 12.3V3.2Z" />
              </svg>
            )}
          </button>

          <button
            type="button"
            onClick={() => send({ type: "step-fwd" })}
            aria-label="Step forward"
            className="flex h-11 w-11 items-center justify-center rounded-full text-white/85 transition hover:bg-white/[0.08] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
              <path d="M5.5 3.5L10 8L5.5 12.5M11.5 3.5V12.5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>

          <div className="mx-0.5 h-5 w-px bg-white/[0.10]" />

          <button
            type="button"
            onClick={cycleSpeed}
            aria-label="Change replay speed"
            className="flex h-11 min-w-[46px] items-center justify-center rounded-full px-2.5 text-[13px] font-semibold tabular-nums text-white/90 transition hover:bg-white/[0.08] active:scale-[0.94] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#EAB308]"
          >
            {snap.speed}×
          </button>

          {conceptEnabled && (
            <>
              <div className="mx-0.5 h-5 w-px bg-white/[0.10]" />
              <button
                type="button"
                onClick={() => {
                  setChecklistDrawerOpen((o) => !o);
                  setLayersDrawerOpen(false);
                  setSelectedConceptId(null);
                }}
                aria-expanded={checklistDrawerOpen}
                aria-label="Toggle NY 9:30 Checklist and Trade Coach"
                data-testid="remote-checklist-toggle"
                className={`relative flex h-11 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-semibold tracking-wide transition active:scale-[0.94] ${
                  checklistDrawerOpen
                    ? "border-amber-400/55 bg-amber-400/25 text-amber-200"
                    : checklistPillTone
                }`}
              >
                <span>{checklistPillText}</span>
                {(liveCoach || closedReview) && (
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      liveCoach ? "bg-sky-400" : "bg-violet-400"
                    }`}
                  />
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setLayersDrawerOpen((o) => !o);
                  setChecklistDrawerOpen(false);
                  setSelectedConceptId(null);
                }}
                aria-expanded={layersDrawerOpen}
                aria-label="Toggle local concept density and layers"
                data-testid="remote-layers-toggle"
                className={`relative flex h-11 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-semibold transition active:scale-[0.94] ${
                  layersDrawerOpen || hasLocalOverride
                    ? "border-sky-400/55 bg-sky-500/20 text-sky-100"
                    : "border-white/[0.12] bg-white/[0.04] text-white/85"
                }`}
              >
                <span>Layers</span>
                {hasLocalOverride && <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />}
              </button>
            </>
          )}
        </div>
      )}

      {/* Session ended overlay when chart was already mounted */}
      {hasInitialSnap && conn === "ended" && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#0B0B0F]/72 px-6 backdrop-blur-md">
          <div className="flex max-w-[320px] flex-col items-center gap-2 rounded-2xl border border-white/[0.12] bg-[#141418]/94 px-5 py-4 text-center text-white shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
            <div className="flex items-center gap-2 text-[14px] font-semibold">
              <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: statusColor }} />
              <span>{revokeReason === "expired" ? "QR Code Expired" : "Session Disconnected"}</span>
            </div>
            <p className="text-[12px] text-white/65">{endedMessage}</p>
          </div>
        </div>
      )}
    </div>
  );
}

export default function BacktestRemotePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[100dvh] w-screen items-center justify-center bg-[#0B0B0F] text-[13px] text-white/70">
          Syncing chart…
        </div>
      }
    >
      <RemoteChartInner />
    </Suspense>
  );
}
