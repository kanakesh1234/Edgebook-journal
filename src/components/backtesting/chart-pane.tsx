"use client";

import { useCallback, useMemo, useState } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import type { ChartPaneConfig } from "@/lib/backtesting/layouts";
import type { DrawingObject } from "@/lib/backtesting/types";
import { useBacktest } from "@/lib/backtesting/store";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import {
  buildProjectedTimeframeBase,
  candleIdxAtOrBefore,
  sliceProjectedCandles,
  timeframeToSeconds,
} from "@/lib/backtesting/engine/candle-aggregator";
import { uid } from "@/lib/utils";
import {
  buildVirtualAutoDrawings,
  extractConceptIdFromVirtualId,
} from "@/lib/concept-engine/auto-mark";
import { useAutoMarkStore } from "@/lib/concept-engine/auto-mark-store";
import { DEFAULT_CONCEPT_ENGINE_CONFIG } from "@/lib/concept-engine/config";
import { evaluateConceptEngineCached, evaluateSmtSuiteCached } from "@/lib/concept-engine/eval-cache";
import { computeAtrAtReplay, selectCleanChartConcepts } from "@/lib/concept-engine/importance";
import { findCorrelatedSymbol } from "@/lib/concept-engine/detectors/smt";
import { countPastExamples, findAnotherExample } from "@/lib/concept-engine/mentor-knowledge";
import {
  rankSmtConceptsForDisplay,
  rankSmtReactionsForDisplay,
} from "@/lib/concept-engine/smt-feedback";
import { useSmtFeedback } from "@/lib/concept-engine/smt-feedback-store";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "@/lib/concept-engine/types";
import BacktestChart from "./chart";
import { emitChartCommand } from "./chart-bus";
import ConceptLearnPopover from "./concept-engine/concept-learn-popover";
import PracticeBar from "./concept-engine/practice-bar";
import type { SmtFeedbackSubmitPayload } from "./concept-engine/smt-feedback-controls";
import SmtFeedbackStrip from "./concept-engine/smt-feedback-strip";

const EMPTY_CANDLES: CandleData[] = [];
const EMPTY_CONCEPTS: ConceptObject[] = [];
const EMPTY_REACTIONS: ReactionEvent[] = [];
const EMPTY_DRAWINGS: DrawingObject[] = [];

