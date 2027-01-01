/**
 * Regression tests for Daily Bias & Dynamic ICT Market Analysis.
 * Run with: npx tsx src/lib/daily-bias.test.ts
 */

import {
  applyLargeSmtDirectionChange,
  applySmallSmtDirectionChange,
  applySmtPairChange,
  buildStructuredSummaryRows,
  classifyNySessionFromEntryTime,
  classifyNySessionFromMinutes,
  defaultDailyBiasConfig,
  emptyDailyBiasAnalysis,
  emptyDailyBiasRead,
  ensureInitialSnapshot,
  filterLiquidityOptionsForSide,
  formatLargeSmtChip,
  formatLargeSmtSummary,
  formatPdArraysChip,
  formatSessionBadge,
  formatSmallSmtChip,
  formatSmallSmtSummary,
  hasDailyBiasContent,
  hasNarrativeChanged,
  inferLiquiditySide,
  inferPlanBiasFromDailyBias,
  isPlanReadyForSummary,
  isQuickCategoryComplete,
  parseSmtPairInstruments,
  recordConfirmedBiasLearning,
  resolveDailyBiasConfig,
  resolveEffectiveLearnedDefaults,
  switchLiquiditySide,
  switchMarketPhase,
  synthesizeThesisFromDailyBias,
  applyLastUsedDailyBias,
  countCategoryHistoryUsage,
  countOptionHistoryUsage,
  flattenCustomGroupValues,
  formatCustomCategorySummary,
  getLastUsedDailyBiasRead,
  migrateDailyBiasConfig,
  addCategorySubGroup,
  addInlineOption,
  computeFilledProgress,
  createQuickCategory,
  deleteCategoryFromConfig,
  deleteCategorySubGroup,
  deleteInlineOption,
  getNextUnfilledCategory,
  moveCategoryPlacement,
  parseQuickOptionsText,
  renameInlineOption,
  reorderCategoryInTier,
  reorderInlineOptions,
  updateCategorySubGroup,
  getVisibleCategoriesInOrder,
  getHiddenCategories,
  reorderVisibleCategory,
  moveVisibleCategoryToTarget,
  updateCategoryMeta,
  restoreHiddenCategory,
  type DailyBiasConfig,
} from "./daily-bias.ts";
import { computeBiasAnalytics } from "./bias-analytics.ts";
import type { JournalEntry, TradePlan } from "./types.ts";

let passed = 0;
let failed = 0;

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`  ❌ FAIL: ${msg}`);
    failed++;
  } else {
    console.log(`  ✅ PASS: ${msg}`);
    passed++;
  }
}

function assertEqual(actual: unknown, expected: unknown, msg: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    console.error(`  ❌ FAIL: ${msg}`);
    console.error(`     Expected: ${e}`);
    console.error(`     Actual:   ${a}`);
    failed++;
  } else {
    console.log(`  ✅ PASS: ${msg}`);
    passed++;
  }
}

console.log("\n=== 1. Overlapping NY Session Boundaries & Strategy Windows ===");
{
  const s900 = classifyNySessionFromMinutes(9 * 60); // 9:00 AM
  assertEqual(s900.primary, "premarket", "9:00 AM primary = Premarket");
  assertEqual(s900.killZoneActive, true, "9:00 AM Kill Zone = Active");
  assertEqual(s900.strategyWindow, null, "9:00 AM strategyWindow = null");
  assertEqual(formatSessionBadge(s900), "Premarket · NY Kill Zone", "9:00 AM badge");

  const s935 = classifyNySessionFromMinutes(9 * 60 + 35); // 9:35 AM
  assertEqual(s935.primary, "ny_opening", "9:35 AM primary = NY Opening");
  assertEqual(s935.killZoneActive, true, "9:35 AM Kill Zone = Active");
  assertEqual(s935.strategyWindow, "opening_manipulation", "9:35 AM strategyWindow = opening_manipulation");

  const s945 = classifyNySessionFromMinutes(9 * 60 + 45); // 9:45 AM
  assertEqual(s945.primary, "ny_opening", "9:45 AM primary = NY Opening");
  assertEqual(s945.killZoneActive, true, "9:45 AM Kill Zone = Active");
  assertEqual(s945.strategyWindow, "main_entry", "9:45 AM strategyWindow = main_entry");

  const s1015 = classifyNySessionFromMinutes(10 * 60 + 15); // 10:15 AM
  assertEqual(s1015.primary, "post_opening", "10:15 AM primary = Post-Opening");
  assertEqual(s1015.killZoneActive, true, "10:15 AM Kill Zone = Active");
  assertEqual(s1015.strategyWindow, null, "10:15 AM strategyWindow = null");

  const s1115 = classifyNySessionFromMinutes(11 * 60 + 15); // 11:15 AM
  assertEqual(s1115.primary, "post_opening", "11:15 AM primary = Post-Opening");
  assertEqual(s1115.killZoneActive, false, "11:15 AM Kill Zone = Inactive");
  assertEqual(formatSessionBadge(s1115), "Post-Opening", "11:15 AM badge excludes Kill Zone");

  const s1400 = classifyNySessionFromMinutes(14 * 60); // 2:00 PM
  assertEqual(s1400.primary, "outside_ny", "14:00 primary = Outside NY");
  assertEqual(s1400.killZoneActive, false, "14:00 Kill Zone = Inactive");
}

console.log("\n=== 2. Entry-Time Execution Session Classification ===");
{
  const exec = classifyNySessionFromEntryTime("09:42");
  assert(exec !== null, "09:42 parses cleanly");
  assertEqual(exec?.primary, "ny_opening", "09:42 = NY Opening");
  assertEqual(exec?.killZoneActive, true, "09:42 = Kill Zone Active");
  assertEqual(exec?.strategyWindow, "main_entry", "09:42 = 9:40–9:50 Entry Window");
  assertEqual(classifyNySessionFromEntryTime(""), null, "Empty entry time returns null");
}

