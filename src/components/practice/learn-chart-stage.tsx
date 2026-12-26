"use client";

import React, { useMemo, useState } from "react";
import { getIdea1ChartData, type OhlcCandle } from "@/lib/practice/learn-candles";
import { MARKET_STATES, MarketStateBadge } from "@/components/practice/learn-icons";
import type { ChartHotspotOption } from "@/lib/practice/learn-m1l1";

interface LearnChartStageProps {
  /** Reveal step 1..4 in walkthrough mode (ignored in quiz mode where all candles show) */
  step?: 1 | 2 | 3 | 4;
  /** "walkthrough" for Scene 3, "quiz" for Scene 4 & Practice tap-on-chart */
  mode?: "walkthrough" | "quiz";
  /** Quiz hotspots when mode === "quiz" */
  hotspots?: ChartHotspotOption[];
  selectedHotspotId?: string | null;
  revealedCorrectId?: string | null;
  locked?: boolean;
  onSelectHotspot?: (id: string) => void;
  /** Optional className for container height tuning */
  className?: string;
}

const VB_W = 1280;
const VB_H = 620;
const PAD_L = 42;
const PAD_R = 78; // right price axis
const PAD_T = 56; // top sky for clean external labels
const PAD_B = 46; // bottom time axis & lower labels

const PLOT_W = VB_W - PAD_L - PAD_R;
const PLOT_H = VB_H - PAD_T - PAD_B;

const BULL_COLOR = "#49b675";
const BEAR_COLOR = "#d96b74";

