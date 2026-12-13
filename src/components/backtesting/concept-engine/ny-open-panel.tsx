"use client";

import { useMemo, useState } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import {
  buildProjectedTimeframeBase,
  sliceProjectedCandles,
} from "@/lib/backtesting/engine/candle-aggregator";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { useBacktest } from "@/lib/backtesting/store";
import { findCorrelatedSymbol } from "@/lib/concept-engine/detectors/smt";
import { evaluateConceptEngineCached, evaluateSmtSuiteCached } from "@/lib/concept-engine/eval-cache";
import {
  evaluateNyOpenChecklist,
  type ChecklistStepStatus,
} from "@/lib/concept-engine/ny-open-checklist";
import {
  evaluateClosedTradeReview,
  evaluateLiveTradeCoaching,
} from "@/lib/concept-engine/trade-coach";
import type { ConceptTimeframe } from "@/lib/concept-engine/types";
import { useSmtFeedback } from "@/lib/concept-engine/smt-feedback-store";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import SmtFeedbackControls, { type SmtFeedbackSubmitPayload } from "./smt-feedback-controls";
import SmtFeedbackStrip from "./smt-feedback-strip";

const EMPTY_CANDLES: CandleData[] = [];

function statusBadge(status: ChecklistStepStatus) {
  switch (status) {
    case "met":
      return {
        label: "MET",
        cls: "bg-emerald-500/15 text-emerald-400 border-emerald-500/30",
        dot: "bg-emerald-400",
      };
    case "waiting":
      return {
        label: "WAIT",
        cls: "bg-amber-500/15 text-amber-300 border-amber-500/30",
        dot: "bg-amber-400",
      };
    case "failed":
      return {
        label: "FAIL",
        cls: "bg-rose-500/15 text-rose-400 border-rose-500/30",
        dot: "bg-rose-400",
      };
    default:
      return {
        label: "SOON",
        cls: "bg-slate-500/15 text-slate-400 border-slate-500/25",
        dot: "bg-slate-500",
      };
  }
}

interface Props {
  compact?: boolean;
  onClose: () => void;
}

