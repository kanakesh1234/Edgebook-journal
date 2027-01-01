import type { ISeriesApi, SeriesType, UTCTimestamp } from "lightweight-charts";
import type { CandleData } from "@/lib/backtesting/data/types";
import { buildPath, sampleBar, type PricePath } from "@/lib/backtesting/playback-fx";

interface SubFrame {
  /** Normalized offset within the 1m bar [0..1]. */
  t: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

interface Run {
  series: ISeriesApi<SeriesType>;
  bar: CandleData;
  baseBar: CandleData | null;
  priceOnly: boolean;
  start: number;
  dur: number;
  path: PricePath | null;
  subFrames: SubFrame[] | null;
  progress: number;
  paused: boolean;
}

/**
 * Build cumulative OHLC frames from real 1-second sub-candles for one 1-minute bar.
 * When `baseBar` is provided (higher timeframes like 5m/15m), the running high/low/open
 * accumulate cleanly on top of the existing in-progress bar.
 */
function buildSubFrames(
  subBars: readonly CandleData[],
  bar: CandleData,
  baseBar: CandleData | null,
  barStartSec: number,
): SubFrame[] {
  const open = baseBar ? baseBar.open : bar.open;
  let high = baseBar ? baseBar.high : open;
  let low = baseBar ? baseBar.low : open;
  const frames: SubFrame[] = [];
  const n = subBars.length;
  for (let i = 0; i < n; i++) {
    const s = subBars[i];
    if (s.high > high) high = s.high;
    if (s.low < low) low = s.low;
    // Clamp cumulative high/low within the final target bar so we never overshoot.
    const clampedHigh = Math.min(high, bar.high);
    const clampedLow = Math.max(low, bar.low);
    const rawT = (s.time - barStartSec) / 60;
    const t = rawT >= 0 && rawT <= 1 ? rawT : (i + 1) / n;
    frames.push({
      t,
      open,
      high: Math.max(clampedHigh, open, s.close),
      low: Math.min(clampedLow, open, s.close),
      close: s.close,
    });
  }
  return frames;
}

function sampleSubFrames(
  frames: readonly SubFrame[],
  p: number,
): { open: number; high: number; low: number; close: number } {
  if (frames.length === 0) return { open: 0, high: 0, low: 0, close: 0 };
  // Binary search for the latest real 1s frame with frame.t <= p.
  let lo = 0;
  let hi = frames.length - 1;
  let ans = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= p) {
      ans = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  const f = frames[ans];
  return { open: f.open, high: f.high, low: f.low, close: f.close };
}

/**
 * Forms ONE candle progressively (open → wicks → close) with a single rAF loop that
 * calls series.update() on the same bar time. Uses real 1-second sub-candles when
 * available, falling back seamlessly to natural/smooth path synthesis. Supports
 * mid-bar pause/resume without snapping to close.
 */
export class CandleAnimator {
  private raf = 0;
  private run: Run | null = null;
  constructor(private onPrice: (price: number, barTime: number) => void) {}

  private emit(r: Run, o: { open: number; high: number; low: number; close: number }) {
    const time = r.bar.time as UTCTimestamp;
    try {
      r.series.update((r.priceOnly ? { time, value: o.close } : { time, ...o }) as never);
    } catch { /* series disposed */ }
    this.onPrice(o.close, r.bar.time as number);
  }

  private sample(r: Run, p: number): { open: number; high: number; low: number; close: number } {
    if (r.subFrames && r.subFrames.length > 0) {
      return sampleSubFrames(r.subFrames, p);
    }
    if (r.path) {
      const s = sampleBar(r.bar, r.path, p);
      if (r.baseBar) {
        return {
          open: r.baseBar.open,
          high: Math.max(r.baseBar.high, s.high),
          low: Math.min(r.baseBar.low, s.low),
          close: s.close,
        };
      }
      return s;
    }
    return r.bar;
  }

