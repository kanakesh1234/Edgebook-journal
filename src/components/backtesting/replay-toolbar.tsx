"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import {
  PLAYBACK_SPEED_PRESETS,
  formatSpeedBadge,
  isSameSpeed,
  isSecondsSpeed,
  type PlaybackSpeed,
} from "@/lib/backtesting/engine/clock";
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

const SECONDS_PRESETS = PLAYBACK_SPEED_PRESETS.filter((p) => p.group === "seconds");
const FAST_PRESETS = PLAYBACK_SPEED_PRESETS.filter((p) => p.group === "fast");

/** Slim draggable floating replay bar (~40px): step back, play/pause, step forward, speed. */
export default function ReplayToolbar({ shifted }: { shifted: boolean; onClose?: () => void }) {
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const status = useBacktest((s) => s.status);
  const activeInstrument = useBacktest((s) => s.activeInstrument);
  const currentTime = useBacktest((s) => s.currentTime);
  const intrabar1sStatus = useBacktest((s) => s.intrabar1sStatus);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const setPlaying = useBacktest((s) => s.setPlaying);
  const setSpeed = useBacktest((s) => s.setSpeed);
  const advanceClock = useBacktest((s) => s.advanceClock);
  const stepBack = useBacktest((s) => s.stepBack);
  const ensureIntrabar1s = useBacktest((s) => s.ensureIntrabar1s);

  const formation = useFormationMode();
  const mobile = useMobileUI();
  const [speedOpen, setSpeedOpen] = useState(false);
  const [menuUp, setMenuUp] = useState(false);
  const speedRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (speedOpen && !mobile) focusFirstItem(menuRef.current);
  }, [speedOpen, mobile]);

  const closeSpeed = useCallback(() => setSpeedOpen(false), []);
  useOutside(speedRef, speedOpen && !mobile, closeSpeed);

  const { ref: barRef, gripProps, surfaceProps } = useDraggable("replay", { fullViewport: true });
  const finished =
    status === "completed" ||
    status === "breached" ||
    status === "failed" ||
    (status === "passed" && !fundedContinuation);

  const secondsMode = isSecondsSpeed(speed);
  const dayKey = activeInstrument && currentTime > 0
    ? `${activeInstrument}:${Math.floor(currentTime / 86400) * 86400}`
    : "";
  const sub1sState = dayKey ? intrabar1sStatus[dayKey] : undefined;

  const selectSpeed = useCallback((nextSpeed: PlaybackSpeed) => {
    setSpeed(nextSpeed);
    setSpeedOpen(false);
    if (isSecondsSpeed(nextSpeed) && activeInstrument && currentTime > 0) {
      void ensureIntrabar1s(activeInstrument, currentTime);
    }
  }, [setSpeed, ensureIntrabar1s, activeInstrument, currentTime]);

  const toggleSpeed = useCallback(() => {
    setSpeedOpen((open) => {
      const next = !open;
      if (next && barRef.current) {
        const rect = barRef.current.getBoundingClientRect();
        const spaceBelow = window.innerHeight - rect.bottom - 12;
        const spaceAbove = rect.top - 12;
        setMenuUp(spaceBelow < 460 && spaceAbove > spaceBelow);
      }
      return next;
    });
  }, [barRef]);

  const speedBadge = formatSpeedBadge(speed);

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Replay controls"
      className={`tv-replay tv-replay-slim${shifted ? " is-shifted" : ""}`}
      {...surfaceProps}
    >
      <span
        className="tv-grip"
        title="Drag to move · double-click to reset"
        {...gripProps}
      />

      <button
        type="button"
        className="tv-tbtn"
        data-tip="Step back (←)"
        title="Step back (←)"
        aria-label="Step back"
        disabled={playing}
        style={{ touchAction: "manipulation" }}
        onClick={stepBack}
      >
        <I name="stepBack" size={18} />
      </button>

      <button
        type="button"
        className={`tv-tbtn tv-play${playing ? " is-playing" : ""}`}
        data-tip={playing ? "Pause (Space)" : "Play (Space)"}
        title={playing ? "Pause (Space)" : "Play (Space)"}
        aria-label={playing ? "Pause" : "Play"}
        disabled={finished}
        style={{ touchAction: "manipulation" }}
        onClick={() => setPlaying(!playing)}
      >
        <I name={playing ? "pause" : "play"} size={17} />
      </button>

      <button
        type="button"
        className="tv-tbtn"
        data-tip="Step forward (→)"
        title="Step forward (→)"
        aria-label="Step forward"
        disabled={playing || finished}
        style={{ touchAction: "manipulation" }}
        onClick={advanceClock}
      >
        <I name="stepFwd" size={18} />
      </button>

      <i className="tv-sep" />

      <div className="tv-dd" ref={speedRef}>
        <button
          type="button"
          className="tv-tbtn tv-speed ej-num"
          data-tip="Replay speed"
          title="Replay speed"
          aria-label={`Replay speed ${speedBadge}`}
          aria-haspopup="menu"
          aria-expanded={speedOpen}
          style={{ touchAction: "manipulation" }}
          onClick={toggleSpeed}
        >
          {speedBadge}
        </button>

        {!mobile && speedOpen && (
          <div
            ref={menuRef}
            className="tv-menu"
            role="menu"
            aria-label="Replay speed"
            style={
              menuUp
                ? { bottom: "calc(100% + 8px)", top: "auto", minWidth: 224, maxHeight: "min(480px, calc(100vh - 96px))", overflowY: "auto" }
                : { top: "calc(100% + 8px)", bottom: "auto", minWidth: 224, maxHeight: "min(480px, calc(100vh - 96px))", overflowY: "auto" }
            }
            onKeyDown={(e) => onMenuKeyDown(e, menuRef.current, () => setSpeedOpen(false))}
          >
            <div className="tv-menu-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span>Real-time &amp; seconds</span>
              {secondsMode && sub1sState && (
                <span style={{ fontSize: 10, opacity: 0.72, fontWeight: 500, textTransform: "none", letterSpacing: 0 }}>
                  {sub1sState === "ready" ? "1s data" : sub1sState === "loading" ? "Loading 1s…" : "Simulated"}
                </span>
              )}
            </div>
            {SECONDS_PRESETS.map((p) => {
              const active = isSameSpeed(p.value, speed);
              return (
                <button
                  key={p.badge}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`tv-menu-item${active ? " is-active" : ""}`}
                  onClick={() => selectSpeed(p.value)}
                >
                  <span className="ej-num">{p.label}</span>
                  <span className="ej-trail">
                    <kbd>{p.hint}</kbd>
                    {active && <I name="check" size={15} />}
                  </span>
                </button>
              );
            })}
            <div className="tv-menu-sep" />
            <div className="tv-menu-head">Fast</div>
            {FAST_PRESETS.map((p) => {
              const active = isSameSpeed(p.value, speed);
              return (
                <button
                  key={p.badge}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={`tv-menu-item${active ? " is-active" : ""}`}
                  onClick={() => selectSpeed(p.value)}
                >
                  <span className="ej-num">{p.label}</span>
                  <span className="ej-trail">
                    <kbd>{p.hint}</kbd>
                    {active && <I name="check" size={15} />}
                  </span>
                </button>
              );
            })}
            <div className="tv-menu-sep" />
            <div className="tv-menu-head">Candle formation</div>
            {FORMATION.map((f) => (
              <button
                key={f.id}
                type="button"
                role="menuitemradio"
                aria-checked={f.id === formation}
                className={`tv-menu-item${f.id === formation ? " is-active" : ""}`}
                onClick={() => setFormationMode(f.id)}
              >
                <span>{f.label}</span>
                <span className="ej-trail">
                  <kbd>{f.hint}</kbd>
                  {f.id === formation && <I name="check" size={15} />}
                </span>
              </button>
            ))}
          </div>
        )}

        {mobile && (
          <MobileSheet open={speedOpen} onClose={() => setSpeedOpen(false)} title="Replay speed">
            <div role="menu">
              {PLAYBACK_SPEED_PRESETS.map((p) => {
                const active = isSameSpeed(p.value, speed);
                return (
                  <button
                    key={p.badge}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    className={`ej-sheet-row${active ? " is-on" : ""}`}
                    style={{ touchAction: "manipulation" }}
                    onClick={() => selectSpeed(p.value)}
                  >
                    <span className="ej-num" style={{ flex: 1 }}>
                      {p.label}
                    </span>
                    <span style={{ fontSize: 12, opacity: 0.6, marginRight: 8 }}>{p.hint}</span>
                    {active && <I name="check" size={16} />}
                  </button>
                );
              })}
            </div>
          </MobileSheet>
        )}
      </div>
    </div>
  );
}
