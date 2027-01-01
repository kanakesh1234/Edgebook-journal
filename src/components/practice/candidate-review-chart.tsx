"use client";

import React, { useEffect, useRef } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { MARKET_STATES, type MarketStateId } from "@/components/practice/learn-icons";

export interface ReviewCandle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ReviewCandidate {
  id: string;
  rank: number;
  concept: MarketStateId;
  symbol: string;
  timeframe: string;
  direction: "bullish" | "bearish" | "neutral";
  outcome?: "continued" | "failed";
  score: number;
  startTime: number;
  endTime: number;
  dateLabel: string;
  ruleValues: Record<string, string | number>;
  marks: Record<string, number | string | undefined>;
  candles: ReviewCandle[];
}

interface CandidateReviewChartProps {
  candidate: ReviewCandidate;
  theme: "dark" | "light";
  showMarks: boolean;
}

function pricePrecision(symbol: string, samplePrice: number): { precision: number; minMove: number } {
  if (symbol.includes("JPY")) return { precision: 3, minMove: 0.001 };
  if (samplePrice < 10) return { precision: 5, minMove: 0.00001 };
  if (samplePrice < 100) return { precision: 3, minMove: 0.001 };
  return { precision: 2, minMove: 0.01 };
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  bg: string,
  fg: string,
  align: "left" | "center" | "right" = "left",
  canvasWidth = 800,
) {
  ctx.save();
  ctx.font = "600 11px -apple-system, BlinkMacSystemFont, 'Inter', sans-serif";
  const padX = 7;
  const h = 20;
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2;
  let rx = x;
  if (align === "center") rx = x - w / 2;
  if (align === "right") rx = x - w;
  rx = Math.max(6, Math.min(canvasWidth - w - 6, rx));
  const ry = Math.max(6, y - h / 2);

  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(rx, ry, w, h, 5);
  ctx.fill();

  ctx.fillStyle = fg;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(text, rx + padX, ry + h / 2 + 0.5);
  ctx.restore();
}