export default function NyOpenPanel({ compact = false, onClose }: Props) {
  const activeInstrument = useBacktest((s) => s.activeInstrument);
  const panes = useBacktest((s) => s.panes);
  const instruments = useBacktest((s) => s.instruments);
  const allCandlesMap = useBacktest((s) => s.allCandles);
  const currentTime = useBacktest((s) => s.currentTime);
  const openPositions = useBacktest((s) => s.openPositions);
  const closedTrades = useBacktest((s) => s.closedTrades);

  const conceptEnabled = useConceptEngineUI((s) => s.enabled);
  const conceptMode = useConceptEngineUI((s) => s.mode);
  const practiceRevealed = useConceptEngineUI((s) => s.practiceRevealed);
  const smtFeedbackProfile = useSmtFeedback((s) => s.profile);
  const recordSmtFeedback = useSmtFeedback((s) => s.recordFeedback);
  const resetSmtFeedback = useSmtFeedback((s) => s.resetFeedback);
  const handleSmtFeedback = (payload: SmtFeedbackSubmitPayload) => {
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
  };

  const [dismissedTradeId, setDismissedTradeId] = useState<string | null>(null);

  const primarySymbol = activeInstrument || panes[0]?.symbol || "MNQ";

  const peerSymbol = useMemo(() => {
    const syms = Array.from(
      new Set([
        ...panes.map((p) => p.symbol).filter(Boolean),
        ...instruments,
        ...Object.keys(allCandlesMap),
      ]),
    );
    const partner = findCorrelatedSymbol(primarySymbol, syms);
    if (!partner) return null;
    return (allCandlesMap[partner]?.length ?? 0) > 0 ? partner : null;
  }, [primarySymbol, panes, instruments, allCandlesMap]);

  const pBase1m = useBacktest((s) => s.allCandles[primarySymbol]) ?? EMPTY_CANDLES;
  const pHist1m = useBacktest((s) => s.historyCandles[primarySymbol]) ?? EMPTY_CANDLES;
  const pHourly = useBacktest((s) => s.hourlyHistoryCandles[primarySymbol]) ?? EMPTY_CANDLES;
  const pDaily = useBacktest((s) => s.dailyHistoryCandles[primarySymbol]) ?? EMPTY_CANDLES;

  const cBase1m = useBacktest((s) => (peerSymbol ? s.allCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const cHist1m = useBacktest((s) => (peerSymbol ? s.historyCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const cHourly = useBacktest((s) => (peerSymbol ? s.hourlyHistoryCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;
  const cDaily = useBacktest((s) => (peerSymbol ? s.dailyHistoryCandles[peerSymbol] : undefined)) ?? EMPTY_CANDLES;

  const pProj1m = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "1m", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);
  const pProj5m = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "5m", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);
  const pProj15m = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "15m", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);
  const pProj1h = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "1h", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);
  const pProj4h = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "4h", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);
  const pProj1D = useMemo(() => (conceptEnabled ? buildProjectedTimeframeBase(pBase1m, pHist1m, pDaily, "1D", pHourly) : null), [conceptEnabled, pBase1m, pHist1m, pDaily, pHourly]);

  const cProj1m = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "1m", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);
  const cProj5m = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "5m", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);
  const cProj15m = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "15m", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);
  const cProj1h = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "1h", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);
  const cProj4h = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "4h", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);
  const cProj1D = useMemo(() => (conceptEnabled && peerSymbol ? buildProjectedTimeframeBase(cBase1m, cHist1m, cDaily, "1D", cHourly) : null), [conceptEnabled, peerSymbol, cBase1m, cHist1m, cDaily, cHourly]);

  const primaryTick = useMemo(() => resolveInstrumentSpec(primarySymbol).tickSize, [primarySymbol]);
  const peerTick = useMemo(() => (peerSymbol ? resolveInstrumentSpec(peerSymbol).tickSize : primaryTick), [peerSymbol, primaryTick]);

  const { checklist, curPrimaryPrice, curPeerPrice } = useMemo(() => {
    if (!conceptEnabled || currentTime <= 0) {
      return { checklist: null, curPrimaryPrice: 0, curPeerPrice: 0 };
    }
    const pByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> = {};
    if (pProj1m) pByTf["1m"] = sliceProjectedCandles(pProj1m, currentTime).slice(-1600);
    if (pProj5m) pByTf["5m"] = sliceProjectedCandles(pProj5m, currentTime).slice(-400);
    if (pProj15m) pByTf["15m"] = sliceProjectedCandles(pProj15m, currentTime).slice(-300);
    if (pProj1h) pByTf["1h"] = sliceProjectedCandles(pProj1h, currentTime).slice(-240);
    if (pProj4h) pByTf["4h"] = sliceProjectedCandles(pProj4h, currentTime).slice(-120);
    if (pProj1D) pByTf["1D"] = sliceProjectedCandles(pProj1D, currentTime).slice(-60);

    const primarySnapshot = evaluateConceptEngineCached({
      symbol: primarySymbol,
      candlesByTimeframe: pByTf,
      replayTime: currentTime,
      tickSize: primaryTick,
    });

    let peerByTf: Partial<Record<ConceptTimeframe, readonly CandleData[]>> | null = null;
    let peerSnapshot = null;
    if (peerSymbol) {
      peerByTf = {};
      if (cProj1m) peerByTf["1m"] = sliceProjectedCandles(cProj1m, currentTime).slice(-1600);
      if (cProj5m) peerByTf["5m"] = sliceProjectedCandles(cProj5m, currentTime).slice(-400);
      if (cProj15m) peerByTf["15m"] = sliceProjectedCandles(cProj15m, currentTime).slice(-300);
      if (cProj1h) peerByTf["1h"] = sliceProjectedCandles(cProj1h, currentTime).slice(-240);
      if (cProj4h) peerByTf["4h"] = sliceProjectedCandles(cProj4h, currentTime).slice(-120);
      if (cProj1D) peerByTf["1D"] = sliceProjectedCandles(cProj1D, currentTime).slice(-60);

      peerSnapshot = evaluateConceptEngineCached({
        symbol: peerSymbol,
        candlesByTimeframe: peerByTf,
        replayTime: currentTime,
        tickSize: peerTick,
      });
    }

    const smtSuite = evaluateSmtSuiteCached(
      primarySymbol,
      peerSymbol,
      pByTf,
      peerByTf,
      currentTime,
    );

    const p1m = pByTf["1m"] ?? EMPTY_CANDLES;
    const c1m = peerByTf?.["1m"] ?? EMPTY_CANDLES;

    const evaluated = evaluateNyOpenChecklist({
      primarySymbol,
      peerSymbol,
      primarySnapshot,
      peerSnapshot,
      smtSuite,
      primary1mCandles: p1m,
      peer1mCandles: c1m,
      replayTime: currentTime,
      tickSize: primaryTick,
      peerTickSize: peerTick,
    });

    return {
      checklist: evaluated,
      curPrimaryPrice: p1m[p1m.length - 1]?.close ?? 0,
      curPeerPrice: c1m[c1m.length - 1]?.close ?? 0,
    };
  }, [
    conceptEnabled,
    currentTime,
    primarySymbol,
    peerSymbol,
    primaryTick,
    peerTick,
    pProj1m,
    pProj5m,
    pProj15m,
    pProj1h,
    pProj4h,
    pProj1D,
    cProj1m,
    cProj5m,
    cProj15m,
    cProj1h,
    cProj4h,
    cProj1D,
  ]);

  // Step E: Live trade coaching for active position
  const activePos = openPositions[0] ?? null;
  const liveCoaching = useMemo(() => {
    if (!activePos || !checklist) return null;
    const px = activePos.symbol === peerSymbol ? curPeerPrice : curPrimaryPrice;
    return evaluateLiveTradeCoaching(activePos, px || activePos.entryPrice, checklist);
  }, [activePos, checklist, peerSymbol, curPeerPrice, curPrimaryPrice]);

  // Step E: Short review for the most recently closed trade (aggregates partial-exit legs)
  const lastClosed = closedTrades.length > 0 ? closedTrades[closedTrades.length - 1] : null;
  const closedReview = useMemo(() => {
    if (!lastClosed || lastClosed.id === dismissedTradeId || !checklist) return null;
    return evaluateClosedTradeReview(lastClosed, checklist, undefined, closedTrades);
  }, [lastClosed, closedTrades, dismissedTradeId, checklist]);

  if (!conceptEnabled || !checklist) return null;

  // In Practice mode before Reveal, keep checklist answers hidden so nothing is spoiled
  const hiddenForPractice = conceptMode === "practice" && !practiceRevealed;

  const gradeBadge =
    checklist.grade === "A++"
      ? "bg-amber-400/20 text-amber-300 border-amber-400/40"
      : checklist.grade === "A"
        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/35"
        : checklist.overallStatus === "no_valid_setup"
          ? "bg-rose-500/15 text-rose-300 border-rose-500/30"
          : "bg-sky-500/15 text-sky-300 border-sky-500/30";

  const gradeText =
    checklist.grade !== "NONE"
      ? checklist.grade
      : checklist.overallStatus === "no_valid_setup"
        ? "NO SETUP"
        : checklist.overallStatus === "settling"
          ? "SETTLE"
          : checklist.overallStatus === "pre_open"
            ? "PRE-OPEN"
            : "SCAN";

  return (
    <section
      aria-label="Guided NY 9:30 Open Checklist"
      className={
        compact
          ? "fixed inset-x-2 bottom-14 z-30 max-h-[56vh] overflow-y-auto rounded-2xl border border-white/12 bg-[#0d111a]/95 p-3 text-slate-100 shadow-2xl backdrop-blur-xl"
          : "flex h-full w-full min-w-0 flex-col overflow-y-auto bg-[#0d111a]/95 p-3 text-slate-100 backdrop-blur-xl"
      }
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[12px] font-semibold tracking-tight text-slate-100">
              NY 9:30 Checklist
            </span>
            {!hiddenForPractice && (
              <span className={`rounded-full border px-1.5 py-0.5 text-[9.5px] font-semibold tracking-wide ${gradeBadge}`}>
                {gradeText}
              </span>
            )}
          </div>
          <p className="mt-0.5 truncate text-[10.5px] text-slate-400">
            {primarySymbol}
            {peerSymbol ? ` ↔ ${peerSymbol}` : " · Single instrument"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close NY 9:30 Checklist"
          className="rounded-md px-1.5 py-0.5 text-[12px] text-slate-400 hover:bg-white/10 hover:text-slate-100"
        >
          ✕
        </button>
      </div>

      {hiddenForPractice ? (
        <div className="mt-3 rounded-xl border border-amber-400/25 bg-amber-500/10 p-3 text-[11px] text-amber-200">
          Practice Mode active — mark your own NY 9:30 bias, SMT, and entry first, then click{" "}
          <b>Reveal &amp; Compare</b>.
        </div>
      ) : (
        <>
          {/* Headline Status */}
          <div className="mt-2.5 rounded-xl border border-white/10 bg-white/[0.03] px-2.5 py-2">
            <div className="text-[11.5px] font-semibold text-slate-100">{checklist.headline}</div>
            {checklist.noSetupReason && (
              <p className="mt-1 text-[10.5px] leading-snug text-rose-300/90">
                {checklist.noSetupReason}
              </p>
            )}
            {checklist.htfConflictSummary && (
              <div className="mt-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] leading-snug text-amber-200">
                <b>HTF SMT Conflict:</b> {checklist.htfConflictSummary}
              </div>
            )}
            {checklist.primarySmtRef && (
              <div className="mt-2">
                <SmtFeedbackControls
                  conceptId={checklist.primarySmtRef.conceptId}
                  timeframe={checklist.primarySmtRef.timeframe}
                  pairKey={checklist.primarySmtRef.pairKey}
                  replayTime={currentTime}
                  source="ny_checklist_grade"
                  recencyScore={checklist.primarySmtRef.recencyScore}
                  proximityScore={checklist.primarySmtRef.proximityScore}
                  compact
                  onSubmit={handleSmtFeedback}
                />
              </div>
            )}
            {smtFeedbackProfile.events.length > 0 && (
              <div className="mt-2">
                <SmtFeedbackStrip profile={smtFeedbackProfile} onReset={resetSmtFeedback} compact />
              </div>
            )}
          </div>

          {/* 6 Guided Steps */}
          <ol className="mt-2.5 space-y-1.5">
            {checklist.steps.map((st) => {
              const badge = statusBadge(st.status);
              return (
                <li
                  key={st.number}
                  className="rounded-xl border border-white/8 bg-white/[0.025] px-2.5 py-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-200">
                      {st.number}. {st.title}
                    </span>
                    <span className={`shrink-0 rounded-full border px-1.5 py-0.5 text-[9px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[10.5px] leading-snug text-slate-300">{st.reason}</p>
                  {st.details && st.details.length > 0 && (
                    <ul className="mt-1 space-y-0.5 border-t border-white/6 pt-1 text-[10px] text-slate-400">
                      {st.details.map((d, idx) => (
                        <li key={idx} className="truncate">
                          · {d}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>

          {/* Step E: Live Trade Management Coaching */}
          {liveCoaching && (
            <div className="mt-3 rounded-xl border border-sky-400/30 bg-sky-500/10 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-sky-200">
                  Live Coach · {liveCoaching.symbol} {liveCoaching.side.toUpperCase()}
                </span>
                {liveCoaching.liveR !== null && (
                  <span
                    className={`font-mono text-[10.5px] font-semibold ${
                      liveCoaching.liveR >= 0 ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {liveCoaching.liveR >= 0 ? "+" : ""}
                    {liveCoaching.liveR.toFixed(2)}R
                  </span>
                )}
              </div>
              <p className="mt-1 text-[10.5px] text-slate-200">{liveCoaching.stopNote}</p>
              <div className="mt-1.5 flex flex-wrap gap-2 font-mono text-[10px] text-slate-300">
                <span>
                  SL: {liveCoaching.actualStop !== null ? liveCoaching.actualStop.toFixed(2) : "None"}
                </span>
                {liveCoaching.plannedRR !== null && (
                  <span>Plan R:R: {liveCoaching.plannedRR.toFixed(1)}R</span>
                )}
              </div>
              {liveCoaching.partials.length > 0 && (
                <div className="mt-1.5 border-t border-white/10 pt-1.5">
                  <div className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-400">
                    Suggested Partials (you set size)
                  </div>
                  <div className="mt-1 space-y-0.5 text-[10px]">
                    {liveCoaching.partials.map((p) => (
                      <div key={p.conceptId} className="flex items-center justify-between text-slate-200">
                        <span className={p.reached ? "text-emerald-300 line-through" : ""}>
                          {p.reached ? "✓ " : "○ "}
                          {p.label}
                        </span>
                        <span className="font-mono text-slate-300">
                          {p.price.toFixed(2)} ({p.rr.toFixed(1)}R)
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step E: Post-Trade Short Review */}
          {closedReview && (
            <div className="mt-3 rounded-xl border border-violet-400/30 bg-violet-500/10 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-violet-200">
                  Trade Review · {closedReview.planFollowed}
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedTradeId(closedReview.tradeId)}
                  className="text-[10px] text-slate-400 hover:text-slate-100"
                >
                  Dismiss
                </button>
              </div>
              <p className="mt-1 text-[10.5px] font-medium text-slate-100">{closedReview.summary}</p>
              <ul className="mt-1.5 space-y-0.5 text-[10px] text-slate-300">
                <li>· <b>Entry:</b> {closedReview.entryVerdict}</li>
                <li>· <b>Stop:</b> {closedReview.stopVerdict}</li>
                <li>· <b>Partials:</b> {closedReview.partialsVerdict}</li>
                {closedReview.rrAchieved !== null && (
                  <li>
                    · <b>R:R Achieved:</b>{" "}
                    {closedReview.rrAchieved >= 0 ? "+" : ""}
                    {closedReview.rrAchieved.toFixed(2)}R
                  </li>
                )}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
