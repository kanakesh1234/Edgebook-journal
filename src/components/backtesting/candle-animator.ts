import type { ISeriesApi, SeriesType, UTCTimestamp } from "lightweight-charts";
import type { CandleData } from "@/lib/backtesting/data/types";
import { buildPath, sampleBar, type PricePath } from "@/lib/backtesting/playback-fx";

interface Run {
  series: ISeriesApi<SeriesType>;
  bar: CandleData;
  priceOnly: boolean;
  start: number;
  dur: number;
  path: PricePath;
  progress: number;
  paused: boolean;
}

/**
 * Forms ONE candle progressively (open → wicks → close) with a single rAF loop that
 * calls series.update() on the same bar time. Supports mid-bar pause/resume without
 * snapping to close. Idempotent: finish() snaps to the true final bar, cancel() stops.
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

  private schedule(r: Run) {
    const tick = (now: number) => {
      const cur = this.run;
      if (cur !== r || r.paused) return;
      const p = r.dur > 0 ? Math.min(1, (now - r.start) / r.dur) : 1;
      r.progress = p;
      if (p >= 1) { this.finish(); return; }
      this.emit(r, sampleBar(r.bar, r.path, p));
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  start(series: ISeriesApi<SeriesType>, bar: CandleData, priceOnly: boolean, dur: number, mode: "smooth" | "natural") {
    this.finish();
    if (bar.high === bar.low) { // flat bar: nothing to form
      const r: Run = { series, bar, priceOnly, start: 0, dur: 0, path: { pts: [bar.open], cum: [0] }, progress: 1, paused: false };
      this.emit(r, bar);
      return;
    }
    const r: Run = { series, bar, priceOnly, start: performance.now(), dur, path: buildPath(bar, bar.time, mode), progress: 0, paused: false };
    this.run = r;
    this.emit(r, sampleBar(bar, r.path, 0));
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
    const cur = sampleBar(r.bar, r.path, r.progress);
    this.emit(r, cur);
    return cur.close;
  }

  /** Resume a paused intra-bar formation from its frozen progress. */
  resume(): boolean {
    const r = this.run;
    if (!r || !r.paused) return false;
    r.paused = false;
    r.start = performance.now() - r.progress * r.dur;
    this.schedule(r);
    return true;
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
