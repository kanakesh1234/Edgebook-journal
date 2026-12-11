/**
 * Daily Bias, Plan & Trade Timing Analytics Engine
 *
 * Joins real executed JournalEntry records with their linked/carried-forward TradePlan
 * via `resolveTradePlan(entry, plans, dailyPlans)` (strictly 1-to-1 per trade, never
 * double-counting trades, never fabricating data, and cleanly handling legacy entries).
 *
 * Generic & data-driven: every built-in Plan field, Setup Quality, Kill Zone, Trade # of Day,
 * Trade Gap bucket, and any user-created custom Plan category automatically surfaces in
 * Analytics without extra per-field code.
 */

import type { JournalEntry, TradePlan } from "./types";
import {
  inferLiquiditySide,
  type DailyBiasRead,
  type LiquiditySide,
  type SmtDirection,
} from "./daily-bias";
import type { MacroRelation } from "./macro-news";
import {
  computeTradeGapAndIndex,
  detectKillZoneFromTime,
  GAP_BUCKET_ORDER,
  gapBucketOf,
  resolveTradePlan,
} from "./trade-timing";

export type BuiltInBiasAnalyticsDimension =
  | "daily_bias"
  | "setup_quality"
  | "kill_zone"
  | "trade_index_of_day"
  | "trade_gap_bucket"
  | "market_phase"
  | "large_smt_presence"
  | "large_smt_direction"
  | "large_smt_timeframe"
  | "large_smt_pair"
  | "large_smt_validity"
  | "small_smt"
  | "smt_confluence"
  | "liquidity_side"
  | "liquidity_ref"
  | "pd_array"
  | "ny_manipulation"
  | "htf_timeframes"
  | "market_structure"
  | "po3"
  | "session_context"
  | "first_pfvg"
  | "delivery"
  | "execution_state"
  | "macro_exposure"
  | "macro_timing"
  | "macro_impact"
  | "macro_family";

export type BiasAnalyticsDimension = BuiltInBiasAnalyticsDimension | `custom:${string}`;

export type BiasReadSnapshotMode = "current" | "initial";

export interface BiasSliceRow {
  key: string;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRate: number; // 0..1 across non-breakeven trades (or 0 when none)
  netPnl: number;
  avgPnl: number; // expectancy in account currency
  totalR: number;
  avgR: number | null;
  rTrades: number;
  profitFactor: number | null;
}

export interface BiasAnalyticsHighlight {
  id: string;
  title: string;
  metric: string;
  detail: string;
  tone: "profit" | "loss" | "neutral";
}

export interface BiasAnalyticsCoverage {
  totalTrades: number;
  linkedToPlan: number;
  withStructuredBias: number;
  withInitialSnapshot: number;
  legacyUnlinked: number;
  withMacroContext: number;
  macroAssociated: number;
}

export interface BiasAnalyticsResult {
  coverage: BiasAnalyticsCoverage;
  rows: BiasSliceRow[];
  highlights: BiasAnalyticsHighlight[];
}

export interface BiasDimensionMeta {
  id: BiasAnalyticsDimension;
  label: string;
  shortLabel: string;
  group: "core" | "timing" | "smt" | "levels" | "concepts" | "macro" | "custom";
}

export interface PlanDimensionCardSummary {
  meta: BiasDimensionMeta;
  rows: BiasSliceRow[];
  totalTrades: number;
}

export interface TradeGapSummary {
  avgGapMs: number | null;
  avgGapAfterWinMs: number | null;
  avgGapAfterLossMs: number | null;
  sampleCount: number;
  afterWinCount: number;
  afterLossCount: number;
  bucketRows: BiasSliceRow[];
}