export function LearnChartStage({
  step = 4,
  mode = "walkthrough",
  hotspots = [],
  selectedHotspotId = null,
  revealedCorrectId = null,
  locked = false,
  onSelectHotspot,
  className = "",
}: LearnChartStageProps) {
  const data = useMemo(() => getIdea1ChartData(), []);
  const [hoveredHotspotId, setHoveredHotspotId] = useState<string | null>(null);

  const visibleEndIndex =
    mode === "quiz"
      ? data.candles.length - 1
      : step === 1
        ? data.consolidationEnd
        : step === 2
          ? data.expansionEnd
          : step === 3
            ? data.expansionEnd
            : data.candles.length - 1;

  // Fixed full-chart domain so candles NEVER jump or stretch between steps!
  const totalSlots = data.candles.length + data.rightPadSlots;
  const priceMax = 1.0924;
  const priceMin = 1.0836;

  const xOf = (idx: number) => PAD_L + ((idx + 0.5) / totalSlots) * PLOT_W;
  const yOf = (price: number) =>
    PAD_T + ((priceMax - price) / (priceMax - priceMin)) * PLOT_H;

  const slotW = PLOT_W / totalSlots;
  const bodyW = Math.max(2.1, Math.min(3.4, slotW * 0.64));

  const priceTicks = [1.092, 1.090, 1.088, 1.086, 1.084];
  const timeTicks = [0, 48, 96, 134, 162, 195];

  // Zoom inset data (Step 4 walkthrough): candles 190..203 (the exact OB tap & reaction)
  const insetCandles: OhlcCandle[] = useMemo(
    () => data.candles.slice(190, 204),
    [data.candles],
  );
  const insetBox = { x: 34, y: 24, w: 348, h: 204 };
  const insetPMax = 1.0894;
  const insetPMin = 1.0845;
  const insetXOf = (localIdx: number) =>
    insetBox.x + 18 + ((localIdx + 0.5) / (insetCandles.length + 1)) * (insetBox.w - 36);
  const insetYOf = (price: number) =>
    insetBox.y + 34 + ((insetPMax - price) / (insetPMax - insetPMin)) * (insetBox.h - 52);

  const showConsolidation = mode === "walkthrough" ? step >= 1 : true;
  const showExpansion = mode === "walkthrough" ? step >= 2 : true;
  const showOrderBlock = mode === "walkthrough" ? step >= 3 : false;
  const showEntryInset = mode === "walkthrough" && step === 4;

  const consolX1 = xOf(data.consolidationStart) - slotW * 0.5;
  const consolX2 = xOf(data.consolidationEnd) + slotW * 0.5;
  const consolYTop = yOf(data.consolBodyHigh);
  const consolYBot = yOf(data.consolBodyLow);
  const eqY = yOf(data.equilibrium);

  const obX1 = xOf(data.orderBlockIndex) - slotW * 0.8;
  const obX2 = xOf(data.candles.length - 1 + 8);
  const obYTop = yOf(data.orderBlockHigh);
  const obYBot = yOf(data.orderBlockLow);

  const expX1 = xOf(data.expansionStart) - slotW * 0.5;
  const expX2 = xOf(data.expansionEnd) + slotW * 0.5;
  const expYTop = yOf(data.expansionHigh);

  const entryX = xOf(data.entryTouchIndex);
  const entryY = yOf(data.candles[data.entryTouchIndex].low);

  return (
    <div className={`relative w-full select-none ${className}`}>
      {/* Quiet top chart strip: symbol + Illustration label (never pretends to be real data) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-2 sm:px-8">
        <div className="flex items-center gap-3 text-[12.5px] text-[#9c968b]">
          <span className="font-mono font-medium tracking-tight text-[#ece7dc]">
            {data.symbolLabel} · {data.timeframeLabel}
          </span>
          <span className="h-3 w-px bg-white/10" aria-hidden="true" />
          <span className="rounded-full border border-[#d8b36a]/30 bg-[#d8b36a]/10 px-2.5 py-0.5 text-[11px] font-medium tracking-wide text-[#d8b36a]">
            Illustration
          </span>
          <span className="hidden text-[12px] text-[#7c776d] sm:inline">
            {data.verified.consolidationCount} consolidation · {data.verified.expansionCount} expansion · {data.verified.retracementCount} retracement candles
          </span>
        </div>

        {mode === "walkthrough" && (
          <div className="flex items-center gap-2">
            {step === 1 && <MarketStateBadge state="consolidation" />}
            {step === 2 && <MarketStateBadge state="expansion" />}
            {step === 3 && <MarketStateBadge state="expansion" showTool />}
            {step === 4 && <MarketStateBadge state="retracement" />}
          </div>
        )}
      </div>

      {/* Edge-to-edge full-width SVG chart (height-capped so captions & controls fit in 1 viewport) */}
      <div
        className={`relative w-full overflow-hidden bg-[#0b0b0e] ${
          mode === "quiz"
            ? "aspect-[1280/620] sm:aspect-auto sm:h-[46vh] sm:min-h-[300px] sm:max-h-[460px]"
            : "aspect-[1280/620] sm:aspect-auto sm:h-[58vh] sm:min-h-[350px] sm:max-h-[540px]"
        }`}
      >
        <svg
          viewBox={`0 0 ${VB_W} ${VB_H}`}
          className="block h-full w-full"
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label="Realistic candlestick chart illustration showing consolidation, upward expansion, bullish order block, and retracement entry"
        >
          {/* Subtle horizontal price gridlines */}
          {priceTicks.map((p) => {
            const y = yOf(p);
            return (
              <g key={p}>
                <line
                  x1={PAD_L}
                  y1={y}
                  x2={VB_W - PAD_R}
                  y2={y}
                  stroke="rgba(255,255,255,0.045)"
                  strokeWidth={1}
                />
                <text
                  x={VB_W - PAD_R + 10}
                  y={y + 4}
                  fill="#6e6960"
                  fontSize="11.5"
                  fontFamily="var(--font-mono, monospace)"
                >
                  {p.toFixed(4)}
                </text>
              </g>
            );
          })}

          {/* Subtle bottom time labels */}
          {timeTicks.map((idx) => {
            if (idx > visibleEndIndex && mode === "walkthrough") return null;
            const isFirst = idx === 0;
            const x = isFirst ? PAD_L : xOf(idx);
            return (
              <text
                key={idx}
                x={x}
                y={VB_H - 12}
                textAnchor={isFirst ? "start" : "middle"}
                fill="#5f5b53"
                fontSize="11"
                fontFamily="var(--font-mono, monospace)"
              >
                {data.candles[idx]?.timeLabel}
              </text>
            );
          })}

          {/* STEP 1: Consolidation soft shaded range & 50% Equilibrium (bodies only) */}
          {showConsolidation && (
            <g>
              <rect
                x={consolX1}
                y={consolYTop}
                width={consolX2 - consolX1}
                height={consolYBot - consolYTop}
                fill={MARKET_STATES.consolidation.tint}
                stroke={MARKET_STATES.consolidation.border}
                strokeWidth={0.8}
                rx={2}
              />
              {/* 50% Equilibrium dashed line (measured strictly from candle bodies) */}
              <line
                x1={consolX1}
                y1={eqY}
                x2={mode === "walkthrough" && step >= 3 ? obX2 : consolX2}
                y2={eqY}
                stroke={MARKET_STATES.consolidation.color}
                strokeOpacity={0.55}
                strokeWidth={1}
                strokeDasharray="4 4"
              />
              {/* External label in open sky ABOVE consolidation (never covers a candle) */}
              {!showEntryInset && mode === "walkthrough" && (
                <g>
                  <line
                    x1={(consolX1 + consolX2) * 0.42}
                    y1={consolYTop}
                    x2={(consolX1 + consolX2) * 0.42}
                    y2={consolYTop - 58}
                    stroke={MARKET_STATES.consolidation.color}
                    strokeOpacity={0.65}
                    strokeWidth={1}
                  />
                  <circle
                    cx={(consolX1 + consolX2) * 0.42}
                    cy={consolYTop}
                    r={2.5}
                    fill={MARKET_STATES.consolidation.color}
                  />
                  <text
                    x={(consolX1 + consolX2) * 0.42 + 8}
                    y={consolYTop - 62}
                    fill={MARKET_STATES.consolidation.color}
                    fontSize="13"
                    fontWeight="600"
                    fontFamily="var(--font-sans, sans-serif)"
                  >
                    Consolidation · 135 candles
                  </text>
                  <text
                    x={(consolX1 + consolX2) * 0.42 + 8}
                    y={consolYTop - 44}
                    fill="#9c968b"
                    fontSize="11.5"
                    fontFamily="var(--font-sans, sans-serif)"
                  >
                    50% Equilibrium ({data.equilibrium.toFixed(5)}) from bodies
                  </text>
                </g>
              )}
              {/* Compact quiet label on bottom-left when inset occupies top-left */}
              {showEntryInset && (
                <text
                  x={consolX1 + 6}
                  y={consolYBot + 22}
                  fill={MARKET_STATES.consolidation.color}
                  fontSize="12"
                  fontWeight="500"
                  opacity={0.9}
                  fontFamily="var(--font-sans, sans-serif)"
                >
                  Consolidation (135 candles) · 50% Eq {data.equilibrium.toFixed(4)}
                </text>
              )}
            </g>
          )}

          {/* STEP 2: Expansion soft lane + external label */}
          {showExpansion && mode === "walkthrough" && (
            <g>
              <rect
                x={expX1}
                y={expYTop - 6}
                width={expX2 - expX1}
                height={yOf(data.orderBlockLow) - expYTop + 6}
                fill={MARKET_STATES.expansion.tint}
                rx={3}
              />
              {/* External label sitting cleanly above expansion peak */}
              <line
                x1={(expX1 + expX2) * 0.52}
                y1={expYTop - 6}
                x2={(expX1 + expX2) * 0.52}
                y2={expYTop - 36}
                stroke={MARKET_STATES.expansion.color}
                strokeOpacity={0.75}
                strokeWidth={1}
              />
              <circle
                cx={(expX1 + expX2) * 0.52}
                cy={expYTop - 6}
                r={2.5}
                fill={MARKET_STATES.expansion.color}
              />
              <text
                x={(expX1 + expX2) * 0.52 + 8}
                y={expYTop - 32}
                fill={MARKET_STATES.expansion.color}
                fontSize="13"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Expansion · 28 candles
              </text>
              <text
                x={(expX1 + expX2) * 0.52 + 8}
                y={expYTop - 16}
                fill="#9c968b"
                fontSize="11.5"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Element 1: Market Context (bullish direction)
              </text>
            </g>
          )}

          {/* STEP 3 & 4: Bullish Order Block soft gold band extended right */}
          {showOrderBlock && (
            <g>
              <rect
                x={obX1}
                y={obYTop}
                width={obX2 - obX1}
                height={Math.max(8, obYBot - obYTop)}
                fill="rgba(216, 179, 106, 0.16)"
                stroke="rgba(216, 179, 106, 0.58)"
                strokeWidth={0.9}
              />
              {/* External label sitting cleanly BELOW the Order Block (zero candle overlap) */}
              <line
                x1={xOf(data.orderBlockIndex)}
                y1={obYBot}
                x2={xOf(data.orderBlockIndex)}
                y2={obYBot + 42}
                stroke="#d8b36a"
                strokeOpacity={0.8}
                strokeWidth={1}
              />
              <circle
                cx={xOf(data.orderBlockIndex)}
                cy={obYBot}
                r={2.6}
                fill="#d8b36a"
              />
              <text
                x={xOf(data.orderBlockIndex) + 8}
                y={obYBot + 36}
                fill="#d8b36a"
                fontSize="13"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Bullish Order Block ({data.orderBlockHigh.toFixed(5)})
              </text>
              <text
                x={xOf(data.orderBlockIndex) + 8}
                y={obYBot + 52}
                fill="#9c968b"
                fontSize="11.5"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Element 2: Last down-close candle before impulse
              </text>
            </g>
          )}

          {/* ALL VISIBLE CANDLES (thin, sharp, realistic OHLC) */}
          <g>
            {data.candles.slice(0, visibleEndIndex + 1).map((c) => {
              const cx = xOf(c.index);
              const isBull = c.close >= c.open;
              const isObCandle = showOrderBlock && c.index === data.orderBlockIndex;
              const isEntryCandle = showEntryInset && c.index === data.entryConfirmIndex;
              const color = isObCandle
                ? "#d8b36a"
                : isBull
                  ? BULL_COLOR
                  : BEAR_COLOR;
              const yHigh = yOf(c.high);
              const yLow = yOf(c.low);
              const yTop = yOf(Math.max(c.open, c.close));
              const yBot = yOf(Math.min(c.open, c.close));
              const bodyH = Math.max(1.2, yBot - yTop);

              return (
                <g key={c.index}>
                  <line
                    x1={cx}
                    y1={yHigh}
                    x2={cx}
                    y2={yLow}
                    stroke={color}
                    strokeWidth={isObCandle || isEntryCandle ? 1.35 : 0.95}
                    opacity={isObCandle || isEntryCandle ? 1 : 0.88}
                  />
                  <rect
                    x={cx - bodyW / 2}
                    y={yTop}
                    width={bodyW}
                    height={bodyH}
                    fill={color}
                    rx={0.4}
                    opacity={isObCandle || isEntryCandle ? 1 : 0.92}
                  />
                </g>
              );
            })}
          </g>

          {/* STEP 4: Retracement entry ring + leader to Zoom Inset */}
          {showEntryInset && (
            <g>
              {/* Soft ring around entry tap area on main chart */}
              <rect
                x={xOf(191)}
                y={yOf(1.0872)}
                width={xOf(202) - xOf(191)}
                height={yOf(1.0847) - yOf(1.0872)}
                fill="rgba(216, 179, 106, 0.08)"
                stroke="#d8b36a"
                strokeWidth={1}
                strokeDasharray="3 3"
                rx={4}
              />
              {/* Subtle leader line from Zoom Inset bottom-right to Entry Zone */}
              <path
                d={`M ${insetBox.x + insetBox.w} ${insetBox.y + insetBox.h - 18} L ${xOf(191) - 14} ${yOf(1.0862)} L ${xOf(191)} ${yOf(1.0862)}`}
                fill="none"
                stroke="rgba(216, 179, 106, 0.28)"
                strokeWidth={1}
                strokeDasharray="3 3"
              />
              {/* Entry label cleanly in the empty right breathing space */}
              <line
                x1={entryX + 10}
                y1={entryY - 4}
                x2={xOf(data.candles.length + 3)}
                y2={entryY - 4}
                stroke="#49b675"
                strokeOpacity={0.8}
                strokeWidth={1}
              />
              <circle cx={entryX} cy={entryY} r={3} fill="#49b675" />
              <text
                x={xOf(data.candles.length + 4)}
                y={entryY - 8}
                fill="#49b675"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Entry Reaction
              </text>
              <text
                x={xOf(data.candles.length + 4)}
                y={entryY + 8}
                fill="#9c968b"
                fontSize="11"
                fontFamily="var(--font-sans, sans-serif)"
              >
                Retracement into OB
              </text>

              {/* ZOOM INSET: sits cleanly in open upper-left sky */}
              <g>
                <rect
                  x={insetBox.x}
                  y={insetBox.y}
                  width={insetBox.w}
                  height={insetBox.h}
                  rx={10}
                  fill="#101015"
                  stroke="rgba(216, 179, 106, 0.36)"
                  strokeWidth={1}
                />
                <text
                  x={insetBox.x + 14}
                  y={insetBox.y + 21}
                  fill="#d8b36a"
                  fontSize="11.5"
                  fontWeight="600"
                  letterSpacing="0.03em"
                  fontFamily="var(--font-sans, sans-serif)"
                >
                  ZOOM · ENTRY AT ORDER BLOCK
                </text>

                {/* OB shaded band inside zoom inset */}
                <rect
                  x={insetBox.x + 12}
                  y={insetYOf(data.orderBlockHigh)}
                  width={insetBox.w - 24}
                  height={Math.max(
                    10,
                    insetYOf(data.orderBlockLow) - insetYOf(data.orderBlockHigh),
                  )}
                  fill="rgba(216, 179, 106, 0.16)"
                  stroke="rgba(216, 179, 106, 0.5)"
                  strokeWidth={0.8}
                />
                <text
                  x={insetBox.x + 18}
                  y={insetYOf(data.orderBlockLow) - 4}
                  fill="#d8b36a"
                  fontSize="10"
                  fontFamily="var(--font-mono, monospace)"
                >
                  OB {data.orderBlockHigh.toFixed(5)}
                </text>

                {/* Crisp zoomed candles */}
                {insetCandles.map((c, idx) => {
                  const cx = insetXOf(idx);
                  const isBull = c.close >= c.open;
                  const isTap = c.index === data.entryTouchIndex;
                  const isConfirm = c.index === data.entryConfirmIndex;
                  const color = isBull ? BULL_COLOR : BEAR_COLOR;
                  const yH = insetYOf(c.high);
                  const yL = insetYOf(c.low);
                  const yT = insetYOf(Math.max(c.open, c.close));
                  const yB = insetYOf(Math.min(c.open, c.close));
                  return (
                    <g key={c.index}>
                      <line
                        x1={cx}
                        y1={yH}
                        x2={cx}
                        y2={yL}
                        stroke={color}
                        strokeWidth={1.6}
                      />
                      <rect
                        x={cx - 5.5}
                        y={yT}
                        width={11}
                        height={Math.max(2.5, yB - yT)}
                        fill={color}
                        rx={1.5}
                      />
                      {isTap && (
                        <>
                          <circle
                            cx={cx}
                            cy={yL}
                            r={4.2}
                            fill="none"
                            stroke="#d8b36a"
                            strokeWidth={1.5}
                          />
                          <text
                            x={cx - 8}
                            y={insetBox.y + insetBox.h - 8}
                            textAnchor="end"
                            fill="#d8b36a"
                            fontSize="10.5"
                            fontWeight="600"
                            fontFamily="var(--font-sans, sans-serif)"
                          >
                            Tap
                          </text>
                        </>
                      )}
                      {isConfirm && (
                        <>
                          <line
                            x1={cx}
                            y1={yL + 2}
                            x2={cx}
                            y2={insetBox.y + insetBox.h - 20}
                            stroke="#49b675"
                            strokeOpacity={0.7}
                            strokeWidth={1}
                          />
                          <text
                            x={cx + 6}
                            y={insetBox.y + insetBox.h - 8}
                            textAnchor="start"
                            fill="#49b675"
                            fontSize="10.5"
                            fontWeight="600"
                            fontFamily="var(--font-sans, sans-serif)"
                          >
                            Reaction
                          </text>
                        </>
                      )}
                    </g>
                  );
                })}
              </g>
            </g>
          )}

          {/* QUIZ MODE: Direct tap-on-chart interactive hotspots */}
          {mode === "quiz" &&
            hotspots.map((h) => {
              const x1 = xOf(h.startIndex);
              const x2 = xOf(h.endIndex);
              const y1 = yOf(h.priceTop);
              const y2 = yOf(h.priceBottom);
              const isSelected = selectedHotspotId === h.id;
              const isHovered = hoveredHotspotId === h.id;
              const isRevealed = revealedCorrectId !== null;
              const isCorrect = isRevealed && h.id === revealedCorrectId;
              const isWrongSelected = isRevealed && isSelected && !h.isCorrect;

              const strokeColor = isCorrect
                ? "#49b675"
                : isWrongSelected
                  ? "#e06c75"
                  : isSelected
                    ? "#d8b36a"
                    : isHovered
                      ? "rgba(216, 179, 106, 0.85)"
                      : "rgba(236, 231, 220, 0.34)";

              const fillColor = isCorrect
                ? "rgba(73, 182, 117, 0.18)"
                : isWrongSelected
                  ? "rgba(224, 108, 117, 0.16)"
                  : isSelected
                    ? "rgba(216, 179, 106, 0.18)"
                    : isHovered
                      ? "rgba(216, 179, 106, 0.10)"
                      : "rgba(255, 255, 255, 0.035)";

              // Place pill tag outside the zone so it never covers candles
              const tagY = h.shortTag === "C" ? y1 - 18 : y2 + 22;
              const tagX = (x1 + x2) / 2;

              return (
                <g
                  key={h.id}
                  role="button"
                  tabIndex={locked ? -1 : 0}
                  aria-label={`Select ${h.label}`}
                  aria-pressed={isSelected}
                  style={{ cursor: locked ? "default" : "pointer" }}
                  onClick={() => !locked && onSelectHotspot?.(h.id)}
                  onKeyDown={(e) => {
                    if (!locked && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      onSelectHotspot?.(h.id);
                    }
                  }}
                  onMouseEnter={() => !locked && setHoveredHotspotId(h.id)}
                  onMouseLeave={() => setHoveredHotspotId(null)}
                >
                  <rect
                    x={x1}
                    y={y1}
                    width={Math.max(44, x2 - x1)}
                    height={Math.max(36, y2 - y1)}
                    rx={8}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth={isSelected || isCorrect || isWrongSelected ? 2 : 1.25}
                    strokeDasharray={isSelected || isRevealed ? undefined : "5 4"}
                  />
                  {/* Pill label cleanly outside price action */}
                  <rect
                    x={tagX - 36}
                    y={tagY - 13}
                    width={72}
                    height={24}
                    rx={12}
                    fill={
                      isCorrect
                        ? "#49b675"
                        : isWrongSelected
                          ? "#e06c75"
                          : isSelected
                            ? "#d8b36a"
                            : "#17171d"
                    }
                    stroke={strokeColor}
                    strokeWidth={1}
                  />
                  <text
                    x={tagX}
                    y={tagY + 3}
                    textAnchor="middle"
                    fill={
                      isCorrect || isWrongSelected || isSelected
                        ? "#12100b"
                        : "#ece7dc"
                    }
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="var(--font-sans, sans-serif)"
                  >
                    Zone {h.shortTag}
                  </text>
                </g>
              );
            })}
        </svg>
      </div>
    </div>
  );
}