console.log("\n=== 3. Large SMT vs. Small SMT Separation & 1M Exclusion ===");
{
  const def = defaultDailyBiasConfig();
  assert(
    !def.largeSmtTimeframes.some((t) => t.id.toLowerCase() === "1m" || t.label.toUpperCase() === "1M"),
    "Default Large SMT timeframes strictly exclude 1M",
  );
  assertEqual(
    def.largeSmtTimeframes.map((t) => t.label),
    ["Daily", "4H", "1H", "15M", "5M"],
    "Default Large SMT timeframes match confirmed hierarchy",
  );

  const injected: DailyBiasConfig = {
    ...def,
    largeSmtTimeframes: [...def.largeSmtTimeframes, { id: "1m", label: "1M", enabled: true }],
  };
  const resolved = resolveDailyBiasConfig(injected);
  assert(
    !resolved.largeSmtTimeframes.some((t) => t.id.toLowerCase() === "1m" || t.label.toUpperCase() === "1M"),
    "resolveDailyBiasConfig strips 1M from Large SMT even if injected",
  );

  assertEqual(
    formatLargeSmtSummary({
      direction: "bullish",
      timeframe: { id: "15m", label: "15M" },
      pair: { id: "nq_es", label: "NQ / ES" },
    }),
    "Large: Bull 15M NQ / ES",
    "Large SMT summary format",
  );

  assertEqual(
    formatSmallSmtSummary({ direction: "bullish", timeframe: "1M", smtType: "wick" }),
    "Small: Bull 1M · Wick SMT",
    "Small SMT summary with Wick SMT",
  );

  assertEqual(
    formatSmallSmtSummary({ direction: "bullish", timeframe: "1M", smtType: null }),
    "Small: Bull 1M",
    "Small SMT summary without Body/Wick shows only direction + 1M",
  );
}

console.log("\n=== 4. Immutable Initial Snapshot vs. Current Market Read ===");
{
  const base = emptyDailyBiasAnalysis();
  base.current.dailyBias = { id: "bullish", label: "Bullish" };
  base.current.largeSmt = { direction: "bullish", timeframe: { id: "1h", label: "1H" } };

  const t1 = 1765200000000;
  const frozen1 = ensureInitialSnapshot(base, "Initial read", t1);
  assert(Boolean(frozen1.initialSnapshot), "First continue freezes initialSnapshot");
  assertEqual(frozen1.initialSnapshot?.read.dailyBias?.label, "Bullish", "Original Plan captured Bullish");
  assertEqual(frozen1.initialSnapshot?.capturedAt, t1, "Original Plan captured exact timestamp");

  // Mutate Current Market Read afterwards
  const updated = {
    ...frozen1,
    current: {
      ...frozen1.current,
      dailyBias: { id: "bearish", label: "Bearish" },
    },
  };
  const frozen2 = ensureInitialSnapshot(updated, "Updated read", t1 + 600000);
  assertEqual(frozen2.initialSnapshot?.capturedAt, t1, "Second continue NEVER overwrites initialSnapshot timestamp");
  assertEqual(frozen2.initialSnapshot?.read.dailyBias?.label, "Bullish", "Original Plan stays immutable (Bullish)");
  assertEqual(frozen2.current.dailyBias?.label, "Bearish", "Current Market Read reflects update (Bearish)");
  assertEqual(
    hasNarrativeChanged(frozen2.initialSnapshot?.read, frozen2.current),
    true,
    "hasNarrativeChanged detects evolution",
  );
}

console.log("\n=== 5. Compatibility: Content Check, Thesis Synthesis & Bias Mapping ===");
{
  const empty = emptyDailyBiasAnalysis();
  assertEqual(hasDailyBiasContent(empty.current), false, "Empty read has no content");

  empty.current.dailyBias = { id: "bearish", label: "Bearish" };
  empty.current.pdArrays = [{ id: "fvg", label: "FVG" }];
  assertEqual(hasDailyBiasContent(empty.current), true, "Tagged read has content");
  assertEqual(inferPlanBiasFromDailyBias(empty.current), "short", "Bearish maps to short");
  assert(
    synthesizeThesisFromDailyBias(empty.current).includes("Daily Bias: Bearish") &&
      synthesizeThesisFromDailyBias(empty.current).includes("FVG"),
    "Synthesizes clean fallback thesis",
  );
}

console.log("\n=== 6. Structured Collapsed Summary Rows & Customisation ===");
{
  const def = defaultDailyBiasConfig();
  const read = emptyDailyBiasAnalysis().current;
  read.dailyBias = { id: "bullish", label: "Bullish" };
  read.marketPhase = { id: "distribution", label: "Distribution" };
  read.largeSmt = {
    direction: "bearish",
    timeframe: { id: "15m", label: "15M" },
    pair: { id: "nq_es", label: "NQ / ES" },
  };
  read.smallSmt = {
    direction: "bullish",
    timeframe: "1M",
    smtType: "body",
  };
  read.liquidity = [{ id: "ssl", label: "SSL" }];
  read.pdArrays = [{ id: "bisi", label: "BISI" }];
  read.nyManipulation = { expectedDelivery: { id: "bullish", label: "Bullish" } };
  read.custom = {
    custom_macro: {
      categoryLabel: "Macro Driver",
      values: [{ id: "cpi", label: "CPI Day" }],
    },
  };

  const rows = buildStructuredSummaryRows(read, def);
  assertEqual(
    rows.map((r) => `${r.label}: ${r.value}`),
    [
      "Daily Bias: Bullish",
      "Market Phase: Distribution",
      "Large SMT: Bearish · 15M · NQ / ES",
      "Small SMT: Bullish · 1M · Body",
      "Liquidity: SSL",
      "PD Array: BISI",
      "Expected Delivery: Bullish",
      "Macro Driver: CPI Day",
    ],
    "Builds clean structured Label: Value rows, keeps Large/Small SMT separate, omits empty fields, preserves historical custom category",
  );

  // Customise summary labels, order, and disable one field
  const customCfg: DailyBiasConfig = {
    ...def,
    summaryFields: (def.summaryFields ?? []).map((f) => {
      if (f.id === "daily_bias") return { ...f, label: "HTF Bias", order: 1 };
      if (f.id === "large_smt") return { ...f, label: "HTF SMT", order: 0 };
      if (f.id === "market_phase") return { ...f, enabled: false };
      return f;
    }),
  };
  const customRows = buildStructuredSummaryRows(read, customCfg);
  assertEqual(customRows[0].label, "HTF SMT", "Custom summary order places HTF SMT first");
  assertEqual(customRows[1].label, "HTF Bias", "Custom summary label renames Daily Bias to HTF Bias");
  assert(
    !customRows.some((r) => r.id === "market_phase"),
    "Disabled summary field is omitted from collapsed summary",
  );
}