export const BIAS_DIMENSION_META: BiasDimensionMeta[] = [
  { id: "daily_bias", label: "Daily Bias", shortLabel: "Daily Bias", group: "core" },
  { id: "setup_quality", label: "Setup Quality", shortLabel: "Quality", group: "core" },
  { id: "kill_zone", label: "Kill Zone", shortLabel: "Kill Zone", group: "timing" },
  { id: "trade_index_of_day", label: "Trade # of Day", shortLabel: "Trade #", group: "timing" },
  { id: "trade_gap_bucket", label: "Trade Gap", shortLabel: "Gap", group: "timing" },
  { id: "market_phase", label: "Market Phase", shortLabel: "Phase", group: "core" },
  { id: "smt_confluence", label: "SMT Confluence", shortLabel: "SMT Confluence", group: "smt" },
  { id: "large_smt_presence", label: "Large SMT Presence", shortLabel: "Large SMT", group: "smt" },
  { id: "large_smt_direction", label: "Large SMT Direction", shortLabel: "Large Dir", group: "smt" },
  { id: "large_smt_timeframe", label: "Large SMT Timeframe", shortLabel: "HTF", group: "smt" },
  { id: "large_smt_pair", label: "Large SMT Pair", shortLabel: "Pair", group: "smt" },
  { id: "large_smt_validity", label: "Large SMT Status", shortLabel: "Validity", group: "smt" },
  { id: "small_smt", label: "Small SMT (1M)", shortLabel: "Small 1M", group: "smt" },
  { id: "liquidity_side", label: "Liquidity Side (BSL / SSL)", shortLabel: "BSL / SSL", group: "levels" },
  { id: "liquidity_ref", label: "Liquidity Reference", shortLabel: "Liq Level", group: "levels" },
  { id: "pd_array", label: "PD Array", shortLabel: "PD Array", group: "levels" },
  { id: "ny_manipulation", label: "NY Manipulation", shortLabel: "NY Manip", group: "concepts" },
  { id: "htf_timeframes", label: "4H · 1H · 15M Bias", shortLabel: "HTF Align", group: "concepts" },
  { id: "market_structure", label: "Market Structure", shortLabel: "Structure", group: "concepts" },
  { id: "po3", label: "Power of Three (PO3)", shortLabel: "PO3", group: "concepts" },
  { id: "session_context", label: "Session Context", shortLabel: "Session", group: "concepts" },
  { id: "first_pfvg", label: "1st P.FVG & Gaps", shortLabel: "1st P.FVG", group: "concepts" },
  { id: "delivery", label: "Draw & Narrative", shortLabel: "Draw", group: "concepts" },
  { id: "execution_state", label: "Execution State", shortLabel: "Exec State", group: "concepts" },
  { id: "macro_exposure", label: "Macro News Exposure", shortLabel: "News Exposure", group: "macro" },
  { id: "macro_timing", label: "News Timing Window", shortLabel: "News Timing", group: "macro" },
  { id: "macro_impact", label: "News Impact Tier", shortLabel: "News Impact", group: "macro" },
  { id: "macro_family", label: "Macro Event Type", shortLabel: "Event Type", group: "macro" },
];

export function isMacroDimension(d: BiasAnalyticsDimension): boolean {
  return d === "macro_exposure" || d === "macro_timing" || d === "macro_impact" || d === "macro_family";
}

function isEntryLevelDimension(d: BiasAnalyticsDimension): boolean {
  return (
    d === "setup_quality" ||
    d === "kill_zone" ||
    d === "trade_index_of_day" ||
    d === "trade_gap_bucket"
  );
}

const MACRO_TIMING_LABELS: Record<MacroRelation, string> = {
  close_pre_entry: "Close Pre-Entry (≤15m)",
  pre_entry: "Pre-Entry (16–90m)",
  during_trade: "During Trade",
  post_exit: "Post-Exit (≤30m)",
};

const SMT_DIR_LABELS: Record<SmtDirection, string> = {
  bullish: "Bullish SMT",
  bearish: "Bearish SMT",
  developing: "Developing SMT",
  none: "No SMT",
};

const QUALITY_ORDER: Record<string, number> = { "A+": 0, A: 1, B: 2, C: 3 };
const GAP_ORDER_MAP: Record<string, number> = { "<5m": 0, "5-15m": 1, "15-60m": 2, "1h+": 3 };
const TRADE_IDX_ORDER: Record<string, number> = { "1": 0, "2": 1, "3": 2, "4+": 3 };

interface ResolvedTradeRead {
  entry: JournalEntry;
  plan: TradePlan | null;
  read: DailyBiasRead | null;
  gapMs: number | null;
  tradeIndex: number;
  prevPnl: number | null;
}

