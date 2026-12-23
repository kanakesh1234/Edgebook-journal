"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import type { PlaybackSpeed } from "@/lib/backtesting/engine/clock";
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

const nyTimeFmt = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

function formatNyClock(epochSec: number): string {
  if (!Number.isFinite(epochSec) || epochSec <= 0) return "--:-- NY";
  return `${nyTimeFmt.format(new Date(epochSec * 1000))} NY`;
}

/** Slim floating replay bar (~40px): step back, play/pause, step forward, speed, New York time. */
export default function ReplayToolbar({ shifted }: { shifted: boolean; onClose?: () => void }) {
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const status = useBacktest((s) => s.status);
  const currentTime = useBacktest((s) => s.currentTime);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const setPlaying = useBacktest((s) => s.setPlaying);
  const setSpeed = useBacktest((s) => s.setSpeed);
  const advanceClock = useBacktest((s) => s.advanceClock);
  const stepBack = useBacktest((s) => s.stepBack);

  const formation = useFormationMode();
  const mobile = useMobileUI();
  const [speedOpen, setSpeedOpen] = useState(false);
  const speedRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (speedOpen && !mobile) focusFirstItem(menuRef.current);
  }, [speedOpen, mobile]);

  const closeSpeed = useCallback(() => setSpeedOpen(false), []);
  useOutside(speedRef, speedOpen && !mobile, closeSpeed);

  const { ref: barRef, surfaceProps } = useDraggable("replay", { fullViewport: true });
  const finished =
    status === "completed" ||
    status === "breached" ||
    status === "failed" ||
    (status === "passed" && !fundedContinuation);

  return (
    <div
      ref={barRef}
      role="toolbar"
      aria-label="Replay controls"
      className={`tv-replay tv-replay-slim${shifted ? " is-shifted" : ""}`}
      {...surfaceProps}
    >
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
          data-tip="Replay speed (↑ / ↓)"
          title="Replay speed (↑ / ↓)"
          aria-label={`Replay speed ${speed}x`}
          aria-haspopup="menu"
          aria-expanded={speedOpen}
          style={{ touchAction: "manipulation" }}
          onClick={() => setSpeedOpen((o) => !o)}
        >
          {speed}x
        </button>

        {!mobile && speedOpen && (
          <div
            ref={menuRef}
            className="tv-menu"
            role="menu"
            aria-label="Replay speed"
            style={{ top: "calc(100% + 8px)", bottom: "auto", minWidth: 210 }}
            onKeyDown={(e) => onMenuKeyDown(e, menuRef.current, () => setSpeedOpen(false))}
          >
            <div className="tv-menu-head">Speed</div>
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                role="menuitemradio"
                aria-checked={s === speed}
                className={`tv-menu-item${s === speed ? " is-active" : ""}`}
                onClick={() => {
                  setSpeed(s);
                  setSpeedOpen(false);
                }}
              >
                <span className="ej-num">{s}x</span>
                <span className="ej-trail">
                  {s === 1 && <kbd>1 bar/s</kbd>}
                  {s === speed && <I name="check" size={15} />}
                </span>
              </button>
            ))}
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
              {SPEEDS.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="menuitemradio"
                  aria-checked={s === speed}
                  className={`ej-sheet-row${s === speed ? " is-on" : ""}`}
                  style={{ touchAction: "manipulation" }}
                  onClick={() => {
                    setSpeed(s);
                    setSpeedOpen(false);
                  }}
                >
                  <span className="ej-num" style={{ flex: 1 }}>
                    {s}x
                  </span>
                  {s === speed && <I name="check" size={16} />}
                </button>
              ))}
            </div>
          </MobileSheet>
        )}
      </div>

      <i className="tv-sep" />

      <span
        className="tv-replay-time ej-num"
        data-tip="Current New York time"
        title="Current New York time (America/New_York)"
        aria-label={`New York time ${formatNyClock(currentTime)}`}
      >
        {formatNyClock(currentTime)}
      </span>
    </div>
  );
}
