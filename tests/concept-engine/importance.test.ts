import assert from "node:assert/strict";
import { DEFAULT_CONCEPT_ENGINE_CONFIG } from "@/lib/concept-engine/config";
import {
  computeAtrAtReplay,
  computeImportanceScore,
  isAnchorConcept,
  selectCleanChartConcepts,
} from "@/lib/concept-engine/importance";
import type { ConceptObject, ConceptTimeframe, ConceptType } from "@/lib/concept-engine/types";
import type { CandleData } from "@/lib/backtesting/data/types";

function makeConcept(
  id: string,
  type: ConceptType,
  timeframe: ConceptTimeframe,
  low: number,
  high: number,
  confirmedAt: number,
  overrides: Partial<ConceptObject> = {},
): ConceptObject {
  return {
    id,
    symbol: "MNQ",
    type,
    category:
      type === "smt_divergence"
        ? "smt"
        : type === "order_block" || type === "breaker_block" || type === "mitigation_block" || type === "suspension_block"
          ? "blocks"
          : type === "bisi" || type === "sibi" || type === "ifvg" || type === "fpfvg"
            ? "fvg"
            : type === "ny_open_930" || type === "settle_window"
              ? "sessions"
              : "liquidity",
    timeframe,
    direction: "bullish",
    status: "active",
    high,
    low,
    midpoint: (high + low) / 2,
    startTime: confirmedAt - 60,
    endTime: null,
    confirmedAt,
    label: id,
    reason: "test",
    lectureRef: "test",
    priority: 6,
    ...overrides,
  };
}

