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
import {
  DEFAULT_APPEARANCE,
  candleColorsFor,
  paletteFor,
} from "@/lib/backtesting/appearance";
import type { ChartType } from "@/lib/backtesting/types";
import type { CandleData } from "@/lib/backtesting/data/types";

const SPEEDS: number[] = [1, 2, 5, 10, 20];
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
  const [lastUpdateKind, setLastUpdateKind] = useState<"full" | "delta">("full");
  const [resyncCount, setResyncCount] = useState(0);
  const [viewMode, setViewMode] = useState<"sync" | "free">("sync");
  const [cmdNotice, setCmdNotice] = useState<string | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);
  const syncModeRef = useRef<SyncTransportMode>("sse");
  syncModeRef.current = syncMode;

  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<SeriesType> | null>(null);
  const seriesTypeRef = useRef<ChartType | null>(null);
  const primitiveRef = useRef<DrawingsPrimitive | null>(null);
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

    // Detect manual user pan/zoom gestures on the remote canvas and auto-switch to Free Pan
    let dragging = false;
    let startX = 0;
    let startY = 0;
    const enterFreePan = () => {
      if (viewModeRef.current === "sync") setViewMode("free");
    };
    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!dragging) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        enterFreePan();
      }
    };
    const onPointerEnd = () => { dragging = false; };
    const onWheel = () => { enterFreePan(); };

    el.addEventListener("pointerdown", onPointerDown, { passive: true });
    el.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerEnd, { passive: true });
    window.addEventListener("pointercancel", onPointerEnd, { passive: true });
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
      window.removeEventListener("pointerup", onPointerEnd);
      window.removeEventListener("pointercancel", onPointerEnd);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
      seriesTypeRef.current = null;
      primitiveRef.current = null;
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

      seriesRef.current = series;
      seriesTypeRef.current = snap.chartType;
      primitiveRef.current = primitive;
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
  }, [snap, pal, cc, resolvedAppearance.gridVertical, resolvedAppearance.gridHorizontal]);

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
          data-sync-seq={snap.seq ?? ""}
          data-sync-kind={lastUpdateKind}
          data-sync-view-mode={viewMode}
          data-sync-resync-count={resyncCount}
          data-sync-replay-time={snap.currentTime}
          data-sync-last-bar={lastCandle?.time ?? ""}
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
