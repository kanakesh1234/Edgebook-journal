"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  TickMarkType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type Time,
} from "lightweight-charts";
import { getIdea1ChartData } from "@/lib/practice/learn-candles";
import { MARKET_STATES } from "@/components/practice/learn-icons";

export type StoryBeat = 0 | 1 | 2 | 3 | 4;
export type TapOutcome = "idle" | "correct" | "wrong-consolidation" | "wrong-high" | "wrong-other";

export interface LearnTvChartHandle {
  /** Imperatively drive scroll progress (0..1) in story mode at 60fps without React re-renders */
  setScrollProgress: (p: number) => void;
  /** Reset the question chart back to its clean pre-tap state */
  resetQuestion: () => void;
}

interface LearnTvChartProps {
  mode: "story" | "question";
  onBeatChange?: (beat: StoryBeat) => void;
  onTapAnswer?: (outcome: TapOutcome) => void;
}

// Mon Sep 2, 2024 00:00 New York (UTC-4) -> 04:00 UTC
const BASE_EPOCH_SEC = Math.floor(Date.UTC(2024, 8, 2, 4, 0, 0) / 1000);
const BAR_STEP_SEC = 15 * 60; // 15m candles

const NY_TZ = "America/New_York";
const FMT_TIME = new Intl.DateTimeFormat("en-US", {
  timeZone: NY_TZ,
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
});
const FMT_DAY = new Intl.DateTimeFormat("en-US", {
  timeZone: NY_TZ,
  weekday: "short",
  hour12: false,
  hour: "2-digit",
  minute: "2-digit",
});

