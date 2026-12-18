import type { PropPreset, PropFirmMeta } from "../prop-presets";
import { firmMetaById, presetById } from "../prop-presets";
import { resolveInstrumentSpec } from "./instruments";
import type { BacktestConfig, BacktestStatus, PropAccountRules } from "./types";
import { formatMoney } from "../format";

export type PropMarketScope = "futures" | "cfd" | "perps" | "all";

const LAST_PROP_STORAGE_KEY = "edgebook.backtesting.lastPropSelection";

export interface SavedPropSelection {
  firmId: string;
  presetId: string;
}

export function loadLastPropSelection(): SavedPropSelection | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_PROP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedPropSelection>;
    if (typeof parsed.firmId === "string" && typeof parsed.presetId === "string") {
      return { firmId: parsed.firmId, presetId: parsed.presetId };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastPropSelection(sel: SavedPropSelection | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!sel) {
      window.localStorage.removeItem(LAST_PROP_STORAGE_KEY);
    } else {
      window.localStorage.setItem(LAST_PROP_STORAGE_KEY, JSON.stringify(sel));
    }
  } catch {
    // ignore storage errors
  }
}

/**
 * Determine which prop-firm market category matches the currently chosen instruments.
 */
export function propMarketForInstruments(symbols: string[]): PropMarketScope {
  if (!symbols.length) return "all";
  const mapped = new Set<"futures" | "cfd" | "perps">();
  let hasUnsupported = false;

  for (const sym of symbols) {
    const spec = resolveInstrumentSpec(sym);
    if (spec.assetClass === "futures") mapped.add("futures");
    else if (spec.assetClass === "forex") mapped.add("cfd");
    else if (spec.assetClass === "crypto") mapped.add("perps");
    else hasUnsupported = true;
  }

  if (hasUnsupported || mapped.size !== 1) return "all";
  return [...mapped][0];
}

export function firmMatchesInstrumentScope(
  firm: Pick<PropFirmMeta, "markets">,
  scope: PropMarketScope,
): boolean {
  if (scope === "all") return true;
  return firm.markets.includes(scope);
}

/**
 * Parse max contract count from preset raw strings like "5", "5/50", "4 minis", etc.
 */
