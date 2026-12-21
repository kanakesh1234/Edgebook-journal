import {
  applyPropRuleOverrides,
  challengePatchFromPreset,
  presetById,
  presetsForFirm,
  type PropPreset,
  type PropPresetOverride,
} from "./prop-presets";
import { propRulesFromPreset } from "./backtesting/prop-challenge";
import { applyPayoutPolicyOverrides } from "./prop-payout-policies";
import type { BacktestConfig, PropPayoutPolicy } from "./backtesting/types";
import type { Challenge, ConsistencyBasis } from "./types";

export const PROP_REFRESH_STORAGE_KEY = "edgebook.propRules.refreshState";
export const PROP_REFRESH_EVENT = "edgebook:prop-rules-refreshed";
/** Daily refresh hour in UTC (05:00 UTC = 00:00 America/New_York EST). */
export const PROP_REFRESH_UTC_HOUR = 5;

export interface StageConsistencyLive {
  hasConsistency: boolean | null;
  limitPct: number | null;
  basis: ConsistencyBasis | null;
  exactIsOver: boolean;
  notes: string | null;
}

export interface FirmLiveSyncInfo {
  firmId: string;
  verifiedAt: string;
  reachable: boolean;
  contentHash?: string;
  fetchedUrls: string[];
  blockedUrls?: string[];
  evaluationConsistency: StageConsistencyLive;
  fundedConsistency: StageConsistencyLive;
  notes?: string[];
  lastChangeSummary?: string[];
}

export interface PropRefreshState {
  lastRefreshedAt: string | null;
  nextRefreshAt: string;
  presetOverrides: Record<string, PropPresetOverride>;
  payoutOverrides?: Record<string, Partial<PropPayoutPolicy>>;
  addedPresets?: PropPreset[];
  firmVerifiedAt: Record<string, string>;
  firmNotes?: Record<string, string[]>;
  firmLiveInfo?: Record<string, FirmLiveSyncInfo>;
  checkedFirms?: number;
  reachableFirms?: number;
  updatedPresetsCount?: number;
  addedPresetsCount?: number;
}

/**
 * Compute the next daily refresh timestamp (next 05:00 UTC rollover strictly after `fromMs`).
 */
export function computeNextRefreshAt(fromMs = Date.now()): string {
  const d = new Date(fromMs);
  const next = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), PROP_REFRESH_UTC_HOUR, 0, 0, 0),
  );
  if (next.getTime() <= fromMs) {
    next.setUTCDate(next.getUTCDate() + 1);
  }
  return next.toISOString();
}

export function isPropRefreshDue(
  state: Pick<PropRefreshState, "lastRefreshedAt" | "nextRefreshAt"> | null | undefined,
  nowMs = Date.now(),
): boolean {
  if (!state || !state.lastRefreshedAt) return true;
  const nextMs = Date.parse(state.nextRefreshAt);
  if (!Number.isFinite(nextMs)) return true;
  return nowMs >= nextMs;
}

export function loadPropRefreshState(): PropRefreshState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(PROP_REFRESH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PropRefreshState>;
    if (!parsed || typeof parsed.nextRefreshAt !== "string") return null;
    return {
      lastRefreshedAt: typeof parsed.lastRefreshedAt === "string" ? parsed.lastRefreshedAt : null,
      nextRefreshAt: parsed.nextRefreshAt,
      presetOverrides: parsed.presetOverrides ?? {},
      payoutOverrides: parsed.payoutOverrides ?? {},
      addedPresets: Array.isArray(parsed.addedPresets) ? parsed.addedPresets : [],
      firmVerifiedAt: parsed.firmVerifiedAt ?? {},
      firmNotes: parsed.firmNotes ?? {},
      firmLiveInfo: parsed.firmLiveInfo ?? {},
      checkedFirms: parsed.checkedFirms,
      reachableFirms: parsed.reachableFirms,
      updatedPresetsCount: parsed.updatedPresetsCount,
      addedPresetsCount: parsed.addedPresetsCount,
    };
  } catch {
    return null;
  }
}

export function savePropRefreshState(state: PropRefreshState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PROP_REFRESH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

const RULE_PATCH_KEYS: (keyof Challenge)[] = [
  "accountKind",
  "planTrack",
  "firmId",
  "firmName",
  "planName",
  "sessionClock",
  "startingBalance",
  "targetBalance",
  "maxDrawdown",
  "drawdownMode",
  "trailingBasis",
  "lockLevelDelta",
  "payoutLocksFloor",
  "payoutsLowerDrawdownBalance",
  "dailyLossLimit",
  "dailyLossMode",
  "dailyLossOptional",
  "dailyLossPctOfDayStart",
  "dailyLossSteps",
  "consistencyLimitPct",
  "consistencyScope",
  "consistencyBasis",
  "consistencyExactIsOver",
  "consistencyWarningOnly",
  "minTradingDays",
  "minDayProfit",
  "maxContracts",
  "resetFee",
  "activationFee",
  "billingAmount",
];

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a === "object") {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  return false;
}

/**
 * Auto-adapt an existing or newly created Challenge to the latest canonical preset,
 * preserving any fields the user manually listed in `overriddenFields`.
 */
