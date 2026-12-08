"use client";

import { useEffect, useRef, useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useBacktest } from "@/lib/backtesting/store";
import { loadSymbolCandles, resolveClock } from "@/lib/backtesting/data/loader";
import { useTheme } from "@/lib/theme";
import ChartPane from "@/components/backtesting/chart-pane";
import IntervalPrompt from "@/components/backtesting/interval-prompt";
import TopToolbar from "@/components/backtesting/top-toolbar";
import LeftToolbar from "@/components/backtesting/left-toolbar";
import ReplayToolbar from "@/components/backtesting/replay-toolbar";
import RangeBar from "@/components/backtesting/range-bar";
import PaperPanel from "@/components/backtesting/paper-panel";
import OrderTicket from "@/components/backtesting/order-ticket";
import SettingsDialog from "@/components/backtesting/settings-dialog";
import SessionResults from "@/components/backtesting/session-results";
import { emitChartCommand, onChartCommand } from "@/components/backtesting/chart-bus";
import FavoritesBar from "@/components/backtesting/favorites-bar";
import { useCompactDock } from "@/components/backtesting/mobile-sheet";
import { useUiPrefs } from "@/lib/backtesting/ui-prefs";
import TooltipLayer from "@/components/backtesting/ej-tooltip";
import ToastHost, { toast } from "@/components/backtesting/ej-toast";
import EJMark from "@/components/backtesting/ej-mark";
import { I } from "@/components/backtesting/tv-icons";
import "@/components/backtesting/tv.css";
import "@/components/backtesting/ej.css";
import "@/components/backtesting/ej-tools.css";
import "@/components/backtesting/ej-responsive.css";

const ALT_TOOLS: Record<string, "trend-line" | "horizontal-line" | "horizontal-ray" | "vertical-line" | "cross-line" | "fib-retracement"> = {
  KeyT: "trend-line", KeyH: "horizontal-line", KeyJ: "horizontal-ray", KeyV: "vertical-line", KeyC: "cross-line", KeyF: "fib-retracement",
};

function BacktestWorkspaceInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("id");
  const { resolved: theme } = useTheme();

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
  const tradePanelOpen = useBacktest((s) => s.tradePanelOpen);
  const setTradePanelOpen = useBacktest((s) => s.setTradePanelOpen);
  const activeOrdersCount = useBacktest((s) => s.openPositions.length + s.pendingOrders.length);
  const compactDock = useCompactDock();
  const favVisible = useUiPrefs((p) => p.fav.visible);

  const [retryNonce, setRetryNonce] = useState(0);
  const [intervalSeed, setIntervalSeed] = useState<string | null>(null);

  // Leaving the workspace. A session opened from the journal ("Replay this trade" / "Open day") is throw-away:
  // never saved to IndexedDB or Drive; reset memory and return to the journal. Normal backtests are saved and return to the Lab.
  const isJournalReplaySession = Boolean(config?.journalReplay || config?.replayTrade);
  const leave = async () => {
    const st = useBacktest.getState();
    if (st.config?.journalReplay || st.config?.replayTrade) {
      const { discardReplaySession } = await import("@/lib/backtesting/persistence");
      await discardReplaySession(st.sessionId);
      try { sessionStorage.removeItem("edgebook.backtesting.pendingConfig"); } catch { /* ignore */ }
      st.reset();
      router.push("/journal");
      return;
    }
    await saveSession();
    const { flushBacktestsToCloud } = await import("@/lib/backtesting/persistence");
    await flushBacktestsToCloud();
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

  // Context menu → Settings…
  useEffect(() => onChartCommand((c) => { if (c.type === "settings") setSettingsOpen(true); }), []);

  // Load session from IndexedDB if we have an ID (or switched session ID)
  useEffect(() => {
    if (sessionId && useBacktest.getState().sessionId !== sessionId) {
      void loadSession(sessionId);
    }
  }, [sessionId, loadSession]);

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
                setCurrentTime(resolveClock(partial, resumeTarget));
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
      setCurrentTime(resolveClock(anchor.candles, st.currentTime));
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

  // Playback timer — ONE interval, owned by this effect (no shared ref), so
  // pausing / changing speed always clears exactly the interval that was started.
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      const st = useBacktest.getState();
      if (!st.playing) return;
      st.advanceClock();
    }, 1000 / speed);
    return () => clearInterval(id);
  }, [playing, speed]);

  // Keyboard: TradingView shortcuts + the app's replay keys
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const st = useBacktest.getState();
      const canTrade = st.status === "paused" || st.status === "running";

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
        if (st.status !== "completed" && st.status !== "breached") st.setPlaying(!st.playing);
      } else if (e.key === "ArrowRight") { e.preventDefault(); if (!st.playing) st.advanceClock(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); if (!st.playing) st.stepBack(); }
      else if (e.key === "Escape") {
        if (panelsRef.current.hidden) { panelsRef.current.toggle(); return; }
        if (st.expandedPaneId) { st.restoreLayout(); return; }
        st.setActiveDrawingTool("cursor");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Auto-save periodically + debounced on edits + flush on tab hide/leave (skip throw-away journal replays)
  useEffect(() => {
    if (!config || config.journalReplay || config.replayTrade) return;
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
      if (config && !config.journalReplay && !config.replayTrade) void saveSession();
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

  return (
    <div className="tv-root" data-tv-theme={theme}>
      {!panelsHidden && <TopToolbar
        onToggleFocus={togglePanels}
        onBack={() => { void leave(); }}
        replayOpen={replayOpen}
        onToggleReplay={() => setReplayOpen((o) => !o)}
        ticketOpen={ticketOpen}
        onToggleTicket={() => setTicketOpen((o) => !o)}
        onOpenSettings={() => setSettingsOpen(true)}
      />}

      <div className="tv-body">
        {!panelsHidden && <LeftToolbar symbol={activeInstrument} />}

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

            {compactDock && favVisible && !panelsHidden && <FavoritesBar />}
            {replayOpen && <ReplayToolbar shifted={!!selectedDrawingId} onClose={() => setReplayOpen(false)} />}
            {ticketOpen && compactDock && <OrderTicket onClose={() => setTicketOpen(false)} />}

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

            {(status === "completed" || status === "breached") && !showResults && (
              <div className={`tv-banner ${status === "completed" ? "ok" : "bad"}`}>
                <EJMark size={20} title="" />
                <b>{status === "completed" ? "Session complete" : "Account breached"}</b>
                <button type="button" className="tv-linkbtn" onClick={() => useBacktest.getState().setShowResults(true)}>View results</button>
              </div>
            )}
          </div>

          {!panelsHidden && <RangeBar />}
          {!panelsHidden && <PaperPanel />}
        </div>

        {/* Desktop TradingView Right Panel & Slim Utility Rail */}
        {!panelsHidden && !compactDock && ticketOpen && (
          <aside className="tv-right-dock" aria-label="Order ticket panel">
            <OrderTicket onClose={() => setTicketOpen(false)} />
          </aside>
        )}
        {!panelsHidden && !compactDock && (
          <aside className="tv-right-rail" aria-label="Workspace panels">
            <button
              type="button"
              className={`ej-lbtn${ticketOpen ? " is-on" : ""}`}
              data-tip="Order Panel"
              data-tip-side="left"
              aria-label="Order Panel"
              aria-pressed={ticketOpen}
              onClick={() => setTicketOpen((o) => !o)}
            >
              <I name="trade" size={18} filled={ticketOpen} />
            </button>
            <button
              type="button"
              className={`ej-lbtn${tradePanelOpen ? " is-on" : ""}`}
              data-tip={tradePanelOpen ? "Hide Paper Trading" : "Paper Trading"}
              data-tip-side="left"
              aria-label="Paper Trading panel"
              aria-pressed={tradePanelOpen}
              onClick={() => setTradePanelOpen(!tradePanelOpen)}
            >
              <I name="list" size={18} />
              {activeOrdersCount > 0 && <span className="tv-rail-dot" aria-hidden="true" />}
            </button>
            <button
              type="button"
              className={`ej-lbtn${replayOpen ? " is-on" : ""}`}
              data-tip="Bar Replay controls"
              data-tip-side="left"
              aria-label="Bar Replay controls"
              aria-pressed={replayOpen}
              onClick={() => setReplayOpen((o) => !o)}
            >
              <I name="replay" size={18} filled={replayOpen} />
            </button>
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