console.log("\n=== 7. Conditional BSL / SSL Liquidity Filtering & Clearing ===");
{
  const def = defaultDailyBiasConfig();
  const liqOptions = def.categories.find((c) => c.id === "liquidity")?.options ?? [];
  const sslOptions = filterLiquidityOptionsForSide(liqOptions, "ssl");
  const bslOptions = filterLiquidityOptionsForSide(liqOptions, "bsl");

  assert(sslOptions.some((o) => o.id === "asian_low"), "SSL includes Asian Low");
  assert(sslOptions.some((o) => o.id === "pdl"), "SSL includes PDL");
  assert(!sslOptions.some((o) => o.id === "asian_high"), "SSL excludes Asian High");
  assert(!sslOptions.some((o) => o.id === "pdh"), "SSL excludes PDH");

  assert(bslOptions.some((o) => o.id === "asian_high"), "BSL includes Asian High");
  assert(bslOptions.some((o) => o.id === "pdh"), "BSL includes PDH");
  assert(!bslOptions.some((o) => o.id === "asian_low"), "BSL excludes Asian Low");
  assert(!bslOptions.some((o) => o.id === "pdl"), "BSL excludes PDL");

  const read = emptyDailyBiasAnalysis().current;
  const withSsl = { ...read, ...switchLiquiditySide(read, "ssl") };
  assertEqual(withSsl.liquiditySide, "ssl", "switchLiquiditySide sets liquiditySide to ssl");
  assertEqual(inferLiquiditySide(withSsl), "ssl", "inferLiquiditySide infers ssl");

  const withSslLevels = {
    ...withSsl,
    liquidity: [
      { id: "asian_low", label: "Asian Low" },
      { id: "pdl", label: "PDL" },
    ],
  };
  const switchedToBsl = { ...withSslLevels, ...switchLiquiditySide(withSslLevels, "bsl") };
  assertEqual(switchedToBsl.liquiditySide, "bsl", "Switching SSL -> BSL updates side");
  assert(
    !(switchedToBsl.liquidity ?? []).some((x) => x.id === "asian_low" || x.id === "pdl" || x.id === "ssl"),
    "Switching SSL -> BSL immediately clears opposite-side sell levels",
  );
}

console.log("\n=== 8. Pair-Aware Large/Small SMT, Developing & No-SMT Cleanup ===");
{
  assertEqual(parseSmtPairInstruments("NQ / ES"), ["NQ", "ES"], "Parses NQ / ES pair");
  assertEqual(parseSmtPairInstruments("ES / YM"), ["ES", "YM"], "Parses ES / YM pair");

  const defaults = {
    largeSmtTimeframe: { id: "4h", label: "4H" },
    largeSmtPair: { id: "nq_es", label: "NQ / ES" },
    smallSmtPair: { id: "nq_es", label: "NQ / ES" },
    updatedAt: 1,
  };
  const bullishLarge = applyLargeSmtDirectionChange(undefined, "bullish", defaults);
  assertEqual(bullishLarge.direction, "bullish", "Sets Large SMT bullish");
  assertEqual(bullishLarge.timeframe?.label, "4H", "Preselects learned 4H timeframe");
  assertEqual(bullishLarge.pair?.label, "NQ / ES", "Preselects learned NQ / ES pair");

  const withDiv = {
    ...bullishLarge,
    direction: "bullish" as const,
    leaderInstrument: "NQ",
    laggardInstrument: "ES",
    status: "confirmed" as const,
  };
  const changedPair = applySmtPairChange(withDiv, { id: "es_ym", label: "ES / YM" });
  assertEqual(changedPair.pair?.label, "ES / YM", "Updates SMT pair to ES / YM");
  assertEqual(changedPair.leaderInstrument, undefined, "Clears stale leaderInstrument NQ not in ES / YM");
  assertEqual(changedPair.laggardInstrument, "ES", "Keeps laggardInstrument ES still present in ES / YM");

  const developing = applyLargeSmtDirectionChange(withDiv, "developing", defaults);
  assertEqual(developing.direction, "developing", "Switches Large SMT to developing");
  assertEqual(developing.status, null, "Clears confirmed status on developing");

  const noSmt = applyLargeSmtDirectionChange(withDiv, "none", defaults);
  assertEqual(noSmt.direction, "none", "Switches Large SMT to none");
  assertEqual(noSmt.timeframe, null, "Clears timeframe on No SMT");
  assertEqual(noSmt.pair, null, "Clears pair on No SMT");
  assertEqual(noSmt.leaderInstrument, undefined, "Clears leaderInstrument on No SMT");
  assertEqual(noSmt.status, null, "Clears status on No SMT");

  const smallBull = applySmallSmtDirectionChange(undefined, "bullish", defaults);
  assertEqual(smallBull.timeframe, "1M", "Small SMT locks timeframe to 1M");
  assertEqual(smallBull.pair?.label, "NQ / ES", "Small SMT applies learned pair default");
  const smallNone = applySmallSmtDirectionChange(
    { ...smallBull, direction: "bullish", smtType: "wick", outcome: "respected" },
    "none",
    defaults,
  );
  assertEqual(smallNone.smtType, null, "Small SMT clears smtType on No SMT");
  assertEqual(smallNone.outcome, null, "Small SMT clears outcome on No SMT");
  assertEqual(smallNone.pair, null, "Small SMT clears pair on No SMT");
}

console.log("\n=== 9. Market Phase Contextual Clearing & Learned Defaults ===");
{
  const read = emptyDailyBiasAnalysis().current;
  const retBase = { ...read, marketPhase: { id: "retracement", label: "Retracement" }, marketPhaseContext: { id: "into_fvg_ob", label: "Into FVG / OB" } };
  const retSame = { ...retBase, ...switchMarketPhase(retBase, { id: "retracement", label: "Retracement" }) };
  assertEqual(retSame.marketPhase?.id, "retracement", "Keeps Market Phase Retracement");
  assertEqual(retSame.marketPhaseContext?.id, "into_fvg_ob", "Preserves compatible Retracement context");

  const exp = { ...retSame, ...switchMarketPhase(retSame, { id: "expansion", label: "Expansion" }) };
  assertEqual(exp.marketPhase?.id, "expansion", "Switches Market Phase to Expansion");
  assertEqual(exp.marketPhaseContext, null, "Clears incompatible Retracement sub-context on switch");

  let cfg = defaultDailyBiasConfig();
  const sampleRead = emptyDailyBiasAnalysis().current;
  sampleRead.largeSmt = {
    direction: "bullish",
    timeframe: { id: "4h", label: "4H" },
    pair: { id: "nq_es", label: "NQ / ES" },
  };
  sampleRead.smallSmt = {
    direction: "bullish",
    timeframe: "1M",
    pair: { id: "nq_es", label: "NQ / ES" },
  };
  cfg = recordConfirmedBiasLearning(cfg, sampleRead);
  cfg = recordConfirmedBiasLearning(cfg, sampleRead);
  const learned = resolveEffectiveLearnedDefaults(cfg, []);
  assertEqual(learned.largeSmtTimeframe?.label, "4H", "Learns 4H after repeated confirmed plans");
  assertEqual(learned.largeSmtPair?.label, "NQ / ES", "Learns NQ / ES after repeated confirmed plans");
}

