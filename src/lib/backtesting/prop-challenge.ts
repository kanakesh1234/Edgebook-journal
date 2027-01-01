import type { PropPreset, PropFirmMeta } from "../prop-presets";
import { firmMetaById, presetById, presetsForFirm } from "../prop-presets";
import { resolveBasePayoutPolicy, resolveInactivityDays } from "../prop-payout-policies";
import { resolveInstrumentSpec } from "./instruments";
import type { AssetClass, BacktestConfig, BacktestStatus, PropAccountRules } from "./types";
import { formatMoney } from "../format";

export type PropMarketScope = "futures" | "cfd" | "perps" | "all";

export interface FirmInstrumentScope {
  /** Asset classes tradable on this firm / selected plan. */
  assetClasses: AssetClass[];
  /** Optional symbol allowlist for a given asset class. */
  allowedSymbolsByClass?: Partial<Record<AssetClass, string[]>>;
  /** Whether CME Micro contract toggles (MNQ, MES, etc.) apply. */
  allowMicroToggle: boolean;
  /** Optional display label overrides for category tabs. */
  categoryLabels?: Partial<Record<AssetClass, string>>;
  /** Short human-readable summary for the picker header. */
  summaryLabel: string;
}

/**
 * Vest Markets offers perpetual contracts on US indices, commodities, crypto, FX, and equities
 * (excluding CME treasury bonds and CME currency futures, since it uses spot FX pairs).
 */
const VEST_MARKETS_INDEX_COMMODITY_SYMBOLS = [
  "NQ",
  "ES",
  "YM",
  "RTY",
  "GC",
  "SI",
  "CL",
  "NG",
  "HG",
];

/**
 * CFD prop firms (e.g. FundingPips, FTMO, The5ers) offer US indices and metals as CFDs
 * alongside spot FX pairs, sized in fractional lots (0.001+) rather than CME futures contracts.
 */
const CFD_INDEX_COMMODITY_SYMBOLS = [
  "NQ",
  "ES",
  "YM",
  "RTY",
  "GC",
  "SI",
  "CL",
];

/**
 * Resolve which instruments a prop firm (and optionally its active plan market) can trade.
 */
export function instrumentScopeForPropFirm(
  firmId: string | null | undefined,
  activeMarket?: "futures" | "cfd" | "perps" | null,
): FirmInstrumentScope | null {
  if (!firmId) return null;
  const firm = firmMetaById(firmId);
  if (!firm) return null;

  // Vest Markets trades index/commodity perps (NQ, ES, GC, CL, etc.) alongside crypto, FX, and stocks.
  if (firm.id === "vest-markets") {
    return {
      assetClasses: ["futures", "crypto", "forex", "stock"],
      allowedSymbolsByClass: {
        futures: VEST_MARKETS_INDEX_COMMODITY_SYMBOLS,
      },
      allowMicroToggle: false,
      categoryLabels: { futures: "Indices" },
      summaryLabel: "Indices, Crypto, Forex & Stocks",
    };
  }

  const markets: ("futures" | "cfd" | "perps")[] = activeMarket
    ? [activeMarket]
    : firm.markets.length > 0
      ? firm.markets
      : ["futures"];

  const hasFutures = markets.includes("futures");
  const hasCfd = markets.includes("cfd");
  const hasPerps = markets.includes("perps");

  if (hasFutures && !hasCfd && !hasPerps) {
    return {
      assetClasses: ["futures"],
      allowMicroToggle: true,
      summaryLabel: "Futures",
    };
  }

  if (hasCfd && !hasFutures && !hasPerps) {
    return {
      assetClasses: ["futures", "forex"],
      allowedSymbolsByClass: {
        futures: CFD_INDEX_COMMODITY_SYMBOLS,
      },
      allowMicroToggle: false,
      categoryLabels: { futures: "Indices & Metals" },
      summaryLabel: "Indices, Forex & Metals",
    };
  }

  if (hasPerps && !hasFutures && !hasCfd) {
    return {
      assetClasses: ["crypto"],
      allowMicroToggle: false,
      summaryLabel: "Crypto Perps",
    };
  }

  const assetClasses: AssetClass[] = [];
  const labels: string[] = [];
  if (hasFutures) {
    assetClasses.push("futures");
    labels.push("Futures");
  }
  if (hasCfd) {
    if (!assetClasses.includes("futures")) assetClasses.push("futures");
    assetClasses.push("forex");
    labels.push("CFD Indices & Forex");
  }
  if (hasPerps) {
    assetClasses.push("crypto");
    labels.push("Crypto");
  }

  return {
    assetClasses: assetClasses.length > 0 ? assetClasses : ["futures"],
    allowMicroToggle: hasFutures,
    summaryLabel: labels.join(" & "),
  };
}