export function adaptChallengeToPreset(
  challenge: Challenge,
  preset: PropPreset,
): { challenge: Challenge; changed: boolean } {
  if (!challenge.presetId || challenge.presetId !== preset.id) {
    return { challenge, changed: false };
  }

  const overrides = new Set(challenge.overriddenFields ?? []);
  const patch = challengePatchFromPreset(preset);
  const next: Challenge = { ...challenge };
  let changed = false;

  for (const key of RULE_PATCH_KEYS) {
    if (overrides.has(key as string)) continue;
    const incoming = patch[key];
    if (!valuesEqual(next[key], incoming)) {
      (next as unknown as Record<string, unknown>)[key as string] = incoming;
      changed = true;
    }
  }

  if (patch.presetVerifiedAt && next.presetVerifiedAt !== patch.presetVerifiedAt) {
    next.presetVerifiedAt = patch.presetVerifiedAt;
    changed = true;
  }

  if (changed) {
    next.updatedAt = Date.now();
  }

  return { challenge: next, changed };
}

/**
 * Auto-adapt a list of challenges against the current canonical `PROP_PRESETS`.
 */
export function reconcileChallengesWithPresets(
  challenges: Challenge[],
): { challenges: Challenge[]; updatedCount: number } {
  let updatedCount = 0;
  const nextList = challenges.map((c) => {
    if (!c.presetId) return c;
    const preset = presetById(c.presetId);
    if (!preset) return c;
    const res = adaptChallengeToPreset(c, preset);
    if (res.changed) updatedCount += 1;
    return res.challenge;
  });
  return { challenges: nextList, updatedCount };
}

/**
 * Auto-adapt a non-customized prop BacktestConfig to the latest canonical preset.
 */
export function adaptBacktestConfigToPreset(
  config: BacktestConfig,
  preset: PropPreset,
): { config: BacktestConfig; changed: boolean } {
  if (
    config.accountType !== "prop" ||
    !config.propRules?.presetId ||
    config.propRules.presetId !== preset.id ||
    config.propRules.rulesCustomized
  ) {
    return { config, changed: false };
  }

  const freshRules = propRulesFromPreset(preset);
  const rulesChanged = !valuesEqual(config.propRules, freshRules);
  const balanceChanged = config.startingBalance !== preset.startingBalance;

  if (!rulesChanged && !balanceChanged) {
    return { config, changed: false };
  }

  return {
    config: {
      ...config,
      startingBalance: preset.startingBalance,
      propRules: freshRules,
    },
    changed: true,
  };
}

/**
 * Apply a `PropRefreshState` to the in-memory preset catalog and notify listeners.
 */
export function applyPropRefreshState(state: PropRefreshState): void {
  applyPropRuleOverrides(
    state.presetOverrides,
    state.firmVerifiedAt,
    state.addedPresets ?? [],
    state.firmNotes ?? {},
  );
  applyPayoutPolicyOverrides(state.payoutOverrides);
  savePropRefreshState(state);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PROP_REFRESH_EVENT, { detail: state }));
  }
}

export interface FirmStageConsistencySummary {
  evaluation: StageConsistencyLive;
  funded: StageConsistencyLive;
  source: "live" | "presets";
}

function summarizeStageFromPresets(
  presets: PropPreset[],
  kind: "evaluation" | "funded",
): StageConsistencyLive {
  const stagePresets = presets.filter((p) => p.accountKind === kind);
  if (stagePresets.length === 0) {
    return { hasConsistency: null, limitPct: null, basis: null, exactIsOver: false, notes: null };
  }
  const withRule = stagePresets.filter(
    (p) => p.consistencyLimitPct != null && p.consistencyLimitPct > 0,
  );
  if (withRule.length === 0) {
    return {
      hasConsistency: false,
      limitPct: null,
      basis: null,
      exactIsOver: false,
      notes: "No consistency rule",
    };
  }
  const pcts = [...new Set(withRule.map((p) => p.consistencyLimitPct!))].sort((a, b) => a - b);
  const exactIsOver = withRule.some((p) => p.consistencyExactIsOver);
  const basis = withRule[0]!.consistencyBasis ?? (kind === "funded" ? "since_last_payout" : "total_profit");
  const allHave = withRule.length === stagePresets.length;
  const labelPcts = pcts.length === 1 ? `${pcts[0]}%` : `${pcts[0]}%–${pcts[pcts.length - 1]}%`;
  return {
    hasConsistency: true,
    limitPct: pcts[0]!,
    basis,
    exactIsOver,
    notes: allHave ? `${labelPcts} rule` : `${labelPcts} on select plans`,
  };
}

/**
 * Resolve Evaluation vs Funded stage consistency summary for a firm,
 * preferring live-fetched website data when available and falling back to presets.
 */
export function getFirmStageConsistency(
  firmId: string,
  liveInfo?: FirmLiveSyncInfo | null,
): FirmStageConsistencySummary {
  const presets = presetsForFirm(firmId);
  const evalFromPresets = summarizeStageFromPresets(presets, "evaluation");
  const fundedFromPresets = summarizeStageFromPresets(presets, "funded");

  if (!liveInfo) {
    return {
      evaluation: evalFromPresets,
      funded: fundedFromPresets,
      source: "presets",
    };
  }

  return {
    evaluation:
      liveInfo.evaluationConsistency.hasConsistency !== null
        ? liveInfo.evaluationConsistency
        : evalFromPresets,
    funded:
      liveInfo.fundedConsistency.hasConsistency !== null
        ? liveInfo.fundedConsistency
        : fundedFromPresets,
    source: "live",
  };
}