function selectRead(plan: TradePlan | null, mode: BiasReadSnapshotMode): DailyBiasRead | null {
  const analysis = plan?.dailyBias;
  if (!analysis) return null;
  if (mode === "initial") {
    return analysis.initialSnapshot?.read ?? analysis.current ?? null;
  }
  return analysis.current ?? analysis.initialSnapshot?.read ?? null;
}

function isConfirmedSmt(dir?: SmtDirection | null): boolean {
  return dir === "bullish" || dir === "bearish" || dir === "developing";
}

function extractEntryOrPlanBuckets(
  item: ResolvedTradeRead,
  dimension: BiasAnalyticsDimension,
): { key: string; label: string }[] {
  const { entry, plan, read } = item;

  if (dimension === "setup_quality") {
    const q = entry.setupQuality ?? plan?.setupQuality;
    if (!q) return [];
    return [{ key: q, label: q }];
  }

  if (dimension === "kill_zone") {
    const kz = plan?.killZone ?? detectKillZoneFromTime(entry.entryTime);
    if (!kz) return [];
    return [{ key: kz.toLowerCase(), label: kz }];
  }

  if (dimension === "trade_index_of_day") {
    const idx = entry.tradeIndexOfDay ?? item.tradeIndex;
    if (!idx || idx < 1) return [];
    if (idx >= 4) return [{ key: "4+", label: "Trade #4+" }];
    return [{ key: String(idx), label: `Trade #${idx}` }];
  }

  if (dimension === "trade_gap_bucket") {
    const bucket = gapBucketOf(item.gapMs);
    if (!bucket) return [];
    const meta = GAP_BUCKET_ORDER.find((b) => b.id === bucket);
    return [{ key: bucket, label: meta?.label ?? bucket }];
  }

  if (dimension === "execution_state") {
    const state =
      plan?.emotionalState?.trim() || entry.review?.psychology?.emotionBefore?.trim();
    if (!state) return [];
    return [{ key: state.toLowerCase(), label: state }];
  }

  if (!read) return [];

  if (dimension.startsWith("custom:")) {
    const catId = dimension.slice("custom:".length);
    const custom = read.custom?.[catId];
    if (!custom) return [];
    const seen = new Set<string>();
    const out: { key: string; label: string }[] = [];
    if (custom.groupValues) {
      for (const grp of Object.values(custom.groupValues)) {
        for (const sel of grp.selections) {
          const k = sel.id.toLowerCase();
          if (seen.has(k)) continue;
          seen.add(k);
          out.push({ key: k, label: sel.label });
        }
      }
    }
    if (out.length === 0 && custom.values?.length) {
      for (const v of custom.values) {
        const k = v.id.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: v.label });
      }
    }
    if (out.length === 0 && custom.text?.trim()) {
      out.push({ key: "recorded", label: "Recorded" });
    }
    return out;
  }

  switch (dimension) {
    case "daily_bias": {
      if (!read.dailyBias?.label) return [];
      return [{ key: read.dailyBias.id.toLowerCase(), label: read.dailyBias.label }];
    }

    case "market_phase": {
      if (!read.marketPhase?.label) return [];
      return [{ key: read.marketPhase.id.toLowerCase(), label: read.marketPhase.label }];
    }

    case "large_smt_presence": {
      const dir = read.largeSmt?.direction;
      if (!dir) return [];
      if (dir === "none") return [{ key: "absent", label: "No Large SMT" }];
      if (dir === "developing") return [{ key: "developing", label: "Developing Large SMT" }];
      return [{ key: "present", label: "Large SMT Present" }];
    }

    case "large_smt_direction": {
      const dir = read.largeSmt?.direction;
      if (!dir) return [];
      return [{ key: dir, label: SMT_DIR_LABELS[dir] }];
    }

    case "large_smt_timeframe": {
      const smt = read.largeSmt;
      if (!smt || !isConfirmedSmt(smt.direction) || !smt.timeframe?.label) return [];
      return [{ key: smt.timeframe.id.toLowerCase(), label: smt.timeframe.label }];
    }

    case "large_smt_pair": {
      const smt = read.largeSmt;
      if (!smt || !isConfirmedSmt(smt.direction)) return [];
      const pairLabel = smt.customPair?.trim() || smt.pair?.label;
      if (!pairLabel) return [];
      const pairKey = smt.customPair?.trim()
        ? `custom:${smt.customPair.trim().toLowerCase()}`
        : smt.pair!.id.toLowerCase();
      return [{ key: pairKey, label: pairLabel }];
    }

    case "large_smt_validity": {
      const smt = read.largeSmt;
      if (!smt || !isConfirmedSmt(smt.direction)) return [];
      if (smt.direction === "developing") {
        if (!smt.developingStatus) return [{ key: "developing", label: "Developing" }];
        const label =
          smt.developingStatus === "forming_at_level"
            ? "Forming at level"
            : smt.developingStatus === "awaiting_sweep"
              ? "Awaiting sweep"
              : "Unconfirmed";
        return [{ key: `dev:${smt.developingStatus}`, label }];
      }
      if (!smt.status) return [];
      const label =
        smt.status === "confirmed"
          ? "Confirmed"
          : smt.status === "valid"
            ? "Still Valid"
            : "Invalidated";
      return [{ key: smt.status, label }];
    }

    case "small_smt": {
      const smt = read.smallSmt;
      if (!smt?.direction) return [];
      if (smt.direction === "none") return [{ key: "none", label: "No Small SMT" }];
      if (smt.direction === "developing") return [{ key: "developing", label: "Developing 1M SMT" }];
      if (smt.smtType === "body") return [{ key: "1m_body", label: "1M Body SMT" }];
      if (smt.smtType === "wick") return [{ key: "1m_wick", label: "1M Wick SMT" }];
      return [{ key: "1m_unspecified", label: "1M SMT (type unset)" }];
    }

    case "smt_confluence": {
      const hasLarge = isConfirmedSmt(read.largeSmt?.direction);
      const hasSmall = isConfirmedSmt(read.smallSmt?.direction);
      const anyRecorded = Boolean(read.largeSmt?.direction || read.smallSmt?.direction);
      if (!anyRecorded) return [];
      if (hasLarge && hasSmall) return [{ key: "both", label: "Large + Small SMT" }];
      if (hasLarge) return [{ key: "large_only", label: "Large SMT Only" }];
      if (hasSmall) return [{ key: "small_only", label: "Small 1M SMT Only" }];
      return [{ key: "none", label: "No SMT" }];
    }

    case "liquidity_side": {
      const side: LiquiditySide | null = inferLiquiditySide(read);
      if (!side) return [];
      return [{ key: side, label: side === "bsl" ? "BSL (Buy-Side)" : "SSL (Sell-Side)" }];
    }

    case "liquidity_ref": {
      const items = read.liquidity ?? [];
      if (!items.length) return [];
      const seen = new Set<string>();
      const out: { key: string; label: string }[] = [];
      for (const item of items) {
        const k = item.id.toLowerCase();
        if (k === "bsl" || k === "ssl" || seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: item.label });
      }
      return out;
    }

    case "pd_array": {
      const items = read.pdArrays ?? [];
      if (!items.length) return [];
      const seen = new Set<string>();
      const out: { key: string; label: string }[] = [];
      for (const item of items) {
        const k = item.id.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: item.label });
      }
      return out;
    }

    case "ny_manipulation": {
      const m = read.nyManipulation;
      if (!m?.expectedDirection?.label) return [];
      return [{ key: m.expectedDirection.id.toLowerCase(), label: m.expectedDirection.label }];
    }

    case "htf_timeframes": {
      const tf = read.timeframes;
      if (!tf) return [];
      const vals = [tf.h4?.label, tf.h1?.label, tf.m15?.label].filter(Boolean) as string[];
      if (vals.length === 0) return [];
      const uniq = [...new Set(vals.map((v) => v.toLowerCase()))];
      if (uniq.length === 1 && vals.length >= 2) {
        return [{ key: `aligned_${uniq[0]}`, label: `Aligned ${vals[0]}` }];
      }
      return [{ key: "mixed", label: "Mixed HTF" }];
    }

    case "market_structure": {
      const out: { key: string; label: string }[] = [];
      const seen = new Set<string>();
      for (const tag of read.structureTags ?? []) {
        const k = tag.id.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: tag.label });
      }
      if (read.dealingZone?.label) {
        const k = `zone:${read.dealingZone.id.toLowerCase()}`;
        if (!seen.has(k)) out.push({ key: k, label: read.dealingZone.label });
      }
      return out;
    }

    case "po3": {
      if (!read.po3?.label) return [];
      return [{ key: read.po3.id.toLowerCase(), label: read.po3.label }];
    }

    case "session_context": {
      const items = read.sessionTags ?? [];
      if (!items.length) return [];
      const seen = new Set<string>();
      const out: { key: string; label: string }[] = [];
      for (const item of items) {
        const k = item.id.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: item.label });
      }
      return out;
    }

    case "first_pfvg": {
      const fp = read.firstPfvg;
      if (!fp) return [];
      if (fp.direction && fp.direction !== "none") {
        const dirLabel = fp.direction === "bullish" ? "Bullish 1st P.FVG" : "Bearish 1st P.FVG";
        return [{ key: fp.direction, label: dirLabel }];
      }
      if (fp.direction === "none") return [{ key: "none", label: "No 1st P.FVG" }];
      if (fp.gapTags?.length) {
        return fp.gapTags.map((g) => ({ key: g.id.toLowerCase(), label: g.label }));
      }
      return [];
    }

    case "delivery": {
      const d = read.delivery;
      if (!d) return [];
      const hasDraw = Boolean(d.drawOnLiquidity?.trim());
      const hasTarget = Boolean(d.primaryTarget?.trim());
      const hasInv = Boolean(d.invalidation?.trim());
      if (!hasDraw && !hasTarget && !hasInv) return [];
      if (hasDraw && hasTarget && hasInv) return [{ key: "full", label: "Full Narrative" }];
      if (hasDraw) return [{ key: "draw_defined", label: "Draw Defined" }];
      return [{ key: "partial", label: "Partial Targets" }];
    }

    default:
      return [];
  }
}