const MICRO_TO_PARENT_MAP: Record<string, string> = {
  MNQ: "NQ",
  MES: "ES",
  MYM: "YM",
  M2K: "RTY",
  MGC: "GC",
  MCL: "CL",
};

/**
 * Return true if `symbol` is tradable under the given firm scope.
 */
export function isSymbolAllowedForFirmScope(
  symbol: string,
  scope: FirmInstrumentScope | null | undefined,
): boolean {
  if (!scope) return true;
  const up = symbol.trim().toUpperCase();
  const spec = resolveInstrumentSpec(up);

  if (!scope.assetClasses.includes(spec.assetClass)) return false;

  if (spec.assetClass === "futures" && isMicroFuturesSymbol(spec.symbol)) {
    if (!scope.allowMicroToggle) return false;
  }

  const allowlist = scope.allowedSymbolsByClass?.[spec.assetClass];
  if (allowlist) {
    const parent = MICRO_TO_PARENT_MAP[spec.symbol] ?? spec.symbol;
    return allowlist.includes(spec.symbol) || allowlist.includes(parent);
  }

  return true;
}

/**
 * Filter a selected symbol list to those valid under `scope`.
 * If a CME micro (e.g. MNQ) is selected and the firm trades the parent (e.g. Vest Markets NQ)
 * without a micro toggle, upgrade it to the parent symbol.
 */
export function reconcileSymbolsForFirmScope(
  symbols: string[],
  scope: FirmInstrumentScope | null | undefined,
): string[] {
  if (!scope) return symbols;
  const next: string[] = [];
  for (const sym of symbols) {
    if (isSymbolAllowedForFirmScope(sym, scope)) {
      if (!next.includes(sym)) next.push(sym);
      continue;
    }
    const parent = MICRO_TO_PARENT_MAP[sym.trim().toUpperCase()];
    if (parent && isSymbolAllowedForFirmScope(parent, scope)) {
      if (!next.includes(parent)) next.push(parent);
    }
  }
  return next;
}

export type SessionSpecContext = {
  accountType?: "personal" | "prop" | null;
  propRules?: { firmId?: string | null; presetId?: string | null } | null;
} | null | undefined;

export function isVestMarketsPerpSession(config?: SessionSpecContext): boolean {
  return config?.accountType === "prop" && config?.propRules?.firmId === "vest-markets";
}

/**
 * True when the session belongs to a CFD prop firm (e.g. FundingPips, FTMO, The5ers)
 * where indices trade as fractional CFD lots rather than integer CME futures contracts.
 */
export function isCfdPropSession(config?: SessionSpecContext): boolean {
  if (config?.accountType !== "prop") return false;
  const firmId = config.propRules?.firmId;
  if (!firmId || firmId === "vest-markets") return false;
  const preset = presetById(config.propRules?.presetId);
  if (preset?.market === "cfd") return true;
  const firm = firmMetaById(firmId);
  return Boolean(firm && firm.markets.includes("cfd") && !firm.markets.includes("futures"));
}

