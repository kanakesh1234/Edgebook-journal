"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { CHART_LAYOUTS, type ChartLayoutId } from "@/lib/backtesting/layouts";
import { setThemeChoice, useTheme } from "@/lib/theme";
import { formatMoney } from "@/lib/format";
import type { ChartType } from "@/lib/backtesting/types";
import { QUICK_TF, TF_GROUPS, tfName } from "@/lib/backtesting/timeframes-ui";
import { emitChartCommand } from "./chart-bus";
import { fmtPrice } from "./drawings/render";
import { I } from "./tv-icons";
import { focusFirstItem, onMenuKeyDown, useOutside } from "./tv-ui";
import { toast } from "./ej-toast";
import AnimatedNumber from "./ej-number";
import IndicatorsMenu from "./indicators-menu";
import ConceptsMenu from "./concept-engine/concepts-menu";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import MobileSheet, { useCompactDock, useMobileUI, usePhoneLayout } from "./mobile-sheet";

const CHART_TYPES: Array<{ id: ChartType; label: string; icon: string }> = [
  { id: "bar", label: "Bars", icon: "bars" },
  { id: "candlestick", label: "Candles", icon: "candles" },
  { id: "hollow-candles", label: "Hollow candles", icon: "hollow" },
  { id: "line", label: "Line", icon: "line" },
  { id: "area", label: "Area", icon: "area" },
  { id: "baseline", label: "Baseline", icon: "baseline" },
];

