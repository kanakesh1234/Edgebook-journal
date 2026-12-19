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
import "@/components/backtesting/tv.css";
import "@/components/backtesting/ej.css";
import "@/components/backtesting/ej-tools.css";
import "@/components/backtesting/ej-responsive.css";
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
  type SyncFavoritesPrefs,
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
import { DrawingController, type DrawingControllerStore } from "@/components/backtesting/drawings/controller";
import { TOOLS, EMOJI_CHOICES } from "@/lib/backtesting/drawings/tools";
import { snapPriceToTick } from "@/lib/backtesting/live-tick";
import FavoritesBar, { type FavoritesBarController } from "@/components/backtesting/favorites-bar";
import DrawingToolbar, { type DrawingToolbarStore } from "@/components/backtesting/drawing-toolbar";
import { DEFAULT_FAVORITES, type FavUI } from "@/lib/backtesting/ui-prefs";
import { GROUPS, ITEM_BY_TOOL, isCursorTool } from "@/components/backtesting/tool-catalog";
import { QUICK_TF, TF_GROUPS, tfName } from "@/lib/backtesting/timeframes-ui";
import MobileSheet, { useCompactDock } from "@/components/backtesting/mobile-sheet";
import ToastHost, { toast } from "@/components/backtesting/ej-toast";
import TooltipLayer from "@/components/backtesting/ej-tooltip";
import { I } from "@/components/backtesting/tv-icons";
import { useOutside } from "@/components/backtesting/tv-ui";
import { uid } from "@/lib/utils";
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
import { TIMEFRAMES, type ChartType, type DrawingObject, type DrawingToolType, type Timeframe } from "@/lib/backtesting/types";
import type { ActiveTool } from "@/lib/backtesting/store";
import type { CandleData } from "@/lib/backtesting/data/types";

const SPEEDS: number[] = [1, 2, 5, 10, 20];
const DEFAULT_REMOTE_FAV_UI: FavUI = {
  visible: true,
  vertical: false,
  compact: false,
  autoHide: false,
  pos: null,
};

type PendingDrawingOp =
  | { commandId: string; kind: "add"; symbol: string; drawing: DrawingObject; sentAt: number }
  | { commandId: string; kind: "update"; symbol: string; drawingId: string; patch: Partial<DrawingObject>; sentAt: number }
  | { commandId: string; kind: "remove"; symbol: string; drawingId: string; sentAt: number }
  | { commandId: string; kind: "clear"; symbol: string; sentAt: number };

type DragDraft = {
  symbol: string;
  id: string;
  drawing: DrawingObject;
  beganHistory: boolean;
  lastSentAt: number;
};

type PendingField<T> = { value: T; commandId: string; expiresAt: number };
type PendingModes = {
  magnetMode?: PendingField<"off" | "weak" | "strong">;
  stayInDrawing?: PendingField<boolean>;
  activeEmoji?: PendingField<string>;
  drawingsLocked?: PendingField<boolean>;
  drawingsHidden?: PendingField<boolean>;
};

const clampCoord = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function coordLabelsFor(d: DrawingObject): string[] {
  if (d.type === "long-position" || d.type === "short-position") {
    return d.points.map((_, i) => (i === 0 ? "Entry" : i === 1 ? "Profit" : "Stop"));
  }
  if (d.points.length <= 1) return ["Price"];
  return d.points.map((_, i) => `Point ${i + 1}`);
}

