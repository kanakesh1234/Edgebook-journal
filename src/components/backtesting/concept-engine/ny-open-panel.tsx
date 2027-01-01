"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { CandleData } from "@/lib/backtesting/data/types";
import {
  buildProjectedTimeframeBase,
  sliceProjectedCandles,
} from "@/lib/backtesting/engine/candle-aggregator";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { useBacktest } from "@/lib/backtesting/store";
import { findCorrelatedSymbol } from "@/lib/concept-engine/detectors/smt";
import { evaluateConceptEngineCached, evaluateSmtSuiteCached } from "@/lib/concept-engine/eval-cache";
import { computeAtrAtReplay, selectCleanChartConcepts } from "@/lib/concept-engine/importance";
import {
  evaluateNyOpenChecklist,
  type ChecklistStepStatus,
} from "@/lib/concept-engine/ny-open-checklist";
import {
  smtTimeframeLabel,
  summarizeSmtFeedbackProfile,
  type SmtFeedbackReason,
  type SmtFeedbackSentiment,
} from "@/lib/concept-engine/smt-feedback";
import type { SignalLogEntry } from "@/lib/concept-engine/types";
import {
  evaluateClosedTradeReview,
  evaluateLiveTradeCoaching,
} from "@/lib/concept-engine/trade-coach";
import type { ConceptTimeframe } from "@/lib/concept-engine/types";
import { useSmtFeedback } from "@/lib/concept-engine/smt-feedback-store";
import { useConceptEngineUI } from "@/lib/concept-engine/ui-store";
import type { SmtFeedbackSubmitPayload } from "./smt-feedback-controls";
import "./concept-surfaces.css";

const EMPTY_CANDLES: CandleData[] = [];

const SHORT_STEP_TITLES: Record<number, string> = {
  1: "HTF Bias",
  2: "Open & Settle",
  3: "1m SMT + HTF",
  4: "Key-Level + SMT",
  5: "Entry Zone",
  6: "Stop, Partials & ≥5R",
};

function statusLabel(status: ChecklistStepStatus): string {
  switch (status) {
    case "met":
      return "MET";
    case "waiting":
      return "WAIT";
    case "failed":
      return "FAIL";
    default:
      return "SOON";
  }
}

function StatusGlyph({ status, pop }: { status: ChecklistStepStatus; pop: boolean }) {
  const label = statusLabel(status);
  return (
    <span
      className={`ce-status-glyph${pop ? " ce-status-glyph--pop" : ""}`}
      role="img"
      aria-label={label}
      title={label}
    >
      {status === "met" ? (
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="8.5" fill="var(--ce-green)" />
          <path
            d="M6.5 10.2L8.9 12.6L13.6 7.6"
            stroke="#ffffff"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      ) : status === "failed" ? (
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="8.5" fill="color-mix(in srgb, var(--ce-red) 18%, transparent)" stroke="var(--ce-red)" strokeWidth="1.4" />
          <path
            d="M7.3 7.3L12.7 12.7M12.7 7.3L7.3 12.7"
            stroke="var(--ce-red)"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      ) : status === "waiting" ? (
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="8" stroke="var(--ce-amber)" strokeWidth="1.5" strokeDasharray="3 2.5" />
          <circle cx="10" cy="10" r="2.5" fill="var(--ce-amber)" />
        </svg>
      ) : (
        <svg width={18} height={18} viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="7.8" stroke="var(--ce-ink-3)" strokeWidth="1.4" />
        </svg>
      )}
    </span>
  );
}

function ChevronIcon({ open }: { open: boolean }) {
  return (
    <svg
      className={`ce-chevron${open ? " is-open" : ""}`}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3.5L10.5 8L6 12.5" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M4 4L12 12M12 4L4 12" />
    </svg>
  );
}

function ThumbUpIcon() {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6.5 9.5V16.5H3.8C3.35 16.5 3 16.15 3 15.7V10.3C3 9.85 3.35 9.5 3.8 9.5H6.5ZM6.5 9.5L9.6 3.9C10.1 3.1 11.4 3.45 11.4 4.4V7.8H15.3C16.35 7.8 17.1 8.8 16.85 9.8L15.75 14.8C15.55 15.8 14.65 16.5 13.65 16.5H6.5" />
    </svg>
  );
}