console.log("\n=== 10. Structured Bias Analytics Engine (1-to-1 Join & Legacy Safety) ===");
{
  const plan1: TradePlan = {
    id: "plan-1",
    date: "2026-12-01",
    createdAt: 1,
    updatedAt: 1,
    instrument: "NQ",
    bias: "long",
    thesis: "Bullish draw on BSL",
    invalidation: "",
    rules: [],
    status: "executed",
    dailyBias: {
      v: 1,
      updatedAt: 1,
      current: {
        dailyBias: { id: "bullish", label: "Bullish" },
        marketPhase: { id: "expansion", label: "Expansion" },
        liquiditySide: "bsl",
        liquidity: [
          { id: "bsl", label: "BSL" },
          { id: "pdh", label: "PDH" },
        ],
        largeSmt: {
          direction: "bullish",
          timeframe: { id: "4h", label: "4H" },
          pair: { id: "nq_es", label: "NQ / ES" },
          status: "confirmed",
        },
        pdArrays: [{ id: "fvg", label: "FVG" }],
      },
      initialSnapshot: {
        capturedAt: 1,
        session: classifyNySessionFromMinutes(9 * 60 + 45, 1),
        read: {
          dailyBias: { id: "neutral", label: "Neutral" },
        },
      },
    },
  };

  const makeEntry = (id: string, planId: string | undefined, pnl: number, rr: number): JournalEntry => ({
    id,
    date: "2026-12-01",
    createdAt: 1,
    updatedAt: 1,
    instrument: "NQ",
    direction: "long",
    pnl,
    rr,
    setup: "ICT",
    notes: "",
    images: [],
    planId,
  });

  const entries: JournalEntry[] = [
    makeEntry("t1", "plan-1", 400, 2.0),
    makeEntry("t2", "plan-1", 200, 1.0),
    makeEntry("t3", undefined, -150, -1.0), // legacy unlinked trade
  ];

  const currentAnalytics = computeBiasAnalytics(entries, [plan1], "daily_bias", "current");
  assertEqual(currentAnalytics.coverage.totalTrades, 3, "Counts all 3 total trades");
  assertEqual(currentAnalytics.coverage.withStructuredBias, 2, "Counts 2 trades linked to structured plans");
  assertEqual(currentAnalytics.coverage.legacyUnlinked, 1, "Counts 1 legacy unlinked trade safely");
  assertEqual(currentAnalytics.rows.length, 1, "Daily Bias dimension has 1 slice (Bullish)");
  assertEqual(currentAnalytics.rows[0].trades, 2, "Bullish slice has 2 trades (no double-counting)");
  assertEqual(currentAnalytics.rows[0].netPnl, 600, "Bullish slice netPnl = 600");

  const initialAnalytics = computeBiasAnalytics(entries, [plan1], "daily_bias", "initial");
  assertEqual(initialAnalytics.rows[0].label, "Neutral", "Original Plan snapshot mode reads initialSnapshot");
}

console.log("\n=== 11. Auto-Collapse Completion Rules, Compact Chips & Summary Mode Readiness ===");
{
  const read = emptyDailyBiasAnalysis().current;

  // Compact chip formatters
  assertEqual(
    formatLargeSmtChip({
      direction: "bullish",
      timeframe: { id: "daily_copy", label: "Daily Copy" },
      pair: { id: "nq_es", label: "NQ / ES" },
    }),
    "Bullish · Daily Copy · NQ/ES",
    "formatLargeSmtChip produces compact gold pill text",
  );
  assertEqual(
    formatLargeSmtChip({ direction: "none" }),
    "No SMT",
    "formatLargeSmtChip handles No SMT cleanly",
  );
  assertEqual(
    formatSmallSmtChip({
      direction: "bullish",
      timeframe: "1M",
      smtType: "body",
      pair: { id: "nq_es", label: "NQ / ES" },
    }),
    "Bullish · 1M · Body · NQ/ES",
    "formatSmallSmtChip includes direction, 1M, type, and pair",
  );
  assertEqual(
    formatPdArraysChip([{ id: "fvg", label: "FVG", direction: "bullish", state: "fresh" }]),
    "FVG · Bullish · Fresh",
    "formatPdArraysChip summarizes single PD array with metadata",
  );
  assertEqual(
    formatPdArraysChip([
      { id: "fvg", label: "FVG" },
      { id: "ob", label: "OB" },
    ]),
    "FVG, OB",
    "formatPdArraysChip keeps multiple PD arrays compact",
  );

  // Category completion rules
  assertEqual(isQuickCategoryComplete("market_phase", read), false, "Empty market_phase is incomplete");
  read.marketPhase = { id: "expansion", label: "Expansion" };
  assertEqual(isQuickCategoryComplete("market_phase", read), true, "Selected market_phase is complete (optional context does not block)");

  assertEqual(isQuickCategoryComplete("large_smt", read), false, "Empty large_smt is incomplete");
  read.largeSmt = { direction: "bullish" };
  assertEqual(isQuickCategoryComplete("large_smt", read), false, "Large SMT bullish requires timeframe, pair, sweep & validity");
  read.largeSmt = {
    direction: "bullish",
    timeframe: { id: "daily_copy", label: "Daily Copy" },
    pair: { id: "nq_es", label: "NQ / ES" },
    leaderInstrument: "NQ",
    laggardInstrument: "ES",
    status: "confirmed",
  };
  assertEqual(isQuickCategoryComplete("large_smt", read), true, "Large SMT completes once direction, timeframe, pair, sweep, and validity are set");
  assertEqual(
    isQuickCategoryComplete("large_smt", { ...read, largeSmt: { direction: "none" } }),
    true,
    "Large SMT No SMT completes immediately",
  );
  assertEqual(
    isQuickCategoryComplete("large_smt", {
      ...read,
      largeSmt: {
        direction: "developing",
        timeframe: { id: "4h", label: "4H" },
        pair: { id: "nq_es", label: "NQ / ES" },
      },
    }),
    true,
    "Large SMT Developing completes once timeframe and pair are set",
  );

  assertEqual(isQuickCategoryComplete("small_smt", read), false, "Empty small_smt is incomplete");
  read.smallSmt = { direction: "bullish", timeframe: "1M", smtType: "body", pair: { id: "nq_es", label: "NQ / ES" } };
  assertEqual(isQuickCategoryComplete("small_smt", read), true, "Small SMT completes with direction + pair + type (optional follow-through does not block)");
  assertEqual(
    isQuickCategoryComplete("small_smt", { ...read, smallSmt: { direction: "none", timeframe: "1M" } }),
    true,
    "Small SMT No SMT completes immediately",
  );

  assertEqual(isQuickCategoryComplete("liquidity", read), false, "Empty liquidity is incomplete");
  read.liquiditySide = "bsl";
  assertEqual(isQuickCategoryComplete("liquidity", read), false, "Liquidity requires at least one target level");
  read.liquidity = [{ id: "pdh", label: "PDH" }];
  assertEqual(isQuickCategoryComplete("liquidity", read), false, "Liquidity requires status on selected target level");
  read.liquidity = [{ id: "pdh", label: "PDH", status: { id: "swept", label: "Swept" } }];
  assertEqual(isQuickCategoryComplete("liquidity", read), true, "Liquidity completes with side + target level + status");

  assertEqual(isQuickCategoryComplete("pd_arrays", read), false, "Empty pd_arrays is incomplete");
  read.pdArrays = [{ id: "fvg", label: "FVG" }];
  assertEqual(isQuickCategoryComplete("pd_arrays", read), false, "PD Array requires direction and state");
  read.pdArrays = [{ id: "fvg", label: "FVG", direction: "bullish", state: "fresh" }];
  assertEqual(isQuickCategoryComplete("pd_arrays", read), true, "PD Array completes with array + direction + state (optional HTF/zone do not block)");

  assertEqual(isQuickCategoryComplete("execution_state", read, ""), false, "Empty execution_state is incomplete");
  assertEqual(isQuickCategoryComplete("execution_state", read, "calm"), true, "Execution state completes once state is selected (optional note does not block)");

  // Plan summary readiness
  const coreKeys = ["market_phase", "large_smt", "small_smt", "liquidity", "pd_arrays", "execution_state"];
  assertEqual(isPlanReadyForSummary(read, coreKeys, "calm"), false, "Plan not ready for summary without Daily Bias");
  read.dailyBias = { id: "bullish", label: "Bullish" };
  assertEqual(isPlanReadyForSummary(read, coreKeys, "calm"), true, "Plan transitions to Summary Mode when Daily Bias + core categories are complete");
  assertEqual(isPlanReadyForSummary(read, coreKeys, ""), false, "Plan stays in capture mode if any required category is incomplete");
}

