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
  createSyncCommandId,
  getOrCreateSyncClientId,
  type BacktestSyncSnapshot,
  type ConceptJumpFilter,
  type RemoteConnectionState,
  type RemoteOrderAction,
  type RemoteOrderRequest,
  type RemoteOrderResult,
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
import SmtFeedbackControls, { type SmtFeedbackSubmitPayload } from "@/components/backtesting/concept-engine/smt-feedback-controls";
import SmtFeedbackStrip from "@/components/backtesting/concept-engine/smt-feedback-strip";
import RemoteOrderSheet from "@/components/backtesting/remote-order-sheet";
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
import type { ChartType, Timeframe } from "@/lib/backtesting/types";
import type { CandleData } from "@/lib/backtesting/data/types";

const SPEEDS: number[] = [1, 2, 5, 10, 20];
const TIMEFRAMES: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1D"];
const DENSITY_OPTIONS: { id: DensityMode; label: string }[] = [
  { id: "minimal", label: "Minimal" },
  { id: "normal", label: "Normal" },
  { id: "full", label: "Full" },
];
const JUMP_FILTERS: { id: ConceptJumpFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "reaction", label: "Reactions" },
  { id: "fvg", label: "FVGs" },
  { id: "smt", label: "SMT" },
  { id: "session", label: "Sessions" },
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
const QUICK_NY_TIMES = ["09:30", "09:35", "10:00", "11:00", "13:30"];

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

/** Resolve an HH:MM America/New_York time on the same NY day as `anchorUtcSec`. */
function nyHHMMToUtcSec(hhmm: string, anchorUtcSec: number): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const targetH = Number(m[1]);
  const targetM = Number(m[2]);
  if (targetH < 0 || targetH > 23 || targetM < 0 || targetM > 59) return null;
  const parts = fmtTick.time.format(new Date(anchorUtcSec * 1000)).split(":");
  const curH = Number(parts[0]) % 24;
  const curM = Number(parts[1]);
  const deltaMin = (targetH * 60 + targetM) - (curH * 60 + curM);
  const baseMin = Math.floor(anchorUtcSec / 60) * 60;
  return baseMin + deltaMin * 60;
}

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

