"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import type { PlaybackSpeed } from "@/lib/backtesting/engine/clock";
import {
  KILL_ZONE_PRESETS,
  KILL_ZONE_TIMEZONES,
  getKillZoneColor,
  getKillZoneLabel,
  type KillZoneId,
} from "@/lib/backtesting/kill-zones";
import { shortZoneCode } from "@/lib/backtesting/time-window";
import { I } from "./tv-icons";
import { focusFirstItem, onMenuKeyDown, useOutside } from "./tv-ui";
import { useDraggable } from "./use-draggable";
import { setFormationMode, useFormationMode, type FormationMode } from "@/lib/backtesting/playback-fx";
import MobileSheet, { useMobileUI } from "./mobile-sheet";

const FORMATION: Array<{ id: FormationMode; label: string; hint: string }> = [
  { id: "natural", label: "Natural", hint: "wicks + pauses" },
  { id: "smooth", label: "Smooth", hint: "even" },
  { id: "off", label: "Instant", hint: "no animation" },
];

const SPEEDS: PlaybackSpeed[] = [0.25, 0.5, 1, 2, 5, 10];

/** Floating bar-replay controls + Kill Zone window selector + day-jump pill. */
export default function ReplayToolbar({ shifted, onClose }: { shifted: boolean; onClose: () => void }) {
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const status = useBacktest((s) => s.status);
  const config = useBacktest((s) => s.config);
  const currentTime = useBacktest((s) => s.currentTime);
  const maxSeenTime = useBacktest((s) => s.maxSeenTime);
  const jumpToLiveCandle = useBacktest((s) => s.jumpToLiveCandle);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const selecting = useBacktest((s) => s.selectingBar);
  const setPlaying = useBacktest((s) => s.setPlaying);
  const setSpeed = useBacktest((s) => s.setSpeed);
  const advanceClock = useBacktest((s) => s.advanceClock);
  const stepBack = useBacktest((s) => s.stepBack);
  const setSelecting = useBacktest((s) => s.setSelectingBar);
  const nextDay = useBacktest((s) => s.navigateNextDay);
  const prevDay = useBacktest((s) => s.navigatePrevDay);
  const dataLoading = useBacktest((s) => s.dataLoading);

  const killZone = useBacktest((s) => s.killZone);
  const dailyWindow = useBacktest((s) => s.dailyWindow);
  const setKillZone = useBacktest((s) => s.setKillZone);
  const killZoneTransition = useBacktest((s) => s.killZoneTransition);
  const clearKillZoneTransition = useBacktest((s) => s.clearKillZoneTransition);

  const formation = useFormationMode();
  const mobile = useMobileUI();
  const [speedOpen, setSpeedOpen] = useState(false);
  const [kzOpen, setKzOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const kzRef = useRef<HTMLDivElement>(null);

  useEffect(() => { if (speedOpen && !mobile) focusFirstItem(menuRef.current); }, [speedOpen, mobile]);
  const closeSpeed = useCallback(() => setSpeedOpen(false), []);
  const closeKz = useCallback(() => setKzOpen(false), []);
  useOutside(ref, speedOpen && !mobile, closeSpeed);
  useOutside(kzRef, kzOpen && !mobile, closeKz);

  // Auto-dismiss the subtle Kill Zone day transition pill after 2.4s
  useEffect(() => {
    if (!killZoneTransition) return;
    const t = setTimeout(() => clearKillZoneTransition(), 2400);
    return () => clearTimeout(t);
  }, [killZoneTransition, clearKillZoneTransition]);

  const { ref: barRef, gripProps, surfaceProps } = useDraggable("replay", { fullViewport: true });
  const finished =
    status === "completed" ||
    status === "breached" ||
    status === "failed" ||
    (status === "passed" && !fundedContinuation);
  const isRewound =
    !config?.journalReplay && !config?.replayTrade && maxSeenTime > 0 && currentTime < maxSeenTime;
  const [moreOpen, setMoreOpen] = useState(false);

  const hasSessionWindow = !dailyWindow.fullDay;
  const kzActive = hasSessionWindow || killZone.id !== "off";
  const kzColor = hasSessionWindow ? "#D8B36A" : getKillZoneColor(killZone);
  const kzLabel = hasSessionWindow
    ? `${dailyWindow.startTime}–${dailyWindow.endTime} ${shortZoneCode(dailyWindow.timeZone)}`
    : getKillZoneLabel(killZone);

  const selectKz = (id: KillZoneId) => {
    setKillZone({ id });
    if (id !== "custom") setKzOpen(false);
  };

  return (
    <>
      {/* Subtle floating Liquid Glass day-jump indicator pill */}
      {killZoneTransition && (
        <div
          key={killZoneTransition.id}
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed left-1/2 top-16 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-white/[0.12] bg-[#141418]/86 px-3.5 py-1.5 text-[12.5px] font-medium text-white/92 backdrop-blur-2xl shadow-[0_12px_32px_rgba(0,0,0,0.48),inset_0_1px_0_rgba(255,255,255,0.12)] animate-in fade-in slide-in-from-top-2 duration-200"
        >
          <span
            className="h-2 w-2 rounded-full shrink-0"
            style={{ backgroundColor: killZoneTransition.color, boxShadow: `0 0 8px ${killZoneTransition.color}` }}
          />
          <span className="tabular-nums tracking-[-0.01em]">{killZoneTransition.label}</span>
        </div>
      )}

      <div ref={barRef} role="toolbar" aria-label="Replay controls" className={`tv-replay${shifted ? " is-shifted" : ""}`} {...surfaceProps}>
        <span className="tv-grip" {...gripProps} />
        <button type="button" className={`tv-tbtn${selecting ? " is-on" : ""}`} data-tip="Jump to bar — forward only" aria-label="Jump to bar" aria-pressed={selecting} disabled={finished || playing} style={{ touchAction: "manipulation" }} onClick={() => setSelecting(!selecting)}>
          <I name="jump" size={20} /><span className="tv-hide-sm">Jump to</span>
        </button>
        <i className="tv-sep" />
        {!mobile && <button type="button" className="tv-tbtn" data-tip="Previous day" aria-label="Previous day" disabled={dataLoading} onClick={() => void prevDay()}><I name="chevronLeft" size={18} /><span>Day</span></button>}
        <button type="button" className="tv-tbtn" data-tip="Step back (←)" aria-label="Step back" disabled={playing} style={{ touchAction: "manipulation" }} onClick={stepBack}><I name="stepBack" size={20} /></button>
        <button
          type="button" className={`tv-tbtn tv-play${playing ? " is-playing" : ""}`} data-tip={playing ? "Pause (Space)" : "Play (Space)"} aria-label={playing ? "Pause" : "Play"} disabled={finished}
          style={{ touchAction: "manipulation" }}
          onClick={() => setPlaying(!playing)}
        >
          <I name={playing ? "pause" : "play"} size={20} />
        </button>
        <button type="button" className="tv-tbtn" data-tip="Step forward (→)" aria-label="Step forward" disabled={playing || finished} style={{ touchAction: "manipulation" }} onClick={advanceClock}><I name="stepFwd" size={20} /></button>
        {!mobile && <button type="button" className="tv-tbtn" data-tip="Next day" aria-label="Next day" disabled={dataLoading} onClick={() => void nextDay()}><span>Day</span><I name="chevronRight" size={18} /></button>}
        {isRewound && (
          <>
            <i className="tv-sep" />
            <button
              type="button"
              className="tv-tbtn"
              data-tip="Trading locked while rewound — jump to live candle"
              aria-label="Jump to live candle"
              onClick={jumpToLiveCandle}
              style={{
                color: "#FCD34D",
                background: "rgba(245,158,11,0.14)",
                border: "1px solid rgba(245,158,11,0.32)",
                borderRadius: 999,
                padding: "0 10px",
                gap: 5,
                fontSize: 12,
                fontWeight: 600,
                touchAction: "manipulation",
              }}
            >
              <span style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: "#F59E0B", boxShadow: "0 0 8px #F59E0B" }} />
              <span>Live →</span>
            </button>
          </>
        )}
        <i className="tv-sep" />

        {/* Kill Zone selector */}
        <div className="tv-dd" ref={kzRef}>
          <button
            type="button"
            className={`tv-tbtn${kzActive ? " is-on" : ""}`}
            data-tip={kzActive ? `Kill Zone: ${kzLabel} (${killZone.startHHMM}–${killZone.endHHMM})` : "Filter replay by Kill Zone"}
            aria-label={kzActive ? `Kill Zone ${kzLabel}` : "Kill Zone filter"}
            aria-haspopup="menu"
            aria-expanded={kzOpen}
            style={{ touchAction: "manipulation", gap: 6 }}
            onClick={() => setKzOpen((o) => !o)}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: "999px",
                backgroundColor: kzColor,
                boxShadow: kzActive ? `0 0 8px ${kzColor}` : "none",
                flexShrink: 0,
              }}
            />
            <span className="tabular-nums" style={{ fontSize: 12, fontWeight: kzActive ? 600 : 500 }}>
              {kzActive ? kzLabel : "KZ"}
            </span>
          </button>

          {!mobile && kzOpen && (
            <div
              className="tv-menu"
              role="menu"
              aria-label="Kill Zones"
              style={{ top: "auto", bottom: "calc(100% + 8px)", minWidth: 256, padding: 6 }}
            >
              <div className="tv-menu-head">Kill Zones</div>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={killZone.id === "off"}
                className={`tv-menu-item${killZone.id === "off" ? " is-active" : ""}`}
                onClick={() => selectKz("off")}
              >
                <span>All sessions</span>
                <span className="ej-trail">{killZone.id === "off" && <I name="check" size={15} />}</span>
              </button>

              {KILL_ZONE_PRESETS.map((p) => {
                const active = killZone.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`tv-menu-item${active ? " is-active" : ""}`}
                    onClick={() => selectKz(p.id)}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <span style={{ width: 7, height: 7, borderRadius: "999px", backgroundColor: p.color }} />
                      <span>{p.label}</span>
                    </span>
                    <span className="ej-trail">
                      <kbd className="tabular-nums">{p.startHHMM}–{p.endHHMM}</kbd>
                      {active && <I name="check" size={15} />}
                    </span>
                  </button>
                );
              })}

              <div className="tv-menu-sep" />
              <button
                type="button"
                role="menuitemradio"
                aria-checked={killZone.id === "custom"}
                className={`tv-menu-item${killZone.id === "custom" ? " is-active" : ""}`}
                onClick={() => selectKz("custom")}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <span style={{ width: 7, height: 7, borderRadius: "999px", backgroundColor: "#EAB308" }} />
                  <span>Custom window</span>
                </span>
                <span className="ej-trail">{killZone.id === "custom" && <I name="check" size={15} />}</span>
              </button>

              {killZone.id === "custom" && (
                <div
                  style={{
                    marginTop: 6,
                    padding: "8px 8px 6px",
                    borderRadius: 10,
                    background: "rgba(255,255,255,0.04)",
                    border: "1px solid rgba(255,255,255,0.08)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 8,
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--tv-muted)" }}>
                      <span>Start</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        value={killZone.startHHMM}
                        onChange={(e) => setKillZone({ id: "custom", startHHMM: e.target.value })}
                        placeholder="09:30"
                        className="tabular-nums"
                        style={{
                          height: 30,
                          borderRadius: 7,
                          border: "1px solid rgba(255,255,255,0.12)",
                          background: "rgba(0,0,0,0.28)",
                          color: "inherit",
                          padding: "0 8px",
                          fontSize: 12.5,
                        }}
                      />
                    </label>
                    <label style={{ display: "flex", flexDirection: "column", gap: 3, fontSize: 11, color: "var(--tv-muted)" }}>
                      <span>End</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={5}
                        value={killZone.endHHMM}
                        onChange={(e) => setKillZone({ id: "custom", endHHMM: e.target.value })}
                        placeholder="11:30"
                        className="tabular-nums"
                        style={{
                          height: 30,
                          borderRadius: 7,
                          border: "1px solid rgba(255,255,255,0.12)",
                          background: "rgba(0,0,0,0.28)",
                          color: "inherit",
                          padding: "0 8px",
                          fontSize: 12.5,
                        }}
                      />
                    </label>
                  </div>
                  <select
                    aria-label="Kill Zone timezone"
                    value={killZone.timeZone}
                    onChange={(e) => setKillZone({ id: "custom", timeZone: e.target.value })}
                    style={{
                      height: 30,
                      borderRadius: 7,
                      border: "1px solid rgba(255,255,255,0.12)",
                      background: "rgba(0,0,0,0.28)",
                      color: "inherit",
                      padding: "0 8px",
                      fontSize: 12,
                    }}
                  >
                    {KILL_ZONE_TIMEZONES.map((tz) => (
                      <option key={tz.id} value={tz.id}>{tz.label}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {mobile && (
            <MobileSheet open={kzOpen} onClose={() => setKzOpen(false)} title="Kill Zones">
              <div role="menu">
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={killZone.id === "off"}
                  className={`ej-sheet-row${killZone.id === "off" ? " is-on" : ""}`}
                  style={{ touchAction: "manipulation" }}
                  onClick={() => selectKz("off")}
                >
                  <span style={{ flex: 1 }}>All sessions</span>
                  {killZone.id === "off" && <I name="check" size={16} />}
                </button>
                {KILL_ZONE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={killZone.id === p.id}
                    className={`ej-sheet-row${killZone.id === p.id ? " is-on" : ""}`}
                    style={{ touchAction: "manipulation" }}
                    onClick={() => selectKz(p.id)}
                  >
                    <span style={{ width: 8, height: 8, borderRadius: "999px", backgroundColor: p.color }} />
                    <span style={{ flex: 1 }}>{p.label}</span>
                    <span className="tabular-nums" style={{ fontSize: 12, color: "var(--tv-muted)" }}>{p.startHHMM}–{p.endHHMM}</span>
                    {killZone.id === p.id && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            </MobileSheet>
          )}
        </div>

        <i className="tv-sep" />
        <div className="tv-dd" ref={ref}>
          <button type="button" className="tv-tbtn tv-speed" data-tip="Replay speed" aria-label={`Replay speed ${speed}x`} aria-haspopup="menu" aria-expanded={speedOpen} style={{ touchAction: "manipulation" }} onClick={() => setSpeedOpen((o) => !o)}>{speed}x</button>
          {!mobile && speedOpen && (
            <div ref={menuRef} className="tv-menu" role="menu" aria-label="Replay speed" style={{ top: "auto", bottom: "calc(100% + 8px)", minWidth: 220 }} onKeyDown={(e) => onMenuKeyDown(e, menuRef.current, () => setSpeedOpen(false))}>
              <div className="tv-menu-head">Update interval</div>
              {SPEEDS.map((s) => (
                <button key={s} type="button" role="menuitemradio" aria-checked={s === speed} className={`tv-menu-item${s === speed ? " is-active" : ""}`} onClick={() => { setSpeed(s); setSpeedOpen(false); }}>
                  <span className="ej-num">{s}x</span><span className="ej-trail">{s === 1 && <kbd>1 bar/s</kbd>}{s === speed && <I name="check" size={16} />}</span>
                </button>
              ))}
              <div className="tv-menu-sep" />
              <div className="tv-menu-head">Candle formation</div>
              {FORMATION.map((f) => (
                <button key={f.id} type="button" role="menuitemradio" aria-checked={f.id === formation} className={`tv-menu-item${f.id === formation ? " is-active" : ""}`} onClick={() => setFormationMode(f.id)}>
                  <span>{f.label}</span><span className="ej-trail"><kbd>{f.hint}</kbd>{f.id === formation && <I name="check" size={16} />}</span>
                </button>
              ))}
            </div>
          )}
          {mobile && (
            <MobileSheet open={speedOpen} onClose={() => setSpeedOpen(false)} title="Replay speed">
              <div role="menu">
                {SPEEDS.map((s) => (
                  <button key={s} type="button" role="menuitemradio" aria-checked={s === speed} className={`ej-sheet-row${s === speed ? " is-on" : ""}`} style={{ touchAction: "manipulation" }} onClick={() => { setSpeed(s); setSpeedOpen(false); }}>
                    <span className="ej-num" style={{ flex: 1 }}>{s}x</span>{s === speed && <I name="check" size={16} />}
                  </button>
                ))}
                <div style={{ height: 1, background: "var(--tv-hair)", margin: "8px 0" }} />
                <div style={{ padding: "4px 16px", fontSize: 12, color: "var(--tv-muted)", textTransform: "uppercase", letterSpacing: "0.05em" }}>Candle formation</div>
                {FORMATION.map((f) => (
                  <button key={f.id} type="button" role="menuitemradio" aria-checked={f.id === formation} className={`ej-sheet-row${f.id === formation ? " is-on" : ""}`} style={{ touchAction: "manipulation" }} onClick={() => setFormationMode(f.id)}>
                    <span style={{ flex: 1 }}>{f.label}</span>
                    <span style={{ fontSize: 12, color: "var(--tv-muted)" }}>{f.hint}</span>
                    {f.id === formation && <I name="check" size={16} />}
                  </button>
                ))}
              </div>
            </MobileSheet>
          )}
        </div>
        <i className="tv-sep" />
        {mobile && (
          <>
            <button type="button" className="tv-tbtn" aria-label="More replay options" style={{ touchAction: "manipulation" }} onClick={() => setMoreOpen(true)}>•••</button>
            <MobileSheet open={moreOpen} onClose={() => setMoreOpen(false)} title="Replay options">
              <div role="menu">
                <button type="button" role="menuitem" className="ej-sheet-row" style={{ touchAction: "manipulation" }} disabled={dataLoading} onClick={() => { void prevDay(); setMoreOpen(false); }}>
                  <I name="chevronLeft" size={20} /><span>Previous day</span>
                </button>
                <button type="button" role="menuitem" className="ej-sheet-row" style={{ touchAction: "manipulation" }} disabled={dataLoading} onClick={() => { void nextDay(); setMoreOpen(false); }}>
                  <span>Next day</span><I name="chevronRight" size={20} />
                </button>
              </div>
            </MobileSheet>
          </>
        )}
        <button type="button" className="tv-tbtn" data-tip="Hide replay controls" aria-label="Hide replay controls" style={{ touchAction: "manipulation" }} onClick={onClose}><I name="close" size={16} /></button>
      </div>
    </>
  );
}