function extractMacroBuckets(
  entry: JournalEntry,
  dimension: BiasAnalyticsDimension,
): { key: string; label: string }[] {
  const mc = entry.macroContext;
  const hasNews = Boolean(mc?.hasTradeWindowNews && mc.events.length > 0);
  switch (dimension) {
    case "macro_exposure":
      return hasNews
        ? [{ key: "news_associated", label: "News-Associated" }]
        : [{ key: "no_relevant_news", label: "No Relevant News" }];

    case "macro_timing": {
      if (!mc || mc.primaryRelation === "none" || mc.events.length === 0) {
        return [{ key: "no_relevant_news", label: "No Relevant News" }];
      }
      return [{ key: mc.primaryRelation, label: MACRO_TIMING_LABELS[mc.primaryRelation] }];
    }

    case "macro_impact": {
      if (!hasNews || !mc) {
        return [{ key: "no_relevant_news", label: "No Relevant News" }];
      }
      const hasHigh = mc.events.some((e) => e.relation !== "post_exit" && e.impact === "High");
      return [
        {
          key: hasHigh ? "high" : "medium",
          label: hasHigh ? "High Impact" : "Medium Impact",
        },
      ];
    }

    case "macro_family": {
      if (!hasNews || !mc) return [];
      const seen = new Set<string>();
      const out: { key: string; label: string }[] = [];
      for (const ev of mc.events) {
        if (ev.relation === "post_exit") continue;
        const fam = ev.eventFamily;
        const k = fam.toLowerCase();
        if (seen.has(k)) continue;
        seen.add(k);
        out.push({ key: k, label: fam });
      }
      return out;
    }

    default:
      return [];
  }
}