console.log("\n=== 12. Schema v2 Migration, Sub-Parts, History Safety & Same-As-Yesterday ===");
{
  const legacyV1: DailyBiasConfig = {
    ...defaultDailyBiasConfig(),
    schemaVersion: undefined,
    categories: [
      ...defaultDailyBiasConfig().categories,
      {
        id: "cat_custom_news",
        label: "News Driver",
        tier: "quick",
        order: 12,
        builtIn: false,
        kind: "multi",
        options: [{ id: "opt_cpi", label: "CPI", enabled: true }],
      },
    ],
  };
  const migrated = migrateDailyBiasConfig(legacyV1);
  assertEqual(migrated.v, 1, "Migration retains v: 1 for Drive/cache compatibility");
  assertEqual(migrated.schemaVersion, 2, "Migration sets schemaVersion: 2");
  const liqCat = migrated.categories.find((c) => c.id === "liquidity");
  assertEqual(liqCat?.icon, "droplet", "Migration enriches built-in categories with default icon");
  assertEqual(liqCat?.accentColor, "emerald", "Migration enriches built-in categories with default accentColor");
  const customCat = migrated.categories.find((c) => c.id === "cat_custom_news");
  assertEqual(customCat?.label, "News Driver", "Migration preserves legacy custom categories");
  assertEqual(customCat?.options?.[0]?.id, "opt_cpi", "Migration preserves legacy option IDs");

  const groupValues = {
    grp_levels: {
      groupName: "Key Levels",
      selections: [
        { id: "opt_1", label: "Midnight Open", state: { id: "st_swept", label: "Swept" } },
        { id: "opt_2", label: "8:30 Open", state: null },
      ],
    },
  };
  const flattened = flattenCustomGroupValues(groupValues);
  assertEqual(flattened.length, 2, "Flattens custom sub-part selections into LabeledValue snapshots");
  assertEqual(flattened[0]?.label, "Midnight Open (Swept)", "Flattened snapshot includes state label");
  assertEqual(
    formatCustomCategorySummary({ categoryLabel: "Opens", groupValues, values: flattened }),
    "Midnight Open · Swept · 8:30 Open",
    "Formats custom sub-part summary cleanly for category tiles",
  );

  const hist1 = emptyDailyBiasAnalysis().current;
  hist1.dailyBias = { id: "bullish", label: "Bullish" };
  hist1.liquiditySide = "ssl";
  hist1.liquidity = [{ id: "pdl", label: "PDL", status: { id: "swept", label: "Swept" } }];
  hist1.custom = {
    cat_custom_news: {
      categoryLabel: "News Driver",
      values: [{ id: "opt_cpi", label: "CPI" }],
    },
  };
  assertEqual(countCategoryHistoryUsage("cat_custom_news", [hist1, null]), 1, "Counts category history usage");
  assertEqual(countOptionHistoryUsage("cat_custom_news", "opt_cpi", [hist1]), 1, "Counts option history usage");
  assertEqual(countOptionHistoryUsage("liquidity", "pdl", [hist1]), 1, "Counts built-in option history usage");

  const lastUsed = getLastUsedDailyBiasRead([null, hist1]);
  assert(lastUsed !== null, "Finds most recent non-empty historical read");
  const cloned = applyLastUsedDailyBias(lastUsed!);
  cloned.dailyBias = { id: "bearish", label: "Bearish" };
  assertEqual(hist1.dailyBias?.label, "Bullish", "applyLastUsedDailyBias clones without mutating history");
}

