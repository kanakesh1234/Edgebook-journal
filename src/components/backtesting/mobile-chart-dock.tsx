"use client";

import { useState, useEffect, useCallback } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import {
  REALTIME_SPEED,
  formatSpeedBadge,
  isSameSpeed,
  isSecondsSpeed,
  type PlaybackSpeed,
} from "@/lib/backtesting/engine/clock";
import {
  getQuantityRules,
  resolveSessionInstrumentSpec,
  sanitizeOrderQty,
} from "@/lib/backtesting/prop-challenge";
import { getLiveExecutionPrice } from "@/lib/backtesting/live-tick";
import { setFormationMode, useFormationMode } from "@/lib/backtesting/playback-fx";
import { useUiPrefs, setFavUI } from "@/lib/backtesting/ui-prefs";
import { haptic } from "@/lib/haptics";
import { emitChartCommand } from "./chart-bus";
import { fmtPrice } from "./drawings/render";
import { I } from "./tv-icons";
import { nyOffsetLabel } from "./tv-ui";
import { toast } from "./ej-toast";
import { GROUPS, SECTION_ORDER, SECTION_TITLES, isCursorTool, type ToolItem } from "./tool-catalog";
import { toggleFavorite } from "./left-toolbar";
import MobileSheet from "./mobile-sheet";

const DAY = 86400;
const RANGES: Array<{ label: string; seconds: number | "all" | "ytd"; title: string }> = [
  { label: "1D", seconds: DAY, title: "1 day" },
  { label: "5D", seconds: 5 * DAY, title: "5 days" },
  { label: "1M", seconds: 30 * DAY, title: "1 month" },
  { label: "3M", seconds: 90 * DAY, title: "3 months" },
  { label: "6M", seconds: 180 * DAY, title: "6 months" },
  { label: "YTD", seconds: "ytd", title: "Year to date" },
  { label: "1Y", seconds: 365 * DAY, title: "1 year" },
  { label: "All", seconds: "all", title: "All available data" },
];

const PRIMARY_SPEEDS: Array<{ value: PlaybackSpeed; label: string; tip: string }> = [
  { value: REALTIME_SPEED, label: "Real", tip: "Real-time — 60s per 1m candle" },
  { value: 1 / 5, label: "5s", tip: "5 seconds per 1m candle (12× real)" },
  { value: 1, label: "1×", tip: "1 candle per second" },
  { value: 5, label: "5×", tip: "5 candles per second" },
];

const MORE_SPEEDS: Array<{ value: PlaybackSpeed; label: string; tip: string }> = [
  { value: 1 / 30, label: "30s", tip: "30 seconds per 1m candle (2× real)" },
  { value: 1 / 15, label: "15s", tip: "15 seconds per 1m candle (4× real)" },
  { value: 1 / 10, label: "10s", tip: "10 seconds per 1m candle (6× real)" },
  { value: 0.5, label: "2s", tip: "2 seconds per 1m candle (30× real)" },
  { value: 2, label: "2×", tip: "2 candles per second" },
  { value: 10, label: "10×", tip: "10 candles per second" },
];

const nyTime = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hour12: false,
});
const nyDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatButtonBadge(speed: number): string {
  return formatSpeedBadge(speed).replace(/x$/i, "×");
}

