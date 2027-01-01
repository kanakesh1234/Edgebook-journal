import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  Logical,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import { isUtcInDailyWindow } from "@/lib/backtesting/time-window";
import type { DailyTimeWindow } from "@/lib/backtesting/types";
import type { Projector } from "./drawings/projector";

interface ShadeDeps {
  getProjector?: () => Projector | null;
  getTimes: () => number[];
  getWindow: () => DailyTimeWindow | null;
  getBarSec: () => number;
  isDark: () => boolean;
}

class WindowShadeRenderer implements IPrimitivePaneRenderer {
  private deps: ShadeDeps;
  private getChart: () => IChartApi | null;
  constructor(deps: ShadeDeps, getChart: () => IChartApi | null) {
    this.deps = deps;
    this.getChart = getChart;
  }

  draw(target: {
    useMediaCoordinateSpace<T>(
      fn: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => T,
    ): T;
  }): void {
    const win = this.deps.getWindow();
    if (!win || win.fullDay || this.deps.getBarSec() >= 86400) return;
    const chart = this.getChart();
    const times = this.deps.getTimes();
    if (!chart || times.length === 0) return;

    const ts = chart.timeScale();
    const range = ts.getVisibleLogicalRange();
    if (!range) return;

    const fromIdx = Math.max(0, Math.floor(range.from) - 1);
    const toIdx = Math.min(times.length - 1, Math.ceil(range.to) + 1);
    if (toIdx < fromIdx) return;

    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const dark = this.deps.isDark();
      const fill = dark ? "rgba(6, 7, 10, 0.44)" : "rgba(15, 23, 42, 0.085)";
      const edgeLine = dark ? "rgba(255, 255, 255, 0.08)" : "rgba(15, 23, 42, 0.12)";
      const h = mediaSize.height;
      const w = mediaSize.width;

      // Compute approximate half-bar width for clean edge alignment
      const xA = ts.logicalToCoordinate(fromIdx as Logical);
      const xB = ts.logicalToCoordinate(Math.min(toIdx, fromIdx + 1) as Logical);
      const stepPx =
        xA !== null && xB !== null && fromIdx + 1 <= toIdx
          ? Math.max(1, Math.abs(xB - xA))
          : 4;
      const halfBar = stepPx * 0.5;

      let spanStartIdx: number | null = null;

      const flushSpan = (startI: number, endI: number) => {
        const xs = ts.logicalToCoordinate(startI as Logical);
        const xe = ts.logicalToCoordinate(endI as Logical);
        if (xs === null && xe === null) return;
        const left = xs !== null ? Math.max(0, xs - halfBar) : 0;
        const right = xe !== null ? Math.min(w, xe + halfBar) : w;
        if (right <= left) return;
        ctx.fillStyle = fill;
        ctx.fillRect(left, 0, right - left, h);
        ctx.fillStyle = edgeLine;
        if (startI > 0 && xs !== null) ctx.fillRect(left, 0, 1, h);
        if (endI < times.length - 1 && xe !== null) ctx.fillRect(right - 1, 0, 1, h);
      };

      for (let i = fromIdx; i <= toIdx; i++) {
        const outside = !isUtcInDailyWindow(times[i], win);
        if (outside) {
          if (spanStartIdx === null) spanStartIdx = i;
        } else if (spanStartIdx !== null) {
          flushSpan(spanStartIdx, i - 1);
          spanStartIdx = null;
        }
      }
      if (spanStartIdx !== null) {
        flushSpan(spanStartIdx, toIdx);
      }
    });
  }
}

class WindowShadePaneView implements IPrimitivePaneView {
  private rendererImpl: WindowShadeRenderer;
  constructor(deps: ShadeDeps, getChart: () => IChartApi | null) {
    this.rendererImpl = new WindowShadeRenderer(deps, getChart);
  }
  renderer(): IPrimitivePaneRenderer {
    return this.rendererImpl;
  }
  zOrder(): PrimitivePaneViewZOrder {
    return "bottom";
  }
}

/**
 * Dims portions of the chart outside the configured replay DailyTimeWindow.
 */
export class SessionWindowShadePrimitive implements ISeriesPrimitive<Time> {
  private deps: ShadeDeps;
  private view: WindowShadePaneView;
  private chart: IChartApi | null = null;
  private requestUpdate?: () => void;

  constructor(deps: ShadeDeps) {
    this.deps = deps;
    this.view = new WindowShadePaneView(deps, () => this.chart);
  }

  attached(param: SeriesAttachedParameter<Time>): void {
    this.chart = param.chart;
    this.requestUpdate = param.requestUpdate;
  }

  detached(): void {
    this.chart = null;
    this.requestUpdate = undefined;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    const win = this.deps.getWindow();
    if (!win || win.fullDay) return [];
    return [this.view];
  }

  repaint(): void {
    this.requestUpdate?.();
  }
}
