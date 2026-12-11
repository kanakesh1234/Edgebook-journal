"use client";

import { useCallback, useMemo } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import type { ChartPaneConfig } from "@/lib/backtesting/layouts";
import { useBacktest } from "@/lib/backtesting/store";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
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
  const hourlyHist = useBacktest((s) => s.hourlyHistoryCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const dailyHist = useBacktest((s) => s.dailyHistoryCandles[pane.symbol]) ?? EMPTY_CANDLES;
  const subBars = useBacktest((s) => s.subCandles[`${pane.symbol}:${pane.timeframe}`]) ?? EMPTY_CANDLES;
  const currentTime = useBacktest((s) => s.currentTime);
  const symbolLoading = useBacktest((s) => s.symbolLoading);

  const setActivePane = useBacktest((s) => s.setActivePane);
  const toggleExpandPane = useBacktest((s) => s.toggleExpandPane);
  const updatePositionRisk = useBacktest((s) => s.updatePositionRisk);
  const updatePendingOrder = useBacktest((s) => s.updatePendingOrder);
  const loadMoreHistory = useBacktest((s) => s.loadMoreHistory);

  const isSubMinute = timeframeToSeconds(pane.timeframe) < 60;
  const isLoading = Boolean(
    symbolLoading[pane.symbol] || (isSubMinute && symbolLoading[`${pane.symbol}:${pane.timeframe}`]),
  );

  const projectedBase = useMemo(
    () => (isSubMinute ? null : buildProjectedTimeframeBase(base1m, hist1m, dailyHist, pane.timeframe, hourlyHist)),
    [isSubMinute, base1m, hist1m, dailyHist, pane.timeframe, hourlyHist],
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
  const tickSize = useMemo(() => resolveInstrumentSpec(pane.symbol).tickSize, [pane.symbol]);

  const handleToggleExpand = useCallback(() => toggleExpandPane(pane.id), [toggleExpandPane, pane.id]);
  const handleFocusPane = useCallback(() => {
    if (!isActive) setActivePane(pane.id);
  }, [isActive, setActivePane, pane.id]);
  const handleUpdatePositionRisk = useCallback(
    (id: string, updates: { stopLoss?: number | null; takeProfit?: number | null }) =>
      updatePositionRisk(pane.symbol, id, updates),
    [updatePositionRisk, pane.symbol],
  );
  const handleUpdatePendingOrderPrice = useCallback(
    (id: string, price: number) => updatePendingOrder(pane.symbol, id, { price }),
    [updatePendingOrder, pane.symbol],
  );
  const handleLoadMoreHistory = useCallback(
    () => { void loadMoreHistory(pane.symbol, pane.timeframe); },
    [loadMoreHistory, pane.symbol, pane.timeframe],
  );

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
        onToggleExpand={handleToggleExpand}
        onFocusPane={handleFocusPane}
        timeframe={pane.timeframe}
        chartType={pane.chartType}
        scale={pane.scale}
        isLoading={isLoading}
        candles={chartCandles}
        allTimes={allTimes}
        symbol={pane.symbol}
        anchorTime={anchorTime}
        tickSize={tickSize}
        onLoadMoreHistory={handleLoadMoreHistory}
        onUpdatePositionRisk={handleUpdatePositionRisk}
        onUpdatePendingOrderPrice={handleUpdatePendingOrderPrice}
      />
    </div>
  );
}