export function parseMaxContractsCount(
  raw: string | number | null | undefined,
  symbol?: string,
): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : null;
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle "mini/micro" scaling format e.g. "5/50" or "2/20"
  const slashMatch = /^(\d+)\s*\/\s*(\d+)/.exec(trimmed);
  if (slashMatch) {
    const mini = Number(slashMatch[1]);
    const micro = Number(slashMatch[2]);
    const up = (symbol ?? "").toUpperCase();
    const isMicro = /^(MNQ|MES|MYM|M2K|MGC|MCL)/.test(up);
    const val = isMicro ? micro : mini;
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  const firstNum = /(\d+)/.exec(trimmed);
  if (!firstNum) return null;
  const parsed = Number(firstNum[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function resolveEffectiveMaxContracts(
  rules: Pick<PropAccountRules, "maxContracts" | "maxContractsRaw" | "rulesCustomized"> | null | undefined,
  symbol?: string,
): number | null {
  if (!rules) return null;
  if (rules.rulesCustomized) {
    return rules.maxContracts != null && rules.maxContracts > 0 ? Math.floor(rules.maxContracts) : null;
  }
  const baseFromRaw = parseMaxContractsCount(rules.maxContractsRaw);
  if (
    rules.maxContracts != null &&
    rules.maxContracts > 0 &&
    baseFromRaw != null &&
    rules.maxContracts !== baseFromRaw
  ) {
    return Math.floor(rules.maxContracts);
  }
  return parseMaxContractsCount(rules.maxContractsRaw ?? rules.maxContracts, symbol);
}

/**
 * Extract readable news & weekend holding notes from canonical firm details metadata.
 */
export function extractFirmPolicyNotes(firmId: string | null | undefined): {
  newsRestriction: string | null;
  holdingRestriction: string | null;
} {
  const details = firmMetaById(firmId);
  if (!details) return { newsRestriction: null, holdingRestriction: null };

  // Only surface real firm-specific policy notes, never generic missingDisclosures placeholders.
  let newsRestriction: string | null = null;
  let holdingRestriction: string | null = null;

  for (const line of details.notes) {
    if (/verify against firm docs/i.test(line)) continue;
    if (!newsRestriction && /\bnews\b/i.test(line)) {
      newsRestriction = line;
    }
    if (!holdingRestriction && /\b(weekend|overnight|holding|close\s+positions)\b/i.test(line)) {
      holdingRestriction = line;
    }
  }

  return { newsRestriction, holdingRestriction };
}

/**
 * Map a canonical Trading Lab PropPreset into Backtesting PropAccountRules.
 */
export function propRulesFromPreset(preset: PropPreset): PropAccountRules {
  const policy = extractFirmPolicyNotes(preset.firmId);
  const drawdownMode = preset.drawdownMode === "static" ? "static" : "trailing";
  const maxContractsNum = parseMaxContractsCount(preset.maxContracts);
  const dailyLossLimit =
    preset.dailyLossLimit != null && preset.dailyLossLimit > 0
      ? preset.dailyLossLimit
      : preset.dailyLossPctOfDayStart != null && preset.dailyLossPctOfDayStart > 0
        ? Math.round((preset.startingBalance * preset.dailyLossPctOfDayStart) / 100)
        : null;

  return {
    presetId: preset.id,
    firmId: preset.firmId,
    firmName: preset.firmName,
    planName: preset.planName,
    sizeLabel: preset.sizeLabel,
    profitTarget: preset.profitTarget,
    maxDrawdown: preset.maxLoss,
    drawdownMode,
    trailingBasis: drawdownMode === "trailing" ? (preset.trailingBasis ?? "eod") : null,
    lockLevelDelta: preset.lockLevelDelta,
    dailyLossLimit,
    dailyLossMode: preset.dailyLossMode,
    dailyLossPctOfDayStart: preset.dailyLossPctOfDayStart,
    maxContracts: maxContractsNum,
    maxContractsRaw: preset.maxContracts,
    minTradingDays: preset.minTradingDays,
    minDayProfit: preset.minDayProfit,
    consistencyRule:
      preset.consistencyLimitPct != null && preset.consistencyLimitPct > 0
        ? { enabled: true, maxDailyProfitPct: preset.consistencyLimitPct }
        : undefined,
    consistencyScope: preset.consistencyScope,
    consistencyBasis: preset.consistencyBasis,
    consistencyExactIsOver: preset.consistencyExactIsOver,
    sessionClock: preset.sessionClock,
    newsRestriction: policy.newsRestriction,
    holdingRestriction: policy.holdingRestriction,
    rulesCustomized: false,
  };
}

/**
 * Resolve rules + preset metadata even if loaded from an older session or edited config.
 */
export function resolvePropMetaFromConfig(config: Pick<BacktestConfig, "accountType" | "startingBalance" | "propRules"> | null | undefined) {
  if (!config || config.accountType !== "prop" || !config.propRules) return null;
  const r = config.propRules;
  const firm = firmMetaById(r.firmId);
  const preset = presetById(r.presetId);
  const firmName = r.firmName ?? firm?.name ?? preset?.firmName ?? null;
  const planName = r.planName ?? preset?.planName ?? null;
  const sizeLabel = r.sizeLabel ?? preset?.sizeLabel ?? formatCompactSizeLabel(config.startingBalance);

  return {
    firm,
    preset,
    firmId: r.firmId ?? firm?.id ?? preset?.firmId ?? null,
    firmName,
    planName,
    sizeLabel,
    rules: r,
  };
}

export function formatCompactSizeLabel(balance: number): string {
  if (!Number.isFinite(balance) || balance <= 0) return "$0";
  if (balance >= 1000) {
    const k = balance / 1000;
    return Number.isInteger(k) ? `$${k}K` : `$${k.toFixed(1)}K`;
  }
  return formatMoney(balance);
}

export function drawdownTypeLabel(rules: Pick<PropAccountRules, "drawdownMode" | "trailingBasis">): string {
  if (rules.drawdownMode === "static") return "static";
  return rules.trailingBasis === "eod" ? "EOD trailing" : "trailing";
}

export function formatPropRulesSummaryLine(
  rules: PropAccountRules,
  startingBalance: number,
  sizeLabel?: string | null,
): string {
  const parts: string[] = [sizeLabel || formatCompactSizeLabel(startingBalance)];
  if (rules.profitTarget != null && rules.profitTarget > 0) {
    parts.push(`Target ${formatMoney(rules.profitTarget)}`);
  }
  if (rules.maxDrawdown > 0) {
    parts.push(`Max DD ${formatMoney(rules.maxDrawdown)} ${drawdownTypeLabel(rules)}`);
  }
  if (rules.dailyLossLimit != null && rules.dailyLossLimit > 0) {
    parts.push(`Daily ${formatMoney(rules.dailyLossLimit)}`);
  }
  return parts.join(" · ");
}

export function isChallengeFailedStatus(status: BacktestStatus): boolean {
  return status === "failed" || status === "breached";
}

export type BufferHealthTone = "normal" | "warn" | "crit";

export function computeBufferHealth(
  remaining: number | null | undefined,
  limit: number | null | undefined,
): { pct: number; tone: BufferHealthTone } {
  if (remaining == null || !limit || limit <= 0) {
    return { pct: 100, tone: "normal" };
  }
  const pct = Math.max(0, Math.min(100, (remaining / limit) * 100));
  if (pct < 10) return { pct, tone: "crit" };
  if (pct < 25) return { pct, tone: "warn" };
  return { pct, tone: "normal" };
}