export function CandidateReviewChart({
  candidate,
  theme,
  showMarks,
}: CandidateReviewChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const overlayRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    const overlay = overlayRef.current;
    if (!container || !overlay) return;

    const isDark = theme === "dark";
    const bg = isDark ? "#0d0f13" : "#ffffff";
    const textCol = isDark ? "#a1a8b8" : "#4b5563";
    const gridCol = isDark ? "rgba(255,255,255,0.045)" : "rgba(15,23,42,0.055)";
    const borderCol = isDark ? "rgba(255,255,255,0.09)" : "rgba(15,23,42,0.1)";

    const samplePrice = candidate.candles[0]?.close ?? 100;
    const { precision, minMove } = pricePrecision(candidate.symbol, samplePrice);

    const chart: IChartApi = createChart(container, {
      width: container.clientWidth,
      height: container.clientHeight,
      layout: {
        background: { type: ColorType.Solid, color: bg },
        textColor: textCol,
        fontFamily: "-apple-system, BlinkMacSystemFont, 'Inter', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: gridCol },
        horzLines: { color: gridCol },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: { color: isDark ? "rgba(216,179,106,0.35)" : "rgba(180,130,40,0.35)" },
        horzLine: { color: isDark ? "rgba(216,179,106,0.35)" : "rgba(180,130,40,0.35)" },
      },
      rightPriceScale: {
        borderColor: borderCol,
        scaleMargins: { top: 0.12, bottom: 0.12 },
      },
      timeScale: {
        borderColor: borderCol,
        timeVisible: candidate.timeframe !== "1d",
        secondsVisible: false,
        rightOffset: 4,
        barSpacing: 9,
        minBarSpacing: 4,
      },
      handleScroll: { mouseWheel: true, pressedMouseMove: true },
      handleScale: { mouseWheel: true, pinch: true, axisPressedMouseMove: true },
    });

    const series: ISeriesApi<"Candlestick"> = chart.addSeries(CandlestickSeries, {
      upColor: "#2ea06a",
      downColor: "#d9535f",
      borderUpColor: "#2ea06a",
      borderDownColor: "#d9535f",
      wickUpColor: "#2ea06a",
      wickDownColor: "#d9535f",
      priceFormat: { type: "price", precision, minMove },
    });

    const sortedCandles = [...candidate.candles]
      .sort((a, b) => a.time - b.time)
      .filter((c, idx, arr) => idx === 0 || c.time > arr[idx - 1].time);

    series.setData(
      sortedCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );

    chart.timeScale().fitContent();

    const findNearestCandleTime = (sec: number): number | null => {
      if (!Number.isFinite(sec) || sortedCandles.length === 0) return null;
      let best = sortedCandles[0].time;
      let bestDist = Math.abs(best - sec);
      for (const c of sortedCandles) {
        const d = Math.abs(c.time - sec);
        if (d < bestDist) {
          bestDist = d;
          best = c.time;
        }
      }
      return best;
    };

    const timeToX = (sec: unknown): number | null => {
      if (typeof sec !== "number" || !Number.isFinite(sec)) return null;
      const snapped = findNearestCandleTime(sec);
      if (snapped === null) return null;
      const coord = chart.timeScale().timeToCoordinate(snapped as Time);
      return coord === null ? null : Number(coord);
    };

    const priceToY = (p: unknown): number | null => {
      if (typeof p !== "number" || !Number.isFinite(p)) return null;
      const coord = series.priceToCoordinate(p);
      return coord === null ? null : Number(coord);
    };

    const drawOverlay = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      const dpr = window.devicePixelRatio || 1;
      overlay.width = Math.max(1, Math.floor(w * dpr));
      overlay.height = Math.max(1, Math.floor(h * dpr));
      overlay.style.width = `${w}px`;
      overlay.style.height = `${h}px`;

      const ctx = overlay.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      if (!showMarks) return;

      // Clip to chart plotting area (exclude right price axis ~68px and bottom time axis ~26px)
      const plotW = Math.max(100, w - 70);
      const plotH = Math.max(100, h - 28);
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, plotW, plotH);
      ctx.clip();

      const m = candidate.marks || {};
      const blue = MARKET_STATES.consolidation.color;
      const green = MARKET_STATES.expansion.color;
      const gold = MARKET_STATES.retracement.color;
      const red = MARKET_STATES.reversal.color;

      const drawRangeBox = (label: string) => {
        const x1 = timeToX(m.rangeStartSec);
        const x2 = timeToX(m.rangeEndSec);
        const yHi = priceToY(m.rangeHigh);
        const yLo = priceToY(m.rangeLow);
        if (x1 === null || x2 === null || yHi === null || yLo === null) return;

        const left = Math.min(x1, x2) - 4;
        const right = Math.max(x1, x2) + 4;
        const top = Math.min(yHi, yLo);
        const bottom = Math.max(yHi, yLo);

        ctx.fillStyle = isDark ? "rgba(110, 168, 254, 0.10)" : "rgba(59, 130, 246, 0.09)";
        ctx.fillRect(left, top, right - left, bottom - top);

        ctx.strokeStyle = blue;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(right, top);
        ctx.moveTo(left, bottom);
        ctx.lineTo(right, bottom);
        ctx.stroke();

        // Subtle side rails
        ctx.strokeStyle = isDark ? "rgba(110,168,254,0.35)" : "rgba(59,130,246,0.35)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(left, top);
        ctx.lineTo(left, bottom);
        ctx.moveTo(right, top);
        ctx.lineTo(right, bottom);
        ctx.stroke();

        const yEq = priceToY(m.equilibrium);
        if (yEq !== null) {
          ctx.strokeStyle = isDark ? "rgba(110,168,254,0.75)" : "rgba(37,99,235,0.7)";
          ctx.lineWidth = 1.25;
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(left, yEq);
          ctx.lineTo(right, yEq);
          ctx.stroke();
          ctx.setLineDash([]);
          drawPill(ctx, right + 6, yEq, "EQ", isDark ? "#1a2842" : "#dbeafe", isDark ? "#93c5fd" : "#1d4ed8", "left", plotW);
        }

        drawPill(ctx, left + 4, Math.max(14, top - 12), label, isDark ? "#17233a" : "#dbeafe", isDark ? "#93c5fd" : "#1e40af", "left", plotW);
      };

      if (candidate.concept === "consolidation") {
        drawRangeBox("CONSOLIDATION");
      }

      if (candidate.concept === "expansion") {
        drawRangeBox("RANGE");

        // Optional OB highlight
        const xOb = timeToX(m.obSec);
        const yObHi = priceToY(m.obHigh);
        const yObLo = priceToY(m.obLow);
        if (xOb !== null && yObHi !== null && yObLo !== null) {
          const top = Math.min(yObHi, yObLo);
          const bottom = Math.max(yObHi, yObLo);
          ctx.fillStyle = "rgba(216, 179, 106, 0.16)";
          ctx.fillRect(xOb - 5, top, 24, Math.max(4, bottom - top));
          ctx.strokeStyle = gold;
          ctx.lineWidth = 1;
          ctx.strokeRect(xOb - 5, top, 24, Math.max(4, bottom - top));
        }

        const xBreak = timeToX(m.breakSec);
        const xPeak = timeToX(m.expPeakSec);
        const yPeak = priceToY(m.expPeakPrice);
        if (xBreak !== null) {
          ctx.strokeStyle = "rgba(73, 182, 117, 0.55)";
          ctx.lineWidth = 1.25;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(xBreak, 12);
          ctx.lineTo(xBreak, plotH - 8);
          ctx.stroke();
          ctx.setLineDash([]);
          drawPill(ctx, xBreak, 18, "BREAK", isDark ? "#133222" : "#dcfce7", isDark ? "#6ee7a0" : "#15803d", "center", plotW);
        }
        if (xPeak !== null && yPeak !== null) {
          ctx.fillStyle = green;
          ctx.beginPath();
          ctx.arc(xPeak, yPeak, 4.5, 0, Math.PI * 2);
          ctx.fill();
          const labelY = candidate.direction === "bullish" ? Math.max(18, yPeak - 16) : Math.min(plotH - 16, yPeak + 16);
          drawPill(ctx, xPeak, labelY, "EXPANSION PEAK", isDark ? "#133222" : "#dcfce7", isDark ? "#6ee7a0" : "#15803d", "center", plotW);
        }
      }

      if (candidate.concept === "retracement") {
        drawRangeBox("RANGE");

        const xBreak = timeToX(m.breakSec);
        const xPeak = timeToX(m.expPeakSec);
        const yPeak = priceToY(m.expPeakPrice);
        const xRet = timeToX(m.retSec);
        const yRet = priceToY(m.retLevelPrice);
        const yOrigin = priceToY(m.moveOriginPrice);
        const xOutcome = timeToX(m.outcomeSec);

        // Origin invalidation dashed line
        if (xBreak !== null && yOrigin !== null) {
          const endX = xOutcome !== null ? xOutcome + 20 : plotW - 10;
          ctx.strokeStyle = isDark ? "rgba(224,108,117,0.55)" : "rgba(220,38,38,0.45)";
          ctx.lineWidth = 1.2;
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(xBreak - 10, yOrigin);
          ctx.lineTo(endX, yOrigin);
          ctx.stroke();
          ctx.setLineDash([]);
          drawPill(ctx, xBreak - 10, yOrigin - 12, "ORIGIN", isDark ? "#3a1a1f" : "#fee2e2", isDark ? "#fda4af" : "#b91c1c", "left", plotW);
        }

        // FVG zone shaded in gold
        const yFvgHi = priceToY(m.fvgHigh);
        const yFvgLo = priceToY(m.fvgLow);
        if (xBreak !== null && yFvgHi !== null && yFvgLo !== null) {
          const left = xBreak;
          const right = xRet !== null ? Math.max(xRet + 18, left + 40) : left + 120;
          const top = Math.min(yFvgHi, yFvgLo);
          const bottom = Math.max(yFvgHi, yFvgLo);
          ctx.fillStyle = isDark ? "rgba(216,179,106,0.16)" : "rgba(217,119,6,0.13)";
          ctx.fillRect(left, top, right - left, Math.max(4, bottom - top));
          ctx.strokeStyle = "rgba(216,179,106,0.55)";
          ctx.lineWidth = 1;
          ctx.strokeRect(left, top, right - left, Math.max(4, bottom - top));
        }

        // Target retracement line
        if (xPeak !== null && xRet !== null && yRet !== null) {
          ctx.strokeStyle = gold;
          ctx.lineWidth = 1.6;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(xPeak - 6, yRet);
          ctx.lineTo(xRet + 16, yRet);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = gold;
          ctx.beginPath();
          ctx.arc(xRet, yRet, 4.5, 0, Math.PI * 2);
          ctx.fill();

          const retLabel = typeof m.retLevelType === "string" ? `RETRACE → ${m.retLevelType}` : "RETRACEMENT";
          drawPill(ctx, xRet + 10, yRet - 14, retLabel, isDark ? "#382c12" : "#fef3c7", isDark ? "#f3d08a" : "#92400e", "left", plotW);
        }

        if (xPeak !== null && yPeak !== null) {
          ctx.fillStyle = green;
          ctx.beginPath();
          ctx.arc(xPeak, yPeak, 4, 0, Math.PI * 2);
          ctx.fill();
        }

        if (xOutcome !== null) {
          const isFailed = candidate.outcome === "failed";
          const col = isFailed ? red : green;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.3;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(xOutcome, 14);
          ctx.lineTo(xOutcome, plotH - 10);
          ctx.stroke();
          ctx.setLineDash([]);
          drawPill(
            ctx,
            xOutcome,
            20,
            isFailed ? "FAILED SETUP" : "CONTINUED",
            isFailed ? (isDark ? "#3b171b" : "#fee2e2") : (isDark ? "#133222" : "#dcfce7"),
            isFailed ? (isDark ? "#fda4af" : "#b91c1c") : (isDark ? "#6ee7a0" : "#15803d"),
            "center",
            plotW,
          );
        }
      }

      if (candidate.concept === "reversal") {
        const xOld = timeToX(m.oldSwingSec);
        const yOld = priceToY(m.oldSwingPrice);
        const xSweep = timeToX(m.sweepSec);
        const ySweep = priceToY(m.sweepExtreme);
        const xOpp = timeToX(m.oppSwingSec);
        const yOpp = priceToY(m.oppSwingPrice);
        const xBreak = timeToX(m.breakSec);

        // Swept old swing level
        if (xOld !== null && yOld !== null && xSweep !== null) {
          ctx.strokeStyle = red;
          ctx.lineWidth = 1.7;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(xOld, yOld);
          ctx.lineTo(xSweep + 18, yOld);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = red;
          ctx.beginPath();
          ctx.arc(xOld, yOld, 3.5, 0, Math.PI * 2);
          ctx.fill();
          drawPill(
            ctx,
            xOld,
            candidate.direction === "bearish" ? Math.max(16, yOld - 16) : Math.min(plotH - 16, yOld + 16),
            candidate.direction === "bearish" ? "OLD HIGH" : "OLD LOW",
            isDark ? "#3b171b" : "#fee2e2",
            isDark ? "#fda4af" : "#b91c1c",
            "center",
            plotW,
          );
        }

        // Sweep extreme marker
        if (xSweep !== null && ySweep !== null) {
          ctx.fillStyle = red;
          ctx.beginPath();
          ctx.arc(xSweep, ySweep, 5, 0, Math.PI * 2);
          ctx.fill();
          drawPill(
            ctx,
            xSweep,
            candidate.direction === "bearish" ? Math.max(18, ySweep - 18) : Math.min(plotH - 18, ySweep + 18),
            "LIQUIDITY SWEEP",
            isDark ? "#4c151b" : "#fecaca",
            isDark ? "#fecdd3" : "#991b1b",
            "center",
            plotW,
          );
        }

        // Opposite swing break (MSS)
        if (xOpp !== null && yOpp !== null && xBreak !== null) {
          ctx.strokeStyle = gold;
          ctx.lineWidth = 1.7;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(xOpp, yOpp);
          ctx.lineTo(xBreak + 18, yOpp);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = gold;
          ctx.beginPath();
          ctx.arc(xBreak, yOpp, 4.5, 0, Math.PI * 2);
          ctx.fill();
          drawPill(
            ctx,
            xBreak + 10,
            candidate.direction === "bearish" ? Math.min(plotH - 16, yOpp + 16) : Math.max(16, yOpp - 16),
            "OPP SWING BREAK",
            isDark ? "#382c12" : "#fef3c7",
            isDark ? "#f3d08a" : "#92400e",
            "left",
            plotW,
          );
        }
      }

      ctx.restore();
    };

    let disposed = false;
    let rafId = 0;
    const timers: number[] = [];

    const scheduleDraw = (attempt = 0) => {
      if (disposed) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (disposed) return;
        const ready =
          sortedCandles.length > 0 &&
          series.priceToCoordinate(sortedCandles[0].close) !== null &&
          chart.timeScale().timeToCoordinate(sortedCandles[0].time as Time) !== null;
        drawOverlay();
        if (!ready && attempt < 20) {
          scheduleDraw(attempt + 1);
        }
      });
    };

    const onChartChange = () => scheduleDraw(0);
    chart.timeScale().subscribeVisibleLogicalRangeChange(onChartChange);
    chart.timeScale().subscribeVisibleTimeRangeChange(onChartChange);
    chart.timeScale().subscribeSizeChange(onChartChange);

    scheduleDraw(0);
    timers.push(window.setTimeout(() => scheduleDraw(0), 120));
    timers.push(window.setTimeout(() => scheduleDraw(0), 350));

    const ro = new ResizeObserver(() => {
      if (!container || disposed) return;
      chart.applyOptions({
        width: container.clientWidth,
        height: container.clientHeight,
      });
      scheduleDraw(0);
    });
    ro.observe(container);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      for (const t of timers) window.clearTimeout(t);
      ro.disconnect();
      chart.timeScale().unsubscribeVisibleLogicalRangeChange(onChartChange);
      chart.timeScale().unsubscribeVisibleTimeRangeChange(onChartChange);
      chart.timeScale().unsubscribeSizeChange(onChartChange);
      chart.remove();
    };
  }, [candidate, theme, showMarks]);

  return (
    <div className="relative h-[380px] w-full overflow-hidden rounded-xl border border-black/10 dark:border-white/10 sm:h-[430px]">
      <div ref={containerRef} className="h-full w-full" />
      <canvas
        ref={overlayRef}
        className="pointer-events-none absolute inset-0 z-20 h-full w-full"
      />
    </div>
  );
}
