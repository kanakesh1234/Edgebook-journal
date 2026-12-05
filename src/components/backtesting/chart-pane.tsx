"use client";

import { useMemo } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import type { ChartPaneConfig } from "@/lib/backtesting/layouts";
import { useBacktest } from "@/lib/backtesting/store";
import { INSTRUMENTS, instrumentBySymbol } from "@/lib/backtesting/instruments";
import {
  buildProjectedTimeframeBase,
  candleIdxAtOrBefore,
  sliceProjectedCandles,
  timeframeToSeconds,
} from "@/lib/backtesting/engine/candle-aggregator";
import BacktestChart from "./chart";

const EMPTY_CANDLES: CandleData[] = [];

interface Props {
  pane: ChartPaneConfig;
  isMulti: boolean;
  isActive: boolean;
  isExpanded?: boolean;
  isHidden?: boolean;
}

export default function ChartPane({
  pane,
  isMulti,
  isActive,
  isExpanded = false,
  isHidden = false,
}: Props) {
  const base1m = useBacktest((s) => s.allCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const hist1m = useBacktest((s) => s.historyCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const dailyHist = useBacktest((s) => s.dailyHistoryCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const subBars = useBacktest((s) => s.subCandles[`${pane.symbol}:${pane.timeframe}`]) ?? EMPTY_CANDLES;
  const currentTime = useBacktest((s) => s.currentTime);
  const instruments = useBacktest((s) => s.instruments);
  const symbolLoading = useBacktest((s) => s.symbolLoading);

  const setActivePane = useBacktest((s) => s.setActivePane);
  const updatePane = useBacktest((s) => s.updatePane);
  const toggleExpandPane = useBacktest((s) => s.toggleExpandPane);
  const updatePositionRisk = useBacktest((s) => s.updatePositionRisk);
  const updatePendingOrder = useBacktest((s) => s.updatePendingOrder);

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

  return (
    <div
      className={`tv-pane${isMulti && !isExpanded ? " is-multi" : ""}${isActive ? " is-active" : ""}${isHidden ? " is-pane-hidden" : ""}`}
      aria-hidden={isHidden || undefined}
    >
      <BacktestChart
        paneId={pane.id}
        isActive={isActive}
        isMulti={isMulti}
        isExpanded={isExpanded}
        symbolChoices={symbolChoices}
        onToggleExpand={() => toggleExpandPane(pane.id)}
        onPaneChange={(patch) => updatePane(pane.id, patch)}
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
