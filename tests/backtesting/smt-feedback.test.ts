import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CandleData } from "@/lib/backtesting/data/types";
import { DEFAULT_CONCEPT_ENGINE_CONFIG } from "@/lib/concept-engine/config";
import { evaluateConceptEngine } from "@/lib/concept-engine/engine";
import { evaluateSmtSuite } from "@/lib/concept-engine/detectors/smt";
import { evaluateNyOpenChecklist } from "@/lib/concept-engine/ny-open-checklist";
import {
  SMT_FEEDBACK_PAIR_MAX,
  SMT_FEEDBACK_PROXIMITY_MAX,
  SMT_FEEDBACK_RECENCY_MAX,
  SMT_FEEDBACK_TF_MAX,
  canonicalPairKey,
  clearSmtFeedbackProfile,
  computeSmtDisplayRank,
  createEmptySmtFeedbackProfile,
  hasActiveSmtFeedback,
  loadSmtFeedbackProfile,
  rankSmtConceptsForDisplay,
  rankSmtReactionsForDisplay,
  recordSmtFeedback,
  resetSmtFeedbackProfile,
  saveSmtFeedbackProfile,
  summarizeSmtFeedbackProfile,
  type SmtFeedbackProfile,
} from "@/lib/concept-engine/smt-feedback";
import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "@/lib/concept-engine/types";
import {
  applyConceptOverlayDelta,
  buildConceptOverlayDelta,
  isAllowedBacktestControl,
  type SyncConceptOverlayPayload,
} from "@/lib/backtesting/sync-protocol";
import { buildConceptOverlayForSync } from "@/lib/backtesting/sync-concepts";

function makeSmtConcept(opts: {
  id: string;
  timeframe: ConceptTimeframe;
  symbol?: string;
  correlatedSymbol?: string;
  direction?: "bullish" | "bearish";
  totalScore: number;
  recencyScore?: number;
  proximityScore?: number;
  startTime: number;
}): ConceptObject {
  const sym = opts.symbol ?? "MNQ";
  const peer = opts.correlatedSymbol ?? "MES";
  const dir = opts.direction ?? "bullish";
  const tfLabel = opts.timeframe === "1h" ? "1H" : opts.timeframe === "4h" ? "4H" : opts.timeframe;
  return {
    id: opts.id,
    type: "smt_divergence",
    category: "smt",
    symbol: sym,
    correlatedSymbol: peer,
    timeframe: opts.timeframe,
    direction: dir,
    status: "active",
    label: `${tfLabel} SMT`,
    reason: `${sym} vs ${peer} ${tfLabel} divergence`,
    lectureRef: "SMT Divergence",
    startTime: opts.startTime,
    endTime: opts.startTime + 60,
    confirmedAt: opts.startTime + 60,
    low: 21000,
    high: 21020,
    priority: opts.timeframe === "1h" ? 9 : 6,
    smtMeta: {
      sweeperSymbol: peer,
      nonSweeperSymbol: sym,
      tfWeight: opts.timeframe === "1h" ? 3 : 1,
      ageHours: 0.5,
      recencyScore: opts.recencyScore ?? 0.7,
      proximityScore: opts.proximityScore ?? 0.65,
      totalScore: opts.totalScore,
    },
  };
}

function makeMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => {
      map.set(k, v);
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    keys: () => Array.from(map.keys()),
  };
}

function makeSynth1mCandles(
  startSec: number,
  count: number,
  basePrice: number,
  waveAmp: number,
  divergenceAtIdx?: { idx: number; extraDip: number },
): CandleData[] {
  const out: CandleData[] = [];
  let px = basePrice;
  for (let i = 0; i < count; i++) {
    const t = startSec + i * 60;
    const step = Math.sin(i / 5) * waveAmp;
    const open = px;
    let close = Number((open + step).toFixed(2));
    let low = Math.min(open, close) - waveAmp * 0.6;
    const high = Math.max(open, close) + waveAmp * 0.6;
    if (divergenceAtIdx && i === divergenceAtIdx.idx) {
      low -= divergenceAtIdx.extraDip;
      close = Number((open + waveAmp * 0.4).toFixed(2));
    }
    out.push({ time: t, open, high, low, close, volume: 100 });
    px = close;
  }
  return out;
}