/**
 * CFD index & commodity point values under the 2 CFD lots = 1 futures micro rule
 * (1 CFD lot = 0.5x futures micro pointValue):
 *   NQ/MNQ ($2/pt micro)  → 1 lot = $1.00/pt  (2 lots = $2/pt = 1 MNQ)
 *   ES/MES ($5/pt micro)  → 1 lot = $2.50/pt  (2 lots = $5/pt = 1 MES)
 *   YM/MYM ($0.50/pt)     → 1 lot = $0.25/pt  (2 lots = $0.50/pt = 1 MYM)
 *   RTY/M2K ($5/pt)       → 1 lot = $2.50/pt  (2 lots = $5/pt = 1 M2K)
 *   GC/MGC ($10/pt)       → 1 lot = $5.00/pt  (2 lots = $10/pt = 1 MGC)
 *   CL/MCL ($100/pt)      → 1 lot = $50.00/pt (2 lots = $100/pt = 1 MCL)
 */
const CFD_INDEX_POINT_VALUES: Record<string, number> = {
  NQ: 1,
  MNQ: 1,
  ES: 2.5,
  MES: 2.5,
  YM: 0.25,
  MYM: 0.25,
  RTY: 2.5,
  M2K: 2.5,
  GC: 5,
  MGC: 5,
  SI: 5,
  CL: 50,
  MCL: 50,
};

const CFD_INDEX_MICRO_HINTS: Record<string, string> = {
  NQ: "2 lots = 1 MNQ · $1/pt",
  MNQ: "2 lots = 1 MNQ · $1/pt",
  ES: "2 lots = 1 MES · $2.50/pt",
  MES: "2 lots = 1 MES · $2.50/pt",
  YM: "2 lots = 1 MYM · $0.25/pt",
  MYM: "2 lots = 1 MYM · $0.25/pt",
  RTY: "2 lots = 1 M2K · $2.50/pt",
  M2K: "2 lots = 1 M2K · $2.50/pt",
  GC: "2 lots = 1 MGC · $5/pt",
  MGC: "2 lots = 1 MGC · $5/pt",
  CL: "2 lots = 1 MCL · $50/pt",
  MCL: "2 lots = 1 MCL · $50/pt",
};

/**
 * Resolve the effective contract specification for a symbol inside a backtest session.
 * - Vest Markets index/commodity perps (NQ, ES, YM, RTY, GC, CL, etc.) are 1:1 perpetual units
 *   ($1 per 1.00 point; e.g. 2 qty on Vest NQ = $2/pt = 1 MNQ micro) with zero CME contract fees.
 * - CFD prop firms (FundingPips, FTMO, The5ers, etc.) size indices in fractional CFD lots where
 *   1 lot = 0.5 futures micro (2 lots = 1 micro) with zero CME contract fees.
 * - CME Futures, Forex/Metals CFDs, Crypto Perps, and Stocks keep their canonical specs.
 */
export function resolveSessionInstrumentSpec(
  symbol: string,
  config?: SessionSpecContext,
): ReturnType<typeof resolveInstrumentSpec> {
  const base = resolveInstrumentSpec(symbol);
  if (isVestMarketsPerpSession(config)) {
    if (base.assetClass === "futures") {
      return {
        ...base,
        exchange: "VEST",
        pointValue: 1,
        tickValue: base.tickSize,
        commissionPerContract: 0,
        feesPerContract: 0,
      };
    }
    return {
      ...base,
      exchange: "VEST",
      commissionPerContract: 0,
      feesPerContract: 0,
    };
  }
  if (isCfdPropSession(config)) {
    if (base.assetClass === "futures") {
      const pv = CFD_INDEX_POINT_VALUES[base.symbol] ?? Math.max(0.25, base.pointValue / 20);
      return {
        ...base,
        exchange: "CFD",
        pointValue: pv,
        tickValue: Math.round(base.tickSize * pv * 10000) / 10000,
        commissionPerContract: 0,
        feesPerContract: 0,
      };
    }
    return {
      ...base,
      exchange: "CFD",
      commissionPerContract: 0,
      feesPerContract: 0,
    };
  }
  return base;
}

