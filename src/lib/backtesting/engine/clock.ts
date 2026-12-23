/* ------------------------------------------------------------------ */
/*  Central Backtest Clock — PHASE 1                                   */
/*                                                                      */
/*  One clock drives everything: both NQ and ES candle data, orders,   */
/*  positions, P&L, drawdown, playback. Components subscribe to the    */
/*  clock and derive their state from it.                               */
/* ------------------------------------------------------------------ */

/**
 * Playback speed expressed in 1-minute bars per second.
 * Values < 1 run slower than 1 bar/sec (seconds-based / real-time candle formation):
 *   1/60 ≈ 0.01667 → Real 1:1 (60s per 1m bar, 1s = 1s)
 *   1/30           → 30s per 1m bar (2× real-time)
 *   1/15           → 15s per 1m bar (4× real-time)
 *   1/10           → 10s per 1m bar (6× real-time)
 *   1/5            → 5s per 1m bar (12× real-time)
 *   0.5            → 2s per 1m bar
 *   1, 2, 5, 10    → 1 to 10 bars/sec
 */
export type PlaybackSpeed = number;

export interface PlaybackSpeedPreset {
  value: PlaybackSpeed;
  /** Compact label for the toolbar button (e.g. "Real", "15s", "2x"). */
  badge: string;
  /** Menu row label. */
  label: string;
  /** Secondary hint shown on the right of the menu row. */
  hint: string;
  group: 'seconds' | 'fast';
}

export const REALTIME_SPEED: PlaybackSpeed = 1 / 60;

export const PLAYBACK_SPEED_PRESETS: readonly PlaybackSpeedPreset[] = [
  { value: REALTIME_SPEED, badge: 'Real', label: 'Real (1:1)', hint: '60s / bar', group: 'seconds' },
  { value: 1 / 30, badge: '30s', label: '30s / bar', hint: '2× real', group: 'seconds' },
  { value: 1 / 15, badge: '15s', label: '15s / bar', hint: '4× real', group: 'seconds' },
  { value: 1 / 10, badge: '10s', label: '10s / bar', hint: '6× real', group: 'seconds' },
  { value: 1 / 5, badge: '5s', label: '5s / bar', hint: '12× real', group: 'seconds' },
  { value: 0.5, badge: '2s', label: '2s / bar', hint: '0.5x', group: 'seconds' },
  { value: 1, badge: '1x', label: '1x', hint: '1s / bar', group: 'fast' },
  { value: 2, badge: '2x', label: '2x', hint: '2 bars/s', group: 'fast' },
  { value: 5, badge: '5x', label: '5x', hint: '5 bars/s', group: 'fast' },
  { value: 10, badge: '10x', label: '10x', hint: '10 bars/s', group: 'fast' },
];

export function isSameSpeed(a: number, b: number): boolean {
  return Math.abs(a - b) < 1e-4;
}

export function isSecondsSpeed(speed: number): boolean {
  return Number.isFinite(speed) && speed > 0 && speed < 1 - 1e-4;
}

export function formatSpeedBadge(speed: number): string {
  const preset = PLAYBACK_SPEED_PRESETS.find((p) => isSameSpeed(p.value, speed));
  if (preset) return preset.badge;
  if (speed > 0 && speed < 1) {
    const secs = Math.round(1 / speed);
    return secs >= 60 ? 'Real' : `${secs}s`;
  }
  return `${speed}x`;
}

export type ClockEvent = 
  | { type: 'tick'; time: number }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'speed'; speed: PlaybackSpeed }
  | { type: 'seek'; time: number }
  | { type: 'session-end' };

export type ClockListener = (event: ClockEvent) => void;

/**
 * Central simulation clock for the backtesting engine.
 * All components derive their current state from this clock.
 * NQ and ES always share the same clock instance.
 */
export class BacktestClock {
  private _currentTime: number; // UTC epoch seconds
  private _startTime: number;
  private _endTime: number;
  private _playing = false;
  private _speed: PlaybackSpeed = 1;
  private _timerId: ReturnType<typeof setTimeout> | null = null;
  private _listeners = new Set<ClockListener>();
  /** Sorted array of all candle timestamps (epoch seconds) for stepping. */
  private _timestamps: number[] = [];
  private _currentIndex = 0;

