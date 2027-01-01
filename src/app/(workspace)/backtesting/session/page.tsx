"use client";

import { useEffect, useMemo, useRef, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useBacktest } from "@/lib/backtesting/store";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import { loadSymbolCandles, resolveClock } from "@/lib/backtesting/data/loader";
import {
  findFirstWindowBar,
  findNextWindowBar,
  findPrevWindowBar,
  isUtcInDailyWindow,
  resolveWindowFromConfig,
} from "@/lib/backtesting/time-window";
import { useTheme } from "@/lib/theme";
import ChartPane from "@/components/backtesting/chart-pane";
import NyOpenPanel from "@/components/backtesting/concept-engine/ny-open-panel";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import { useSmtFeedback } from "@/lib/concept-engine/smt-feedback-store";
import { useAutoMarkStore } from "@/lib/concept-engine/auto-mark-store";
import IntervalPrompt from "@/components/backtesting/interval-prompt";
import TopToolbar from "@/components/backtesting/top-toolbar";
import LeftToolbar from "@/components/backtesting/left-toolbar";
import ReplayToolbar from "@/components/backtesting/replay-toolbar";
import RangeBar from "@/components/backtesting/range-bar";
import PaperPanel from "@/components/backtesting/paper-panel";
import OrderTicket from "@/components/backtesting/order-ticket";
import SettingsDialog from "@/components/backtesting/settings-dialog";
import SessionResults from "@/components/backtesting/session-results";
import { PracticeReplayGuide } from "@/components/practice/practice-replay-guide";
import { emitChartCommand, onChartCommand } from "@/components/backtesting/chart-bus";
import FavoritesBar from "@/components/backtesting/favorites-bar";
import { useCompactDock, usePhoneLayout } from "@/components/backtesting/mobile-sheet";
import { PhonePortraitDock, PhoneRangeSheet, PhoneToolsSheet } from "@/components/backtesting/mobile-chart-dock";
import QRCode from "qrcode";
import { useUiPrefs, getUiPrefs, setFavUI, setFavorites, subscribeUiPrefs } from "@/lib/backtesting/ui-prefs";
import TooltipLayer from "@/components/backtesting/ej-tooltip";
import ToastHost, { toast } from "@/components/backtesting/ej-toast";
import EJMark from "@/components/backtesting/ej-mark";
import { I } from "@/components/backtesting/tv-icons";
import { QrSyncPopover, PhoneSyncPill } from "@/components/backtesting/qr-sync-popover";
import { backtestSyncTransport, generateSyncToken, getPaneVisibleRange, subscribePaneVisibleRange, type BacktestSyncSnapshot, type HostConnectionState, type SyncTransportMode } from "@/lib/backtesting/sync-transport";
import { CommandDeduplicator, buildIncrementalSyncPayload, clampCandlesToReplayTime, isSessionExpired, validateRemoteOrderCommand, type PublishedSyncMeta, type RemoteOrderResult } from "@/lib/backtesting/sync-protocol";
import { buildConceptOverlayForSync, findAdjacentConceptTime } from "@/lib/backtesting/sync-concepts";
import { publishDebounceMsForMode } from "@/lib/backtesting/sync-supabase";
import { getChartAppearance, subscribeChartAppearance } from "@/lib/backtesting/appearance";
import { useIndicators } from "@/lib/backtesting/indicator-store";
import { resolveSessionInstrumentSpec } from "@/lib/backtesting/prop-challenge";
import { getLiveExecutionPrice } from "@/lib/backtesting/live-tick";
import {
  buildProjectedTimeframeBase,
  candleIdxAtOrBefore,
  sliceProjectedCandles,
  timeframeToSeconds,
} from "@/lib/backtesting/engine/candle-aggregator";
import "@/components/backtesting/tv.css";
import {
  isChallengeFailedStatus,
  resolvePropMetaFromConfig,
} from "@/lib/backtesting/prop-challenge";
import "@/components/backtesting/ej.css";
import "@/components/backtesting/ej-tools.css";
import "@/components/backtesting/ej-responsive.css";

const ALT_TOOLS: Record<string, "trend-line" | "horizontal-line" | "horizontal-ray" | "vertical-line" | "cross-line" | "fib-retracement"> = {
  KeyT: "trend-line", KeyH: "horizontal-line", KeyJ: "horizontal-ray", KeyV: "vertical-line", KeyC: "cross-line", KeyF: "fib-retracement",
};

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "0.0.0.0", "::1", "[::1]"]);

function buildOptimisticRemoteUrl(token: string, cachedLanIp: string | null): string | null {
  if (typeof window === "undefined") return null;
  const { protocol, host, hostname, port } = window.location;
  if (!LOOPBACK_HOSTS.has(hostname.toLowerCase())) {
    return `${protocol}//${host}/backtesting/remote?t=${encodeURIComponent(token)}`;
  }
  if (cachedLanIp) {
    const portSuffix = port ? `:${port}` : "";
    return `${protocol}//${cachedLanIp}${portSuffix}/backtesting/remote?t=${encodeURIComponent(token)}`;
  }
  return null;
}

function renderQrSvgSync(url: string): string {
  let svg = "";
  try {
    QRCode.toString(
      url,
      {
        type: "svg",
        margin: 1,
        errorCorrectionLevel: "M",
        color: { dark: "#0B0B0D", light: "#FFFFFF" },
      },
      (err, out) => {
        if (!err && typeof out === "string") svg = out;
      },
    );
  } catch {
    return "";
  }
  return svg;
}

function BacktestWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("id");
  const { resolved: theme } = useTheme();
  const themeRef = useRef<"light" | "dark">(theme);
  themeRef.current = theme;

  const config = useBacktest((s) => s.config);
  const status = useBacktest((s) => s.status);
  const activeInstrument = useBacktest((s) => s.activeInstrument);
  const layout = useBacktest((s) => s.layout);
  const panes = useBacktest((s) => s.panes);
  const activePaneId = useBacktest((s) => s.activePaneId);
  const expandedPaneId = useBacktest((s) => s.expandedPaneId);
  const dataLoading = useBacktest((s) => s.dataLoading);
  const dataError = useBacktest((s) => s.dataError);
  const dataWarning = useBacktest((s) => s.dataWarning);
  const playing = useBacktest((s) => s.playing);
  const showResults = useBacktest((s) => s.showResults);
  const selectedDrawingId = useBacktest((s) => s.selectedDrawingId);
  const alertNotice = useBacktest((s) => s.alertNotice);
  const orderViolation = useBacktest((s) => s.orderViolation);
  const propMeta = useMemo(() => resolvePropMetaFromConfig(config), [config]);

  const loadSession = useBacktest((s) => s.loadSession);
  const setCandleData = useBacktest((s) => s.setCandleData);
  const setDataLoading = useBacktest((s) => s.setDataLoading);
  const setDataError = useBacktest((s) => s.setDataError);
  const setDataWarning = useBacktest((s) => s.setDataWarning);
  const setCurrentTime = useBacktest((s) => s.setCurrentTime);
  const updateVisibleCandles = useBacktest((s) => s.updateVisibleCandles);
  const saveSession = useBacktest((s) => s.saveSession);
  const setStatus = useBacktest((s) => s.setStatus);
  const speed = useBacktest((s) => s.speed);
  const compactDock = useCompactDock();
  const { isPhone, isPhonePortrait, isPhoneLandscape } = usePhoneLayout();
  const [toolsSheetOpen, setToolsSheetOpen] = useState(false);
  const [rangeSheetOpen, setRangeSheetOpen] = useState(false);
  const favVisible = useUiPrefs((p) => p.fav.visible);
  const conceptEnabled = useConceptEngineUI((s) => s.enabled);
  const checklistOpen = useConceptEngineUI((s) => s.checklistOpen);
  const setChecklistOpen = useConceptEngineUI((s) => s.setChecklistOpen);

  const [retryNonce, setRetryNonce] = useState(0);
  const [intervalSeed, setIntervalSeed] = useState<string | null>(null);

  // Leaving the workspace. A session opened from the journal ("Replay this trade" / "Open day") is throw-away:
  // never saved to IndexedDB or Drive; reset memory and return to the journal. Normal backtests are saved and return to the Lab.
  const isJournalReplaySession = Boolean(config?.journalReplay || config?.replayTrade || config?.practiceReplay);
  const [qrSession, setQrSession] = useState<{
    paneId: string;
    token: string;
    lanUrl: string;
    qrSvg: string;
    expiresAt: number;
    x: number;
    y: number;
    popoverOpen: boolean;
    connected: boolean;
    peerCount: number;
    hostStatus: HostConnectionState;
    regenerating: boolean;
    registered: boolean;
    mode: SyncTransportMode;
  } | null>(null);
  const qrTokenRef = useRef<string | null>(null);
  qrTokenRef.current = qrSession?.token ?? null;
  const qrPaneIdRef = useRef<string | null>(null);
  qrPaneIdRef.current = qrSession?.paneId ?? null;
  const qrExpiresAtRef = useRef<number>(0);
  qrExpiresAtRef.current = qrSession?.expiresAt ?? 0;
  const lanIpRef = useRef<string | null>(null);
  const appliedCommandIdsRef = useRef<string[]>([]);
  const qrRevokedRef = useRef<boolean>(false);
  const recentOrderResultsRef = useRef<RemoteOrderResult[]>([]);
  const qrReqSeqRef = useRef(0);
  const syncSeqRef = useRef(0);
  const lastPublishedMetaRef = useRef<PublishedSyncMeta | null>(null);
  const seededQrTokenRef = useRef<string | null>(null);
  const hostDedupeRef = useRef<CommandDeduplicator>(new CommandDeduplicator());
  const schedulePublishRef = useRef<((immediate?: boolean, forceFull?: boolean) => void) | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!LOOPBACK_HOSTS.has(window.location.hostname.toLowerCase())) return;
    let cancelled = false;
    fetch("/api/backtesting/sync?lan=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { lanIp?: string | null } | null) => {
        if (!cancelled && d?.lanIp) lanIpRef.current = d.lanIp;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const recordAppliedCommand = (commandId: string) => {
    if (!commandId) return;
    const next = appliedCommandIdsRef.current.filter((id) => id !== commandId);
    next.push(commandId);
    appliedCommandIdsRef.current = next.slice(-30);
  };

  const pushOrderResult = (res: RemoteOrderResult) => {
    const next = recentOrderResultsRef.current.filter((r) => r.commandId !== res.commandId);
    next.push(res);
    recentOrderResultsRef.current = next.slice(-12);
    schedulePublishRef.current?.(true, false);
  };

  const buildSyncSnapshotForPane = (paneId: string): BacktestSyncSnapshot | null => {
    const st = useBacktest.getState();
    const pane = st.panes.find((p) => p.id === paneId) ?? st.panes[0];
    if (!pane) return null;
    const sym = pane.symbol || st.activeInstrument;
    const tf = pane.timeframe;
    const isSub = timeframeToSeconds(tf) < 60;
    const base1m = st.allCandles[sym] ?? [];
    const candleIndex = candleIdxAtOrBefore(base1m, st.currentTime);
    const sessionRange = base1m.length > 0
      ? { startTime: base1m[0].time, endTime: base1m[base1m.length - 1].time }
      : null;
    let candles = [] as BacktestSyncSnapshot["candles"];
    if (isSub) {
      const sub = st.subCandles[`${sym}:${tf}`] ?? [];
      const idx = candleIdxAtOrBefore(sub, st.currentTime + 59);
      candles = idx >= 0 ? sub.slice(0, idx + 1) : [];
    } else {
      const hist1m = st.historyCandles[sym] ?? [];
      const hourly = st.hourlyHistoryCandles[sym] ?? [];
      const daily = st.dailyHistoryCandles[sym] ?? [];
      const proj = buildProjectedTimeframeBase(base1m, hist1m, daily, tf, hourly);
      candles = sliceProjectedCandles(proj, st.currentTime);
    }
    const trimmed = clampCandlesToReplayTime(candles, st.currentTime, tf);
    const spec = resolveSessionInstrumentSpec(sym, st.config);
    const vp = getPaneVisibleRange(pane.id);
    const now = Date.now();
    const conceptUi = useConceptEngineUI.getState();
    const uiPrefs = getUiPrefs();
    return {
      kind: "full",
      seq: ++syncSeqRef.current,
      sentAt: now,
      expiresAt: qrExpiresAtRef.current || undefined,
      paneId: pane.id,
      availablePanes: st.panes.map((p) => ({
        paneId: p.id,
        symbol: p.symbol || st.activeInstrument,
        timeframe: p.timeframe,
        chartType: p.chartType,
      })),
      availableInstruments: Array.from(
        new Set([
          ...st.instruments,
          ...st.panes.map((p) => p.symbol).filter(Boolean),
        ]),
      ),
      symbol: sym,
      timeframe: tf,
      chartType: pane.chartType,
      theme: themeRef.current,
      appearance: getChartAppearance(),
      scale: pane.scale,
      visibleRange: vp ? { from: vp.from, to: vp.to } : null,
      viewport: vp,
      currentTime: st.currentTime,
      candleIndex,
      sessionRange,
      playing: st.playing,
      speed: st.speed,
      status: st.status,
      tickSize: spec.tickSize,
      pointValue: spec.pointValue,
      candles: trimmed,
      drawings: st.drawings[sym] ?? [],
      drawingsHidden: st.drawingsHidden,
      drawingsLocked: st.drawingsLocked,
      magnetMode: st.magnetMode,
      stayInDrawing: st.stayInDrawing,
      activeEmoji: st.activeEmoji,
      toolStyles: st.toolStyles,
      favorites: {
        tools: [...uiPrefs.favTools],
        ...uiPrefs.fav,
      },
      appliedCommandIds: [...appliedCommandIdsRef.current],
      indicators: useIndicators.getState().list,
      positions: st.openPositions.filter((p) => p.symbol === sym),
      trades: st.closedTrades.filter((t) => t.symbol === sym),
      allowRemoteOrders: false,
      autoPauseWhileConfirming: false,
      pausedForConfirm: false,
      recentOrderResults: [...recentOrderResultsRef.current],
      accountSummary: st.accountState
        ? {
            balance: st.accountState.balance,
            equity: st.accountState.equity,
            openPnl: st.accountState.openPnl,
            netPnl: st.accountState.netPnl,
          }
        : null,
      checklistOpenOnHost: conceptUi.checklistOpen,
      conceptOverlay: buildConceptOverlayForSync({
        symbol: sym,
        chartTimeframe: tf,
        currentTime: st.currentTime,
        allCandles: st.allCandles,
        historyCandles: st.historyCandles,
        hourlyHistoryCandles: st.hourlyHistoryCandles,
        dailyHistoryCandles: st.dailyHistoryCandles,
        availableSymbols: [
          ...st.panes.map((p) => p.symbol).filter(Boolean),
          ...st.instruments,
        ],
        openPositions: st.openPositions,
        closedTrades: st.closedTrades,
        ui: conceptUi,
        smtFeedbackProfile: useSmtFeedback.getState().profile,
        visibleWindow:
          trimmed.length > 0
            ? { minTime: trimmed[0].time, maxTime: st.currentTime }
            : null,
      }),
      updatedAt: now,
    };
  };

  const startQrSession = (paneId: string, x: number, y: number, keepOpen = true) => {
    const seq = ++qrReqSeqRef.current;
    const prevTok = qrTokenRef.current;
    const clientToken = generateSyncToken();
    const optimisticUrl = buildOptimisticRemoteUrl(clientToken, lanIpRef.current);
    const optimisticSvg = optimisticUrl ? renderQrSvgSync(optimisticUrl) : "";
    qrRevokedRef.current = false;
    recentOrderResultsRef.current = [];
    appliedCommandIdsRef.current = [];
    hostDedupeRef.current.clear();
    lastPublishedMetaRef.current = null;
    seededQrTokenRef.current = null;

    // Show the popover + client-rendered SVG on the very next frame instead of blocking on Drive or snapshot prep.
    setQrSession({
      paneId,
      token: clientToken,
      lanUrl: optimisticUrl ?? "",
      qrSvg: optimisticSvg,
      expiresAt: Date.now() + 2 * 60 * 60 * 1000,
      x,
      y,
      popoverOpen: keepOpen,
      connected: false,
      peerCount: 0,
      hostStatus: "waiting",
      regenerating: !optimisticSvg,
      registered: false,
      mode: "sse",
    });

    void (async () => {
      if (prevTok) void backtestSyncTransport.revokeSession(prevTok);
      await new Promise<void>((resolve) => {
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
        else setTimeout(resolve, 0);
      });
      if (qrReqSeqRef.current !== seq) return;
      try {
        const initSnap = buildSyncSnapshotForPane(paneId);
        const created = await backtestSyncTransport.createSession(paneId, initSnap, {
          token: clientToken,
          skipQrSvg: Boolean(optimisticSvg),
        });
        if (qrReqSeqRef.current !== seq) {
          void backtestSyncTransport.revokeSession(created.token);
          return;
        }
        if (initSnap) {
          const built = buildIncrementalSyncPayload(null, initSnap, true);
          lastPublishedMetaRef.current = built.meta;
          seededQrTokenRef.current = created.token;
        } else {
          seededQrTokenRef.current = null;
        }
        const resolvedSvg =
          optimisticSvg && created.lanUrl === optimisticUrl
            ? optimisticSvg
            : created.qrSvg || renderQrSvgSync(created.lanUrl);
        setQrSession((cur) => ({
          paneId,
          token: created.token,
          lanUrl: created.lanUrl,
          qrSvg: resolvedSvg,
          expiresAt: created.expiresAt,
          x: cur?.x ?? x,
          y: cur?.y ?? y,
          popoverOpen: cur?.popoverOpen ?? keepOpen,
          connected: cur?.connected ?? false,
          peerCount: cur?.peerCount ?? 0,
          hostStatus: cur?.hostStatus ?? "waiting",
          regenerating: false,
          registered: true,
          mode: created.mode ?? "sse",
        }));
      } catch {
        if (qrReqSeqRef.current === seq) {
          setQrSession((cur) => (cur ? { ...cur, regenerating: false } : cur));
          toast({ kind: "warn", text: "Could not start device sync" });
        }
      }
    })();
  };

  const endQrSession = () => {
    qrRevokedRef.current = true;
    const tok = qrTokenRef.current;
    if (tok) void backtestSyncTransport.revokeSession(tok);
    hostDedupeRef.current.clear();
    lastPublishedMetaRef.current = null;
    recentOrderResultsRef.current = [];
    appliedCommandIdsRef.current = [];
    setQrSession(null);
  };

  // Prefetch /backtesting so Back navigation is instant (<100ms).
  useEffect(() => {
    router.prefetch("/backtesting");
  }, [router]);

  const leave = () => {
    endQrSession();
    const st = useBacktest.getState();
    if (st.config?.journalReplay || st.config?.replayTrade || st.config?.practiceReplay) {
      const returnTo = st.config?.practiceReplay ? "/practice" : "/journal";
      const id = st.sessionId;
      try { sessionStorage.removeItem("edgebook.backtesting.pendingConfig"); } catch { /* ignore */ }
      st.reset();
      router.push(returnTo);
      void import("@/lib/backtesting/persistence").then(({ discardReplaySession }) =>
        discardReplaySession(id),
      );
      return;
    }
    // Navigate immediately; finish IndexedDB save + cloud flush safely in the background.
    // listBacktestSessions() awaits any in-flight local write (~5ms) so trades & replay position never drop.
    void saveSession()
      .then(() => import("@/lib/backtesting/persistence"))
      .then(({ flushBacktestsToCloud }) => flushBacktestsToCloud({ keepalive: true }))
      .catch(async () => {
        const { reportBacktestSyncError } = await import("@/lib/backtesting/persistence");
        reportBacktestSyncError(
          "Could not save your latest session changes. Please retry from Backtesting.",
        );
      });
    router.push("/backtesting");
  };
  const [replayOpen, setReplayOpen] = useState(true);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [panelsHidden, setPanelsHidden] = useState(false);

  // TradingView "fullscreen": hide every panel, go browser-fullscreen, Esc brings them back.
  const hidePanels = () => {
    setPanelsHidden(true);
    toast({ kind: "info", text: "Panels hidden — press Esc to show them", ms: 3500 });
    void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const showPanels = () => {
    setPanelsHidden(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  };
  const togglePanels = () => (panelsRef.current.hidden ? showPanels() : hidePanels());
  const panelsRef = useRef({ hidden: false, toggle: () => {} });
  panelsRef.current = { hidden: panelsHidden, toggle: togglePanels };

  // Browser Esc / exiting fullscreen also restores the panels.
  useEffect(() => {
    const on = () => { if (!document.fullscreenElement) setPanelsHidden(false); };
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  // Context menu → Settings… & Show QR
  useEffect(() => {
    return onChartCommand((c) => {
      if (c.type === "settings") { setSettingsOpen(true); return; }
      if (c.type === "show-qr") {
        if (qrPaneIdRef.current === c.paneId && qrTokenRef.current) {
          setQrSession((cur) => (cur && cur.paneId === c.paneId ? { ...cur, x: c.x, y: c.y, popoverOpen: true } : cur));
          return;
        }
        startQrSession(c.paneId, c.x, c.y, true);
      }
    });
  }, []);

  // Host QR sync subscription: incremental delta sync, live viewport notifications,
  // single-flight coalescing (batches slow poll ticks cleanly), and resync support.
  useEffect(() => {
    if (!qrSession?.token || !qrSession.registered) return;
    const token = qrSession.token;
    const mode = qrSession.mode;
    const activeSyncedPaneId = () => qrPaneIdRef.current ?? qrSession.paneId;
    let autoHideTimer: ReturnType<typeof setTimeout> | null = null;
    let pubTimer: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;
    let inFlight = false;
    let dirty = false;
    let pendingForceFull = false;

    const flushPublish = async () => {
      if (stopped || inFlight) return;
      inFlight = true;
      try {
        while (!stopped && dirty) {
          const forceFull = pendingForceFull;
          dirty = false;
          pendingForceFull = false;
          const fullSnap = buildSyncSnapshotForPane(activeSyncedPaneId());
          if (!fullSnap) break;
          const { payload, meta } = buildIncrementalSyncPayload(lastPublishedMetaRef.current, fullSnap, forceFull);
          const res = await backtestSyncTransport.publishSnapshot(token, payload, mode);
          if (stopped) break;
          if (res.ok && !res.needFull) {
            lastPublishedMetaRef.current = meta;
          } else if (res.needFull) {
            lastPublishedMetaRef.current = null;
            dirty = true;
            pendingForceFull = true;
          }
        }
      } finally {
        inFlight = false;
      }
    };

    const schedulePublish = (immediate = false, forceFull = false) => {
      dirty = true;
      if (forceFull) pendingForceFull = true;
      if (immediate) {
        if (pubTimer) { clearTimeout(pubTimer); pubTimer = null; }
        void flushPublish();
        return;
      }
      if (pubTimer) return;
      const delayMs = publishDebounceMsForMode(mode, useBacktest.getState().speed);
      pubTimer = setTimeout(() => {
        pubTimer = null;
        void flushPublish();
      }, delayMs);
    };
    schedulePublishRef.current = schedulePublish;

    if (seededQrTokenRef.current === token) {
      seededQrTokenRef.current = null;
    } else {
      schedulePublish(true, true);
    }

    const unsubHost = backtestSyncTransport.subscribeHost(token, {
      onControl: (envelope) => {
        if (qrRevokedRef.current || qrTokenRef.current !== token) return;
        if (isSessionExpired(qrExpiresAtRef.current)) return;
        if (!hostDedupeRef.current.markIfNew(envelope.commandId)) return;
        recordAppliedCommand(envelope.commandId);
        const ctrl = envelope.control;
        const st = useBacktest.getState();
        const curPaneId = activeSyncedPaneId();
        const pane = st.panes.find((p) => p.id === curPaneId) ?? st.panes[0];
        const syncedSym = pane?.symbol || st.activeInstrument;
        const allowedSyms = new Set([
          ...st.instruments,
          ...st.panes.map((p) => p.symbol).filter(Boolean),
        ]);

        const jumpHostToTime = (rawTarget: number) => {
          const base1m = st.allCandles[syncedSym] ?? [];
          if (base1m.length === 0) return;
          const minT = base1m[0].time;
          const maxT = base1m[base1m.length - 1].time;
          let target = Math.max(minT, Math.min(maxT, rawTarget));
          if (!st.dailyWindow.fullDay && !isUtcInDailyWindow(target, st.dailyWindow)) {
            target =
              findNextWindowBar(base1m, target - 1, st.dailyWindow) ??
              findPrevWindowBar(base1m, target + 1, st.dailyWindow) ??
              target;
          }
          if (target > st.currentTime) {
            st.advanceTo(target);
          } else if (target < st.currentTime) {
            const idx = candleIdxAtOrBefore(base1m, target);
            if (idx >= 0) {
              st.setPlaying(false);
              st.setCurrentTime(base1m[idx].time);
              st.updateVisibleCandles();
              st.syncEngineState();
            }
          }
          schedulePublish(true, true);
        };

        if (ctrl.type === "play") st.setPlaying(true);
        else if (ctrl.type === "pause") st.setPlaying(false);
        else if (ctrl.type === "toggle-play") {
          const blocked =
            st.status === "completed" ||
            st.status === "breached" ||
            st.status === "failed" ||
            (st.status === "passed" && !st.fundedContinuation);
          if (!blocked) st.setPlaying(!st.playing);
        } else if (ctrl.type === "step-fwd") {
          if (!st.playing) st.advanceClock();
        } else if (ctrl.type === "step-back") {
          if (!st.playing) st.stepBack();
        } else if (ctrl.type === "set-speed") {
          st.setSpeed(ctrl.speed as Parameters<typeof st.setSpeed>[0]);
        } else if (ctrl.type === "jump-to-time") {
          jumpHostToTime(ctrl.time);
        } else if (ctrl.type === "jump-concept") {
          const hit = findAdjacentConceptTime({
            symbol: syncedSym,
            currentTime: st.currentTime,
            direction: ctrl.direction,
            filter: ctrl.filter,
            allCandles: st.allCandles,
            historyCandles: st.historyCandles,
            hourlyHistoryCandles: st.hourlyHistoryCandles,
            dailyHistoryCandles: st.dailyHistoryCandles,
            availableSymbols: [
              ...st.panes.map((p) => p.symbol).filter(Boolean),
              ...st.instruments,
            ],
          });
          if (hit) jumpHostToTime(hit.time);
        } else if (ctrl.type === "set-timeframe") {
          if (curPaneId === st.activePaneId) {
            st.changeTimeframe(ctrl.timeframe);
          } else {
            st.updatePane(curPaneId, { timeframe: ctrl.timeframe });
            if (timeframeToSeconds(ctrl.timeframe) < 60 && syncedSym) {
              void st.ensureSubCandles(syncedSym, ctrl.timeframe);
            }
          }
          schedulePublish(true, true);
        } else if (ctrl.type === "switch-instrument") {
          if (allowedSyms.has(ctrl.symbol)) {
            const existingPane = st.panes.find((p) => (p.symbol || st.activeInstrument) === ctrl.symbol);
            if (existingPane) {
              qrPaneIdRef.current = existingPane.id;
              setQrSession((cur) => (cur ? { ...cur, paneId: existingPane.id } : null));
              st.setActivePane(existingPane.id);
            } else {
              st.updatePane(curPaneId, { symbol: ctrl.symbol });
            }
            schedulePublish(true, true);
          }
        } else if (ctrl.type === "set-concepts-enabled") {
          useConceptEngineUI.getState().setEnabled(ctrl.enabled);
          schedulePublish(true, true);
        } else if (ctrl.type === "set-teaching-mode") {
          useConceptEngineUI.getState().setMode(ctrl.mode);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-density") {
          useConceptEngineUI.getState().setDensity(ctrl.density);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-concept-category") {
          const ui = useConceptEngineUI.getState();
          if (ui.categories[ctrl.category] !== ctrl.enabled) {
            ui.toggleCategory(ctrl.category);
          }
          schedulePublish(true, false);
        } else if (ctrl.type === "set-show-reactions") {
          useConceptEngineUI.getState().setShowReactionNotes(ctrl.show);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-checklist-open") {
          useConceptEngineUI.getState().setChecklistOpen(ctrl.open);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-practice-reveal") {
          useConceptEngineUI.getState().setPracticeRevealed(ctrl.revealed);
          schedulePublish(true, false);
        } else if (ctrl.type === "smt-feedback") {
          useSmtFeedback.getState().recordFeedback({
            sentiment: ctrl.sentiment,
            conceptId: ctrl.conceptId,
            timeframe: ctrl.timeframe,
            pairKey: ctrl.pairKey,
            replayTime: ctrl.replayTime,
            source: ctrl.source,
            reasons: ctrl.reasons,
            recencyScore: ctrl.recencyScore,
            proximityScore: ctrl.proximityScore,
          });
          schedulePublish(true, false);
        } else if (ctrl.type === "smt-feedback-reset") {
          useSmtFeedback.getState().resetFeedback();
          schedulePublish(true, false);
        } else if (ctrl.type === "request-resync") {
          schedulePublish(true, true);
        } else if (ctrl.type === "add-drawing") {
          if (allowedSyms.has(ctrl.symbol)) {
            st.addDrawing(ctrl.symbol, ctrl.drawing);
            if (ctrl.drawing.temp) st.selectDrawing(null);
            schedulePublish(true, false);
          }
        } else if (ctrl.type === "update-drawing") {
          if (allowedSyms.has(ctrl.symbol)) {
            if (ctrl.beginHistory) st.beginDrawingEdit(ctrl.symbol);
            st.updateDrawing(ctrl.symbol, ctrl.id, ctrl.patch, Boolean(ctrl.record));
            schedulePublish(Boolean(ctrl.record), false);
          }
        } else if (ctrl.type === "remove-drawing") {
          if (allowedSyms.has(ctrl.symbol)) {
            st.removeDrawing(ctrl.symbol, ctrl.drawingId);
            schedulePublish(true, false);
          }
        } else if (ctrl.type === "clear-drawings") {
          if (allowedSyms.has(ctrl.symbol)) {
            st.clearDrawings(ctrl.symbol);
            schedulePublish(true, false);
          }
        } else if (ctrl.type === "undo-drawing") {
          if (allowedSyms.has(ctrl.symbol)) {
            st.undoDrawing(ctrl.symbol);
            schedulePublish(true, false);
          }
        } else if (ctrl.type === "redo-drawing") {
          if (allowedSyms.has(ctrl.symbol)) {
            st.redoDrawing(ctrl.symbol);
            schedulePublish(true, false);
          }
        } else if (ctrl.type === "set-drawings-hidden") {
          st.setDrawingsHidden(ctrl.hidden);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-drawings-locked") {
          st.setDrawingsLocked(ctrl.locked);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-magnet-mode") {
          st.setMagnetMode(ctrl.mode);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-stay-in-drawing") {
          st.setStayInDrawing(ctrl.stay);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-active-emoji") {
          st.setActiveEmoji(ctrl.emoji);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-tool-style") {
          st.setToolStyle(ctrl.tool, ctrl.patch);
          schedulePublish(true, false);
        } else if (ctrl.type === "set-favorites-prefs") {
          if (ctrl.tools) setFavorites(ctrl.tools);
          if (ctrl.ui) setFavUI(ctrl.ui);
          schedulePublish(true, false);
        } else if (ctrl.type === "place-order") {
          const ord = ctrl.order;
          const spec = resolveSessionInstrumentSpec(syncedSym, st.config);
          const base1m = st.allCandles[syncedSym] ?? [];
          const hostCandleIndex = candleIdxAtOrBefore(base1m, st.currentTime);
          const marketPrice =
            getLiveExecutionPrice(syncedSym, st.currentTime, spec.tickSize) ??
            (hostCandleIndex >= 0 ? base1m[hostCandleIndex].close : null);
          const symPositions = st.openPositions.filter((p) => p.symbol === syncedSym);
          const openPositionQty = symPositions.reduce((sum, p) => sum + p.quantity, 0);

          const verdict = validateRemoteOrderCommand(ord, {
            tokenValid: qrTokenRef.current === token,
            tokenRevoked: qrRevokedRef.current,
            expiresAt: qrExpiresAtRef.current,
            allowRemoteOrders: false,
            sessionStatus: st.status,
            hostSymbol: syncedSym,
            hostReplayTime: st.currentTime,
            hostCandleIndex,
            marketPrice,
            tickSize: spec.tickSize,
            openPositionQty,
          });

          if (!verdict.ok) {
            pushOrderResult({
              commandId: envelope.commandId,
              clientId: envelope.clientId,
              action: ord.action,
              symbol: ord.symbol,
              status: "rejected",
              reasonCode: verdict.reasonCode,
              message: verdict.message,
              handledAt: Date.now(),
            });
            return;
          }
        }
      },
      onPeerStatus: (connected, count) => {
        setQrSession((cur) =>
          cur && cur.token === token
            ? { ...cur, connected, peerCount: count, hostStatus: connected ? "connected" : "waiting" }
            : cur,
        );
        if (connected) {
          schedulePublish(true, true);
          if (autoHideTimer) clearTimeout(autoHideTimer);
          autoHideTimer = setTimeout(() => {
            setQrSession((cur) => (cur && cur.token === token ? { ...cur, popoverOpen: false } : cur));
          }, 1200);
        }
      },
      onHostConnectionChange: (hostStatus) => {
        setQrSession((cur) => (cur && cur.token === token ? { ...cur, hostStatus } : cur));
      },
      onRevoked: (reason) => {
        if (reason === "expired") {
          toast({ kind: "warn", text: "Device sync QR expired — regenerate to reconnect" });
          setQrSession((cur) => (cur && cur.token === token ? { ...cur, connected: false, peerCount: 0, hostStatus: "disconnected" } : cur));
        }
      },
      onFallbackMode: (nextMode) => {
        if (nextMode === mode) return;
        lastPublishedMetaRef.current = null;
        toast({ kind: "warn", text: "Realtime relay unavailable — switched to slow connection" });
        setQrSession((cur) => (cur && cur.token === token ? { ...cur, mode: nextMode, hostStatus: cur.connected ? "connected" : "waiting" } : cur));
      },
    }, mode);

    const unsubStore = useBacktest.subscribe(() => schedulePublish(false, false));
    const unsubInd = useIndicators.subscribe(() => schedulePublish(false, false));
    const unsubConceptUi = useConceptEngineUI.subscribe(() => schedulePublish(false, false));
    const unsubSmtFeedback = useSmtFeedback.subscribe(() => schedulePublish(false, false));
    const unsubAppearance = subscribeChartAppearance(() => schedulePublish(false, false));
    const unsubUiPrefs = subscribeUiPrefs(() => schedulePublish(false, false));
    const unsubViewport = subscribePaneVisibleRange(
      activeSyncedPaneId(),
      () => schedulePublish(false, false),
      mode === "poll" ? 350 : 90,
    );
    const onPageHide = () => { void backtestSyncTransport.revokeSession(token); };
    window.addEventListener("pagehide", onPageHide);

    return () => {
      stopped = true;
      schedulePublishRef.current = null;
      unsubHost();
      unsubStore();
      unsubInd();
      unsubConceptUi();
      unsubSmtFeedback();
      unsubAppearance();
      unsubUiPrefs();
      unsubViewport();
      window.removeEventListener("pagehide", onPageHide);
      if (pubTimer) clearTimeout(pubTimer);
      if (autoHideTimer) clearTimeout(autoHideTimer);
    };
  }, [qrSession?.token, qrSession?.mode, qrSession?.registered]);

  // Publish theme changes without tearing down the host SSE connection
  useEffect(() => {
    if (qrTokenRef.current) schedulePublishRef.current?.(true);
  }, [theme]);

  // Revoke any active QR token on unmount
  useEffect(() => {
    return () => {
      if (qrTokenRef.current) void backtestSyncTransport.revokeSession(qrTokenRef.current);
    };
  }, []);

  const storeSessionId = useBacktest((s) => s.sessionId);

  // Load session from IndexedDB if we have an ID (or switched session ID)
  useEffect(() => {
    if (sessionId && useBacktest.getState().sessionId !== sessionId) {
      void loadSession(sessionId);
    }
  }, [sessionId, loadSession]);

  // Bind per-session SMT feedback & auto-mark sidecar strictly to the active session ID
  useEffect(() => {
    const sid = sessionId || storeSessionId || "";
    useSmtFeedback.getState().bindSession(sid);
    useAutoMarkStore.getState().bindSession(sid);
  }, [sessionId, storeSessionId]);

  // Also check sessionStorage for new session handoff
  useEffect(() => {
    if (!config) {
      const raw = sessionStorage.getItem("edgebook.backtesting.pendingConfig");
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          useBacktest.getState().initSession(parsed);
          sessionStorage.removeItem("edgebook.backtesting.pendingConfig");
        } catch { /* ignore */ }
      }
    }
  }, [config]);

  // Fetch base 1m candle data from LSE when config window is ready (never re-fetch on timeframe switches)
  useEffect(() => {
    if (!config) return;
    const storeSyms = useBacktest.getState().instruments;
    const syms = Array.from(new Set([
      ...(config.instruments?.length ? config.instruments : [config.instrumentSymbol]),
      ...storeSyms,
    ]));
    if (!config.periodStartUtc || !config.periodEndUtc) return;
    const { periodStartUtc, periodEndUtc } = config;

    let cancelled = false;
    const ctrl = new AbortController();
    async function fetchData() {
      setDataLoading(true);
      setDataError(null);
      setDataWarning(null);
      let firstPaintDone = false;
      const resumeTarget = useBacktest.getState().currentTime;
      const historyStarted = new Set<string>();

      const results = await Promise.all(
        syms.map((sym) =>
          loadSymbolCandles(sym, "1m", periodStartUtc!, periodEndUtc!, {
            skipCache: isJournalReplaySession,
            signal: ctrl.signal,
            onChunk: (partial) => {
              if (cancelled || partial.length === 0) return;
              setCandleData(sym, partial);
              const firstT = partial[0].time;
              const lastT = partial[partial.length - 1].time;
              const hasTarget = !resumeTarget || (resumeTarget >= firstT && resumeTarget <= lastT);
              if (!firstPaintDone && hasTarget) {
                firstPaintDone = true;
                setDataLoading(false);
                const st = useBacktest.getState();
                const win = resolveWindowFromConfig(st.config);
                let nextClock = resolveClock(partial, resumeTarget);
                if (!win.fullDay && nextClock > 0 && !isUtcInDailyWindow(nextClock, win)) {
                  nextClock = findFirstWindowBar(partial, win) ?? nextClock;
                }
                setCurrentTime(nextClock);
                updateVisibleCandles();
                if (st.status === "ready") setStatus("paused");
                for (const p of st.panes) {
                  if (/^\d+s$/i.test(p.timeframe)) void st.ensureSubCandles(p.symbol, p.timeframe);
                }
              } else if (firstPaintDone) {
                updateVisibleCandles();
              }
              if (!historyStarted.has(sym)) {
                historyStarted.add(sym);
                void useBacktest.getState().loadHistory([sym]);
              }
            },
          }),
        ),
      );
      if (cancelled) return;

      // Store every final result — empty ones too, so stale candles never linger.
      for (const r of results) setCandleData(r.symbol, r.candles);
      setDataLoading(false);

      const anchor = results.find((r) => r.candles.length > 0);
      if (!anchor) {
        // Nothing loaded anywhere: say exactly why instead of showing a blank chart.
        setDataError(results[0]?.error ?? "No candles were returned for this session.");
        return;
      }

      // Non-fatal problems (one symbol empty, truncated data) → banner, chart still works.
      const notes = [
        ...results.filter((r) => r.candles.length === 0 && r.error).map((r) => r.error as string),
        ...results.filter((r) => r.warning).map((r) => r.warning as string),
      ];
      if (notes.length) setDataWarning(notes.join(" "));
      if (anchor.symbol !== syms[0] && !useBacktest.getState().panes.some((p) => p.symbol === syms[0] && (results.find((r) => r.symbol === p.symbol)?.candles.length ?? 0) > 0)) {
        useBacktest.getState().switchInstrument(anchor.symbol);
      }

      // Final clock / visible alignment after all slices finish.
      const st = useBacktest.getState();
      const win = resolveWindowFromConfig(st.config);
      let finalClock = resolveClock(anchor.candles, st.currentTime);
      if (!win.fullDay && finalClock > 0 && !isUtcInDailyWindow(finalClock, win)) {
        finalClock = findFirstWindowBar(anchor.candles, win) ?? finalClock;
      }
      setCurrentTime(finalClock);
      updateVisibleCandles();
      if (st.status === "ready") setStatus("paused");
      for (const p of st.panes) {
        if (/^\d+s$/i.test(p.timeframe)) void st.ensureSubCandles(p.symbol, p.timeframe);
      }
      const missingHist = syms.filter((s) => !historyStarted.has(s));
      if (missingHist.length) void useBacktest.getState().loadHistory(missingHist);
    }

    fetchData();
    return () => { cancelled = true; ctrl.abort(); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config?.periodStartUtc, config?.periodEndUtc, retryNonce]);

  // Playback timer — single-owner setTimeout chain:
  // 1) On Play (false -> true): fires first tick within <=16ms (<200ms guaranteed) so
  //    movement is instant even at 30s or Real (60s) speeds, then continues at 1000/speed.
  // 2) On live speed change while playing: rescales remaining time immediately without
  //    creating duplicate timers or skipping bars.
  const replayTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const replayWasPlayingRef = useRef(false);
  const replayLastTickAtRef = useRef(0);
  useEffect(() => {
    if (replayTimerRef.current) {
      clearTimeout(replayTimerRef.current);
      replayTimerRef.current = null;
    }
    if (!playing) {
      replayWasPlayingRef.current = false;
      return;
    }
    let cancelled = false;
    const intervalMs = Math.max(50, Math.round(1000 / speed));
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    const justStarted = !replayWasPlayingRef.current;
    replayWasPlayingRef.current = true;

    let firstDelay: number;
    if (justStarted) {
      // Immediate visual movement on Play (<=16ms, well under 200ms target)
      firstDelay = Math.min(intervalMs, 16);
      if (typeof window !== "undefined") {
        (window as unknown as Record<string, unknown>).__edgebookReplayTiming = {
          playStartedAt: now,
          firstTickAt: null,
          resumeLatencyMs: null,
          speed,
          intervalMs,
          ticks: 0,
        };
      }
    } else {
      // Speed changed while already playing: apply immediately based on elapsed time since last tick
      const elapsed = replayLastTickAtRef.current > 0 ? now - replayLastTickAtRef.current : intervalMs;
      firstDelay = Math.max(16, Math.round(intervalMs - elapsed));
    }

    const tick = () => {
      if (cancelled) return;
      replayTimerRef.current = null;
      const st = useBacktest.getState();
      if (!st.playing) {
        replayWasPlayingRef.current = false;
        return;
      }
      const tickNow = typeof performance !== "undefined" ? performance.now() : Date.now();
      replayLastTickAtRef.current = tickNow;
      st.advanceClock();
      if (typeof window !== "undefined") {
        const rec = (window as unknown as Record<string, Record<string, unknown>>).__edgebookReplayTiming;
        if (rec) {
          const ticks = (Number(rec.ticks) || 0) + 1;
          rec.ticks = ticks;
          if (rec.firstTickAt === null) {
            rec.firstTickAt = tickNow;
            rec.resumeLatencyMs = Math.round((tickNow - Number(rec.playStartedAt)) * 10) / 10;
          }
        }
      }
      if (!cancelled && useBacktest.getState().playing) {
        replayTimerRef.current = setTimeout(tick, intervalMs);
      }
    };

    replayTimerRef.current = setTimeout(tick, firstDelay);
    return () => {
      cancelled = true;
      if (replayTimerRef.current) {
        clearTimeout(replayTimerRef.current);
        replayTimerRef.current = null;
      }
    };
  }, [playing, speed]);

  // Keyboard: TradingView shortcuts + the app's replay keys
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const st = useBacktest.getState();
      const isFailed = isSessionFailed(st.status, st.accountState);
      const finished = st.status === "completed" || isFailed || (st.status === "passed" && !st.fundedContinuation);
      const canTrade = !isFailed && (st.status === "paused" || st.status === "running" || (st.status === "passed" && st.fundedContinuation));

      if (e.ctrlKey && e.altKey && e.code === "KeyH") { e.preventDefault(); st.setDrawingsHidden(!st.drawingsHidden); return; }
      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (ALT_TOOLS[e.code]) { e.preventDefault(); st.setActiveDrawingTool(ALT_TOOLS[e.code]); return; }
        if (e.code === "KeyS") { e.preventDefault(); emitChartCommand({ type: "screenshot", mode: "download" }); return; }
        if (e.code === "KeyI") { e.preventDefault(); st.setScale({ invert: !st.scale.invert }); return; }
        if (e.code === "KeyP") { e.preventDefault(); st.setScale({ mode: st.scale.mode === "percent" ? "normal" : "percent" }); return; }
        if (e.code === "KeyL") { e.preventDefault(); st.setScale({ mode: st.scale.mode === "log" ? "normal" : "log" }); return; }
        if (e.code === "KeyR") { e.preventDefault(); emitChartCommand({ type: "reset" }); return; }
      }
      if (e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (e.code === "KeyB" && canTrade) { e.preventDefault(); st.placeOrder("buy", st.orderQty); return; }
        if (e.code === "KeyS" && canTrade) { e.preventDefault(); st.placeOrder("sell", st.orderQty); return; }
        if (e.code === "KeyF") { e.preventDefault(); panelsRef.current.toggle(); return; }
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === "ArrowUp") { e.preventDefault(); st.cyclePaneSymbol(-1); }
      else if (e.key === "ArrowDown") { e.preventDefault(); st.cyclePaneSymbol(1); }
      else if (/^[0-9]$/.test(e.key)) {
        e.preventDefault();
        setIntervalSeed(e.key);
      } else if (e.key === " ") {
        e.preventDefault();
        if (!finished) st.setPlaying(!st.playing);
      } else if (e.key === "ArrowRight") { e.preventDefault(); if (!st.playing && !finished) st.advanceClock(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); if (!st.playing && !isFailed) st.stepBack(); }
      else if (e.key === "Escape") {
        if (panelsRef.current.hidden) { panelsRef.current.toggle(); return; }
        if (st.expandedPaneId) { st.restoreLayout(); return; }
        st.setActiveDrawingTool("cursor");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Auto-save periodically + debounced on edits + flush on tab hide/leave (skip throw-away journal/practice replays)
  useEffect(() => {
    if (!config || config.journalReplay || config.replayTrade || config.practiceReplay) return;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let prevDrawings = useBacktest.getState().drawings;
    let prevClosed = useBacktest.getState().closedTrades;
    let prevOpen = useBacktest.getState().openPositions;
    let prevPending = useBacktest.getState().pendingOrders;
    let prevAlerts = useBacktest.getState().alerts;
    let prevLayout = useBacktest.getState().layout;
    let prevPanes = useBacktest.getState().panes;
    let prevStyles = useBacktest.getState().toolStyles;

    const unsub = useBacktest.subscribe((s) => {
      if (
        s.drawings === prevDrawings &&
        s.closedTrades === prevClosed &&
        s.openPositions === prevOpen &&
        s.pendingOrders === prevPending &&
        s.alerts === prevAlerts &&
        s.layout === prevLayout &&
        s.panes === prevPanes &&
        s.toolStyles === prevStyles
      ) return;
      prevDrawings = s.drawings;
      prevClosed = s.closedTrades;
      prevOpen = s.openPositions;
      prevPending = s.pendingOrders;
      prevAlerts = s.alerts;
      prevLayout = s.layout;
      prevPanes = s.panes;
      prevStyles = s.toolStyles;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void saveSession();
      }, 800);
    });

    const flushNow = () => {
      if (debounceTimer) { clearTimeout(debounceTimer); debounceTimer = null; }
      void saveSession().then(async () => {
        const { flushBacktestsToCloud } = await import("@/lib/backtesting/persistence");
        void flushBacktestsToCloud({ keepalive: true });
      });
    };
    const onVis = () => { if (document.visibilityState === "hidden") flushNow(); };
    window.addEventListener("pagehide", flushNow);
    document.addEventListener("visibilitychange", onVis);

    const timer = setInterval(() => {
      if (config && !config.journalReplay && !config.replayTrade && !config.practiceReplay) void saveSession();
    }, 30_000);

    return () => {
      unsub();
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(timer);
      window.removeEventListener("pagehide", flushNow);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [config, saveSession]);

  // Alert notice → toast (the store notice itself still clears on its own timer, as before).
  useEffect(() => {
    if (!alertNotice) return;
    toast({ kind: "warn", text: alertNotice.text, ms: 7000 });
    const id = setTimeout(() => useBacktest.getState().clearAlertNotice(), 7000);
    return () => clearTimeout(id);
  }, [alertNotice]);

  useEffect(() => {
    if (!orderViolation) return;
    toast({ kind: "error", text: orderViolation.message, ms: 5000 });
    useBacktest.getState().clearOrderViolation();
  }, [orderViolation]);

  // (Multi-pane candle projection now runs cleanly inside each ChartPane)

  if (!config) {
    return (
      <div className="tv-root" data-tv-theme={theme} style={{ placeItems: "center", display: "grid" }}>
        <TooltipLayer /><ToastHost />
        <div className="ej-state">
          <EJMark size={44} title="" />
          <h2>No session open</h2>
          <p>Pick a backtest from your sessions to start replaying.</p>
          <button type="button" className="tv-btn primary" onClick={() => router.push("/backtesting")}>Back to sessions</button>
        </div>
      </div>
    );
  }

  const phoneLayoutAttr = isPhoneLandscape ? "landscape" : isPhonePortrait ? "portrait" : "none";

  return (
    <div className="tv-root" data-tv-theme={theme} data-phone-layout={phoneLayoutAttr}>
      {!panelsHidden && <TopToolbar
        onToggleFocus={togglePanels}
        onBack={() => { void leave(); }}
        replayOpen={replayOpen}
        onToggleReplay={() => setReplayOpen((o) => !o)}
        ticketOpen={ticketOpen}
        onToggleTicket={() => setTicketOpen((o) => !o)}
        onOpenSettings={() => setSettingsOpen(true)}
        onOpenTools={() => setToolsSheetOpen(true)}
        onOpenRange={() => setRangeSheetOpen(true)}
      />}

      <div className="tv-body">
        {!panelsHidden && !isPhone && <LeftToolbar symbol={activeInstrument} />}

        <div className="tv-main">
          {/* Favorites bar sits compactly above the chart frame — hidden in fullscreen (Esc exits) */}
          {!panelsHidden && favVisible && !compactDock && (
            <FavoritesBar docked />
          )}

          <div className="tv-stage">
            <div className="tv-panes" data-layout={expandedPaneId ? "1" : layout}>
              {panes.map((pane) => (
                <ChartPane
                  key={pane.id}
                  pane={{ ...pane, symbol: pane.symbol || activeInstrument }}
                  isMulti={panes.length > 1}
                  isActive={pane.id === activePaneId}
                  isExpanded={expandedPaneId === pane.id}
                  isHidden={Boolean(expandedPaneId && expandedPaneId !== pane.id)}
                />
              ))}
            </div>

            {config.practiceReplay && (
              <PracticeReplayGuide spec={config.practiceReplay} onBackToLesson={() => { void leave(); }} />
            )}
            {(compactDock || panelsHidden) && favVisible && <FavoritesBar />}
            {replayOpen && !isPhonePortrait && <ReplayToolbar shifted={!!selectedDrawingId} onClose={() => setReplayOpen(false)} />}
            {ticketOpen && compactDock && <OrderTicket onClose={() => setTicketOpen(false)} />}
            {conceptEnabled && checklistOpen && compactDock && !panelsHidden && (
              <NyOpenPanel compact onClose={() => setChecklistOpen(false)} />
            )}

            {dataLoading && (
              <div className="tv-cover" role="status" aria-live="polite" aria-label="Loading market data">
                <div className="ej-skel" aria-hidden="true">
                  {Array.from({ length: 28 }, (_, i) => <i key={i} style={{ height: `${28 + ((i * 37) % 46)}%`, animationDelay: `${(i % 7) * 70}ms` }} />)}
                </div>
                <div className="ej-loading"><EJMark size={34} title="" /><b>Loading market data</b><span>Preparing your replay…</span></div>
              </div>
            )}

            {dataError && !dataLoading && (
              <div className="tv-cover">
                <div className="ej-state" role="alert">
                  <span className="ej-state-ic is-bad"><I name="alert" size={22} filled /></span>
                  <h2>No data to replay</h2>
                  <p>{dataError}</p>
                  <div className="ej-state-actions">
                    <button type="button" className="tv-btn primary" onClick={() => setRetryNonce((n) => n + 1)}>Retry</button>
                    <button type="button" className="tv-btn" onClick={() => router.push("/backtesting/create")}>Change session</button>
                  </div>
                </div>
              </div>
            )}

            {dataWarning && !dataError && (
              <div className="tv-banner is-warn" role="status">
                <I name="alert" size={16} filled />
                <span>{dataWarning}</span>
                <button type="button" onClick={() => setDataWarning(null)} aria-label="Dismiss" data-tip="Dismiss"><I name="close" size={14} /></button>
              </div>
            )}

            {(status === "completed" || status === "passed" || isChallengeFailedStatus(status)) && !showResults && (
              <div className={`tv-banner ${isChallengeFailedStatus(status) ? "bad" : "ok"}`}>
                <EJMark size={20} title="" />
                <b>
                  {status === "passed"
                    ? "Challenge passed"
                    : isChallengeFailedStatus(status)
                      ? propMeta
                        ? "Challenge failed"
                        : "Account breached"
                      : "Session complete"}
                </b>
                {isChallengeFailedStatus(status) && useBacktest.getState().accountState?.breachInfo?.reason && (
                  <span style={{ opacity: 0.85, fontSize: 12 }}>
                    {useBacktest.getState().accountState?.breachInfo?.reason}
                  </span>
                )}
                {isChallengeFailedStatus(status) && (
                  <button type="button" className="tv-linkbtn" onClick={() => useBacktest.getState().restartSession()}>
                    Restart
                  </button>
                )}
                <button type="button" className="tv-linkbtn" onClick={() => useBacktest.getState().setShowResults(true)}>
                  View results
                </button>
              </div>
            )}
          </div>

          {!panelsHidden && !isPhone && <RangeBar />}
          {!panelsHidden && isPhonePortrait && (
            <PhonePortraitDock
              symbol={activeInstrument}
              onOpenTools={() => setToolsSheetOpen(true)}
              onOpenTicket={() => setTicketOpen((o) => !o)}
              onOpenPositions={() => useBacktest.getState().setTradePanelOpen(!useBacktest.getState().tradePanelOpen)}
            />
          )}
          {!panelsHidden && <PaperPanel />}
        </div>

        {/* Desktop Guided NY 9:30 Open Checklist + Trade Coach Dock */}
        {!panelsHidden && !compactDock && conceptEnabled && checklistOpen && (
          <aside className="tv-right-dock" aria-label="Guided NY 9:30 Open Checklist">
            <NyOpenPanel onClose={() => setChecklistOpen(false)} />
          </aside>
        )}

        {/* Desktop Order Ticket Dock */}
        {!panelsHidden && !compactDock && ticketOpen && (
          <aside className="tv-right-dock" aria-label="Order ticket panel">
            <OrderTicket onClose={() => setTicketOpen(false)} />
          </aside>
        )}
      </div>

      <TooltipLayer />
      <ToastHost />

      {intervalSeed !== null && (
        <IntervalPrompt
          initialValue={intervalSeed}
          onConfirm={(tf) => {
            useBacktest.getState().changeTimeframe(tf);
            setIntervalSeed(null);
          }}
          onClose={() => setIntervalSeed(null)}
        />
      )}

      {settingsOpen && <SettingsDialog onClose={() => setSettingsOpen(false)} />}
      {isPhone && (
        <>
          <PhoneToolsSheet open={toolsSheetOpen} onClose={() => setToolsSheetOpen(false)} symbol={activeInstrument} />
          <PhoneRangeSheet open={rangeSheetOpen} onClose={() => setRangeSheetOpen(false)} />
        </>
      )}

      {qrSession && (() => {
        const syncedPane = panes.find((p) => p.id === qrSession.paneId) ?? panes[0];
        const syncedSym = syncedPane?.symbol || activeInstrument;
        const syncedTf = syncedPane?.timeframe || "5m";
        const uniqueSyms = Array.from(new Set(panes.map((p) => p.symbol || activeInstrument)));
        const syncTitle = uniqueSyms.length > 1 ? `${uniqueSyms.join(" + ")} · ${syncedTf}` : `${syncedSym} · ${syncedTf}`;
        return (
          <>
            <QrSyncPopover
              open={qrSession.popoverOpen}
              x={qrSession.x}
              y={qrSession.y}
              title={syncTitle}
              lanUrl={qrSession.lanUrl}
              qrSvg={qrSession.qrSvg}
              expiresAt={qrSession.expiresAt}
              hostStatus={qrSession.hostStatus}
              peerCount={qrSession.peerCount}
              slowConnection={qrSession.mode === "poll"}
              regenerating={qrSession.regenerating}
              onClose={() => setQrSession((cur) => (cur ? { ...cur, popoverOpen: false } : null))}
              onRegenerate={() => startQrSession(qrSession.paneId, qrSession.x, qrSession.y, true)}
              onDisconnect={() => endQrSession()}
            />
            <PhoneSyncPill
              visible={!qrSession.popoverOpen}
              title={syncTitle}
              hostStatus={qrSession.hostStatus}
              peerCount={qrSession.peerCount}
              slowConnection={qrSession.mode === "poll"}
              onShowQr={() => setQrSession((cur) => (cur ? { ...cur, popoverOpen: true } : null))}
              onDisconnect={() => endQrSession()}
            />
          </>
        );
      })()}

      {showResults && (
        <SessionResults onReturnToSessions={() => { void leave(); }} />
      )}
    </div>
  );
}

export default function BacktestSessionPage() {
  return (
    <Suspense fallback={<div className="tv-root" style={{ placeItems: "center", display: "grid" }}><div className="ej-loading"><EJMark size={34} title="" /><span>Loading workspace…</span></div></div>}>
      <BacktestWorkspaceInner />
    </Suspense>
  );
}