export interface QuantityRules {
  fractional: boolean;
  minQty: number;
  step: number;
  defaultQty: number;
  decimals: number;
  unitLabel: string;
  presets: number[];
  sizingHint: string | null;
}

const VEST_INDEX_MICRO_HINTS: Record<string, string> = {
  NQ: "1 qty = $1/pt · 2 qty = 1 MNQ",
  ES: "1 qty = $1/pt · 5 qty = 1 MES",
  YM: "1 qty = $1/pt · 0.5 qty = 1 MYM",
  RTY: "1 qty = $1/pt · 5 qty = 1 M2K",
  GC: "1 qty = $1/pt · 10 qty = 1 MGC",
  CL: "1 qty = $1/pt · 100 qty = 1 MCL",
};

/**
 * Return quantity input/step/min rules for the active symbol + session firm.
 * - CME Futures: integer contracts (1, 2, 3...)
 * - CFD Prop Indices (FundingPips, FTMO, etc.): fractional lots from 0.001 (2 lots = 1 micro)
 * - Vest Markets Indices/Commodities: fractional perp units (0.01 / 0.1 / 1 / 2...)
 * - Forex & Metals CFDs: fractional lots (0.01 micro, 0.10 mini, 1.00 standard)
 * - Crypto Perps: fractional coin units (0.01 / 0.1 / 1...)
 */
export function getQuantityRules(
  symbol: string,
  config?: SessionSpecContext,
): QuantityRules {
  const up = symbol.trim().toUpperCase();
  const base = resolveInstrumentSpec(up);

  if (isCfdPropSession(config) && base.assetClass === "futures") {
    return {
      fractional: true,
      minQty: 0.001,
      step: 0.01,
      defaultQty: 0.1,
      decimals: 3,
      unitLabel: "lots",
      presets: [0.001, 0.01, 0.1, 0.5, 1, 2],
      sizingHint: CFD_INDEX_MICRO_HINTS[base.symbol] ?? "2 lots = 1 micro · min 0.001",
    };
  }

  if (isVestMarketsPerpSession(config)) {
    if (base.assetClass === "futures") {
      return {
        fractional: true,
        minQty: 0.01,
        step: 0.1,
        defaultQty: 1,
        decimals: 2,
        unitLabel: "units",
        presets: [0.01, 0.1, 0.5, 1, 2],
        sizingHint: VEST_INDEX_MICRO_HINTS[base.symbol] ?? "1 qty = $1/pt · min 0.01",
      };
    }
    if (base.assetClass === "stock") {
      return {
        fractional: true,
        minQty: 0.01,
        step: 0.1,
        defaultQty: 1,
        decimals: 2,
        unitLabel: "units",
        presets: [0.1, 0.5, 1, 5, 10],
        sizingHint: "Fractional perp · min 0.01",
      };
    }
  }

  if (base.assetClass === "forex") {
    return {
      fractional: true,
      minQty: 0.01,
      step: 0.01,
      defaultQty: 0.1,
      decimals: 2,
      unitLabel: "lots",
      presets: [0.01, 0.05, 0.1, 0.5, 1],
      sizingHint: "0.01 micro · 0.10 mini · 1.00 std lot",
    };
  }

  if (base.assetClass === "crypto") {
    return {
      fractional: true,
      minQty: 0.01,
      step: 0.01,
      defaultQty: 0.1,
      decimals: 2,
      unitLabel: "units",
      presets: [0.01, 0.1, 0.5, 1, 2],
      sizingHint: "1 qty = 1 unit · min 0.01",
    };
  }

  if (base.assetClass === "stock") {
    return {
      fractional: false,
      minQty: 1,
      step: 1,
      defaultQty: 1,
      decimals: 0,
      unitLabel: "shares",
      presets: [1, 5, 10, 25, 100],
      sizingHint: null,
    };
  }

  return {
    fractional: false,
    minQty: 1,
    step: 1,
    defaultQty: 1,
    decimals: 0,
    unitLabel: "contracts",
    presets: [1, 2, 3, 5, 10],
    sizingHint: null,
  };
}