/** Bottom sheet exposing all RangeBar controls (date ranges, Go To date, replay time, scale toggles). */
export function PhoneRangeSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const currentTime = useBacktest((s) => s.currentTime);
  const status = useBacktest((s) => s.status);
  const playing = useBacktest((s) => s.playing);
  const scale = useBacktest((s) => s.scale);
  const setScale = useBacktest((s) => s.setScale);
  const [goVal, setGoVal] = useState("");

  const d = new Date(currentTime * 1000);
  const statusCls =
    status === "completed"
      ? "done"
      : status === "breached" || status === "failed"
        ? "bad"
        : playing
          ? "live"
          : "paused";
  const statusTxt =
    status === "completed"
      ? "Completed"
      : status === "breached" || status === "failed"
        ? "Failed"
        : playing
          ? "Replaying"
          : "Paused";

  const goto = () => {
    if (!goVal) return;
    const [date, time = "00:00"] = goVal.split("T");
    const guess = Date.parse(`${date}T${time}:00Z`);
    if (Number.isNaN(guess)) return;
    const off = Number(/-(\d)$/.exec(nyOffsetLabel(guess / 1000))?.[1] ?? 5);
    emitChartCommand({ type: "goto", time: guess / 1000 + off * 3600 });
    onClose();
  };

  return (
    <MobileSheet open={open} onClose={onClose} title="Range, Time & Scale">
      <div className="ej-phone-sheet-body">
        <div className="ej-phone-clock-row">
          <span className={`tv-status ${statusCls}`}>{statusTxt}</span>
          <span className="tv-clock ej-num">
            {currentTime > 0 ? (
              <>
                {nyDate.format(d)} <b>{nyTime.format(d)}</b> <em>{nyOffsetLabel(currentTime)}</em>
              </>
            ) : (
              <b>—</b>
            )}
          </span>
        </div>

        <div className="ej-phone-sec-label">Visible range</div>
        <div className="ej-phone-grid-4">
          {RANGES.map((r) => (
            <button
              key={r.label}
              type="button"
              className="ej-phone-chip-btn ej-num"
              onClick={() => {
                emitChartCommand({ type: "range", seconds: r.seconds });
                onClose();
              }}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="ej-phone-sec-label">Price scale</div>
        <div className="ej-phone-grid-4">
          <button
            type="button"
            className={`ej-phone-chip-btn${scale.mode === "percent" ? " is-on" : ""}`}
            aria-pressed={scale.mode === "percent"}
            onClick={() => setScale({ mode: scale.mode === "percent" ? "normal" : "percent" })}
          >
            %
          </button>
          <button
            type="button"
            className={`ej-phone-chip-btn${scale.mode === "log" ? " is-on" : ""}`}
            aria-pressed={scale.mode === "log"}
            onClick={() => setScale({ mode: scale.mode === "log" ? "normal" : "log" })}
          >
            Log
          </button>
          <button
            type="button"
            className={`ej-phone-chip-btn${scale.auto ? " is-on" : ""}`}
            aria-pressed={scale.auto}
            onClick={() => setScale({ auto: !scale.auto })}
          >
            Auto
          </button>
          <button
            type="button"
            className="ej-phone-chip-btn"
            onClick={() => {
              setScale({ mode: "normal", auto: true, invert: false });
              emitChartCommand({ type: "reset" });
              onClose();
            }}
          >
            Reset
          </button>
        </div>

        <div className="ej-phone-sec-label">Go to date (New York)</div>
        <div className="ej-phone-goto-row">
          <input
            type="datetime-local"
            className="ej-input"
            value={goVal}
            onChange={(e) => setGoVal(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && goto()}
            style={{ fontSize: 16, minHeight: 44, flex: 1 }}
          />
          <button type="button" className="tv-btn primary" style={{ minHeight: 44, flex: "none", padding: "0 16px" }} onClick={goto}>
            Go
          </button>
        </div>
      </div>
    </MobileSheet>
  );
}

/** Bottom sheet exposing all LeftToolbar drawing tools & utilities on phones (portrait & landscape). */
export function PhoneToolsSheet({
  open,
  onClose,
  symbol,
}: {
  open: boolean;
  onClose: () => void;
  symbol: string;
}) {
  const tool = useBacktest((s) => s.activeDrawingTool);
  const setTool = useBacktest((s) => s.setActiveDrawingTool);
  const magnet = useBacktest((s) => s.magnetMode);
  const setMagnet = useBacktest((s) => s.setMagnetMode);
  const stay = useBacktest((s) => s.stayInDrawing);
  const setStay = useBacktest((s) => s.setStayInDrawing);
  const locked = useBacktest((s) => s.drawingsLocked);
  const setLocked = useBacktest((s) => s.setDrawingsLocked);
  const hidden = useBacktest((s) => s.drawingsHidden);
  const setHidden = useBacktest((s) => s.setDrawingsHidden);
  const clearDrawings = useBacktest((s) => s.clearDrawings);
  const undoDrawing = useBacktest((s) => s.undoDrawing);
  const count = useBacktest((s) => (s.drawings[symbol] || []).length);
  const favTools = useUiPrefs((p) => p.favTools);
  const favVisible = useUiPrefs((p) => p.fav.visible);

  const quickTools: Array<{ tool: typeof tool; label: string; icon: string }> = [
    { tool: "cursor", label: "Cursor", icon: "arrow" },
    { tool: "trend-line", label: "Trend", icon: "trendLine" },
    { tool: "horizontal-line", label: "H-Line", icon: "hLine" },
    { tool: "fib-retracement", label: "Fib", icon: "fib" },
    { tool: "long-position", label: "Long", icon: "longPos" },
    { tool: "short-position", label: "Short", icon: "shortPos" },
  ];

  return (
    <MobileSheet open={open} onClose={onClose} title="Drawing & Tools">
      <div role="menu" className="ej-phone-tools-wrap">
        <div className="ej-phone-quick-tools">
          {quickTools.map((qt) => {
            const active = qt.tool === "cursor" ? isCursorTool(tool) : tool === qt.tool;
            return (
              <button
                key={qt.tool}
                type="button"
                className={`ej-phone-quick-tool${active ? " is-on" : ""}`}
                onClick={() => {
                  haptic.selection();
                  setTool(qt.tool);
                  onClose();
                }}
              >
                <I name={qt.icon} size={20} filled={active} />
                <span>{qt.label}</span>
              </button>
            );
          })}
        </div>

        <div className="ej-phone-sec-label" style={{ padding: "8px 16px 4px" }}>
          Utilities
        </div>
        <button
          type="button"
          role="menuitem"
          className={`ej-sheet-row${magnet !== "off" ? " is-on" : ""}`}
          onClick={() => {
            haptic.selection();
            setMagnet(magnet === "off" ? "weak" : magnet === "weak" ? "strong" : "off");
          }}
        >
          <I name="magnet" size={20} filled={magnet !== "off"} />
          <span style={{ flex: 1 }}>Magnet mode</span>
          <span style={{ fontSize: 12, color: "var(--tv-muted)", textTransform: "capitalize" }}>{magnet}</span>
        </button>
        <button
          type="button"
          role="menuitem"
          className={`ej-sheet-row${stay ? " is-on" : ""}`}
          onClick={() => {
            haptic.selection();
            setStay(!stay);
          }}
        >
          <I name="stayDraw" size={20} filled={stay} />
          <span style={{ flex: 1 }}>Stay in drawing mode</span>
          {stay && <I name="check" size={16} />}
        </button>
        <button
          type="button"
          role="menuitem"
          className={`ej-sheet-row${locked ? " is-on" : ""}`}
          onClick={() => {
            haptic.selection();
            setLocked(!locked);
          }}
        >
          <I name={locked ? "lock" : "unlock"} size={20} filled={locked} />
          <span style={{ flex: 1 }}>{locked ? "Unlock all drawings" : "Lock all drawings"}</span>
          {locked && <I name="check" size={16} />}
        </button>
        <button
          type="button"
          role="menuitem"
          className={`ej-sheet-row${hidden ? " is-on" : ""}`}
          onClick={() => {
            haptic.selection();
            setHidden(!hidden);
          }}
        >
          <I name={hidden ? "eyeOff" : "eye"} size={20} filled={hidden} />
          <span style={{ flex: 1 }}>{hidden ? "Show all drawings" : "Hide all drawings"}</span>
          {hidden && <I name="check" size={16} />}
        </button>
        <button
          type="button"
          role="menuitem"
          className={`ej-sheet-row${favVisible ? " is-on" : ""}`}
          onClick={() => {
            haptic.selection();
            setFavUI({ visible: !favVisible });
            onClose();
          }}
        >
          <I name="star" size={20} filled={favVisible} />
          <span style={{ flex: 1 }}>{favVisible ? "Hide favorites bar" : "Show favorites bar"}</span>
          {favVisible && <I name="check" size={16} />}
        </button>
        <button
          type="button"
          role="menuitem"
          className="ej-sheet-row is-danger"
          disabled={count === 0}
          onClick={() => {
            const n = count;
            haptic.selection();
            clearDrawings(symbol);
            onClose();
            toast({
              kind: "info",
              text: `Removed ${n} drawing${n === 1 ? "" : "s"}`,
              action: { label: "Undo", run: () => undoDrawing(symbol) },
            });
          }}
        >
          <I name="trash" size={20} />
          <span style={{ flex: 1 }}>Remove all drawings{count > 0 ? ` (${count})` : ""}</span>
        </button>

        <div style={{ height: 1, background: "var(--tv-hair)", margin: "6px 0" }} />

        {SECTION_ORDER.map((sec) => {
          const sectionGroups = GROUPS.filter((g) => g.section === sec);
          if (!sectionGroups.length) return null;
          return (
            <div key={sec}>
              <div className="ej-phone-sec-label" style={{ padding: "8px 16px 4px" }}>
                {SECTION_TITLES[sec]}
              </div>
              {sectionGroups
                .flatMap((g) => g.items)
                .map((it: ToolItem) => {
                  const fav = favTools.includes(it.tool);
                  return (
                    <div key={it.tool} style={{ display: "flex", alignItems: "center", paddingRight: 6 }}>
                      <button
                        type="button"
                        role="menuitem"
                        className={`ej-sheet-row${tool === it.tool ? " is-on" : ""}`}
                        style={{ flex: 1 }}
                        onClick={() => {
                          haptic.selection();
                          setTool(it.tool);
                          onClose();
                        }}
                      >
                        <I name={it.icon} size={20} />
                        <span style={{ flex: 1 }}>{it.label}</span>
                        {tool === it.tool && <I name="check" size={16} />}
                      </button>
                      <button
                        type="button"
                        className={`ej-sheet-star${fav ? " is-on" : ""}`}
                        aria-pressed={fav}
                        aria-label={fav ? `Remove ${it.label} from favorites` : `Add ${it.label} to favorites`}
                        onClick={() => toggleFavorite(it.tool)}
                      >
                        <I name="star" size={18} filled={fav} />
                      </button>
                    </div>
                  );
                })}
            </div>
          );
        })}
      </div>
    </MobileSheet>
  );
}

/**
 * Portrait-only thumb-reach dock beneath the chart (~65%+ chart above):
 * - Row 1: SELL / Qty / BUY + Order Ticket button
 * - Row 2: Replay controls (Step back, Play/Pause, Step fwd, Speed sheet) + Tools sheet + Positions sheet
 */
export function PhonePortraitDock({
  symbol,
  onOpenTools,
  onOpenTicket,
  onOpenPositions,
}: {
  symbol: string;
  onOpenTools: () => void;
  onOpenTicket: () => void;
  onOpenPositions: () => void;
}) {
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const status = useBacktest((s) => s.status);
  const accountState = useBacktest((s) => s.accountState);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const currentTime = useBacktest((s) => s.currentTime);
  const maxSeenTime = useBacktest((s) => s.maxSeenTime);
  const config = useBacktest((s) => s.config);
  const candleData = useBacktest((s) => s.candleData);
  const orderQty = useBacktest((s) => s.orderQty);
  const setOrderQty = useBacktest((s) => s.setOrderQty);
  const placeOrder = useBacktest((s) => s.placeOrder);
  const restartSession = useBacktest((s) => s.restartSession);
  const jumpToLiveCandle = useBacktest((s) => s.jumpToLiveCandle);
  const setPlaying = useBacktest((s) => s.setPlaying);
  const setSpeed = useBacktest((s) => s.setSpeed);
  const advanceClock = useBacktest((s) => s.advanceClock);
  const stepBack = useBacktest((s) => s.stepBack);
  const ensureIntrabar1s = useBacktest((s) => s.ensureIntrabar1s);
  const activeCount = useBacktest((s) => s.openPositions.length + s.pendingOrders.length);
  const tradePanelOpen = useBacktest((s) => s.tradePanelOpen);
  const tool = useBacktest((s) => s.activeDrawingTool);

  const [speedOpen, setSpeedOpen] = useState(false);
  const [qtyText, setQtyText] = useState(String(orderQty));
  useEffect(() => {
    setQtyText(String(orderQty));
  }, [orderQty]);

  const formation = useFormationMode();
  const naturalOn = formation === "natural";
  const spec = resolveSessionInstrumentSpec(symbol, config);
  const qtyRules = getQuantityRules(symbol, config);
  const liveLast =
    getLiveExecutionPrice(symbol, currentTime, spec.tickSize) ??
    (candleData[symbol] || []).at(-1)?.close ??
    null;

  const isFailed = isSessionFailed(status, accountState);
  const isRewound =
    !config?.journalReplay && !config?.replayTrade && maxSeenTime > 0 && currentTime < maxSeenTime;
  const canTrade =
    !isFailed &&
    !isRewound &&
    (status === "paused" || status === "running" || (status === "passed" && fundedContinuation));
  const finished =
    status === "completed" ||
    isFailed ||
    (status === "passed" && !fundedContinuation);

  const parsedQty = qtyRules.fractional ? Number(qtyText) : Math.floor(Number(qtyText));
  const qtyOk = qtyText.trim() !== "" && Number.isFinite(parsedQty) && parsedQty >= qtyRules.minQty;
  const commitQty = (raw: string) => {
    const next = sanitizeOrderQty(Number(raw), qtyRules);
    setOrderQty(next);
    setQtyText(String(next));
  };

  const primaryIdx = PRIMARY_SPEEDS.findIndex((p) => isSameSpeed(p.value, speed));
  const speedBadge = formatButtonBadge(speed);

  const selectSpeed = useCallback(
    (nextSpeed: PlaybackSpeed) => {
      setSpeed(nextSpeed);
      if (isSecondsSpeed(nextSpeed) && symbol && currentTime > 0) {
        void ensureIntrabar1s(symbol, currentTime);
      }
    },
    [setSpeed, ensureIntrabar1s, symbol, currentTime],
  );

  return (
    <div className="ej-portrait-dock" role="region" aria-label="Trade and replay controls">
      {/* Row 1: Thumb-reach Sell / Qty / Buy + Order Ticket */}
      <div className="ej-pdock-trade">
        {isFailed ? (
          <div className="flex flex-1 items-center justify-between gap-2 rounded-xl border border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] px-3 py-2 text-[12px] font-semibold text-[var(--tone-rose)]">
            <span>Challenge failed · View only</span>
            <button
              type="button"
              onClick={() => restartSession()}
              className="rounded-lg bg-gold px-2.5 py-1 text-[11.5px] font-semibold text-[#111]"
            >
              Restart
            </button>
          </div>
        ) : isRewound ? (
          <button
            type="button"
            className="ej-pdock-rewound"
            onClick={jumpToLiveCandle}
          >
            <span className="ej-pdock-dot" />
            Rewound · Jump to live →
          </button>
        ) : (
          <>
            <button
              type="button"
              className="ej-pdock-sell"
              disabled={!canTrade || !qtyOk || liveLast === null}
              onClick={() => placeOrder("sell", orderQty, { symbol })}
            >
              <span>SELL</span>
              <b className="ej-num">{liveLast !== null ? fmtPrice(liveLast) : "—"}</b>
            </button>

            <input
              aria-label={`Quantity (${qtyRules.unitLabel})`}
              className="ej-pdock-qty ej-num"
              type="number"
              disabled={!canTrade}
              inputMode={qtyRules.fractional ? "decimal" : "numeric"}
              min={qtyRules.minQty}
              step={qtyRules.fractional ? "any" : 1}
              value={qtyText}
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
                if (e.key === "Enter") {
                  commitQty(qtyText);
                  e.currentTarget.blur();
                }
              }}
            />

            <button
              type="button"
              className="ej-pdock-buy"
              disabled={!canTrade || !qtyOk || liveLast === null}
              onClick={() => placeOrder("buy", orderQty, { symbol })}
            >
              <span>BUY</span>
              <b className="ej-num">{liveLast !== null ? fmtPrice(liveLast) : "—"}</b>
            </button>
          </>
        )}

        <button
          type="button"
          className="ej-pdock-icon-btn"
          aria-label="Order ticket"
          disabled={isFailed}
          onClick={onOpenTicket}
        >
          <I name="more" size={18} />
        </button>
      </div>

      {/* Row 2: Replay controls + Tools & Positions sheets */}
      <div className="ej-pdock-replay">
        <div className="ej-pdock-replay-group">
          <button
            type="button"
            className="ej-pdock-btn"
            aria-label="Step back"
            disabled={playing || isFailed}
            onClick={stepBack}
          >
            <I name="stepBack" size={18} />
          </button>
          <button
            type="button"
            className={`ej-pdock-btn ej-pdock-play${playing ? " is-playing" : ""}`}
            aria-label={playing ? "Pause" : "Play"}
            disabled={finished}
            onClick={() => setPlaying(!playing)}
          >
            <I name={playing ? "pause" : "play"} size={18} />
          </button>
          <button
            type="button"
            className="ej-pdock-btn"
            aria-label="Step forward"
            disabled={playing || finished}
            onClick={advanceClock}
          >
            <I name="stepFwd" size={18} />
          </button>
          <button
            type="button"
            className="ej-pdock-speed ej-num"
            aria-label={`Replay speed ${speedBadge}`}
            aria-haspopup="dialog"
            aria-expanded={speedOpen}
            onClick={() => setSpeedOpen(true)}
          >
            {speedBadge}
          </button>
        </div>

        <div className="ej-pdock-sheets">
          <button
            type="button"
            className={`ej-pdock-sheet-btn${!isCursorTool(tool) ? " is-on" : ""}`}
            aria-label="Drawing tools"
            onClick={onOpenTools}
          >
            <I name="trendLine" size={18} />
            <span>Tools</span>
          </button>
          <button
            type="button"
            className={`ej-pdock-sheet-btn${tradePanelOpen ? " is-on" : ""}`}
            aria-label="Positions and account"
            onClick={onOpenPositions}
          >
            <I name="wallet" size={18} />
            <span>Pos</span>
            {activeCount > 0 && <em>{activeCount}</em>}
          </button>
        </div>
      </div>

      <MobileSheet open={speedOpen} onClose={() => setSpeedOpen(false)} title="Replay speed">
        <div className="ej-speed-mobile">
          <div className="ej-speed-seg" role="radiogroup" aria-label="Primary replay speeds">
            <span
              className={`ej-speed-thumb${primaryIdx >= 0 ? " is-visible" : ""}`}
              aria-hidden="true"
              style={{ transform: `translateX(${Math.max(0, primaryIdx) * 100}%)` }}
            />
            {PRIMARY_SPEEDS.map((p, i) => {
              const active = i === primaryIdx;
              return (
                <button
                  key={p.label}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={p.tip}
                  className={`ej-speed-chip ej-num${active ? " is-active" : ""}`}
                  style={{ touchAction: "manipulation" }}
                  onClick={() => selectSpeed(p.value)}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div className="ej-speed-grid" role="radiogroup" aria-label="Additional replay speeds">
            {MORE_SPEEDS.map((p) => {
              const active = isSameSpeed(p.value, speed);
              return (
                <button
                  key={p.label}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  title={p.tip}
                  className={`ej-speed-grid-btn ej-num${active ? " is-active" : ""}`}
                  style={{ touchAction: "manipulation" }}
                  onClick={() => selectSpeed(p.value)}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={naturalOn}
            title="Animate candles forming with natural wicks and pauses"
            className="ej-speed-switch-row"
            style={{ touchAction: "manipulation" }}
            onClick={() => setFormationMode(naturalOn ? "off" : "natural")}
          >
            <span className="ej-speed-switch-left">
              <span>Natural candles</span>
            </span>
            <span className={`ej-speed-toggle${naturalOn ? " is-on" : ""}`} aria-hidden="true">
              <span className="ej-speed-toggle-knob" />
            </span>
          </button>
        </div>
      </MobileSheet>
    </div>
  );
}