interface BucketAccumulator {
  key: string;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  totalR: number;
  rTrades: number;
}

function finalizeRows(
  buckets: Map<string, BucketAccumulator>,
  dimension?: BiasAnalyticsDimension,
): BiasSliceRow[] {
  const rows: BiasSliceRow[] = [];
  for (const b of buckets.values()) {
    const decided = b.wins + b.losses;
    const winRate = decided > 0 ? b.wins / decided : 0;
    const avgPnl = b.trades > 0 ? b.netPnl / b.trades : 0;
    const avgR = b.rTrades > 0 ? b.totalR / b.rTrades : null;
    const profitFactor =
      b.grossLoss > 0 ? b.grossProfit / b.grossLoss : b.grossProfit > 0 ? Infinity : null;
    rows.push({
      key: b.key,
      label: b.label,
      trades: b.trades,
      wins: b.wins,
      losses: b.losses,
      breakevens: b.breakevens,
      winRate,
      netPnl: b.netPnl,
      avgPnl,
      totalR: b.totalR,
      avgR,
      rTrades: b.rTrades,
      profitFactor,
    });
  }

  if (dimension === "setup_quality") {
    return rows.sort((a, b) => (QUALITY_ORDER[a.key] ?? 99) - (QUALITY_ORDER[b.key] ?? 99));
  }
  if (dimension === "trade_gap_bucket") {
    return rows.sort((a, b) => (GAP_ORDER_MAP[a.key] ?? 99) - (GAP_ORDER_MAP[b.key] ?? 99));
  }
  if (dimension === "trade_index_of_day") {
    return rows.sort((a, b) => (TRADE_IDX_ORDER[a.key] ?? 99) - (TRADE_IDX_ORDER[b.key] ?? 99));
  }
  return rows.sort((a, b) => b.netPnl - a.netPnl || b.trades - a.trades);
}

