"use client";

import { useMemo, useRef, useState } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import type { ChartPaneConfig } from "@/lib/backtesting/layouts";
import type { Timeframe } from "@/lib/backtesting/types";
import { useBacktest } from "@/lib/backtesting/store";
import { INSTRUMENTS, instrumentBySymbol } from "@/lib/backtesting/instruments";
import {
  buildProjectedTimeframeBase,
  candleIdxAtOrBefore,
  sliceProjectedCandles,
  timeframeToSeconds,
} from "@/lib/backtesting/engine/candle-aggregator";
import BacktestChart from "./chart";
import { useOutside } from "./tv-ui";
import { I } from "./tv-icons";

const EMPTY_CANDLES: CandleData[] = [];

const PANE_TF_CHOICES: readonly Timeframe[] = [
  "1s", "5s", "15s",
  "1m", "3m", "5m",
  "15m", "30m", "1h",
  "2h", "4h", "1D",
];

interface Props {
  pane: ChartPaneConfig;
  isMulti: boolean;
  isActive: boolean;
}

export default function ChartPane({ pane, isMulti, isActive }: Props) {
  const base1m = useBacktest((s) => s.allCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const hist1m = useBacktest((s) => s.historyCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const dailyHist = useBacktest((s) => s.dailyHistoryCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const subBars = useBacktest((s) => s.subCandles[`${pane.symbol}:${pane.timeframe}`]) ?? EMPTY_CANDLES;
  const currentTime = useBacktest((s) => s.currentTime);
  const instruments = useBacktest((s) => s.instruments);
  const symbolLoading = useBacktest((s) => s.symbolLoading);

  const setActivePane = useBacktest((s) => s.setActivePane);
  const updatePane = useBacktest((s) => s.updatePane);
  const updatePositionRisk = useBacktest((s) => s.updatePositionRisk);
  const updatePendingOrder = useBacktest((s) => s.updatePendingOrder);

  const [symOpen, setSymOpen] = useState(false);
  const [tfOpen, setTfOpen] = useState(false);
  const symRef = useRef<HTMLDivElement>(null);
  const tfRef = useRef<HTMLDivElement>(null);
  useOutside(symRef, symOpen, () => setSymOpen(false));
  useOutside(tfRef, tfOpen, () => setTfOpen(false));

  const isSubMinute = timeframeToSeconds(pane.timeframe) < 60;
  const isLoading = Boolean(
    symbolLoading[pane.symbol] || (isSubMinute && symbolLoading[`${pane.symbol}:${pane.timeframe}`]),
  );

  const projectedBase = useMemo(
    () => (isSubMinute ? null : buildProjectedTimeframeBase(base1m, hist1m, dailyHist, pane.timeframe)),
    [isSubMinute, base1m, hist1m, dailyHist, pane.timeframe],
  );

  const subAllTimes = useMemo(
    () => (isSubMinute ? subBars.map((c) => c.time) : []),
    [isSubMinute, subBars],
  );

  const chartCandles = useMemo(() => {
    if (isSubMinute) {
      const idx = candleIdxAtOrBefore(subBars, currentTime + 59);
      return idx >= 0 ? subBars.slice(0, idx + 1) : EMPTY_CANDLES;
    }
    return projectedBase ? sliceProjectedCandles(projectedBase, currentTime) : EMPTY_CANDLES;
  }, [isSubMinute, subBars, projectedBase, currentTime]);

  const allTimes = isSubMinute ? subAllTimes : (projectedBase?.allTimes ?? []);
  const anchorTime = isSubMinute ? (subBars[0]?.time ?? 0) : (base1m[0]?.time ?? 0);

  const symbolChoices = useMemo(() => {
    const set = new Set<string>(instruments);
    for (const inst of INSTRUMENTS) set.add(inst.symbol);
    return Array.from(set);
  }, [instruments]);

  const tfLabel = pane.timeframe.replace("1D", "D");

  return (
    <div className={`tv-pane${isMulti ? " is-multi" : ""}${isActive ? " is-active" : ""}`}>
      {isMulti && (
        <div
          className="ej-pane-bar"
          onPointerDownCapture={() => { if (!isActive) setActivePane(pane.id); }}
        >
          <div className="ej-pane-pop" ref={symRef}>
            <button
              type="button"
              className="ej-pane-chip"
              aria-label={`Symbol ${pane.symbol}`}
              onClick={() => { setTfOpen(false); setSymOpen((o) => !o); }}
            >
              <span>{pane.symbol}</span>
              <I name="chevronDown" size={12} />
            </button>
            {symOpen && (
              <div className="ej-pane-menu" role="menu">
                {symbolChoices.map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    role="menuitemradio"
                    aria-checked={sym === pane.symbol}
                    className={`ej-pane-opt${sym === pane.symbol ? " is-active" : ""}`}
                    onClick={() => { updatePane(pane.id, { symbol: sym }); setSymOpen(false); }}
                  >
                    {sym}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="ej-pane-pop" ref={tfRef}>
            <button
              type="button"
              className="ej-pane-chip is-tf"
              aria-label={`Timeframe ${pane.timeframe}`}
              onClick={() => { setSymOpen(false); setTfOpen((o) => !o); }}
            >
              <span>{tfLabel}</span>
              <I name="chevronDown" size={12} />
            </button>
            {tfOpen && (
              <div className="ej-pane-menu ej-pane-tf-grid" role="menu">
                {PANE_TF_CHOICES.map((tf) => (
                  <button
                    key={tf}
                    type="button"
                    role="menuitemradio"
                    aria-checked={tf === pane.timeframe}
                    className={`ej-pane-opt ej-num${tf === pane.timeframe ? " is-active" : ""}`}
                    onClick={() => { updatePane(pane.id, { timeframe: tf }); setTfOpen(false); }}
                  >
                    {tf.replace("1D", "D")}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <BacktestChart
        paneId={pane.id}
        isActive={isActive}
        onFocusPane={() => { if (!isActive) setActivePane(pane.id); }}
        timeframe={pane.timeframe}
        chartType={pane.chartType}
        scale={pane.scale}
        isLoading={isLoading}
        candles={chartCandles}
        allTimes={allTimes}
        symbol={pane.symbol}
        anchorTime={anchorTime}
        tickSize={instrumentBySymbol(pane.symbol)?.tickSize}
        onUpdatePositionRisk={(id, updates) => updatePositionRisk(pane.symbol, id, updates)}
        onUpdatePendingOrderPrice={(id, price) => updatePendingOrder(pane.symbol, id, { price })}
      />
    </div>
  );
}
