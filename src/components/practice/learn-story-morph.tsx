"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { getIdea1ChartData } from "@/lib/practice/learn-candles";
import { MARKET_STATES } from "@/components/practice/learn-icons";
import type { ChartHotspotOption } from "@/lib/practice/learn-m1l1";

export type MorphPhase = 0 | 1 | 2 | 3;

interface ViewBoxRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FULL_VB: ViewBoxRect = { x: 0, y: 0, w: 1280, h: 720 };
// Smooth camera zoom directly into the Bullish Order Block + retracement tap + bullish reaction
const ZOOM_OB_VB: ViewBoxRect = { x: 560, y: 270, w: 590, h: 332 };
// Soft camera focus on Zone B when the student answers right
const QUIZ_WIN_VB: ViewBoxRect = { x: 560, y: 245, w: 620, h: 350 };

const PAD_L = 56;
const PAD_R = 94;
const PAD_T = 74;
const PAD_B = 96; // generous breathing room for caption at bottom-left
const PLOT_W = FULL_VB.w - PAD_L - PAD_R;
const PLOT_H = FULL_VB.h - PAD_T - PAD_B;

const BULL_COLOR = "#52c982";
const BEAR_COLOR = "#e36d77";

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

interface LearnStoryMorphProps {
  /** "morph" for Screen 2, "interact" for Screen 3 */
  mode: "morph" | "interact";
  /** 0 = Boat path, 1 = Price line, 2 = 205 Candles, 3 = Smooth camera zoom to OB */
  morphPhase?: MorphPhase;
  /** Interactive tap zones for Screen 3 */
  hotspots?: ChartHotspotOption[];
  selectedZoneId?: string | null;
  outcome?: "idle" | "wrong-a" | "wrong-c" | "correct";
  onSelectZone?: (id: string) => void;
}