describe("M5: Per-Session SMT Feedback Engine — 6 Hard Guardrails", () => {
  it("Guardrail 1: never changes whether a divergence is detected or valid (set of SMT IDs & metadata unchanged)", () => {
    const t0 = 1764600000; // Dec 1, 2025 14:40 UTC
    const mnq1m = makeSynth1mCandles(t0, 60, 21500, 4);
    const mes1m = makeSynth1mCandles(t0, 60, 6050, 1.2, { idx: 42, extraDip: 6 });
    const replayTime = t0 + 55 * 60;

    const baselineSuite = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m }, { "1m": mes1m }, replayTime);

    let profile = createEmptySmtFeedbackProfile("sess-g1");
    profile = recordSmtFeedback(profile, {
      sentiment: "more",
      conceptId: "smt_1h_1",
      timeframe: "1h",
      pairKey: "MNQ/MES",
      replayTime,
      source: "smt_line",
      reasons: ["timeframe", "pair"],
    });
    profile = recordSmtFeedback(profile, {
      sentiment: "less",
      conceptId: "smt_1m_1",
      timeframe: "1m",
      pairKey: "MNQ/MES",
      replayTime,
      source: "smt_line",
      reasons: ["timeframe"],
    });

    // Detector takes NO feedback profile and produces the exact same detections
    const afterSuite = evaluateSmtSuite("MNQ", "MES", { "1m": mnq1m }, { "1m": mes1m }, replayTime);
    assert.deepEqual(afterSuite.primaryConcepts, baselineSuite.primaryConcepts);

    // Ranking never adds, removes, or mutates any concept object
    const smtA = makeSmtConcept({ id: "smt_1m_a", timeframe: "1m", totalScore: 0.72, startTime: t0 + 1800 });
    const smtB = makeSmtConcept({ id: "smt_1h_b", timeframe: "1h", totalScore: 0.68, startTime: t0 + 600 });
    const ranked = rankSmtConceptsForDisplay([smtA, smtB], profile);
    assert.equal(ranked.length, 2);
    assert.deepEqual(new Set(ranked.map((c) => c.id)), new Set(["smt_1m_a", "smt_1h_b"]));
    assert.deepEqual(ranked.find((c) => c.id === "smt_1m_a"), smtA);
    assert.deepEqual(ranked.find((c) => c.id === "smt_1h_b"), smtB);
  });

  it("Guardrail 2: strictly zero lookahead (prefix equivalence with feedback ON)", () => {
    // Prefix candles [0..k] with feedback ON must yield identical concepts & display ranks
    // as full day candles [0..N] evaluated at the same replayTime T_k.
    const t0 = 1764599400; // 09:30 ET
    const fullMnq = makeSynth1mCandles(t0, 120, 21500, 5);
    const fullMes = makeSynth1mCandles(t0, 120, 6050, 1.5, { idx: 25, extraDip: 5 });
    const cutoffIdx = 50;
    const replayTime = fullMnq[cutoffIdx].time;

    const prefixMnq = fullMnq.slice(0, cutoffIdx + 1);
    const prefixMes = fullMes.slice(0, cutoffIdx + 1);

    const profile = recordSmtFeedback(createEmptySmtFeedbackProfile("sess-g2"), {
      sentiment: "more",
      conceptId: "smt_1h_demo",
      timeframe: "1h",
      pairKey: "MNQ/MES",
      replayTime,
      source: "smt_line",
      reasons: ["timeframe", "pair"],
      recencyScore: 0.85,
      proximityScore: 0.75,
    });

    const prefixOverlay = buildConceptOverlayForSync({
      symbol: "MNQ",
      chartTimeframe: "1m",
      currentTime: replayTime,
      allCandles: { MNQ: prefixMnq, MES: prefixMes },
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      availableSymbols: ["MNQ", "MES"],
      openPositions: [],
      closedTrades: [],
      ui: {
        enabled: true,
        mode: "learn",
        practiceRevealed: false,
        density: "normal",
        showReactionNotes: true,
        categories: { liquidity: true, fvg: true, blocks: true, structure: true, smt: true, sessions: true },
        timeframes: { "1m": true, "5m": true, "15m": true, "1h": true, "4h": true, "1D": true, "1W": true },
        showSwept: false,
        showUnqualifiedFpfvg: false,
      },
      smtFeedbackProfile: profile,
      visibleWindow: null,
    });

    const fullOverlay = buildConceptOverlayForSync({
      symbol: "MNQ",
      chartTimeframe: "1m",
      currentTime: replayTime,
      allCandles: { MNQ: fullMnq, MES: fullMes },
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      availableSymbols: ["MNQ", "MES"],
      openPositions: [],
      closedTrades: [],
      ui: {
        enabled: true,
        mode: "learn",
        practiceRevealed: false,
        density: "normal",
        showReactionNotes: true,
        categories: { liquidity: true, fvg: true, blocks: true, structure: true, smt: true, sessions: true },
        timeframes: { "1m": true, "5m": true, "15m": true, "1h": true, "4h": true, "1D": true, "1W": true },
        showSwept: false,
        showUnqualifiedFpfvg: false,
      },
      smtFeedbackProfile: profile,
      visibleWindow: null,
    });

    assert.ok(prefixOverlay && fullOverlay);
    assert.deepEqual(prefixOverlay.concepts, fullOverlay.concepts);
    assert.deepEqual(prefixOverlay.reactions, fullOverlay.reactions);
    assert.deepEqual(prefixOverlay.checklist, fullOverlay.checklist);
    for (const c of fullOverlay.concepts) {
      assert.ok(c.confirmedAt <= replayTime, `concept ${c.id} leaked future confirmedAt`);
    }
  });

  it("Guardrail 3: never lets an HTF-conflicting setup be graded A++ even after heavy positive feedback", () => {
    // 09:36 ET on Dec 1, 2025 -> 14:36 UTC
    const open0930 = Date.UTC(2025, 11, 1, 14, 30, 0) / 1000;
    const t0936 = open0930 + 6 * 60;
    const p1m = makeSynth1mCandles(open0930 - 30 * 60, 40, 21500, 3);
    const c1m = makeSynth1mCandles(open0930 - 30 * 60, 40, 6050, 1);

    const bull1mSmt = makeSmtConcept({
      id: "smt_1m_bull",
      timeframe: "1m",
      direction: "bullish",
      totalScore: 0.9,
      startTime: t0936 - 60,
    });
    bull1mSmt.anchors = { t1: t0936 - 120, p1: 21490, t2: t0936, p2: 21495, corrT1: t0936 - 120, corrP1: 6048, corrT2: t0936, corrP2: 6044 };

    const bear1hSmt = makeSmtConcept({
      id: "smt_1h_bear",
      timeframe: "1h",
      direction: "bearish",
      totalScore: 0.92,
      startTime: open0930 - 3600,
    });

    // Apply 10x "More like this" on 1m bullish SMT
    let profile = createEmptySmtFeedbackProfile("sess-g3");
    for (let i = 0; i < 10; i++) {
      profile = recordSmtFeedback(profile, {
        sentiment: "more",
        conceptId: bull1mSmt.id,
        timeframe: "1m",
        pairKey: "MNQ/MES",
        replayTime: t0936,
        source: "ny_checklist_grade",
        reasons: ["timeframe", "pair"],
      });
    }

    const emptySnap = evaluateConceptEngine({
      symbol: "MNQ",
      candlesByTimeframe: { "1m": p1m },
      replayTime: t0936,
      tickSize: 0.25,
    });
    const peerSnap = evaluateConceptEngine({
      symbol: "MES",
      candlesByTimeframe: { "1m": c1m },
      replayTime: t0936,
      tickSize: 0.25,
    });

    const checklist = evaluateNyOpenChecklist({
      primarySymbol: "MNQ",
      peerSymbol: "MES",
      primarySnapshot: emptySnap,
      peerSnapshot: peerSnap,
      smtSuite: {
        primarySymbol: "MNQ",
        pairedSymbol: "MES",
        primaryConcepts: [bull1mSmt, bear1hSmt],
        peerConcepts: [],
        primaryReactions: [],
        peerReactions: [],
        activeHtfSmts: [bear1hSmt],
        dominantHtfDirection: "bearish",
        alignedHtfScore: 0.92,
        latest1mSmt: bull1mSmt,
        conflict: null,
      },
      primary1mCandles: p1m,
      peer1mCandles: c1m,
      replayTime: t0936,
      tickSize: 0.25,
      peerTickSize: 0.25,
    });

    // HTF SMT is bearish while 1m SMT is bullish -> MUST NOT be A++
    assert.notEqual(checklist.grade, "A++");
    assert.ok(hasActiveSmtFeedback(profile));
  });

  it("Guardrail 4: never mutates DEFAULT_CONCEPT_ENGINE_CONFIG or mentor rules", () => {
    const configBefore = JSON.stringify(DEFAULT_CONCEPT_ENGINE_CONFIG);
    let profile = createEmptySmtFeedbackProfile("sess-g4");
    for (let i = 0; i < 15; i++) {
      profile = recordSmtFeedback(profile, {
        sentiment: i % 2 === 0 ? "more" : "less",
        conceptId: `smt_${i}`,
        timeframe: i % 2 === 0 ? "1h" : "1m",
        pairKey: "MNQ/MES",
        replayTime: 1764600000 + i * 60,
        source: "smt_line",
        reasons: ["timeframe", "pair"],
        recencyScore: 0.9,
        proximityScore: 0.8,
      });
    }
    assert.equal(JSON.stringify(DEFAULT_CONCEPT_ENGINE_CONFIG), configBefore);
  });

  it("Guardrail 5: nudges are strictly bounded and Reset returns exact baseline output", () => {
    const smt1m = makeSmtConcept({ id: "smt_1m_1", timeframe: "1m", totalScore: 0.74, startTime: 1764600600 });
    const smt1h = makeSmtConcept({ id: "smt_1h_1", timeframe: "1h", totalScore: 0.68, startTime: 1764597000 });
    const baselineOrder = [smt1m, smt1h];
    const baselineRank1m = computeSmtDisplayRank(smt1m, null);
    const baselineRank1h = computeSmtDisplayRank(smt1h, null);

    let profile = createEmptySmtFeedbackProfile("sess-g5");
    // Hammer 25 clicks in each direction to verify clamping
    for (let i = 0; i < 25; i++) {
      profile = recordSmtFeedback(profile, {
        sentiment: "more",
        conceptId: smt1h.id,
        timeframe: "1h",
        pairKey: "MNQ/MES",
        replayTime: 1764600900,
        source: "smt_line",
        reasons: ["timeframe", "pair"],
        recencyScore: 0.9,
        proximityScore: 0.9,
      });
      profile = recordSmtFeedback(profile, {
        sentiment: "less",
        conceptId: smt1m.id,
        timeframe: "1m",
        pairKey: "MNQ/MES",
        replayTime: 1764600900,
        source: "smt_line",
        reasons: ["timeframe"],
        recencyScore: 0.2,
        proximityScore: 0.2,
      });
    }

    assert.ok((profile.timeframeNudges["1h"] ?? 0) <= SMT_FEEDBACK_TF_MAX);
    assert.ok((profile.timeframeNudges["1m"] ?? 0) >= -SMT_FEEDBACK_TF_MAX);
    assert.ok(Math.abs(profile.pairNudges["MNQ/MES"] ?? 0) <= SMT_FEEDBACK_PAIR_MAX);
    assert.ok(Math.abs(profile.recencyNudge) <= SMT_FEEDBACK_RECENCY_MAX);
    assert.ok(Math.abs(profile.proximityNudge) <= SMT_FEEDBACK_PROXIMITY_MAX);

    const reset = resetSmtFeedbackProfile("sess-g5");
    assert.equal(hasActiveSmtFeedback(reset), false);
    assert.deepEqual(rankSmtConceptsForDisplay(baselineOrder, reset), baselineOrder);
    assert.deepEqual(computeSmtDisplayRank(smt1m, reset), baselineRank1m);
    assert.deepEqual(computeSmtDisplayRank(smt1h, reset), baselineRank1h);
    assert.equal(summarizeSmtFeedbackProfile(reset).summaryText, null);
  });

  it("Guardrail 6: Session A's feedback profile can never affect Session B", () => {
    const storage = makeMemoryStorage();
    let profA = createEmptySmtFeedbackProfile("session-A");
    profA = recordSmtFeedback(profA, {
      sentiment: "more",
      conceptId: "smt_1h_a",
      timeframe: "1h",
      pairKey: "MNQ/MES",
      replayTime: 1764600900,
      source: "smt_line",
      reasons: ["timeframe", "pair"],
    });
    saveSmtFeedbackProfile(profA, storage);

    const reloadedA = loadSmtFeedbackProfile("session-A", storage);
    const loadedB = loadSmtFeedbackProfile("session-B", storage);

    assert.equal(reloadedA.events.length, 1);
    assert.equal(hasActiveSmtFeedback(reloadedA), true);
    assert.equal(loadedB.sessionId, "session-B");
    assert.equal(loadedB.events.length, 0);
    assert.equal(hasActiveSmtFeedback(loadedB), false);

    // Clearing Session A leaves Session B clean and resets Session A
    const clearedA = clearSmtFeedbackProfile("session-A", storage);
    assert.equal(hasActiveSmtFeedback(clearedA), false);
    assert.equal(hasActiveSmtFeedback(loadSmtFeedbackProfile("session-A", storage)), false);
  });
});

