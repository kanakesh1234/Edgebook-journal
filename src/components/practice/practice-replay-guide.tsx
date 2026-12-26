"use client";

import React, { useEffect, useRef, useState } from "react";
import { useBacktest } from "@/lib/backtesting/store";
import type { PracticeReplaySpec } from "@/lib/practice/replay-examples";
import { ArrowRightIcon, CheckIcon, RotateCcwIcon } from "@/components/practice/learn-icons";

interface PracticeReplayGuideProps {
  spec: PracticeReplaySpec;
  onBackToLesson: () => void;
}

/**
 * Guided pause-and-mark coach floating cleanly inside Edgebook's existing Replay workspace.
 * - Starts before consolidation with all future candles strictly hidden by the native Replay clock.
 * - Auto-pauses at each key moment (Range -> False Break -> Equilibrium) and draws the verified
 *   answer directly onto the live Replay chart when the student reveals it.
 */
export function PracticeReplayGuide({ spec, onBackToLesson }: PracticeReplayGuideProps) {
  const currentTime = useBacktest((s) => s.currentTime);
  const playing = useBacktest((s) => s.playing);
  const dataLoading = useBacktest((s) => s.dataLoading);
  const activeInstrument = useBacktest((s) => s.activeInstrument);
  const sym = activeInstrument || spec.symbol;

  const [activeIdx, setActiveIdx] = useState(0);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [collapsed, setCollapsed] = useState(false);
  const pausedForRef = useRef<Set<string>>(new Set());

  const checkpoints = spec.checkpoints;
  const currentCp = checkpoints[activeIdx] ?? null;
  const allRevealed = checkpoints.every((c) => revealedIds[c.id]);

  // Auto-pause Playback the moment the Replay clock reaches the active checkpoint's timestamp.
  useEffect(() => {
    if (!currentCp || dataLoading || currentTime <= 0) return;
    if (currentTime >= currentCp.pauseAtSec && !pausedForRef.current.has(currentCp.id)) {
      pausedForRef.current.add(currentCp.id);
      if (useBacktest.getState().playing) {
        useBacktest.getState().setPlaying(false);
      }
      setCollapsed(false);
    }
  }, [currentTime, currentCp, dataLoading]);

  const isWaitingAtCheckpoint =
    Boolean(currentCp) &&
    currentTime >= (currentCp?.pauseAtSec ?? Infinity) &&
    !revealedIds[currentCp?.id ?? ""];

  const handleActivateTool = () => {
    if (!currentCp) return;
    useBacktest.getState().setActiveDrawingTool(currentCp.suggestedTool);
  };

  const handleReveal = () => {
    if (!currentCp) return;
    const st = useBacktest.getState();
    const { levels } = spec;

    // Draw the verified ICT reference marks directly on the live Replay chart
    if (currentCp.id === "range") {
      st.addDrawing(sym, {
        id: `practice-range-${spec.id}`,
        type: "rectangle",
        points: [
          { time: levels.consStartSec, price: levels.rangeHigh },
          { time: levels.consEndSec, price: levels.rangeLow },
        ],
        color: "#6ea8fe",
        lineWidth: 2,
        fillOpacity: 0.14,
        label: "Consolidation (Bodies)",
      });
      st.addDrawing(sym, {
        id: `practice-eq-${spec.id}`,
        type: "horizontal-line",
        points: [{ time: levels.consStartSec, price: levels.eq }],
        color: "#6ea8fe",
        lineWidth: 1.5,
        lineStyle: "dashed",
        label: `Equilibrium ${levels.eq.toFixed(2)}`,
      });
    } else if (currentCp.id === "false-break") {
      st.addDrawing(sym, {
        id: `practice-manip-${spec.id}`,
        type: "horizontal-line",
        points: [{ time: levels.manipSec, price: levels.manipExtreme }],
        color: "#e06c75",
        lineWidth: 2,
        lineStyle: "dashed",
        label: `False Break / Stop Run ${levels.manipExtreme.toFixed(2)}`,
      });
    } else if (currentCp.id === "equilibrium") {
      st.addDrawing(sym, {
        id: `practice-ret-zone-${spec.id}`,
        type: "rectangle",
        points: [
          { time: levels.expPeakSec, price: levels.impEq },
          { time: levels.outcomeSec, price: levels.eq },
        ],
        color: "#d8b36a",
        lineWidth: 1.5,
        fillOpacity: 0.16,
        label: "Equilibrium Return Zone",
      });
      st.addDrawing(sym, {
        id: `practice-target-${spec.id}`,
        type: "horizontal-line",
        points: [{ time: levels.expPeakSec, price: levels.expPeak }],
        color: "#49b675",
        lineWidth: 1.5,
        lineStyle: "dotted",
        label: `Expansion High ${levels.expPeak.toFixed(2)}`,
      });
    }

    st.setActiveDrawingTool("cursor");
    setRevealedIds((prev) => ({ ...prev, [currentCp.id]: true }));
    if (activeIdx < checkpoints.length - 1) {
      setActiveIdx((i) => i + 1);
    }
  };

  const handlePlayToNext = () => {
    const st = useBacktest.getState();
    st.setPlaying(true);
  };

  const handleReset = () => {
    const st = useBacktest.getState();
    st.setPlaying(false);
    st.clearDrawings(sym);
    const base1m = st.allCandles[sym] ?? [];
    if (base1m.length > 0) {
      st.setCurrentTime(base1m[0].time);
      st.updateVisibleCandles();
    }
    pausedForRef.current.clear();
    setRevealedIds({});
    setActiveIdx(0);
    setCollapsed(false);
  };

  const fmtUtc = (sec: number) => {
    if (!sec) return "--:--";
    const d = new Date(sec * 1000);
    return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")} UTC`;
  };

  if (collapsed) {
    return (
      <div className="pointer-events-auto absolute top-3 left-1/2 z-30 -translate-x-1/2">
        <button
          type="button"
          onClick={() => setCollapsed(false)}
          className="inline-flex items-center gap-2 rounded-full border border-[#e2be74]/40 bg-[#0c0d12]/95 px-4 py-1.5 text-[12.5px] font-medium text-[#f4efe4] shadow-xl backdrop-blur"
        >
          <span className="h-2 w-2 rounded-full bg-[#e2be74]" />
          <span>Practice Guide · {spec.symbol} {spec.timeframe}</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-auto absolute top-3 left-1/2 z-30 w-[min(92vw,680px)] -translate-x-1/2 rounded-2xl border border-white/12 bg-[#0c0d12]/94 px-4 py-3 text-[#f4efe4] shadow-2xl backdrop-blur-md"
      role="region"
      aria-label="Guided Replay Practice"
    >
      {/* Top strip: instrument + date + checkpoint progress + controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[12px]">
          <span className="rounded-full bg-[#e2be74]/15 px-2.5 py-0.5 font-semibold text-[#e2be74]">
            {spec.symbol} · {spec.timeframe}
          </span>
          <span className="text-[#f4efe4]/65">{spec.dateLabel}</span>
          <span className="text-[#f4efe4]/40">·</span>
          <span className="font-mono text-[#f4efe4]/80">{fmtUtc(currentTime)}</span>
        </div>

        <div className="flex items-center gap-2">
          {/* 3 Checkpoint Dots */}
          <div className="flex items-center gap-1.5" aria-label="Checkpoint progress">
            {checkpoints.map((cp, idx) => {
              const done = Boolean(revealedIds[cp.id]);
              const isCur = idx === activeIdx && !allRevealed;
              return (
                <span
                  key={cp.id}
                  title={cp.title}
                  className="inline-flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold transition-colors"
                  style={{
                    backgroundColor: done ? cp.stateColor : isCur ? "rgba(226,190,116,0.22)" : "rgba(255,255,255,0.08)",
                    color: done ? "#08080b" : isCur ? "#e2be74" : "rgba(244,239,228,0.5)",
                  }}
                >
                  {done ? <CheckIcon className="h-3 w-3" /> : idx + 1}
                </span>
              );
            })}
          </div>

          <button
            type="button"
            onClick={handleReset}
            title="Restart example"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-white/10 px-2 text-[11.5px] text-[#f4efe4]/75 hover:bg-white/8 hover:text-[#f4efe4]"
          >
            <RotateCcwIcon className="h-3.5 w-3.5" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onBackToLesson}
            className="inline-flex h-7 items-center rounded-lg border border-white/10 px-2.5 text-[11.5px] text-[#f4efe4]/75 hover:bg-white/8 hover:text-[#f4efe4]"
          >
            Exit
          </button>
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="inline-flex h-7 items-center rounded-lg px-1.5 text-[11.5px] text-[#f4efe4]/55 hover:text-[#f4efe4]"
            aria-label="Minimize guide"
          >
            Hide
          </button>
        </div>
      </div>

      {/* Main Prompt Area */}
      <div className="mt-2.5">
        {allRevealed ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold text-[#49b675]">
                All 3 marks revealed — watch the continuation play out
              </p>
              <p className="mt-0.5 text-[12.5px] text-[#f4efe4]/72">
                Press Play or Step Forward to see NQ tap equilibrium at 10:15 UTC and break past 31,035.50 at 12:30 UTC.
              </p>
            </div>
            {!playing && (
              <button
                type="button"
                onClick={handlePlayToNext}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#e2be74] px-4 text-[12.5px] font-semibold text-[#08080b] hover:bg-[#ecd08f]"
              >
                <span>Play outcome</span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        ) : isWaitingAtCheckpoint && currentCp ? (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13.5px] font-semibold" style={{ color: currentCp.stateColor }}>
                Paused · {currentCp.title}
              </p>
              <p className="mt-0.5 text-[12.5px] leading-snug text-[#f4efe4]/82">
                {currentCp.prompt}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={handleActivateTool}
                className="inline-flex h-8 items-center rounded-full border border-white/18 bg-white/6 px-3.5 text-[12.5px] font-medium text-[#f4efe4] hover:bg-white/12"
              >
                Draw on chart
              </button>
              <button
                type="button"
                onClick={handleReveal}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#e2be74] px-4 text-[12.5px] font-semibold text-[#08080b] hover:bg-[#ecd08f]"
              >
                <span>Reveal answer</span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium text-[#f4efe4]/90">
                {activeIdx === 0
                  ? "Future candles are hidden. Press Play or Step Forward until the range forms."
                  : `Up next: ${currentCp?.title} (pauses at ${fmtUtc(currentCp?.pauseAtSec ?? 0)})`}
              </p>
              {activeIdx > 0 && checkpoints[activeIdx - 1] && (
                <p className="mt-0.5 text-[12px] text-[#f4efe4]/65">
                  {checkpoints[activeIdx - 1].revealTitle}
                </p>
              )}
            </div>
            {!playing && (
              <button
                type="button"
                onClick={handlePlayToNext}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-[#e2be74] px-4 text-[12.5px] font-semibold text-[#08080b] hover:bg-[#ecd08f]"
              >
                <span>Play to next pause</span>
                <ArrowRightIcon className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