console.log("\n=== 13. Pass 2 — Migration Idempotency, Legacy SMT Split & Independent SMT Lifecycle ===");
{
  // 1. Legacy v1 config with single combined "smt" category
  const legacyWithCombinedSmt: DailyBiasConfig = {
    ...defaultDailyBiasConfig(),
    schemaVersion: undefined,
    updatedAt: 1700000000000,
    categories: [
      ...defaultDailyBiasConfig().categories.filter((c) => c.id !== "large_smt" && c.id !== "small_smt"),
      {
        id: "smt",
        label: "SMT",
        tier: "more",
        order: 2,
        builtIn: true,
        showInSummary: true,
      },
    ],
  };
  const inputSnapshot = JSON.stringify(legacyWithCombinedSmt);

  const pass1 = migrateDailyBiasConfig(legacyWithCombinedSmt);
  const pass2 = migrateDailyBiasConfig(pass1);
  const pass3 = resolveDailyBiasConfig(pass2);

  assertEqual(
    JSON.stringify(legacyWithCombinedSmt),
    inputSnapshot,
    "Migration is pure and never mutates the caller's config object",
  );
  assertEqual(
    pass2,
    pass1,
    "Migration is strictly idempotent: migrate(migrate(legacy)) deep-equals migrate(legacy)",
  );
  assertEqual(
    pass3,
    pass1,
    "resolveDailyBiasConfig after migration produces identical output with zero drift",
  );
  assertEqual(
    pass1.updatedAt,
    1700000000000,
    "Migration preserves original updatedAt (does not stamp a fake write timestamp)",
  );

  // 2. Legacy "smt" expands into independent large_smt + small_smt inheriting tier
  const largeCat = pass1.categories.find((c) => c.id === "large_smt");
  const smallCat = pass1.categories.find((c) => c.id === "small_smt");
  assert(Boolean(largeCat) && Boolean(smallCat), "Legacy combined smt expands into both large_smt and small_smt");
  assert(!pass1.categories.some((c) => c.id === "smt"), "No stale combined smt category remains after migration");
  assertEqual(largeCat?.tier, "more", "Expanded large_smt inherits legacy smt tier");
  assertEqual(smallCat?.tier, "more", "Expanded small_smt inherits legacy smt tier");

  // 3. Independent rename, hide, reorder, and delete of large_smt and small_smt
  const customized: DailyBiasConfig = {
    ...pass1,
    categories: pass1.categories
      .filter((c) => c.id !== "small_smt")
      .map((c) => (c.id === "large_smt" ? { ...c, label: "HTF Divergence", tier: "hidden", order: 99 } : c)),
    deletedCategoryIds: ["small_smt"],
  };
  const reloaded = resolveDailyBiasConfig(customized);
  const reloadedLarge = reloaded.categories.find((c) => c.id === "large_smt");
  assertEqual(reloadedLarge?.label, "HTF Divergence", "Independent rename of large_smt persists across reload");
  assertEqual(reloadedLarge?.tier, "hidden", "Independent hide of large_smt persists across reload");
  assert(
    !reloaded.categories.some((c) => c.id === "small_smt"),
    "Independent delete of small_smt persists via deletedCategoryIds",
  );
  assertEqual(reloaded.deletedCategoryIds, ["small_smt"], "deletedCategoryIds is preserved across reload");

  // 4. Reset to defaults restores both large_smt and small_smt
  const restored = resolveDailyBiasConfig(null);
  assert(
    restored.categories.some((c) => c.id === "large_smt") && restored.categories.some((c) => c.id === "small_smt"),
    "Reset to defaults restores both independent large_smt and small_smt",
  );

  // 5. History usage counts & readability stay independent even after deletion
  const histLargeOnly = emptyDailyBiasAnalysis().current;
  histLargeOnly.largeSmt = { direction: "bullish", timeframe: { id: "4h", label: "4H" } };
  const histSmallOnly = emptyDailyBiasAnalysis().current;
  histSmallOnly.smallSmt = { direction: "bearish", timeframe: "1M", smtType: "wick" };

  assertEqual(countCategoryHistoryUsage("large_smt", [histLargeOnly, histSmallOnly]), 1, "Counts large_smt history independently");
  assertEqual(countCategoryHistoryUsage("small_smt", [histLargeOnly, histSmallOnly]), 1, "Counts small_smt history independently");

  const historicalRows = buildStructuredSummaryRows(histSmallOnly, reloaded);
  assert(
    historicalRows.some((r) => r.id === "small_smt" && r.value.includes("Bearish") && r.value.includes("Wick")),
    "Deleting small_smt from config keeps historical Small SMT entries readable",
  );
}