export function LearnStoryMorph({
  mode,
  morphPhase = 2,
  hotspots = [],
  selectedZoneId = null,
  outcome = "idle",
  onSelectZone,
}: LearnStoryMorphProps) {
  const data = useMemo(() => getIdea1ChartData(), []);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  // Smoothly animated SVG camera viewBox (no floating zoom box!)
  const targetVb: ViewBoxRect = useMemo(() => {
    if (mode === "morph" && morphPhase === 3) return ZOOM_OB_VB;
    if (mode === "interact" && outcome === "correct") return QUIZ_WIN_VB;
    return FULL_VB;
  }, [mode, morphPhase, outcome]);

  const [vb, setVb] = useState<ViewBoxRect>(FULL_VB);
  const currentVbRef = useRef<ViewBoxRect>(FULL_VB);

  useEffect(() => {
    const startVb = { ...currentVbRef.current };
    const endVb = targetVb;
    if (
      Math.abs(startVb.x - endVb.x) < 0.5 &&
      Math.abs(startVb.y - endVb.y) < 0.5 &&
      Math.abs(startVb.w - endVb.w) < 0.5 &&
      Math.abs(startVb.h - endVb.h) < 0.5
    ) {
      return;
    }
    const duration = 760;
    const t0 = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const e = easeInOutCubic(p);
      const next: ViewBoxRect = {
        x: lerp(startVb.x, endVb.x, e),
        y: lerp(startVb.y, endVb.y, e),
        w: lerp(startVb.w, endVb.w, e),
        h: lerp(startVb.h, endVb.h, e),
      };
      currentVbRef.current = next;
      setVb(next);
      if (p < 1) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [targetVb]);

  // Fixed full-chart coordinate system so candles never stretch or jump
  const totalSlots = data.candles.length + data.rightPadSlots;
  const priceMax = 1.0924;
  const priceMin = 1.0836;
  const xOf = (idx: number) => PAD_L + ((idx + 0.5) / totalSlots) * PLOT_W;
  const yOf = (price: number) =>
    PAD_T + ((priceMax - price) / (priceMax - priceMin)) * PLOT_H;

  const slotW = PLOT_W / totalSlots;
  const bodyW = Math.max(2.2, Math.min(3.6, slotW * 0.66));

  const priceTicks = [1.092, 1.090, 1.088, 1.086, 1.084];

  // Continuous line path generated directly from the real candle closes (for Phase 0 & 1 morph)
  const closeLinePath = useMemo(() => {
    return data.candles
      .map((c, i) => `${i === 0 ? "M" : "L"} ${xOf(c.index).toFixed(1)} ${yOf(c.close).toFixed(1)}`)
      .join(" ");
  }, [data.candles]);

  // Smoothed skiff trajectory path (Phase 0) that aligns spatially 1-to-1 with the candles!
  const skiffPath = useMemo(() => {
    const pts = [
      [0, 1.0854],
      [45, 1.0853],
      [90, 1.0855],
      [134, 1.0854],
      [148, 1.0886],
      [162, 1.0919],
      [178, 1.0884],
      [195, 1.0853],
      [204, 1.0898],
    ];
    return pts
      .map(([idx, p], i) => `${i === 0 ? "M" : "L"} ${xOf(idx).toFixed(1)} ${yOf(p).toFixed(1)}`)
      .join(" ");
  }, []);

  const consolX1 = xOf(data.consolidationStart) - slotW * 0.5;
  const consolX2 = xOf(data.consolidationEnd) + slotW * 0.5;
  const consolYTop = yOf(data.consolBodyHigh);
  const consolYBot = yOf(data.consolBodyLow);
  const eqY = yOf(data.equilibrium);

  const expX1 = xOf(data.expansionStart) - slotW * 0.5;
  const expX2 = xOf(data.expansionEnd) + slotW * 0.5;
  const expYTop = yOf(data.expansionHigh);

  const obX1 = xOf(data.orderBlockIndex) - slotW * 0.8;
  const obX2 = xOf(data.candles.length - 1 + 10);
  const obYTop = yOf(data.orderBlockHigh);
  const obYBot = yOf(data.orderBlockLow);

  const entryX = xOf(data.entryTouchIndex);
  const entryY = yOf(data.candles[data.entryTouchIndex].low);
  const confirmX = xOf(data.entryConfirmIndex);
  const confirmY = yOf(data.candles[data.entryConfirmIndex].high);

  const showHarborLayer = mode === "morph" && morphPhase === 0;
  const showLineLayer = mode === "morph" && (morphPhase === 0 || morphPhase === 1);
  const showCandles = mode === "interact" || morphPhase >= 2;
  const isZoomed = (mode === "morph" && morphPhase === 3) || (mode === "interact" && outcome === "correct");

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#08080b]">
      {/* Subtle Illustration badge at top-left (honesty rule: never pretend made-up candles are real) */}
      {(showCandles || mode === "morph") && (
        <div className="pointer-events-none absolute left-5 top-14 z-20 flex items-center gap-2.5 sm:left-8">
          <span className="font-mono text-[13px] font-medium tracking-tight text-[#d8d2c6]">
            {data.symbolLabel} · {data.timeframeLabel}
          </span>
          <span className="rounded-full border border-[#e2be74]/40 bg-[#e2be74]/12 px-2.5 py-0.5 text-[11.5px] font-semibold tracking-wide text-[#e2be74]">
            Illustration
          </span>
        </div>
      )}

      <svg
        viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
        className="block h-full w-full"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Interactive visual chart morphing from harbor boat path into 205 candlesticks"
      >
        <defs>
          <linearGradient id="harborWaterGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0b1520" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#08080b" stopOpacity="0.98" />
          </linearGradient>
          <filter id="goldGlow" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* PHASE 0: Stylized dark harbor channel layer (smoothly fades out as line/candles emerge) */}
        <g
          style={{
            opacity: showHarborLayer ? 1 : 0,
            transition: "opacity 650ms ease",
          }}
        >
          {/* Quiet basin rectangle matching Consolidation footprint */}
          <rect
            x={consolX1}
            y={consolYTop - 24}
            width={consolX2 - consolX1}
            height={consolYBot - consolYTop + 48}
            rx={12}
            fill="url(#harborWaterGrad)"
            stroke="rgba(110, 168, 254, 0.25)"
            strokeWidth={1.2}
          />
          {/* Stylized stone lock gate pillars right where Consolidation meets Expansion */}
          <rect
            x={consolX2 - 12}
            y={expYTop - 16}
            width={16}
            height={consolYTop - expYTop + 26}
            rx={3}
            fill="#1b2029"
            stroke="rgba(226, 190, 116, 0.35)"
            strokeWidth={1}
          />
          <rect
            x={consolX2 - 12}
            y={consolYBot + 10}
            width={16}
            height={54}
            rx={3}
            fill="#1b2029"
            stroke="rgba(226, 190, 116, 0.35)"
            strokeWidth={1}
          />
          {/* Glowing gold beacon buoy right at the future Bullish Order Block tap */}
          <circle
            cx={entryX}
            cy={entryY}
            r={11}
            fill="rgba(226, 190, 116, 0.22)"
            stroke="#e2be74"
            strokeWidth={2}
            filter="url(#goldGlow)"
          />
          <circle cx={entryX} cy={entryY} r={4} fill="#f4e0a8" />

          {/* Clean large story labels in open space */}
          <text
            x={(consolX1 + consolX2) * 0.5}
            y={consolYTop - 42}
            textAnchor="middle"
            fill="#8cb8ff"
            fontSize="16"
            fontWeight="600"
            fontFamily="var(--font-sans, sans-serif)"
          >
            Still Harbor Basin
          </text>
          <text
            x={xOf(154)}
            y={expYTop - 18}
            textAnchor="middle"
            fill="#52c982"
            fontSize="16"
            fontWeight="600"
            fontFamily="var(--font-sans, sans-serif)"
          >
            Lock Opens · Tidal Surge
          </text>
          <text
            x={entryX + 20}
            y={entryY + 6}
            fill="#e2be74"
            fontSize="15.5"
            fontWeight="600"
            fontFamily="var(--font-sans, sans-serif)"
          >
            Gold Buoy
          </text>

          {/* Animated skiff path */}
          <path
            d={skiffPath}
            fill="none"
            stroke="#e2be74"
            strokeWidth={3.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            filter="url(#goldGlow)"
          />
          {/* Small stylized skiff arrow at the end of the path */}
          <polygon
            points={`${xOf(204)},${yOf(1.0898) - 9} ${xOf(204) + 14},${yOf(1.0898) - 2} ${xOf(204) + 2},${yOf(1.0898) + 8}`}
            fill="#f4e0a8"
          />
        </g>

        {/* Subtle horizontal price gridlines (visible from Phase 1 onward) */}
        <g
          style={{
            opacity: mode === "interact" || morphPhase >= 1 ? 1 : 0,
            transition: "opacity 500ms ease",
          }}
        >
          {priceTicks.map((p) => {
            const y = yOf(p);
            return (
              <g key={p}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={FULL_VB.w - PAD_R}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeWidth={1}
                />
                <text
                  x={FULL_VB.w - PAD_R + 12}
                  y={y + 4}
                  fill="#8c867a"
                  fontSize={isZoomed ? "9.5" : "12.5"}
                  fontFamily="var(--font-mono, monospace)"
                >
                  {p.toFixed(4)}
                </text>
              </g>
            );
          })}
        </g>

        {/* PHASE 1: Clean continuous market price line (morphs directly from skiff path into candles) */}
        <g
          style={{
            opacity: showLineLayer ? (morphPhase === 1 ? 1 : 0.25) : 0,
            transition: "opacity 600ms ease",
          }}
        >
          <path
            d={closeLinePath}
            fill="none"
            stroke="#e2be74"
            strokeWidth={2.4}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        </g>

        {/* PHASE 2, 3 & INTERACT: Real thin 205 candlesticks + shaded ranges */}
        <g
          style={{
            opacity: showCandles ? 1 : 0,
            transition: "opacity 650ms ease",
          }}
        >
          {/* Consolidation soft blue range + 50% Equilibrium */}
          <rect
            x={consolX1}
            y={consolYTop}
            width={consolX2 - consolX1}
            height={consolYBot - consolYTop}
            fill={MARKET_STATES.consolidation.tint}
            stroke={MARKET_STATES.consolidation.border}
            strokeWidth={0.9}
            rx={3}
          />
          <line
            x1={consolX1}
            y1={eqY}
            x2={mode === "morph" ? obX2 : consolX2}
            y2={eqY}
            stroke={MARKET_STATES.consolidation.color}
            strokeOpacity={0.5}
            strokeWidth={1}
            strokeDasharray="4 4"
          />

          {/* Expansion soft green lane (morph mode) */}
          {mode === "morph" && (
            <rect
              x={expX1}
              y={expYTop - 6}
              width={expX2 - expX1}
              height={yOf(data.orderBlockLow) - expYTop + 6}
              fill={MARKET_STATES.expansion.tint}
              rx={3}
            />
          )}

          {/* Bullish Order Block gold band (morph Phase 2+ or after winning quiz) */}
          {(mode === "morph" || outcome === "correct") && (
            <rect
              x={obX1}
              y={obYTop}
              width={obX2 - obX1}
              height={Math.max(8, obYBot - obYTop)}
              fill="rgba(226, 190, 116, 0.18)"
              stroke="rgba(226, 190, 116, 0.72)"
              strokeWidth={isZoomed ? 0.9 : 1.1}
            />
          )}

          {/* All 205 crisp thin candlesticks */}
          {data.candles.map((c) => {
            const cx = xOf(c.index);
            const isBull = c.close >= c.open;
            const isOb = (mode === "morph" || outcome === "correct") && c.index === data.orderBlockIndex;
            const color = isOb ? "#e2be74" : isBull ? BULL_COLOR : BEAR_COLOR;
            const yH = yOf(c.high);
            const yL = yOf(c.low);
            const yT = yOf(Math.max(c.open, c.close));
            const yB = yOf(Math.min(c.open, c.close));
            return (
              <g key={c.index}>
                <line
                  x1={cx}
                  y1={yH}
                  x2={cx}
                  y2={yL}
                  stroke={color}
                  strokeWidth={isOb ? 1.5 : 1}
                />
                <rect
                  x={cx - bodyW / 2}
                  y={yT}
                  width={bodyW}
                  height={Math.max(1.3, yB - yT)}
                  fill={color}
                  rx={0.4}
                />
              </g>
            );
          })}

          {/* PHASE 2 FULL-CHART HIGH-CONTRAST LABELS (never on candles) */}
          {mode === "morph" && morphPhase === 2 && (
            <g>
              <line
                x1={(consolX1 + consolX2) * 0.45}
                y1={consolYTop}
                x2={(consolX1 + consolX2) * 0.45}
                y2={consolYTop - 64}
                stroke="#6ea8fe"
                strokeWidth={1.2}
              />
              <text
                x={(consolX1 + consolX2) * 0.45 + 10}
                y={consolYTop - 68}
                fill="#8cb8ff"
                fontSize="16"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Consolidation · 135 candles
              </text>

              <line
                x1={(expX1 + expX2) * 0.5}
                y1={expYTop - 6}
                x2={(expX1 + expX2) * 0.5}
                y2={expYTop - 36}
                stroke="#52c982"
                strokeWidth={1.2}
              />
              <text
                x={(expX1 + expX2) * 0.5 + 10}
                y={expYTop - 34}
                fill="#52c982"
                fontSize="16"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Expansion · 28 candles
              </text>

              <line
                x1={xOf(data.orderBlockIndex)}
                y1={obYBot}
                x2={xOf(data.orderBlockIndex)}
                y2={obYBot + 42}
                stroke="#e2be74"
                strokeWidth={1.2}
              />
              <text
                x={xOf(data.orderBlockIndex) + 10}
                y={obYBot + 46}
                fill="#e2be74"
                fontSize="16"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Bullish Order Block ({data.orderBlockHigh.toFixed(5)})
              </text>
            </g>
          )}

          {/* PHASE 3 CAMERA-ZOOMED LABELS (crisp, scaled to zoomed viewBox, zero overlap) */}
          {mode === "morph" && morphPhase === 3 && (
            <g>
              {/* Highlight ring on Order Block candle */}
              <circle
                cx={xOf(data.orderBlockIndex)}
                cy={obYBot}
                r={3.2}
                fill="#e2be74"
              />
              <line
                x1={xOf(data.orderBlockIndex)}
                y1={obYBot}
                x2={xOf(data.orderBlockIndex)}
                y2={obYBot + 26}
                stroke="#e2be74"
                strokeWidth={1}
              />
              <text
                x={xOf(data.orderBlockIndex) + 6}
                y={obYBot + 28}
                fill="#e2be74"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Bullish Order Block · {data.orderBlockHigh.toFixed(5)}
              </text>

              {/* Entry tap callout cleanly below the wick */}
              <circle
                cx={entryX}
                cy={entryY}
                r={4.5}
                fill="none"
                stroke="#e2be74"
                strokeWidth={1.4}
              />
              <line
                x1={entryX}
                y1={entryY + 5}
                x2={entryX}
                y2={entryY + 34}
                stroke="#e2be74"
                strokeWidth={1}
              />
              <text
                x={entryX + 6}
                y={entryY + 36}
                fill="#f4efe4"
                fontSize="11.5"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Pullback tap
              </text>

              {/* Bullish reaction callout cleanly to the right in open space */}
              <line
                x1={confirmX + 6}
                y1={confirmY + 8}
                x2={confirmX + 44}
                y2={confirmY + 8}
                stroke="#52c982"
                strokeWidth={1}
              />
              <text
                x={confirmX + 48}
                y={confirmY + 12}
                fill="#52c982"
                fontSize="12"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Bullish reaction
              </text>
            </g>
          )}
        </g>

        {/* SCREEN 3 INTERACT: Direct tap-on-chart zones + visual consequence paths */}
        {mode === "interact" && (
          <g>
            {hotspots.map((h) => {
              const x1 = xOf(h.startIndex);
              const x2 = xOf(h.endIndex);
              const y1 = yOf(h.priceTop);
              const y2 = yOf(h.priceBottom);
              const isSelected = selectedZoneId === h.id;
              const isHovered = hoveredId === h.id;
              const isWin = outcome === "correct" && h.isCorrect;
              const isWrong =
                (outcome === "wrong-a" && h.shortTag === "A") ||
                (outcome === "wrong-c" && h.shortTag === "C");

              const stroke = isWin
                ? "#52c982"
                : isWrong
                  ? "#e36d77"
                  : isSelected || isHovered
                    ? "#e2be74"
                    : "rgba(244, 239, 228, 0.5)";

              const fill = isWin
                ? "rgba(82, 201, 130, 0.18)"
                : isWrong
                  ? "rgba(227, 109, 119, 0.20)"
                  : isSelected || isHovered
                    ? "rgba(226, 190, 116, 0.16)"
                    : "rgba(255, 255, 255, 0.04)";

              const tagX = (x1 + x2) / 2;
              const tagY = h.shortTag === "C" ? y1 - 24 : y2 + 28;
              const locked = outcome === "correct";

              return (
                <g
                  key={h.id}
                  role="button"
                  tabIndex={locked ? -1 : 0}
                  aria-label={`Tap Zone ${h.shortTag}`}
                  style={{ cursor: locked ? "default" : "pointer" }}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!locked) onSelectZone?.(h.id);
                  }}
                  onKeyDown={(e) => {
                    if (!locked && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      e.stopPropagation();
                      onSelectZone?.(h.id);
                    }
                  }}
                  onMouseEnter={() => !locked && setHoveredId(h.id)}
                  onMouseLeave={() => setHoveredId(null)}
                >
                  <rect
                    x={x1}
                    y={y1}
                    width={Math.max(54, x2 - x1)}
                    height={Math.max(44, y2 - y1)}
                    rx={10}
                    fill={fill}
                    stroke={stroke}
                    strokeWidth={isWin || isWrong || isHovered ? 2.4 : 1.5}
                    strokeDasharray={isWin || isWrong ? undefined : "6 4"}
                  />
                  {!isZoomed && (
                    <>
                      <rect
                        x={tagX - 44}
                        y={tagY - 16}
                        width={88}
                        height={30}
                        rx={15}
                        fill={
                          isWin
                            ? "#52c982"
                            : isWrong
                              ? "#e36d77"
                              : isHovered
                                ? "#e2be74"
                                : "#14141a"
                        }
                        stroke={stroke}
                        strokeWidth={1.2}
                      />
                      <text
                        x={tagX}
                        y={tagY + 4}
                        textAnchor="middle"
                        fill={isWin || isWrong || isHovered ? "#0b0b0e" : "#f4efe4"}
                        fontSize="14"
                        fontWeight="700"
                        fontFamily="var(--font-sans, sans-serif)"
                      >
                        Zone {h.shortTag}
                      </text>
                    </>
                  )}
                </g>
              );
            })}

            {/* Visual consequence: Wrong A -> stalled choppy red line inside Consolidation */}
            {outcome === "wrong-a" && (
              <g>
                <path
                  d={`M ${xOf(62)} ${yOf(1.0850)} L ${xOf(72)} ${yOf(1.0856)} L ${xOf(82)} ${yOf(1.0848)} L ${xOf(92)} ${yOf(1.0855)} L ${xOf(102)} ${yOf(1.0849)}`}
                  fill="none"
                  stroke="#e36d77"
                  strokeWidth={3}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <text
                  x={xOf(82)}
                  y={consolYTop - 22}
                  textAnchor="middle"
                  fill="#ff8a93"
                  fontSize="16"
                  fontWeight="700"
                  fontFamily="var(--font-sans, sans-serif)"
                >
                  Stalled — no current
                </text>
              </g>
            )}

            {/* Visual consequence: Wrong C -> instant red drawdown arrow from Expansion peak */}
            {outcome === "wrong-c" && (
              <g>
                <path
                  d={`M ${xOf(162)} ${yOf(1.0919)} L ${xOf(174)} ${yOf(1.0894)} L ${xOf(188)} ${yOf(1.0866)}`}
                  fill="none"
                  stroke="#e36d77"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeDasharray="7 5"
                />
                <text
                  x={xOf(178)}
                  y={yOf(1.0914)}
                  fill="#ff8a93"
                  fontSize="16"
                  fontWeight="700"
                  fontFamily="var(--font-sans, sans-serif)"
                >
                  Instant drawdown
                </text>
              </g>
            )}

            {/* Visual consequence: Correct B -> smooth glowing green launch off Bullish Order Block */}
            {outcome === "correct" && (
              <g>
                <path
                  d={`M ${entryX} ${entryY} L ${confirmX} ${confirmY} L ${xOf(204)} ${yOf(1.0898)}`}
                  fill="none"
                  stroke="#52c982"
                  strokeWidth={2.6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  filter="url(#goldGlow)"
                />
                <text
                  x={confirmX + 36}
                  y={yOf(1.0872)}
                  fill="#52c982"
                  fontSize="12.5"
                  fontWeight="700"
                  fontFamily="var(--font-sans, sans-serif)"
                >
                  Clean launch off OB
                </text>
              </g>
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