function accumulateEntries(
  items: ResolvedTradeRead[],
  extractor: (item: ResolvedTradeRead) => { key: string; label: string }[],
  dimension: BiasAnalyticsDimension,
): BiasSliceRow[] {
  const buckets = new Map<string, BucketAccumulator>();
  for (const item of items) {
    const keys = extractor(item);
    if (!keys.length) continue;
    const pnl = item.entry.pnl;
    const rr = item.entry.rr != null && Number.isFinite(item.entry.rr) ? item.entry.rr : null;

    for (const { key, label } of keys) {
      let acc = buckets.get(key);
      if (!acc) {
        acc = {
          key,
          label,
          trades: 0,
          wins: 0,
          losses: 0,
          breakevens: 0,
          netPnl: 0,
          grossProfit: 0,
          grossLoss: 0,
          totalR: 0,
          rTrades: 0,
        };
        buckets.set(key, acc);
      }
      acc.trades += 1;
      acc.netPnl += pnl;
      if (pnl > 0) {
        acc.wins += 1;
        acc.grossProfit += pnl;
      } else if (pnl < 0) {
        acc.losses += 1;
        acc.grossLoss += Math.abs(pnl);
      } else {
        acc.breakevens += 1;
      }
      if (rr !== null) {
        acc.totalR += rr;
        acc.rTrades += 1;
      }
    }
  }
  return finalizeRows(buckets, dimension);
}

function buildResolvedList(
  entries: JournalEntry[],
  plans: TradePlan[],
  dailyPlans?: Record<string, TradePlan>,
  mode: BiasReadSnapshotMode = "current",
): {
  resolved: ResolvedTradeRead[];
  coverage: BiasAnalyticsCoverage;
  customMeta: BiasDimensionMeta[];
} {
  const resolved: ResolvedTradeRead[] = [];
  let linkedToPlan = 0;
  let withStructuredBias = 0;
  let withInitialSnapshot = 0;
  let withMacroContext = 0;
  let macroAssociated = 0;
  const customCategories = new Map<string, string>();

  for (const entry of entries) {
    if (entry.macroContext) {
      withMacroContext += 1;
      if (entry.macroContext.hasTradeWindowNews) macroAssociated += 1;
    }

    const plan = resolveTradePlan(entry, plans, dailyPlans);
    if (plan) {
      linkedToPlan += 1;
      if (plan.dailyBias?.initialSnapshot) withInitialSnapshot += 1;
    }

    const read = selectRead(plan, mode);
    if (read) {
      withStructuredBias += 1;
      if (read.custom) {
        for (const [catId, val] of Object.entries(read.custom)) {
          if (val?.categoryLabel && !customCategories.has(catId)) {
            customCategories.set(catId, val.categoryLabel);
          }
        }
      }
    }

    // Compute live gap & tradeIndex fallback for legacy entries without stored timing fields
    const computed = computeTradeGapAndIndex(entries, {
      id: entry.id,
      date: entry.date,
      entryTime: entry.entryTime,
      exitTime: entry.exitTime,
      createdAt: entry.createdAt,
      challengeId: entry.challengeId,
    });

    resolved.push({
      entry,
      plan,
      read,
      gapMs: entry.gapFromPreviousMs ?? computed.gapFromPreviousMs,
      tradeIndex: entry.tradeIndexOfDay ?? computed.tradeIndexOfDay,
      prevPnl: computed.previousEntryPnl,
    });
  }

  const customMeta: BiasDimensionMeta[] = [...customCategories.entries()].map(([catId, label]) => ({
    id: `custom:${catId}` as BiasAnalyticsDimension,
    label,
    shortLabel: label,
    group: "custom",
  }));

  return {
    resolved,
    customMeta,
    coverage: {
      totalTrades: entries.length,
      linkedToPlan,
      withStructuredBias,
      withInitialSnapshot,
      legacyUnlinked: Math.max(0, entries.length - withStructuredBias),
      withMacroContext,
      macroAssociated,
    },
  };
}