  private schedule(r: Run) {
    const tick = (now: number) => {
      const cur = this.run;
      if (cur !== r || r.paused) return;
      const p = r.dur > 0 ? Math.min(1, (now - r.start) / r.dur) : 1;
      r.progress = p;
      if (p >= 1) { this.finish(); return; }
      this.emit(r, this.sample(r, p));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  start(
    series: ISeriesApi<SeriesType>,
    bar: CandleData,
    priceOnly: boolean,
    dur: number,
    mode: "smooth" | "natural",
    opts?: {
      subBars?: readonly CandleData[];
      barStartSec?: number;
      baseBar?: CandleData | null;
      minuteBar?: CandleData | null;
    },
  ) {
    this.finish();
    const baseBar = opts?.baseBar ?? null;
    const subBars = opts?.subBars;
    const hasRealSub = Boolean(subBars && subBars.length >= 2);

    if (!hasRealSub && !baseBar && bar.high === bar.low) { // flat bar: nothing to form
      const r: Run = {
        series, bar, baseBar: null, priceOnly, start: 0, dur: 0,
        path: { pts: [bar.open], cum: [0] }, subFrames: null, progress: 1, paused: false,
      };
      this.emit(r, bar);
      return;
    }

    const subFrames = hasRealSub
      ? buildSubFrames(subBars!, bar, baseBar, opts?.barStartSec ?? bar.time)
      : null;
    const pathBar = baseBar && opts?.minuteBar ? opts.minuteBar : bar;
    const path = subFrames ? null : buildPath(pathBar, pathBar.time, mode);

    const r: Run = {
      series,
      bar,
      baseBar,
      priceOnly,
      start: performance.now(),
      dur,
      path,
      subFrames,
      progress: 0,
      paused: false,
    };
    this.run = r;
    this.emit(r, this.sample(r, 0));
    this.schedule(r);
  }

  /** Freeze formation at the current intra-bar progress without jumping to close. */
  pause(): number | null {
    const r = this.run;
    if (!r) return null;
    if (!r.paused) {
      cancelAnimationFrame(this.raf);
      r.paused = true;
      r.progress = r.dur > 0 ? Math.min(1, (performance.now() - r.start) / r.dur) : 1;
    }
    const cur = this.sample(r, r.progress);
    this.emit(r, cur);
    return cur.close;
  }

  /** Resume a paused intra-bar formation from its frozen progress, optionally at a new duration. */
  resume(newDur?: number): boolean {
    const r = this.run;
    if (!r || !r.paused) return false;
    if (typeof newDur === "number" && Number.isFinite(newDur) && newDur > 0) {
      r.dur = Math.max(40, newDur);
    }
    r.paused = false;
    r.start = performance.now() - r.progress * r.dur;
    // Emit immediately so resuming produces visible movement on the very first frame (<16ms).
    const nextP = Math.min(1, r.progress + 0.002);
    this.emit(r, this.sample(r, nextP));
    this.schedule(r);
    return true;
  }

  /** Rescale an active (playing or paused) candle animation to a new duration without restarting or stalling. */
  setDuration(newDur: number): boolean {
    const r = this.run;
    if (!r || !Number.isFinite(newDur) || newDur <= 0) return false;
    const now = performance.now();
    if (!r.paused && r.dur > 0) {
      r.progress = Math.min(1, Math.max(0, (now - r.start) / r.dur));
    }
    r.dur = Math.max(40, newDur);
    r.start = now - r.progress * r.dur;
    if (!r.paused) {
      this.emit(r, this.sample(r, r.progress));
    }
    return true;
  }

  get isActive(): boolean {
    return this.run !== null;
  }

  get progress(): number {
    const r = this.run;
    if (!r) return 1;
    if (r.paused || r.dur <= 0) return r.progress;
    return Math.min(1, Math.max(0, (performance.now() - r.start) / r.dur));
  }

  get isPaused(): boolean {
    return !!this.run?.paused;
  }

  finish() {
    const r = this.run;
    if (!r) return;
    cancelAnimationFrame(this.raf);
    this.run = null;
    this.emit(r, r.bar);
  }

  cancel() {
    cancelAnimationFrame(this.raf);
    this.run = null;
  }
}