export function runImportanceTests() {
  // 2026-12-10 10:00 ET = 15:00 UTC (EST = UTC-5)
  const replayTime = Math.floor(Date.UTC(2026, 11, 10, 15, 0, 0) / 1000);
  const t0932ET = Math.floor(Date.UTC(2026, 11, 10, 14, 32, 0) / 1000);
  const t0940ET = Math.floor(Date.UTC(2026, 11, 10, 14, 40, 0) / 1000);
  const t0945ET = Math.floor(Date.UTC(2026, 11, 10, 14, 45, 0) / 1000);
  const t0950ET = Math.floor(Date.UTC(2026, 11, 10, 14, 50, 0) / 1000);
  const tPrevSession = Math.floor(Date.UTC(2026, 11, 9, 15, 0, 0) / 1000);
  const tOldSession = Math.floor(Date.UTC(2026, 11, 4, 15, 0, 0) / 1000);
  const currentPrice = 20_000;
  const atr = 10;

  // 1. Anchors checks (including PWC and 20/40/60 lookback ranges)
  assert.equal(isAnchorConcept(makeConcept("pdh", "pdh", "1D", 20_100, 20_100, replayTime - 3600)), true);
  assert.equal(isAnchorConcept(makeConcept("pwh", "pwh", "1W", 20_200, 20_200, replayTime - 86400)), true);
  assert.equal(isAnchorConcept(makeConcept("pwc", "pwc", "1W", 20_050, 20_050, replayTime - 86400)), true);
  assert.equal(isAnchorConcept(makeConcept("lb20", "lookback_high", "1D", 20_300, 20_300, replayTime - 86400)), true);
  assert.equal(isAnchorConcept(makeConcept("org", "rth_org_gap", "1m", 19_980, 20_020, replayTime - 600)), true);
  assert.equal(isAnchorConcept(makeConcept("asia", "session_high", "15m", 20_050, 20_050, replayTime - 7200)), true);

  // 2. RTH ORG fib config exactness: 0, 0.25, 0.5, 0.75, 1
  assert.deepEqual([...DEFAULT_CONCEPT_ENGINE_CONFIG.importance.rthOrgFibLevels], [0, 0.25, 0.5, 0.75, 1]);

  // 3. Item 1 + Part 1 My Setup Clean mode filtering:
  //    - VALID 1m SMT (current session, >= 09:35 ET, precondition met via nearby FPFVG/sweep/HTF PD array) -> VISIBLE
  //    - RAW 1m SMT (no precondition) -> HIDDEN to Signals Log (hiddenSignals)
  //    - Pre-09:35 1m SMT -> HIDDEN to Signals Log
  //    - Earlier-session 1m SMT -> HIDDEN to Signals Log
  //    - 5m SMT -> HIDDEN to Signals Log (My Setup hides 5m)
  //    - Current-session 15m+ SMT -> VISIBLE
  //    - Earlier-session 1h SMT that is recent & near price -> VISIBLE
  //    - Stale/far earlier-session 15m SMT -> HIDDEN to Signals Log
  const concepts: ConceptObject[] = [
    // Anchors
    makeConcept("pdh", "pdh", "1D", 20_120, 20_120, replayTime - 3600),
    makeConcept("ny_hi", "ny_high", "15m", 20_080, 20_080, replayTime - 1800),
    makeConcept("rth_org", "rth_org_gap", "1m", 19_990, 20_010, t0940ET),
    // Qualified nearby FPFVG (also serves as precondition for valid 1m SMT)
    makeConcept("fpfvg_near_q", "fpfvg", "1m", 19_995, 20_005, t0940ET, { qualified: true }),
    makeConcept("fpfvg_far_q", "fpfvg", "1m", 20_400, 20_410, t0940ET, { qualified: true }),
    makeConcept("fpfvg_near_u", "fpfvg", "1m", 19_996, 20_004, t0940ET, { qualified: false }),
    // Valid 1m SMT after 09:35 ET tapping qualified FPFVG
    makeConcept("smt_1m_valid", "smt_divergence", "1m", 19_998, 20_002, t0950ET),
    // Raw 1m SMT after 09:35 ET far from any precondition -> Signals log
    makeConcept("smt_1m_raw", "smt_divergence", "1m", 19_700, 19_705, t0945ET),
    // Pre-09:35 1m SMT -> Signals log
    makeConcept("smt_1m_pre0935", "smt_divergence", "1m", 19_998, 20_002, t0932ET),
    // Earlier-session 1m SMT -> Signals log
    makeConcept("smt_1m_prev_day", "smt_divergence", "1m", 19_998, 20_002, tPrevSession),
    // 5m SMT -> Signals log under My Setup Clean
    makeConcept("smt_5m", "smt_divergence", "5m", 19_992, 20_008, t0945ET),
    // Current-session 15m SMT -> VISIBLE
    makeConcept("smt_15m_cur", "smt_divergence", "15m", 19_985, 20_015, t0945ET),
    // Earlier-session 1h SMT that is recent & near price -> VISIBLE
    makeConcept("smt_1h_relevant", "smt_divergence", "1h", 19_985, 20_010, replayTime - 3600 * 6),
    // Stale/far earlier-session 15m SMT -> Signals log
    makeConcept("smt_15m_stale", "smt_divergence", "15m", 19_400, 19_420, tOldSession),
    // 5m noise — MUST be hidden in Clean mode
    makeConcept("ob_5m", "order_block", "5m", 20_010, 20_020, t0945ET),
    makeConcept("fvg_5m", "bisi", "5m", 19_980, 19_990, t0945ET),
    // 15m liquidity (eligible) vs 15m OB (hidden)
    makeConcept("bsl_15m", "bsl", "15m", 20_030, 20_030, t0940ET),
    makeConcept("ob_15m", "order_block", "15m", 20_025, 20_035, t0940ET),
    // 1m noise OB (hidden)
    makeConcept("ob_1m", "order_block", "1m", 20_005, 20_010, t0945ET),
    // 5 HTF items above price (should cap to topKPerSideClean = 3)
    makeConcept("ob_4h_a", "order_block", "4h", 20_015, 20_025, replayTime - 3600),
    makeConcept("fvg_1h_a", "sibi", "1h", 20_020, 20_030, replayTime - 3600),
    makeConcept("ifvg_4h_a", "ifvg", "4h", 20_035, 20_045, replayTime - 7200),
    makeConcept("ob_1h_far", "order_block", "1h", 20_300, 20_320, replayTime - 14400),
    makeConcept("fvg_1h_far", "sibi", "1h", 20_500, 20_520, replayTime - 28800),
    // Future concept (lookahead) — MUST be excluded
    makeConcept("future_4h_ob", "order_block", "4h", 20_012, 20_018, replayTime + 60),
  ];

  const clean = selectCleanChartConcepts({
    concepts,
    currentPrice,
    atr,
    replayTime,
    profile: "my_setup",
    viewMode: "clean",
  });
  const ids = new Set(clean.visible.map((c) => c.id));
  const hiddenIds = new Set(clean.hiddenSignals.map((s) => s.conceptId));

  // Anchors kept
  assert.equal(ids.has("pdh"), true);
  assert.equal(ids.has("ny_hi"), true);
  assert.equal(ids.has("rth_org"), true);

  // Item 1 SMT filter assertions
  assert.equal(ids.has("smt_1m_valid"), true, "Valid post-09:35 1m SMT with precondition must be visible");
  assert.equal(ids.has("smt_15m_cur"), true, "Current-session 15m SMT must be visible");
  assert.equal(ids.has("smt_1h_relevant"), true, "Relevant nearby/recent 1H SMT must be visible");

  assert.equal(ids.has("smt_1m_raw"), false, "Raw 1m SMT without precondition must be filtered from Clean chart");
  assert.equal(hiddenIds.has("smt_1m_raw"), true, "Raw 1m SMT must be recorded in Signals Log");

  assert.equal(ids.has("smt_1m_pre0935"), false, "Pre-09:35 1m SMT must be filtered from Clean chart");
  assert.equal(hiddenIds.has("smt_1m_pre0935"), true, "Pre-09:35 1m SMT must be recorded in Signals Log");

  assert.equal(ids.has("smt_1m_prev_day"), false, "Earlier-session 1m SMT must be filtered from Clean chart");
  assert.equal(hiddenIds.has("smt_1m_prev_day"), true, "Earlier-session 1m SMT must be recorded in Signals Log");

  assert.equal(ids.has("smt_5m"), false, "5m SMT must be filtered under My Setup Clean");
  assert.equal(hiddenIds.has("smt_5m"), true, "5m SMT must be recorded in Signals Log");

  assert.equal(ids.has("smt_15m_stale"), false, "Stale/far earlier-session 15m SMT must be filtered from Clean chart");
  assert.equal(hiddenIds.has("smt_15m_stale"), true, "Stale/far earlier-session 15m SMT must be recorded in Signals Log");

  assert.equal(clean.stats.smtFilteredToLogCount, 5);
  assert.equal(clean.stats.smtCount, 3);

  // FPFVG nearby qualified kept; far or unqualified hidden
  assert.equal(ids.has("fpfvg_near_q"), true);
  assert.equal(ids.has("fpfvg_far_q"), false);
  assert.equal(ids.has("fpfvg_near_u"), false);
  // 5m non-SMT hidden, 15m OB hidden, 1m noise OB hidden
  assert.equal(ids.has("ob_5m"), false);
  assert.equal(ids.has("fvg_5m"), false);
  assert.equal(ids.has("ob_15m"), false);
  assert.equal(ids.has("ob_1m"), false);
  // Top K above price = 3
  assert.equal(clean.stats.aboveCount, DEFAULT_CONCEPT_ENGINE_CONFIG.importance.topKPerSideClean);
  assert.equal(ids.has("ob_4h_a"), true);
  assert.equal(ids.has("fvg_1h_a"), true);
  assert.equal(ids.has("fvg_1h_far"), false);
  // Zero lookahead
  assert.equal(ids.has("future_4h_ob"), false);

  // 4. Show All bypasses Clean pruning and shows ALL SMTs (still enforces zero-lookahead!)
  const showAll = selectCleanChartConcepts({
    concepts,
    currentPrice,
    atr,
    replayTime,
    profile: "my_setup",
    viewMode: "show_all",
  });
  assert.equal(showAll.visible.length, concepts.length - 1);
  assert.equal(showAll.visible.some((c) => c.id === "smt_1m_raw"), true);
  assert.equal(showAll.visible.some((c) => c.id === "smt_1m_prev_day"), true);
  assert.equal(showAll.visible.some((c) => c.id === "future_4h_ob"), false);
  assert.ok(clean.visible.length < showAll.visible.length, "Clean mode must reduce clutter vs Show all");

  // 5. Prefix-equivalence / zero-lookahead invariance
  const withoutFuture = concepts.filter((c) => c.confirmedAt <= replayTime);
  const cleanPrefix = selectCleanChartConcepts({
    concepts: withoutFuture,
    currentPrice,
    atr,
    replayTime,
    profile: "my_setup",
    viewMode: "clean",
  });
  assert.deepEqual(
    clean.visible.map((c) => c.id),
    cleanPrefix.visible.map((c) => c.id),
    "Future concepts must never alter Clean Chart selection",
  );

  // 6. Confluence + crucial 4H/1H boost scoring check
  const htfRef = [makeConcept("daily_pdh", "pdh", "1D", 20_020, 20_020, replayTime - 3600)];
  const withConf = computeImportanceScore(
    makeConcept("ob_4h_conf", "order_block", "4h", 20_018, 20_024, replayTime - 3600),
    currentPrice,
    atr,
    replayTime,
    htfRef,
    true,
  );
  const withoutConf = computeImportanceScore(
    makeConcept("ob_4h_plain", "order_block", "4h", 20_018, 20_024, replayTime - 3600),
    currentPrice,
    atr,
    replayTime,
    [],
    false,
  );
  assert.equal(withConf.hasConfluence, true);
  assert.equal(withConf.isCrucialHtf, true);
  assert.ok(withConf.score > withoutConf.score, "Confluence with HTF anchor must boost importance score");

  // 7. ATR helper sanity
  const bars: CandleData[] = Array.from({ length: 20 }, (_, i) => ({
    time: replayTime - (20 - i) * 60,
    open: 20_000,
    high: 20_010,
    low: 19_990,
    close: 20_000,
    volume: 100,
  }));
  assert.equal(computeAtrAtReplay(bars, 14), 20);

  console.log("  ✓ importance.test.ts passed");
}

runImportanceTests();