console.log("\n=== 14. Pass 3 — Unified Model, Quick Create, Inline Option CRUD, Placement Moves & Progress ===");
{
  // 1. parseQuickOptionsText
  assertEqual(
    parseQuickOptionsText("Above ORG, Below ORG, Inside ORG, ORG swept, above org"),
    ["Above ORG", "Below ORG", "Inside ORG", "ORG swept"],
    "parseQuickOptionsText splits commas, trims, and deduplicates case-insensitively",
  );

  // 2. Quick create RTH ORG in More grid with per-option states
  const baseCfg = resolveDailyBiasConfig(null);
  const { config: withRth, category: rthCat } = createQuickCategory(baseCfg, {
    label: "RTH ORG",
    icon: "target",
    accentColor: "emerald",
    tier: "more",
    select: "single",
    optionsText: "Above ORG, Below ORG, Inside ORG, ORG swept",
    enableStates: true,
  });
  assertEqual(rthCat.tier, "more", "Quick create places RTH ORG in More grid");
  assertEqual(rthCat.groups?.length, 1, "Quick create initializes 1 option group");
  assertEqual(rthCat.groups?.[0]?.options.length, 4, "Quick create populates all 4 options");
  assertEqual(rthCat.groups?.[0]?.stateOptions?.length, 3, "Quick create enables default 3 per-option states");
  assert(withRth.categories.some((c) => c.id === rthCat.id), "Created category persisted in config");

  // 3. Inline option add, rename, reorder, delete on built-in Market Phase
  const mpTarget = { kind: "category" as const, categoryId: "market_phase" };
  const addedRes = addInlineOption(withRth, mpTarget, "Expansion Drive");
  assert(addedRes.option !== null, "Inline add creates new Market Phase option");
  const mpAfterAdd = addedRes.config.categories.find((c) => c.id === "market_phase")!;
  assert(
    mpAfterAdd.options?.some((o) => o.id === addedRes.option!.id && o.label === "Expansion Drive") ?? false,
    "Added option appears in Market Phase config immediately",
  );

  const renamedCfg = renameInlineOption(addedRes.config, mpTarget, addedRes.option!.id, "Impulse Drive");
  const mpAfterRename = renamedCfg.categories.find((c) => c.id === "market_phase")!;
  assert(
    mpAfterRename.options?.some((o) => o.id === addedRes.option!.id && o.label === "Impulse Drive") ?? false,
    "Inline rename updates option label",
  );

  const firstTwoIds = (mpAfterRename.options ?? []).slice(0, 2).map((o) => o.id);
  const reorderedCfg = reorderInlineOptions(renamedCfg, mpTarget, [addedRes.option!.id, ...firstTwoIds]);
  const mpAfterReorder = reorderedCfg.categories.find((c) => c.id === "market_phase")!;
  assertEqual(mpAfterReorder.options?.[0]?.id, addedRes.option!.id, "Inline reorder moves option to first position");

  const deletedOptCfg = deleteInlineOption(reorderedCfg, mpTarget, addedRes.option!.id);
  const mpAfterDelete = deletedOptCfg.categories.find((c) => c.id === "market_phase")!;
  assert(
    !(mpAfterDelete.options ?? []).some((o) => o.id === addedRes.option!.id),
    "Inline delete removes option cleanly",
  );

  // 4. Inline add enforces 1M exclusion on Large SMT timeframes
  const blocked1m = addInlineOption(deletedOptCfg, { kind: "configList", field: "largeSmtTimeframes" }, "1M");
  assertEqual(blocked1m.option, null, "Inline add rejects 1M in Large SMT timeframes");
  assert(Boolean(blocked1m.error), "Inline add returns clear error when 1M is attempted");

  // 5. Sub-group add, update, delete on custom category
  const subAdded = addCategorySubGroup(deletedOptCfg, rthCat.id, {
    name: "Reaction",
    select: "multi",
    enableStates: false,
  });
  assert(subAdded.group !== null, "Adds inline sub-group to custom category");
  const subUpdated = updateCategorySubGroup(subAdded.config, rthCat.id, subAdded.group!.id, { select: "single" });
  const rthAfterSub = subUpdated.categories.find((c) => c.id === rthCat.id)!;
  assertEqual(rthAfterSub.groups?.length, 2, "Custom category now has 2 sub-groups");
  assertEqual(rthAfterSub.groups?.[1]?.select, "single", "Sub-group select mode updated to single");
  const subDeleted = deleteCategorySubGroup(subUpdated, rthCat.id, subAdded.group!.id);
  assertEqual(subDeleted.categories.find((c) => c.id === rthCat.id)?.groups?.length, 1, "Deletes sub-group cleanly");

  // 6. Placement moves: More -> Quick -> Hidden & back (syncs with Customise)
  const movedToQuick = moveCategoryPlacement(subDeleted, rthCat.id, "quick", "liquidity");
  const movedCat = movedToQuick.categories.find((c) => c.id === rthCat.id)!;
  assertEqual(movedCat.tier, "quick", "Moves RTH ORG from More to Quick");
  const liqIdx = movedToQuick.categories.findIndex((c) => c.id === "liquidity");
  const rthIdx = movedToQuick.categories.findIndex((c) => c.id === rthCat.id);
  assert(rthIdx === liqIdx - 1, "Inserts dragged tile right before target tile");
  const movedToHidden = moveCategoryPlacement(movedToQuick, rthCat.id, "hidden");
  assertEqual(movedToHidden.categories.find((c) => c.id === rthCat.id)?.tier, "hidden", "Moves category to Hidden");

  // 7. History-safe delete of built-in category (Market Phase) & htf_bias protection + Reset to defaults
  const protectBias = deleteCategoryFromConfig(movedToHidden, "htf_bias");
  assert(protectBias.categories.some((c) => c.id === "htf_bias"), "Primary htf_bias cannot be deleted");
  const delBuiltIn = deleteCategoryFromConfig(movedToHidden, "market_phase");
  assert(!delBuiltIn.categories.some((c) => c.id === "market_phase"), "Deletes built-in Market Phase from active categories");
  assert(delBuiltIn.deletedCategoryIds?.includes("market_phase") ?? false, "Tracks deleted built-in in deletedCategoryIds");
  const reloadedAfterDel = resolveDailyBiasConfig(delBuiltIn);
  assert(!reloadedAfterDel.categories.some((c) => c.id === "market_phase"), "Deleted built-in stays deleted across reload");
  const histRead = emptyDailyBiasAnalysis().current;
  histRead.marketPhase = { id: "expansion", label: "Expansion" };
  const histRows = buildStructuredSummaryRows(histRead, reloadedAfterDel);
  assert(
    histRows.some((r) => r.id === "market_phase" && r.value === "Expansion"),
    "Historical entries remain readable via label snapshot after deleting Market Phase",
  );
  const resetCfg = resolveDailyBiasConfig(null);
  assert(resetCfg.categories.some((c) => c.id === "market_phase"), "Reset to defaults restores deleted built-in category");

  // 8. Unified filled progress across Quick + More grids
  const prog = computeFilledProgress(
    [{ filled: true }, { filled: true }, { filled: false }],
    [{ filled: true }, { filled: false }, { filled: false }],
  );
  assertEqual(prog.filled, 3, "Unified progress counts filled items across both grids");
  assertEqual(prog.total, 6, "Unified progress totals items across both grids");
  assertEqual(prog.quickUnfilled, 1, "Tracks unfilled Quick items");
  assertEqual(prog.moreUnfilled, 2, "Tracks unfilled More items");
}

