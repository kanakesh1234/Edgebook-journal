/* ------------------------------------------------------------------ */
/*  DrawingsPrimitive — a lightweight-charts series primitive that      */
/*  paints every drawing on the chart's own canvas, so it pans, zooms   */
/*  and rescales in lock-step with the candles (no overlay to sync).    */
/* ------------------------------------------------------------------ */

import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { DrawingObject } from "@/lib/backtesting/types";
import type { Rect } from "@/lib/backtesting/drawings/geometry";
import { normRect } from "@/lib/backtesting/drawings/geometry";
import {
  isVirtualAutoDrawingId,
  type AutoDrawingRenderMeta,
} from "@/lib/concept-engine/auto-mark";
import { axisPrices, fmtPrice, paintDrawing, resolve, type RenderEnv } from "./render";
import type { Projector } from "./projector";

/** The slice of fancy-canvas' render target we use (avoids a direct dependency on it). */
interface MediaTarget {
  useMediaCoordinateSpace<T>(
    f: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => T,
  ): T;
}

export interface PrimitiveOptions {
  getProjector: () => Projector | null;
  getTick: () => number;
  getPointValue: () => number;
  isDark: () => boolean;
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  text: string,
  rightX: number,
  centerY: number,
  color: string,
  dark: boolean,
  alpha = 1,
) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = "500 10px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
  const tw = ctx.measureText(text).width;
  const pw = tw + 10;
  const ph = 15;
  const px = Math.max(4, rightX - pw);
  const py = centerY - ph / 2;
  ctx.fillStyle = dark ? "rgba(15, 19, 28, 0.88)" : "rgba(255, 255, 255, 0.92)";
  ctx.strokeStyle = dark ? "rgba(255, 255, 255, 0.12)" : "rgba(15, 23, 42, 0.13)";
  ctx.lineWidth = 0.75;
  ctx.beginPath();
  ctx.roundRect(px, py, pw, ph, 4);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText(text, px + 5, centerY + 0.5);
  ctx.restore();
  return { x1: px, x2: px + pw, y: centerY };
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time> | null = null;
  drawings: DrawingObject[] = [];
  virtualDrawings: DrawingObject[] = [];
  autoMeta: Map<string, AutoDrawingRenderMeta> = new Map();
  preview: DrawingObject | null = null;
  selectedId: string | null = null;
  hoverId: string | null = null;
  hidden = false;
  zoomBox: Rect | null = null;

  constructor(private opts: PrimitiveOptions) {}

  attached(param: SeriesAttachedParameter<Time>) { this.param = param; }
  detached() { this.param = null; }

  /** Push new state and repaint. */
  set(
    state: Partial<
      Pick<
        DrawingsPrimitive,
        | "drawings"
        | "virtualDrawings"
        | "autoMeta"
        | "preview"
        | "selectedId"
        | "hoverId"
        | "hidden"
        | "zoomBox"
      >
    >,
  ) {
    Object.assign(this, state);
    this.param?.requestUpdate();
  }
  repaint() { this.param?.requestUpdate(); }

  private env(w: number, h: number): RenderEnv | null {
    const proj = this.opts.getProjector();
    if (!proj) return null;
    return { proj, w, h, tick: this.opts.getTick(), pointValue: this.opts.getPointValue(), dark: this.opts.isDark() };
  }

  private paintAutoDecorations(
    ctx: CanvasRenderingContext2D,
    d: DrawingObject,
    meta: AutoDrawingRenderMeta,
    env: RenderEnv,
    placedPills: Array<{ x1: number; x2: number; y: number }>,
  ) {
    const S = resolve(d, env);
    if (!S) return;
    const isSel = d.id === this.selectedId;
    const fadedAlpha = meta.faded && !isSel ? 0.48 : 0.92;

    if (d.type === "rectangle" && S.length >= 2) {
      const r = normRect(S[0], S[1]);
      if (r.y + r.h < 0 || r.y > env.h) return;

      // RTH ORG exact fib levels (0, 0.25, 0.5 CE, 0.75, 1)
      if (meta.rthOrgFibs && meta.rthOrgFibs.length > 0 && d.points.length >= 2) {
        const hi = Math.max(d.points[0].price, d.points[1].price);
        const lo = Math.min(d.points[0].price, d.points[1].price);
        const span = hi - lo;
        if (span > 0) {
          ctx.save();
          ctx.font = "500 9px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textBaseline = "middle";
          for (const ratio of meta.rthOrgFibs) {
            const fy = env.proj.toY(lo + span * ratio);
            if (fy === null || fy < 0 || fy > env.h) continue;
            const isMid = Math.abs(ratio - 0.5) < 1e-6;
            const isEdge = ratio === 0 || ratio === 1;
            if (!isEdge) {
              ctx.beginPath();
              ctx.strokeStyle = d.color;
              ctx.globalAlpha = isMid ? 0.65 : 0.4;
              ctx.lineWidth = isMid ? 0.95 : 0.65;
              ctx.setLineDash(isMid ? [3, 3] : [2, 4]);
              ctx.moveTo(Math.max(0, r.x), fy);
              ctx.lineTo(Math.min(env.w, r.x + r.w), fy);
              ctx.stroke();
              ctx.setLineDash([]);
            }
            if (r.h >= 30 && r.w >= 42) {
              const fibText = isMid ? "0.5 CE" : String(ratio);
              const tw = ctx.measureText(fibText).width;
              ctx.globalAlpha = 0.85;
              ctx.fillStyle = d.color;
              ctx.fillText(
                fibText,
                Math.max(Math.max(0, r.x) + 3, Math.min(env.w - 4, r.x + r.w) - tw - 4),
                fy - (ratio === 1 ? -6 : ratio === 0 ? 6 : 0),
              );
            }
          }
          ctx.restore();
        }
      } else if (meta.midpoint !== undefined && r.h >= 10) {
        // Dotted CE / Mean Threshold midline
        const yMid = env.proj.toY(meta.midpoint);
        if (yMid !== null && yMid >= 0 && yMid <= env.h) {
          ctx.save();
          ctx.strokeStyle = d.color;
          ctx.globalAlpha = meta.faded ? 0.35 : 0.6;
          ctx.lineWidth = 0.75;
          ctx.setLineDash([2.5, 3.5]);
          ctx.beginPath();
          ctx.moveTo(Math.max(0, r.x), yMid);
          ctx.lineTo(Math.min(env.w, r.x + r.w), yMid);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        }
      }

      // Label pill for virtual auto-marked boxes
      if (meta.isVirtual && d.label) {
        const rightX = Math.min(env.w - 6, r.x + r.w - 4);
        const targetY = Math.max(46, Math.min(env.h - 24, r.y + Math.min(r.h / 2, 11)));
        const collides = placedPills.some(
          (p) => Math.abs(p.y - targetY) < 18 && Math.abs(p.x2 - rightX) < 110,
        );
        if (!collides || isSel) {
          placedPills.push(drawPill(ctx, d.label, rightX, targetY, d.color, env.dark, fadedAlpha));
        }
      }

      // Quiet invalidation badge on adopted drawings (never alters user geometry)
      if (!meta.isVirtual && meta.invalidationBadge) {
        const rightX = Math.min(env.w - 6, r.x + r.w - 4);
        const badgeY = Math.max(24, Math.min(env.h - 20, r.y - 9));
        drawPill(
          ctx,
          meta.invalidationBadge,
          rightX,
          badgeY,
          env.dark ? "#94A3B8" : "#475569",
          env.dark,
          0.78,
        );
      }
    } else if (d.type === "horizontal-ray" && S.length >= 1) {
      const y = S[0].y;
      if (y < 42 || y > env.h - 20) return;

      if (meta.isVirtual && d.label) {
        const rightX = env.w - 8;
        const collides = placedPills.some((p) => Math.abs(p.y - y) < 18 && p.x2 > rightX - 110);
        if (!collides || isSel) {
          placedPills.push(drawPill(ctx, d.label, rightX, y, d.color, env.dark, fadedAlpha));
        }
      }

      if (!meta.isVirtual && meta.invalidationBadge) {
        drawPill(
          ctx,
          meta.invalidationBadge,
          env.w - 8,
          Math.max(24, y - 12),
          env.dark ? "#94A3B8" : "#475569",
          env.dark,
          0.78,
        );
      }
    }
  }

  private view: IPrimitivePaneView = {
    zOrder: (): PrimitivePaneViewZOrder => "top",
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => {
        (target as unknown as MediaTarget).useMediaCoordinateSpace(({ context, mediaSize }) => {
          const env = this.env(mediaSize.width, mediaSize.height);
          if (!env) return;
          const placedPills: Array<{ x1: number; x2: number; y: number }> = [];

          if (!this.hidden) {
            // Paint virtual auto-marked drawings first (beneath user drawings)
            for (const d of this.virtualDrawings) {
              if (d.hidden) continue;
              const meta = this.autoMeta.get(d.id);
              const isSel = d.id === this.selectedId;
              const isHov = d.id === this.hoverId;
              context.save();
              if (meta?.isVirtual && !isSel && !isHov) {
                if (meta.faded) {
                  context.globalAlpha = 0.26;
                } else if (meta.conceptType === "rth_org_gap" || meta.conceptType === "fpfvg") {
                  context.globalAlpha = 0.58;
                } else {
                  const tfAlpha: Record<string, number> = {
                    "1W": 0.62,
                    "1D": 0.62,
                    "4h": 0.52,
                    "1h": 0.44,
                    "15m": 0.36,
                    "5m": 0.34,
                    "1m": 0.48,
                  };
                  context.globalAlpha = tfAlpha[meta.timeframe] ?? 0.45;
                }
              }
              // Suppress raw render.ts label on virtual items so only our collision-avoided pill renders
              const drawObj = meta?.isVirtual ? { ...d, label: undefined } : d;
              paintDrawing(context, drawObj, env, { selected: isSel, hovered: isHov });
              context.restore();
              if (meta) this.paintAutoDecorations(context, d, meta, env, placedPills);
            }

            // Paint user drawings (including adopted drawings) on top
            for (const d of this.drawings) {
              if (d.hidden) continue;
              paintDrawing(context, d, env, { selected: d.id === this.selectedId, hovered: d.id === this.hoverId });
              const meta = this.autoMeta.get(d.id);
              if (meta) this.paintAutoDecorations(context, d, meta, env, placedPills);
            }
          }
          if (this.preview) paintDrawing(context, this.preview, env, { selected: true, hovered: false });
          if (this.zoomBox) {
            const z = this.zoomBox;
            context.save();
            context.fillStyle = "rgba(41,98,255,0.15)";
            context.strokeStyle = "#2962FF";
            context.lineWidth = 1;
            context.fillRect(z.x, z.y, z.w, z.h);
            context.strokeRect(z.x, z.y, z.w, z.h);
            context.restore();
          }
        });
      },
    }),
  };

  paneViews() { return [this.view]; }

  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    if (this.hidden || !this.param) return [];
    const series = this.param.series;
    const out: ISeriesPrimitiveAxisView[] = [];
    // Show axis price labels for user drawings + selected/hovered virtual drawings only (keeps price axis clean)
    const activeVirtuals = this.virtualDrawings.filter(
      (d) => d.id === this.selectedId || d.id === this.hoverId,
    );
    const all = this.preview
      ? [...activeVirtuals, ...this.drawings, this.preview]
      : [...activeVirtuals, ...this.drawings];
    for (const d of all) {
      if (d.hidden) continue;
      if (isVirtualAutoDrawingId(d.id) && d.id !== this.selectedId && d.id !== this.hoverId) continue;
      for (const price of axisPrices(d)) {
        out.push({
          coordinate: () => series.priceToCoordinate(price) ?? -1000,
          text: () => fmtPrice(price),
          textColor: () => "#ffffff",
          backColor: () => d.color,
          visible: () => series.priceToCoordinate(price) !== null,
        });
      }
    }
    return out;
  }
}
