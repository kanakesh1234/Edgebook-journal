"use client";

import { useId, useMemo, useState } from "react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { MASKED_BALANCE, formatMoney, formatSignedMoney } from "@/lib/format";
import { useUi } from "@/lib/ui-store";
import { cn } from "@/lib/utils";
import { pnlClass } from "@/components/ui/misc";
import type { LabDensity, LabTimeframe } from "./lab-prefs";

interface EquityPoint {
  label: string;
  date: string;
  balance: number;
  delta: number;
  tradePnl: number | null;
}

function cutoffIso(timeframe: LabTimeframe): string | null {
  if (timeframe === "all") return null;
  const d = new Date();
  d.setDate(d.getDate() - (timeframe === "1w" ? 7 : 30));
  return d.toISOString().slice(0, 10);
}

function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length === 0) return "";
  if (pts.length === 1) return `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

export function OverviewEquityChart({
  accountName,
  startBalance,
  priorPnl = 0,
  trades,
  currency,
  timeframe,
  density,
}: {
  accountName: string;
  startBalance: number;
  priorPnl?: number;
  trades: JournalEntry[];
  currency: CurrencyCode;
  timeframe: LabTimeframe;
  density: LabDensity;
}) {
  const gradId = useId().replace(/:/g, "");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hideBalances = useUi((s) => s.hideBalances);

  const { points, periodPnl, tradingDays, tradeCount, peakIdx } = useMemo(() => {
    const sorted = [...trades].sort(
      (a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt,
    );
    const cut = cutoffIso(timeframe);

    let running = startBalance + priorPnl;
    const inPeriod: JournalEntry[] = [];
    for (const t of sorted) {
      if (cut && t.date < cut) {
        running += t.pnl;
      } else {
        inPeriod.push(t);
      }
    }

    const base = running;
    const pts: EquityPoint[] = [
      { label: "Start", date: inPeriod[0]?.date ?? "", balance: base, delta: 0, tradePnl: null },
    ];
    let cur = base;
    const days = new Set<string>();
    for (const t of inPeriod) {
      cur += t.pnl;
      days.add(t.date);
      pts.push({
        label: [t.instrument, t.direction].filter(Boolean).join(" "),
        date: t.date,
        balance: cur,
        delta: cur - base,
        tradePnl: t.pnl,
      });
    }

    let bestIdx = 0;
    for (let i = 1; i < pts.length; i++) {
      if (pts[i].balance > pts[bestIdx].balance) bestIdx = i;
    }

    return {
      points: pts,
      periodPnl: cur - base,
      tradingDays: days.size,
      tradeCount: inPeriod.length,
      peakIdx: bestIdx,
    };
  }, [trades, startBalance, priorPnl, timeframe]);

  const activePoint = hoverIdx != null && points[hoverIdx] ? points[hoverIdx] : points[points.length - 1];
  const toneColor = periodPnl > 0 ? "var(--profit)" : periodPnl < 0 ? "var(--loss)" : "var(--gold-strong)";

  const W = 640;
  const H = density === "compact" ? 190 : 230;
  const padL = 12;
  const padR = 58;
  const padT = 24;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const balances = points.map((p) => p.balance);
  const rawMin = Math.min(...balances);
  const rawMax = Math.max(...balances);
  const span = Math.max(rawMax - rawMin, Math.max(100, startBalance * 0.005));
  const minVal = rawMin - span * 0.14;
  const maxVal = rawMax + span * 0.18;

  const coords = points.map((p, i) => ({
    x: padL + (points.length <= 1 ? plotW : (i / (points.length - 1)) * plotW),
    y: padT + (1 - (p.balance - minVal) / (maxVal - minVal)) * plotH,
  }));

  const lineD = smoothPath(coords);
  const areaD =
    coords.length > 1
      ? `${lineD} L ${coords[coords.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`
      : "";

  const baseY = padT + (1 - (points[0].balance - minVal) / (maxVal - minVal)) * plotH;
  const peakCoord = coords[peakIdx];
  const peakPoint = points[peakIdx];
  const hoveredCoord = hoverIdx != null ? coords[hoverIdx] : null;
  const lastCoord = coords[coords.length - 1];

  const compactK = (v: number) => {
    if (hideBalances) return MASKED_BALANCE;
    const abs = Math.abs(v);
    if (abs >= 1000) return `$${(v / 1000).toFixed(1)}k`;
    return formatMoney(v, currency, { decimals: 0 });
  };

  return (
    <section
      className={cn(
        "lab-hero-surface flex h-full flex-col justify-between",
        density === "compact" ? "p-5" : "p-6 sm:p-7",
      )}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Equity curve · {accountName}
          </p>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-2.5">
            <span className="text-[26px] font-semibold tracking-[-0.03em] text-ink tabular sm:text-[30px]">
              {formatMoney(activePoint.balance, currency, { masked: hideBalances })}
            </span>
            <span
              className={cn(
                "text-[13.5px] font-semibold tabular",
                activePoint.delta !== 0 ? pnlClass(activePoint.delta) : "text-muted",
              )}
            >
              {activePoint.delta === 0
                ? formatMoney(0, currency, { decimals: 0, masked: hideBalances })
                : formatSignedMoney(activePoint.delta, currency, { masked: hideBalances })}
            </span>
          </div>
          <p className="mt-0.5 text-[12px] text-faint tabular">
            {hoverIdx != null && activePoint.tradePnl !== null
              ? `${activePoint.date} · ${activePoint.label || "Trade"} (${formatSignedMoney(activePoint.tradePnl, currency, { masked: hideBalances })})`
              : `${tradingDays} trading ${tradingDays === 1 ? "day" : "days"} · ${tradeCount} ${tradeCount === 1 ? "trade" : "trades"}`}
          </p>
        </div>

        <span className="inline-flex h-7 items-center rounded-full border border-line bg-raised/70 px-3 text-[11.5px] font-medium text-muted">
          {timeframe === "1w" ? "Past 7 days" : timeframe === "1m" ? "Past 30 days" : "All time"}
        </span>
      </div>

      {tradeCount === 0 ? (
        <div className="mt-5 flex flex-1 flex-col items-center justify-center rounded-[18px] border border-dashed border-line/80 bg-raised/40 px-4 py-10 text-center">
          <p className="text-[14px] font-medium text-ink">No closed trades in this window</p>
          <p className="mt-1 text-[12.5px] text-muted">
            Switch to All time or log a trade on {accountName} to plot its equity curve.
          </p>
        </div>
      ) : (
        <div className="relative mt-4 flex-1">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-full w-full overflow-visible"
            role="img"
            aria-label={`Equity curve for ${accountName}`}
            onMouseLeave={() => setHoverIdx(null)}
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const rx = ((e.clientX - rect.left) / rect.width) * W;
              let nearest = 0;
              let bestDist = Infinity;
              for (let i = 0; i < coords.length; i++) {
                const dist = Math.abs(coords[i].x - rx);
                if (dist < bestDist) {
                  bestDist = dist;
                  nearest = i;
                }
              }
              setHoverIdx(nearest);
            }}
          >
            <defs>
              <linearGradient id={`eq-fill-${gradId}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={toneColor} stopOpacity="0.22" />
                <stop offset="100%" stopColor={toneColor} stopOpacity="0.0" />
              </linearGradient>
            </defs>

            <line
              x1={padL}
              x2={padL + plotW}
              y1={baseY}
              y2={baseY}
              stroke="var(--line-strong)"
              strokeOpacity="0.55"
              strokeDasharray="3 4"
            />

            <text x={W - 4} y={padT + 4} textAnchor="end" fill="var(--faint)" fontSize="10.5" className="tabular">
              {compactK(maxVal)}
            </text>
            <text x={W - 4} y={padT + plotH} textAnchor="end" fill="var(--faint)" fontSize="10.5" className="tabular">
              {compactK(minVal)}
            </text>

            {areaD && <path d={areaD} fill={`url(#eq-fill-${gradId})`} />}
            {lineD && (
              <path
                d={lineD}
                fill="none"
                stroke={toneColor}
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {peakIdx > 0 && peakCoord && peakPoint && hoverIdx === null && (
              <g>
                <circle cx={peakCoord.x} cy={peakCoord.y} r="3.5" fill={toneColor} />
                <text
                  x={Math.min(padL + plotW - 10, Math.max(padL + 36, peakCoord.x))}
                  y={Math.max(12, peakCoord.y - 10)}
                  textAnchor="middle"
                  fill="var(--muted)"
                  fontSize="10.5"
                  fontWeight="500"
                >
                  Peak {compactK(peakPoint.balance)}
                </text>
              </g>
            )}

            {hoveredCoord ? (
              <g>
                <line
                  x1={hoveredCoord.x}
                  x2={hoveredCoord.x}
                  y1={padT}
                  y2={padT + plotH}
                  stroke="var(--gold)"
                  strokeOpacity="0.45"
                  strokeDasharray="2 3"
                />
                <circle
                  cx={hoveredCoord.x}
                  cy={hoveredCoord.y}
                  r="5.5"
                  fill="var(--surface)"
                  stroke={toneColor}
                  strokeWidth="2.5"
                />
              </g>
            ) : (
              lastCoord && (
                <circle
                  cx={lastCoord.x}
                  cy={lastCoord.y}
                  r="4.5"
                  fill={toneColor}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              )
            )}
          </svg>
        </div>
      )}
    </section>
  );
}
