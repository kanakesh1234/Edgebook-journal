"use client";

import { useState, useRef, useCallback, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { useBacktest } from "@/lib/backtesting/store";
import {
  REALTIME_SPEED,
  formatSpeedBadge,
  isSameSpeed,
  isSecondsSpeed,
  type PlaybackSpeed,
} from "@/lib/backtesting/engine/clock";
import { I } from "./tv-icons";
import { useDraggable } from "./use-draggable";
import { setFormationMode, useFormationMode } from "@/lib/backtesting/playback-fx";
import MobileSheet, { useMobileUI } from "./mobile-sheet";

interface SpeedChip {
  value: PlaybackSpeed;
  label: string;
  tip: string;
}

const PRIMARY_SPEEDS: readonly SpeedChip[] = [
  { value: REALTIME_SPEED, label: "Real", tip: "Real-time — 60s per 1m candle" },
  { value: 1 / 5, label: "5s", tip: "5 seconds per 1m candle (12× real)" },
  { value: 1, label: "1×", tip: "1 candle per second" },
  { value: 5, label: "5×", tip: "5 candles per second" },
];

const MORE_SPEEDS: readonly SpeedChip[] = [
  { value: 1 / 30, label: "30s", tip: "30 seconds per 1m candle (2× real)" },
  { value: 1 / 15, label: "15s", tip: "15 seconds per 1m candle (4× real)" },
  { value: 1 / 10, label: "10s", tip: "10 seconds per 1m candle (6× real)" },
  { value: 0.5, label: "2s", tip: "2 seconds per 1m candle (30× real)" },
  { value: 2, label: "2×", tip: "2 candles per second" },
  { value: 10, label: "10×", tip: "10 candles per second" },
];

function formatButtonBadge(speed: number): string {
  return formatSpeedBadge(speed).replace(/x$/i, "×");
}

function WickIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M5 2.5v2.2M5 11.3v2.2" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <rect x="3.2" y="4.7" width="3.6" height="6.6" rx="1" stroke="currentColor" strokeWidth="1.35" />
      <path d="M11 1.8v2.6M11 9.6v4.6" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <rect x="9.2" y="4.4" width="3.6" height="5.2" rx="1" fill="currentColor" />
    </svg>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      className={`ej-speed-chev${open ? " is-open" : ""}`}
    >
      <path
        d="M4.25 6.25L8 10l3.75-3.75"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Slim draggable floating replay bar (~40px): step back, play/pause, step forward, speed. */
export default function ReplayToolbar({ shifted }: { shifted: boolean; onClose?: () => void }) {
  const playing = useBacktest((s) => s.playing);
  const speed = useBacktest((s) => s.speed);
  const status = useBacktest((s) => s.status);
  const activeInstrument = useBacktest((s) => s.activeInstrument);
  const currentTime = useBacktest((s) => s.currentTime);
  const fundedContinuation = useBacktest((s) => s.fundedContinuation);
  const setPlaying = useBacktest((s) => s.setPlaying);
  const setSpeed = useBacktest((s) => s.setSpeed);
  const advanceClock = useBacktest((s) => s.advanceClock);
  const stepBack = useBacktest((s) => s.stepBack);
  const ensureIntrabar1s = useBacktest((s) => s.ensureIntrabar1s);

  const formation = useFormationMode();
  const mobile = useMobileUI();
  const [speedOpen, setSpeedOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [popPos, setPopPos] = useState<{
    left: number;
    top?: number;
    bottom?: number;
    above: boolean;
    arrowX: number;
  } | null>(null);
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);

  const speedRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { ref: barRef, gripProps, surfaceProps } = useDraggable("replay", { fullViewport: true });
  const finished =
    status === "completed" ||
    status === "breached" ||
    status === "failed" ||
    (status === "passed" && !fundedContinuation);

  const primaryIdx = PRIMARY_SPEEDS.findIndex((p) => isSameSpeed(p.value, speed));
  const isMoreActive = MORE_SPEEDS.some((p) => isSameSpeed(p.value, speed));
  const naturalOn = formation === "natural";
  const speedBadge = formatButtonBadge(speed);

  const updatePlacement = useCallback(() => {
    const trigger = btnRef.current;
    if (!trigger) return;
    const rect = trigger.getBoundingClientRect();
    const popWidth = Math.min(240, window.innerWidth - 16);
    const measuredHeight = menuRef.current?.offsetHeight ?? (moreOpen ? 216 : 96);
    const topToolbarFloor = 52; // stay below the 44px top toolbar + 8px gap
    const gap = 8;

    const spaceAbove = rect.top - topToolbarFloor;
    const spaceBelow = window.innerHeight - rect.bottom - 12;
    const above = spaceAbove >= measuredHeight + gap || (spaceAbove > spaceBelow && spaceAbove >= 92);

    const idealLeft = rect.left + rect.width / 2 - popWidth / 2;
    const left = Math.max(8, Math.min(idealLeft, window.innerWidth - popWidth - 8));
    const arrowX = Math.max(20, Math.min(rect.left + rect.width / 2 - left, popWidth - 20));

    if (above) {
      setPopPos({
        left,
        bottom: window.innerHeight - rect.top + gap,
        above: true,
        arrowX,
      });
    } else {
      setPopPos({
        left,
        top: Math.min(rect.bottom + gap, window.innerHeight - measuredHeight - 8),
        above: false,
        arrowX,
      });
    }
  }, [moreOpen]);

  // Attach portal inside .tv-root so it inherits dark/light theme variables without clipping inside .tv-replay
  useEffect(() => {
    if (!speedOpen || mobile) return;
    const host = (btnRef.current?.closest(".tv-root") as HTMLElement | null) ?? document.body;
    setPortalHost(host);
  }, [speedOpen, mobile]);

  useLayoutEffect(() => {
    if (!speedOpen || mobile) return;
    updatePlacement();
    const raf = requestAnimationFrame(updatePlacement);
    window.addEventListener("resize", updatePlacement);
    window.addEventListener("scroll", updatePlacement, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", updatePlacement);
      window.removeEventListener("scroll", updatePlacement, true);
    };
  }, [speedOpen, moreOpen, mobile, updatePlacement]);

  const moveFocusByKey = useCallback(
    (e: KeyboardEvent) => {
      const root = menuRef.current;
      if (!root) return;

      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setSpeedOpen(false);
        btnRef.current?.focus();
        return;
      }

      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
      e.preventDefault();
      e.stopPropagation();

      const chips = Array.from(root.querySelectorAll<HTMLButtonElement>("[data-speed-focusable]")).filter(
        (el) => el.offsetParent !== null && !el.disabled && el.tabIndex >= 0,
      );
      if (chips.length === 0) return;

      const activeEl = document.activeElement as HTMLButtonElement | null;
      let idx = activeEl ? chips.indexOf(activeEl) : -1;

      // In Safari on macOS, clicking a button does not move document.activeElement;
      // step cleanly from the currently active speed chip instead.
      if (idx === -1) {
        const checked = root.querySelector<HTMLButtonElement>('[data-speed-chip][aria-checked="true"]');
        idx = checked ? chips.indexOf(checked) : 0;
        if (idx === -1) idx = 0;
      }

      if (e.key === "ArrowRight") {
        chips[(idx + 1) % chips.length].focus();
      } else if (e.key === "ArrowLeft") {
        chips[(idx - 1 + chips.length) % chips.length].focus();
      } else if (e.key === "ArrowDown") {
        if (idx < 4) {
          chips[Math.min(4, chips.length - 1)].focus();
        } else if (idx === 4 && moreOpen && chips.length > 5) {
          chips[5].focus();
        } else if (idx >= 5 && idx <= 7 && chips.length > idx + 3) {
          chips[idx + 3].focus();
        } else if (idx >= 8 && idx <= 10 && chips.length > 11) {
          chips[11].focus();
        } else {
          chips[0].focus();
        }
      } else if (e.key === "ArrowUp") {
        if (idx === 11 && chips.length > 8) {
          chips[8].focus();
        } else if (idx >= 8 && idx <= 10) {
          chips[idx - 3].focus();
        } else if (idx >= 5 && idx <= 7) {
          chips[4].focus();
        } else if (idx === 4) {
          chips[primaryIdx >= 0 ? primaryIdx : 0].focus();
        } else {
          chips[chips.length - 1].focus();
        }
      }
    },
    [moreOpen, primaryIdx],
  );

  // Close on outside click, and capture Escape / Arrow keys while open (Safari focus-safe & blocks chart stepping)
  useEffect(() => {
    if (!speedOpen || mobile) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (speedRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setSpeedOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" || ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) {
        moveFocusByKey(e);
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [speedOpen, mobile, moveFocusByKey]);

  // Focus active speed button when popover opens
  useEffect(() => {
    if (!speedOpen || mobile) return;
    const id = requestAnimationFrame(() => {
      const root = menuRef.current;
      if (!root) return;
      const active = root.querySelector<HTMLButtonElement>('[data-speed-chip][aria-checked="true"]');
      const first = root.querySelector<HTMLButtonElement>("[data-speed-chip]");
      (active ?? first)?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(id);
  }, [speedOpen, mobile]);

  const selectSpeed = useCallback(
    (nextSpeed: PlaybackSpeed) => {
      // Never pauses replay — updates live clock rate immediately
      setSpeed(nextSpeed);
      if (isSecondsSpeed(nextSpeed) && activeInstrument && currentTime > 0) {
        void ensureIntrabar1s(activeInstrument, currentTime);
      }
    },
    [setSpeed, ensureIntrabar1s, activeInstrument, currentTime],
  );

  const toggleSpeed = useCallback(() => {
    setSpeedOpen((open) => {
      const next = !open;
      if (next) updatePlacement();
      return next;
    });
  }, [updatePlacement]);

  const handleMenuKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    void e;
  }, []);

  const popover =
    !mobile && speedOpen && portalHost && popPos
      ? createPortal(
          <div
            ref={menuRef}
            className={`ej-speed-pop${popPos.above ? " is-above" : " is-below"}`}
            role="dialog"
            aria-label="Replay speed"
            style={{
              left: popPos.left,
              top: popPos.top,
              bottom: popPos.bottom,
              transformOrigin: `${popPos.arrowX}px ${popPos.above ? "bottom" : "top"}`,
            }}
            onKeyDown={handleMenuKeyDown}
          >
            <div className="ej-speed-seg" role="radiogroup" aria-label="Primary replay speeds">
              <span
                className={`ej-speed-thumb${primaryIdx >= 0 ? " is-visible" : ""}`}
                aria-hidden="true"
                style={{
                  transform: `translateX(${Math.max(0, primaryIdx) * 100}%)`,
                }}
              />
              {PRIMARY_SPEEDS.map((p, i) => {
                const active = i === primaryIdx;
                return (
                  <button
                    key={p.label}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-speed-chip=""
                    data-speed-focusable=""
                    title={p.tip}
                    className={`ej-speed-chip ej-num${active ? " is-active" : ""}`}
                    onClick={() => selectSpeed(p.value)}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              data-speed-focusable=""
              className={`ej-speed-more-btn${moreOpen ? " is-open" : ""}`}
              aria-expanded={moreOpen}
              title="More replay speeds and candle formation"
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span className="ej-speed-more-label">
                More
                {isMoreActive && <span className="ej-speed-dot" aria-label="Custom speed active" />}
              </span>
              <ChevronIcon open={moreOpen} />
            </button>

            <div className={`ej-speed-expand${moreOpen ? " is-open" : ""}`} aria-hidden={!moreOpen}>
              <div className="ej-speed-expand-inner">
                <div className="ej-speed-grid" role="radiogroup" aria-label="Additional replay speeds">
                  {MORE_SPEEDS.map((p) => {
                    const active = isSameSpeed(p.value, speed);
                    return (
                      <button
                        key={p.label}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        tabIndex={moreOpen ? 0 : -1}
                        data-speed-chip=""
                        data-speed-focusable=""
                        title={p.tip}
                        className={`ej-speed-grid-btn ej-num${active ? " is-active" : ""}`}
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
                  tabIndex={moreOpen ? 0 : -1}
                  data-speed-focusable=""
                  title="Animate candles forming with natural wicks and pauses"
                  className="ej-speed-switch-row"
                  onClick={() => setFormationMode(naturalOn ? "off" : "natural")}
                >
                  <span className="ej-speed-switch-left">
                    <WickIcon />
                    <span>Natural candles</span>
                  </span>
                  <span className={`ej-speed-toggle${naturalOn ? " is-on" : ""}`} aria-hidden="true">
                    <span className="ej-speed-toggle-knob" />
                  </span>
                </button>
              </div>
            </div>
          </div>,
          portalHost,
        )
      : null;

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
          ref={btnRef}
          type="button"
          className="tv-tbtn tv-speed ej-num"
          data-tip="Replay speed"
          title="Replay speed"
          aria-label={`Replay speed ${speedBadge}`}
          aria-haspopup="dialog"
          aria-expanded={speedOpen}
          style={{ touchAction: "manipulation" }}
          onClick={toggleSpeed}
        >
          {speedBadge}
        </button>

        {popover}

        {mobile && (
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
                  <WickIcon />
                  <span>Natural candles</span>
                </span>
                <span className={`ej-speed-toggle${naturalOn ? " is-on" : ""}`} aria-hidden="true">
                  <span className="ej-speed-toggle-knob" />
                </span>
              </button>
            </div>
          </MobileSheet>
        )}
      </div>
    </div>
  );
}