const BULL_COLOR = "#34c782";
const BEAR_COLOR = "#e05a65";
const GOLD_COLOR = "#e2be74";

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(t: number): number {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Target ~75-92 candles on desktop (~7-9px candle bodies with crisp gaps),
 * scaling proportionally on narrower viewports so candles never crush into hairlines.
 */
function getVisibleBarCount(paneWidth: number): number {
  if (paneWidth <= 0) return 84;
  if (paneWidth >= 1100) {
    return Math.round(clamp(paneWidth / 14.8, 74, 94));
  }
  return Math.round(clamp(paneWidth / 13.2, 34, 74));
}

/** Compute smooth, reversible camera logical range [from, to] for story scroll progress p in [0, 1]. */
function computeStoryRange(p: number, windowSpan: number): { from: number; to: number } {
  const t = clamp(p, 0, 1);
  const kf: Array<{ p: number; from: number; to: number }> = [
    { p: 0.0, from: 0, to: windowSpan },
    { p: 0.22, from: Math.max(0, 128 - windowSpan), to: 128 },
    { p: 0.44, from: Math.max(0, 168 - windowSpan), to: 168 },
    { p: 0.64, from: Math.max(0, 194 - windowSpan), to: 194 },
    { p: 0.80, from: Math.max(0, 213 - windowSpan), to: 213 },
    { p: 1.0, from: -4, to: 218 }, // Zoom out once at the end to show the full picture
  ];

  for (let i = 0; i < kf.length - 1; i++) {
    const a = kf[i];
    const b = kf[i + 1];
    if (t <= b.p) {
      const local = (t - a.p) / Math.max(0.0001, b.p - a.p);
      const e = smoothstep(local);
      return {
        from: lerp(a.from, b.from, e),
        to: lerp(a.to, b.to, e),
      };
    }
  }
  const last = kf[kf.length - 1];
  return { from: last.from, to: last.to };
}

function beatForProgress(p: number): StoryBeat {
  if (p < 0.23) return 0; // Consolidation
  if (p < 0.45) return 1; // Breakout & Expansion
  if (p < 0.64) return 2; // Retracement & Bullish Order Block
  if (p < 0.83) return 3; // Pullback Tap & Entry
  return 4; // Full Picture Zoom-Out
}

interface OverlayGeometry {
  paneW: number;
  paneH: number;
  consol: { x1: number; x2: number; y1: number; y2: number; eqY: number } | null;
  expansion: { x1: number; x2: number; y1: number; y2: number } | null;
  ob: { x1: number; x2: number; y1: number; y2: number; candleX: number } | null;
  entry: { x: number; y: number; confirmX: number; confirmY: number; endX: number; endY: number } | null;
  tap: { x: number; y: number } | null;
}

export const LearnTvChart = forwardRef<LearnTvChartHandle, LearnTvChartProps>(
  function LearnTvChart({ mode, onBeatChange, onTapAnswer }, ref) {
    const data = useMemo(() => getIdea1ChartData(), []);
    const allSeriesData = useMemo(
      () =>
        data.candles.map((c) => ({
          time: (BASE_EPOCH_SEC + c.index * BAR_STEP_SEC) as Time,
          open: c.open,
          high: c.high,
          low: c.low,
          close: c.close,
        })),
      [data.candles],
    );

    const containerRef = useRef<HTMLDivElement | null>(null);
    const chartRef = useRef<IChartApi | null>(null);
    const seriesRef = useRef<ISeriesApi<"Candlestick"> | null>(null);

    const progressRef = useRef(0);
    const beatRef = useRef<StoryBeat>(0);
    const [activeBeat, setActiveBeat] = useState<StoryBeat>(0);

    // Question mode state
    const [outcome, setOutcome] = useState<TapOutcome>("idle");
    const outcomeRef = useRef<TapOutcome>("idle");
    const tapAnchorRef = useRef<{ logical: number; price: number } | null>(null);

    const [geom, setGeom] = useState<OverlayGeometry>({
      paneW: 1200,
      paneH: 680,
      consol: null,
      expansion: null,
      ob: null,
      entry: null,
      tap: null,
    });

    const syncOverlay = useCallback(() => {
      const chart = chartRef.current;
      const series = seriesRef.current;
      if (!chart || !series) return;

      const size = chart.paneSize();
      const paneW = size.width;
      const paneH = size.height;
      if (paneW <= 0 || paneH <= 0) return;

      const ts = chart.timeScale();
      const xOf = (logical: number): number | null => {
        const coord = ts.logicalToCoordinate(logical as Logical);
        return coord == null ? null : Number(coord);
      };
      const yOf = (price: number): number | null => {
        const coord = series.priceToCoordinate(price);
        return coord == null ? null : Number(coord);
      };

      // Consolidation box
      const cx1 = xOf(data.consolidationStart);
      const cx2 = xOf(data.consolidationEnd);
      const cy1 = yOf(data.consolBodyHigh);
      const cy2 = yOf(data.consolBodyLow);
      const ceq = yOf(data.equilibrium);
      const consol =
        cx1 != null && cx2 != null && cy1 != null && cy2 != null && ceq != null
          ? {
              x1: clamp(cx1, 0, paneW),
              x2: clamp(cx2, 0, paneW),
              y1: cy1,
              y2: cy2,
              eqY: ceq,
            }
          : null;

      // Expansion lane
      const ex1 = xOf(data.expansionStart);
      const ex2 = xOf(data.expansionEnd);
      const ey1 = yOf(data.expansionHigh);
      const ey2 = yOf(data.orderBlockLow);
      const expansion =
        ex1 != null && ex2 != null && ey1 != null && ey2 != null
          ? {
              x1: clamp(ex1, 0, paneW),
              x2: clamp(ex2, 0, paneW),
              y1: ey1,
              y2: ey2,
            }
          : null;

      // Bullish Order Block band (always pass integer Logical to lightweight-charts, then offset half-bar in px)
      const ocx = xOf(data.orderBlockIndex);
      const nextBarX = xOf(data.orderBlockIndex + 1);
      const halfBarPx = ocx != null && nextBarX != null ? Math.abs(nextBarX - ocx) * 0.5 : 5;
      const ox1 = ocx != null ? ocx - halfBarPx : null;
      const ox2 = xOf(data.candles.length + 6);
      const oy1 = yOf(data.orderBlockHigh);
      const oy2 = yOf(data.orderBlockLow);
      const ob =
        ox1 != null && ox2 != null && oy1 != null && oy2 != null && ocx != null
          ? {
              x1: clamp(ox1, 0, paneW),
              x2: clamp(ox2, 0, paneW),
              y1: oy1,
              y2: oy2,
              candleX: ocx,
            }
          : null;

      // Entry tap + launch
      const entX = xOf(data.entryTouchIndex);
      const entY = yOf(data.candles[data.entryTouchIndex].low);
      const confX = xOf(data.entryConfirmIndex);
      const confY = yOf(data.candles[data.entryConfirmIndex].high);
      const endX = xOf(data.candles.length - 1);
      const endY = yOf(data.candles[data.candles.length - 1].close);
      const entry =
        entX != null &&
        entY != null &&
        confX != null &&
        confY != null &&
        endX != null &&
        endY != null
          ? { x: entX, y: entY, confirmX: confX, confirmY: confY, endX, endY }
          : null;

      // User tap highlight (question mode)
      let tap: { x: number; y: number } | null = null;
      if (tapAnchorRef.current) {
        const tx = xOf(tapAnchorRef.current.logical);
        const ty = yOf(tapAnchorRef.current.price);
        if (tx != null && ty != null) {
          tap = { x: tx, y: ty };
        }
      }

      setGeom({ paneW, paneH, consol, expansion, ob, entry, tap });
    }, [data]);

    const applyStoryCamera = useCallback(
      (p: number) => {
        const chart = chartRef.current;
        if (!chart) return;
        const paneW = chart.paneSize().width;
        const span = getVisibleBarCount(paneW);
        const range = computeStoryRange(p, span);
        chart.timeScale().setVisibleLogicalRange(range);

        const nextBeat = beatForProgress(p);
        if (nextBeat !== beatRef.current) {
          beatRef.current = nextBeat;
          setActiveBeat(nextBeat);
          onBeatChange?.(nextBeat);
        }
        // Sync overlay on next micro-frame after autoscale finishes updating
        requestAnimationFrame(syncOverlay);
      },
      [onBeatChange, syncOverlay],
    );

    const applyQuestionCamera = useCallback(
      (revealed: boolean) => {
        const chart = chartRef.current;
        const series = seriesRef.current;
        if (!chart || !series) return;
        const paneW = chart.paneSize().width;
        const span = getVisibleBarCount(paneW);

        if (revealed) {
          series.setData(allSeriesData);
          const to = 213;
          const from = Math.max(0, to - span);
          chart.timeScale().setVisibleLogicalRange({ from, to });
        } else {
          // Show up to candle 191 (retracement approaching OB) with right breathing room
          series.setData(allSeriesData.slice(0, 192));
          const to = 200;
          const from = Math.max(0, to - span);
          chart.timeScale().setVisibleLogicalRange({ from, to });
        }
        requestAnimationFrame(syncOverlay);
      },
      [allSeriesData, syncOverlay],
    );

    useImperativeHandle(
      ref,
      () => ({
        setScrollProgress: (p: number) => {
          progressRef.current = clamp(p, 0, 1);
          if (mode === "story") {
            applyStoryCamera(progressRef.current);
          }
        },
        resetQuestion: () => {
          tapAnchorRef.current = null;
          outcomeRef.current = "idle";
          setOutcome("idle");
          if (mode === "question") {
            applyQuestionCamera(false);
          }
        },
      }),
      [mode, applyStoryCamera, applyQuestionCamera],
    );

    // Initialize lightweight-charts v5 instance once
    useEffect(() => {
      const el = containerRef.current;
      if (!el) return;

      const chart = createChart(el, {
        autoSize: true,
        layout: {
          background: { type: ColorType.Solid, color: "#08080b" },
          textColor: "#9a9488",
          fontFamily: "Inter Variable, -apple-system, BlinkMacSystemFont, sans-serif",
          fontSize: 11.5,
          attributionLogo: false,
        },
        grid: {
          vertLines: { color: "rgba(255, 255, 255, 0.045)" },
          horzLines: { color: "rgba(255, 255, 255, 0.045)" },
        },
        crosshair: {
          mode: mode === "question" ? CrosshairMode.Normal : CrosshairMode.Hidden,
          vertLine: {
            color: "rgba(226, 190, 116, 0.28)",
            width: 1,
            style: 2,
            labelBackgroundColor: "#1b1c22",
          },
          horzLine: {
            color: "rgba(226, 190, 116, 0.28)",
            width: 1,
            style: 2,
            labelBackgroundColor: "#1b1c22",
          },
        },
        rightPriceScale: {
          borderColor: "rgba(255, 255, 255, 0.08)",
          minimumWidth: 70,
          autoScale: true,
          scaleMargins: {
            top: 0.16,
            bottom: 0.23,
          },
        },
        timeScale: {
          borderColor: "rgba(255, 255, 255, 0.08)",
          timeVisible: true,
          secondsVisible: false,
          rightOffset: 8,
          minBarSpacing: 2,
          maxBarSpacing: 28,
          tickMarkFormatter: (t: Time, type: TickMarkType) => {
            const d = new Date(Number(t) * 1000);
            return type === TickMarkType.DayOfMonth
              ? FMT_DAY.format(d)
              : FMT_TIME.format(d);
          },
        },
        // Never intercept native vertical trackpad scrolling!
        handleScroll: false,
        handleScale: false,
      });

      const series = chart.addSeries(CandlestickSeries, {
        upColor: BULL_COLOR,
        downColor: BEAR_COLOR,
        borderUpColor: BULL_COLOR,
        borderDownColor: BEAR_COLOR,
        wickUpColor: BULL_COLOR,
        wickDownColor: BEAR_COLOR,
        priceLineVisible: false,
        lastValueVisible: true,
        priceFormat: {
          type: "price",
          precision: 5,
          minMove: 0.00001,
        },
      });

      chartRef.current = chart;
      seriesRef.current = series;

      if (mode === "story") {
        series.setData(allSeriesData);
        applyStoryCamera(progressRef.current);
      } else {
        applyQuestionCamera(outcomeRef.current !== "idle");
      }

      const unsubRange = chart.timeScale().subscribeVisibleLogicalRangeChange(() => {
        syncOverlay();
      });

      const ro = new ResizeObserver(() => {
        requestAnimationFrame(() => {
          if (mode === "story") {
            applyStoryCamera(progressRef.current);
          } else {
            applyQuestionCamera(outcomeRef.current !== "idle");
          }
        });
      });
      ro.observe(el);

      return () => {
        ro.disconnect();
        chart.timeScale().unsubscribeVisibleLogicalRangeChange(unsubRange as never);
        chart.remove();
        chartRef.current = null;
        seriesRef.current = null;
      };
    }, [mode, allSeriesData, applyStoryCamera, applyQuestionCamera, syncOverlay]);

    // Handle direct tap anywhere on the question chart (no Zone A/B/C boxes or pills!)
    const handleQuestionTap = (e: React.MouseEvent<HTMLDivElement>) => {
      if (mode !== "question") return;
      const chart = chartRef.current;
      const series = seriesRef.current;
      const el = containerRef.current;
      if (!chart || !series || !el) return;

      const rect = el.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const size = chart.paneSize();

      // Ignore clicks on price/time axis gutters
      if (localX < 0 || localX > size.width || localY < 0 || localY > size.height) {
        return;
      }

      const logicalVal = chart.timeScale().coordinateToLogical(localX);
      const priceVal = series.coordinateToPrice(localY);
      if (logicalVal == null || priceVal == null) return;

      const logical = Number(logicalVal);
      const price = Number(priceVal);
      tapAnchorRef.current = { logical, price };

      // Evaluate tap against real ICT structure:
      // Correct: tapping at or near the Bullish Order Block (price 1.0844..1.0863) after/at the OB candle (logical >= 126)
      let nextOutcome: TapOutcome;
      if (logical >= 126 && price >= 1.0844 && price <= 1.0863) {
        nextOutcome = "correct";
      } else if (logical < 126) {
        nextOutcome = "wrong-consolidation";
      } else if (price > 1.0880) {
        nextOutcome = "wrong-high";
      } else {
        nextOutcome = "wrong-other";
      }

      outcomeRef.current = nextOutcome;
      setOutcome(nextOutcome);
      applyQuestionCamera(true);
      onTapAnswer?.(nextOutcome);
    };

    const showConsolOverlay =
      (mode === "story" && (activeBeat === 0 || activeBeat === 4)) ||
      (mode === "question" && outcome === "wrong-consolidation");

    const showExpansionOverlay =
      mode === "story" && (activeBeat === 1 || activeBeat === 4);

    const showObOverlay =
      (mode === "story" && activeBeat >= 2) ||
      (mode === "question" && outcome !== "idle");

    const showEntryOverlay =
      (mode === "story" && (activeBeat === 3 || activeBeat === 4)) ||
      (mode === "question" && outcome === "correct");

    return (
      <div
        className={`relative h-full w-full overflow-hidden bg-[#08080b] ${
          mode === "question" ? "cursor-crosshair" : ""
        }`}
        onClick={mode === "question" ? handleQuestionTap : undefined}
      >
        {/* Top-left crisp pair & Illustration badge */}
        <div className="pointer-events-none absolute left-4 top-4 z-20 flex items-center gap-2.5 sm:left-7 sm:top-5">
          <span className="font-mono text-[13px] font-medium tracking-tight text-[#ded8cc]">
            {data.symbolLabel} · {data.timeframeLabel}
          </span>
          <span className="rounded-full border border-[#e2be74]/35 bg-[#e2be74]/12 px-2.5 py-0.5 text-[11px] font-semibold tracking-wide text-[#e2be74]">
            Illustration
          </span>
        </div>

        {/* Real TradingView lightweight-charts canvas */}
        <div ref={containerRef} className="h-full w-full" />

        {/* Synchronized high-contrast SVG annotation overlay (one label/zone at a time) */}
        <svg
          className="pointer-events-none absolute left-0 top-0 z-10 overflow-hidden"
          width={geom.paneW}
          height={geom.paneH}
          viewBox={`0 0 ${geom.paneW} ${geom.paneH}`}
        >
          <defs>
            <radialGradient id="tapGlowGrad" cx="50%" cy="50%" r="50%">
              <stop
                offset="0%"
                stopColor={outcome === "correct" ? BULL_COLOR : GOLD_COLOR}
                stopOpacity="0.45"
              />
              <stop
                offset="100%"
                stopColor={outcome === "correct" ? BULL_COLOR : GOLD_COLOR}
                stopOpacity="0"
              />
            </radialGradient>
          </defs>

          {/* 1. CONSOLIDATION RANGE (Beat 0, Beat 4 overview, or wrong-consolidation) */}
          {showConsolOverlay && geom.consol && geom.consol.x2 - geom.consol.x1 > 8 && (
            <g>
              <rect
                x={geom.consol.x1}
                y={geom.consol.y1}
                width={geom.consol.x2 - geom.consol.x1}
                height={Math.max(8, geom.consol.y2 - geom.consol.y1)}
                fill={MARKET_STATES.consolidation.tint}
                stroke={MARKET_STATES.consolidation.border}
                strokeWidth={1.1}
                rx={3}
              />
              <line
                x1={geom.consol.x1}
                y1={geom.consol.eqY}
                x2={geom.consol.x2}
                y2={geom.consol.eqY}
                stroke={MARKET_STATES.consolidation.color}
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="5 4"
              />
              {(activeBeat === 0 || activeBeat === 4 || outcome === "wrong-consolidation") && (
                <g
                  transform={`translate(${clamp(
                    (geom.consol.x1 + geom.consol.x2) * 0.5,
                    92,
                    Math.max(92, geom.paneW - 110),
                  )}, ${clamp(geom.consol.y1 - 18, 66, Math.max(66, geom.paneH - 130))})`}
                >
                  <rect
                    x={-68}
                    y={-14}
                    width={136}
                    height={26}
                    rx={13}
                    fill="#0d1320"
                    fillOpacity={0.9}
                    stroke="rgba(110, 168, 254, 0.5)"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill="#8cb8ff"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="Inter Variable, sans-serif"
                  >
                    Consolidation
                  </text>
                </g>
              )}
            </g>
          )}

          {/* 2. EXPANSION LANE (Beat 1 or Beat 4 overview) */}
          {showExpansionOverlay && geom.expansion && geom.expansion.x2 - geom.expansion.x1 > 6 && (
            <g>
              <rect
                x={geom.expansion.x1}
                y={geom.expansion.y1 - 4}
                width={geom.expansion.x2 - geom.expansion.x1}
                height={Math.max(12, geom.expansion.y2 - geom.expansion.y1 + 8)}
                fill={MARKET_STATES.expansion.tint}
                stroke="rgba(52, 199, 130, 0.35)"
                strokeWidth={1}
                rx={3}
              />
              <g
                transform={`translate(${clamp(
                  (geom.expansion.x1 + geom.expansion.x2) * 0.5,
                  80,
                  Math.max(80, geom.paneW - 96),
                )}, ${clamp(geom.expansion.y1 - 22, 66, Math.max(66, geom.paneH - 130))})`}
              >
                <rect
                  x={-54}
                  y={-14}
                  width={108}
                  height={26}
                  rx={13}
                  fill="#0b1a12"
                  fillOpacity={0.92}
                  stroke="rgba(52, 199, 130, 0.55)"
                  strokeWidth={1}
                />
                <text
                  x={0}
                  y={3.5}
                  textAnchor="middle"
                  fill={BULL_COLOR}
                  fontSize="12.5"
                  fontWeight="600"
                  fontFamily="Inter Variable, sans-serif"
                >
                  Expansion
                </text>
              </g>
            </g>
          )}

          {/* 3. BULLISH ORDER BLOCK BAND (Beat 2+, or Question after tap) */}
          {showObOverlay && geom.ob && geom.ob.x2 - geom.ob.x1 > 4 && (
            <g>
              <rect
                x={geom.ob.x1}
                y={geom.ob.y1}
                width={geom.ob.x2 - geom.ob.x1}
                height={Math.max(10, geom.ob.y2 - geom.ob.y1)}
                fill="rgba(226, 190, 116, 0.17)"
                stroke="rgba(226, 190, 116, 0.78)"
                strokeWidth={1.2}
                rx={2}
              />
              {/* Show OB label on Beat 2, Beat 4, or Question answer (avoid clutter on Beat 3 where Entry label takes focus) */}
              {((mode === "story" && (activeBeat === 2 || activeBeat === 4)) ||
                (mode === "question" && outcome !== "idle")) && (
                <g
                  transform={`translate(${clamp(
                    geom.ob.x1 + 106,
                    112,
                    Math.max(112, geom.paneW - 120),
                  )}, ${clamp(geom.ob.y2 + 22, 74, Math.max(74, geom.paneH - 96))})`}
                >
                  <rect
                    x={-102}
                    y={-13}
                    width={204}
                    height={26}
                    rx={13}
                    fill="#18140b"
                    fillOpacity={0.92}
                    stroke="rgba(226, 190, 116, 0.6)"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill={GOLD_COLOR}
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="Inter Variable, sans-serif"
                  >
                    Bullish Order Block · {data.orderBlockHigh.toFixed(5)}
                  </text>
                </g>
              )}
            </g>
          )}

          {/* 4. ENTRY TAP & REACTION (Beat 3, Beat 4 overview, or Question correct) */}
          {showEntryOverlay && geom.entry && (
            <g>
              <circle
                cx={geom.entry.x}
                cy={geom.entry.y}
                r={12}
                fill="rgba(226, 190, 116, 0.16)"
                stroke={GOLD_COLOR}
                strokeWidth={2}
              />
              <path
                d={`M ${geom.entry.x} ${geom.entry.y} L ${geom.entry.confirmX} ${geom.entry.confirmY} L ${geom.entry.endX} ${geom.entry.endY}`}
                fill="none"
                stroke={BULL_COLOR}
                strokeWidth={2.4}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {(activeBeat === 3 || outcome === "correct") && (
                <g
                  transform={`translate(${clamp(
                    geom.entry.endX - 42,
                    86,
                    Math.max(86, geom.paneW - 96),
                  )}, ${clamp(geom.entry.endY - 26, 72, Math.max(72, geom.paneH - 120))})`}
                >
                  <rect
                    x={-68}
                    y={-13}
                    width={136}
                    height={26}
                    rx={13}
                    fill="#0b1a12"
                    fillOpacity={0.92}
                    stroke="rgba(52, 199, 130, 0.6)"
                    strokeWidth={1}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fill={BULL_COLOR}
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="Inter Variable, sans-serif"
                  >
                    Entry · Launch
                  </text>
                </g>
              )}
            </g>
          )}

          {/* 5. QUESTION MODE: Soft tap highlight + consequence line */}
          {mode === "question" && geom.tap && outcome !== "idle" && (
            <g>
              <circle cx={geom.tap.x} cy={geom.tap.y} r={34} fill="url(#tapGlowGrad)" />
              <circle
                cx={geom.tap.x}
                cy={geom.tap.y}
                r={10}
                fill="none"
                stroke={outcome === "correct" ? BULL_COLOR : "#f28b93"}
                strokeWidth={2}
              />
              <circle
                cx={geom.tap.x}
                cy={geom.tap.y}
                r={3.5}
                fill={outcome === "correct" ? BULL_COLOR : "#f28b93"}
              />

              {/* If tapped too high, draw red drawdown path down toward OB */}
              {outcome === "wrong-high" && geom.entry && (
                <line
                  x1={geom.tap.x}
                  y1={geom.tap.y}
                  x2={geom.entry.x}
                  y2={geom.entry.y}
                  stroke={BEAR_COLOR}
                  strokeWidth={2.2}
                  strokeDasharray="6 5"
                  strokeLinecap="round"
                />
              )}
            </g>
          )}
        </svg>
      </div>
    );
  },
);