export function sanitizeOrderQty(raw: number, rules: QuantityRules): number {
  if (!Number.isFinite(raw) || raw <= 0) return rules.defaultQty;
  if (!rules.fractional) {
    return Math.max(rules.minQty, Math.floor(raw) || rules.defaultQty);
  }
  const factor = 10 ** rules.decimals;
  const rounded = Math.round(raw * factor) / factor;
  return Math.max(rules.minQty, rounded);
}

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

export const MINI_TO_MICRO_RATIO = 10;

const MICRO_FUTURES_RE = /^(MNQ|MES|MYM|M2K|MGC|MCL|SIL|MHG|MBT|MET|M6E|M6A|M6B|M6J|MCD|MSF|NGM|QG)(\b|\.|!|\d|$)/i;

/**
 * Return true when `symbol` is a micro futures contract (10 micros = 1 mini).
 */
export function isMicroFuturesSymbol(symbol?: string | null): boolean {
  if (!symbol) return false;
  return MICRO_FUTURES_RE.test(symbol.trim());
}

/**
 * Convert a contract quantity into mini-equivalent units (10 micros = 1 mini).
 */
export function contractMiniEquivalent(symbol: string, quantity: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0;
  return isMicroFuturesSymbol(symbol) ? quantity / MINI_TO_MICRO_RATIO : quantity;
}

/**
 * Parse max contract count from preset raw strings like "5", "5/50", "4 minis", etc.
 * Official futures prop firm rules treat 1 mini = 10 micros, so when `symbol` is a
 * micro futures contract (e.g. MNQ) and the cap is a mini count (e.g. "2"), this
 * returns 20 micros. When `symbol` is omitted, returns the base mini cap.
 */
export function parseMaxContractsCount(
  raw: string | number | null | undefined,
  symbol?: string,
): number | null {
  const isMicro = isMicroFuturesSymbol(symbol);
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || raw <= 0) return null;
    const base = Math.floor(raw);
    return isMicro ? base * MINI_TO_MICRO_RATIO : base;
  }
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Handle "mini/micro" scaling format e.g. "5/50" or "2/20"
  const slashMatch = /^(\d+)\s*\/\s*(\d+)/.exec(trimmed);
  if (slashMatch) {
    const mini = Number(slashMatch[1]);
    const micro = Number(slashMatch[2]);
    const val = isMicro ? micro : mini;
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  // Handle explicit micro-only cap e.g. "10 micros only"
  if (/micros?\s+only/i.test(trimmed)) {
    const microOnly = /(\d+)/.exec(trimmed);
    if (!microOnly) return null;
    const val = Number(microOnly[1]);
    return Number.isFinite(val) && val > 0 ? val : null;
  }

  // Handle descriptive strings containing both mini and micro counts e.g. "5 contracts (2 minis / 10 micros)"
  if (isMicro) {
    const explicitMicro = /(\d+)\s*micros?\b/i.exec(trimmed);
    if (explicitMicro) {
      const val = Number(explicitMicro[1]);
      if (Number.isFinite(val) && val > 0) return val;
    }
  }

  const firstNum = /(\d+)/.exec(trimmed);
  if (!firstNum) return null;
  const parsed = Number(firstNum[1]);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return isMicro ? parsed * MINI_TO_MICRO_RATIO : parsed;
}

export function resolveEffectiveMaxContracts(
  rules: Pick<PropAccountRules, "maxContracts" | "maxContractsRaw" | "rulesCustomized"> | null | undefined,
  symbol?: string,
): number | null {
  if (!rules) return null;
  const isMicro = isMicroFuturesSymbol(symbol);
  if (rules.rulesCustomized) {
    if (rules.maxContracts == null || rules.maxContracts <= 0) return null;
    const base = Math.floor(rules.maxContracts);
    return isMicro ? base * MINI_TO_MICRO_RATIO : base;
  }
  const baseFromRaw = parseMaxContractsCount(rules.maxContractsRaw);
  if (
    rules.maxContracts != null &&
    rules.maxContracts > 0 &&
    baseFromRaw != null &&
    rules.maxContracts !== baseFromRaw
  ) {
    const base = Math.floor(rules.maxContracts);
    return isMicro ? base * MINI_TO_MICRO_RATIO : base;
  }
  return parseMaxContractsCount(rules.maxContractsRaw ?? rules.maxContracts, symbol);
}

