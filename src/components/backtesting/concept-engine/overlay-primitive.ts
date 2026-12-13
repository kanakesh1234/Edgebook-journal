/* ------------------------------------------------------------------ */
/*  ConceptOverlayPrimitive — lightweight-charts v5 series primitive   */
/*  Config-driven Density (Minimal / Normal / Full), HTF-downward TF   */
/*  hierarchy filtering, Tier 1 + Tier 2 overlays, Reaction Notes,     */
/*  and Click-to-Learn hit-testing.                                    */
/* ------------------------------------------------------------------ */

import type {
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesPrimitive,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
} from "lightweight-charts";
import {
  DEFAULT_CONCEPT_ENGINE_CONFIG,
  type CleanViewMode,
  type DensityMode,
} from "@/lib/concept-engine/config";
import { tfDurationSec } from "@/lib/concept-engine/timezone";
import {
  computeSmtDisplayRank,
  type SmtFeedbackProfile,
} from "@/lib/concept-engine/smt-feedback";
import type { ConceptObject, ReactionEvent } from "@/lib/concept-engine/types";
import type { Timeframe } from "@/lib/backtesting/types";
import { timeframeSeconds, type Projector } from "../drawings/projector";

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
  violetFill: string;
  violetStroke: string;
  violetText: string;
  cyanFill: string;
  cyanStroke: string;
  cyanText: string;
  sessionBand: string;
  settleBand: string;
  lunchBand: string;
  sessionLine: string;
  sessionText: string;
  neutralStroke: string;
  neutralText: string;
  pillBg: string;
  pillBorder: string;
  noteBg: string;
  noteBorder: string;
  noteText: string;
}

