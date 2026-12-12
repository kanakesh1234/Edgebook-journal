/* ------------------------------------------------------------------ */
/*  ConceptOverlayPrimitive — lightweight-charts v5 series primitive   */
/*  Paints auto-detected ICT concepts directly on the chart canvas     */
/*  (below user DrawingsPrimitive) with collision-avoided pill labels. */
/* ------------------------------------------------------------------ */

import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import type { ConceptObject } from "@/lib/concept-engine/types";
import type { Projector } from "../drawings/projector";

interface MediaTarget {
  useMediaCoordinateSpace<T>(
    f: (scope: { context: CanvasRenderingContext2D; mediaSize: { width: number; height: number } }) => T,
  ): T;
}

export interface ConceptPrimitiveOptions {
  getProjector: () => Projector | null;
  isDark: () => boolean;
}

interface Palette {
  bullFill: string;
  bullStroke: string;
  bullText: string;
  bearFill: string;
  bearStroke: string;
  bearText: string;
  goldFill: string;
  goldStroke: string;
  goldText: string;
  neutralStroke: string;
  neutralText: string;
  pillBg: string;
  pillBorder: string;
}

function getPalette(dark: boolean): Palette {
  return dark
    ? {
        bullFill: "rgba(16, 185, 129, 0.12)",
        bullStroke: "rgba(52, 211, 153, 0.55)",
        bullText: "#6EE7B7",
        bearFill: "rgba(244, 63, 94, 0.12)",
        bearStroke: "rgba(251, 113, 133, 0.55)",
        bearText: "#FDA4AF",
        goldFill: "rgba(245, 158, 11, 0.13)",
        goldStroke: "rgba(251, 191, 36, 0.65)",
        goldText: "#FCD34D",
        neutralStroke: "rgba(148, 163, 184, 0.5)",
        neutralText: "#CBD5E1",
        pillBg: "rgba(15, 19, 28, 0.82)",
        pillBorder: "rgba(255, 255, 255, 0.10)",
      }
    : {
        bullFill: "rgba(5, 150, 105, 0.10)",
        bullStroke: "rgba(5, 150, 105, 0.50)",
        bullText: "#047857",
        bearFill: "rgba(225, 29, 72, 0.10)",
        bearStroke: "rgba(225, 29, 72, 0.48)",
        bearText: "#BE123C",
        goldFill: "rgba(217, 119, 6, 0.11)",
        goldStroke: "rgba(217, 119, 6, 0.55)",
        goldText: "#B45309",
        neutralStroke: "rgba(71, 85, 105, 0.45)",
        neutralText: "#334155",
        pillBg: "rgba(255, 255, 255, 0.88)",
        pillBorder: "rgba(15, 23, 42, 0.12)",
      };
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const BOX_TYPES = new Set([
  "bisi",
  "sibi",
  "ifvg",
  "fpfvg",
  "order_block",
  "breaker_block",
  "mitigation_block",
  "rth_org_gap",
]);

const LINE_TYPES = new Set([
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pdc",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "midnight_open",
  "eqh",
  "eql",
  "bsl",
  "ssl",
  "ith",
  "itl",
  "mss",
]);

export class ConceptOverlayPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time> | null = null;
  concepts: ConceptObject[] = [];
  replayTime = 0;
  enabled = false;

  constructor(private opts: ConceptPrimitiveOptions) {}

  attached(param: SeriesAttachedParameter<Time>) {
    this.param = param;
  }
  detached() {
    this.param = null;
  }

  set(state: Partial<Pick<ConceptOverlayPrimitive, "concepts" | "replayTime" | "enabled">>) {
    Object.assign(this, state);
    this.param?.requestUpdate();
  }

  repaint() {
    this.param?.requestUpdate();
  }

  private view: IPrimitivePaneView = {
    zOrder: (): PrimitivePaneViewZOrder => "normal",
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => {
        if (!this.enabled || this.concepts.length === 0) return;
        const proj = this.opts.getProjector();
        if (!proj) return;

        (target as unknown as MediaTarget).useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          const w = mediaSize.width;
          const h = mediaSize.height;
          if (w <= 0 || h <= 0) return;

          const dark = this.opts.isDark();
          const pal = getPalette(dark);
          const rightEdgeX = w - 6;

          // Collect label pills to render in a collision-avoided pass at the end
          const pendingLabels: Array<{
            x: number;
            y: number;
            text: string;
            color: string;
            priority: number;
            faded: boolean;
            alignRight: boolean;
          }> = [];

          // Draw lower priority first so high-priority arrays (Breaker, FPFVG, PDH/PDL) stay crisp on top
          const ordered = [...this.concepts].sort((a, b) => a.priority - b.priority);

          for (const c of ordered) {
            // Never draw dealing_range as a giant filled box (only its EQ/OTE lines if needed)
            if (c.type === "dealing_range") continue;

            const yHigh = proj.toY(c.high);
            const yLow = proj.toY(c.low);
            if (yHigh === null || yLow === null) continue;

            const topY = Math.min(yHigh, yLow);
            const botY = Math.max(yHigh, yLow);
            if (botY < -40 || topY > h + 40) continue;

            const x1Raw = proj.toX(c.startTime);
            const x2Raw = proj.toX(c.endTime ?? this.replayTime);
            if (x1Raw === null && x2Raw === null) continue;

            const x1 = Math.max(0, x1Raw ?? 0);
            const x2 = Math.min(rightEdgeX, c.endTime === null ? rightEdgeX : (x2Raw ?? rightEdgeX));
            if (x2 < 0 || x1 > w || x2 - x1 < 2) continue;

            const isUnqual = c.qualified === false;
            const isSwept = c.status === "swept" || c.status === "mitigated" || c.status === "inverted";
            const faded = isUnqual || isSwept;

            const isGold = c.type === "fpfvg" || c.type === "rth_org_gap" || c.type === "breaker_block";
            const stroke = isGold
              ? pal.goldStroke
              : c.direction === "bullish"
                ? pal.bullStroke
                : c.direction === "bearish"
                  ? pal.bearStroke
                  : pal.neutralStroke;
            const fill = isGold
              ? pal.goldFill
              : c.direction === "bullish"
                ? pal.bullFill
                : pal.bearFill;
            const textColor = isGold
              ? pal.goldText
              : c.direction === "bullish"
                ? pal.bullText
                : c.direction === "bearish"
                  ? pal.bearText
                  : pal.neutralText;

            ctx.save();
            if (faded) ctx.globalAlpha = isUnqual ? 0.36 : 0.42;

            if (BOX_TYPES.has(c.type)) {
              const boxH = Math.max(2, botY - topY);
              ctx.fillStyle = fill;
              ctx.fillRect(x1, topY, x2 - x1, boxH);

              ctx.strokeStyle = stroke;
              ctx.lineWidth = c.type === "breaker_block" || c.type === "fpfvg" ? 1.25 : 0.85;
              if (isUnqual || c.type === "ifvg") ctx.setLineDash([4, 3]);
              ctx.strokeRect(x1, topY, x2 - x1, boxH);
              ctx.setLineDash([]);

              // Dotted CE / Mean Threshold midpoint line
              if (c.midpoint !== undefined && boxH >= 8) {
                const yMid = proj.toY(c.midpoint);
                if (yMid !== null && yMid >= 0 && yMid <= h) {
                  ctx.beginPath();
                  ctx.strokeStyle = stroke;
                  ctx.lineWidth = 0.85;
                  ctx.setLineDash([2.5, 3]);
                  ctx.moveTo(x1, yMid);
                  ctx.lineTo(x2, yMid);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }
              }

              pendingLabels.push({
                x: Math.min(x2 - 4, rightEdgeX - 4),
                y: topY + Math.min(boxH / 2, 11),
                text: c.label,
                color: textColor,
                priority: c.priority,
                faded,
                alignRight: true,
              });
            } else if (LINE_TYPES.has(c.type)) {
              const y = yHigh;
              if (y >= 0 && y <= h) {
                ctx.beginPath();
                ctx.strokeStyle = stroke;
                ctx.lineWidth = c.priority >= 8 ? 1.15 : 0.85;
                if (c.type === "mss" || c.type === "midnight_open" || c.type === "pdc") {
                  ctx.setLineDash([4, 3]);
                } else if (c.type === "bsl" || c.type === "ssl") {
                  ctx.setLineDash([2, 3]);
                }
                ctx.moveTo(x1, y);
                ctx.lineTo(x2, y);
                ctx.stroke();
                ctx.setLineDash([]);

                pendingLabels.push({
                  x: Math.min(x2 - 4, rightEdgeX - 4),
                  y,
                  text: c.label,
                  color: textColor,
                  priority: c.priority,
                  faded,
                  alignRight: true,
                });
              }
            }

            ctx.restore();
          }

          // Label pass with greedy vertical collision avoidance (18px slots)
          const PILL_H = 16;
          const PILL_GAP = 3;
          const MAX_LABELS = w < 520 ? 8 : 16;
          const placedSlots: Array<{ y: number; x1: number; x2: number }> = [];

          ctx.save();
          ctx.font = "500 10.5px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textBaseline = "middle";

          // Sort highest priority first so PDH/PDL/FPFVG/Breakers always win prime placement
          pendingLabels.sort((a, b) => b.priority - a.priority);

          let drawnCount = 0;
          for (const lbl of pendingLabels) {
            if (drawnCount >= MAX_LABELS) break;
            const tw = ctx.measureText(lbl.text).width;
            const pw = tw + 10;
            const px = lbl.alignRight ? Math.max(4, lbl.x - pw) : lbl.x;
            const px2 = px + pw;

            // Find non-overlapping Y slot near lbl.y
            let targetY = Math.max(PILL_H / 2 + 4, Math.min(h - PILL_H / 2 - 4, lbl.y));
            const collides = (cy: number) =>
              placedSlots.some(
                (s) =>
                  Math.abs(s.y - cy) < PILL_H + PILL_GAP &&
                  !(px2 < s.x1 - 4 || px > s.x2 + 4),
              );

            if (collides(targetY)) {
              let found = false;
              for (let step = 1; step <= 4; step++) {
                const up = targetY - step * (PILL_H + PILL_GAP);
                const dn = targetY + step * (PILL_H + PILL_GAP);
                if (up >= PILL_H / 2 + 4 && !collides(up)) {
                  targetY = up;
                  found = true;
                  break;
                }
                if (dn <= h - PILL_H / 2 - 4 && !collides(dn)) {
                  targetY = dn;
                  found = true;
                  break;
                }
              }
              if (!found) continue; // drop low-priority colliding label cleanly
            }

            placedSlots.push({ y: targetY, x1: px, x2: px2 });
            drawnCount++;

            ctx.save();
            if (lbl.faded) ctx.globalAlpha = 0.55;
            ctx.fillStyle = pal.pillBg;
            ctx.strokeStyle = pal.pillBorder;
            ctx.lineWidth = 0.75;
            drawRoundedRect(ctx, px, targetY - PILL_H / 2, pw, PILL_H, 4);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = lbl.color;
            ctx.fillText(lbl.text, px + 5, targetY + 0.5);
            ctx.restore();
          }

          ctx.restore();
        });
      },
    }),
  };

  paneViews() {
    return [this.view];
  }
}