/**
 * Format max contracts for display, showing both mini & micro limits for futures
 * (e.g. "2" -> "2 minis / 20 micros").
 */
export function formatMaxContractsDisplay(
  raw: string | number | null | undefined,
  isFutures = true,
): string {
  if (raw == null || raw === "") return "";
  if (typeof raw === "string" && /\//.test(raw)) return raw;
  const mini = parseMaxContractsCount(raw);
  if (mini == null) return String(raw);
  if (!isFutures) return String(mini);
  return `${mini} ${mini === 1 ? "mini" : "minis"} / ${mini * MINI_TO_MICRO_RATIO} micros`;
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
    payoutLocksFloor: preset.payoutLocksFloor,
    payoutsLowerDrawdownBalance: preset.payoutsLowerDrawdownBalance,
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
    inactivityDays: resolveInactivityDays(
      preset.firmId,
      preset.accountKind === "funded" ? "funded" : "evaluation",
    ),
    payoutPolicy:
      preset.accountKind === "funded"
        ? resolveBasePayoutPolicy({
            presetId: preset.id,
            firmId: preset.firmId,
            planName: preset.planName,
            startingBalance: preset.startingBalance,
            maxDrawdown: preset.maxLoss,
            lockLevelDelta: preset.lockLevelDelta,
            payoutLocksFloor: preset.payoutLocksFloor,
            payoutsLowerDrawdownBalance: preset.payoutsLowerDrawdownBalance,
            minTradingDays: preset.minTradingDays,
            minDayProfit: preset.minDayProfit,
            consistencyLimitPct: preset.consistencyLimitPct,
            consistencyScope: preset.consistencyScope,
            consistencyExactIsOver: preset.consistencyExactIsOver,
          })
        : undefined,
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

export interface BacktestPlanGroup {
  key: string;
  label: string;
  presets: PropPreset[];
  allVariants: PropPreset[];
  addonPresets: PropPreset[];
}

const LATER_STAGE_PLAN_RE = /\b(Phase\s*[2-9]|Step\s*[2-9]|Verification)\b/i;
const CONSISTENCY_ADDON_PLAN_RE = /\s*\(\d+%\s+consistency(?:\s+add-on)?\)\s*$/i;
const DRAWDOWN_SUFFIX_RE = /\s+(?:EOD|Intraday|Trailing|Static)$/i;
const DRAWDOWN_PAREN_RE = /\s+\((?:EOD|Intraday|Trailing|Static)\)$/i;
const PURE_DRAWDOWN_PLAN_RE = /^(?:EOD|Intraday|Option\s*\d+\s*\((?:Trailing|EOD)\))$/i;

function stripConsAndPhase(planName: string): string {
  return planName
    .trim()
    .replace(CONSISTENCY_ADDON_PLAN_RE, "")
    .replace(/\s+(Phase\s*1|Step\s*1|Challenge)\s*$/i, "")
    .trim();
}

function stripDrawdownVariant(name: string): string {
  if (PURE_DRAWDOWN_PLAN_RE.test(name)) return "Standard";
  return name.replace(DRAWDOWN_PAREN_RE, "").replace(DRAWDOWN_SUFFIX_RE, "").trim();
}

/**
 * Group a firm's presets into clean Backtesting plan choices with exact account sizes.
 * - Starts at the evaluation (or instant-funded when no evaluation exists) stage.
 * - Merges drawdown-type variants (e.g. "LucidDaily EOD" + "LucidDaily Intraday" -> "LucidDaily",
 *   "Quick Pay EOD" + "Quick Pay Intraday" -> "Quick Pay", "Apex EOD" + "Apex Intraday" -> "Standard")
 *   since EOD vs Trailing vs Static is a rule, not a separate plan.
 * - Excludes consistency add-on variants from Plan pills (stored in `addonPresets`).
 */
export function buildBacktestPlans(firmId: string): BacktestPlanGroup[] {
  const all = presetsForFirm(firmId);
  if (all.length === 0) return [];

  const eligible = all.filter((p) => !LATER_STAGE_PLAN_RE.test(p.planName));

  // Count distinct stripped names per drawdown-stripped base so we collapse any pair
  // sharing a base name across drawdown modes (e.g. Foo EOD + Foo Intraday, or Foo + Foo EOD).
  const rawNamesByBase = new Map<string, Set<string>>();
  for (const p of eligible) {
    if (CONSISTENCY_ADDON_PLAN_RE.test(p.planName)) continue;
    const stepClean = stripConsAndPhase(p.planName);
    const ddClean = stripDrawdownVariant(stepClean);
    const set = rawNamesByBase.get(ddClean) ?? new Set<string>();
    set.add(stepClean.toLowerCase());
    rawNamesByBase.set(ddClean, set);
  }

  const resolvePlanLabel = (planName: string): string => {
    const stepClean = stripConsAndPhase(planName);
    if (PURE_DRAWDOWN_PLAN_RE.test(stepClean)) return "Standard";
    const ddClean = stripDrawdownVariant(stepClean);
    if (ddClean !== stepClean && (rawNamesByBase.get(ddClean)?.size ?? 0) > 1) {
      return ddClean;
    }
    return stepClean;
  };

  const grouped = new Map<string, { base: PropPreset[]; addons: PropPreset[] }>();
  for (const p of eligible) {
    const isAddon = CONSISTENCY_ADDON_PLAN_RE.test(p.planName);
    const label = resolvePlanLabel(p.planName);
    const bucket = grouped.get(label) ?? { base: [], addons: [] };
    if (isAddon) bucket.addons.push(p);
    else bucket.base.push(p);
    grouped.set(label, bucket);
  }

  const out: BacktestPlanGroup[] = [];
  for (const [label, bucket] of grouped.entries()) {
    const source = bucket.base.length > 0 ? bucket.base : bucket.addons;
    const evals = source.filter((p) => p.accountKind === "evaluation");
    const chosen = evals.length > 0 ? evals : source.filter((p) => p.planTrack === "instant");
    if (chosen.length === 0) continue;

    // For each startingBalance, pick a canonical default preset:
    // prefer exact planName match over drawdown-suffixed variants, and prefer EOD over live trailing.
    const byBalance = new Map<number, PropPreset>();
    const rank = (p: PropPreset): number => {
      const exactMatch = stripConsAndPhase(p.planName).toLowerCase() === label.toLowerCase() ? 0 : 2;
      const ddRank = p.drawdownMode === "static" ? 0 : p.trailingBasis === "eod" ? 0 : 1;
      return exactMatch + ddRank;
    };
    for (const p of chosen) {
      const existing = byBalance.get(p.startingBalance);
      if (!existing || rank(p) < rank(existing)) {
        byBalance.set(p.startingBalance, p);
      }
    }
    const sorted = [...byBalance.values()].sort((a, b) => a.startingBalance - b.startingBalance);
    const allVariants = [...chosen].sort((a, b) => a.startingBalance - b.startingBalance);

    const addonEvals = bucket.addons.filter((p) => p.accountKind === "evaluation");
    const addonChosen =
      addonEvals.length > 0 ? addonEvals : bucket.addons.filter((p) => p.planTrack === "instant");
    const sortedAddons = [...addonChosen].sort((a, b) => a.startingBalance - b.startingBalance);

    out.push({ key: label, label, presets: sorted, allVariants, addonPresets: sortedAddons });
  }

  return out;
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
