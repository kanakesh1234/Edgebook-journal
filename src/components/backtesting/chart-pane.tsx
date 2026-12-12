"use client";

import { useCallback, useMemo, useState } from "react";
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
import { DEFAULT_CONCEPT_ENGINE_CONFIG } from "@/lib/concept-engine/config";
import { evaluateConceptEngine } from "@/lib/concept-engine/engine";
import { countPastExamples, findAnotherExample } from "@/lib/concept-engine/mentor-knowledge";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "@/lib/concept-engine/types";
import BacktestChart from "./chart";
import { emitChartCommand } from "./chart-bus";
import ConceptLearnPopover from "./concept-engine/concept-learn-popover";
import PracticeBar from "./concept-engine/practice-bar";

const EMPTY_CANDLES: CandleData[] = [];
const EMPTY_CONCEPTS: ConceptObject[] = [];
const EMPTY_REACTIONS: ReactionEvent[] = [];

const ALWAYS_KEEP_TYPES = new Set([
  "fpfvg",
  "rth_org_gap",
  "suspension_block",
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
  "ny_open_930",
  "settle_window",
  "opening_range",
  "session_am",
  "session_lunch",
  "session_pm",
]);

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

  const conceptEnabled = useConceptEngineUI((s) => s.enabled);
  const conceptMode = useConceptEngineUI((s) => s.mode);
  const practiceRevealed = useConceptEngineUI((s) => s.practiceRevealed);
  const setPracticeRevealed = useConceptEngineUI((s) => s.setPracticeRevealed);
  const conceptDensity = useConceptEngineUI((s) => s.density);
  const showReactionNotes = useConceptEngineUI((s) => s.showReactionNotes);
  const conceptCategories = useConceptEngineUI((s) => s.categories);
  const conceptTimeframes = useConceptEngineUI((s) => s.timeframes);
  const showSwept = useConceptEngineUI((s) => s.showSwept);
  const showUnqualifiedFpfvg = useConceptEngineUI((s) => s.showUnqualifiedFpfvg);

  // In Practice mode, hide overlays until trader clicks "Reveal & Compare"
  const overlayVisible = conceptEnabled && (conceptMode === "learn" || practiceRevealed);

  const [selectedConceptId, setSelectedConceptId] = useState<string | null>(null);
  const [seenExampleIds, setSeenExampleIds] = useState<string[]>([]);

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

  // Pre-build MTF bases for Concept Engine only when enabled (zero overhead in v1 mode)
  const ceBase1m = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "1m", hourlyHist) : null),
    [conceptEnabled, base1m, hist1m, dailyHist, hourlyHist],
  );
  const ceBase15m = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "15m", hourlyHist) : null),
    [conceptEnabled, base1m, hist1m, dailyHist, hourlyHist],
  );
  const ceBase1h = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "1h", hourlyHist) : null),
    [conceptEnabled, base1m, hist1m, dailyHist, hourlyHist],
  );
  const ceBase4h = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "4h", hourlyHist) : null),
    [conceptEnabled, base1m, hist1m, dailyHist, hourlyHist],
  );
  const ceBase1D = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "1D", hourlyHist) : null),
    [conceptEnabled, base1m, hist1m, dailyHist, hourlyHist],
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

  const { visibleConcepts, visibleReactions, allSnapshotConcepts, allSnapshotReactions } = useMemo(() => {
    if (!overlayVisible || currentTime <= 0) {
      return {
        visibleConcepts: EMPTY_CONCEPTS,
        visibleReactions: EMPTY_REACTIONS,
        allSnapshotConcepts: EMPTY_CONCEPTS,
        allSnapshotReactions: EMPTY_REACTIONS,
      };
    }
    const candlesByTimeframe: Partial<Record<ConceptTimeframe, readonly CandleData[]>> = {};
    if (ceBase1m) candlesByTimeframe["1m"] = sliceProjectedCandles(ceBase1m, currentTime).slice(-1600);
    if (ceBase15m) candlesByTimeframe["15m"] = sliceProjectedCandles(ceBase15m, currentTime).slice(-300);
    if (ceBase1h) candlesByTimeframe["1h"] = sliceProjectedCandles(ceBase1h, currentTime).slice(-240);
    if (ceBase4h) candlesByTimeframe["4h"] = sliceProjectedCandles(ceBase4h, currentTime).slice(-120);
    if (ceBase1D) candlesByTimeframe["1D"] = sliceProjectedCandles(ceBase1D, currentTime).slice(-60);

    const snap = evaluateConceptEngine({
      symbol: pane.symbol,
      candlesByTimeframe,
      replayTime: currentTime,
      tickSize,
    });

    const filtered = snap.concepts.filter((c) => {
      if (!conceptCategories[c.category]) return false;
      if (!conceptTimeframes[c.timeframe]) return false;
      if (!showSwept && (c.status === "swept" || c.status === "mitigated")) {
        return false;
      }
      if (!showUnqualifiedFpfvg && c.type === "fpfvg" && c.qualified === false) {
        return false;
      }
      return true;
    });

    const preset = DEFAULT_CONCEPT_ENGINE_CONFIG.density[conceptDensity];
    const bucketCounts = new Map<string, number>();
    const byRecency = [...filtered].sort((a, b) => b.startTime - a.startTime);
    const pruned: ConceptObject[] = [];
    for (const c of byRecency) {
      if (ALWAYS_KEEP_TYPES.has(c.type)) {
        pruned.push(c);
        continue;
      }
      const key = `${c.timeframe}:${c.type}:${c.direction}`;
      const limit =
        c.type === "mss"
          ? preset.bucketLimitMss
          : c.timeframe === "1m"
            ? preset.bucketLimit1m
            : preset.bucketLimitHtf;
      const cur = bucketCounts.get(key) ?? 0;
      if (cur < limit) {
        bucketCounts.set(key, cur + 1);
        pruned.push(c);
      }
    }

    // Ensure any currently selected past example stays rendered on chart
    if (selectedConceptId && !pruned.some((c) => c.id === selectedConceptId)) {
      const selectedObj = snap.concepts.find((c) => c.id === selectedConceptId);
      if (selectedObj) pruned.push(selectedObj);
    }

    const visibleIds = new Set(pruned.map((c) => c.id));
    const filteredReactions = snap.reactions.filter((r) => visibleIds.has(r.conceptId));

    return {
      visibleConcepts: pruned,
      visibleReactions: filteredReactions,
      allSnapshotConcepts: snap.concepts,
      allSnapshotReactions: snap.reactions,
    };
  }, [
    overlayVisible,
    currentTime,
    ceBase1m,
    ceBase15m,
    ceBase1h,
    ceBase4h,
    ceBase1D,
    pane.symbol,
    tickSize,
    conceptCategories,
    conceptTimeframes,
    conceptDensity,
    showSwept,
    showUnqualifiedFpfvg,
    selectedConceptId,
  ]);

  const selectedConcept = useMemo(
    () => (overlayVisible && selectedConceptId ? allSnapshotConcepts.find((c) => c.id === selectedConceptId) ?? null : null),
    [overlayVisible, selectedConceptId, allSnapshotConcepts],
  );

  const selectedConceptReactions = useMemo(
    () => (selectedConcept ? allSnapshotReactions.filter((r) => r.conceptId === selectedConcept.id) : EMPTY_REACTIONS),
    [selectedConcept, allSnapshotReactions],
  );

  const pastExampleCount = useMemo(
    () => (selectedConcept ? countPastExamples(allSnapshotConcepts, selectedConcept, currentTime) : 0),
    [selectedConcept, allSnapshotConcepts, currentTime],
  );

  const handleSelectConcept = useCallback((concept: ConceptObject | null) => {
    setSelectedConceptId(concept ? concept.id : null);
    setSeenExampleIds(concept ? [concept.id] : []);
  }, []);

  const handleShowAnotherExample = useCallback(() => {
    if (!selectedConcept) return;
    const next = findAnotherExample(
      allSnapshotConcepts,
      selectedConcept,
      currentTime,
      new Set(seenExampleIds),
    );
    if (!next) return;
    setSelectedConceptId(next.id);
    setSeenExampleIds((prev) => (prev.includes(next.id) ? [next.id] : [...prev, next.id]));
    emitChartCommand({ type: "goto", time: next.startTime, paneId: pane.id });
  }, [selectedConcept, allSnapshotConcepts, currentTime, seenExampleIds, pane.id]);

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
        concepts={visibleConcepts}
        reactions={visibleReactions}
        conceptsEnabled={overlayVisible}
        conceptDensity={conceptDensity}
        showReactionNotes={showReactionNotes}
        selectedConceptId={selectedConcept?.id ?? null}
        onSelectConcept={handleSelectConcept}
        replayTime={currentTime}
        onLoadMoreHistory={handleLoadMoreHistory}
        onUpdatePositionRisk={handleUpdatePositionRisk}
        onUpdatePendingOrderPrice={handleUpdatePendingOrderPrice}
      />

      {conceptEnabled && conceptMode === "practice" && isActive && (
        <PracticeBar
          revealed={practiceRevealed}
          onToggleReveal={() => setPracticeRevealed(!practiceRevealed)}
        />
      )}

      {selectedConcept && (
        <ConceptLearnPopover
          concept={selectedConcept}
          reactions={selectedConceptReactions}
          pastExampleCount={pastExampleCount}
          onShowAnotherExample={handleShowAnotherExample}
          onClose={() => setSelectedConceptId(null)}
        />
      )}
    </div>
  );
}