function getPalette(dark: boolean): Palette {
  return dark
    ? {
        bullFill: "rgba(16, 185, 129, 0.055)",
        bullStroke: "rgba(52, 211, 153, 0.45)",
        bullText: "#6EE7B7",
        bearFill: "rgba(244, 63, 94, 0.055)",
        bearStroke: "rgba(251, 113, 133, 0.45)",
        bearText: "#FDA4AF",
        goldFill: "rgba(245, 158, 11, 0.075)",
        goldStroke: "rgba(251, 191, 36, 0.62)",
        goldText: "#FCD34D",
        violetFill: "rgba(167, 139, 250, 0.09)",
        violetStroke: "rgba(196, 181, 253, 0.72)",
        violetText: "#DDD6FE",
        cyanFill: "rgba(56, 189, 248, 0.05)",
        cyanStroke: "rgba(56, 189, 248, 0.42)",
        cyanText: "#7DD3FC",
        sessionBand: "rgba(99, 102, 241, 0.04)",
        settleBand: "rgba(245, 158, 11, 0.07)",
        lunchBand: "rgba(148, 163, 184, 0.04)",
        sessionLine: "rgba(148, 163, 184, 0.28)",
        sessionText: "#94A3B8",
        neutralStroke: "rgba(148, 163, 184, 0.45)",
        neutralText: "#CBD5E1",
        pillBg: "rgba(15, 19, 28, 0.88)",
        pillBorder: "rgba(255, 255, 255, 0.11)",
        noteBg: "rgba(18, 24, 38, 0.94)",
        noteBorder: "rgba(251, 191, 36, 0.42)",
        noteText: "#F8FAFC",
      }
    : {
        bullFill: "rgba(5, 150, 105, 0.05)",
        bullStroke: "rgba(5, 150, 105, 0.42)",
        bullText: "#047857",
        bearFill: "rgba(225, 29, 72, 0.05)",
        bearStroke: "rgba(225, 29, 72, 0.40)",
        bearText: "#BE123C",
        goldFill: "rgba(217, 119, 6, 0.07)",
        goldStroke: "rgba(217, 119, 6, 0.55)",
        goldText: "#B45309",
        violetFill: "rgba(124, 58, 237, 0.08)",
        violetStroke: "rgba(124, 58, 237, 0.62)",
        violetText: "#6D28D9",
        cyanFill: "rgba(2, 132, 199, 0.05)",
        cyanStroke: "rgba(2, 132, 199, 0.42)",
        cyanText: "#0369A1",
        sessionBand: "rgba(79, 70, 229, 0.035)",
        settleBand: "rgba(217, 119, 6, 0.065)",
        lunchBand: "rgba(100, 116, 139, 0.04)",
        sessionLine: "rgba(100, 116, 139, 0.25)",
        sessionText: "#475569",
        neutralStroke: "rgba(71, 85, 105, 0.40)",
        neutralText: "#334155",
        pillBg: "rgba(255, 255, 255, 0.92)",
        pillBorder: "rgba(15, 23, 42, 0.12)",
        noteBg: "rgba(255, 255, 255, 0.96)",
        noteBorder: "rgba(217, 119, 6, 0.45)",
        noteText: "#0F172A",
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
  "volume_imbalance",
  "liquidity_void",
  "suspension_block",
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

const SESSION_BAND_TYPES = new Set([
  "ny_open_930",
  "settle_window",
  "opening_range",
  "session_am",
  "session_lunch",
  "session_pm",
]);

const INTRADAY_ONLY_TYPES = new Set([
  "rth_org_gap",
  "midnight_open",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "fpfvg",
  "ny_open_930",
  "settle_window",
  "opening_range",
  "session_am",
  "session_lunch",
  "session_pm",
]);

const DAILY_REF_TYPES = new Set(["pdh", "pdl", "pdc"]);
const WEEKLY_REF_TYPES = new Set(["pwh", "pwl"]);

/**
 * Enforce strict HTF -> LTF projection hierarchy:
 * Higher-timeframe concepts project down onto lower-timeframe charts,
 * while lower-timeframe noise and intraday session clocks never leak up
 * onto 4H or Daily charts.
 */
function isConceptEligibleForChartTf(c: ConceptObject, chartTf: Timeframe): boolean {
  const chartSec = timeframeSeconds(chartTf);
  if (WEEKLY_REF_TYPES.has(c.type)) return true;
  if (DAILY_REF_TYPES.has(c.type)) return chartSec <= 86_400;
  if (INTRADAY_ONLY_TYPES.has(c.type)) return chartSec <= 3_600;
  return tfDurationSec(c.timeframe) >= chartSec;
}

/** Vertical overlap ratio of two price intervals [a.low, a.high] and [b.low, b.high]. */
function priceOverlapRatio(a: ConceptObject, b: ConceptObject): number {
  const inter = Math.min(a.high, b.high) - Math.max(a.low, b.low);
  if (inter <= 0) return 0;
  const minSpan = Math.max(1e-6, Math.min(a.high - a.low, b.high - b.low));
  return inter / minSpan;
}

interface HitTarget {
  concept: ConceptObject;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  priority: number;
}

export class ConceptOverlayPrimitive implements ISeriesPrimitive<Time> {
  private param: SeriesAttachedParameter<Time> | null = null;
  private hitTargets: HitTarget[] = [];
  private rafId: number | null = null;
  concepts: ConceptObject[] = [];
  reactions: ReactionEvent[] = [];
  replayTime = 0;
  chartTimeframe: Timeframe = "1m";
  enabled = false;
  density: DensityMode = "normal";
  cleanMode: CleanViewMode = "clean";
  showReactionNotes = true;
  selectedConceptId: string | null = null;
  smtFeedbackProfile: SmtFeedbackProfile | null = null;
  suppressedConceptIds: Set<string> = new Set();
  autoVisibleConceptIds: Set<string> = new Set();

  constructor(private opts: ConceptPrimitiveOptions) {}

  attached(param: SeriesAttachedParameter<Time>) {
    this.param = param;
  }
  detached() {
    if (this.rafId !== null && typeof cancelAnimationFrame === "function") {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.param = null;
    this.hitTargets = [];
  }

  private scheduleUpdate() {
    if (!this.param) return;
    if (typeof requestAnimationFrame !== "function") {
      this.param.requestUpdate();
      return;
    }
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      this.param?.requestUpdate();
    });
  }

  set(
    state: Partial<
      Pick<
        ConceptOverlayPrimitive,
        | "concepts"
        | "reactions"
        | "replayTime"
        | "chartTimeframe"
        | "enabled"
        | "density"
        | "cleanMode"
        | "showReactionNotes"
        | "selectedConceptId"
        | "smtFeedbackProfile"
        | "suppressedConceptIds"
        | "autoVisibleConceptIds"
      >
    >,
  ) {
    Object.assign(this, state);
    this.scheduleUpdate();
  }

  repaint() {
    this.scheduleUpdate();
  }

  /** Hit-test media coordinates (x, y) against rendered concept pills & boxes (highest priority first). */
  hitTestConcept(x: number, y: number): ConceptObject | null {
    if (!this.enabled || this.hitTargets.length === 0) return null;
    let best: HitTarget | null = null;
    for (const t of this.hitTargets) {
      if (x >= t.x1 && x <= t.x2 && y >= t.y1 && y <= t.y2) {
        if (!best || t.priority > best.priority) best = t;
      }
    }
    return best ? best.concept : null;
  }

  private view: IPrimitivePaneView = {
    zOrder: (): PrimitivePaneViewZOrder => "normal",
    renderer: (): IPrimitivePaneRenderer => ({
      draw: (target) => {
        this.hitTargets = [];
        if (!this.enabled || (this.concepts.length === 0 && this.reactions.length === 0)) return;
        const proj = this.opts.getProjector();
        if (!proj) return;

        (target as unknown as MediaTarget).useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          const w = mediaSize.width;
          const h = mediaSize.height;
          if (w <= 0 || h <= 0) return;

          const dark = this.opts.isDark();
          const pal = getPalette(dark);
          const effectiveDensity: DensityMode =
            this.cleanMode === "show_all" ? "full" : this.density;
          const preset = DEFAULT_CONCEPT_ENGINE_CONFIG.density[effectiveDensity];
          const isNarrow = w < 520;
          const rightEdgeX = w - 6;
          const replayX = proj.toX(this.replayTime);
          const boxRightLimit =
            replayX !== null ? Math.min(rightEdgeX, replayX + preset.boxRightExtensionPx) : rightEdgeX;

          const maxBoxes =
            this.cleanMode === "show_all"
              ? 60
              : isNarrow
                ? preset.maxBoxesMobile
                : preset.maxBoxesDesktop;
          const maxLines =
            this.cleanMode === "show_all"
              ? 60
              : isNarrow
                ? preset.maxLinesMobile
                : preset.maxLinesDesktop;
          const maxLabels =
            this.cleanMode === "show_all"
              ? 40
              : isNarrow
                ? preset.maxLabelsMobile
                : preset.maxLabelsDesktop;
          const maxNotes =
            this.cleanMode === "clean"
              ? isNarrow
                ? 1
                : 2
              : isNarrow
                ? Math.min(2, preset.maxReactionNotesMobile)
                : preset.maxReactionNotesDesktop;

          const eligibleConcepts = this.concepts.filter((c) =>
            isConceptEligibleForChartTf(c, this.chartTimeframe),
          );
          const eligibleById = new Map<string, ConceptObject>();
          for (const c of eligibleConcepts) eligibleById.set(c.id, c);

          /* ------------------------------------------------------------ */
          /*  Pass 1: Index Futures Session Clocks (intraday <= 1h only)  */
          /* ------------------------------------------------------------ */
          const sessionTopLabels: Array<{ x: number; text: string; concept: ConceptObject }> = [];
          for (const c of eligibleConcepts) {
            if (!SESSION_BAND_TYPES.has(c.type)) continue;
            const x1Raw = proj.toX(c.startTime);
            const x2Raw = proj.toX(c.endTime ?? this.replayTime);
            if (x1Raw === null && x2Raw === null) continue;

            if (c.type === "ny_open_930") {
              const x = x1Raw;
              if (x === null || x < 0 || x > w) continue;
              ctx.save();
              ctx.beginPath();
              ctx.strokeStyle = pal.goldStroke;
              ctx.globalAlpha = 0.45;
              ctx.lineWidth = 1;
              ctx.setLineDash([3, 4]);
              ctx.moveTo(x, 26);
              ctx.lineTo(x, h);
              ctx.stroke();
              ctx.setLineDash([]);
              ctx.restore();
              sessionTopLabels.push({ x, text: c.label, concept: c });
              continue;
            }

            const sx1 = Math.max(0, x1Raw ?? 0);
            const sx2 = Math.min(w, x2Raw ?? rightEdgeX);
            if (sx2 < 0 || sx1 > w || sx2 - sx1 < 2) continue;

            ctx.save();
            if (c.type === "settle_window") {
              ctx.fillStyle = pal.settleBand;
              ctx.fillRect(sx1, 26, sx2 - sx1, h - 26);
              if (sx2 - sx1 >= 18) sessionTopLabels.push({ x: sx1 + 2, text: "Settle", concept: c });
            } else if (c.type === "opening_range") {
              ctx.fillStyle = pal.sessionBand;
              ctx.fillRect(sx1, 26, sx2 - sx1, h - 26);
              const yHi = proj.toY(c.high);
              const yLo = proj.toY(c.low);
              ctx.strokeStyle = pal.sessionLine;
              ctx.lineWidth = 0.8;
              ctx.setLineDash([2, 3]);
              if (yHi !== null && yHi >= 0 && yHi <= h) {
                ctx.beginPath();
                ctx.moveTo(sx1, yHi);
                ctx.lineTo(sx2, yHi);
                ctx.stroke();
              }
              if (yLo !== null && yLo >= 0 && yLo <= h) {
                ctx.beginPath();
                ctx.moveTo(sx1, yLo);
                ctx.lineTo(sx2, yLo);
                ctx.stroke();
              }
              ctx.setLineDash([]);
              if (sx2 - sx1 >= 44) sessionTopLabels.push({ x: (sx1 + sx2) / 2, text: "NY OR", concept: c });
            } else if (c.type === "session_lunch") {
              ctx.fillStyle = pal.lunchBand;
              ctx.fillRect(sx1, 26, sx2 - sx1, h - 26);
              if (sx2 - sx1 >= 38) sessionTopLabels.push({ x: sx1 + 4, text: "Lunch", concept: c });
            } else {
              ctx.beginPath();
              ctx.strokeStyle = pal.sessionLine;
              ctx.lineWidth = 0.75;
              ctx.setLineDash([2, 4]);
              ctx.moveTo(sx1, 26);
              ctx.lineTo(sx1, h);
              ctx.stroke();
              ctx.setLineDash([]);
              if (sx2 - sx1 >= 48) {
                sessionTopLabels.push({ x: sx1 + 4, text: c.label, concept: c });
              }
            }
            ctx.restore();
          }

          // Render subtle session captions at top of vertical band (clear of OHLC/BUY-SELL legend and bottom Replay bar)
          if (sessionTopLabels.length > 0) {
            ctx.save();
            ctx.font = "500 9.5px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
            ctx.textBaseline = "middle";
            let lastX = -999;
            sessionTopLabels.sort((a, b) => a.x - b.x);
            for (const sl of sessionTopLabels) {
              const tw = ctx.measureText(sl.text).width + 8;
              const px = Math.max(4, Math.min(w - tw - 4, sl.x));
              if (px < lastX + 6) continue;
              lastX = px + tw;
              const py = px < 245 ? 84 : 34;
              ctx.fillStyle = pal.pillBg;
              drawRoundedRect(ctx, px, py - 7, tw, 14, 3);
              ctx.fill();
              ctx.fillStyle = sl.concept.type === "ny_open_930" ? pal.goldText : pal.sessionText;
              ctx.fillText(sl.text, px + 4, py + 0.5);
              this.hitTargets.push({
                concept: sl.concept,
                x1: px,
                y1: py - 8,
                x2: px + tw,
                y2: py + 8,
                priority: sl.concept.priority + 10,
              });
            }
            ctx.restore();
          }

          /* ------------------------------------------------------------ */
          /*  Pass 2: Prioritize & Cap Boxes and Lines from Density Config*/
          /* ------------------------------------------------------------ */
          const pendingLabels: Array<{
            x: number;
            y: number;
            text: string;
            color: string;
            priority: number;
            faded: boolean;
            alignRight: boolean;
            concept: ConceptObject;
          }> = [];

          const visibleBoxes: ConceptObject[] = [];
          const visibleLines: ConceptObject[] = [];
          const prioritized = [...eligibleConcepts].sort(
            (a, b) => b.priority - a.priority || b.startTime - a.startTime,
          );

          for (const c of prioritized) {
            if (c.type === "dealing_range" || SESSION_BAND_TYPES.has(c.type)) continue;
            if (this.suppressedConceptIds.has(c.id)) continue;
            const yHigh = proj.toY(c.high);
            const yLow = proj.toY(c.low);
            if (yHigh === null || yLow === null) continue;
            const topY = Math.min(yHigh, yLow);
            const botY = Math.max(yHigh, yLow);
            if (botY < 0 || topY > h) continue;

            if (BOX_TYPES.has(c.type)) {
              const isAnchorBox =
                c.type === "rth_org_gap" || c.type === "fpfvg" || c.type === "suspension_block";
              if (!isAnchorBox && botY - topY > h * preset.maxBoxViewportHeightRatio) continue;
              // Deduplicate stacked same-direction block boxes (e.g. 1M Mit stacked directly inside 15M Breaker)
              if (
                !isAnchorBox &&
                c.category === "blocks" &&
                visibleBoxes.some(
                  (v) =>
                    v.category === "blocks" &&
                    v.direction === c.direction &&
                    priceOverlapRatio(v, c) > 0.65,
                )
              ) {
                continue;
              }
              if (visibleBoxes.length < maxBoxes || isAnchorBox) visibleBoxes.push(c);
            } else if (LINE_TYPES.has(c.type)) {
              if (visibleLines.length < maxLines) visibleLines.push(c);
            }
          }

          const toDraw = [...visibleBoxes, ...visibleLines].sort((a, b) => a.priority - b.priority);
          const drawnConceptIds = new Set<string>(this.autoVisibleConceptIds);

          for (const c of toDraw) {
            const yHigh = proj.toY(c.high)!;
            const yLow = proj.toY(c.low)!;
            const topY = Math.min(yHigh, yLow);
            const botY = Math.max(yHigh, yLow);

            const x1Raw = proj.toX(c.startTime);
            const x2Raw = proj.toX(c.endTime ?? this.replayTime);
            if (x1Raw === null && x2Raw === null) continue;

            const x1 = Math.max(0, x1Raw ?? 0);
            const isBox = BOX_TYPES.has(c.type);
            const x2 = isBox
              ? Math.min(rightEdgeX, c.endTime === null ? boxRightLimit : (x2Raw ?? boxRightLimit))
              : Math.min(rightEdgeX, c.endTime === null ? rightEdgeX : (x2Raw ?? rightEdgeX));
            if (x2 < 0 || x1 > w || x2 - x1 < 2) continue;

            drawnConceptIds.add(c.id);

            const isSelected = this.selectedConceptId === c.id;
            const isUnqual = c.qualified === false;
            const isSwept = c.status === "swept" || c.status === "mitigated" || c.status === "inverted";
            const faded = isUnqual || isSwept;

            const isGold = c.type === "fpfvg" || c.type === "rth_org_gap" || c.type === "breaker_block";
            const isSuspension = c.type === "suspension_block";
            const isCyan = c.type === "volume_imbalance" || c.type === "liquidity_void";

            const stroke = isSuspension
              ? pal.violetStroke
              : isGold
                ? pal.goldStroke
                : isCyan
                  ? pal.cyanStroke
                  : c.direction === "bullish"
                    ? pal.bullStroke
                    : c.direction === "bearish"
                      ? pal.bearStroke
                      : pal.neutralStroke;
            const fill = isSuspension
              ? pal.violetFill
              : isGold
                ? pal.goldFill
                : isCyan
                  ? pal.cyanFill
                  : c.direction === "bullish"
                    ? pal.bullFill
                    : pal.bearFill;
            const textColor = isSuspension
              ? pal.violetText
              : isGold
                ? pal.goldText
                : isCyan
                  ? pal.cyanText
                  : c.direction === "bullish"
                    ? pal.bullText
                    : c.direction === "bearish"
                      ? pal.bearText
                      : pal.neutralText;

            const tfStyle = DEFAULT_CONCEPT_ENGINE_CONFIG.importance.tfVisualScale[c.timeframe] ?? {
              strokeWidth: 0.9,
              strokeAlpha: 0.6,
              fillAlpha: 0.04,
            };

            ctx.save();
            const baseAlpha = isSelected
              ? 1
              : faded
                ? isUnqual
                  ? 0.3
                  : 0.38
                : tfStyle.strokeAlpha;
            ctx.globalAlpha = baseAlpha;

            if (isBox) {
              const boxH = Math.max(2, botY - topY);
              if (boxH <= h * preset.maxBoxFillViewportHeightRatio) {
                ctx.save();
                ctx.globalAlpha = isSelected
                  ? Math.min(1, tfStyle.fillAlpha * 16)
                  : faded
                    ? 0.25
                    : Math.min(1, tfStyle.fillAlpha * 14);
                ctx.fillStyle = fill;
                ctx.fillRect(x1, topY, x2 - x1, boxH);
                ctx.restore();
              }

              ctx.strokeStyle = stroke;
              ctx.lineWidth = isSelected
                ? 1.8
                : isSuspension || c.type === "fpfvg" || c.type === "rth_org_gap" || c.type === "breaker_block"
                  ? Math.max(1.15, tfStyle.strokeWidth)
                  : tfStyle.strokeWidth;
              if (isUnqual || c.type === "ifvg" || c.type === "liquidity_void") ctx.setLineDash([4, 3]);
              ctx.strokeRect(x1, topY, x2 - x1, boxH);
              ctx.setLineDash([]);

              // Daily Suspension Block: draw connected upper & lower void pockets + vertical bridge ticks
              if (isSuspension && c.suspensionVoids) {
                const { upper, lower } = c.suspensionVoids;
                const uTop = proj.toY(upper.high);
                const uBot = proj.toY(upper.low);
                const lTop = proj.toY(lower.high);
                const lBot = proj.toY(lower.low);
                const bridgeX = Math.min(x1 + 10, (x1 + x2) / 2);

                ctx.save();
                ctx.fillStyle = pal.cyanFill;
                ctx.strokeStyle = pal.violetStroke;
                ctx.lineWidth = 0.9;
                ctx.setLineDash([2, 2]);
                if (uTop !== null && uBot !== null) {
                  const uh = Math.max(2, Math.abs(uBot - uTop));
                  const uy = Math.min(uTop, uBot);
                  ctx.fillRect(x1, uy, Math.min(36, x2 - x1), uh);
                  ctx.strokeRect(x1, uy, Math.min(36, x2 - x1), uh);
                  ctx.beginPath();
                  ctx.moveTo(bridgeX, topY);
                  ctx.lineTo(bridgeX, uy + uh);
                  ctx.stroke();
                }
                if (lTop !== null && lBot !== null) {
                  const lh = Math.max(2, Math.abs(lBot - lTop));
                  const ly = Math.min(lTop, lBot);
                  ctx.fillRect(x1, ly, Math.min(36, x2 - x1), lh);
                  ctx.strokeRect(x1, ly, Math.min(36, x2 - x1), lh);
                  ctx.beginPath();
                  ctx.moveTo(bridgeX, botY);
                  ctx.lineTo(bridgeX, ly);
                  ctx.stroke();
                }
                ctx.setLineDash([]);
                ctx.restore();
              }

              // RTH ORG Gap: draw exact fib levels 0, 0.25, 0.5 (CE), 0.75, 1
              if (c.type === "rth_org_gap" && c.high > c.low) {
                const span = c.high - c.low;
                const fibs = DEFAULT_CONCEPT_ENGINE_CONFIG.importance.rthOrgFibLevels;
                ctx.save();
                ctx.font = "500 9px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
                ctx.textBaseline = "middle";
                for (const ratio of fibs) {
                  const price = c.low + span * ratio;
                  const fy = proj.toY(price);
                  if (fy === null || fy < 0 || fy > h) continue;
                  const isMid = Math.abs(ratio - 0.5) < 1e-6;
                  const isEdge = ratio === 0 || ratio === 1;
                  if (!isEdge) {
                    ctx.beginPath();
                    ctx.strokeStyle = stroke;
                    ctx.lineWidth = isMid ? 0.95 : 0.65;
                    ctx.setLineDash(isMid ? [3, 3] : [2, 4]);
                    ctx.moveTo(x1, fy);
                    ctx.lineTo(x2, fy);
                    ctx.stroke();
                    ctx.setLineDash([]);
                  }
                  if (boxH >= 32 && x2 - x1 >= 44) {
                    const fibText = isMid ? "0.5 CE" : String(ratio);
                    const tw = ctx.measureText(fibText).width;
                    ctx.fillStyle = textColor;
                    ctx.fillText(fibText, Math.max(x1 + 3, x2 - tw - 4), fy - (ratio === 1 ? -6 : ratio === 0 ? 6 : 0));
                  }
                }
                ctx.restore();
              } else if (c.midpoint !== undefined && boxH >= 10) {
                // Dotted CE / Mean Threshold midpoint line
                const yMid = proj.toY(c.midpoint);
                if (yMid !== null && yMid >= 0 && yMid <= h) {
                  ctx.beginPath();
                  ctx.strokeStyle = stroke;
                  ctx.lineWidth = 0.75;
                  ctx.setLineDash([2.5, 3.5]);
                  ctx.moveTo(x1, yMid);
                  ctx.lineTo(x2, yMid);
                  ctx.stroke();
                  ctx.setLineDash([]);
                }
              }

              this.hitTargets.push({
                concept: c,
                x1,
                y1: topY,
                x2,
                y2: botY,
                priority: c.priority,
              });

              const htfLabelBoost =
                c.timeframe === "1W" || c.timeframe === "1D" || c.timeframe === "4h" || c.timeframe === "1h" || c.type === "rth_org_gap" || c.type === "fpfvg"
                  ? 6
                  : 0;
              pendingLabels.push({
                x: Math.min(x2 - 4, rightEdgeX - 4),
                y: topY + Math.min(boxH / 2, 11),
                text: c.label,
                color: textColor,
                priority: c.priority + htfLabelBoost,
                faded,
                alignRight: true,
                concept: c,
              });
            } else {
              const y = yHigh;
              if (y >= 0 && y <= h) {
                ctx.beginPath();
                ctx.strokeStyle = stroke;
                ctx.lineWidth = isSelected ? 1.8 : Math.max(tfStyle.strokeWidth, c.priority >= 8 ? 1.1 : 0.75);
                if (isSwept) {
                  ctx.setLineDash([2, 3]);
                } else if (c.type === "mss" || c.type === "midnight_open" || c.type === "pdc") {
                  ctx.setLineDash([4, 3]);
                } else if (c.type === "bsl" || c.type === "ssl") {
                  ctx.setLineDash([2, 3]);
                }
                ctx.moveTo(x1, y);
                ctx.lineTo(x2, y);
                ctx.stroke();
                ctx.setLineDash([]);

                this.hitTargets.push({
                  concept: c,
                  x1,
                  y1: y - 5,
                  x2,
                  y2: y + 5,
                  priority: c.priority,
                });

                pendingLabels.push({
                  x: c.type === "mss" ? Math.min(x2 - 2, rightEdgeX - 4) : rightEdgeX - 4,
                  y,
                  text: c.label,
                  color: textColor,
                  priority: c.priority,
                  faded,
                  alignRight: true,
                  concept: c,
                });
              }
            }

            ctx.restore();
          }

          /* ------------------------------------------------------------ */
          /*  Pass 2b: SMT Divergence Wick Slope Lines (Both Panes)       */
          /* ------------------------------------------------------------ */
          const emphasisOrder = { encouraged: 2, neutral: 1, discouraged: 0 } as const;
          const smtCandidates = eligibleConcepts
            .filter((c) => c.type === "smt_divergence" && c.anchors)
            .map((c) => ({ concept: c, rank: computeSmtDisplayRank(c, this.smtFeedbackProfile) }))
            .sort((a, b) => {
              const empDiff = emphasisOrder[b.rank.emphasis] - emphasisOrder[a.rank.emphasis];
              if (empDiff !== 0) return empDiff;
              const scoreDiff = b.rank.adjustedScore - a.rank.adjustedScore;
              if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
              return b.concept.priority - a.concept.priority || b.concept.confirmedAt - a.concept.confirmedAt;
            });
          // HARD RULE: SMT in 1m or higher timeframe stays visible always until deleted
          const smtLimit = Number.POSITIVE_INFINITY;
          let smtDrawn = 0;
          let ltfSmtPills = 0;

          for (const { concept: c, rank } of smtCandidates) {
            if (smtDrawn >= smtLimit) break;
            const a = c.anchors!;
            const x1 = proj.toX(a.t1);
            const y1 = proj.toY(a.p1);
            const x2 = proj.toX(a.t2);
            const y2 = proj.toY(a.p2);
            if (x1 === null || y1 === null || x2 === null || y2 === null) continue;
            if ((x1 < -20 && x2 < -20) || (x1 > w + 20 && x2 > w + 20)) continue;
            if ((y1 < -20 && y2 < -20) || (y1 > h + 20 && y2 > h + 20)) continue;

            const style = DEFAULT_CONCEPT_ENGINE_CONFIG.smt.lineStyles[c.timeframe] ?? {
              lineWidth: 1.4,
              opacity: 0.8,
            };
            const isSelected = this.selectedConceptId === c.id;
            const isEncouraged = rank.emphasis === "encouraged";
            const isDiscouraged = rank.emphasis === "discouraged";
            const color = c.direction === "bullish" ? pal.cyanText : pal.violetText;
            const baseWidth = isEncouraged
              ? style.lineWidth + 1.1
              : isDiscouraged
                ? Math.max(0.9, style.lineWidth * 0.85)
                : style.lineWidth;
            const baseAlpha = isEncouraged
              ? Math.min(1, style.opacity + 0.16)
              : isDiscouraged
                ? Math.max(0.32, style.opacity * 0.55)
                : style.opacity;

            ctx.save();
            ctx.globalAlpha = isSelected ? 1 : baseAlpha;
            ctx.strokeStyle = color;
            ctx.lineWidth = isSelected ? baseWidth + 0.8 : baseWidth;
            ctx.beginPath();
            ctx.moveTo(x1, y1);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            // Exact wick-extreme anchor dots
            ctx.fillStyle = color;
            const dotR = baseWidth >= 2.2 ? 3.5 : baseWidth >= 2 ? 3.2 : 2.5;
            ctx.beginPath();
            ctx.arc(x1, y1, dotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x2, y2, dotR, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();

            drawnConceptIds.add(c.id);
            smtDrawn++;

            const minX = Math.min(x1, x2) - 6;
            const maxX = Math.max(x1, x2) + 6;
            const minY = Math.min(y1, y2) - 6;
            const maxY = Math.max(y1, y2) + 6;
            this.hitTargets.push({
              concept: c,
              x1: minX,
              y1: minY,
              x2: maxX,
              y2: maxY,
              priority: c.priority + (isEncouraged ? 9 : isDiscouraged ? 2 : 5),
            });

            // Offset label away from the wick extreme so it stays clear of candles.
            // In Clean mode, keep all SMT wick lines drawn, but cap 1m/5m SMT pills to the 3 most relevant
            // so historical 1m SMT pills do not crowd candles or starve HTF PD-array labels.
            const isLtfSmt = c.timeframe === "1m" || c.timeframe === "5m";
            const allowSmtPill =
              this.cleanMode !== "clean" ||
              !isLtfSmt ||
              isSelected ||
              isEncouraged ||
              ltfSmtPills < 3;
            if (allowSmtPill) {
              if (isLtfSmt) ltfSmtPills++;
              const labelOffsetY = c.direction === "bearish" ? -14 : 14;
              const smtLabel = isEncouraged ? `${c.label} · Encouraged by you` : c.label;
              pendingLabels.push({
                x: Math.min(Math.max(x2 + 6, 48), rightEdgeX - 4),
                y: y2 + labelOffsetY,
                text: smtLabel,
                color,
                priority: c.priority + (isEncouraged ? 6 : isDiscouraged ? -1 : isLtfSmt ? 0 : 4),
                faded: isDiscouraged,
                alignRight: x2 > w - 88,
                concept: c,
              });
            }
          }

          /* ------------------------------------------------------------ */
          /*  Pass 3: Collision-Avoided Concept Pill Labels               */
          /* ------------------------------------------------------------ */
          const PILL_H = 16;
          const PILL_GAP = 4;
          const placedSlots: Array<{ y: number; x1: number; x2: number }> = [];

          ctx.save();
          ctx.font = "500 10.5px 'JetBrains Mono', -apple-system, BlinkMacSystemFont, sans-serif";
          ctx.textBaseline = "middle";

          pendingLabels.sort((a, b) => b.priority - a.priority);

          const legendClearY = isNarrow ? 96 : 76;
          const hitsLegend = (cy: number, px: number) => cy < 44 || (cy < legendClearY && px < 250);
          const collides = (cy: number, px: number, px2: number) =>
            hitsLegend(cy, px) ||
            cy > h - 22 ||
            placedSlots.some(
              (s) => Math.abs(s.y - cy) < PILL_H + PILL_GAP && !(px2 < s.x1 - 4 || px > s.x2 + 4),
            );

          let drawnCount = 0;
          for (const lbl of pendingLabels) {
            if (drawnCount >= maxLabels) break;
            const tw = ctx.measureText(lbl.text).width;
            const pw = tw + 10;
            const px = lbl.alignRight ? Math.max(4, lbl.x - pw) : lbl.x;
            const px2 = px + pw;

            let targetY = Math.max(46, Math.min(h - 26, lbl.y));
            if (collides(targetY, px, px2)) {
              let found = false;
              for (let step = 1; step <= 4; step++) {
                const up = targetY - step * (PILL_H + PILL_GAP);
                const dn = targetY + step * (PILL_H + PILL_GAP);
                if (up >= 46 && !collides(up, px, px2)) {
                  targetY = up;
                  found = true;
                  break;
                }
                if (dn <= h - 26 && !collides(dn, px, px2)) {
                  targetY = dn;
                  found = true;
                  break;
                }
              }
              if (!found) continue;
            }

            placedSlots.push({ y: targetY, x1: px, x2: px2 });
            drawnCount++;

            const isSelected = this.selectedConceptId === lbl.concept.id;
            ctx.save();
            if (lbl.faded && !isSelected) ctx.globalAlpha = 0.55;
            ctx.fillStyle = pal.pillBg;
            ctx.strokeStyle = isSelected ? lbl.color : pal.pillBorder;
            ctx.lineWidth = isSelected ? 1.25 : 0.75;
            drawRoundedRect(ctx, px, targetY - PILL_H / 2, pw, PILL_H, 4);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = lbl.color;
            ctx.fillText(lbl.text, px + 5, targetY + 0.5);
            ctx.restore();

            this.hitTargets.push({
              concept: lbl.concept,
              x1: px - 2,
              y1: targetY - PILL_H / 2 - 2,
              x2: px2 + 2,
              y2: targetY + PILL_H / 2 + 2,
              priority: lbl.priority + 20,
            });
          }

          /* ------------------------------------------------------------ */
          /*  Pass 4: Chart-Anchored Reaction Notes (zero-lookahead)      */
          /* ------------------------------------------------------------ */
          if (this.showReactionNotes && this.reactions.length > 0 && maxNotes > 0) {
            // Only show reactions for concepts actually drawn on screen (and eligible on this TF)
            // so a beginner never sees a note pointing at a culled/invisible concept.
            const recentNotes = [...this.reactions]
              .filter((r) => r.time <= this.replayTime && drawnConceptIds.has(r.conceptId))
              .sort((a, b) => {
                const aConcept = eligibleById.get(a.conceptId);
                const bConcept = eligibleById.get(b.conceptId);
                if (a.kind === "smt_confirm" && b.kind === "smt_confirm" && aConcept && bConcept) {
                  const aRank = computeSmtDisplayRank(aConcept, this.smtFeedbackProfile);
                  const bRank = computeSmtDisplayRank(bConcept, this.smtFeedbackProfile);
                  const empDiff = emphasisOrder[bRank.emphasis] - emphasisOrder[aRank.emphasis];
                  if (empDiff !== 0) return empDiff;
                  const scoreDiff = bRank.adjustedScore - aRank.adjustedScore;
                  if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
                }
                const aPri = aConcept?.priority ?? 0;
                const bPri = bConcept?.priority ?? 0;
                if (aPri !== bPri) return bPri - aPri;
                return b.time - a.time;
              });

            ctx.font = "500 10.5px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
            const NOTE_H = 22;
            let notesDrawn = 0;
            let inversionNotesDrawn = 0;
            const noteAnchors: Array<{ x: number; y: number }> = [];

            for (const r of recentNotes) {
              if (notesDrawn >= maxNotes) break;
              if (r.kind === "inversion" && inversionNotesDrawn >= 1) continue;

              const rx = proj.toX(r.time);
              const ry = proj.toY(r.price);
              if (rx === null || ry === null || rx < 8 || rx > w - 8 || ry < 28 || ry > h - 24) {
                continue;
              }
              if (noteAnchors.some((a) => Math.hypot(a.x - rx, a.y - ry) < 28)) continue;

              const maxChars = isNarrow ? 34 : 56;
              const text = r.headline.length > maxChars ? `${r.headline.slice(0, maxChars - 1)}…` : r.headline;
              const tw = ctx.measureText(text).width;
              const pw = tw + 20;

              const preferRight = rx + 20 + pw < rightEdgeX;
              const px = preferRight ? Math.min(rightEdgeX - pw, rx + 20) : Math.max(6, rx - 20 - pw);
              const px2 = px + pw;

              const minNoteY = isNarrow ? 104 : 48;
              let noteY = Math.max(minNoteY, Math.min(h - 34, ry - 28));
              const offsets = [-28, 28, -52, 52, -76, 76, -100, 100];
              let placed = false;
              for (const off of offsets) {
                const cand = Math.max(minNoteY, Math.min(h - 34, ry + off));
                if (!collides(cand, px, px2)) {
                  noteY = cand;
                  placed = true;
                  break;
                }
              }
              if (!placed) continue;

              placedSlots.push({ y: noteY, x1: px, x2: px2 });
              noteAnchors.push({ x: rx, y: ry });
              notesDrawn++;
              if (r.kind === "inversion") inversionNotesDrawn++;

              const accent =
                r.kind === "sweep_reject" || r.kind === "ce_respect" || r.kind === "mt_respect"
                  ? pal.goldText
                  : r.kind === "inversion" || r.kind === "invalidation"
                    ? pal.bearText
                    : pal.bullText;

              ctx.save();
              ctx.beginPath();
              ctx.strokeStyle = pal.noteBorder;
              ctx.lineWidth = 0.9;
              ctx.moveTo(rx, ry);
              ctx.lineTo(preferRight ? px : px2, noteY);
              ctx.stroke();

              ctx.beginPath();
              ctx.fillStyle = accent;
              ctx.arc(rx, ry, 3.2, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = pal.noteBg;
              ctx.strokeStyle = pal.noteBorder;
              ctx.lineWidth = 0.85;
              drawRoundedRect(ctx, px, noteY - NOTE_H / 2, pw, NOTE_H, 6);
              ctx.fill();
              ctx.stroke();

              ctx.beginPath();
              ctx.fillStyle = accent;
              ctx.arc(px + 8, noteY, 2.5, 0, Math.PI * 2);
              ctx.fill();

              ctx.fillStyle = pal.noteText;
              ctx.fillText(text, px + 15, noteY + 0.5);
              ctx.restore();

              const linkedConcept = eligibleById.get(r.conceptId);
              if (linkedConcept) {
                this.hitTargets.push({
                  concept: linkedConcept,
                  x1: px - 2,
                  y1: noteY - NOTE_H / 2 - 2,
                  x2: px2 + 2,
                  y2: noteY + NOTE_H / 2 + 2,
                  priority: linkedConcept.priority + 30,
                });
              }
            }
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
