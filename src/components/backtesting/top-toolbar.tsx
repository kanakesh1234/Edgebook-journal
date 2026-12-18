"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import { useApp } from "@/lib/store";
import { resolveReplayStrategy } from "@/lib/strategies";
import { formatCompactSizeLabel, resolvePropMetaFromConfig } from "@/lib/backtesting/prop-challenge";
import { formatTimeWindowFooter, resolveWindowFromConfig } from "@/lib/backtesting/time-window";
import { FirmLogo } from "@/components/lab/firm-logo";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { CHART_LAYOUTS, type ChartLayoutId } from "@/lib/backtesting/layouts";
import { setThemeChoice, useTheme } from "@/lib/theme";
import { formatMoney } from "@/lib/format";
import type { ChartType, Timeframe } from "@/lib/backtesting/types";
import { emitChartCommand } from "./chart-bus";
import { fmtPrice } from "./drawings/render";
import { I } from "./tv-icons";
import { focusFirstItem, onMenuKeyDown, useOutside } from "./tv-ui";
import { toast } from "./ej-toast";
import AnimatedNumber from "./ej-number";
import IndicatorsMenu from "./indicators-menu";
import ConceptsMenu from "./concept-engine/concepts-menu";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import EJMark from "./ej-mark";
import MobileSheet, { useCompactDock, useMobileUI } from "./mobile-sheet";

const QUICK_TF: Timeframe[] = ["30s", "1m", "3m", "5m", "15m", "1h", "4h"];
const TF_GROUPS: Array<{ title: string; items: Timeframe[] }> = [
  { title: "Seconds", items: ["1s", "5s", "10s", "15s", "30s"] },
  { title: "Minutes", items: ["1m", "2m", "3m", "5m", "10m", "15m", "30m"] },
  { title: "Hours", items: ["1h", "2h", "4h"] },
  { title: "Days", items: ["1D"] },
];
const tfName = (tf: string) => ({ "1h": "1 hour", "2h": "2 hours", "4h": "4 hours", "1D": "1 day" } as Record<string, string>)[tf]
  ?? tf.replace(/^(\d+)s$/, "$1 second").replace(/^(\d+)m$/, "$1 minute");

const CHART_TYPES: Array<{ id: ChartType; label: string; icon: string }> = [
  { id: "bar", label: "Bars", icon: "bars" },
  { id: "candlestick", label: "Candles", icon: "candles" },
  { id: "hollow-candles", label: "Hollow candles", icon: "hollow" },
  { id: "line", label: "Line", icon: "line" },
  { id: "area", label: "Area", icon: "area" },
  { id: "baseline", label: "Baseline", icon: "baseline" },
];