function ResolveRemoteIcon({
  name,
  size = 20,
}: {
  name: "skipBack" | "prevBar" | "play" | "pause" | "nextBar" | "skipFwd" | "more" | "hand" | "lock";
  size?: number;
}) {
  const common = {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.5,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };
  switch (name) {
    case "skipBack":
      return (
        <svg {...common}>
          <path d="M5.5 5.5v13" />
          <path d="M12.5 7l-5 5 5 5" />
          <path d="M18 7l-5 5 5 5" />
        </svg>
      );
    case "prevBar":
      return (
        <svg {...common}>
          <path d="M7.5 6v12" />
          <path d="M16 6.5L10.5 12l5.5 5.5" />
        </svg>
      );
    case "play":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <path d="M8.5 5.8v12.4a.8.8 0 0 0 1.24.67l9.5-6.2a.8.8 0 0 0 0-1.34l-9.5-6.2a.8.8 0 0 0-1.24.67Z" />
        </svg>
      );
    case "pause":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <rect x="7" y="5.5" width="3.5" height="13" rx="1.2" />
          <rect x="13.5" y="5.5" width="3.5" height="13" rx="1.2" />
        </svg>
      );
    case "nextBar":
      return (
        <svg {...common}>
          <path d="M8 6.5L13.5 12 8 17.5" />
          <path d="M16.5 6v12" />
        </svg>
      );
    case "skipFwd":
      return (
        <svg {...common}>
          <path d="M6 7l5 5-5 5" />
          <path d="M11.5 7l5 5-5 5" />
          <path d="M18.5 5.5v13" />
        </svg>
      );
    case "more":
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
          <circle cx="6" cy="12" r="1.45" />
          <circle cx="12" cy="12" r="1.45" />
          <circle cx="18" cy="12" r="1.45" />
        </svg>
      );
    case "hand":
      return (
        <svg {...common}>
          <path d="M18 11.5V6.8a1.3 1.3 0 0 0-2.6 0v4.2" />
          <path d="M15.4 10.5V5.3a1.3 1.3 0 0 0-2.6 0v5.2" />
          <path d="M12.8 10.5V5.8a1.3 1.3 0 0 0-2.6 0v6.4" />
          <path d="M10.2 12.2l-1.9-1.9a1.35 1.35 0 0 0-1.9 1.9l3.1 3.7A5.8 5.8 0 0 0 14 18.5h1.2a4.3 4.3 0 0 0 4.3-4.3v-2.7a1.5 1.5 0 0 0-1.5-1.5" />
        </svg>
      );
    case "lock":
      return (
        <svg {...common}>
          <rect x="5.5" y="10.5" width="13" height="9" rx="2.2" />
          <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
        </svg>
      );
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

  // M3 + M4 Drawers & Concept Interaction
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [seenExampleIds, setSeenExampleIds] = useState<string[]>([]);
  const [checklistDrawerOpen, setChecklistDrawerOpen] = useState(false);
  const [controlsDrawerOpen, setControlsDrawerOpen] = useState(false);
  const [jumpFilter, setJumpFilter] = useState<ConceptJumpFilter>("all");
  const [jumpTimeInput, setJumpTimeInput] = useState("09:30");
  const [dismissedReviewId, setDismissedReviewId] = useState<string | null>(null);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [readOnlyTooltipOpen, setReadOnlyTooltipOpen] = useState(false);
  const [dockAutoHidden, setDockAutoHidden] = useState(false);
  const [dockTooltip, setDockTooltip] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const panActiveRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number } | null>(null);
  const dockTouchedRef = useRef(false);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // M4 Safe Order Execution state
  const [orderSheetAction, setOrderSheetAction] = useState<RemoteOrderAction | null>(null);
  const [pendingOrder, setPendingOrder] = useState<{
    commandId: string;
    action: RemoteOrderAction;
    sentAt: number;
  } | null>(null);
  const [orderBanner, setOrderBanner] = useState<RemoteOrderResult | null>(null);
  const [lastOrderRttMs, setLastOrderRttMs] = useState<number | null>(null);

  const syncModeRef = useRef<SyncTransportMode>("sse");
  syncModeRef.current = syncMode;
  const pendingOrderRef = useRef(pendingOrder);
  pendingOrderRef.current = pendingOrder;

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
  const orderBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const showOrderOutcome = useCallback((res: RemoteOrderResult) => {
    setOrderBanner(res);
    if (orderBannerTimerRef.current) clearTimeout(orderBannerTimerRef.current);
    orderBannerTimerRef.current = setTimeout(() => setOrderBanner(null), 5500);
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

  // Abort any in-flight order sheet immediately if session ends / revokes / expires
  useEffect(() => {
    if (conn === "ended") {
      setOrderSheetAction(null);
      setPendingOrder(null);
      setControlsDrawerOpen(false);
      setChecklistDrawerOpen(false);
    }
  }, [conn]);

  // Notify host whenever the remote order confirm sheet opens or closes so host
  // can auto-pause replay while confirming and resume cleanly on cancel/unmount.
  const confirmSheetNotifiedRef = useRef(false);
  useEffect(() => {
    const isOpen = orderSheetAction !== null && conn === "connected" && Boolean(token);
    if (isOpen && !confirmSheetNotifiedRef.current) {
      confirmSheetNotifiedRef.current = true;
      void backtestSyncTransport.sendControl(
        token,
        { type: "order-confirm-state", active: true },
        { clientId: clientIdRef.current || undefined, mode: syncModeRef.current },
      );
    } else if (!isOpen && confirmSheetNotifiedRef.current) {
      confirmSheetNotifiedRef.current = false;
      if (token && conn !== "ended") {
        void backtestSyncTransport.sendControl(
          token,
          { type: "order-confirm-state", active: false },
          { clientId: clientIdRef.current || undefined, mode: syncModeRef.current },
        );
      }
    }
  }, [orderSheetAction, conn, token]);

  useEffect(() => {
    return () => {
      if (confirmSheetNotifiedRef.current && token) {
        confirmSheetNotifiedRef.current = false;
        void backtestSyncTransport.sendControl(
          token,
          { type: "order-confirm-state", active: false },
          { clientId: clientIdRef.current || undefined, mode: syncModeRef.current },
        );
      }
    };
  }, [token]);

  // Resolve in-flight order when host publishes outcome on snapshot
  useEffect(() => {
    const pending = pendingOrderRef.current;
    if (!pending || !snap?.recentOrderResults?.length) return;
    const match = snap.recentOrderResults.find((r) => r.commandId === pending.commandId);
    if (!match) return;
    setLastOrderRttMs(Math.max(0, Date.now() - pending.sentAt));
    setPendingOrder(null);
    setOrderSheetAction(null);
    showOrderOutcome(match);
  }, [snap?.recentOrderResults, showOrderOutcome]);

  // Timeout guard if a pending order never hears back (e.g. network dropped mid-flight)
  useEffect(() => {
    if (!pendingOrder) return;
    const timer = setTimeout(() => {
      setPendingOrder(null);
      setOrderSheetAction(null);
      showOrderOutcome({
        commandId: pendingOrder.commandId,
        clientId: clientIdRef.current,
        action: pendingOrder.action,
        symbol: stateRef.current?.symbol ?? "",
        status: "rejected",
        message: "Rejected: connection timed out — check host before retrying",
        handledAt: Date.now(),
      });
    }, 8_000);
    return () => clearTimeout(timer);
  }, [pendingOrder, showOrderOutcome]);

  // Fetch initial snapshot first so we learn the server transport mode ("sse" vs "poll")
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
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (mq) {
      setReducedMotion(mq.matches);
      const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
      mq.addEventListener?.("change", onChange);
      return () => mq.removeEventListener?.("change", onChange);
    }
    return undefined;
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (orderBannerTimerRef.current) clearTimeout(orderBannerTimerRef.current);
      if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (dockTooltipTimerRef.current) clearTimeout(dockTooltipTimerRef.current);
    };
  }, []);

  const wakeDock = useCallback(() => {
    if (autoHideTimerRef.current) {
      clearTimeout(autoHideTimerRef.current);
      autoHideTimerRef.current = null;
    }
    setDockAutoHidden(false);
  }, []);

  const scheduleDockHideAfterPan = useCallback(() => {
    if (controlsDrawerOpen || checklistDrawerOpen || orderSheetAction !== null || dockTouchedRef.current) {
      return;
    }
    if (autoHideTimerRef.current) clearTimeout(autoHideTimerRef.current);
    autoHideTimerRef.current = setTimeout(() => {
      autoHideTimerRef.current = null;
      if (!dockTouchedRef.current && !controlsDrawerOpen && !checklistDrawerOpen && orderSheetAction === null) {
        setDockAutoHidden(true);
      }
    }, 3000);
  }, [controlsDrawerOpen, checklistDrawerOpen, orderSheetAction]);

  useEffect(() => {
    if (controlsDrawerOpen || checklistDrawerOpen || orderSheetAction !== null) {
      wakeDock();
    }
  }, [controlsDrawerOpen, checklistDrawerOpen, orderSheetAction, wakeDock]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setStatusPopoverOpen(false);
      setReadOnlyTooltipOpen(false);
      setDockTooltip(null);
      setControlsDrawerOpen(false);
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, []);

  const hasInitialSnap = snap !== null;

  useEffect(() => {
    if (!hasInitialSnap || !chartRef.current) return;
    chartRef.current.applyOptions({
      rightPriceScale: {
        scaleMargins: {
          top: 0.14,
          bottom: dockAutoHidden || conn === "ended" ? 0.1 : 0.22,
        },
      },
    });
  }, [dockAutoHidden, hasInitialSnap, conn]);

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
      rightPriceScale: { borderColor: initPal.border, scaleMargins: { top: 0.14, bottom: 0.1 }, minimumWidth: 68 },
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
        setControlsDrawerOpen(false);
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

  // Sync merged snapshot into lightweight-charts
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !snap) return;

    candlesRef.current = snap.candles;
    barSecRef.current = timeframeSeconds(snap.timeframe);
    tickRef.current = snap.tickSize || 0.25;
    pointValueRef.current = snap.pointValue || 20;

    const contextKey = `${snap.symbol}|${snap.timeframe}|${snap.chartType}`;
    if (lastContextKeyRef.current && lastContextKeyRef.current !== contextKey) {
      lastViewportKeyRef.current = "";
      if (viewModeRef.current !== "sync") setViewMode("sync");
    }
    lastContextKeyRef.current = contextKey;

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

    primitiveRef.current?.set({
      drawings: snap.drawings ?? [],
      selectedId: null,
      hidden: Boolean(snap.drawingsHidden),
    });
    primitiveRef.current?.repaint();

    // M3 Concept Engine overlay
    const overlay = snap.conceptOverlay ?? null;
    const overlayVisible = Boolean(
      overlay && overlay.enabled && (overlay.mode === "learn" || overlay.practiceRevealed),
    );
    const activeDensity: DensityMode = overlay?.density ?? "normal";
    const activeCategories: Record<ConceptCategory, boolean> = {
      ...DEFAULT_CATEGORIES,
      ...(overlay?.categories ?? {}),
    };
    const activeShowReactions = overlay?.showReactionNotes ?? true;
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
      smtFeedbackProfile: overlayVisible ? (overlay?.smtFeedbackProfile ?? null) : null,
    });

    // Memoized overlay indicators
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
          let startIdx = n - 1;
          while (startIdx > 0 && snap.candles[startIdx].time > entry.lastTime) startIdx--;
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

    // Open position price lines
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
          title: pos.side === "buy" ? `Long ${pos.quantity}` : `Short ${pos.quantity}`,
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

    // Trade markers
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
  }, [snap, pal, cc, resolvedAppearance.gridVertical, resolvedAppearance.gridHorizontal, selectedConceptId]);

  const conceptOverlay = snap?.conceptOverlay ?? null;
  const conceptEnabled = Boolean(conceptOverlay?.enabled);
  const isPracticeMode = Boolean(conceptEnabled && conceptOverlay?.mode === "practice");
  const hiddenForPractice = Boolean(isPracticeMode && !conceptOverlay?.practiceRevealed);
  const conceptOverlayVisible = conceptEnabled && !hiddenForPractice;
  const smtFeedbackProfile = conceptOverlayVisible ? (conceptOverlay?.smtFeedbackProfile ?? null) : null;

  const effectiveDensity: DensityMode = conceptOverlay?.density ?? "normal";
  const effectiveCategories = useMemo<Record<ConceptCategory, boolean>>(
    () => ({
      ...DEFAULT_CATEGORIES,
      ...(conceptOverlay?.categories ?? {}),
    }),
    [conceptOverlay?.categories],
  );
  const effectiveShowReactions = conceptOverlay?.showReactionNotes ?? true;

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

  // Open position summary on the currently synced symbol
  const symPositions = useMemo(
    () => (snap?.positions ?? []).filter((p) => p.symbol === snap?.symbol),
    [snap?.positions, snap?.symbol],
  );
  const openPositionQty = useMemo(
    () => symPositions.reduce((s, p) => s + p.quantity, 0),
    [symPositions],
  );
  const openPositionSide = symPositions[0]?.side ?? null;
  const openPositionPnl = useMemo(
    () => symPositions.reduce((s, p) => s + p.unrealizedPnl, 0),
    [symPositions],
  );
  const openPositionAvgEntry = useMemo(() => {
    if (openPositionQty <= 0) return null;
    const weighted = symPositions.reduce((s, p) => s + p.entryPrice * p.quantity, 0);
    return weighted / openPositionQty;
  }, [symPositions, openPositionQty]);

  const lastCandle = snap?.candles.at(-1) ?? null;
  const lastPriceStr = useMemo(() => {
    if (!lastCandle) return "—";
    return lastCandle.close.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }, [lastCandle]);

  const send = useCallback(
    (control: Parameters<typeof backtestSyncTransport.sendControl>[1]) => {
      if (!token || conn === "ended") return;
      void backtestSyncTransport
        .sendControl(token, control, { clientId: clientIdRef.current || undefined, mode: syncModeRef.current })
        .then((res) => {
          if (!res.ok && res.message) flashNotice(res.message);
        });
    },
    [token, conn, flashNotice],
  );

  const handleRemoteSmtFeedback = useCallback(
    (payload: SmtFeedbackSubmitPayload) => {
      send({
        type: "smt-feedback",
        sentiment: payload.sentiment,
        conceptId: payload.conceptId,
        timeframe: payload.timeframe,
        pairKey: payload.pairKey,
        replayTime: payload.replayTime,
        source: payload.source,
        reasons: payload.reasons,
        recencyScore: payload.recencyScore,
        proximityScore: payload.proximityScore,
      });
    },
    [send],
  );

  const handleRemoteSmtReset = useCallback(() => {
    send({ type: "smt-feedback-reset" });
  }, [send]);

  const handleConfirmOrder = useCallback(
    (order: RemoteOrderRequest) => {
      if (!token || conn === "ended" || pendingOrderRef.current) return;
      const commandId = createSyncCommandId();
      const sentAt = Date.now();
      setPendingOrder({ commandId, action: order.action, sentAt });
      void backtestSyncTransport
        .sendControl(
          token,
          { type: "place-order", order },
          { clientId: clientIdRef.current || undefined, commandId, mode: syncModeRef.current },
        )
        .then((res) => {
          if (!res.ok) {
            setPendingOrder(null);
            setOrderSheetAction(null);
            showOrderOutcome({
              commandId,
              clientId: clientIdRef.current,
              action: order.action,
              symbol: order.symbol,
              status: "rejected",
              message: res.message?.startsWith("Rejected:")
                ? res.message
                : `Rejected: ${res.message ?? "could not send order"}`,
              handledAt: Date.now(),
            });
          }
        });
    },
    [token, conn, showOrderOutcome],
  );

  const handleJumpToTimeStr = useCallback(
    (hhmm: string) => {
      if (!snap) return;
      const target = nyHHMMToUtcSec(hhmm, snap.currentTime);
      if (target === null) {
        flashNotice("Enter time as HH:MM (NY)");
        return;
      }
      send({ type: "jump-to-time", time: target });
      setControlsDrawerOpen(false);
    },
    [snap, send, flashNotice],
  );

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
    ? "border-white/[0.11] bg-[#141418]/86 text-white"
    : "border-black/[0.08] bg-white/90 text-[#15130f]";

  const pairedSymbols = useMemo(() => {
    const fromInst = snap?.availableInstruments?.filter(Boolean) ?? [];
    const fromPanes = snap?.availablePanes?.map((p) => p.symbol).filter(Boolean) ?? [];
    const list = [...fromInst, ...fromPanes];
    if (snap?.symbol && !list.includes(snap.symbol)) list.unshift(snap.symbol);
    return Array.from(new Set(list));
  }, [snap?.availableInstruments, snap?.availablePanes, snap?.symbol]);

  const ordersAllowed = Boolean(snap?.allowRemoteOrders);
  const isSendingOrder = pendingOrder !== null;
  const canTradeNow =
    ordersAllowed &&
    !isSendingOrder &&
    conn === "connected" &&
    (snap?.status === "paused" || snap?.status === "running");

  const startLongPress = (label: string) => {
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      setDockTooltip(label);
      if (dockTooltipTimerRef.current) clearTimeout(dockTooltipTimerRef.current);
      dockTooltipTimerRef.current = setTimeout(() => setDockTooltip(null), 1600);
    }, 450);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  return (
    <div
      className="relative flex h-[100dvh] w-screen flex-col overflow-hidden select-none transition-colors duration-200"
      style={{
        backgroundColor: surfaceBg,
        color: pal.darkBg ? "#ffffff" : "#15130f",
        fontFamily: '-apple-system, "SF Pro Text", "SF Pro Display", Inter, system-ui, sans-serif',
      }}
    >
      {/* Full-bleed edge-to-edge chart viewport */}
      <div
        className="relative flex-1 min-h-0 w-full overflow-hidden"
        onPointerDownCapture={(e) => {
          panActiveRef.current = true;
          panStartRef.current = { x: e.clientX, y: e.clientY };
          wakeDock();
          if (!(e.target as HTMLElement | null)?.closest("[data-remote-top-popover]")) {
            setStatusPopoverOpen(false);
            setReadOnlyTooltipOpen(false);
          }
        }}
        onPointerMoveCapture={(e) => {
          if (!panActiveRef.current || !panStartRef.current) return;
          if (Math.hypot(e.clientX - panStartRef.current.x, e.clientY - panStartRef.current.y) > 8) {
            scheduleDockHideAfterPan();
          }
        }}
        onPointerUpCapture={() => {
          panActiveRef.current = false;
          panStartRef.current = null;
        }}
        onPointerCancelCapture={() => {
          panActiveRef.current = false;
          panStartRef.current = null;
        }}
        onWheelCapture={() => {
          scheduleDockHideAfterPan();
        }}
      >
        {hasInitialSnap ? (
          <div ref={containerRef} className="h-full w-full" />
        ) : (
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
              className="flex items-center gap-2.5 rounded-full border border-white/[0.12] bg-white/[0.05] px-4 py-2 text-[13px] font-medium text-white/85 backdrop-blur-2xl"
            >
              <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: statusColor }} />
              <span>{conn === "ended" ? endedMessage : statusLabel}</span>
            </div>
          </div>
        )}

        {/* Merged Top-left Status Pill + quiet Read-only Lock Chip (respects safe-area-inset-*) */}
        {hasInitialSnap && (
          <div
            data-remote-top-popover
            className="absolute z-20 flex max-w-[calc(100%-76px)] items-center gap-1.5"
            style={{
              top: "calc(env(safe-area-inset-top) + 10px)",
              left: "calc(env(safe-area-inset-left) + 12px)",
            }}
          >
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={() => {
                  setStatusPopoverOpen((o) => !o);
                  setReadOnlyTooltipOpen(false);
                }}
                aria-expanded={statusPopoverOpen}
                data-testid="remote-status-pill"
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
                data-sync-candle-index={snap.candleIndex ?? ""}
                data-sync-last-bar={lastCandle?.time ?? ""}
                data-sync-concepts-enabled={conceptEnabled ? "true" : "false"}
                data-sync-concept-count={displayedOverlay.concepts.length}
                data-sync-smt-count={smtCount}
                data-sync-reaction-count={displayedOverlay.reactions.length}
                data-sync-grade={checklist?.grade ?? "NONE"}
                data-sync-practice-hidden={hiddenForPractice ? "true" : "false"}
                data-sync-allow-orders={ordersAllowed ? "true" : "false"}
                data-sync-paused-for-confirm={snap.pausedForConfirm ? "true" : "false"}
                data-sync-open-qty={openPositionQty}
                data-sync-last-order-rtt-ms={lastOrderRttMs ?? ""}
                data-sync-smt-feedback-events={smtFeedbackProfile?.events.length ?? 0}
                className="flex h-8 max-w-full items-center gap-2 rounded-full border border-white/[0.08] bg-[#141418]/72 px-3 text-[12px] font-medium text-white/92 backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-[background-color,transform] duration-[150ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.97]"
              >
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${conn === "reconnecting" ? "animate-pulse" : ""}`}
                  style={{
                    backgroundColor:
                      conn === "connected" ? "#30D158" : conn === "reconnecting" ? "#F59E0B" : "#F87171",
                  }}
                />
                <span className="truncate whitespace-nowrap font-semibold tracking-[-0.01em] text-white/92">
                  {snap.symbol} · {snap.timeframe}
                  {lastCandle ? (
                    <span className="font-medium tabular-nums text-white/70"> · {lastPriceStr}</span>
                  ) : null}
                </span>
                {conn === "disconnected" && (
                  <span className="shrink-0 text-[11px] font-normal text-white/55">Reconnecting…</span>
                )}
                {syncMode === "poll" && (
                  <span
                    data-testid="remote-slow-connection"
                    title="Slow connection"
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F59E0B]"
                  />
                )}
              </button>

              {statusPopoverOpen && (
                <div
                  role="dialog"
                  aria-label="Host connection status"
                  className="absolute left-0 top-[calc(100%+8px)] w-[240px] rounded-[16px] border border-white/[0.08] bg-[#141418]/92 px-3.5 py-3 text-[12px] text-white/92 shadow-[0_16px_42px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-white/92">
                      {conn === "connected"
                        ? "Connected to host"
                        : conn === "reconnecting"
                          ? "Reconnecting…"
                          : "Disconnected"}
                    </span>
                    <span className="text-[11px] text-white/55">
                      {snap.playing ? "Playing" : "Paused"}
                    </span>
                  </div>
                  <p className="mt-1 text-[11.5px] text-white/55 tabular-nums">
                    {snap.symbol} · {snap.timeframe} · {snap.speed}× ·{" "}
                    {syncMode === "poll" ? "Poll fallback" : "Live sync"}
                  </p>
                  {conn === "disconnected" && (
                    <button
                      type="button"
                      onClick={() => {
                        setReconnectNonce((n) => n + 1);
                        setStatusPopoverOpen(false);
                      }}
                      className="mt-2.5 flex h-8 w-full items-center justify-center rounded-full bg-white/10 text-[12px] font-medium text-white/92 transition hover:bg-white/15 active:scale-[0.97]"
                    >
                      Retry
                    </button>
                  )}
                </div>
              )}
            </div>

            {!ordersAllowed && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  data-testid="remote-orders-disabled"
                  onClick={() => {
                    setReadOnlyTooltipOpen((o) => !o);
                    setStatusPopoverOpen(false);
                  }}
                  aria-label="Read-only: orders are disabled by the host"
                  className="flex h-8 items-center gap-1 px-2 text-[11px] font-medium text-white/35 transition-colors hover:text-white/60 active:scale-[0.96]"
                >
                  <ResolveRemoteIcon name="lock" size={13} />
                  <span className="hidden min-[380px]:inline">Read-only</span>
                </button>
                {readOnlyTooltipOpen && (
                  <div
                    role="tooltip"
                    className="absolute left-0 top-[calc(100%+8px)] w-max max-w-[220px] rounded-[12px] border border-white/[0.08] bg-[#141418]/92 px-3 py-2 text-[11.5px] font-medium text-white/85 shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
                  >
                    Orders are disabled by the host
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Top-right Free Pan / Re-sync icon pill (32px, safe-area inset) */}
        {hasInitialSnap && conn !== "ended" && (
          <button
            type="button"
            onClick={handleToggleViewMode}
            aria-pressed={viewMode === "free"}
            aria-label={viewMode === "free" ? "Re-sync view" : "Free pan"}
            title="Free pan"
            data-testid="remote-view-toggle"
            style={{
              top: "calc(env(safe-area-inset-top) + 10px)",
              right: "calc(env(safe-area-inset-right) + 12px)",
            }}
            className={`absolute z-20 flex h-8 min-w-[32px] items-center justify-center rounded-full border px-2.5 backdrop-blur-xl shadow-[0_8px_24px_rgba(0,0,0,0.35)] transition-[background-color,border-color,color,transform] duration-[150ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.96] ${
              viewMode === "free"
                ? "border-[#EAB308]/45 bg-[#EAB308]/16 text-[#FDE047]"
                : "border-white/[0.08] bg-[#141418]/72 text-white/85"
            }`}
          >
            <ResolveRemoteIcon name="hand" size={16} />
            <span className="sr-only">{viewMode === "free" ? "Re-sync" : "Free Pan"}</span>
          </button>
        )}

        {/* Open position live strip (1:1 with host open position + unrealized P&L + Live Coach R) */}
        {hasInitialSnap && openPositionQty > 0 && conn !== "ended" && (
          <div
            data-testid="remote-position-strip"
            style={{
              top: "calc(env(safe-area-inset-top) + 50px)",
              left: "calc(env(safe-area-inset-left) + 12px)",
            }}
            className={`absolute z-20 flex items-center gap-2 rounded-full border px-2.5 py-1 text-[11px] font-semibold backdrop-blur-xl shadow-md ${
              openPositionSide === "buy"
                ? "border-emerald-400/35 bg-emerald-950/80 text-emerald-100"
                : "border-rose-400/35 bg-rose-950/80 text-rose-100"
            }`}
          >
            <span>
              {openPositionSide === "buy" ? "LONG" : "SHORT"} {openPositionQty} {snap.symbol}
            </span>
            {openPositionAvgEntry !== null && (
              <span className="font-mono opacity-80">@ {openPositionAvgEntry.toFixed(2)}</span>
            )}
            <span className={`font-mono ${openPositionPnl >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
              {openPositionPnl >= 0 ? "+" : "−"}${Math.abs(Math.round(openPositionPnl))}
            </span>
            {liveCoach && liveCoach.liveR !== null && (
              <button
                type="button"
                onClick={() => {
                  setChecklistDrawerOpen(true);
                  setControlsDrawerOpen(false);
                }}
                data-testid="remote-live-coach-pill"
                className="rounded-full border border-sky-400/40 bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-200"
              >
                {liveCoach.liveR >= 0 ? "+" : ""}
                {liveCoach.liveR.toFixed(1)}R · Coach
              </button>
            )}
          </div>
        )}

        {/* Post-trade review chip when a trade just closed (tap to open full review) */}
        {hasInitialSnap && openPositionQty === 0 && closedReview && conceptEnabled && conn !== "ended" && !checklistDrawerOpen && (
          <button
            type="button"
            onClick={() => {
              setChecklistDrawerOpen(true);
              setControlsDrawerOpen(false);
            }}
            data-testid="remote-post-trade-pill"
            style={{
              top: "calc(env(safe-area-inset-top) + 50px)",
              left: "calc(env(safe-area-inset-left) + 12px)",
            }}
            className="absolute z-20 flex items-center gap-1.5 rounded-full border border-violet-400/40 bg-violet-950/85 px-2.5 py-1 text-[11px] font-semibold text-violet-100 backdrop-blur-xl shadow-md"
          >
            <span>Post-Trade Review · {closedReview.planFollowed}</span>
            {closedReview.rrAchieved !== null && (
              <span className="font-mono text-violet-200">
                ({closedReview.rrAchieved >= 0 ? "+" : ""}
                {closedReview.rrAchieved.toFixed(1)}R)
              </span>
            )}
          </button>
        )}

        {/* Single-instrument SMT hint */}
        {showSingleInstrumentSmtHint && openPositionQty === 0 && !closedReview && conn !== "ended" && (
          <div
            data-testid="remote-smt-hint"
            style={{
              top: "calc(env(safe-area-inset-top) + 50px)",
              left: "calc(env(safe-area-inset-left) + 12px)",
            }}
            className={`absolute z-20 rounded-full border px-2.5 py-1 text-[10.5px] font-medium backdrop-blur-xl ${pillGlass}`}
          >
            Load a second instrument to see SMT
          </div>
        )}

        {/* Practice Mode floating Reveal & Compare pill */}
        {isPracticeMode && conn !== "ended" && !selectedConcept && !checklistDrawerOpen && !controlsDrawerOpen && (
          <button
            type="button"
            onClick={() => send({ type: "set-practice-reveal", revealed: !conceptOverlay?.practiceRevealed })}
            data-testid="remote-practice-reveal"
            style={{
              top: "calc(env(safe-area-inset-top) + 50px)",
              right: "calc(env(safe-area-inset-right) + 12px)",
            }}
            className={`absolute z-20 flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold backdrop-blur-xl shadow-md transition active:scale-[0.95] ${
              hiddenForPractice
                ? "border-amber-400/50 bg-amber-500/25 text-amber-100"
                : "border-emerald-400/45 bg-emerald-500/20 text-emerald-200"
            }`}
          >
            <span>{hiddenForPractice ? "Reveal & Compare" : "Hide Concepts"}</span>
          </button>
        )}

        {/* Order Filled / Rejected outcome banner */}
        {orderBanner && conn !== "ended" && (
          <div
            role="status"
            data-testid="remote-order-result"
            data-order-status={orderBanner.status}
            style={{ bottom: "calc(env(safe-area-inset-bottom) + 84px)" }}
            className={`absolute inset-x-3 z-30 flex items-center justify-between gap-2 rounded-2xl border px-3.5 py-2.5 text-[12px] font-semibold backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.55)] ${
              orderBanner.status === "filled"
                ? "border-emerald-400/45 bg-emerald-950/92 text-emerald-100"
                : "border-rose-400/45 bg-rose-950/92 text-rose-100"
            }`}
          >
            <span className="leading-snug">{orderBanner.message}</span>
            <button
              type="button"
              onClick={() => setOrderBanner(null)}
              aria-label="Dismiss order status"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
            >
              ✕
            </button>
          </div>
        )}

        {/* Command notice toast */}
        {cmdNotice && !orderBanner && (
          <div
            role="status"
            style={{ bottom: "calc(env(safe-area-inset-bottom) + 84px)" }}
            className="absolute left-1/2 z-30 -translate-x-1/2 rounded-full border border-[#FF9F0A]/30 bg-[#141418]/94 px-3.5 py-1.5 text-[12px] font-medium text-[#FFD60A] backdrop-blur-xl shadow-lg whitespace-nowrap"
          >
            {cmdNotice}
          </div>
        )}

        {/* Compact active SMT feedback profile strip with 1-tap Reset */}
        {conceptOverlayVisible && conn !== "ended" && !selectedConcept && !checklistDrawerOpen && !controlsDrawerOpen && !orderBanner && !cmdNotice && (
          <div
            style={{
              bottom: "calc(env(safe-area-inset-bottom) + 84px)",
              left: "calc(env(safe-area-inset-left) + 12px)",
            }}
            className="pointer-events-none absolute z-20"
          >
            <div className="pointer-events-auto">
              <SmtFeedbackStrip profile={smtFeedbackProfile} onReset={handleRemoteSmtReset} compact />
            </div>
          </div>
        )}

        {/* M4 Controls & Jump Sheet (Bottom sheet in portrait, side popover in landscape, blurred backdrop) */}
        {controlsDrawerOpen && snap && conn !== "ended" && (
          <>
            <div
              aria-hidden
              onClick={() => setControlsDrawerOpen(false)}
              className="fixed inset-0 z-[25] bg-black/35 backdrop-blur-sm"
            />
            <section
              aria-label="Remote Replay and Concept Controls"
              data-testid="remote-controls-drawer"
              style={{
                paddingBottom: "calc(env(safe-area-inset-bottom) + 14px)",
              }}
              className="fixed inset-x-2.5 bottom-2.5 z-30 max-h-[72dvh] overflow-y-auto rounded-[20px] border border-white/[0.08] bg-[#141418]/92 px-4 pt-2.5 text-white/92 shadow-[0_24px_60px_rgba(0,0,0,0.72)] backdrop-blur-2xl [@media(orientation:landscape)]:inset-x-auto [@media(orientation:landscape)]:right-3 [@media(orientation:landscape)]:top-14 [@media(orientation:landscape)]:bottom-auto [@media(orientation:landscape)]:w-[348px] [@media(orientation:landscape)]:max-h-[calc(100dvh-76px)] [@media(orientation:landscape)]:pb-4"
            >
              <div aria-hidden className="mx-auto mb-2.5 h-1 w-9 rounded-full bg-white/25" />
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-white/92">
                  Controls
                </span>
                <button
                  type="button"
                  onClick={() => setControlsDrawerOpen(false)}
                  aria-label="Close Controls"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[13px] text-white/55 hover:bg-white/10 hover:text-white/92"
                >
                  ✕
                </button>
              </div>

              {/* Speed & Coach quick row inside sheet (keeps speed accessible at <360px portrait) */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-white/55">Speed</span>
                  {SPEEDS.map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => send({ type: "set-speed", speed: sp })}
                      className={`h-8 min-w-[36px] rounded-full px-2 text-[11.5px] font-medium tabular-nums transition active:scale-[0.96] ${
                        snap.speed === sp
                          ? "bg-[#EAB308]/16 text-[#FDE047] ring-1 ring-inset ring-[#EAB308]/40"
                          : "bg-white/[0.06] text-white/65 hover:text-white/92"
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
                {conceptEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      setChecklistDrawerOpen((o) => !o);
                      setControlsDrawerOpen(false);
                      setSelectedConceptId(null);
                    }}
                    aria-expanded={checklistDrawerOpen}
                    aria-label="Toggle NY 9:30 Checklist and Trade Coach"
                    data-testid="remote-checklist-toggle"
                    className={`flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11.5px] font-medium transition active:scale-[0.96] ${
                      checklistDrawerOpen
                        ? "border-[#EAB308]/45 bg-[#EAB308]/16 text-[#FDE047]"
                        : checklistPillTone
                    }`}
                  >
                    <span>NY 9:30 · {checklistPillText}</span>
                    {(liveCoach || closedReview) && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                          liveCoach ? "bg-sky-400" : "bg-violet-400"
                        }`}
                      />
                    )}
                  </button>
                )}
              </div>

            {/* Paired Instrument Switch */}
            {pairedSymbols.length > 1 && (
              <div className="mt-3">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Instrument</div>
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  {pairedSymbols.map((sym) => {
                    const active = snap.symbol === sym;
                    return (
                      <button
                        key={sym}
                        type="button"
                        data-testid={`remote-sym-${sym}`}
                        onClick={() => send({ type: "switch-instrument", symbol: sym })}
                        className={`h-10 rounded-xl border text-[12px] font-semibold transition active:scale-[0.97] ${
                          active
                            ? "border-amber-400/55 bg-amber-400/20 text-amber-100"
                            : "border-white/10 bg-white/[0.04] text-slate-300"
                        }`}
                      >
                        {sym}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Timeframe Switch */}
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Timeframe</div>
              <div className="mt-1.5 grid grid-cols-6 gap-1">
                {TIMEFRAMES.map((tf) => {
                  const active = snap.timeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      data-testid={`remote-tf-${tf}`}
                      onClick={() => send({ type: "set-timeframe", timeframe: tf })}
                      className={`h-10 rounded-xl border text-[11.5px] font-semibold transition active:scale-[0.97] ${
                        active
                          ? "border-sky-400/55 bg-sky-500/25 text-sky-100"
                          : "border-white/10 bg-white/[0.04] text-slate-300"
                      }`}
                    >
                      {tf}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Jump to Time (NY ET) */}
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Jump to Time (NY)</div>
              <div className="mt-1.5 flex items-center gap-1.5">
                <input
                  type="time"
                  value={jumpTimeInput}
                  onChange={(e) => setJumpTimeInput(e.target.value)}
                  data-testid="remote-jump-time-input"
                  className="h-10 flex-1 rounded-xl border border-white/12 bg-white/[0.05] px-2.5 font-mono text-[12.5px] text-white outline-none focus:border-sky-400"
                />
                <button
                  type="button"
                  onClick={() => handleJumpToTimeStr(jumpTimeInput)}
                  data-testid="remote-jump-time-go"
                  className="h-10 rounded-xl border border-sky-400/45 bg-sky-500/20 px-3.5 text-[12px] font-semibold text-sky-100 active:scale-[0.97]"
                >
                  Jump
                </button>
              </div>
              <div className="mt-1.5 grid grid-cols-5 gap-1">
                {QUICK_NY_TIMES.map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setJumpTimeInput(t);
                      handleJumpToTimeStr(t);
                    }}
                    className="h-8 rounded-lg border border-white/10 bg-white/[0.03] font-mono text-[10.5px] text-slate-300 active:scale-[0.97]"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            {/* Concept Jump Filter */}
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Jump Prev / Next Concept Filter
              </div>
              <div className="mt-1.5 grid grid-cols-5 gap-1">
                {JUMP_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    data-testid={`remote-jump-filter-${f.id}`}
                    onClick={() => setJumpFilter(f.id)}
                    className={`h-9 rounded-lg border text-[10.5px] font-semibold ${
                      jumpFilter === f.id
                        ? "border-amber-400/50 bg-amber-500/20 text-amber-100"
                        : "border-white/10 bg-white/[0.03] text-slate-300"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Concept Engine Master Controls (syncs both host & remote) */}
            <div className="mt-3 border-t border-white/10 pt-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                  Concept Engine
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={conceptEnabled}
                  data-testid="remote-concepts-toggle"
                  onClick={() => send({ type: "set-concepts-enabled", enabled: !conceptEnabled })}
                  className={`h-9 rounded-full border px-3 text-[11.5px] font-semibold ${
                    conceptEnabled
                      ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
                      : "border-white/15 bg-white/[0.05] text-slate-300"
                  }`}
                >
                  Concepts: {conceptEnabled ? "ON" : "OFF"}
                </button>
              </div>

              {conceptEnabled && (
                <>
                  {/* Learn / Practice + NY 9:30 Panel Toggle */}
                  <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      data-testid="remote-mode-learn"
                      onClick={() => send({ type: "set-teaching-mode", mode: "learn" })}
                      className={`h-9 rounded-xl border text-[11.5px] font-semibold ${
                        !isPracticeMode
                          ? "border-sky-400/55 bg-sky-500/20 text-sky-100"
                          : "border-white/10 bg-white/[0.03] text-slate-300"
                      }`}
                    >
                      Learn
                    </button>
                    <button
                      type="button"
                      data-testid="remote-mode-practice"
                      onClick={() => send({ type: "set-teaching-mode", mode: "practice" })}
                      className={`h-9 rounded-xl border text-[11.5px] font-semibold ${
                        isPracticeMode
                          ? "border-amber-400/55 bg-amber-500/20 text-amber-100"
                          : "border-white/10 bg-white/[0.03] text-slate-300"
                      }`}
                    >
                      Practice
                    </button>
                    <button
                      type="button"
                      data-testid="remote-host-checklist-toggle"
                      onClick={() => send({ type: "set-checklist-open", open: !snap.checklistOpenOnHost })}
                      className={`h-9 rounded-xl border text-[11px] font-semibold ${
                        snap.checklistOpenOnHost
                          ? "border-emerald-400/45 bg-emerald-500/20 text-emerald-100"
                          : "border-white/10 bg-white/[0.03] text-slate-300"
                      }`}
                    >
                      9:30 Panel
                    </button>
                  </div>

                  {/* Density */}
                  <div className="mt-2.5">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Density</div>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {DENSITY_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`remote-density-${opt.id}`}
                          onClick={() => send({ type: "set-density", density: opt.id })}
                          className={`h-9 rounded-xl border text-[11.5px] font-semibold ${
                            effectiveDensity === opt.id
                              ? "border-sky-400/55 bg-sky-500/20 text-sky-100"
                              : "border-white/10 bg-white/[0.03] text-slate-300"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Layer Toggles */}
                  <div className="mt-2.5">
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
                            onClick={() => send({ type: "set-concept-category", category: layer.id, enabled: !on })}
                            className={`flex h-9 items-center justify-between rounded-xl border px-2.5 text-[11.5px] font-medium ${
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
                    <button
                      type="button"
                      data-testid="remote-layer-reactions"
                      aria-pressed={effectiveShowReactions}
                      onClick={() => send({ type: "set-show-reactions", show: !effectiveShowReactions })}
                      className={`mt-1.5 flex h-9 w-full items-center justify-between rounded-xl border px-3 text-[11.5px] font-medium ${
                        effectiveShowReactions
                          ? "border-emerald-400/40 bg-emerald-500/15 text-emerald-100"
                          : "border-white/10 bg-white/[0.03] text-slate-400"
                      }`}
                    >
                      <span>Reaction Notes</span>
                      <span className="text-[10px] font-semibold">{effectiveShowReactions ? "ON" : "OFF"}</span>
                    </button>
                  </div>
                </>
              )}
            </div>
            </section>
          </>
        )}

        {/* Guided NY 9:30 Open Checklist + Live Trade Coach + Post-Trade Review Drawer */}
        {conceptEnabled && checklistDrawerOpen && conn !== "ended" && (
          <section
            aria-label="NY 9:30 Checklist and Trade Coach"
            data-testid="remote-checklist-drawer"
            className="absolute inset-x-2.5 bottom-2.5 z-30 max-h-[70%] overflow-y-auto rounded-2xl border border-white/[0.13] bg-[#0d111a]/96 p-3.5 text-slate-100 shadow-[0_20px_56px_rgba(0,0,0,0.68)] backdrop-blur-2xl"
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
                className="flex h-9 w-9 items-center justify-center rounded-full text-[13px] text-slate-400 hover:bg-white/10 hover:text-white"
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
                  className="mt-2.5 flex h-10 w-full items-center justify-center rounded-xl border border-amber-400/50 bg-amber-400/20 text-[12px] font-semibold text-amber-100"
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
                  {checklist.primarySmtRef && snap && (
                    <div className="mt-2">
                      <SmtFeedbackControls
                        conceptId={checklist.primarySmtRef.conceptId}
                        timeframe={checklist.primarySmtRef.timeframe}
                        pairKey={checklist.primarySmtRef.pairKey}
                        replayTime={snap.currentTime}
                        source="ny_checklist_grade"
                        recencyScore={checklist.primarySmtRef.recencyScore}
                        proximityScore={checklist.primarySmtRef.proximityScore}
                        compact
                        onSubmit={handleRemoteSmtFeedback}
                      />
                    </div>
                  )}
                  {smtFeedbackProfile && smtFeedbackProfile.events.length > 0 && (
                    <div className="mt-2">
                      <SmtFeedbackStrip profile={smtFeedbackProfile} onReset={handleRemoteSmtReset} compact />
                    </div>
                  )}
                </div>

                {liveCoach && (
                  <div data-testid="remote-live-coach-card" className="mt-2.5 rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5">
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
                  <div data-testid="remote-closed-review-card" className="mt-2.5 rounded-xl border border-violet-400/30 bg-violet-500/10 p-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-violet-200">
                        Post-Trade Review · {closedReview.planFollowed}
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
        {/* Floating Apple Control Dock — centered 16px above safe-area bottom, max 360px wide */}
        {conn !== "ended" && snap && (
          <footer
            data-testid="remote-bottom-dock"
            onPointerEnter={() => {
              dockTouchedRef.current = true;
              wakeDock();
            }}
            onPointerLeave={() => {
              dockTouchedRef.current = false;
              cancelLongPress();
            }}
            onPointerDown={() => {
              dockTouchedRef.current = true;
              wakeDock();
            }}
            onPointerUp={() => {
              dockTouchedRef.current = false;
              cancelLongPress();
            }}
            onPointerCancel={() => {
              dockTouchedRef.current = false;
              cancelLongPress();
            }}
            style={{
              bottom: "calc(env(safe-area-inset-bottom) + 16px)",
              opacity: dockAutoHidden ? 0.25 : 1,
              transform: dockAutoHidden && !reducedMotion ? "translateY(8px)" : "translateY(0)",
              transition: reducedMotion
                ? "opacity 180ms cubic-bezier(0.2, 0.8, 0.2, 1)"
                : "opacity 180ms cubic-bezier(0.2, 0.8, 0.2, 1), transform 180ms cubic-bezier(0.2, 0.8, 0.2, 1)",
            }}
            className="pointer-events-none fixed inset-x-0 z-20 flex flex-col items-center gap-2 px-4"
          >
            {dockTooltip && (
              <div
                role="tooltip"
                className="rounded-full border border-white/[0.08] bg-[#141418]/90 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-xl shadow-lg"
              >
                {dockTooltip}
              </div>
            )}

            {ordersAllowed && (
              <div className="pointer-events-auto flex w-full max-w-[360px] items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-[#141418]/72 p-1 backdrop-blur-xl shadow-[0_10px_28px_rgba(0,0,0,0.42)]">
                <button
                  type="button"
                  disabled={!canTradeNow}
                  onClick={() => setOrderSheetAction("buy")}
                  data-testid="remote-btn-buy"
                  className="flex h-11 flex-1 items-center justify-center rounded-full bg-emerald-500/18 text-[12px] font-semibold text-emerald-200 transition-[background-color,transform] duration-[120ms] active:scale-[0.96] disabled:opacity-35"
                >
                  {isSendingOrder ? "…" : "Buy"}
                </button>
                <button
                  type="button"
                  disabled={!canTradeNow}
                  onClick={() => setOrderSheetAction("sell")}
                  data-testid="remote-btn-sell"
                  className="flex h-11 flex-1 items-center justify-center rounded-full bg-rose-500/18 text-[12px] font-semibold text-rose-200 transition-[background-color,transform] duration-[120ms] active:scale-[0.96] disabled:opacity-35"
                >
                  {isSendingOrder ? "…" : "Sell"}
                </button>
                {openPositionQty >= 2 && (
                  <button
                    type="button"
                    disabled={!canTradeNow}
                    onClick={() => setOrderSheetAction("partial_close")}
                    data-testid="remote-btn-partial"
                    className="flex h-11 items-center justify-center rounded-full bg-amber-500/15 px-3 text-[11.5px] font-medium text-amber-200 transition-[background-color,transform] duration-[120ms] active:scale-[0.96] disabled:opacity-35"
                  >
                    Partial
                  </button>
                )}
                {openPositionQty > 0 && (
                  <button
                    type="button"
                    disabled={!canTradeNow}
                    onClick={() => setOrderSheetAction("close")}
                    data-testid="remote-btn-close"
                    className="flex h-11 items-center justify-center rounded-full bg-white/[0.08] px-3 text-[11.5px] font-medium text-white/90 transition-[background-color,transform] duration-[120ms] active:scale-[0.96] disabled:opacity-35"
                  >
                    Close
                  </button>
                )}
              </div>
            )}

            {/* Main 56px Translucent Dock Pill */}
            <div className="pointer-events-auto flex h-[56px] w-full max-w-[360px] items-center justify-between rounded-full border border-white/[0.08] bg-[#141418]/72 px-1.5 backdrop-blur-2xl shadow-[0_14px_40px_rgba(0,0,0,0.5)]">
              <button
                type="button"
                onClick={() => send({ type: "jump-concept", direction: "prev", filter: jumpFilter })}
                onPointerDown={() => startLongPress("Skip back")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                title="Skip back"
                aria-label="Skip back"
                data-testid="remote-btn-prev-concept"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/[0.08] hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <ResolveRemoteIcon name="skipBack" size={20} />
              </button>

              <button
                type="button"
                onClick={() => send({ type: "step-back" })}
                onPointerDown={() => startLongPress("Previous bar")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                title="Previous bar"
                aria-label="Previous bar"
                data-testid="remote-btn-step-back"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/[0.08] hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <ResolveRemoteIcon name="prevBar" size={20} />
              </button>

              <button
                type="button"
                onClick={() => send({ type: "toggle-play" })}
                onPointerDown={() => startLongPress(snap.playing ? "Pause" : "Play")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                aria-label={snap.playing ? "Pause" : "Play"}
                title={snap.playing ? "Pause" : "Play"}
                data-testid="remote-btn-play"
                className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#EAB308] text-[#0B0B0F] shadow-[0_2px_12px_rgba(234,179,8,0.35)] transition-[transform,filter] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:brightness-105 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <span
                  className={`absolute inset-0 flex items-center justify-center transition-all duration-180 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
                    snap.playing ? "scale-75 opacity-0" : "scale-100 opacity-100"
                  }`}
                >
                  <ResolveRemoteIcon name="play" size={20} />
                </span>
                <span
                  className={`absolute inset-0 flex items-center justify-center transition-all duration-180 ease-[cubic-bezier(0.2,0.8,0.2,1)] ${
                    snap.playing ? "scale-100 opacity-100" : "scale-75 opacity-0"
                  }`}
                >
                  <ResolveRemoteIcon name="pause" size={20} />
                </span>
              </button>

              <button
                type="button"
                onClick={() => send({ type: "step-fwd" })}
                onPointerDown={() => startLongPress("Next bar")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                title="Next bar"
                aria-label="Next bar"
                data-testid="remote-btn-step-fwd"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/[0.08] hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <ResolveRemoteIcon name="nextBar" size={20} />
              </button>

              <button
                type="button"
                onClick={() => send({ type: "jump-concept", direction: "next", filter: jumpFilter })}
                onPointerDown={() => startLongPress("Skip forward")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                title="Skip forward"
                aria-label="Skip forward"
                data-testid="remote-btn-next-concept"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white/85 transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/[0.08] hover:text-white active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                <ResolveRemoteIcon name="skipFwd" size={20} />
              </button>

              <span aria-hidden className="hidden min-[360px]:block h-5 w-px shrink-0 bg-white/[0.08]" />

              <button
                type="button"
                onClick={cycleSpeed}
                onPointerDown={() => startLongPress("Replay speed")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                aria-label="Change replay speed"
                title="Cycle replay speed"
                data-testid="remote-btn-speed"
                className="hidden min-[360px]:inline-flex h-11 min-w-[44px] shrink-0 items-center justify-center rounded-full px-1.5 text-[12px] font-medium tabular-nums text-white/55 transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:bg-white/[0.06] hover:text-white/92 active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308]"
              >
                {snap.speed}×
              </button>

              <button
                type="button"
                onClick={() => {
                  setControlsDrawerOpen((o) => !o);
                  setChecklistDrawerOpen(false);
                  setSelectedConceptId(null);
                }}
                onPointerDown={() => startLongPress("Controls & settings")}
                onPointerUp={cancelLongPress}
                onPointerCancel={cancelLongPress}
                aria-expanded={controlsDrawerOpen}
                aria-label="More controls"
                title="More controls"
                data-testid="remote-controls-toggle"
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full transition-[background-color,transform,color] duration-[120ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] active:scale-[0.96] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#EAB308] ${
                  controlsDrawerOpen
                    ? "bg-[#EAB308]/16 text-[#FDE047]"
                    : "text-white/75 hover:bg-white/[0.08] hover:text-white/92"
                }`}
              >
                <ResolveRemoteIcon name="more" size={20} />
              </button>
            </div>
          </footer>
        )}
      </div>

      {/* M4 Order Confirmation Sheet (Press-and-Hold 650ms) */}
      {orderSheetAction && snap && lastCandle && conn !== "ended" && (
        <RemoteOrderSheet
          action={orderSheetAction}
          symbol={snap.symbol}
          marketPrice={lastCandle.close}
          tickSize={snap.tickSize || 0.25}
          pointValue={snap.pointValue || 20}
          replayTime={snap.currentTime}
          candleIndex={snap.candleIndex ?? -1}
          openPositionQty={openPositionQty}
          openPositionSide={openPositionSide}
          openPositionAvgEntry={openPositionAvgEntry}
          openPositionPnl={openPositionPnl}
          checklist={checklist}
          pausedForConfirm={Boolean(snap.pausedForConfirm)}
          sending={isSendingOrder}
          onConfirm={handleConfirmOrder}
          onCancel={() => {
            if (!isSendingOrder) setOrderSheetAction(null);
          }}
        />
      )}

      {/* Session ended overlay */}
      {hasInitialSnap && conn === "ended" && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0B0B0F]/76 px-6 backdrop-blur-md">
          <div className="flex max-w-[320px] flex-col items-center gap-2 rounded-2xl border border-white/[0.12] bg-[#141418]/95 px-5 py-4 text-center text-white shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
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