console.log("\n=== 15. Pass 4 — Focus Mode Next-Unfilled Traversal & Keyboard Tier Reorder ===");
{
  const rail = [
    { key: "market_phase", filled: true },
    { key: "large_smt", filled: false },
    { key: "small_smt", filled: true },
    { key: "liquidity", filled: false },
    { key: "po3", filled: false },
  ];
  assertEqual(
    getNextUnfilledCategory(rail, "market_phase"),
    "large_smt",
    "Advances from filled first category to next unfilled Quick category",
  );
  assertEqual(
    getNextUnfilledCategory(rail, "large_smt"),
    "liquidity",
    "Skips already-filled small_smt to land on next unfilled category",
  );
  assertEqual(
    getNextUnfilledCategory(rail, "po3"),
    "large_smt",
    "Wraps around to earlier unfilled category if any remain",
  );
  assertEqual(
    getNextUnfilledCategory(rail.map((r) => ({ ...r, filled: true })), "market_phase"),
    null,
    "Returns null when all categories are filled so Done exits to overview",
  );

  const base = resolveDailyBiasConfig(null);
  const quickBefore = base.categories.filter((c) => c.id !== "htf_bias" && c.tier === "quick").map((c) => c.id);
  const movedLater = reorderCategoryInTier(base, quickBefore[0]!, 1);
  assertEqual(movedLater.moved, true, "Moves first Quick category later by 1");
  assertEqual(movedLater.newIndex, 1, "Reports updated 0-based index in tier");
  const quickAfter = movedLater.config.categories
    .filter((c) => c.id !== "htf_bias" && c.tier === "quick")
    .map((c) => c.id);
  assertEqual(quickAfter[1], quickBefore[0], "Swapped first Quick category into second slot");
  assertEqual(quickAfter[0], quickBefore[1], "Previous second Quick category moved into first slot");

  const boundaryNoop = reorderCategoryInTier(base, quickBefore[0]!, -1);
  assertEqual(boundaryNoop.moved, false, "Boundary move earlier on first item is a no-op");

  const protectBiasReorder = reorderCategoryInTier(base, "htf_bias", 1);
  assertEqual(protectBiasReorder.moved, false, "Primary htf_bias cannot be reordered via tier reorder");
}

console.log("\n=== 16. Pass 5 — Unified Continuous Grid, Compact Meta Edit & Hidden Strip ===");
{
  const base = resolveDailyBiasConfig(null);
  const visible = getVisibleCategoriesInOrder(base);
  assertEqual(visible.length, 12, "Default unified grid has 12 visible categories (excluding htf_bias)");
  assert(!visible.some((c) => c.id === "htf_bias"), "Unified grid excludes primary htf_bias");
  // Quick items come first, then former More items
  const firstMoreIdx = visible.findIndex((c) => c.tier !== "quick");
  assert(firstMoreIdx === 6, "Quick-placed categories appear before former More items");

  // Reorder across former Quick/More boundary
  const crossBoundary = reorderVisibleCategory(base, visible[5]!.id, 1);
  assertEqual(crossBoundary.moved, true, "Reorders last Quick item across boundary into former More slot");
  const afterCross = getVisibleCategoriesInOrder(crossBoundary.config);
  assertEqual(afterCross[6]!.id, visible[5]!.id, "Item moved into index 6 in unified grid");
  assertEqual(afterCross[5]!.id, visible[6]!.id, "Former More item moved into index 5 in unified grid");

  // Drag-and-drop moveVisibleCategoryToTarget
  const dragged = moveVisibleCategoryToTarget(base, "delivery", "market_phase");
  const afterDrag = getVisibleCategoriesInOrder(dragged);
  assertEqual(afterDrag[0]!.id, "delivery", "moveVisibleCategoryToTarget moves delivery to first slot");
  assertEqual(afterDrag[0]!.tier, "quick", "Backward-compatible tier updates to match target slot");

  // Compact edit sheet metadata: rename, icon, color, hide & restore
  const edited = updateCategoryMeta(base, "po3", {
    label: "AMD Cycle",
    icon: "bolt",
    accentColor: "rose",
    hidden: true,
  });
  const hiddenList = getHiddenCategories(edited);
  assertEqual(hiddenList.length, 1, "Hidden strip lists 1 hidden category");
  assertEqual(hiddenList[0]!.id, "po3", "Hidden category is po3");
  assertEqual(hiddenList[0]!.label, "AMD Cycle", "Compact edit updates category label");
  assertEqual(hiddenList[0]!.icon, "bolt", "Compact edit updates category icon");
  assertEqual(hiddenList[0]!.accentColor, "rose", "Compact edit updates category accentColor");
  assert(!getVisibleCategoriesInOrder(edited).some((c) => c.id === "po3"), "Hidden category is removed from visible grid");

  const restored = restoreHiddenCategory(edited, "po3");
  assertEqual(getHiddenCategories(restored).length, 0, "Restored category leaves Hidden strip");
  assert(getVisibleCategoriesInOrder(restored).some((c) => c.id === "po3"), "Restored category returns to visible grid");
}

console.log("\n=== 17. Pass 5 Follow-Up — 1st P.FVG & Gaps Legacy Anchor & Summary Integrity ===");
{
  const cfg = resolveDailyBiasConfig(null);

  // (a) Untouched new read has firstPfvg === undefined and hasDailyBiasContent === false
  const fresh = emptyDailyBiasRead(cfg);
  assertEqual(fresh.firstPfvg, undefined, "Untouched emptyDailyBiasRead leaves firstPfvg undefined");
  assertEqual(hasDailyBiasContent(fresh), false, "Untouched emptyDailyBiasRead has no content");

  // (b) Older entry with anchor ONLY (no direction) is recognized & displayed in summary rows
  const anchorOnlyRead = emptyDailyBiasRead(cfg);
  anchorOnlyRead.firstPfvg = { anchor: { id: "ny_930_1m", label: "9:30 NY Open (1m)" } };
  assertEqual(hasDailyBiasContent(anchorOnlyRead), true, "Anchor-only firstPfvg counts as real saved content");
  const anchorRows = buildStructuredSummaryRows(anchorOnlyRead, cfg);
  assert(
    anchorRows.some((r) => r.id === "first_pfvg" && r.value.includes("9:30 NY Open (1m)")),
    "buildStructuredSummaryRows includes saved anchor label even without direction",
  );

  // (c) Full firstPfvg with direction + status + anchor + gapTags formats completely
  const fullFpRead = emptyDailyBiasRead(cfg);
  fullFpRead.firstPfvg = {
    direction: "bullish",
    status: "respected",
    anchor: { id: "ny_930_1m", label: "9:30 NY Open (1m)" },
    gapTags: [{ id: "nwog", label: "NWOG" }, { id: "ndog", label: "NDOG" }],
  };
  const fullRows = buildStructuredSummaryRows(fullFpRead, cfg);
  assertEqual(
    fullRows.find((r) => r.id === "first_pfvg")?.value,
    "Bullish · Respected · 9:30 NY Open (1m) · NWOG, NDOG",
    "Full firstPfvg summary includes direction, status, anchor, and gap tags",
  );
}

console.log(`\n${"=".repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed out of ${passed + failed} assertions`);
if (failed > 0) {
  console.error("\n🔴 DAILY BIAS TESTS FAILED");
  process.exit(1);
} else {
  console.log("\n🟢 ALL DAILY BIAS TESTS PASSED");
}