/**
 * Compute real, data-backed highlights across key dimensions.
 * Only emits a highlight when real sample size >= 2 so noise is never overstated.
 */
function buildHighlights(resolved: ResolvedTradeRead[]): BiasAnalyticsHighlight[] {
  const highlights: BiasAnalyticsHighlight[] = [];
  if (resolved.length < 2) return highlights;

  const qualityRows = accumulateEntries(
    resolved,
    (item) => extractEntryOrPlanBuckets(item, "setup_quality"),
    "setup_quality",
  ).filter((r) => r.trades >= 2);
  if (qualityRows.length > 0) {
    const best = [...qualityRows].sort((a, b) => b.netPnl - a.netPnl)[0]!;
    highlights.push({
      id: "best-quality",
      title: `${best.label} setups`,
      metric: `${Math.round(best.winRate * 100)}% win`,
      detail: `${best.trades} trades · ${best.wins}W ${best.losses}L`,
      tone: best.netPnl > 0 ? "profit" : best.netPnl < 0 ? "loss" : "neutral",
    });
  }

  const biasRows = accumulateEntries(
    resolved,
    (item) => extractEntryOrPlanBuckets(item, "daily_bias"),
    "daily_bias",
  ).filter((r) => r.trades >= 2);
  if (biasRows.length > 0) {
    const top = biasRows[0]!;
    highlights.push({
      id: "best-bias",
      title: `${top.label} bias`,
      metric: `${Math.round(top.winRate * 100)}% win`,
      detail: `${top.trades} trades · ${top.wins}W ${top.losses}L`,
      tone: top.netPnl > 0 ? "profit" : top.netPnl < 0 ? "loss" : "neutral",
    });
  }

  const smtRows = accumulateEntries(
    resolved,
    (item) => extractEntryOrPlanBuckets(item, "smt_confluence"),
    "smt_confluence",
  ).filter((r) => r.trades >= 2);
  if (smtRows.length > 0) {
    const bestSmt = smtRows[0]!;
    highlights.push({
      id: "best-smt",
      title: bestSmt.label,
      metric: `${Math.round(bestSmt.winRate * 100)}% win`,
      detail: `${bestSmt.trades} trades`,
      tone: bestSmt.netPnl > 0 ? "profit" : bestSmt.netPnl < 0 ? "loss" : "neutral",
    });
  }

  const gapRows = accumulateEntries(
    resolved,
    (item) => extractEntryOrPlanBuckets(item, "trade_gap_bucket"),
    "trade_gap_bucket",
  ).filter((r) => r.trades >= 2);
  if (gapRows.length > 0) {
    const bestGap = [...gapRows].sort((a, b) => b.winRate - a.winRate || b.netPnl - a.netPnl)[0]!;
    highlights.push({
      id: "best-gap",
      title: `${bestGap.label} gap`,
      metric: `${Math.round(bestGap.winRate * 100)}% win`,
      detail: `${bestGap.trades} trades`,
      tone: bestGap.netPnl > 0 ? "profit" : bestGap.netPnl < 0 ? "loss" : "neutral",
    });
  }

  return highlights.slice(0, 4);
}

/**
 * Compute full Trade Gap analytics: average gap, average gap after a win vs after a loss,
 * and win rate / avg R by gap bucket (<5m, 5–15m, 15–60m, 1h+).
 */