function mergeRemoteDrawings(
  base: DrawingObject[],
  symbol: string,
  ops: PendingDrawingOp[],
  dragDraft: DragDraft | null,
): DrawingObject[] {
  let list = [...base];
  for (const op of ops) {
    if (op.symbol !== symbol) continue;
    if (op.kind === "clear") {
      list = [];
    } else if (op.kind === "add") {
      if (!list.some((x) => x.id === op.drawing.id)) list.push(op.drawing);
    } else if (op.kind === "update") {
      list = list.map((x) => (x.id === op.drawingId ? { ...x, ...op.patch } : x));
    } else if (op.kind === "remove") {
      list = list.filter((x) => x.id !== op.drawingId);
    }
  }
  if (dragDraft && dragDraft.symbol === symbol) {
    list = list.map((x) => (x.id === dragDraft.id ? dragDraft.drawing : x));
  }
  return list;
}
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

  const compactDock = useCompactDock();
  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [seenExampleIds, setSeenExampleIds] = useState<string[]>([]);
  const [checklistDrawerOpen, setChecklistDrawerOpen] = useState(false);
  const [controlsDrawerOpen, setControlsDrawerOpen] = useState(false);
  const [tfMenuOpen, setTfMenuOpen] = useState(false);
  const [tfSheetOpen, setTfSheetOpen] = useState(false);
  const [symMenuOpen, setSymMenuOpen] = useState(false);
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const [jumpFilter, setJumpFilter] = useState<ConceptJumpFilter>("all");
  const [jumpTimeInput, setJumpTimeInput] = useState("09:30");
  const [dismissedReviewId, setDismissedReviewId] = useState<string | null>(null);
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false);
  const [readOnlyTooltipOpen, setReadOnlyTooltipOpen] = useState(false);
  const [dockAutoHidden, setDockAutoHidden] = useState(false);
  const [dockTooltip, setDockTooltip] = useState<string | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const tfMenuRef = useRef<HTMLDivElement>(null);
  const symMenuRef = useRef<HTMLDivElement>(null);
  useOutside(tfMenuRef, tfMenuOpen, () => setTfMenuOpen(false));
  useOutside(symMenuRef, symMenuOpen, () => setSymMenuOpen(false));
  const panActiveRef = useRef(false);
  const panStartRef = useRef<{ x: number; y: number } | null>(null);
  const dockTouchedRef = useRef(false);
  const autoHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dockTooltipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Interactive drawing + synced favorites bar state
  const [activeTool, setActiveToolState] = useState<ActiveTool>("cursor");
  const activeToolRef = useRef<ActiveTool>("cursor");
  const [selectedDrawingId, setSelectedDrawingIdState] = useState<string | null>(null);
  const selectedDrawingIdRef = useRef<string | null>(null);
  const [pendingDrawingOps, setPendingDrawingOps] = useState<PendingDrawingOp[]>([]);
  const pendingDrawingOpsRef = useRef<PendingDrawingOp[]>([]);
  const dragDraftRef = useRef<DragDraft | null>(null);
  const pendingBeginHistoryRef = useRef(false);
  const [pendingFav, setPendingFav] = useState<{
    commandId: string;
    tools?: string[];
    fav?: Partial<FavUI>;
    expiresAt: number;
  } | null>(null);
  const pendingFavRef = useRef(pendingFav);
  pendingFavRef.current = pendingFav;
  const [pendingModes, setPendingModes] = useState<PendingModes>({});
  const pendingModesRef = useRef<PendingModes>({});
  pendingModesRef.current = pendingModes;
  const [pendingToolStyles, setPendingToolStyles] = useState<{
    commandId: string;
    expiresAt: number;
    styles: Partial<Record<DrawingToolType, Partial<DrawingObject>>>;
  } | null>(null);
  const [textEdit, setTextEdit] = useState<{ id: string; x: number; y: number; value: string } | null>(null);
  const textEditOpenedAtRef = useRef(0);
  const [priceEdit, setPriceEdit] = useState<{
    id: string;
    title: string;
    x: number;
    y: number;
    labels: string[];
    values: string[];
  } | null>(null);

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
  const projRef = useRef<Projector | null>(null);
  const controllerRef = useRef<DrawingController | null>(null);
  const detachControllerRef = useRef<(() => void) | null>(null);
  const conceptPrimitiveRef = useRef<ConceptOverlayPrimitive | null>(null);
  const markersRef = useRef<{ setMarkers: (m: SeriesMarker<Time>[]) => void } | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const indicatorMapRef = useRef<Map<string, MemoIndicatorEntry>>(new Map());
  const darkBgRef = useRef<boolean>(true);
  const initialSnapRef = useRef<BacktestSyncSnapshot | null>(null);
  const clientIdRef = useRef<string>("");
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const orderBannerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const symbolRef = useRef<string>("");
  symbolRef.current = snap?.symbol ?? "";
  const drawingControllerStoreRef = useRef<DrawingControllerStore | null>(null);
  const flushDragDraftRef = useRef<((symbol: string, drawingId: string) => void) | null>(null);
  const editTextCbRef = useRef<((id: string) => void) | null>(null);
  const editDrawingCbRef = useRef<((id: string) => void) | null>(null);
  const syncDrawingsNowRef = useRef<(() => void) | null>(null);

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
        if (attempt < 6) {
          retryTimer = setTimeout(() => { void connectWithRetry(attempt + 1); }, 400 * (attempt + 1));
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
      rightPriceScale: { borderColor: initPal.border, scaleMargins: { top: 0.14, bottom: 0.1 }, minimumWidth: 76, entireTextOnly: true },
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
    const isDrawingBusy = () =>
      activeToolRef.current !== "cursor" ||
      Boolean(controllerRef.current?.isCreating) ||
      Boolean(controllerRef.current?.isDragging);
    const onPointerDown = (e: PointerEvent) => {
      if (isDrawingBusy()) {
        dragging = false;
        moved = false;
        return;
      }
      dragging = true;
      moved = false;
      startX = e.clientX;
      startY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (isDrawingBusy()) {
        dragging = false;
        return;
      }
      if (!dragging) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 6) {
        moved = true;
        enterFreePan();
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      const wasTap = dragging && !moved;
      dragging = false;
      if (!wasTap || isDrawingBusy()) return;
      const rect = el.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      if (controllerRef.current?.hitAt({ x, y })) return;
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
      detachControllerRef.current?.();
      detachControllerRef.current = null;
      controllerRef.current = null;
      projRef.current = null;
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
      detachControllerRef.current?.();
      detachControllerRef.current = null;
      controllerRef.current = null;
      projRef.current = null;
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

      const containerEl = containerRef.current;
      if (containerEl) {
        const controller = new DrawingController({
          container: containerEl,
          chart,
          series,
          proj,
          primitive,
          getSymbol: () => symbolRef.current,
          getTick: () => tickRef.current,
          getStore: () =>
            drawingControllerStoreRef.current ?? {
              drawings: {},
              activeDrawingTool: "cursor",
              selectedDrawingId: null,
              toolStyles: {},
              magnetMode: "off",
              stayInDrawing: false,
              activeEmoji: EMOJI_CHOICES[0] ?? "🎯",
              drawingsLocked: false,
              drawingsHidden: false,
              selectingBar: false,
              addDrawing: () => {},
              updateDrawing: () => {},
              beginDrawingEdit: () => {},
              removeDrawing: () => {},
              removeTempDrawings: () => {},
              undoDrawing: () => {},
              redoDrawing: () => {},
              selectDrawing: () => {},
              setActiveDrawingTool: () => {},
              setSelectingBar: () => {},
              setScale: () => {},
            },
          onFinishDrag: (sym, drawingId) => flushDragDraftRef.current?.(sym, drawingId),
          getEnv: () => {
            const { w, h } = proj.paneSize();
            return { proj, w, h, tick: tickRef.current, pointValue: pointValueRef.current, dark: darkBgRef.current };
          },
          editText: (id) => editTextCbRef.current?.(id),
          editDrawing: (id) => editDrawingCbRef.current?.(id),
          pickBar: () => {},
        });
        detachControllerRef.current = controller.attach();
        controllerRef.current = controller;
      }

      seriesRef.current = series;
      seriesTypeRef.current = snap.chartType;
      primitiveRef.current = primitive;
      projRef.current = proj;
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

    syncDrawingsNowRef.current?.();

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

  const sendTrackedControl = useCallback(
    (control: Parameters<typeof backtestSyncTransport.sendControl>[1], explicitCommandId?: string) => {
      if (!token || conn === "ended") return "";
      const commandId = explicitCommandId ?? createSyncCommandId();
      void backtestSyncTransport
        .sendControl(token, control, {
          clientId: clientIdRef.current || undefined,
          commandId,
          mode: syncModeRef.current,
        })
        .then((res) => {
          if (!res.ok && res.message) flashNotice(res.message);
        });
      return commandId;
    },
    [token, conn, flashNotice],
  );

  // Reconcile optimistic drawing / favorite / mode commands once host acknowledges them
  useEffect(() => {
    if (!snap) return;
    const acked = new Set(snap.appliedCommandIds ?? []);
    const now = Date.now();
    if (pendingDrawingOpsRef.current.length > 0) {
      const nextOps = pendingDrawingOpsRef.current.filter(
        (op) => !acked.has(op.commandId) && now - op.sentAt < 6000,
      );
      if (nextOps.length !== pendingDrawingOpsRef.current.length) {
        pendingDrawingOpsRef.current = nextOps;
        setPendingDrawingOps(nextOps);
      }
    }
    if (pendingFavRef.current && (acked.has(pendingFavRef.current.commandId) || now > pendingFavRef.current.expiresAt)) {
      pendingFavRef.current = null;
      setPendingFav(null);
    }
    setPendingToolStyles((cur) => (cur && (acked.has(cur.commandId) || now > cur.expiresAt) ? null : cur));
    setPendingModes((prev) => {
      let changed = false;
      const next: PendingModes = { ...prev };
      if (prev.magnetMode && (acked.has(prev.magnetMode.commandId) || now > prev.magnetMode.expiresAt)) {
        delete next.magnetMode;
        changed = true;
      }
      if (prev.stayInDrawing && (acked.has(prev.stayInDrawing.commandId) || now > prev.stayInDrawing.expiresAt)) {
        delete next.stayInDrawing;
        changed = true;
      }
      if (prev.activeEmoji && (acked.has(prev.activeEmoji.commandId) || now > prev.activeEmoji.expiresAt)) {
        delete next.activeEmoji;
        changed = true;
      }
      if (prev.drawingsLocked && (acked.has(prev.drawingsLocked.commandId) || now > prev.drawingsLocked.expiresAt)) {
        delete next.drawingsLocked;
        changed = true;
      }
      if (prev.drawingsHidden && (acked.has(prev.drawingsHidden.commandId) || now > prev.drawingsHidden.expiresAt)) {
        delete next.drawingsHidden;
        changed = true;
      }
      return changed ? next : prev;
    });
  }, [snap]);

  const effectiveMagnetMode = pendingModes.magnetMode?.value ?? snap?.magnetMode ?? "off";
  const effectiveStayInDrawing = pendingModes.stayInDrawing?.value ?? snap?.stayInDrawing ?? false;
  const effectiveActiveEmoji = pendingModes.activeEmoji?.value ?? snap?.activeEmoji ?? (EMOJI_CHOICES[0] ?? "🎯");
  const effectiveDrawingsLocked = pendingModes.drawingsLocked?.value ?? Boolean(snap?.drawingsLocked);
  const effectiveDrawingsHidden = pendingModes.drawingsHidden?.value ?? Boolean(snap?.drawingsHidden);
  const effectiveDrawingsHiddenRef = useRef(effectiveDrawingsHidden);
  effectiveDrawingsHiddenRef.current = effectiveDrawingsHidden;

  const effectiveToolStyles = useMemo(
    () => ({
      ...(snap?.toolStyles ?? {}),
      ...(pendingToolStyles?.styles ?? {}),
    }),
    [snap?.toolStyles, pendingToolStyles],
  );

  const favPrefs = useMemo<SyncFavoritesPrefs>(() => {
    const base = snap?.favorites;
    return {
      tools: pendingFav?.tools ?? (base?.tools?.length ? base.tools : [...DEFAULT_FAVORITES]),
      visible: pendingFav?.fav?.visible ?? base?.visible ?? DEFAULT_REMOTE_FAV_UI.visible,
      vertical: pendingFav?.fav?.vertical ?? base?.vertical ?? DEFAULT_REMOTE_FAV_UI.vertical,
      compact: pendingFav?.fav?.compact ?? base?.compact ?? DEFAULT_REMOTE_FAV_UI.compact,
      autoHide: pendingFav?.fav?.autoHide ?? base?.autoHide ?? DEFAULT_REMOTE_FAV_UI.autoHide,
      pos: pendingFav?.fav && "pos" in pendingFav.fav ? (pendingFav.fav.pos ?? null) : (base?.pos ?? DEFAULT_REMOTE_FAV_UI.pos),
    };
  }, [snap?.favorites, pendingFav]);

  const mergedDrawings = useMemo(
    () => mergeRemoteDrawings(snap?.drawings ?? [], snap?.symbol ?? "", pendingDrawingOps, dragDraftRef.current),
    [snap?.drawings, snap?.symbol, pendingDrawingOps],
  );

  const syncDrawingsNow = useCallback(() => {
    const sym = symbolRef.current;
    const base = stateRef.current?.symbol === sym ? (stateRef.current?.drawings ?? []) : [];
    const merged = mergeRemoteDrawings(base, sym, pendingDrawingOpsRef.current, dragDraftRef.current);
    primitiveRef.current?.set({
      drawings: merged,
      selectedId: selectedDrawingIdRef.current,
      hidden: effectiveDrawingsHiddenRef.current,
    });
    primitiveRef.current?.repaint();
  }, []);
  syncDrawingsNowRef.current = syncDrawingsNow;

  useEffect(() => {
    syncDrawingsNow();
  }, [syncDrawingsNow, mergedDrawings, selectedDrawingId, effectiveDrawingsHidden]);

  const setRemoteTool = useCallback((t: ActiveTool) => {
    activeToolRef.current = t;
    setActiveToolState(t);
    controllerRef.current?.cancel(t);
  }, []);

  const selectRemoteDrawing = useCallback(
    (id: string | null) => {
      selectedDrawingIdRef.current = id;
      setSelectedDrawingIdState(id);
      syncDrawingsNow();
    },
    [syncDrawingsNow],
  );

  const addRemoteDrawing = useCallback(
    (targetSym: string, drawing: DrawingObject) => {
      const commandId = createSyncCommandId();
      const next = [...pendingDrawingOpsRef.current, { commandId, kind: "add" as const, symbol: targetSym, drawing, sentAt: Date.now() }];
      pendingDrawingOpsRef.current = next;
      setPendingDrawingOps(next);
      syncDrawingsNow();
      sendTrackedControl({ type: "add-drawing", symbol: targetSym, drawing }, commandId);
    },
    [sendTrackedControl, syncDrawingsNow],
  );

  const updateRemoteDrawing = useCallback(
    (targetSym: string, id: string, patch: Partial<DrawingObject>, record = false) => {
      if (!record) {
        const base =
          dragDraftRef.current?.id === id && dragDraftRef.current?.symbol === targetSym
            ? dragDraftRef.current.drawing
            : mergeRemoteDrawings(
                stateRef.current?.symbol === targetSym ? (stateRef.current?.drawings ?? []) : [],
                targetSym,
                pendingDrawingOpsRef.current,
                dragDraftRef.current,
              ).find((x) => x.id === id);
        if (!base) return;
        const updated: DrawingObject = { ...base, ...patch };
        const now = Date.now();
        const beganHistory =
          dragDraftRef.current?.id === id ? dragDraftRef.current.beganHistory : pendingBeginHistoryRef.current;
        pendingBeginHistoryRef.current = false;
        const prevSentAt = dragDraftRef.current?.id === id ? dragDraftRef.current.lastSentAt : 0;
        const shouldSend = now - prevSentAt >= 220;
        dragDraftRef.current = {
          symbol: targetSym,
          id,
          drawing: updated,
          beganHistory: shouldSend ? false : beganHistory,
          lastSentAt: shouldSend ? now : prevSentAt,
        };
        syncDrawingsNow();
        if (shouldSend) {
          sendTrackedControl({
            type: "update-drawing",
            symbol: targetSym,
            id,
            patch,
            record: false,
            beginHistory: beganHistory,
          });
        }
        return;
      }
      const commandId = createSyncCommandId();
      const beganHistory = pendingBeginHistoryRef.current;
      pendingBeginHistoryRef.current = false;
      const next = [
        ...pendingDrawingOpsRef.current,
        { commandId, kind: "update" as const, symbol: targetSym, drawingId: id, patch, sentAt: Date.now() },
      ];
      pendingDrawingOpsRef.current = next;
      setPendingDrawingOps(next);
      syncDrawingsNow();
      sendTrackedControl(
        {
          type: "update-drawing",
          symbol: targetSym,
          id,
          patch,
          record: true,
          beginHistory: beganHistory,
        },
        commandId,
      );
    },
    [sendTrackedControl, syncDrawingsNow],
  );

  const flushDragDraft = useCallback(
    (targetSym: string, id: string) => {
      const draft = dragDraftRef.current;
      if (!draft || draft.symbol !== targetSym || draft.id !== id) return;
      dragDraftRef.current = null;
      const commandId = createSyncCommandId();
      const finalPatch: Partial<DrawingObject> = { points: draft.drawing.points };
      const next = [
        ...pendingDrawingOpsRef.current,
        { commandId, kind: "update" as const, symbol: targetSym, drawingId: id, patch: finalPatch, sentAt: Date.now() },
      ];
      pendingDrawingOpsRef.current = next;
      setPendingDrawingOps(next);
      syncDrawingsNow();
      sendTrackedControl(
        {
          type: "update-drawing",
          symbol: targetSym,
          id,
          patch: finalPatch,
          record: true,
          beginHistory: draft.beganHistory,
        },
        commandId,
      );
    },
    [sendTrackedControl, syncDrawingsNow],
  );
  flushDragDraftRef.current = flushDragDraft;

  const removeRemoteDrawing = useCallback(
    (targetSym: string, id: string) => {
      if (selectedDrawingIdRef.current === id) {
        selectedDrawingIdRef.current = null;
        setSelectedDrawingIdState(null);
      }
      if (dragDraftRef.current?.id === id) dragDraftRef.current = null;
      const commandId = createSyncCommandId();
      const next = [
        ...pendingDrawingOpsRef.current,
        { commandId, kind: "remove" as const, symbol: targetSym, drawingId: id, sentAt: Date.now() },
      ];
      pendingDrawingOpsRef.current = next;
      setPendingDrawingOps(next);
      syncDrawingsNow();
      sendTrackedControl({ type: "remove-drawing", symbol: targetSym, drawingId: id }, commandId);
    },
    [sendTrackedControl, syncDrawingsNow],
  );

  const removeRemoteTempDrawings = useCallback(
    (targetSym: string) => {
      const base = stateRef.current?.symbol === targetSym ? (stateRef.current?.drawings ?? []) : [];
      const merged = mergeRemoteDrawings(base, targetSym, pendingDrawingOpsRef.current, dragDraftRef.current);
      const temps = merged.filter((d) => d.temp);
      if (temps.length === 0) return;
      const tempIds = new Set(temps.map((t) => t.id));
      const nextOps = pendingDrawingOpsRef.current.filter(
        (op) => !(op.kind === "add" && op.symbol === targetSym && tempIds.has(op.drawing.id)),
      );
      for (const t of temps) {
        const commandId = createSyncCommandId();
        nextOps.push({ commandId, kind: "remove", symbol: targetSym, drawingId: t.id, sentAt: Date.now() });
        sendTrackedControl({ type: "remove-drawing", symbol: targetSym, drawingId: t.id }, commandId);
      }
      pendingDrawingOpsRef.current = nextOps;
      setPendingDrawingOps([...nextOps]);
      syncDrawingsNow();
    },
    [sendTrackedControl, syncDrawingsNow],
  );

  drawingControllerStoreRef.current = {
    drawings: snap?.symbol ? { [snap.symbol]: mergedDrawings } : {},
    activeDrawingTool: activeTool,
    selectedDrawingId,
    toolStyles: effectiveToolStyles,
    magnetMode: effectiveMagnetMode,
    stayInDrawing: effectiveStayInDrawing,
    activeEmoji: effectiveActiveEmoji,
    drawingsLocked: effectiveDrawingsLocked,
    drawingsHidden: effectiveDrawingsHidden,
    selectingBar: false,
    addDrawing: addRemoteDrawing,
    updateDrawing: updateRemoteDrawing,
    beginDrawingEdit: (targetSym) => {
      if (dragDraftRef.current && dragDraftRef.current.symbol === targetSym) {
        dragDraftRef.current.beganHistory = true;
      } else {
        pendingBeginHistoryRef.current = true;
      }
    },
    removeDrawing: removeRemoteDrawing,
    removeTempDrawings: removeRemoteTempDrawings,
    undoDrawing: (targetSym) => {
      sendTrackedControl({ type: "undo-drawing", symbol: targetSym });
    },
    redoDrawing: (targetSym) => {
      sendTrackedControl({ type: "redo-drawing", symbol: targetSym });
    },
    selectDrawing: selectRemoteDrawing,
    setActiveDrawingTool: setRemoteTool,
    setSelectingBar: () => {},
    setScale: () => {
      if (viewModeRef.current === "sync") setViewMode("free");
    },
  };

  editTextCbRef.current = (id: string) => {
    const proj = projRef.current;
    const sym = symbolRef.current;
    if (!proj || !sym) return;
    const base = stateRef.current?.symbol === sym ? (stateRef.current?.drawings ?? []) : [];
    const d = mergeRemoteDrawings(base, sym, pendingDrawingOpsRef.current, dragDraftRef.current).find((x) => x.id === id);
    const p = d && d.points[0] ? proj.toPt(d.points[0].time, d.points[0].price) : null;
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
  };

  editDrawingCbRef.current = (id: string) => {
    const proj = projRef.current;
    const sym = symbolRef.current;
    if (!proj || !sym) return;
    const base = stateRef.current?.symbol === sym ? (stateRef.current?.drawings ?? []) : [];
    const d = mergeRemoteDrawings(base, sym, pendingDrawingOpsRef.current, dragDraftRef.current).find((x) => x.id === id);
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
  };

  const commitRemoteText = (value: string) => {
    if (!textEdit || !snap?.symbol) return;
    const v = value.trim();
    if (!v) removeRemoteDrawing(snap.symbol, textEdit.id);
    else updateRemoteDrawing(snap.symbol, textEdit.id, { text: v }, true);
    setTextEdit(null);
  };

  const commitRemotePriceEdit = () => {
    if (!priceEdit || !snap?.symbol) return;
    const d = mergedDrawings.find((x) => x.id === priceEdit.id);
    if (!d) {
      setPriceEdit(null);
      return;
    }
    const nextPoints = d.points.map((pt, i) => {
      const parsed = parseFloat(priceEdit.values[i] ?? "");
      return Number.isFinite(parsed) ? { ...pt, price: snapPriceToTick(parsed, tickRef.current) } : pt;
    });
    updateRemoteDrawing(snap.symbol, priceEdit.id, { points: nextPoints }, true);
    setPriceEdit(null);
  };

  const updateRemoteFavorites = useCallback(
    (patch: { tools?: string[]; fav?: Partial<FavUI> }) => {
      const commandId = createSyncCommandId();
      const prev = pendingFavRef.current;
      const mergedTools = patch.tools ?? prev?.tools;
      const mergedFav = patch.fav ? { ...(prev?.fav ?? {}), ...patch.fav } : prev?.fav;
      const next = {
        commandId,
        tools: mergedTools,
        fav: mergedFav,
        expiresAt: Date.now() + 4_000,
      };
      pendingFavRef.current = next;
      setPendingFav(next);
      sendTrackedControl({ type: "set-favorites-prefs", tools: patch.tools, ui: patch.fav }, commandId);
    },
    [sendTrackedControl],
  );

  const toggleRemoteFavoriteTool = useCallback(
    (toolKey: string) => {
      if (!ITEM_BY_TOOL.has(toolKey)) return;
      const has = favPrefs.tools.includes(toolKey);
      const nextTools = has
        ? favPrefs.tools.filter((x) => x !== toolKey)
        : [...favPrefs.tools, toolKey];
      updateRemoteFavorites({ tools: nextTools });
    },
    [favPrefs.tools, updateRemoteFavorites],
  );

  const favController: FavoritesBarController = useMemo(
    () => ({
      visible: favPrefs.visible,
      vertical: favPrefs.vertical,
      compact: favPrefs.compact,
      autoHide: favPrefs.autoHide,
      pos: favPrefs.pos,
      favTools: favPrefs.tools,
      tool: activeTool,
      setTool: setRemoteTool,
      setFavUI: (patch) => updateRemoteFavorites({ fav: patch }),
      setFavorites: (tools) => updateRemoteFavorites({ tools }),
      resetFavorites: () => updateRemoteFavorites({ tools: [...DEFAULT_FAVORITES] }),
      toggleFavorite: toggleRemoteFavoriteTool,
    }),
    [favPrefs, activeTool, setRemoteTool, updateRemoteFavorites, toggleRemoteFavoriteTool],
  );

  const drawingToolbarStore: DrawingToolbarStore = useMemo(
    () => ({
      selectedDrawingId,
      drawings: mergedDrawings,
      globalLock: effectiveDrawingsLocked,
      updateDrawing: updateRemoteDrawing,
      removeDrawing: removeRemoteDrawing,
      cloneDrawing: (sym, id) => {
        const d = mergedDrawings.find((x) => x.id === id);
        if (!d) return;
        const barSec = barSecRef.current || 300;
        const copy: DrawingObject = {
          ...d,
          id: uid("drw"),
          locked: false,
          points: d.points.map((pt) => ({ time: pt.time + barSec * 3, price: pt.price })),
        };
        addRemoteDrawing(sym, copy);
        selectRemoteDrawing(copy.id);
      },
      addDrawing: addRemoteDrawing,
      selectDrawing: selectRemoteDrawing,
      setToolStyle: (tool, patch) => {
        const commandId = createSyncCommandId();
        setPendingToolStyles((cur) => ({
          commandId,
          expiresAt: Date.now() + 4_000,
          styles: {
            ...(cur?.styles ?? {}),
            [tool]: { ...(cur?.styles?.[tool] ?? {}), ...patch },
          },
        }));
        sendTrackedControl({ type: "set-tool-style", tool, patch }, commandId);
      },
      undoDrawing: (sym) => sendTrackedControl({ type: "undo-drawing", symbol: sym }),
    }),
    [
      selectedDrawingId,
      mergedDrawings,
      effectiveDrawingsLocked,
      updateRemoteDrawing,
      removeRemoteDrawing,
      addRemoteDrawing,
      selectRemoteDrawing,
      sendTrackedControl,
    ],
  );

  const setHostDrawingMode = useCallback(
    (patch: {
      magnetMode?: "off" | "weak" | "strong";
      stayInDrawing?: boolean;
      activeEmoji?: string;
      drawingsLocked?: boolean;
      drawingsHidden?: boolean;
    }) => {
      const expiresAt = Date.now() + 4_000;
      if (patch.magnetMode !== undefined) {
        const val = patch.magnetMode;
        const commandId = createSyncCommandId();
        setPendingModes((prev) => ({ ...prev, magnetMode: { value: val, commandId, expiresAt } }));
        sendTrackedControl({ type: "set-magnet-mode", mode: val }, commandId);
      }
      if (patch.stayInDrawing !== undefined) {
        const val = patch.stayInDrawing;
        const commandId = createSyncCommandId();
        setPendingModes((prev) => ({ ...prev, stayInDrawing: { value: val, commandId, expiresAt } }));
        sendTrackedControl({ type: "set-stay-in-drawing", stay: val }, commandId);
      }
      if (patch.activeEmoji !== undefined) {
        const val = patch.activeEmoji;
        const commandId = createSyncCommandId();
        setPendingModes((prev) => ({ ...prev, activeEmoji: { value: val, commandId, expiresAt } }));
        sendTrackedControl({ type: "set-active-emoji", emoji: val }, commandId);
      }
      if (patch.drawingsLocked !== undefined) {
        const val = patch.drawingsLocked;
        const commandId = createSyncCommandId();
        setPendingModes((prev) => ({ ...prev, drawingsLocked: { value: val, commandId, expiresAt } }));
        sendTrackedControl({ type: "set-drawings-locked", locked: val }, commandId);
      }
      if (patch.drawingsHidden !== undefined) {
        const val = patch.drawingsHidden;
        const commandId = createSyncCommandId();
        setPendingModes((prev) => ({ ...prev, drawingsHidden: { value: val, commandId, expiresAt } }));
        sendTrackedControl({ type: "set-drawings-hidden", hidden: val }, commandId);
      }
    },
    [sendTrackedControl],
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

  const dockFavoritesAtTop = !compactDock && favPrefs.visible && !favPrefs.vertical && !favPrefs.pos;
  const stageCursor =
    activeTool === "eraser"
      ? "pointer"
      : activeTool !== "cursor" && !isCursorTool(activeTool)
        ? "crosshair"
        : undefined;

  return (
    <div
      className="tv-root bt-remote-root relative flex h-[100dvh] w-screen flex-col overflow-hidden select-none transition-colors duration-200"
      data-tv-theme={resolvedTheme}
      style={{
        backgroundColor: surfaceBg,
        color: pal.darkBg ? "#ffffff" : "#15130f",
        fontFamily: '-apple-system, "SF Pro Text", "SF Pro Display", Inter, system-ui, sans-serif',
      }}
    >
      {/* Dedicated Top Header Bar — keeps controls & TF switcher above chart without overlapping price labels */}
      {hasInitialSnap && (
        <header
          data-testid="remote-top-header"
          data-remote-top-popover
          className={`relative z-30 flex flex-none items-center justify-between gap-1.5 border-b px-2.5 pb-1.5 backdrop-blur-xl sm:px-3 ${
            pal.darkBg
              ? "border-white/[0.08] bg-[#0B0B0F]/90 text-white"
              : "border-black/[0.08] bg-[#faf7f2]/92 text-[#15130f]"
          }`}
          style={{
            paddingTop: "calc(env(safe-area-inset-top) + 6px)",
          }}
        >
          {/* Left: Connection/Symbol status + desktop symbol dropdown */}
          <div className="flex min-w-0 items-center gap-1.5">
            <div className="relative min-w-0">
              <button
                type="button"
                onClick={() => {
                  setStatusPopoverOpen((o) => !o);
                  setReadOnlyTooltipOpen(false);
                  setTfMenuOpen(false);
                  setSymMenuOpen(false);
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
                className={`flex h-8 max-w-[168px] sm:max-w-none items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-medium transition active:scale-[0.97] ${
                  pal.darkBg
                    ? "border-white/[0.1] bg-white/[0.06] text-white/95"
                    : "border-black/[0.1] bg-black/[0.04] text-[#15130f]"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full shrink-0 ${conn === "reconnecting" ? "animate-pulse" : ""}`}
                  style={{
                    backgroundColor:
                      conn === "connected" ? "#30D158" : conn === "reconnecting" ? "#F59E0B" : "#F87171",
                  }}
                />
                <span className="truncate whitespace-nowrap font-semibold tracking-[-0.01em]">
                  {snap.symbol}
                  <span className="hidden sm:inline font-medium opacity-75"> · {snap.timeframe}</span>
                  {lastCandle ? (
                    <span className="font-medium tabular-nums opacity-70"> · {lastPriceStr}</span>
                  ) : null}
                </span>
                {conn === "disconnected" && (
                  <span className="hidden sm:inline shrink-0 text-[11px] font-normal opacity-60">Reconnecting…</span>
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
                  className="absolute left-0 top-[calc(100%+8px)] z-50 w-[240px] rounded-[16px] border border-white/[0.08] bg-[#141418]/95 px-3.5 py-3 text-[12px] text-white/92 shadow-[0_16px_42px_rgba(0,0,0,0.55)] backdrop-blur-2xl"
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

            {pairedSymbols.length > 1 && (
              <div ref={symMenuRef} className="relative hidden sm:block">
                <button
                  type="button"
                  onClick={() => {
                    setSymMenuOpen((o) => !o);
                    setTfMenuOpen(false);
                    setStatusPopoverOpen(false);
                  }}
                  aria-expanded={symMenuOpen}
                  aria-label="Switch instrument"
                  className={`flex h-8 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-semibold transition active:scale-[0.97] ${
                    pal.darkBg
                      ? "border-white/[0.1] bg-white/[0.05] text-white/85 hover:bg-white/[0.09]"
                      : "border-black/[0.1] bg-black/[0.04] text-[#15130f]/85 hover:bg-black/[0.08]"
                  }`}
                >
                  <span>Switch</span>
                  <I name="chevDown" size={11} />
                </button>
                {symMenuOpen && (
                  <div className="tv-menu" role="menu" style={{ left: 0, top: "calc(100% + 6px)", minWidth: 140 }}>
                    {pairedSymbols.map((sym) => (
                      <button
                        key={sym}
                        type="button"
                        role="menuitemradio"
                        aria-checked={snap.symbol === sym}
                        className={`tv-menu-item${snap.symbol === sym ? " is-active" : ""}`}
                        onClick={() => {
                          setSymMenuOpen(false);
                          send({ type: "switch-instrument", symbol: sym });
                        }}
                      >
                        <span>{sym}</span>
                        {snap.symbol === sym && <I name="check" size={14} />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Website-identical Timeframe Switcher */}
            <div ref={tfMenuRef} data-testid="remote-tf-switcher" className="relative flex items-center">
              {/* Desktop quick TF strip + grouped dropdown */}
              <div className="hidden md:flex items-center gap-0.5 rounded-full border border-black/10 dark:border-white/[0.09] px-1 py-0.5">
                {QUICK_TF.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    data-testid={`remote-tf-quick-${tf}`}
                    aria-pressed={snap.timeframe === tf}
                    onClick={() => {
                      setTfMenuOpen(false);
                      send({ type: "set-timeframe", timeframe: tf });
                    }}
                    className={`h-7 rounded-full px-2 text-[11.5px] font-semibold transition ${
                      snap.timeframe === tf
                        ? "bg-[#2962ff] text-white"
                        : pal.darkBg
                          ? "text-white/70 hover:bg-white/[0.08] hover:text-white"
                          : "text-[#15130f]/75 hover:bg-black/[0.06] hover:text-[#15130f]"
                    }`}
                  >
                    {tf}
                  </button>
                ))}
                {!QUICK_TF.includes(snap.timeframe) && (
                  <span className="h-7 inline-flex items-center rounded-full bg-[#2962ff] px-2 text-[11.5px] font-semibold text-white">
                    {snap.timeframe}
                  </span>
                )}
                <button
                  type="button"
                  data-testid="remote-tf-dropdown-trigger"
                  aria-label="All timeframes"
                  aria-expanded={tfMenuOpen}
                  onClick={() => {
                    setTfMenuOpen((o) => !o);
                    setControlsDrawerOpen(false);
                    setTfSheetOpen(false);
                    setStatusPopoverOpen(false);
                  }}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    tfMenuOpen
                      ? "bg-[#2962ff]/20 text-[#2962ff]"
                      : pal.darkBg
                        ? "text-white/70 hover:bg-white/[0.08] hover:text-white"
                        : "text-[#15130f]/70 hover:bg-black/[0.06] hover:text-[#15130f]"
                  }`}
                >
                  <I name="chevDown" size={12} />
                </button>
              </div>

              {tfMenuOpen && (
                <div
                  className="tv-menu"
                  role="menu"
                  aria-label="Intervals"
                  style={{ left: 0, top: "calc(100% + 6px)", minWidth: 185, maxHeight: "70vh", overflowY: "auto" }}
                >
                  {TF_GROUPS.map((g, gi) => (
                    <div key={g.title}>
                      {gi > 0 && <div className="tv-sep-h" />}
                      <div className="tv-menu-h">{g.title}</div>
                      {g.items.map((tf) => (
                        <button
                          key={tf}
                          type="button"
                          role="menuitemradio"
                          aria-checked={snap.timeframe === tf}
                          data-testid={`remote-tf-${tf}`}
                          className={`tv-menu-item${snap.timeframe === tf ? " is-active" : ""}`}
                          onClick={() => {
                            setTfMenuOpen(false);
                            send({ type: "set-timeframe", timeframe: tf });
                          }}
                        >
                          <span>{tfName(tf)}</span>
                          <span className="text-[11px] opacity-60">{tf}</span>
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}

              {/* Compact/Mobile interval trigger */}
              <button
                type="button"
                data-testid="remote-tf-trigger"
                aria-label={`Interval ${snap.timeframe}`}
                aria-expanded={tfSheetOpen}
                onClick={() => {
                  setTfSheetOpen(true);
                  setControlsDrawerOpen(false);
                  setToolsSheetOpen(false);
                  setStatusPopoverOpen(false);
                }}
                className={`flex md:hidden h-8 items-center gap-1 rounded-full border px-2.5 text-[12px] font-semibold transition active:scale-[0.96] ${
                  tfSheetOpen
                    ? "border-sky-400/50 bg-sky-500/20 text-sky-300"
                    : pal.darkBg
                      ? "border-white/[0.1] bg-white/[0.06] text-white/92"
                      : "border-black/[0.1] bg-black/[0.05] text-[#15130f]"
                }`}
              >
                <span>{snap.timeframe}</span>
                <I name="chevDown" size={11} />
              </button>
            </div>
          </div>

          {/* Right: Drawing tools, Favorites toggle, Undo/Redo, Read-only badge, Free Pan */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid="remote-fav-toggle"
              aria-pressed={favPrefs.visible}
              aria-label={favPrefs.visible ? "Hide favorites bar" : "Show favorites bar"}
              title={favPrefs.visible ? "Hide favorites bar" : "Show favorites bar"}
              onClick={() => updateRemoteFavorites({ fav: { visible: !favPrefs.visible } })}
              className={`flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-[0.96] ${
                favPrefs.visible
                  ? "border-amber-400/45 bg-amber-400/18 text-amber-300"
                  : pal.darkBg
                    ? "border-white/[0.1] bg-white/[0.05] text-white/70"
                    : "border-black/[0.1] bg-black/[0.04] text-[#15130f]/70"
              }`}
            >
              <I name="star" size={15} filled={favPrefs.visible} />
            </button>

            <button
              type="button"
              data-testid="remote-tools-toggle"
              aria-expanded={toolsSheetOpen}
              aria-label="Drawing tools & favorites settings"
              title="Drawing tools & settings"
              onClick={() => {
                setToolsSheetOpen((o) => !o);
                setControlsDrawerOpen(false);
                setTfSheetOpen(false);
                setChecklistDrawerOpen(false);
              }}
              className={`flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-[0.96] ${
                toolsSheetOpen || (activeTool !== "cursor" && !isCursorTool(activeTool))
                  ? "border-[#2962ff]/55 bg-[#2962ff]/20 text-sky-300"
                  : pal.darkBg
                    ? "border-white/[0.1] bg-white/[0.05] text-white/80"
                    : "border-black/[0.1] bg-black/[0.04] text-[#15130f]/80"
              }`}
            >
              <I name={ITEM_BY_TOOL.get(activeTool ?? "cursor")?.icon ?? "trend"} size={15} />
            </button>

            <button
              type="button"
              aria-label="Undo drawing"
              title="Undo drawing"
              onClick={() => snap.symbol && sendTrackedControl({ type: "undo-drawing", symbol: snap.symbol })}
              className={`hidden sm:flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-[0.96] ${
                pal.darkBg
                  ? "border-white/[0.1] bg-white/[0.05] text-white/80 hover:bg-white/[0.09]"
                  : "border-black/[0.1] bg-black/[0.04] text-[#15130f]/80 hover:bg-black/[0.08]"
              }`}
            >
              <I name="undo" size={15} />
            </button>
            <button
              type="button"
              aria-label="Redo drawing"
              title="Redo drawing"
              onClick={() => snap.symbol && sendTrackedControl({ type: "redo-drawing", symbol: snap.symbol })}
              className={`hidden sm:flex h-8 w-8 items-center justify-center rounded-full border transition active:scale-[0.96] ${
                pal.darkBg
                  ? "border-white/[0.1] bg-white/[0.05] text-white/80 hover:bg-white/[0.09]"
                  : "border-black/[0.1] bg-black/[0.04] text-[#15130f]/80 hover:bg-black/[0.08]"
              }`}
            >
              <I name="redo" size={15} />
            </button>

            {!ordersAllowed && (
              <div className="relative shrink-0">
                <button
                  type="button"
                  data-testid="remote-orders-disabled"
                  onClick={() => {
                    setReadOnlyTooltipOpen((o) => !o);
                    setStatusPopoverOpen(false);
                  }}
                  aria-label="View & draw sync: order placement is on desktop"
                  className={`flex h-8 items-center gap-1 rounded-full border px-2 text-[11px] font-medium transition active:scale-[0.96] ${
                    pal.darkBg
                      ? "border-white/[0.08] bg-white/[0.03] text-white/55 hover:text-white/80"
                      : "border-black/[0.08] bg-black/[0.03] text-[#15130f]/60 hover:text-[#15130f]"
                  }`}
                >
                  <ResolveRemoteIcon name="lock" size={12} />
                  <span className="hidden lg:inline">Read-only</span>
                </button>
                {readOnlyTooltipOpen && (
                  <div
                    role="tooltip"
                    className="absolute right-0 top-[calc(100%+8px)] z-50 w-max max-w-[220px] rounded-[12px] border border-white/[0.08] bg-[#141418]/95 px-3 py-2 text-[11.5px] font-medium text-white/85 shadow-[0_12px_32px_rgba(0,0,0,0.5)] backdrop-blur-2xl"
                  >
                    Order placement stays on desktop host
                  </div>
                )}
              </div>
            )}

            {conn !== "ended" && (
              <button
                type="button"
                onClick={handleToggleViewMode}
                aria-pressed={viewMode === "free"}
                aria-label={viewMode === "free" ? "Re-sync view" : "Free pan"}
                title={viewMode === "free" ? "Re-sync view" : "Free pan"}
                data-testid="remote-view-toggle"
                className={`flex h-8 min-w-[32px] items-center justify-center rounded-full border px-2.5 transition active:scale-[0.96] ${
                  viewMode === "free"
                    ? "border-[#EAB308]/55 bg-[#EAB308]/20 text-[#FDE047]"
                    : pal.darkBg
                      ? "border-white/[0.1] bg-white/[0.06] text-white/85 hover:bg-white/[0.1]"
                      : "border-black/[0.1] bg-black/[0.05] text-[#15130f]/85 hover:bg-black/[0.09]"
                }`}
              >
                <ResolveRemoteIcon name="hand" size={15} />
                <span className="sr-only">{viewMode === "free" ? "Re-sync" : "Free Pan"}</span>
              </button>
            )}
          </div>
        </header>
      )}

      {/* Desktop Favorites Bar docked right above chart stage — 1:1 with host prefs */}
      {hasInitialSnap && dockFavoritesAtTop && (
        <div
          className={`flex-none border-b px-2 py-0.5 ${
            pal.darkBg ? "border-white/[0.08] bg-[#0B0B0F]" : "border-black/[0.08] bg-[#faf7f2]"
          }`}
        >
          <FavoritesBar
            docked
            controller={favController}
            onBrowseTools={() => setToolsSheetOpen(true)}
          />
        </div>
      )}

      {/* Full-bleed edge-to-edge chart viewport */}
      <div
        className="tv-chart-wrap relative flex-1 min-h-0 w-full overflow-hidden"
        style={stageCursor ? { cursor: stageCursor } : undefined}
        onPointerDownCapture={(e) => {
          panActiveRef.current = true;
          panStartRef.current = { x: e.clientX, y: e.clientY };
          wakeDock();
          if (!(e.target as HTMLElement | null)?.closest("[data-remote-top-popover]")) {
            setStatusPopoverOpen(false);
            setReadOnlyTooltipOpen(false);
            setTfMenuOpen(false);
            setSymMenuOpen(false);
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
          <div ref={containerRef} className="tv-chart-canvas h-full w-full" />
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

        {/* Mobile/floating Favorites Bar + Drawing Properties Bar + Inline Editors */}
        {hasInitialSnap && favPrefs.visible && !dockFavoritesAtTop && (
          <FavoritesBar
            controller={favController}
            onBrowseTools={() => setToolsSheetOpen(true)}
          />
        )}

        {hasInitialSnap && snap.symbol && (
          <DrawingToolbar symbol={snap.symbol} store={drawingToolbarStore} />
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
              commitRemoteText(e.target.value);
            }}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Escape") {
                e.preventDefault();
                setTextEdit(null);
                if (!textEdit.value && snap?.symbol) removeRemoteDrawing(snap.symbol, textEdit.id);
              } else if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                commitRemoteText((e.target as HTMLTextAreaElement).value);
              }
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
              else if (e.key === "Enter") {
                e.preventDefault();
                commitRemotePriceEdit();
              }
            }}
          >
            <div className="ej-coord-head">
              <span>{priceEdit.title} · Coordinates</span>
              <button type="button" onClick={() => setPriceEdit(null)} aria-label="Close">
                <I name="close" size={14} />
              </button>
            </div>
            {priceEdit.labels.map((lbl, idx) => (
              <div key={idx} className="ej-coord-row">
                <label>{lbl}</label>
                <input
                  autoFocus={idx === 0}
                  type="number"
                  step={tickRef.current || 0.25}
                  value={priceEdit.values[idx] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPriceEdit((prev) =>
                      prev ? { ...prev, values: prev.values.map((old, j) => (j === idx ? v : old)) } : null,
                    );
                  }}
                />
              </div>
            ))}
            <div className="ej-coord-actions">
              <button type="button" className="tv-btn" style={{ padding: "0 10px", height: 28 }} onClick={() => setPriceEdit(null)}>
                Cancel
              </button>
              <button type="button" className="tv-btn primary" style={{ padding: "0 12px", height: 28 }} onClick={commitRemotePriceEdit}>
                Apply
              </button>
            </div>
          </div>
        )}

        {/* Open position live strip (1:1 with host open position + unrealized P&L + Live Coach R) */}
        {hasInitialSnap && openPositionQty > 0 && conn !== "ended" && (
          <div
            data-testid="remote-position-strip"
            style={{ top: "10px", left: "12px" }}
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
            style={{ top: "10px", left: "12px" }}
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

        {/* Single-instrument SMT hint (left-aligned, never overlaps right price scale) */}
        {showSingleInstrumentSmtHint && openPositionQty === 0 && !closedReview && conn !== "ended" && (
          <div
            data-testid="remote-smt-hint"
            style={{ top: "10px", left: "12px" }}
            className={`pointer-events-none absolute z-20 rounded-full border px-2.5 py-1 text-[10.5px] font-medium backdrop-blur-xl ${pillGlass}`}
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

            {/* Timeframe Switch — all 16 intervals matching website */}
            <div className="mt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Timeframe</div>
              <div className="mt-1.5 grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                {TIMEFRAMES.map((tf) => {
                  const active = snap.timeframe === tf;
                  return (
                    <button
                      key={tf}
                      type="button"
                      data-testid={`remote-tf-${tf}`}
                      onClick={() => send({ type: "set-timeframe", timeframe: tf })}
                      className={`h-9 rounded-xl border text-[11.5px] font-semibold transition active:scale-[0.97] ${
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
                  setTfSheetOpen(false);
                  setToolsSheetOpen(false);
                  setTfMenuOpen(false);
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

      {/* Compact Interval MobileSheet (mirrors website TopToolbar groups) */}
      {hasInitialSnap && (
        <MobileSheet open={tfSheetOpen} onClose={() => setTfSheetOpen(false)} title="Interval">
          {TF_GROUPS.map((g) => (
            <div key={g.title}>
              <div className="ej-sheet-h">{g.title}</div>
              {g.items.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  role="menuitemradio"
                  aria-checked={snap.timeframe === tf}
                  data-testid={`remote-tf-${tf}`}
                  className={`ej-sheet-row${snap.timeframe === tf ? " is-on" : ""}`}
                  onClick={() => {
                    setTfSheetOpen(false);
                    send({ type: "set-timeframe", timeframe: tf });
                  }}
                >
                  <span>{tfName(tf)}</span>
                  {snap.timeframe === tf && <I name="check" size={16} />}
                </button>
              ))}
            </div>
          ))}
        </MobileSheet>
      )}

      {/* Drawing Tools & Favorites Manager Sheet (mirrors LeftToolbar + Favorites Settings) */}
      {hasInitialSnap && (
        <MobileSheet
          open={toolsSheetOpen}
          onClose={() => setToolsSheetOpen(false)}
          title="Drawing Tools"
        >
          <div style={{ padding: "8px 16px 24px", display: "grid", gap: 14 }}>
            {/* Quick Mode & Drawing Actions */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
              <button
                type="button"
                className={`ej-sheet-row${effectiveMagnetMode !== "off" ? " is-on" : ""}`}
                style={{ justifyContent: "center", flexDirection: "column", height: 54, borderRadius: 12, border: "1px solid var(--tv-hair)", padding: 4, gap: 3, fontSize: 11 }}
                onClick={() => {
                  const next = effectiveMagnetMode === "off" ? "weak" : effectiveMagnetMode === "weak" ? "strong" : "off";
                  setHostDrawingMode({ magnetMode: next });
                }}
              >
                <I name="magnet" size={16} filled={effectiveMagnetMode === "strong"} />
                <span>Mag: {effectiveMagnetMode}</span>
              </button>
              <button
                type="button"
                className={`ej-sheet-row${effectiveStayInDrawing ? " is-on" : ""}`}
                style={{ justifyContent: "center", flexDirection: "column", height: 54, borderRadius: 12, border: "1px solid var(--tv-hair)", padding: 4, gap: 3, fontSize: 11 }}
                onClick={() => setHostDrawingMode({ stayInDrawing: !effectiveStayInDrawing })}
              >
                <I name="pin" size={16} filled={effectiveStayInDrawing} />
                <span>Keep tool</span>
              </button>
              <button
                type="button"
                className={`ej-sheet-row${effectiveDrawingsLocked ? " is-on" : ""}`}
                style={{ justifyContent: "center", flexDirection: "column", height: 54, borderRadius: 12, border: "1px solid var(--tv-hair)", padding: 4, gap: 3, fontSize: 11 }}
                onClick={() => setHostDrawingMode({ drawingsLocked: !effectiveDrawingsLocked })}
              >
                <I name={effectiveDrawingsLocked ? "lock" : "unlock"} size={16} filled={effectiveDrawingsLocked} />
                <span>{effectiveDrawingsLocked ? "Locked" : "Lock"}</span>
              </button>
              <button
                type="button"
                className={`ej-sheet-row${effectiveDrawingsHidden ? " is-on" : ""}`}
                style={{ justifyContent: "center", flexDirection: "column", height: 54, borderRadius: 12, border: "1px solid var(--tv-hair)", padding: 4, gap: 3, fontSize: 11 }}
                onClick={() => setHostDrawingMode({ drawingsHidden: !effectiveDrawingsHidden })}
              >
                <I name={effectiveDrawingsHidden ? "eyeOff" : "eye"} size={16} filled={effectiveDrawingsHidden} />
                <span>{effectiveDrawingsHidden ? "Hidden" : "Hide"}</span>
              </button>
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                className="tv-btn"
                style={{ flex: 1, height: 38 }}
                onClick={() => snap.symbol && sendTrackedControl({ type: "undo-drawing", symbol: snap.symbol })}
              >
                <I name="undo" size={15} /> Undo
              </button>
              <button
                type="button"
                className="tv-btn"
                style={{ flex: 1, height: 38 }}
                onClick={() => snap.symbol && sendTrackedControl({ type: "redo-drawing", symbol: snap.symbol })}
              >
                <I name="redo" size={15} /> Redo
              </button>
              <button
                type="button"
                className="tv-btn"
                style={{ flex: 1, height: 38, color: "var(--tv-dn)" }}
                onClick={() => {
                  const sym = snap.symbol;
                  if (!sym) return;
                  const commandId = createSyncCommandId();
                  const next = [
                    ...pendingDrawingOpsRef.current,
                    { commandId, kind: "clear" as const, symbol: sym, sentAt: Date.now() },
                  ];
                  pendingDrawingOpsRef.current = next;
                  setPendingDrawingOps(next);
                  syncDrawingsNow();
                  sendTrackedControl({ type: "clear-drawings", symbol: sym }, commandId);
                  setToolsSheetOpen(false);
                  toast({ kind: "info", text: "Drawings cleared" });
                }}
              >
                <I name="trash" size={15} /> Clear
              </button>
            </div>

            {/* Favorites Bar settings synced with host */}
            <div style={{ borderTop: "1px solid var(--tv-hair)", paddingTop: 10 }}>
              <div className="ej-sheet-h" style={{ paddingLeft: 0 }}>Favorites bar</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                <button
                  type="button"
                  className={`tv-btn${favPrefs.visible ? " primary" : ""}`}
                  onClick={() => updateRemoteFavorites({ fav: { visible: !favPrefs.visible } })}
                >
                  {favPrefs.visible ? "Visible" : "Hidden"}
                </button>
                <button
                  type="button"
                  className={`tv-btn${!favPrefs.compact ? " primary" : ""}`}
                  onClick={() => updateRemoteFavorites({ fav: { compact: !favPrefs.compact } })}
                >
                  Labels {!favPrefs.compact ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  className={`tv-btn${favPrefs.vertical ? " primary" : ""}`}
                  onClick={() => updateRemoteFavorites({ fav: { vertical: !favPrefs.vertical } })}
                >
                  {favPrefs.vertical ? "Vertical" : "Horizontal"}
                </button>
                <button
                  type="button"
                  className={`tv-btn${favPrefs.autoHide ? " primary" : ""}`}
                  onClick={() => updateRemoteFavorites({ fav: { autoHide: !favPrefs.autoHide } })}
                >
                  Auto-hide {favPrefs.autoHide ? "On" : "Off"}
                </button>
              </div>
            </div>

            {/* Emoji stamp picker synced with host */}
            <div style={{ borderTop: "1px solid var(--tv-hair)", paddingTop: 10 }}>
              <div className="ej-sheet-h" style={{ paddingLeft: 0 }}>Emoji stamp</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 6 }}>
                {EMOJI_CHOICES.map((em) => (
                  <button
                    key={em}
                    type="button"
                    aria-label={`Emoji ${em}`}
                    aria-pressed={effectiveActiveEmoji === em}
                    onClick={() => {
                      setHostDrawingMode({ activeEmoji: em });
                      setRemoteTool("emoji");
                      setToolsSheetOpen(false);
                    }}
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 10,
                      border: effectiveActiveEmoji === em ? "1.5px solid var(--tv-active)" : "1px solid var(--tv-hair)",
                      background: effectiveActiveEmoji === em ? "rgba(41,98,255,0.16)" : "transparent",
                      fontSize: 18,
                    }}
                  >
                    {em}
                  </button>
                ))}
              </div>
            </div>

            {/* Full Tool Catalog with Star buttons */}
            {GROUPS.map((g) => (
              <div key={g.id} style={{ borderTop: "1px solid var(--tv-hair)", paddingTop: 10 }}>
                <div className="ej-sheet-h" style={{ paddingLeft: 0 }}>{g.title}</div>
                <div style={{ display: "grid", gap: 4 }}>
                  {g.items.map((it) => {
                    const isActive = activeTool === it.tool || (it.tool === "crosshair" && activeTool === "cursor");
                    const isFav = favPrefs.tools.includes(it.tool);
                    return (
                      <div key={it.tool} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <button
                          type="button"
                          className={`ej-sheet-row${isActive ? " is-on" : ""}`}
                          style={{ flex: 1, borderRadius: 10 }}
                          onClick={() => {
                            setRemoteTool(it.tool);
                            setToolsSheetOpen(false);
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                            <I name={it.icon} size={18} filled={isActive} />
                            <span>{it.label}</span>
                          </span>
                          {isActive && <I name="check" size={16} />}
                        </button>
                        <button
                          type="button"
                          aria-label={isFav ? `Unpin ${it.label}` : `Pin ${it.label}`}
                          aria-pressed={isFav}
                          className="tv-tbtn"
                          style={{ width: 40, height: 40, color: isFav ? "#F59E0B" : undefined }}
                          onClick={() => toggleRemoteFavoriteTool(it.tool)}
                        >
                          <I name="star" size={16} filled={isFav} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </MobileSheet>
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

      <ToastHost />
      <TooltipLayer />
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