function Dropdown({
  button,
  children,
  align = "left",
  title,
  active,
  sheetTitle,
  searchable,
}: {
  button: React.ReactNode;
  children: (close: () => void) => React.ReactNode;
  align?: "left" | "right";
  title: string;
  active?: boolean;
  sheetTitle?: string;
  searchable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const mobile = useMobileUI();
  useOutside(ref, open && !mobile, close);
  useEffect(() => {
    if (open && !mobile) focusFirstItem(menuRef.current);
  }, [open, mobile]);
  return (
    <div className="tv-dd" ref={ref}>
      <button
        type="button"
        data-tip={title}
        aria-label={title}
        aria-haspopup="menu"
        aria-expanded={open}
        className={`tv-tbtn${open || active ? " is-on" : ""}`}
        style={{ touchAction: "manipulation" }}
        onClick={() => setOpen((o) => !o)}
      >
        {button}
      </button>
      {mobile ? (
        <MobileSheet open={open} onClose={close} title={sheetTitle ?? title} searchable={searchable}>
          {() => (
            <div className="ej-sheet-scroll" role="menu">
              {children(close)}
            </div>
          )}
        </MobileSheet>
      ) : (
        open && (
          <div
            ref={menuRef}
            className="tv-menu"
            role="menu"
            aria-label={title}
            style={align === "right" ? { left: "auto", right: 0 } : undefined}
            onKeyDown={(e) => {
              onMenuKeyDown(e, menuRef.current, () => {
                close();
                (ref.current?.querySelector("button") as HTMLElement | null)?.focus();
              });
            }}
          >
            {children(close)}
          </div>
        )
      )}
    </div>
  );
}

const fmtPnl = (v: number) => `${v > 0 ? "+" : ""}${formatMoney(v)}`;

function LayoutGlyph({ id, size = 18 }: { id: ChartLayoutId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      {id === "1" && <rect x="2.5" y="3.5" width="15" height="13" rx="2" />}
      {id === "2v" && (
        <>
          <rect x="2.5" y="3.5" width="6.7" height="13" rx="1.6" />
          <rect x="10.8" y="3.5" width="6.7" height="13" rx="1.6" />
        </>
      )}
      {id === "2h" && (
        <>
          <rect x="2.5" y="3.5" width="15" height="5.7" rx="1.6" />
          <rect x="2.5" y="10.8" width="15" height="5.7" rx="1.6" />
        </>
      )}
      {id === "3l" && (
        <>
          <rect x="2.5" y="3.5" width="6.7" height="13" rx="1.6" />
          <rect x="10.8" y="3.5" width="6.7" height="5.7" rx="1.6" />
          <rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.6" />
        </>
      )}
      {id === "3t" && (
        <>
          <rect x="2.5" y="3.5" width="15" height="5.7" rx="1.6" />
          <rect x="2.5" y="10.8" width="6.7" height="5.7" rx="1.6" />
          <rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.6" />
        </>
      )}
      {id === "3v" && (
        <>
          <rect x="2" y="3.5" width="4.4" height="13" rx="1.3" />
          <rect x="7.8" y="3.5" width="4.4" height="13" rx="1.3" />
          <rect x="13.6" y="3.5" width="4.4" height="13" rx="1.3" />
        </>
      )}
      {id === "4" && (
        <>
          <rect x="2.5" y="3.5" width="6.7" height="5.7" rx="1.5" />
          <rect x="10.8" y="3.5" width="6.7" height="5.7" rx="1.5" />
          <rect x="2.5" y="10.8" width="6.7" height="5.7" rx="1.5" />
          <rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.5" />
        </>
      )}
    </svg>
  );
}

interface Props {
  onBack: () => void;
  replayOpen: boolean;
  onToggleReplay: () => void;
  ticketOpen: boolean;
  onToggleTicket: () => void;
  onOpenSettings: () => void;
  onToggleFocus: () => void;
  onOpenTools?: () => void;
  onOpenRange?: () => void;
}

export default function TopToolbar({
  onBack,
  replayOpen,
  onToggleReplay,
  ticketOpen,
  onToggleTicket,
  onOpenSettings,
  onToggleFocus,
  onOpenTools,
  onOpenRange,
}: Props) {
  const config = useBacktest((s) => s.config);
  const instruments = useBacktest((s) => s.instruments);
  const active = useBacktest((s) => s.activeInstrument);
  const switchInstrument = useBacktest((s) => s.switchInstrument);
  const timeframe = useBacktest((s) => s.timeframe);
  const changeTimeframe = useBacktest((s) => s.changeTimeframe);
  const chartType = useBacktest((s) => s.chartType);
  const setChartType = useBacktest((s) => s.setChartType);
  const layout = useBacktest((s) => s.layout);
  const setLayout = useBacktest((s) => s.setLayout);
  const account = useBacktest((s) => s.accountState);
  const alerts = useBacktest((s) => s.alerts);
  const addAlert = useBacktest((s) => s.addAlert);
  const removeAlert = useBacktest((s) => s.removeAlert);
  const candleData = useBacktest((s) => s.candleData);
  const undo = useBacktest((s) => s.undoDrawing);
  const redo = useBacktest((s) => s.redoDrawing);
  const canUndo = useBacktest((s) => (s.drawHistory.past[s.activeInstrument] || []).length > 0);
  const canRedo = useBacktest((s) => (s.drawHistory.future[s.activeInstrument] || []).length > 0);
  const endSession = useBacktest((s) => s.endSession);
  const saveSession = useBacktest((s) => s.saveSession);
  const setShowResults = useBacktest((s) => s.setShowResults);
  const tradePanelOpen = useBacktest((s) => s.tradePanelOpen);
  const setTradePanelOpen = useBacktest((s) => s.setTradePanelOpen);
  const { resolved: theme } = useTheme();

  const lastClose = (candleData[active] || []).at(-1)?.close ?? null;
  const [alertPrice, setAlertPrice] = useState("");
  const spec = resolveInstrumentSpec(active);
  const myAlerts = alerts.filter((a) => a.symbol === active && !a.triggered);
  const curType = CHART_TYPES.find((c) => c.id === chartType) ?? CHART_TYPES[1];

  const mobile = useMobileUI();
  const compactDock = useCompactDock();
  const { isPhone, isPhonePortrait, isPhoneLandscape } = usePhoneLayout();

  // Measure actual toolbar width so End is ALWAYS fully visible — never clip, wrap, or scroll sideways.
  const barRef = useRef<HTMLDivElement>(null);
  const [barWidth, setBarWidth] = useState<number>(1440);
  useEffect(() => {
    const el = barRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const update = () => setBarWidth(el.clientWidth || window.innerWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Responsive collapse tiers (low-priority items move cleanly into "More" menu)
  const showQuickTf = !mobile && barWidth >= 1320;
  const showInlineReplayAndAlert = !mobile && !compactDock && barWidth >= 1060;
  const showInlineChartType = !mobile && !compactDock && barWidth >= 960;
  const showInlineUndoRedo = !mobile && barWidth >= 1220;
  const showInlineUtilities = !mobile && barWidth >= 1380;
  const showAccountNums = !mobile && barWidth >= 820;

  const conceptEnabled = useConceptEngineUI((s) => s.enabled);
  const cleanMode = useConceptEngineUI((s) => s.cleanMode);
  const setCleanMode = useConceptEngineUI((s) => s.setCleanMode);
  const checklistOpen = useConceptEngineUI((s) => s.checklistOpen);
  const toggleChecklist = useConceptEngineUI((s) => s.toggleChecklist);
  const [moreOpen, setMoreOpen] = useState(false);

  const handleEnd = async () => {
    endSession();
    if (!config?.journalReplay && !config?.replayTrade) {
      await saveSession();
    }
    setShowResults(true);
  };

  return (
    <div ref={barRef} className="tv-top tv-top-clean">
      {/* 1. Back */}
      <button
        type="button"
        className="tv-tbtn"
        onClick={onBack}
        data-tip="Back to sessions"
        aria-label="Back to sessions"
      >
        <I name="back" size={19} />
      </button>
      <i className="tv-sep" />

      {/* 2. Instrument & Timeframe */}
      <Dropdown
        title="Change symbol"
        sheetTitle="Select symbol"
        searchable
        button={<span className="tv-symbol">{active || "—"}</span>}
      >
        {(close) => (
          <>
            <div className="tv-menu-head">Session</div>
            {instruments.map((sym) => {
              const sp = resolveInstrumentSpec(sym);
              return (
                <button
                  key={sym}
                  type="button"
                  role="menuitemradio"
                  aria-checked={sym === active}
                  className={`tv-menu-item${sym === active ? " is-active" : ""}`}
                  onClick={() => {
                    switchInstrument(sym);
                    close();
                  }}
                >
                  <span>
                    <b>{sym}</b> <span className="ej-dim">{sp.name}</span>
                  </span>
                  <span className="ej-trail">
                    <kbd>{sp.exchange}</kbd>
                    {sym === active && <I name="check" size={16} />}
                  </span>
                </button>
              );
            })}
          </>
        )}
      </Dropdown>

      {showQuickTf &&
        QUICK_TF.map((tf) => (
          <button
            key={tf}
            type="button"
            data-tip={tfName(tf)}
            aria-label={tfName(tf)}
            aria-pressed={timeframe === tf}
            className={`tv-tbtn ej-num tv-tf-quick${timeframe === tf ? " tv-tf-active" : ""}`}
            onClick={() => changeTimeframe(tf)}
          >
            {tf.replace("1D", "D")}
          </button>
        ))}
      {showQuickTf && !QUICK_TF.includes(timeframe) && (
        <button
          type="button"
          className="tv-tbtn ej-num tv-tf-active tv-tf-quick"
          aria-pressed="true"
          aria-label={tfName(timeframe)}
        >
          {timeframe.replace("1D", "D")}
        </button>
      )}
      <Dropdown
        title="Time interval"
        sheetTitle="Select timeframe"
        button={
          showQuickTf ? (
            <I name="chevronDown" size={15} />
          ) : (
            <span className="ej-num" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
              {timeframe.replace("1D", "D")}
              <I name="chevronDown" size={13} />
            </span>
          )
        }
      >
        {(close) => (
          <>
            {TF_GROUPS.map((g) => (
              <div key={g.title}>
                <div className="tv-menu-head">{g.title}</div>
                {g.items.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    role="menuitemradio"
                    aria-checked={tf === timeframe}
                    className={`tv-menu-item${tf === timeframe ? " is-active" : ""}`}
                    onClick={() => {
                      changeTimeframe(tf);
                      close();
                    }}
                  >
                    <span>{tfName(tf)}</span>
                    {tf === timeframe && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
      </Dropdown>
      <i className="tv-sep" />

      {/* 3. Chart tools */}
      {showInlineChartType && (
        <Dropdown title={`Chart type: ${curType.label}`} button={<I name={curType.icon} size={18} />}>
          {(close) => (
            <>
              {CHART_TYPES.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={c.id === chartType}
                  className={`tv-menu-item${c.id === chartType ? " is-active" : ""}`}
                  onClick={() => {
                    setChartType(c.id);
                    close();
                  }}
                >
                  <span>
                    <I name={c.icon} size={18} />
                    {c.label}
                  </span>
                  {c.id === chartType && <I name="check" size={16} />}
                </button>
              ))}
            </>
          )}
        </Dropdown>
      )}

      {!isPhone && <IndicatorsMenu />}
      {!isPhone && <ConceptsMenu />}

      {isPhone && onOpenTools && isPhoneLandscape && (
        <button
          type="button"
          className="tv-tbtn ej-phone-top-ic"
          aria-label="Drawing tools"
          title="Drawing tools"
          style={{ touchAction: "manipulation" }}
          onClick={onOpenTools}
        >
          <I name="trendLine" size={17} />
        </button>
      )}
      {isPhone && onOpenRange && (
        <button
          type="button"
          className="tv-tbtn ej-phone-top-ic"
          aria-label="Date range and scale"
          title="Date range and scale"
          style={{ touchAction: "manipulation" }}
          onClick={onOpenRange}
        >
          <I name="calendar" size={17} />
        </button>
      )}
      {isPhoneLandscape && (
        <button
          type="button"
          className="tv-tbtn ej-phone-top-ic"
          aria-label="Fullscreen"
          title="Fullscreen"
          style={{ touchAction: "manipulation" }}
          onClick={onToggleFocus}
        >
          <I name="fullscreen" size={17} />
        </button>
      )}

      {conceptEnabled && barWidth >= 1180 && (
        <div
          role="group"
          aria-label="Concept chart view mode"
          style={{
            display: "inline-flex",
            alignItems: "center",
            borderRadius: 7,
            border: "1px solid var(--tv-hair)",
            padding: 2,
            gap: 1,
            marginLeft: 2,
          }}
        >
          <button
            type="button"
            aria-pressed={cleanMode === "clean"}
            data-tip="Clean chart: anchors + SMT + top HTF items"
            onClick={() => setCleanMode("clean")}
            style={{
              padding: "2px 7px",
              borderRadius: 5,
              fontSize: 11,
              fontWeight: cleanMode === "clean" ? 600 : 500,
              border: "none",
              background: cleanMode === "clean" ? "rgba(229, 185, 107, 0.18)" : "transparent",
              color: cleanMode === "clean" ? "#e5b96b" : "var(--tv-muted)",
              cursor: "pointer",
            }}
          >
            Clean
          </button>
          <button
            type="button"
            aria-pressed={cleanMode === "show_all"}
            data-tip="Show all detected concepts"
            onClick={() => setCleanMode("show_all")}
            style={{
              padding: "2px 7px",
              borderRadius: 5,
              fontSize: 11,
              fontWeight: cleanMode === "show_all" ? 600 : 500,
              border: "none",
              background: cleanMode === "show_all" ? "rgba(255, 255, 255, 0.1)" : "transparent",
              color: cleanMode === "show_all" ? "var(--tv-text)" : "var(--tv-muted)",
              cursor: "pointer",
            }}
          >
            All
          </button>
        </div>
      )}

      {showInlineReplayAndAlert && (
        <>
          <Dropdown
            title="Create alert"
            active={myAlerts.length > 0}
            button={
              <>
                <I name="alert" size={18} filled={myAlerts.length > 0} />
                {barWidth >= 1280 && <span>Alert{myAlerts.length ? ` ${myAlerts.length}` : ""}</span>}
              </>
            }
          >
            {(close) => (
              <div className="ej-alertpop">
                <div className="tv-menu-head">{active} crossing</div>
                <div className="tv-row ej-alertrow">
                  <input
                    className="ej-input"
                    aria-label="Alert price"
                    onKeyDown={(e) => e.stopPropagation()}
                    type="number"
                    inputMode="decimal"
                    step={spec?.tickSize ?? 0.25}
                    placeholder={lastClose !== null ? fmtPrice(lastClose) : "Price"}
                    value={alertPrice}
                    onChange={(e) => setAlertPrice(e.target.value)}
                    style={{ fontSize: 14 }}
                  />
                  <button
                    type="button"
                    className="tv-btn primary"
                    style={{ flex: "none" }}
                    disabled={lastClose === null || !(parseFloat(alertPrice) > 0)}
                    onClick={() => {
                      const p = parseFloat(alertPrice);
                      if (lastClose === null || !(p > 0)) return;
                      addAlert(active, p, p >= lastClose ? "up" : "down");
                      toast({ text: `Alert set · ${active} ${p >= lastClose ? "above" : "below"} ${fmtPrice(p)}` });
                      setAlertPrice("");
                      close();
                    }}
                  >
                    Create
                  </button>
                </div>
                {myAlerts.length === 0 ? (
                  <div className="ej-empty-inline">No active alerts. Replay pauses when one is hit.</div>
                ) : (
                  myAlerts.map((a) => (
                    <div key={a.id} className="tv-setrow">
                      <span className="ej-num">
                        {a.direction === "up" ? "▲" : "▼"} {fmtPrice(a.price)}
                      </span>
                      <button
                        type="button"
                        className="tv-linkbtn"
                        onClick={() => {
                          removeAlert(a.id);
                          toast({
                            kind: "info",
                            text: `Alert removed · ${fmtPrice(a.price)}`,
                            action: { label: "Undo", run: () => addAlert(a.symbol, a.price, a.direction) },
                          });
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </Dropdown>

          <button
            type="button"
            className={`tv-tbtn${replayOpen ? " is-on" : ""}`}
            data-tip="Replay controls"
            aria-label="Replay controls"
            aria-pressed={replayOpen}
            onClick={onToggleReplay}
          >
            <I name="replay" size={18} filled={replayOpen} />
            {barWidth >= 1260 && <span>Replay</span>}
          </button>
        </>
      )}

      {showInlineUndoRedo && (
        <>
          <button
            type="button"
            className="tv-tbtn"
            data-tip="Undo (Ctrl+Z)"
            aria-label="Undo"
            disabled={!canUndo}
            onClick={() => undo(active)}
          >
            <I name="undo" size={18} />
          </button>
          <button
            type="button"
            className="tv-tbtn"
            data-tip="Redo (Ctrl+Y)"
            aria-label="Redo"
            disabled={!canRedo}
            onClick={() => redo(active)}
          >
            <I name="redo" size={18} />
          </button>
        </>
      )}

      {showInlineUtilities && (
        <>
          <Dropdown
            title="Chart layout"
            align="right"
            active={layout !== "1"}
            button={<LayoutGlyph id={layout} size={17} />}
          >
            {(close) => (
              <div className="ej-layout-grid" role="group" aria-label="Chart layout">
                {CHART_LAYOUTS.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    data-tip={l.label}
                    aria-label={l.label}
                    aria-pressed={layout === l.id}
                    className={`ej-layout-opt${layout === l.id ? " is-active" : ""}`}
                    onClick={() => {
                      setLayout(l.id);
                      close();
                    }}
                  >
                    <LayoutGlyph id={l.id} size={20} />
                  </button>
                ))}
              </div>
            )}
          </Dropdown>
          <button type="button" className="tv-tbtn" data-tip="Settings" aria-label="Settings" onClick={onOpenSettings}>
            <I name="settings" size={17} />
          </button>
          <button
            type="button"
            className="tv-tbtn"
            data-tip="Toggle light / dark"
            aria-label="Toggle light or dark theme"
            onClick={() => setThemeChoice(theme === "dark" ? "light" : "dark")}
          >
            <I name={theme === "dark" ? "sun" : "moon"} size={17} />
          </button>
          <button
            type="button"
            className="tv-tbtn"
            data-tip="Fullscreen (Shift+F)"
            aria-label="Hide panels"
            onClick={onToggleFocus}
          >
            <I name="fullscreen" size={17} />
          </button>
        </>
      )}

      {/* Desktop "More" overflow menu — holds all lower-priority items when width shrinks */}
      {!mobile && (
        <Dropdown
          title="More tools"
          align="right"
          button={<span style={{ fontSize: 15, letterSpacing: "0.05em", lineHeight: 1 }}>•••</span>}
        >
          {(close) => (
            <>
              {!showInlineChartType && (
                <>
                  <div className="tv-menu-head">Chart style</div>
                  {CHART_TYPES.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={c.id === chartType}
                      className={`tv-menu-item${c.id === chartType ? " is-active" : ""}`}
                      onClick={() => {
                        setChartType(c.id);
                        close();
                      }}
                    >
                      <span>
                        <I name={c.icon} size={17} />
                        {c.label}
                      </span>
                      {c.id === chartType && <I name="check" size={15} />}
                    </button>
                  ))}
                  <div className="tv-menu-sep" />
                </>
              )}

              {!showInlineReplayAndAlert && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className={`tv-menu-item${replayOpen ? " is-active" : ""}`}
                    onClick={() => {
                      onToggleReplay();
                      close();
                    }}
                  >
                    <span>
                      <I name="replay" size={17} />
                      {replayOpen ? "Hide replay bar" : "Show replay bar"}
                    </span>
                  </button>
                  <div className="tv-menu-sep" />
                </>
              )}

              {!showInlineUndoRedo && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    className="tv-menu-item"
                    disabled={!canUndo}
                    onClick={() => {
                      undo(active);
                      close();
                    }}
                  >
                    <span>
                      <I name="undo" size={17} />
                      Undo
                    </span>
                    <kbd>Ctrl+Z</kbd>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tv-menu-item"
                    disabled={!canRedo}
                    onClick={() => {
                      redo(active);
                      close();
                    }}
                  >
                    <span>
                      <I name="redo" size={17} />
                      Redo
                    </span>
                    <kbd>Ctrl+Y</kbd>
                  </button>
                  <div className="tv-menu-sep" />
                </>
              )}

              {!showInlineUtilities && (
                <>
                  <div className="tv-menu-head">Layout</div>
                  <div className="ej-layout-grid" role="group" aria-label="Chart layout">
                    {CHART_LAYOUTS.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        data-tip={l.label}
                        aria-label={l.label}
                        aria-pressed={layout === l.id}
                        className={`ej-layout-opt${layout === l.id ? " is-active" : ""}`}
                        onClick={() => {
                          setLayout(l.id);
                          close();
                        }}
                      >
                        <LayoutGlyph id={l.id} size={18} />
                      </button>
                    ))}
                  </div>
                  <div className="tv-menu-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="tv-menu-item"
                    onClick={() => {
                      onOpenSettings();
                      close();
                    }}
                  >
                    <span>
                      <I name="settings" size={17} />
                      Chart settings
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tv-menu-item"
                    onClick={() => {
                      setThemeChoice(theme === "dark" ? "light" : "dark");
                      close();
                    }}
                  >
                    <span>
                      <I name={theme === "dark" ? "sun" : "moon"} size={17} />
                      {theme === "dark" ? "Light mode" : "Dark mode"}
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="tv-menu-item"
                    onClick={() => {
                      onToggleFocus();
                      close();
                    }}
                  >
                    <span>
                      <I name="fullscreen" size={17} />
                      Focus mode
                    </span>
                    <kbd>Shift+F</kbd>
                  </button>
                  <div className="tv-menu-sep" />
                </>
              )}

              {conceptEnabled && (
                <button
                  type="button"
                  role="menuitem"
                  className={`tv-menu-item${checklistOpen ? " is-active" : ""}`}
                  onClick={() => {
                    toggleChecklist();
                    close();
                  }}
                >
                  <span>
                    <I name="check" size={17} />
                    NY 9:30 Checklist
                  </span>
                </button>
              )}

              <button
                type="button"
                role="menuitem"
                className="tv-menu-item"
                onClick={() => {
                  emitChartCommand({ type: "screenshot", mode: "download" });
                  toast({ text: "Chart image saved" });
                  close();
                }}
              >
                <span>
                  <I name="camera" size={17} />
                  Download snapshot
                </span>
                <kbd>Alt+S</kbd>
              </button>
              <button
                type="button"
                role="menuitem"
                className="tv-menu-item"
                onClick={() => {
                  emitChartCommand({ type: "screenshot", mode: "copy" });
                  toast({ text: "Chart image copied" });
                  close();
                }}
              >
                <span>
                  <I name="camera" size={17} />
                  Copy snapshot
                </span>
              </button>
            </>
          )}
        </Dropdown>
      )}

      {/* Mobile: ••• overflow sheet */}
      {mobile && (
        <>
          <button
            type="button"
            className="ej-more-btn tv-tbtn"
            aria-label="More options"
            style={{ touchAction: "manipulation" }}
            onClick={() => setMoreOpen(true)}
          >
            •••
          </button>
          <MobileSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Workspace options">
            <div role="menu">
              {isPhone && (
                <div className="ej-sheet-tool-bar">
                  <IndicatorsMenu />
                  <ConceptsMenu />
                </div>
              )}
              {onOpenTools && (
                <button
                  type="button"
                  role="menuitem"
                  className="ej-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenTools();
                  }}
                >
                  <I name="trendLine" size={20} />
                  Drawing tools
                </button>
              )}
              {onOpenRange && (
                <button
                  type="button"
                  role="menuitem"
                  className="ej-sheet-row"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenRange();
                  }}
                >
                  <I name="calendar" size={20} />
                  Range, time &amp; scale
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={`ej-sheet-row${tradePanelOpen ? " is-on" : ""}`}
                onClick={() => {
                  setTradePanelOpen(!tradePanelOpen);
                  setMoreOpen(false);
                }}
              >
                <I name="wallet" size={20} />
                {tradePanelOpen ? "Hide Paper Trading" : "Paper Trading panel"}
              </button>
              <button
                type="button"
                role="menuitem"
                className={`ej-sheet-row${ticketOpen ? " is-on" : ""}`}
                onClick={() => {
                  onToggleTicket();
                  setMoreOpen(false);
                }}
              >
                <I name="more" size={20} />
                Order ticket
              </button>
              {!isPhonePortrait && (
                <button
                  type="button"
                  role="menuitem"
                  className={`ej-sheet-row${replayOpen ? " is-on" : ""}`}
                  onClick={() => {
                    onToggleReplay();
                    setMoreOpen(false);
                  }}
                >
                  <I name="replay" size={20} filled={replayOpen} />
                  {replayOpen ? "Hide replay bar" : "Show replay bar"}
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className="ej-sheet-row"
                onClick={() => {
                  setMoreOpen(false);
                  onToggleFocus();
                }}
              >
                <I name="fullscreen" size={20} />
                Fullscreen
              </button>
              <div style={{ height: 1, background: "var(--tv-hair)", margin: "6px 0" }} />
              <div className="tv-menu-head">Chart style</div>
              <div className="ej-phone-grid-3">
                {CHART_TYPES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={c.id === chartType}
                    className={`ej-phone-chip-btn${c.id === chartType ? " is-on" : ""}`}
                    onClick={() => {
                      setChartType(c.id);
                      setMoreOpen(false);
                    }}
                  >
                    <I name={c.icon} size={15} />
                    <span>{c.label}</span>
                  </button>
                ))}
              </div>
              <div style={{ height: 1, background: "var(--tv-hair)", margin: "8px 0 6px" }} />
              <div className="ej-phone-grid-2">
                <button
                  type="button"
                  role="menuitem"
                  className="ej-phone-chip-btn"
                  disabled={!canUndo}
                  onClick={() => {
                    undo(active);
                    setMoreOpen(false);
                  }}
                >
                  <I name="undo" size={16} />
                  <span>Undo</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ej-phone-chip-btn"
                  disabled={!canRedo}
                  onClick={() => {
                    redo(active);
                    setMoreOpen(false);
                  }}
                >
                  <I name="redo" size={16} />
                  <span>Redo</span>
                </button>
              </div>
              <div style={{ height: 1, background: "var(--tv-hair)", margin: "8px 0 6px" }} />
              <button
                type="button"
                role="menuitem"
                className="ej-sheet-row"
                onClick={() => {
                  onOpenSettings();
                  setMoreOpen(false);
                }}
              >
                <I name="settings" size={20} />
                Settings
              </button>
              <button
                type="button"
                role="menuitem"
                className="ej-sheet-row"
                onClick={() => {
                  setThemeChoice(theme === "dark" ? "light" : "dark");
                  setMoreOpen(false);
                }}
              >
                <I name={theme === "dark" ? "sun" : "moon"} size={20} />
                {theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <button
                type="button"
                role="menuitem"
                className="ej-sheet-row"
                onClick={() => {
                  emitChartCommand({ type: "screenshot", mode: "download" });
                  toast({ text: "Chart image saved" });
                  setMoreOpen(false);
                }}
              >
                <I name="camera" size={20} />
                Download snapshot
              </button>
            </div>
          </MobileSheet>
        </>
      )}

      <span className="tv-grow" />

      {/* 4. Account numbers */}
      {account && showAccountNums && (
        <button
          type="button"
          className="tv-top-acct"
          data-tip="Toggle account panel"
          aria-label="Account balance and net P&L"
          onClick={() => setTradePanelOpen(!tradePanelOpen)}
        >
          <span className="tv-top-acct-item">
            <small>Bal</small>
            <b className="ej-num">{formatMoney(account.balance)}</b>
          </span>
          <span className="tv-top-acct-sep" aria-hidden />
          <span className="tv-top-acct-item">
            <small>P&amp;L</small>
            <b
              className={`ej-num${account.netPnl > 0 ? " tv-up" : account.netPnl < 0 ? " tv-down" : ""}`}
            >
              <AnimatedNumber tau={240} value={account.netPnl} format={fmtPnl} />
            </b>
          </span>
        </button>
      )}

      {account && mobile && (
        <button
          type="button"
          className={`ej-pnl-chip${account.netPnl > 0 ? " up" : account.netPnl < 0 ? " down" : ""}`}
          aria-label={`Net P&L ${fmtPnl(account.netPnl)}`}
          aria-expanded={tradePanelOpen}
          style={{ touchAction: "manipulation" }}
          onClick={() => setTradePanelOpen(!tradePanelOpen)}
        >
          <AnimatedNumber tau={240} value={account.netPnl} format={fmtPnl} />
        </button>
      )}

      {/* 5. Trade (on portrait phone, Sell/Buy + Ticket sit in thumb-reach PhonePortraitDock) */}
      {!isPhonePortrait && (
        <button
          type="button"
          className={`tv-trade-btn${ticketOpen ? " is-on" : ""}`}
          onClick={onToggleTicket}
          data-tip="Order ticket"
          aria-pressed={ticketOpen}
          style={{ touchAction: "manipulation", flex: "none" }}
        >
          Trade
        </button>
      )}

      {/* 6. End — ALWAYS fully visible */}
      <button
        type="button"
        className="tv-end"
        onClick={handleEnd}
        data-tip="End session and view results"
        style={{ touchAction: "manipulation", flex: "none" }}
      >
        End
      </button>
    </div>
  );
}