const ALWAYS_KEEP_TYPES = new Set([
  "fpfvg",
  "rth_org_gap",
  "suspension_block",
  "pdh",
  "pdl",
  "pwh",
  "pwl",
  "pwc",
  "pdc",
  "ny_high",
  "ny_low",
  "session_high",
  "session_low",
  "lookback_high",
  "lookback_low",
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
  const allCandlesMap = useBacktest((s) => s.allCandles);
  const loadedInstruments = useBacktest((s) => s.instruments);
  const panes = useBacktest((s) => s.panes);
  const userDrawings = useBacktest((s) => s.drawings[pane.symbol]) ?? EMPTY_DRAWINGS;

  // Resolve paired correlated instrument for SMT (MNQ<->MES, NQ<->ES, YM<->RTY, etc.)
  const peerSymbol = useMemo(() => {
    const syms = Array.from(
      new Set([
        ...panes.map((p) => p.symbol).filter(Boolean),
        ...loadedInstruments,
        ...Object.keys(allCandlesMap),
      ]),
    );
    const partner = findCorrelatedSymbol(pane.symbol, syms);
    if (!partner) return null;
    return (allCandlesMap[partner]?.length ?? 0) > 0 ? partner : null;
  }, [pane.symbol, panes, loadedInstruments, allCandlesMap]);

  const peerBase1m = useBacktest((s) => (peerSymbol ? s.allCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const peerHist1m = useBacktest((s) => (peerSymbol ? s.historyCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const peerHourlyHist = useBacktest((s) => (peerSymbol ? s.hourlyHistoryCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const peerDailyHist = useBacktest((s) => (peerSymbol ? s.dailyHistoryCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;

  const conceptEnabled = useConceptEngineUI((s) => s.enabled);
  const conceptProfile = useConceptEngineUI((s) => s.profile);
  const conceptCleanMode = useConceptEngineUI((s) => s.cleanMode);
  const conceptMode = useConceptEngineUI((s) => s.mode);
  const practiceRevealed = useConceptEngineUI((s) => s.practiceRevealed);
  const setPracticeRevealed = useConceptEngineUI((s) => s.setPracticeRevealed);
  const conceptDensity = useConceptEngineUI((s) => s.density);
  const showReactionNotes = useConceptEngineUI((s) => s.showReactionNotes);
  const conceptCategories = useConceptEngineUI((s) => s.categories);
  const conceptTimeframes = useConceptEngineUI((s) => s.timeframes);
  const showSwept = useConceptEngineUI((s) => s.showSwept);
  const showUnqualifiedFpfvg = useConceptEngineUI((s) => s.showUnqualifiedFpfvg);

  const smtFeedbackProfile = useSmtFeedback((s) => s.profile);
  const recordSmtFeedback = useSmtFeedback((s) => s.recordFeedback);
  const resetSmtFeedback = useSmtFeedback((s) => s.resetFeedback);

  const autoMarkSidecar = useAutoMarkStore((s) => s.sidecar);
  const adoptConcept = useAutoMarkStore((s) => s.adoptConcept);
  const deleteConcept = useAutoMarkStore((s) => s.deleteConcept);
  const deleteAdoptedDrawing = useAutoMarkStore((s) => s.deleteAdoptedDrawing);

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
  const ceBase5m = useMemo(
    () => (conceptEnabled ? buildProjectedTimeframeBase(base1m, hist1m, dailyHist, "5m", hourlyHist) : null),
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

  // Peer MTF bases for SMT (built only when Concept Engine is enabled AND a correlated peer exists)
  const smtActive = conceptEnabled && Boolean(peerSymbol) && conceptCategories.smt;
  const peerCe1m = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "1m", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
  );
  const peerCe5m = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "5m", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
  );
  const peerCe15m = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "15m", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
  );
  const peerCe1h = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "1h", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
  );
  const peerCe4h = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "4h", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
  );
  const peerCe1D = useMemo(
    () => (smtActive ? buildProjectedTimeframeBase(peerBase1m, peerHist1m, peerDailyHist, "1D", peerHourlyHist) : null),
    [smtActive, peerBase1m, peerHist1m, peerDailyHist, peerHourlyHist],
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
  const paneBarSec = timeframeToSeconds(pane.timeframe);

  const {
    visibleConcepts,
    visibleReactions,
    allSnapshotConcepts,
    allSnapshotReactions,
    conceptStats,
    smtHiddenCount,
  } = useMemo(() => {
    if (!overlayVisible || currentTime <= 0) {
      return {
        visibleConcepts: EMPTY_CONCEPTS,
        visibleReactions: EMPTY_REACTIONS,
        allSnapshotConcepts: EMPTY_CONCEPTS,
        allSnapshotReactions: EMPTY_REACTIONS,
        conceptStats: { visibleCount: 0, totalDetected: 0 },
        smtHiddenCount: 0,
      };
    }
    const candlesByTimeframe: Partial<Record<ConceptTimeframe, readonly CandleData[]>> = {};
    if (ceBase1m) candlesByTimeframe["1m"] = sliceProjectedCandles(ceBase1m, currentTime).slice(-1600);
    if (ceBase5m) candlesByTimeframe["5m"] = sliceProjectedCandles(ceBase5m, currentTime).slice(-400);
    if (ceBase15m) candlesByTimeframe["15m"] = sliceProjectedCandles(ceBase15m, currentTime).slice(-300);
    if (ceBase1h) candlesByTimeframe["1h"] = sliceProjectedCandles(ceBase1h, currentTime).slice(-240);
    if (ceBase4h) candlesByTimeframe["4h"] = sliceProjectedCandles(ceBase4h, currentTime).slice(-120);
    if (ceBase1D) candlesByTimeframe["1D"] = sliceProjectedCandles(ceBase1D, currentTime).slice(-75);

    const snap = evaluateConceptEngineCached({
      symbol: pane.symbol,
      candlesByTimeframe,
      replayTime: currentTime,
      tickSize,
    });

    const combinedConcepts: ConceptObject[] = [...snap.concepts];
    const combinedReactions: ReactionEvent[] = [...snap.reactions];

    // Step C: Dual-instrument ES vs NQ SMT divergence (projected onto this pane)
    if (peerSymbol && conceptCategories.smt) {
      const peerByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> = {};
      if (peerCe1m) peerByTf["1m"] = sliceProjectedCandles(peerCe1m, currentTime).slice(-1600);
      if (peerCe5m) peerByTf["5m"] = sliceProjectedCandles(peerCe5m, currentTime).slice(-400);
      if (peerCe15m) peerByTf["15m"] = sliceProjectedCandles(peerCe15m, currentTime).slice(-300);
      if (peerCe1h) peerByTf["1h"] = sliceProjectedCandles(peerCe1h, currentTime).slice(-240);
      if (peerCe4h) peerByTf["4h"] = sliceProjectedCandles(peerCe4h, currentTime).slice(-120);
      if (peerCe1D) peerByTf["1D"] = sliceProjectedCandles(peerCe1D, currentTime).slice(-75);

      const smtSuite = evaluateSmtSuiteCached(
        pane.symbol,
        peerSymbol,
        candlesByTimeframe,
        peerByTf,
        currentTime,
      );
      combinedConcepts.push(...smtSuite.primaryConcepts);
      combinedReactions.push(...smtSuite.primaryReactions);
    }

    const preset = DEFAULT_CONCEPT_ENGINE_CONFIG.density[conceptDensity];
    const candles1mSlice = candlesByTimeframe["1m"] ?? EMPTY_CANDLES;
    const currentPrice = candles1mSlice.at(-1)?.close ?? chartCandles.at(-1)?.close ?? NaN;
    const atr1m = computeAtrAtReplay(candles1mSlice.length > 1 ? candles1mSlice : chartCandles, 14);

    const filtered = combinedConcepts.filter((c) => {
      if (!conceptCategories[c.category]) return false;
      // HARD RULE: SMT in 1m or higher timeframe stays eligible even when 5m TF toggle is off
      if (c.type !== "smt_divergence" && !conceptTimeframes[c.timeframe]) {
        return false;
      }
      if (conceptCleanMode !== "show_all" && !preset.show1mMitigationBlocks && c.type === "mitigation_block" && c.timeframe === "1m") {
        return false;
      }
      if (!showSwept && (c.status === "swept" || c.status === "mitigated")) {
        return false;
      }
      if (!showUnqualifiedFpfvg && c.type === "fpfvg" && c.qualified === false) {
        return false;
      }
      return true;
    });

    let pruned: ConceptObject[];
    let hiddenSmt = 0;
    if (conceptProfile === "my_setup") {
      const cleanRes = selectCleanChartConcepts({
        concepts: filtered,
        currentPrice,
        atr: atr1m,
        replayTime: currentTime,
        profile: conceptProfile,
        viewMode: conceptCleanMode,
        selectedConceptId,
      });
      pruned = cleanRes.visible;
      hiddenSmt = cleanRes.stats.smtFilteredToLogCount;
    } else if (conceptCleanMode === "show_all") {
      pruned = filtered;
    } else {
      const bucketCounts = new Map<string, number>();
      const byRecency = [...filtered].sort((a, b) => b.startTime - a.startTime);
      pruned = [];
      for (const c of byRecency) {
        if (ALWAYS_KEEP_TYPES.has(c.type) || c.type === "smt_divergence") {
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
    }

    // Ensure any currently selected past example stays rendered on chart
    if (selectedConceptId && !pruned.some((c) => c.id === selectedConceptId)) {
      const selectedObj = combinedConcepts.find((c) => c.id === selectedConceptId);
      if (selectedObj) pruned.push(selectedObj);
    }

    const visibleIds = new Set(pruned.map((c) => c.id));
    const filteredReactions = combinedReactions.filter((r) => visibleIds.has(r.conceptId));
    const rankedConcepts = rankSmtConceptsForDisplay(pruned, smtFeedbackProfile);
    const conceptsById = new Map(rankedConcepts.map((c) => [c.id, c]));
    const rankedReactions = rankSmtReactionsForDisplay(
      filteredReactions,
      conceptsById,
      smtFeedbackProfile,
    );

    return {
      visibleConcepts: rankedConcepts,
      visibleReactions: rankedReactions,
      allSnapshotConcepts: combinedConcepts,
      allSnapshotReactions: combinedReactions,
      conceptStats: {
        visibleCount: rankedConcepts.length,
        totalDetected: combinedConcepts.length,
      },
      smtHiddenCount: hiddenSmt,
    };
  }, [
    overlayVisible,
    currentTime,
    ceBase1m,
    ceBase5m,
    ceBase15m,
    ceBase1h,
    ceBase4h,
    ceBase1D,
    peerSymbol,
    peerCe1m,
    peerCe5m,
    peerCe15m,
    peerCe1h,
    peerCe4h,
    peerCe1D,
    pane.symbol,
    tickSize,
    chartCandles,
    conceptProfile,
    conceptCleanMode,
    conceptCategories,
    conceptTimeframes,
    conceptDensity,
    showSwept,
    showUnqualifiedFpfvg,
    selectedConceptId,
    smtFeedbackProfile,
  ]);

  // Part 2: Build virtual editable auto-marked drawings (computed, never stored until touched)
  const autoMarkResult = useMemo(() => {
    if (!overlayVisible || currentTime <= 0) {
      return {
        virtualDrawings: EMPTY_DRAWINGS,
        handledConceptIds: new Set<string>(),
        metaByDrawingId: new Map(),
        conceptByDrawingId: new Map<string, ConceptObject>(),
      };
    }
    return buildVirtualAutoDrawings({
      concepts: visibleConcepts,
      allConcepts: allSnapshotConcepts,
      replayTime: currentTime,
      sidecar: autoMarkSidecar,
      userDrawings,
      profile: conceptProfile,
      viewMode: conceptCleanMode,
      barSec: paneBarSec,
    });
  }, [
    overlayVisible,
    currentTime,
    visibleConcepts,
    allSnapshotConcepts,
    autoMarkSidecar,
    userDrawings,
    conceptProfile,
    conceptCleanMode,
    paneBarSec,
  ]);

  const autoVisibleConceptIds = useMemo(() => {
    const out = new Set<string>();
    for (const c of autoMarkResult.conceptByDrawingId.values()) out.add(c.id);
    return out;
  }, [autoMarkResult]);

  const autoMarkStats = useMemo(() => {
    const smtVisibleCount = visibleConcepts.filter((c) => c.type === "smt_divergence").length;
    return {
      virtualCount: autoMarkResult.virtualDrawings.length,
      adoptedCount: Object.keys(autoMarkSidecar.adopted).length,
      deletedCount: autoMarkSidecar.deleted.length,
      smtVisibleCount,
      smtHiddenCount,
    };
  }, [autoMarkResult.virtualDrawings.length, autoMarkSidecar.adopted, autoMarkSidecar.deleted.length, visibleConcepts, smtHiddenCount]);

  // Adopt a virtual drawing into persistent v1 user drawings on first touch (move / resize / restyle / lock / coord-edit)
  const handleAdoptVirtual = useCallback(
    (virtualDrawing: DrawingObject, patch?: Partial<DrawingObject>): DrawingObject | null => {
      const stableId = extractConceptIdFromVirtualId(virtualDrawing.id);
      if (!stableId) return null;
      const adopted: DrawingObject = {
        ...virtualDrawing,
        ...(patch ?? {}),
        id: uid("drw"),
      };
      const st = useBacktest.getState();
      st.addDrawing(pane.symbol, adopted);
      adoptConcept(stableId, adopted.id);
      if (!adopted.hidden) st.selectDrawing(adopted.id);
      else st.selectDrawing(null);
      return adopted;
    },
    [pane.symbol, adoptConcept],
  );

  const handleDeleteVirtual = useCallback(
    (virtualId: string) => {
      const stableId = extractConceptIdFromVirtualId(virtualId);
      if (!stableId) return;
      deleteConcept(stableId);
    },
    [deleteConcept],
  );

  const handleDeleteUserDrawing = useCallback(
    (drawingId: string) => {
      deleteAdoptedDrawing(drawingId);
    },
    [deleteAdoptedDrawing],
  );

  const handleLearnDrawing = useCallback(
    (drawingId: string) => {
      const c = autoMarkResult.conceptByDrawingId.get(drawingId);
      if (!c) return;
      setSelectedConceptId(c.id);
      setSeenExampleIds([c.id]);
    },
    [autoMarkResult.conceptByDrawingId],
  );

  const hasLearnForDrawing = useCallback(
    (drawingId: string) => autoMarkResult.conceptByDrawingId.has(drawingId),
    [autoMarkResult.conceptByDrawingId],
  );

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

  const handleSmtFeedback = useCallback(
    (payload: SmtFeedbackSubmitPayload) => {
      recordSmtFeedback({
        sentiment: payload.sentiment,
        conceptId: payload.conceptId,
        timeframe: payload.timeframe,
        pairKey: payload.pairKey,
        replayTime: payload.replayTime,
        source: payload.source,
        reasons: payload.reasons,
        recencyScore: payload.recencyScore,
        proximityScore: payload.proximityScore,
      });
    },
    [recordSmtFeedback],
  );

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
        conceptCleanMode={conceptCleanMode}
        conceptStats={conceptStats}
        showReactionNotes={showReactionNotes}
        selectedConceptId={selectedConcept?.id ?? null}
        onSelectConcept={handleSelectConcept}
        replayTime={currentTime}
        smtFeedbackProfile={overlayVisible ? smtFeedbackProfile : null}
        virtualDrawings={autoMarkResult.virtualDrawings}
        autoMeta={autoMarkResult.metaByDrawingId}
        suppressedConceptIds={autoMarkResult.handledConceptIds}
        autoVisibleConceptIds={autoVisibleConceptIds}
        autoMarkStats={autoMarkStats}
        onAdoptVirtual={handleAdoptVirtual}
        onDeleteVirtual={handleDeleteVirtual}
        onDeleteUserDrawing={handleDeleteUserDrawing}
        onLearnDrawing={handleLearnDrawing}
        hasLearnForDrawing={hasLearnForDrawing}
        onLoadMoreHistory={handleLoadMoreHistory}
        onUpdatePositionRisk={handleUpdatePositionRisk}
        onUpdatePendingOrderPrice={handleUpdatePendingOrderPrice}
      />

      {overlayVisible && isActive && (
        <div className="pointer-events-none absolute bottom-9 left-14 z-20">
          <div className="pointer-events-auto">
            <SmtFeedbackStrip profile={smtFeedbackProfile} onReset={resetSmtFeedback} />
          </div>
        </div>
      )}

      {overlayVisible && isActive && conceptCategories.smt && !peerSymbol && (
        <div
          className="pointer-events-none absolute right-[84px] top-10 z-10 rounded-full border border-white/10 bg-[#0f131c]/85 px-2.5 py-1 text-[10.5px] font-medium text-slate-300 backdrop-blur-md"
          role="status"
        >
          Load a second instrument to see SMT
        </div>
      )}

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
          smtFeedbackProfile={smtFeedbackProfile}
          replayTime={currentTime}
          onSmtFeedback={handleSmtFeedback}
        />
      )}
    </div>
  );
}
