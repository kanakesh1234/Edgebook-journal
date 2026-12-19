import {
  applyPropRuleOverrides,
  challengePatchFromPreset,
  presetById,
  type PropPreset,
  type PropPresetOverride,
} from "./prop-presets";
import { propRulesFromPreset } from "./backtesting/prop-challenge";
import type { BacktestConfig } from "./backtesting/types";
import type { Challenge } from "./types";

export const PROP_REFRESH_STORAGE_KEY = "edgebook.propRules.refreshState";
export const PROP_REFRESH_EVENT = "edgebook:prop-rules-refreshed";
/** Daily refresh hour in UTC (05:00 UTC = 00:00 America/New_York EST). */
export const PROP_REFRESH_UTC_HOUR = 5;

export interface PropRefreshState {
  lastRefreshedAt: string | null;
  nextRefreshAt: string;
  presetOverrides: Record<string, PropPresetOverride>;
  firmVerifiedAt: Record<string, string>;
  checkedFirms?: number;
  reachableFirms?: number;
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
      firmVerifiedAt: parsed.firmVerifiedAt ?? {},
      checkedFirms: parsed.checkedFirms,
      reachableFirms: parsed.reachableFirms,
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
  applyPropRuleOverrides(state.presetOverrides, state.firmVerifiedAt);
  savePropRefreshState(state);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PROP_REFRESH_EVENT, { detail: state }));
  }
}
