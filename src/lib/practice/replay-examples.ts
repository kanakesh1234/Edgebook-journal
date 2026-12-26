"use client";

import type { BacktestConfig, Timeframe } from "@/lib/backtesting/types";
import { useBacktest } from "@/lib/backtesting/store";

export interface PracticeReplayCheckpoint {
  id: "range" | "false-break" | "equilibrium";
  title: string;
  /** Epoch seconds (UTC) where Replay auto-pauses to ask the student */
  pauseAtSec: number;
  prompt: string;
  /** Suggested drawing tool to activate when the student clicks "Draw on chart" */
  suggestedTool: "rectangle" | "horizontal-line";
  revealTitle: string;
  revealNote: string;
  stateColor: string;
}

export interface PracticeReplaySpec {
  id: string;
  lessonId: string;
  title: string;
  symbol: string;
  providerSymbol: string;
  timeframe: Timeframe;
  dateLabel: string;
  direction: "bullish" | "bearish";
  outcome: "continued" | "failed";
  /** Replay starts here with all future candles hidden */
  periodStartUtc: string;
  periodEndUtc: string;
  /** Verified levels from real LSE candles (never edited or synthesized) */
  levels: {
    consStartSec: number;
    consEndSec: number;
    rangeLow: number;
    rangeHigh: number;
    eq: number;
    manipSec: number;
    manipExtreme: number;
    expPeakSec: number;
    expPeak: number;
    retSec: number;
    impEq: number;
    outcomeSec: number;
  };
  checkpoints: PracticeReplayCheckpoint[];
}

/**
 * Verified real-candle example #1 from replay-rules.md (NQ / NQ.F, 15m, 2026-10-02 UTC).
 * Candles are fetched live by Replay from /api/market-data (LSE vault) — zero synthetic bars.
 */
export const M1L1_REPLAY_EXAMPLE_1: PracticeReplaySpec = {
  id: "m1l1-nq-2026-10-02",
  lessonId: "m1-l1",
  title: "NQ · Oct 2, 2026 (Asian Range -> London Stop Run -> Expansion)",
  symbol: "NQ",
  providerSymbol: "NQ.F",
  timeframe: "15m",
  dateLabel: "2026-10-02 · 01:45–14:00 UTC",
  direction: "bullish",
  outcome: "continued",
  periodStartUtc: "2026-10-02T01:45:00.000Z",
  periodEndUtc: "2026-10-02T14:00:00.000Z",
  levels: {
    consStartSec: 1790906400, // 2026-10-02T02:00:00Z
    consEndSec: 1790919900,   // 2026-10-02T05:45:00Z
    rangeLow: 30862.25,
    rangeHigh: 30919.0,
    eq: 30890.625,
    manipSec: 1790923500,     // 2026-10-02T06:45:00Z
    manipExtreme: 30839.25,
    expPeakSec: 1790934300,   // 2026-10-02T09:45:00Z
    expPeak: 31035.5,
    retSec: 1790936100,       // 2026-10-02T10:15:00Z
    impEq: 30937.375,
    outcomeSec: 1790944200,   // 2026-10-02T12:30:00Z
  },
  checkpoints: [
    {
      id: "range",
      title: "1. Mark the Consolidation Range",
      pauseAtSec: 1790919900, // 05:45 UTC
      prompt: "Price spent 4 hours in tight stillness. Mark the candle-body range (ignore wicks), then check your mark.",
      suggestedTool: "rectangle",
      revealTitle: "Body Range: 30,862.25 – 30,919.00 · Equilibrium 30,890.63",
      revealNote: "Candle bodies stayed boxed inside 56.75 pts. Wait — do not trade inside stillness.",
      stateColor: "#6ea8fe",
    },
    {
      id: "false-break",
      title: "2. Mark the False Break",
      pauseAtSec: 1790925300, // 07:15 UTC (right after 06:45 sweep reclaims range)
      prompt: "A quick dip swept stops below the box and snapped back inside. Mark the false break low, then check.",
      suggestedTool: "horizontal-line",
      revealTitle: "Stop Run Low: 30,839.25 (06:45 UTC)",
      revealNote: "Stops below the range were cleared at London open before price reclaimed the box.",
      stateColor: "#e06c75",
    },
    {
      id: "equilibrium",
      title: "3. Mark Equilibrium for the Return",
      pauseAtSec: 1790935200, // 10:00 UTC (right after 09:45 expansion peak)
      prompt: "Expansion surged to 31,035.50. Mark the equilibrium zone where you wait for price to return, then check.",
      suggestedTool: "horizontal-line",
      revealTitle: "Equilibrium Zone: 30,890.63 – 30,937.38",
      revealNote: "Press Play to watch the 10:15 UTC pullback into equilibrium and the 12:30 UTC continuation past 31,035.50.",
      stateColor: "#d8b36a",
    },
  ],
};

export function buildPracticeReplayConfig(example: PracticeReplaySpec = M1L1_REPLAY_EXAMPLE_1): BacktestConfig {
  return {
    instrumentSymbol: example.symbol,
    sessionName: `Practice · ${example.symbol} ${example.timeframe} (${example.dateLabel})`,
    instruments: [example.symbol],
    accountType: "personal",
    startingBalance: 50000,
    currency: "USD",
    periodStartUtc: example.periodStartUtc,
    periodEndUtc: example.periodEndUtc,
    timeframe: example.timeframe,
    dailyWindow: {
      presetId: "full-day",
      startTime: "00:00",
      endTime: "23:59",
      timeZone: "UTC",
      fullDay: true,
      flattenAtEnd: true,
      label: "Full day",
    },
    practiceReplay: example,
  };
}

/**
 * Launches Edgebook's existing Replay (/backtesting/session?replay=1) loaded with real LSE candles.
 */
export function launchPracticeReplay(
  router: { push: (href: string) => void },
  example: PracticeReplaySpec = M1L1_REPLAY_EXAMPLE_1,
) {
  const cfg = buildPracticeReplayConfig(example);
  try {
    sessionStorage.setItem("edgebook.backtesting.pendingConfig", JSON.stringify(cfg));
  } catch {
    // ignore storage quota errors
  }
  useBacktest.getState().initSession(cfg);
  router.push("/backtesting/session?replay=1");
}