export function computeTradeGapSummary(entries: JournalEntry[]): TradeGapSummary {
  const { resolved } = buildResolvedList(entries, [], undefined, "current");

  let sumAll = 0;
  let countAll = 0;
  let sumAfterWin = 0;
  let countAfterWin = 0;
  let sumAfterLoss = 0;
  let countAfterLoss = 0;

  for (const item of resolved) {
    if (item.gapMs == null) continue;
    sumAll += item.gapMs;
    countAll += 1;
    if (item.prevPnl != null) {
      if (item.prevPnl > 0) {
        sumAfterWin += item.gapMs;
        countAfterWin += 1;
      } else if (item.prevPnl < 0) {
        sumAfterLoss += item.gapMs;
        countAfterLoss += 1;
      }
    }
  }

  const rawBuckets = accumulateEntries(
    resolved,
    (item) => extractEntryOrPlanBuckets(item, "trade_gap_bucket"),
    "trade_gap_bucket",
  );
  const byKey = new Map(rawBuckets.map((r) => [r.key, r]));
  const bucketRows: BiasSliceRow[] = GAP_BUCKET_ORDER.map((b) => {
    return (
      byKey.get(b.id) ?? {
        key: b.id,
        label: b.label,
        trades: 0,
        wins: 0,
        losses: 0,
        breakevens: 0,
        winRate: 0,
        netPnl: 0,
        avgPnl: 0,
        totalR: 0,
        avgR: null,
        rTrades: 0,
        profitFactor: null,
      }
    );
  });

  return {
    avgGapMs: countAll > 0 ? sumAll / countAll : null,
    avgGapAfterWinMs: countAfterWin > 0 ? sumAfterWin / countAfterWin : null,
    avgGapAfterLossMs: countAfterLoss > 0 ? sumAfterLoss / countAfterLoss : null,
    sampleCount: countAll,
    afterWinCount: countAfterWin,
    afterLossCount: countAfterLoss,
    bucketRows,
  };
}

/**
 * Generic, data-driven summary across ALL built-in Plan/Timing dimensions plus any
 * user-created custom Plan categories. Returns every populated dimension card for Grid View.
 */
export function computeAllPlanDimensionSummaries(
  entries: JournalEntry[],
  plans: TradePlan[],
  dailyPlans?: Record<string, TradePlan>,
  mode: BiasReadSnapshotMode = "current",
): {
  coverage: BiasAnalyticsCoverage;
  highlights: BiasAnalyticsHighlight[];
  dimensions: BiasDimensionMeta[];
  cards: PlanDimensionCardSummary[];
} {
  const { resolved, coverage, customMeta } = buildResolvedList(entries, plans, dailyPlans, mode);
  const dimensions = [...BIAS_DIMENSION_META, ...customMeta];
  const cards: PlanDimensionCardSummary[] = [];

  for (const meta of dimensions) {
    const rows = isMacroDimension(meta.id)
      ? accumulateEntries(resolved, (item) => extractMacroBuckets(item.entry, meta.id), meta.id)
      : accumulateEntries(resolved, (item) => extractEntryOrPlanBuckets(item, meta.id), meta.id);
    if (rows.length === 0) continue;
    const totalTrades = rows.reduce((s, r) => s + r.trades, 0);
    cards.push({ meta, rows, totalTrades });
  }

  return {
    coverage,
    highlights: buildHighlights(resolved),
    dimensions,
    cards,
  };
}

/**
 * Compute Daily Bias & Market Context analytics for a single selected dimension.
 */
export function computeBiasAnalytics(
  entries: JournalEntry[],
  plans: TradePlan[],
  dimension: BiasAnalyticsDimension,
  mode: BiasReadSnapshotMode = "current",
  dailyPlans?: Record<string, TradePlan>,
): BiasAnalyticsResult {
  const { resolved, coverage } = buildResolvedList(entries, plans, dailyPlans, mode);
  const highlights = buildHighlights(resolved);

  const rows = isMacroDimension(dimension)
    ? accumulateEntries(resolved, (item) => extractMacroBuckets(item.entry, dimension), dimension)
    : isEntryLevelDimension(dimension) || dimension.startsWith("custom:") || dimension === "execution_state"
      ? accumulateEntries(resolved, (item) => extractEntryOrPlanBuckets(item, dimension), dimension)
      : accumulateEntries(resolved, (item) => extractEntryOrPlanBuckets(item, dimension), dimension);

  return {
    coverage,
    rows,
    highlights: highlights.slice(0, 4),
  };
}