describe("M5: Concrete Before/After Emphasis & Sync Protocol", () => {
  it("Concrete before/after at the same replay moment: 1H SMT encouraged, 1m SMT discouraged", () => {
    const replayTime = 1764600900;
    const smt1m = makeSmtConcept({ id: "smt_1m_0945", timeframe: "1m", totalScore: 0.72, startTime: replayTime - 120 });
    const smt1h = makeSmtConcept({ id: "smt_1h_0900", timeframe: "1h", totalScore: 0.68, startTime: replayTime - 2700 });
    const reactions: ReactionEvent[] = [
      { id: "r_1m", conceptId: smt1m.id, symbol: "MNQ", kind: "smt_confirm", time: replayTime - 60, price: 21010, headline: "1m SMT confirmed", detail: "1m divergence", confluenceIds: [] },
      { id: "r_1h", conceptId: smt1h.id, symbol: "MNQ", kind: "smt_confirm", time: replayTime - 2400, price: 21015, headline: "1H SMT confirmed", detail: "1H divergence", confluenceIds: [] },
    ];
    const conceptsById = new Map<string, ConceptObject>([
      [smt1m.id, smt1m],
      [smt1h.id, smt1h],
    ]);

    // BEFORE feedback: baseline order [1m (0.72), 1H (0.68)], both neutral
    const beforeConcepts = rankSmtConceptsForDisplay([smt1m, smt1h], null);
    assert.deepEqual(beforeConcepts.map((c) => c.id), ["smt_1m_0945", "smt_1h_0900"]);
    assert.equal(computeSmtDisplayRank(smt1h, null).emphasis, "neutral");
    assert.equal(computeSmtDisplayRank(smt1m, null).emphasis, "neutral");

    // AFTER feedback: "More like this" on 1H SMT (MNQ/MES) + "Less like this" on 1m SMT
    let profile: SmtFeedbackProfile = createEmptySmtFeedbackProfile("sess-demo");
    profile = recordSmtFeedback(profile, {
      sentiment: "more",
      conceptId: smt1h.id,
      timeframe: "1h",
      pairKey: canonicalPairKey("MNQ", "MES"),
      replayTime,
      source: "smt_line",
      reasons: ["timeframe", "pair"],
    });
    profile = recordSmtFeedback(profile, {
      sentiment: "less",
      conceptId: smt1m.id,
      timeframe: "1m",
      pairKey: canonicalPairKey("MNQ", "MES"),
      replayTime,
      source: "smt_line",
      reasons: ["timeframe"],
    });

    const afterConcepts = rankSmtConceptsForDisplay([smt1m, smt1h], profile);
    const afterReactions = rankSmtReactionsForDisplay(reactions, conceptsById, profile);
    const rank1h = computeSmtDisplayRank(smt1h, profile);
    const rank1m = computeSmtDisplayRank(smt1m, profile);
    const summary = summarizeSmtFeedbackProfile(profile);

    const smt5m = makeSmtConcept({ id: "smt_5m_0915", timeframe: "5m", totalScore: 0.70, startTime: replayTime - 1200 });
    const rank5m = computeSmtDisplayRank(smt5m, profile);

    assert.deepEqual(afterConcepts.map((c) => c.id), ["smt_1h_0900", "smt_1m_0945"]);
    assert.deepEqual(afterReactions.map((r) => r.id), ["r_1h", "r_1m"]);
    assert.equal(rank1h.emphasis, "encouraged");
    assert.equal(rank1h.labelBadge, "Encouraged by you");
    assert.ok(rank1h.adjustedScore > rank1h.baseScore);
    assert.equal(rank1m.emphasis, "discouraged");
    assert.equal(rank1m.labelBadge, null);
    assert.ok(rank1m.adjustedScore < rank1m.baseScore);
    // Unrelated timeframe (5m) stays neutral even though MNQ/MES pair was encouraged
    assert.equal(rank5m.emphasis, "neutral");
    assert.equal(rank5m.labelBadge, null);
    assert.ok(summary.summaryText?.includes("1H SMT"));
    assert.ok(summary.summaryText?.includes("MNQ/MES"));
    assert.ok(summary.summaryText?.includes("1m SMT"));
    assert.equal(profile.events.length, 2);
    assert.equal(profile.events[0].replayTime, replayTime);
    assert.equal(profile.events[0].conceptId, smt1h.id);
  });

  it("Sync allowlist, delta propagation, Practice redaction, and Concepts OFF zero payload", () => {
    assert.equal(
      isAllowedBacktestControl({
        type: "smt-feedback",
        sentiment: "more",
        conceptId: "smt_1h_1",
        timeframe: "1h",
        pairKey: "MNQ/MES",
        replayTime: 1764600900,
        source: "smt_line",
        reasons: ["timeframe", "pair"],
      }),
      true,
    );
    assert.equal(isAllowedBacktestControl({ type: "smt-feedback-reset" }), true);
    assert.equal(
      isAllowedBacktestControl({
        type: "smt-feedback",
        sentiment: "invalid" as never,
        conceptId: "x",
        timeframe: "1h",
        pairKey: "MNQ/MES",
        replayTime: 100,
        source: "smt_line",
      }),
      false,
    );

    const profile = recordSmtFeedback(createEmptySmtFeedbackProfile("sess-sync"), {
      sentiment: "more",
      conceptId: "smt_1h_1",
      timeframe: "1h",
      pairKey: "MNQ/MES",
      replayTime: 1764600900,
      source: "smt_line",
      reasons: ["timeframe", "pair"],
    });

    const baseOverlay: SyncConceptOverlayPayload = {
      enabled: true,
      mode: "learn",
      practiceRevealed: false,
      density: "normal",
      showReactionNotes: true,
      categories: { liquidity: true, fvg: true, blocks: true, structure: true, smt: true, sessions: true },
      pairedSymbol: "MES",
      concepts: [],
      reactions: [],
      checklist: null,
      liveCoach: null,
      closedReview: null,
      smtFeedbackProfile: null,
    };
    const nextOverlay: SyncConceptOverlayPayload = {
      ...baseOverlay,
      smtFeedbackProfile: profile,
    };

    const delta = buildConceptOverlayDelta(baseOverlay, nextOverlay);
    assert.ok(delta);
    assert.deepEqual(delta.smtFeedbackProfile, profile);
    const merged = applyConceptOverlayDelta(baseOverlay, delta, 1764600900);
    assert.deepEqual(merged?.smtFeedbackProfile, profile);

    // Concepts OFF -> null overlay (zero payload)
    const offOverlay = buildConceptOverlayForSync({
      symbol: "MNQ",
      chartTimeframe: "5m",
      currentTime: 1764600900,
      allCandles: {},
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      availableSymbols: ["MNQ", "MES"],
      openPositions: [],
      closedTrades: [],
      ui: {
        enabled: false,
        mode: "learn",
        practiceRevealed: false,
        density: "normal",
        showReactionNotes: true,
        categories: { liquidity: true, fvg: true, blocks: true, structure: true, smt: true, sessions: true },
        timeframes: { "1m": true, "5m": true, "15m": true, "1h": true, "4h": true, "1D": true, "1W": true },
        showSwept: false,
        showUnqualifiedFpfvg: false,
      },
      smtFeedbackProfile: profile,
      visibleWindow: null,
    });
    assert.equal(offOverlay, null);
  });
});