function ThumbDownIcon() {
  return (
    <svg
      width={13}
      height={13}
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6.5 10.5V3.5H3.8C3.35 3.5 3 3.85 3 4.3V9.7C3 10.15 3.35 10.5 3.8 10.5H6.5ZM6.5 10.5L9.6 16.1C10.1 16.9 11.4 16.55 11.4 15.6V12.2H15.3C16.35 12.2 17.1 11.2 16.85 10.2L15.75 5.2C15.55 4.2 14.65 3.5 13.65 3.5H6.5" />
    </svg>
  );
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
  const conceptProfile = useConceptEngineUI((s) => s.profile);
  const conceptCleanMode = useConceptEngineUI((s) => s.cleanMode);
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
  const [signalsOpen, setSignalsOpen] = useState(false);
  const [verdictExpanded, setVerdictExpanded] = useState(false);
  const [openSteps, setOpenSteps] = useState<number[]>([]);
  const [selectedReasons, setSelectedReasons] = useState<SmtFeedbackReason[]>(["timeframe"]);
  const [lastSmtVote, setLastSmtVote] = useState<{ conceptId: string; sentiment: SmtFeedbackSentiment } | null>(null);

  // Track status transitions per step so glyph pop runs ONLY on actual status changes (never on unrelated replay ticks)
  const prevStatusesRef = useRef<Record<number, ChecklistStepStatus>>({});
  const [poppedSteps, setPoppedSteps] = useState<Record<number, boolean>>({});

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

  const { checklist, curPrimaryPrice, curPeerPrice, hiddenSignals } = useMemo(() => {
    if (!conceptEnabled || currentTime <= 0) {
      return { checklist: null, curPrimaryPrice: 0, curPeerPrice: 0, hiddenSignals: [] as SignalLogEntry[] };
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

    const curPx = p1m[p1m.length - 1]?.close ?? 0;
    const atr1m = computeAtrAtReplay(p1m, 14);
    const cleanRes = selectCleanChartConcepts({
      concepts: [...primarySnapshot.concepts, ...smtSuite.primaryConcepts],
      currentPrice: curPx,
      atr: atr1m,
      replayTime: currentTime,
      profile: conceptProfile,
      viewMode: conceptCleanMode,
    });

    return {
      checklist: evaluated,
      curPrimaryPrice: curPx,
      curPeerPrice: c1m[c1m.length - 1]?.close ?? 0,
      hiddenSignals: cleanRes.hiddenSignals,
    };
  }, [
    conceptEnabled,
    conceptProfile,
    conceptCleanMode,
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

  // Detect real status changes per step to pop the glyph once
  const stepStatusSig = checklist ? checklist.steps.map((s) => `${s.number}:${s.status}`).join("|") : "";
  useEffect(() => {
    if (!checklist) return;
    const prev = prevStatusesRef.current;
    const changed: Record<number, boolean> = {};
    let hasChanges = false;
    for (const st of checklist.steps) {
      if (prev[st.number] !== undefined && prev[st.number] !== st.status) {
        changed[st.number] = true;
        hasChanges = true;
      }
      prev[st.number] = st.status;
    }
    if (!hasChanges) return;
    setPoppedSteps(changed);
    const timer = setTimeout(() => setPoppedSteps({}), 340);
    return () => clearTimeout(timer);
  }, [stepStatusSig, checklist]);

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

  const smtFeedbackSummary = useMemo(
    () => summarizeSmtFeedbackProfile(smtFeedbackProfile).summaryText,
    [smtFeedbackProfile],
  );

  if (!conceptEnabled || !checklist) return null;

  // In Practice mode before Reveal, keep checklist answers hidden so nothing is spoiled
  const hiddenForPractice = conceptMode === "practice" && !practiceRevealed;

  const gradePillClass =
    checklist.grade === "A++"
      ? "ce-status-pill ce-status-pill--gold"
      : checklist.grade === "A"
        ? "ce-status-pill ce-status-pill--green"
        : checklist.overallStatus === "no_valid_setup"
          ? "ce-status-pill ce-status-pill--red"
          : "ce-status-pill ce-status-pill--blue";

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

  const metCount = checklist.steps.filter((s) => s.status === "met").length;
  const totalSteps = checklist.steps.length || 6;
  const primaryReason = checklist.noSetupReason || checklist.headline;

  const toggleStep = (stepNumber: number, multi: boolean) => {
    setOpenSteps((prev) => {
      const isOpen = prev.includes(stepNumber);
      if (multi) {
        return isOpen ? prev.filter((n) => n !== stepNumber) : [...prev, stepNumber];
      }
      return isOpen ? [] : [stepNumber];
    });
  };

  const toggleReason = (reason: SmtFeedbackReason) => {
    setSelectedReasons((prev) =>
      prev.includes(reason) ? prev.filter((r) => r !== reason) : [...prev, reason],
    );
  };

  const submitSmtVote = (sentiment: SmtFeedbackSentiment) => {
    const ref = checklist.primarySmtRef;
    if (!ref) return;
    handleSmtFeedback({
      sentiment,
      conceptId: ref.conceptId,
      timeframe: ref.timeframe,
      pairKey: ref.pairKey,
      replayTime: currentTime,
      source: "ny_checklist_grade",
      reasons: selectedReasons,
      recencyScore: ref.recencyScore,
      proximityScore: ref.proximityScore,
    });
    setLastSmtVote({ conceptId: ref.conceptId, sentiment });
  };

  const activeVoteForRef =
    checklist.primarySmtRef && lastSmtVote?.conceptId === checklist.primarySmtRef.conceptId
      ? lastSmtVote.sentiment
      : null;

  return (
    <section
      aria-label="Guided NY 9:30 Open Checklist"
      className={compact ? "ce-panel ce-panel--compact" : "ce-panel"}
    >
      {/* Header */}
      <header className="ce-panel-header">
        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 3 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <h2 className="ce-title" style={{ margin: 0, whiteSpace: "nowrap" }}>
              NY 9:30 Checklist
            </h2>
            {!hiddenForPractice && <span className={gradePillClass}>{gradeText}</span>}
          </div>
          <p
            className="ce-sub"
            style={{
              margin: 0,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {primarySymbol}
            {peerSymbol ? ` ⇔ ${peerSymbol}` : " · Single instrument"}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close NY 9:30 Checklist"
          className="ce-close-btn ce-tap"
        >
          <CloseIcon />
        </button>
      </header>

      <div className="ce-panel-scroll">
        {hiddenForPractice ? (
          <div
            style={{
              borderRadius: 16,
              padding: "12px 14px",
              background: "color-mix(in srgb, var(--ce-amber) 11%, transparent)",
              border: "0.5px solid color-mix(in srgb, var(--ce-amber) 28%, transparent)",
              color: "var(--ce-ink)",
            }}
          >
            <div className="ce-body" style={{ fontWeight: 600, color: "var(--ce-amber)" }}>
              Practice Mode
            </div>
            <p className="ce-body" style={{ margin: "4px 0 0", color: "var(--ce-ink-2)" }}>
              Mark your own NY 9:30 bias, SMT, and entry first, then click{" "}
              <strong style={{ color: "var(--ce-ink)", fontWeight: 600 }}>Reveal &amp; Compare</strong>.
            </p>
          </div>
        ) : (
          <>
            {/* Slim Verdict Summary Card */}
            <div className="ce-verdict-card">
              <button
                type="button"
                aria-expanded={verdictExpanded}
                className="ce-verdict-trigger ce-tap"
                onClick={() => setVerdictExpanded((v) => !v)}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                  <div className="ce-progress-bar" aria-hidden="true">
                    {checklist.steps.map((st) => (
                      <span
                        key={st.number}
                        className={`ce-progress-seg ce-progress-seg--${st.status}`}
                      />
                    ))}
                  </div>
                  <span
                    className="ce-sub"
                    style={{
                      flex: "none",
                      fontVariantNumeric: "tabular-nums",
                      fontWeight: 550,
                    }}
                  >
                    {metCount} of {totalSteps} met
                  </span>
                </div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, width: "100%" }}>
                  <span
                    className="ce-body"
                    style={{
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: checklist.noSetupReason ? "var(--ce-ink)" : "var(--ce-ink-2)",
                    }}
                  >
                    {primaryReason}
                  </span>
                  {checklist.htfConflictSummary && (
                    <span
                      className="ce-status-pill ce-status-pill--gold"
                      style={{ height: 18, padding: "0 6px" }}
                      title={checklist.htfConflictSummary}
                    >
                      HTF conflict
                    </span>
                  )}
                </div>
              </button>

              <div className={`ce-collapse${verdictExpanded ? " is-open" : ""}`} aria-hidden={!verdictExpanded}>
                <div className="ce-collapse-inner">
                  <div
                    style={{
                      padding: "0 12px 11px",
                      borderTop: "0.5px solid var(--ce-sep)",
                      paddingTop: 9,
                      display: "flex",
                      flexDirection: "column",
                      gap: 6,
                    }}
                  >
                    <div className="ce-body" style={{ fontWeight: 550 }}>
                      {checklist.headline}
                    </div>
                    {checklist.noSetupReason && (
                      <p className="ce-sub" style={{ margin: 0, color: "var(--ce-red)" }}>
                        {checklist.noSetupReason}
                      </p>
                    )}
                    {checklist.htfConflictSummary && (
                      <div
                        className="ce-sub"
                        style={{
                          borderRadius: 10,
                          padding: "6px 8px",
                          background: "color-mix(in srgb, var(--ce-amber) 11%, transparent)",
                          border: "0.5px solid color-mix(in srgb, var(--ce-amber) 28%, transparent)",
                          color: "var(--ce-ink)",
                        }}
                      >
                        <strong style={{ color: "var(--ce-amber)", fontWeight: 600 }}>HTF SMT Conflict: </strong>
                        {checklist.htfConflictSummary}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Compact 1-Row SMT Display Emphasis */}
            {checklist.primarySmtRef && (
              <div
                className="ce-smt-row"
                data-testid="smt-feedback-controls-ny_checklist_grade"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div style={{ display: "flex", alignItems: "center", gap: 5, minWidth: 0, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    data-testid="smt-reason-tf-ny_checklist_grade"
                    aria-pressed={selectedReasons.includes("timeframe")}
                    className="ce-chip"
                    onClick={() => toggleReason("timeframe")}
                  >
                    {smtTimeframeLabel(checklist.primarySmtRef.timeframe)} SMT
                  </button>
                  {checklist.primarySmtRef.pairKey && (
                    <button
                      type="button"
                      data-testid="smt-reason-pair-ny_checklist_grade"
                      aria-pressed={selectedReasons.includes("pair")}
                      className="ce-chip"
                      onClick={() => toggleReason("pair")}
                    >
                      {checklist.primarySmtRef.pairKey}
                    </button>
                  )}
                </div>

                <div style={{ display: "inline-flex", alignItems: "center", gap: 5, flex: "none" }}>
                  <button
                    type="button"
                    data-testid="smt-more-btn-ny_checklist_grade"
                    aria-label="More like this"
                    title="More like this"
                    className={`ce-icon-btn ce-tap${activeVoteForRef === "more" ? " is-up" : ""}`}
                    onClick={() => submitSmtVote("more")}
                  >
                    <ThumbUpIcon />
                  </button>
                  <button
                    type="button"
                    data-testid="smt-less-btn-ny_checklist_grade"
                    aria-label="Less like this"
                    title="Less like this"
                    className={`ce-icon-btn ce-tap${activeVoteForRef === "less" ? " is-down" : ""}`}
                    onClick={() => submitSmtVote("less")}
                  >
                    <ThumbDownIcon />
                  </button>
                </div>
              </div>
            )}

            {/* Compact SMT Feedback Summary & Reset */}
            {smtFeedbackSummary && (
              <div
                role="status"
                data-testid="smt-feedback-strip"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  padding: "6px 10px",
                  borderRadius: 12,
                  background: "color-mix(in srgb, var(--ce-amber) 10%, transparent)",
                  border: "0.5px solid color-mix(in srgb, var(--ce-amber) 28%, transparent)",
                }}
                onPointerDown={(e) => e.stopPropagation()}
              >
                <span
                  data-testid="smt-feedback-strip-text"
                  className="ce-sub"
                  style={{
                    color: "var(--ce-ink)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                    minWidth: 0,
                  }}
                >
                  {smtFeedbackSummary}
                </span>
                <button
                  type="button"
                  data-testid="smt-feedback-reset-btn"
                  onClick={resetSmtFeedback}
                  className="ce-chip ce-tap"
                  style={{ height: 22, padding: "0 8px", flex: "none" }}
                >
                  Reset
                </button>
              </div>
            )}

            {/* 6 Collapsed Checklist Steps (Accordion; Option-click for multi-open) */}
            <ol className="ce-steps-card" style={{ listStyle: "none", margin: 0, padding: 0 }}>
              {checklist.steps.map((st) => {
                const isOpen = openSteps.includes(st.number);
                const shortTitle = SHORT_STEP_TITLES[st.number] ?? st.title;
                const pop = Boolean(poppedSteps[st.number]);
                return (
                  <li key={st.number} className="ce-step">
                    <span
                      className={`ce-step-accent ce-step-accent--${st.status}`}
                      aria-hidden="true"
                    />
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      className="ce-step-btn ce-tap"
                      onClick={(e) => toggleStep(st.number, e.altKey)}
                      title="Click to expand · Option-click to open multiple"
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                        <StatusGlyph status={st.status} pop={pop} />
                        <span
                          className="ce-sub"
                          style={{
                            width: 14,
                            flex: "none",
                            fontVariantNumeric: "tabular-nums",
                            fontWeight: 550,
                          }}
                        >
                          {st.number}
                        </span>
                        <span
                          className="ce-body"
                          style={{
                            fontWeight: 500,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {shortTitle}
                        </span>
                      </span>
                      <ChevronIcon open={isOpen} />
                    </button>

                    <div className={`ce-collapse${isOpen ? " is-open" : ""}`} aria-hidden={!isOpen}>
                      <div className="ce-collapse-inner">
                        <div className="ce-step-detail">
                          <p className="ce-body" style={{ margin: 0, color: "var(--ce-ink-2)" }}>
                            {st.reason}
                          </p>
                          {st.details && st.details.length > 0 && (
                            <ul
                              style={{
                                listStyle: "none",
                                margin: 0,
                                padding: "6px 0 0",
                                borderTop: "0.5px solid var(--ce-sep)",
                                display: "flex",
                                flexDirection: "column",
                                gap: 3,
                              }}
                            >
                              {st.details.map((d, idx) => (
                                <li
                                  key={idx}
                                  className="ce-sub"
                                  style={{
                                    overflow: "hidden",
                                    textOverflow: "ellipsis",
                                    whiteSpace: "nowrap",
                                  }}
                                >
                                  · {d}
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ol>

            {/* Step E: Live Trade Management Coaching */}
            {liveCoaching && (
              <div
                style={{
                  borderRadius: 16,
                  padding: "11px 12px",
                  background: "var(--ce-accent-soft)",
                  border: "0.5px solid color-mix(in srgb, var(--ce-accent) 30%, transparent)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span className="ce-body" style={{ fontWeight: 600, color: "var(--ce-accent)" }}>
                    Live Coach · {liveCoaching.symbol} {liveCoaching.side.toUpperCase()}
                  </span>
                  {liveCoaching.liveR !== null && (
                    <span
                      className="ce-sub"
                      style={{
                        fontWeight: 650,
                        fontVariantNumeric: "tabular-nums",
                        color: liveCoaching.liveR >= 0 ? "var(--ce-green)" : "var(--ce-red)",
                      }}
                    >
                      {liveCoaching.liveR >= 0 ? "+" : ""}
                      {liveCoaching.liveR.toFixed(2)}R
                    </span>
                  )}
                </div>
                <p className="ce-body" style={{ margin: 0, color: "var(--ce-ink)" }}>
                  {liveCoaching.stopNote}
                </p>
                <div
                  className="ce-sub"
                  style={{ display: "flex", flexWrap: "wrap", gap: 10, fontVariantNumeric: "tabular-nums" }}
                >
                  <span>
                    SL: {liveCoaching.actualStop !== null ? liveCoaching.actualStop.toFixed(2) : "None"}
                  </span>
                  {liveCoaching.plannedRR !== null && (
                    <span>Plan R:R: {liveCoaching.plannedRR.toFixed(1)}R</span>
                  )}
                </div>
                {liveCoaching.partials.length > 0 && (
                  <div
                    style={{
                      borderTop: "0.5px solid var(--ce-sep)",
                      paddingTop: 6,
                      display: "flex",
                      flexDirection: "column",
                      gap: 4,
                    }}
                  >
                    <span className="ce-caption">Suggested partials</span>
                    {liveCoaching.partials.map((p) => (
                      <div
                        key={p.conceptId}
                        className="ce-sub"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          color: p.reached ? "var(--ce-green)" : "var(--ce-ink)",
                          textDecoration: p.reached ? "line-through" : "none",
                        }}
                      >
                        <span>{p.label}</span>
                        <span style={{ fontVariantNumeric: "tabular-nums", color: "var(--ce-ink-2)" }}>
                          {p.price.toFixed(2)} ({p.rr.toFixed(1)}R)
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Step E: Post-Trade Short Review */}
            {closedReview && (
              <div
                style={{
                  borderRadius: 16,
                  padding: "11px 12px",
                  background: "var(--ce-card-bg)",
                  border: "0.5px solid var(--ce-glass-border)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <span className="ce-body" style={{ fontWeight: 600 }}>
                    Trade Review · {closedReview.planFollowed}
                  </span>
                  <button
                    type="button"
                    onClick={() => setDismissedTradeId(closedReview.tradeId)}
                    className="ce-sub ce-tap"
                    style={{ cursor: "pointer" }}
                  >
                    Dismiss
                  </button>
                </div>
                <p className="ce-body" style={{ margin: 0 }}>{closedReview.summary}</p>
                <ul
                  style={{
                    listStyle: "none",
                    margin: 0,
                    padding: "6px 0 0",
                    borderTop: "0.5px solid var(--ce-sep)",
                    display: "flex",
                    flexDirection: "column",
                    gap: 3,
                  }}
                >
                  <li className="ce-sub">
                    <strong style={{ color: "var(--ce-ink)", fontWeight: 550 }}>Entry:</strong> {closedReview.entryVerdict}
                  </li>
                  <li className="ce-sub">
                    <strong style={{ color: "var(--ce-ink)", fontWeight: 550 }}>Stop:</strong> {closedReview.stopVerdict}
                  </li>
                  <li className="ce-sub">
                    <strong style={{ color: "var(--ce-ink)", fontWeight: 550 }}>Partials:</strong> {closedReview.partialsVerdict}
                  </li>
                  {closedReview.rrAchieved !== null && (
                    <li className="ce-sub" style={{ fontVariantNumeric: "tabular-nums" }}>
                      <strong style={{ color: "var(--ce-ink)", fontWeight: 550 }}>R:R Achieved:</strong>{" "}
                      {closedReview.rrAchieved >= 0 ? "+" : ""}
                      {closedReview.rrAchieved.toFixed(2)}R
                    </li>
                  )}
                </ul>
              </div>
            )}

            {/* Quiet Signals Log Footer Row */}
            {hiddenSignals.length > 0 && (
              <div className="ce-signals-card">
                <button
                  type="button"
                  aria-expanded={signalsOpen}
                  className="ce-signals-btn ce-tap"
                  onClick={() => setSignalsOpen((o) => !o)}
                >
                  <span className="ce-body" style={{ fontWeight: 500, color: "var(--ce-ink-2)" }}>
                    Signals log ·{" "}
                    <span style={{ color: "var(--ce-ink)", fontVariantNumeric: "tabular-nums" }}>
                      {hiddenSignals.length}
                    </span>
                  </span>
                  <ChevronIcon open={signalsOpen} />
                </button>

                <div className={`ce-collapse${signalsOpen ? " is-open" : ""}`} aria-hidden={!signalsOpen}>
                  <div className="ce-collapse-inner">
                    <ul
                      style={{
                        listStyle: "none",
                        margin: 0,
                        padding: "6px 8px 8px",
                        borderTop: "0.5px solid var(--ce-sep)",
                        maxHeight: 180,
                        overflowY: "auto",
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                      }}
                    >
                      {hiddenSignals.slice(0, 30).map((sig) => {
                        const tStr = new Intl.DateTimeFormat("en-US", {
                          timeZone: "America/New_York",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        }).format(new Date(sig.time * 1000));
                        return (
                          <li
                            key={sig.id}
                            style={{
                              display: "flex",
                              alignItems: "flex-start",
                              justifyContent: "space-between",
                              gap: 8,
                              padding: "6px 8px",
                              borderRadius: 10,
                              background: "var(--ce-card-bg)",
                            }}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                className="ce-body"
                                style={{
                                  fontWeight: 500,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {sig.label}
                              </div>
                              <div
                                className="ce-sub"
                                style={{
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                {sig.reason}
                              </div>
                            </div>
                            <span
                              className="ce-sub"
                              style={{ flex: "none", fontVariantNumeric: "tabular-nums" }}
                            >
                              {tStr}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