  constructor(startTime: number, endTime: number) {
    this._startTime = startTime;
    this._endTime = endTime;
    this._currentTime = startTime;
  }

  get currentTime(): number { return this._currentTime; }
  get startTime(): number { return this._startTime; }
  get endTime(): number { return this._endTime; }
  get playing(): boolean { return this._playing; }
  get speed(): PlaybackSpeed { return this._speed; }
  get currentIndex(): number { return this._currentIndex; }
  get totalSteps(): number { return this._timestamps.length; }
  get progress(): number {
    if (this._timestamps.length === 0) return 0;
    return this._currentIndex / this._timestamps.length;
  }

  /** Set the ordered timestamps the clock steps through. */
  setTimestamps(timestamps: number[]): void {
    this._timestamps = [...timestamps].sort((a, b) => a - b);
    // Find the nearest index to current time
    this._currentIndex = this._timestamps.findIndex(t => t >= this._currentTime);
    if (this._currentIndex === -1) this._currentIndex = 0;
    if (this._timestamps.length > 0) {
      this._currentTime = this._timestamps[this._currentIndex];
    }
  }

  subscribe(listener: ClockListener): () => void {
    this._listeners.add(listener);
    return () => { this._listeners.delete(listener); };
  }

  private emit(event: ClockEvent): void {
    for (const fn of this._listeners) {
      try { fn(event); } catch { /* listener errors must not break the clock */ }
    }
  }

  play(): void {
    if (this._playing) return;
    if (this._currentIndex >= this._timestamps.length - 1) return; // at end
    this._playing = true;
    this.emit({ type: 'play' });
    this.scheduleNext();
  }

  pause(): void {
    this._playing = false;
    if (this._timerId) {
      clearTimeout(this._timerId);
      this._timerId = null;
    }
    this.emit({ type: 'pause' });
  }

  setSpeed(speed: PlaybackSpeed): void {
    this._speed = speed;
    this.emit({ type: 'speed', speed });
    // Reschedule if playing
    if (this._playing && this._timerId) {
      clearTimeout(this._timerId);
      this.scheduleNext();
    }
  }

  /** Advance one candle forward. */
  stepForward(): boolean {
    if (this._currentIndex >= this._timestamps.length - 1) {
      this.emit({ type: 'session-end' });
      return false;
    }
    this._currentIndex++;
    this._currentTime = this._timestamps[this._currentIndex];
    this.emit({ type: 'tick', time: this._currentTime });
    return true;
  }

  /** Step one candle backward (where possible). */
  stepBackward(): boolean {
    if (this._currentIndex <= 0) return false;
    this._currentIndex--;
    this._currentTime = this._timestamps[this._currentIndex];
    this.emit({ type: 'tick', time: this._currentTime });
    return true;
  }

  /** Jump to a specific time. */
  seekTo(time: number): void {
    const idx = this._timestamps.findIndex(t => t >= time);
    if (idx === -1) return;
    this._currentIndex = idx;
    this._currentTime = this._timestamps[idx];
    this.emit({ type: 'seek', time: this._currentTime });
  }

  /** Reset to the beginning. */
  reset(): void {
    this.pause();
    this._currentIndex = 0;
    if (this._timestamps.length > 0) {
      this._currentTime = this._timestamps[0];
    } else {
      this._currentTime = this._startTime;
    }
    this.emit({ type: 'seek', time: this._currentTime });
  }

  dispose(): void {
    this.pause();
    this._listeners.clear();
  }

  private scheduleNext(): void {
    // Base interval: 1 candle per second at 1x speed
    const intervalMs = 1000 / this._speed;
    this._timerId = setTimeout(() => {
      if (!this._playing) return;
      const advanced = this.stepForward();
      if (advanced && this._playing) {
        this.scheduleNext();
      } else {
        this._playing = false;
        this.emit({ type: 'session-end' });
      }
    }, intervalMs);
  }
}