function Dropdown({
  button, children, align = "left", title, active, sheetTitle, searchable,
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
  useEffect(() => { if (open && !mobile) focusFirstItem(menuRef.current); }, [open, mobile]);
  return (
    <div className="tv-dd" ref={ref}>
      <button
        type="button" data-tip={title} aria-label={title} aria-haspopup="menu" aria-expanded={open}
        className={`tv-tbtn${open || active ? " is-on" : ""}`}
        style={{ touchAction: "manipulation" }}
        onClick={() => setOpen((o) => !o)}
      >{button}</button>
      {mobile ? (
        <MobileSheet open={open} onClose={close} title={sheetTitle ?? title} searchable={searchable}>
          {(q) => <div className="ej-sheet-scroll" role="menu">{children(close)}</div>}
        </MobileSheet>
      ) : open && (
        <div
          ref={menuRef} className="tv-menu" role="menu" aria-label={title}
          style={align === "right" ? { left: "auto", right: 0 } : undefined}
          onKeyDown={(e) => { onMenuKeyDown(e, menuRef.current, () => { close(); (ref.current?.querySelector("button") as HTMLElement | null)?.focus(); }); }}
        >
          {children(close)}
        </div>
      )}
    </div>
  );
}

const fmtPnl = (v: number) => `${v > 0 ? "+" : ""}${formatMoney(v)}`;

function LayoutGlyph({ id, size = 18 }: { id: ChartLayoutId; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
      {id === "1" && <rect x="2.5" y="3.5" width="15" height="13" rx="2" />}
      {id === "2v" && (<><rect x="2.5" y="3.5" width="6.7" height="13" rx="1.6" /><rect x="10.8" y="3.5" width="6.7" height="13" rx="1.6" /></>)}
      {id === "2h" && (<><rect x="2.5" y="3.5" width="15" height="5.7" rx="1.6" /><rect x="2.5" y="10.8" width="15" height="5.7" rx="1.6" /></>)}
      {id === "3l" && (<><rect x="2.5" y="3.5" width="6.7" height="13" rx="1.6" /><rect x="10.8" y="3.5" width="6.7" height="5.7" rx="1.6" /><rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.6" /></>)}
      {id === "3t" && (<><rect x="2.5" y="3.5" width="15" height="5.7" rx="1.6" /><rect x="2.5" y="10.8" width="6.7" height="5.7" rx="1.6" /><rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.6" /></>)}
      {id === "3v" && (<><rect x="2" y="3.5" width="4.4" height="13" rx="1.3" /><rect x="7.8" y="3.5" width="4.4" height="13" rx="1.3" /><rect x="13.6" y="3.5" width="4.4" height="13" rx="1.3" /></>)}
      {id === "4" && (<><rect x="2.5" y="3.5" width="6.7" height="5.7" rx="1.5" /><rect x="10.8" y="3.5" width="6.7" height="5.7" rx="1.5" /><rect x="2.5" y="10.8" width="6.7" height="5.7" rx="1.5" /><rect x="10.8" y="10.8" width="6.7" height="5.7" rx="1.5" /></>)}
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
  /** Hide / show all panels (TradingView fullscreen mode). */
  onToggleFocus: () => void;
}

export default function TopToolbar({ onBack, replayOpen, onToggleReplay, ticketOpen, onToggleTicket, onOpenSettings, onToggleFocus }: Props) {
  const config = useBacktest((s) => s.config);
  const setups = useApp((s) => s.settings.playbook ?? []);
  const strategy = resolveReplayStrategy(config?.strategyId, config?.strategyName, setups);
  const propMeta = resolvePropMetaFromConfig(config);
  const dailyWindow = resolveWindowFromConfig(config);
  const windowFooterLabel = formatTimeWindowFooter(dailyWindow);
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
  const { resolved: theme } = useTheme();

  const lastClose = (candleData[active] || []).at(-1)?.close ?? null;
  const [alertPrice, setAlertPrice] = useState("");
  const spec = resolveInstrumentSpec(active);
  const myAlerts = alerts.filter((a) => a.symbol === active && !a.triggered);
  const curType = CHART_TYPES.find((c) => c.id === chartType) ?? CHART_TYPES[1];

  const mobile = useMobileUI();
  const compactDock = useCompactDock();
  const [compactTf, setCompactTf] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1180px)");
    setCompactTf(mq.matches);
    const onChange = () => setCompactTf(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const tradePanelOpen = useBacktest((s) => s.tradePanelOpen);
  const setTradePanelOpen = useBacktest((s) => s.setTradePanelOpen);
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
    <div className="tv-top">
      <button type="button" className="tv-tbtn" onClick={onBack} data-tip="Back to sessions" aria-label="Back to sessions"><I name="back" size={20} /></button>
      <EJMark size={22} />
      <i className="tv-sep" />

      {/* Symbol */}
      <Dropdown title="Change symbol (active pane)" sheetTitle="Select symbol" searchable button={<span className="tv-symbol">{active || "—"}</span>}>
        {(close) => (
          <>
            <div className="tv-menu-head">Session</div>
            {instruments.map((sym) => {
              const sp = resolveInstrumentSpec(sym);
              return (
                <button key={sym} type="button" role="menuitemradio" aria-checked={sym === active} className={`tv-menu-item${sym === active ? " is-active" : ""}`} onClick={() => { switchInstrument(sym); close(); }}>
                  <span><b>{sym}</b> <span className="ej-dim">{sp.name}</span></span>
                  <span className="ej-trail"><kbd>{sp.exchange}</kbd>{sym === active && <I name="check" size={16} />}</span>
                </button>
              );
            })}
          </>
        )}
      </Dropdown>
      <i className="tv-sep" />

      {/* Timeframes: compact pill <=1180px (phone + tablet), quick strip + dropdown on desktop */}
      {!compactTf && QUICK_TF.map((tf) => (
        <button key={tf} type="button" data-tip={tfName(tf)} aria-label={tfName(tf)} aria-pressed={timeframe === tf} className={`tv-tbtn ej-num tv-tf-quick${timeframe === tf ? " tv-tf-active" : ""}`} onClick={() => changeTimeframe(tf)}>
          {tf.replace("1D", "D")}
        </button>
      ))}
      {!compactTf && !QUICK_TF.includes(timeframe) && (
        <button type="button" className="tv-tbtn ej-num tv-tf-active tv-tf-quick" aria-pressed="true" aria-label={tfName(timeframe)}>{timeframe.replace("1D", "D")}</button>
      )}
      <Dropdown
        title="Time interval"
        sheetTitle="Select timeframe"
        button={compactTf ? <span className="ej-num" style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>{timeframe.replace("1D", "D")}<I name="chevronDown" size={14} /></span> : <I name="chevronDown" size={16} />}
      >
        {(close) => (
          <>
            {TF_GROUPS.map((g) => (
              <div key={g.title}>
                <div className="tv-menu-head">{g.title}</div>
                {g.items.map((tf) => (
                  <button key={tf} type="button" role="menuitemradio" aria-checked={tf === timeframe} className={`tv-menu-item${tf === timeframe ? " is-active" : ""}`} onClick={() => { changeTimeframe(tf); close(); }}>
                    <span>{tfName(tf)}</span>{tf === timeframe && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            ))}
          </>
        )}
      </Dropdown>
      <i className="tv-sep" />

      {/* Chart type (moved inside ••• sheet on phone dock to keep top bar single-screen) */}
      {!compactDock && (
        <>
          <Dropdown title={`Chart type: ${curType.label}`} button={<I name={curType.icon} size={20} />}>
            {(close) => (
              <>
                {CHART_TYPES.map((c) => (
                  <button key={c.id} type="button" role="menuitemradio" aria-checked={c.id === chartType} className={`tv-menu-item${c.id === chartType ? " is-active" : ""}`} onClick={() => { setChartType(c.id); close(); }}>
                    <span><I name={c.icon} size={20} />{c.label}</span>{c.id === chartType && <I name="check" size={16} />}
                  </button>
                ))}
              </>
            )}
          </Dropdown>
          <i className="tv-sep" />
        </>
      )}

      {/* Indicators & ICT Concept Engine */}
      <IndicatorsMenu />
      <ConceptsMenu />
      {conceptEnabled && (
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
            data-tip="Clean chart: anchors + SMT + top important HTF items only"
            onClick={() => setCleanMode("clean")}
            style={{
              padding: "2px 7px",
              borderRadius: 5,
              fontSize: 11,
              fontWeight: cleanMode === "clean" ? 600 : 500,
              border: "none",
              background: cleanMode === "clean" ? "rgba(16, 185, 129, 0.2)" : "transparent",
              color: cleanMode === "clean" ? "#10B981" : "var(--tv-muted)",
              cursor: "pointer",
              touchAction: "manipulation",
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
              background: cleanMode === "show_all" ? "rgba(41, 98, 255, 0.22)" : "transparent",
              color: cleanMode === "show_all" ? "var(--tv-ink, currentColor)" : "var(--tv-muted)",
              cursor: "pointer",
              touchAction: "manipulation",
            }}
          >
            All
          </button>
        </div>
      )}
      {conceptEnabled && !compactDock && (
        <button
          type="button"
          className={`tv-tbtn${checklistOpen ? " is-on" : ""}`}
          data-tip="Guided NY 9:30 Open Checklist & Coach"
          aria-label="Guided NY 9:30 Open Checklist"
          aria-pressed={checklistOpen}
          onClick={toggleChecklist}
        >
          <span className="ej-num" style={{ fontSize: 12, fontWeight: 600 }}>NY 9:30</span>
        </button>
      )}
      {!compactDock && <i className="tv-sep" />}

      {/* Alert & Replay (moved inside ••• sheet on phone dock to keep all primary controls visible) */}
      {!compactDock && (
        <>
          <Dropdown title="Create alert" active={myAlerts.length > 0} button={<><I name="alert" size={20} filled={myAlerts.length > 0} /><span className="tv-hide-sm">Alert{myAlerts.length ? ` ${myAlerts.length}` : ""}</span></>}>
            {(close) => (
              <div className="ej-alertpop">
                <div className="tv-menu-head">{active} crossing</div>
                <div className="tv-row ej-alertrow">
                  <input
                    className="ej-input" aria-label="Alert price" onKeyDown={(e) => e.stopPropagation()}
                    type="number" inputMode="decimal" step={spec?.tickSize ?? 0.25} placeholder={lastClose !== null ? fmtPrice(lastClose) : "Price"}
                    value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} style={{ fontSize: 16 }}
                  />
                  <button
                    type="button" className="tv-btn primary" style={{ flex: "none" }}
                    disabled={lastClose === null || !(parseFloat(alertPrice) > 0)}
                    onClick={() => {
                      const p = parseFloat(alertPrice);
                      if (lastClose === null || !(p > 0)) return;
                      addAlert(active, p, p >= lastClose ? "up" : "down");
                      toast({ text: `Alert set · ${active} ${p >= lastClose ? "above" : "below"} ${fmtPrice(p)}` });
                      setAlertPrice(""); close();
                    }}
                  >
                    Create
                  </button>
                </div>
                {myAlerts.length === 0 ? (
                  <div className="ej-empty-inline"><EJMark size={18} />No active alerts. Replay pauses when one is hit.</div>
                ) : myAlerts.map((a) => (
                  <div key={a.id} className="tv-setrow">
                    <span className="ej-num">{a.direction === "up" ? "▲" : "▼"} {fmtPrice(a.price)}</span>
                    <button type="button" className="tv-linkbtn" onClick={() => { removeAlert(a.id); toast({ kind: "info", text: `Alert removed · ${fmtPrice(a.price)}`, action: { label: "Undo", run: () => addAlert(a.symbol, a.price, a.direction) } }); }}>Remove</button>
                  </div>
                ))}
              </div>
            )}
          </Dropdown>

          <button type="button" className={`tv-tbtn${replayOpen ? " is-on" : ""}`} data-tip="Bar replay controls" aria-label="Bar replay controls" aria-pressed={replayOpen} onClick={onToggleReplay}>
            <I name="replay" size={20} filled={replayOpen} /><span className="tv-hide-sm">Replay</span>
          </button>
          {propMeta && (
            <button
              type="button"
              className="tv-firm-pill"
              data-tip={`${propMeta.firmName ?? "Prop firm"}${propMeta.planName ? ` · ${propMeta.planName}` : ""} (${propMeta.sizeLabel || formatCompactSizeLabel(config?.startingBalance ?? 0)})`}
              onClick={() => useBacktest.getState().setShowResults(true)}
            >
              <FirmLogo firm={propMeta.firm} fallbackMonogram="PF" size="xs" />
              <span className="tv-firm-pill-name">
                {propMeta.firmName ?? "Prop"}{" "}
                <em className="tv-firm-pill-size">
                  {(propMeta.sizeLabel || formatCompactSizeLabel(config?.startingBalance ?? 0)).replace(/^\$/, "")}
                </em>
              </span>
            </button>
          )}
          <i className="tv-sep" />
        </>
      )}

      {!mobile && <button type="button" className="tv-tbtn" data-tip="Undo (Ctrl+Z)" aria-label="Undo" disabled={!canUndo} onClick={() => undo(active)}><I name="undo" size={20} /></button>}
      {!mobile && <button type="button" className="tv-tbtn" data-tip="Redo (Ctrl+Y)" aria-label="Redo" disabled={!canRedo} onClick={() => redo(active)}><I name="redo" size={20} /></button>}

      <span className="tv-grow" />

      {/* Mobile: ••• overflow sheet */}
      {(mobile || compactDock) && (
        <>
          <button
            type="button" className="ej-more-btn tv-tbtn" aria-label="More options"
            style={{ touchAction: "manipulation" }}
            onClick={() => setMoreOpen(true)}
          >•••</button>
          <MobileSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Workspace options">
            <div role="menu">
              <button type="button" role="menuitem" className={`ej-sheet-row${tradePanelOpen ? " is-on" : ""}`} onClick={() => { setTradePanelOpen(!tradePanelOpen); setMoreOpen(false); }}>
                <I name="wallet" size={20} />{tradePanelOpen ? "Hide Paper Trading" : "Paper Trading panel"}
              </button>
              <button type="button" role="menuitem" className={`ej-sheet-row${replayOpen ? " is-on" : ""}`} onClick={() => { onToggleReplay(); setMoreOpen(false); }}>
                <I name="replay" size={20} filled={replayOpen} />{replayOpen ? "Hide replay bar" : "Show replay bar"}
              </button>
              {conceptEnabled && (
                <button type="button" role="menuitem" className={`ej-sheet-row${checklistOpen ? " is-on" : ""}`} onClick={() => { toggleChecklist(); setMoreOpen(false); }}>
                  <I name="check" size={20} />{checklistOpen ? "Hide NY 9:30 Checklist" : "NY 9:30 Checklist"}
                </button>
              )}

              <div style={{ padding: "8px 16px 4px", fontSize: 11.5, color: "var(--tv-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Chart style</div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6, padding: "4px 14px 8px" }}>
                {CHART_TYPES.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`ej-sheet-row${c.id === chartType ? " is-on" : ""}`}
                    style={{ justifyContent: "center", minHeight: 38, fontSize: 12.5, padding: "4px 8px", border: "0.5px solid var(--tv-hair)" }}
                    onClick={() => { setChartType(c.id); setMoreOpen(false); }}
                  >
                    <I name={c.icon} size={16} />{c.label}
                  </button>
                ))}
              </div>

              <div style={{ padding: "8px 16px 4px", fontSize: 11.5, color: "var(--tv-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>Price alert ({active})</div>
              <div style={{ display: "flex", gap: 8, padding: "4px 14px 8px" }}>
                <input
                  className="ej-input" aria-label="Alert price" onKeyDown={(e) => e.stopPropagation()}
                  type="number" inputMode="decimal" step={spec?.tickSize ?? 0.25} placeholder={lastClose !== null ? fmtPrice(lastClose) : "Price"}
                  value={alertPrice} onChange={(e) => setAlertPrice(e.target.value)} style={{ fontSize: 16, flex: 1 }}
                />
                <button
                  type="button" className="tv-btn primary" style={{ flex: "none", padding: "0 14px", height: 36 }}
                  disabled={lastClose === null || !(parseFloat(alertPrice) > 0)}
                  onClick={() => {
                    const p = parseFloat(alertPrice);
                    if (lastClose === null || !(p > 0)) return;
                    addAlert(active, p, p >= lastClose ? "up" : "down");
                    toast({ text: `Alert set · ${active} ${p >= lastClose ? "above" : "below"} ${fmtPrice(p)}` });
                    setAlertPrice("");
                  }}
                >
                  Set
                </button>
              </div>
              {myAlerts.map((a) => (
                <div key={a.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "4px 16px" }}>
                  <span className="ej-num">{a.direction === "up" ? "▲" : "▼"} {fmtPrice(a.price)}</span>
                  <button type="button" className="tv-linkbtn" onClick={() => removeAlert(a.id)}>Remove</button>
                </div>
              ))}

              <div style={{ height: 1, background: "var(--tv-hair)", margin: "6px 0" }} />
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { emitChartCommand({ type: "screenshot", mode: "download" }); toast({ text: "Chart image saved" }); setMoreOpen(false); }}>
                <I name="camera" size={20} />Screenshot
              </button>
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { undo(active); setMoreOpen(false); }} disabled={!canUndo}>
                <I name="undo" size={20} />Undo
              </button>
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { redo(active); setMoreOpen(false); }} disabled={!canRedo}>
                <I name="redo" size={20} />Redo
              </button>
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { setThemeChoice(theme === "dark" ? "light" : "dark"); setMoreOpen(false); }}>
                <I name={theme === "dark" ? "sun" : "moon"} size={20} />{theme === "dark" ? "Light mode" : "Dark mode"}
              </button>
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { onOpenSettings(); setMoreOpen(false); }}>
                <I name="settings" size={20} />Settings
              </button>
              <button type="button" role="menuitem" className="ej-sheet-row" onClick={() => { onToggleFocus(); setMoreOpen(false); }}>
                <I name="fullscreen" size={20} />Focus mode
              </button>
            </div>
          </MobileSheet>
        </>
      )}

      {/* P&L chip on Phone ONLY (opens Paper Trading sheet); Desktop account stats live in the bottom Paper Trading panel */}
      {account && mobile && (
        <button
          type="button"
          className={`ej-pnl-chip${account.netPnl > 0 ? " is-up" : account.netPnl < 0 ? " is-dn" : ""}`}
          aria-label={`Paper trading · Net P&L ${fmtPnl(account.netPnl)}`}
          aria-expanded={tradePanelOpen}
          style={{ touchAction: "manipulation" }}
          onClick={() => setTradePanelOpen(!tradePanelOpen)}
        >
          <AnimatedNumber tau={320} value={account.netPnl} format={fmtPnl} />
        </button>
      )}
      {mobile && <i className="tv-sep" />}
      <span className="tv-session-name" data-tip={config?.sessionName ?? "Session"}>{config?.sessionName ?? "Session"}</span>
      {windowFooterLabel && (
        <span
          className="tv-strategy-tag tabular-nums"
          title={`Daily replay window: ${windowFooterLabel}`}
        >
          <span>{windowFooterLabel}</span>
        </span>
      )}
      {strategy && (
        <span className="tv-strategy-tag" title={strategy.name}>
          <span className="tv-strategy-dot" style={{ backgroundColor: strategy.color }} />
          <span>{strategy.name}</span>
        </span>
      )}

      {!mobile && (
        <Dropdown
          title="Chart layout"
          align="right"
          active={layout !== "1"}
          button={<LayoutGlyph id={layout} size={18} />}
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
                  onClick={() => { setLayout(l.id); close(); }}
                >
                  <LayoutGlyph id={l.id} size={20} />
                </button>
              ))}
            </div>
          )}
        </Dropdown>
      )}
      {!mobile && <button type="button" className="tv-tbtn" data-tip="Settings" aria-label="Settings" onClick={onOpenSettings}><I name="settings" size={18} /></button>}
      {!mobile && <button type="button" className="tv-tbtn" data-tip="Toggle light / dark" aria-label="Toggle light or dark theme" onClick={() => setThemeChoice(theme === "dark" ? "light" : "dark")}>
        <I name={theme === "dark" ? "sun" : "moon"} size={18} />
      </button>}
      {!mobile && <button type="button" className="tv-tbtn" data-tip="Fullscreen — hide panels (Shift+F)" aria-label="Hide panels" onClick={onToggleFocus}><I name="fullscreen" size={18} /></button>}
      {!mobile && <Dropdown title="Take a snapshot (Alt+S)" align="right" button={<I name="camera" size={18} />}>
        {(close) => (
          <>
            <button type="button" role="menuitem" className="tv-menu-item" onClick={() => { emitChartCommand({ type: "screenshot", mode: "download" }); toast({ text: "Chart image saved" }); close(); }}><span>Download image</span><kbd>Alt+S</kbd></button>
            <button type="button" role="menuitem" className="tv-menu-item" onClick={() => { emitChartCommand({ type: "screenshot", mode: "copy" }); toast({ text: "Chart image copied" }); close(); }}><span>Copy image</span></button>
          </>
        )}
      </Dropdown>}
      <button type="button" className={`tv-trade-btn${ticketOpen ? " is-on" : ""}`} onClick={onToggleTicket} data-tip="Order ticket" aria-pressed={ticketOpen} style={{ touchAction: "manipulation" }}>Trade</button>
      <button type="button" className="tv-end" onClick={handleEnd} style={{ touchAction: "manipulation" }}>{compactDock ? "End" : "End Session"}</button>
    </div>
  );
}
