"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { primaryChallenge as getPrimaryChallenge } from "@/lib/challenges";
import {
  PROP_FIRMS,
  PROP_PRESETS,
  firmMetaById,
  type PropPreset,
} from "@/lib/prop-presets";
import {
  monteCarloRulesFromChallenge,
  monteCarloRulesFromPreset,
  runMonteCarlo,
  type MonteCarloDrawdownMode,
  type MonteCarloRules,
} from "@/lib/lab/monte-carlo";
import type { Challenge } from "@/lib/types";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, SparklesIcon } from "@/components/ui/icons";
import { MenuItem, Popover } from "./lab-ui";
import { PassOddsFan } from "./pass-odds-fan";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;
const PASS_ODDS_STORAGE_KEY = "edgebook-pass-odds-sim-v1";

const EVAL_PRESETS = PROP_PRESETS.filter(
  (p) => p.accountKind === "evaluation" && p.profitTarget != null && p.profitTarget > 0 && p.maxLoss > 0,
);

const EVAL_FIRMS = PROP_FIRMS.filter((f) =>
  EVAL_PRESETS.some((p) => p.firmId === f.id),
);

interface SavedSimState {
  winRatePct: number;
  avgWinR: number;
  riskPerTradeUsd: number;
  tradesPerDay: number;
  seed: number;
  usingMyStats: boolean;
}

type SavedSimMap = Record<string, SavedSimState>;

type PassOddsPlanOption =
  | {
      kind: "challenge";
      key: string;
      firmKey: string;
      firmName: string;
      firmMonogram: string;
      firmAccent: string;
      label: string;
      subtitle: string;
      isPrimary: boolean;
      challenge: Challenge;
    }
  | {
      kind: "preset";
      key: string;
      firmKey: string;
      firmName: string;
      firmMonogram: string;
      firmAccent: string;
      label: string;
      subtitle: string;
      isPrimary: false;
      preset: PropPreset;
    };

interface PassOddsFirmGroup {
  firmKey: string;
  firmName: string;
  monogram: string;
  accent: string;
  options: PassOddsPlanOption[];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ddModeLabel(mode: MonteCarloDrawdownMode): string {
  if (mode === "eod") return "EOD trailing";
  if (mode === "intraday") return "Intraday trailing";
  return "Static DD";
}

function defaultRiskForRules(rules: MonteCarloRules): number {
  const minRisk = Math.max(1, Math.round(rules.maxDrawdownUsd * 0.05));
  const maxRisk = Math.max(1500, rules.maxDrawdownUsd, minRisk);
  const step = minRisk % 25 === 0 ? 25 : 5;
  const raw = Math.round((rules.maxDrawdownUsd * 0.125) / step) * step;
  return clamp(raw, minRisk, maxRisk);
}

function defaultSimState(rules: MonteCarloRules | null): SavedSimState {
  return {
    winRatePct: 52,
    avgWinR: 1.6,
    riskPerTradeUsd: rules ? defaultRiskForRules(rules) : 250,
    tradesPerDay: 3,
    seed: 42,
    usingMyStats: false,
  };
}

function sanitizeSavedSim(raw: unknown): SavedSimState | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const winRatePct = typeof obj.winRatePct === "number" && Number.isFinite(obj.winRatePct) ? clamp(Math.round(obj.winRatePct), 25, 80) : null;
  const avgWinR = typeof obj.avgWinR === "number" && Number.isFinite(obj.avgWinR) ? Math.max(0.5, Math.round(obj.avgWinR * 10) / 10) : null;
  const riskPerTradeUsd = typeof obj.riskPerTradeUsd === "number" && Number.isFinite(obj.riskPerTradeUsd) ? Math.max(1, Math.round(obj.riskPerTradeUsd)) : null;
  const tradesPerDay = typeof obj.tradesPerDay === "number" && Number.isFinite(obj.tradesPerDay) ? clamp(Math.round(obj.tradesPerDay), 1, 10) : null;
  const seed = typeof obj.seed === "number" && Number.isFinite(obj.seed) ? Math.trunc(obj.seed) : 42;
  const usingMyStats = Boolean(obj.usingMyStats);
  if (winRatePct == null || avgWinR == null || riskPerTradeUsd == null || tradesPerDay == null) return null;
  return { winRatePct, avgWinR, riskPerTradeUsd, tradesPerDay, seed, usingMyStats };
}

function readSavedSimMap(): SavedSimMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PASS_ODDS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const out: SavedSimMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const clean = sanitizeSavedSim(v);
      if (clean) out[k] = clean;
    }
    return out;
  } catch {
    return {};
  }
}

function writeSavedSimMap(map: SavedSimMap): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(PASS_ODDS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota / private mode errors */
  }
}

function challengeFirmInfo(challenge: Challenge): {
  firmKey: string;
  firmName: string;
  monogram: string;
  accent: string;
} {
  const preset = challenge.presetId
    ? (PROP_PRESETS.find((p) => p.id === challenge.presetId) ?? null)
    : null;
  const firmId = challenge.firmId ?? preset?.firmId;
  const meta = firmId ? firmMetaById(firmId) : undefined;
  if (meta) {
    return {
      firmKey: meta.id,
      firmName: meta.name,
      monogram: meta.monogram,
      accent: meta.accent,
    };
  }
  const named = challenge.firmName?.trim();
  if (named) {
    const words = named.split(/\s+/).filter(Boolean);
    const monogram =
      words.length >= 2
        ? `${words[0][0]}${words[1][0]}`.toUpperCase()
        : named.slice(0, 2).toUpperCase();
    return {
      firmKey: `custom-firm:${named.toLowerCase()}`,
      firmName: named,
      monogram,
      accent: "#b78e3e",
    };
  }
  return {
    firmKey: "custom",
    firmName: "Custom",
    monogram: "C",
    accent: "#b78e3e",
  };
}

function challengePlanLabel(challenge: Challenge): string {
  const name = challenge.name.trim() || "Untitled account";
  const plan = challenge.planName?.trim();
  if (plan && !name.toLowerCase().includes(plan.toLowerCase())) {
    return `${name} · ${plan}`;
  }
  return name;
}

function challengeSubtitle(challenge: Challenge, firmName: string): string {
  const plan = challenge.planName?.trim();
  const name = challenge.name.trim();
  if (firmName !== "Custom") {
    if (plan && !name.toLowerCase().includes(plan.toLowerCase())) {
      return `${firmName} · ${name} (${plan})`;
    }
    return `${firmName} · ${name}`;
  }
  return `${name} · Custom rules`;
}

export function PassOddsView({ onOpenAccounts }: { onOpenAccounts?: () => void }) {
  const reduce = useReducedMotion();
  const status = useApp((s) => s.status);
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const currency = settings.currency;
  const showAllPropFirms = Boolean(settings.showAllPropFirms);

  const primary = useMemo(() => getPrimaryChallenge(settings), [settings]);
  const challenges = useMemo(() => settings.challenges ?? [], [settings.challenges]);

  // Build deduplicated firm groups: user-created challenges first, then optional full catalogue.
  const firmGroups = useMemo<PassOddsFirmGroup[]>(() => {
    const map = new Map<string, PassOddsFirmGroup>();

    const ensureGroup = (info: { firmKey: string; firmName: string; monogram: string; accent: string }) => {
      let g = map.get(info.firmKey);
      if (!g) {
        g = {
          firmKey: info.firmKey,
          firmName: info.firmName,
          monogram: info.monogram,
          accent: info.accent,
          options: [],
        };
        map.set(info.firmKey, g);
      }
      return g;
    };

    // Place primary challenge first within its group for immediate visibility.
    const sortedChallenges = [...challenges].sort((a, b) => {
      if (a.id === primary?.id) return -1;
      if (b.id === primary?.id) return 1;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });

    for (const ch of sortedChallenges) {
      const info = challengeFirmInfo(ch);
      const group = ensureGroup(info);
      group.options.push({
        kind: "challenge",
        key: `challenge:${ch.id}`,
        firmKey: info.firmKey,
        firmName: info.firmName,
        firmMonogram: info.monogram,
        firmAccent: info.accent,
        label: challengePlanLabel(ch),
        subtitle: challengeSubtitle(ch, info.firmName),
        isPrimary: ch.id === primary?.id,
        challenge: ch,
      });
    }

    if (showAllPropFirms) {
      for (const firm of EVAL_FIRMS) {
        const group = ensureGroup({
          firmKey: firm.id,
          firmName: firm.name,
          monogram: firm.monogram,
          accent: firm.accent,
        });
        const presets = EVAL_PRESETS.filter((p) => p.firmId === firm.id);
        for (const preset of presets) {
          group.options.push({
            kind: "preset",
            key: `preset:${preset.id}`,
            firmKey: firm.id,
            firmName: firm.name,
            firmMonogram: firm.monogram,
            firmAccent: firm.accent,
            label: `${preset.planName} · ${preset.sizeLabel}`,
            subtitle: `${preset.firmName} · ${preset.planName} ${preset.sizeLabel}`,
            isPrimary: false,
            preset,
          });
        }
      }
    }

    return [...map.values()];
  }, [challenges, primary?.id, showAllPropFirms]);

  const allOptions = useMemo(
    () => firmGroups.flatMap((g) => g.options),
    [firmGroups],
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(() =>
    primary ? `challenge:${primary.id}` : null,
  );

  // Sync automatically whenever the primary challenge changes in Accounts or loads asynchronously.
  const prevPrimaryIdRef = useRef<string | null>(primary?.id ?? null);
  useEffect(() => {
    const nextPrimaryId = primary?.id ?? null;
    if (nextPrimaryId && nextPrimaryId !== prevPrimaryIdRef.current) {
      setSelectedKey(`challenge:${nextPrimaryId}`);
    }
    prevPrimaryIdRef.current = nextPrimaryId;
  }, [primary?.id]);

  // Keep selectedKey valid when showAllPropFirms toggles OFF or accounts change.
  const activeOption = useMemo<PassOddsPlanOption | null>(() => {
    if (selectedKey) {
      const exact = allOptions.find((o) => o.key === selectedKey);
      if (exact) return exact;
    }
    if (primary) {
      const primaryOpt = allOptions.find((o) => o.key === `challenge:${primary.id}`);
      if (primaryOpt) return primaryOpt;
    }
    return allOptions[0] ?? null;
  }, [allOptions, primary, selectedKey]);

  const activeFirmGroup = useMemo<PassOddsFirmGroup | null>(() => {
    if (!activeOption) return null;
    return firmGroups.find((g) => g.firmKey === activeOption.firmKey) ?? null;
  }, [activeOption, firmGroups]);

  // Derive simulation rules from the active challenge or catalogue preset.
  const rulesResolution = useMemo(() => {
    if (!activeOption) return null;
    if (activeOption.kind === "preset") {
      return {
        ok: true as const,
        rules: monteCarloRulesFromPreset(activeOption.preset),
        startingBalance: activeOption.preset.startingBalance,
      };
    }
    return monteCarloRulesFromChallenge(activeOption.challenge);
  }, [activeOption]);

  const rules: MonteCarloRules | null = rulesResolution?.ok ? rulesResolution.rules : null;

  const minRiskPerTradeUsd = rules ? Math.max(1, Math.round(rules.maxDrawdownUsd * 0.05)) : 25;
  const maxRiskPerTradeUsd = rules ? Math.max(1500, rules.maxDrawdownUsd, minRiskPerTradeUsd) : 1500;
  const riskStepUsd = minRiskPerTradeUsd % 25 === 0 ? 25 : 5;

  // Per-account / per-preset simulator persistence in localStorage.
  const [savedMap, setSavedMap] = useState<SavedSimMap>({});
  const [simHydrated, setSimHydrated] = useState(false);

  useEffect(() => {
    setSavedMap(readSavedSimMap());
    setSimHydrated(true);
  }, []);

  const activeKey = activeOption?.key ?? null;
  const currentSim: SavedSimState = useMemo(() => {
    const fallback = defaultSimState(rules);
    if (!activeKey) return fallback;
    const stored = savedMap[activeKey];
    if (!stored) return fallback;
    return {
      ...stored,
      riskPerTradeUsd: rules
        ? clamp(stored.riskPerTradeUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd)
        : stored.riskPerTradeUsd,
    };
  }, [activeKey, savedMap, rules, minRiskPerTradeUsd, maxRiskPerTradeUsd]);

  const updateSim = useCallback(
    (updater: (prev: SavedSimState) => SavedSimState) => {
      if (!activeKey || !simHydrated) return;
      setSavedMap((prevMap) => {
        const base = prevMap[activeKey] ?? defaultSimState(rules);
        const nextSim = updater(base);
        const nextMap: SavedSimMap = { ...prevMap, [activeKey]: nextSim };
        writeSavedSimMap(nextMap);
        return nextMap;
      });
    },
    [activeKey, simHydrated, rules],
  );

  const { winRatePct, avgWinR, tradesPerDay, seed, usingMyStats } = currentSim;
  const effectiveRiskPerTradeUsd = rules
    ? clamp(currentSim.riskPerTradeUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd)
    : currentSim.riskPerTradeUsd;

  const userStats = useMemo(() => {
    if (!rules) return null;
    const decided = entries.filter((e) => e.pnl !== 0);
    if (decided.length < 5) return null;

    const wins = decided.filter((e) => e.pnl > 0);
    const losses = decided.filter((e) => e.pnl < 0);
    const winRate = clamp(Math.round((wins.length / decided.length) * 100), 25, 80);

    const winRRs = wins
      .map((e) => e.rr)
      .filter((r): r is number => typeof r === "number" && Number.isFinite(r) && r > 0);

    let derivedWinR = 1.5;
    if (winRRs.length >= 3) {
      derivedWinR = winRRs.reduce((a, b) => a + b, 0) / winRRs.length;
    } else if (wins.length > 0 && losses.length > 0) {
      const meanWin = wins.reduce((a, b) => a + b.pnl, 0) / wins.length;
      const meanLoss = losses.reduce((a, b) => a + Math.abs(b.pnl), 0) / losses.length;
      if (meanLoss > 0) derivedWinR = meanWin / meanLoss;
    }
    derivedWinR = Math.max(0.5, Math.round(derivedWinR * 10) / 10);

    const meanLossUsd =
      losses.length > 0
        ? losses.reduce((a, b) => a + Math.abs(b.pnl), 0) / losses.length
        : rules.maxDrawdownUsd * 0.125;
    const derivedRisk = clamp(Math.round(meanLossUsd / riskStepUsd) * riskStepUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd);

    const uniqueDays = new Set(entries.map((e) => e.date)).size;
    const derivedTpd = clamp(Math.round(entries.length / Math.max(1, uniqueDays)), 1, 10);

    return {
      count: decided.length,
      winRate,
      avgWinR: derivedWinR,
      riskPerTradeUsd: derivedRisk,
      tradesPerDay: derivedTpd,
    };
  }, [entries, rules, riskStepUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd]);

  const result = useMemo(() => {
    if (!rules) return null;
    return runMonteCarlo({
      ...rules,
      winRate: winRatePct / 100,
      avgWinR,
      avgLossR: 1,
      riskPerTradeUsd: effectiveRiskPerTradeUsd,
      minRiskPerTradeUsd,
      tradesPerDay,
      runs: 1000,
      maxDays: 60,
      seed,
    });
  }, [rules, winRatePct, avgWinR, effectiveRiskPerTradeUsd, minRiskPerTradeUsd, tradesPerDay, seed]);

  const expectancyR = (winRatePct / 100) * avgWinR - (1 - winRatePct / 100) * 1;
  const expectancyUsd = expectancyR * effectiveRiskPerTradeUsd;

  const handleFirmChange = (nextFirmKey: string) => {
    haptic.selection();
    const group = firmGroups.find((g) => g.firmKey === nextFirmKey);
    if (!group || group.options.length === 0) return;
    const preferred = group.options.find((o) => o.isPrimary) ?? group.options[0];
    setSelectedKey(preferred.key);
  };

  const handleOptionChange = (nextOptionKey: string) => {
    haptic.selection();
    setSelectedKey(nextOptionKey);
  };

  const applyMyStats = () => {
    if (!userStats) return;
    haptic.selection();
    updateSim((prev) => ({
      ...prev,
      winRatePct: userStats.winRate,
      avgWinR: userStats.avgWinR,
      riskPerTradeUsd: userStats.riskPerTradeUsd,
      tradesPerDay: userStats.tradesPerDay,
      usingMyStats: true,
    }));
  };

  const handleReseed = () => {
    haptic.selection();
    updateSim((prev) => ({
      ...prev,
      seed: (prev.seed * 1103515245 + 12345) & 0x7fffffff,
    }));
  };

  if (status === "loading") {
    return (
      <div className="lb-card p-6 text-[13.5px] text-muted" style={{ height: "auto" }}>
        Loading your accounts…
      </div>
    );
  }

  // No created accounts and full catalogue is OFF -> guide user cleanly without inventing Topstep.
  if (!activeOption || !activeFirmGroup) {
    return (
      <div className="space-y-6">
        <div>
          <h2 className="font-display text-[26px] font-semibold tracking-[-0.024em] text-ink sm:text-[30px]">
            Pass Odds
          </h2>
          <p className="text-[13px] text-muted">
            Monte Carlo evaluation probability simulator
          </p>
        </div>

        <section className="lb-card p-6 sm:p-8" style={{ height: "auto" }}>
          <h3 className="text-[16px] font-semibold text-ink">
            No evaluation accounts yet
          </h3>
          <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-muted">
            Pass Odds automatically filters to the prop firms and challenges you create in Accounts.
            Create an account to simulate its exact rules, or enable{" "}
            <span className="font-medium text-ink">Show all prop firms and evaluation plans</span>{" "}
            in Settings to explore the full catalogue.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5">
            {onOpenAccounts ? (
              <button
                type="button"
                onClick={onOpenAccounts}
                className="inline-flex h-9 items-center rounded-full bg-gold px-4 text-[13px] font-semibold text-on-gold transition-opacity hover:opacity-90"
              >
                Open Accounts
              </button>
            ) : (
              <Link
                href="/lab#accounts"
                className="inline-flex h-9 items-center rounded-full bg-gold px-4 text-[13px] font-semibold text-on-gold transition-opacity hover:opacity-90"
              >
                Open Accounts
              </Link>
            )}
            <Link
              href="/settings?pane=trading"
              className="inline-flex h-9 items-center rounded-full border border-line bg-raised px-4 text-[13px] font-medium text-ink transition-colors hover:border-line-strong"
            >
              Trading Preferences
            </Link>
          </div>
        </section>
      </div>
    );
  }

  const passToneClass =
    result && result.passRatePct >= 55
      ? "text-profit"
      : result && result.passRatePct >= 35
        ? "text-gold"
        : "text-loss";

  const displayFailPct = result
    ? result.timeoutRatePct === 0
      ? Math.max(0, 100 - result.passRatePct)
      : result.failRatePct
    : 0;

  const simKey = `${activeOption.key}-${winRatePct}-${avgWinR}-${effectiveRiskPerTradeUsd}-${tradesPerDay}-${seed}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <span
            className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] border bg-raised font-mono text-[12px] font-bold text-ink"
            style={{ borderColor: `${activeOption.firmAccent}55` }}
          >
            {activeOption.firmMonogram}
          </span>
          <div>
            <h2 className="font-display text-[26px] font-semibold tracking-[-0.024em] text-ink sm:text-[30px]">
              Pass Odds
            </h2>
            <p className="text-[13px] text-muted">
              {activeOption.subtitle}
              {activeOption.isPrimary && (
                <span className="ml-2 inline-flex items-center rounded-full border border-gold/35 bg-gold/10 px-2 py-0.5 text-[10.5px] font-semibold text-gold">
                  Primary
                </span>
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            disabled={!userStats || !rules}
            whileTap={reduce || !userStats || !rules ? undefined : { scale: 0.97 }}
            onClick={applyMyStats}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
              userStats && rules
                ? usingMyStats
                  ? "border-gold/50 bg-gold/10 text-gold"
                  : "border-line bg-raised text-ink hover:border-line-strong"
                : "cursor-not-allowed border-line-soft bg-surface text-faint opacity-60",
            )}
          >
            <SparklesIcon className="h-3.5 w-3.5" />
            {userStats ? "Use my stats" : "Need 5+ trades"}
          </motion.button>

          <motion.button
            type="button"
            disabled={!rules}
            whileTap={reduce || !rules ? undefined : { scale: 0.97 }}
            onClick={handleReseed}
            className={cn(
              "inline-flex h-9 items-center rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
              rules
                ? "border-line bg-raised text-muted hover:border-line-strong hover:text-ink"
                : "cursor-not-allowed border-line-soft bg-surface text-faint opacity-60",
            )}
          >
            Reseed
          </motion.button>
        </div>
      </div>

      {/* Main 12-col Split */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        {/* Left 8 cols: KPIs + Fan Chart + Sensitivity (or incomplete-rules notice) */}
        <div className="space-y-5 lg:col-span-8">
          {rules && result ? (
            <>
              <motion.section
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: EASE_IOS }}
                className="lb-card p-5 sm:p-6"
                style={{ height: "auto" }}
              >
                {/* Headline KPI strip */}
                <div className="mb-5 grid grid-cols-3 gap-4 border-b border-line-soft pb-5">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                      Pass odds
                    </p>
                    <p className={cn("num mt-1 text-[32px] font-semibold leading-none tracking-[-0.03em] sm:text-[40px]", passToneClass)}>
                      {result.passRatePct}%
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                      Fail rate
                    </p>
                    <p className="num mt-1 text-[24px] font-semibold leading-none tracking-[-0.02em] text-loss sm:text-[28px]">
                      {displayFailPct}%
                    </p>
                    {result.timeoutRatePct > 0 && (
                      <p className="num mt-1 text-[11px] text-faint">
                        {result.timeoutRatePct}% open
                      </p>
                    )}
                  </div>
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                      Median pass
                    </p>
                    <p className="num mt-1 text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink sm:text-[28px]">
                      {result.medianDaysToPass != null ? `${result.medianDaysToPass}d` : "—"}
                    </p>
                  </div>
                </div>

                <PassOddsFan
                  paths={result.samplePaths}
                  targetUsd={rules.targetUsd}
                  maxDrawdownUsd={rules.maxDrawdownUsd}
                  currency={currency}
                  runs={1000}
                  simKey={simKey}
                />

                {/* Rule Pills */}
                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line-soft pt-4 text-[11.5px]">
                  <span className="num rounded-full border border-profit/30 bg-profit/[0.07] px-2.5 py-1 font-medium text-profit">
                    Target +{formatMoney(rules.targetUsd, currency)}
                  </span>
                  <span className="num rounded-full border border-loss/30 bg-loss/[0.07] px-2.5 py-1 font-medium text-loss">
                    Max DD -{formatMoney(rules.maxDrawdownUsd, currency)}
                  </span>
                  <span className="rounded-full border border-line bg-raised px-2.5 py-1 font-medium text-muted">
                    {ddModeLabel(rules.drawdownMode)}
                  </span>
                  {rules.dailyLossLimitUsd != null && rules.dailyLossLimitUsd > 0 && (
                    <span className="num rounded-full border border-line bg-raised px-2.5 py-1 font-medium text-muted">
                      Daily -{formatMoney(rules.dailyLossLimitUsd, currency)}
                    </span>
                  )}
                  {rules.lockProfitUsd != null && (
                    <span className="num rounded-full border border-line bg-raised px-2.5 py-1 font-medium text-muted">
                      Lock +{formatMoney(rules.lockProfitUsd, currency)}
                    </span>
                  )}
                </div>
              </motion.section>

              {/* Sensitivity Deltas */}
              <motion.section
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.05, ease: EASE_IOS }}
                className="lb-card p-5"
                style={{ height: "auto" }}
              >
                <div className="mb-3 flex items-center justify-between">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                    Sensitivity
                  </p>
                  <span className="num text-[11.5px] text-faint">vs. {result.passRatePct}% base</span>
                </div>

                <div className="grid gap-2.5 sm:grid-cols-3">
                  {result.sensitivities.map((s) => {
                    const delta = s.passRatePct - result.passRatePct;
                    return (
                      <div
                        key={s.label}
                        className="flex items-center justify-between rounded-[14px] border border-line-soft bg-raised/60 px-3.5 py-3"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[12.5px] font-medium text-ink">{s.label}</p>
                          <p className="num mt-0.5 text-[18px] font-semibold text-ink">
                            {s.passRatePct}%
                          </p>
                        </div>
                        <span
                          className={cn(
                            "num shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold",
                            delta > 0
                              ? "bg-profit/12 text-profit"
                              : delta < 0
                                ? "bg-loss/12 text-loss"
                                : "bg-well text-faint",
                          )}
                        >
                          {delta > 0 ? `+${delta}%` : `${delta}%`}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </motion.section>
            </>
          ) : (
            <motion.section
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: EASE_IOS }}
              className="lb-card p-6 sm:p-7"
              style={{ height: "auto" }}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-gold">
                Incomplete evaluation rules
              </p>
              <h3 className="mt-2 text-[17px] font-semibold text-ink">
                Cannot simulate {activeOption.label}
              </h3>
              <p className="mt-1.5 max-w-xl text-[13.5px] leading-relaxed text-muted">
                {rulesResolution && !rulesResolution.ok
                  ? rulesResolution.reason
                  : "This account does not have the profit target and maximum drawdown rules needed for a Pass Odds simulation."}
              </p>
              {rulesResolution && !rulesResolution.ok && rulesResolution.missingFields.length > 0 && (
                <div className="mt-4 flex flex-wrap gap-2 text-[11.5px]">
                  {rulesResolution.missingFields.map((field) => (
                    <span
                      key={field}
                      className="rounded-full border border-loss/30 bg-loss/[0.07] px-2.5 py-1 font-medium text-loss"
                    >
                      Missing: {field}
                    </span>
                  ))}
                </div>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                {onOpenAccounts ? (
                  <button
                    type="button"
                    onClick={onOpenAccounts}
                    className="inline-flex h-9 items-center rounded-full bg-gold px-4 text-[13px] font-semibold text-on-gold transition-opacity hover:opacity-90"
                  >
                    Edit in Accounts
                  </button>
                ) : (
                  <Link
                    href="/lab#accounts"
                    className="inline-flex h-9 items-center rounded-full bg-gold px-4 text-[13px] font-semibold text-on-gold transition-opacity hover:opacity-90"
                  >
                    Edit in Accounts
                  </Link>
                )}
              </div>
            </motion.section>
          )}
        </div>

        {/* Right 4 cols: Context-Aware Firm/Plan Selectors & Edge Sliders */}
        <motion.aside
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.08, ease: EASE_IOS }}
          className="lb-card flex flex-col p-5 sm:p-6 lg:col-span-4"
          style={{ height: "auto" }}
        >
          <div className="space-y-5">
            {/* Filtered Firm & Plan selectors */}
            <div className="space-y-3">
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                  Prop firm
                </p>
                <Popover
                  align="left"
                  width={264}
                  trigger={({ open, toggle }) => (
                    <button
                      type="button"
                      onClick={toggle}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      className={cn(
                        "flex h-10 w-full items-center justify-between gap-2 rounded-full border bg-raised px-4 text-left text-[13.5px] font-medium text-ink transition-colors",
                        open ? "border-gold/55" : "border-line hover:border-line-strong",
                      )}
                    >
                      <span className="truncate">{activeFirmGroup.firmName}</span>
                      <ChevronDownIcon className={cn("h-3.5 w-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="max-h-60 overflow-y-auto">
                      {firmGroups.map((g) => (
                        <MenuItem
                          key={g.firmKey}
                          checked={g.firmKey === activeFirmGroup.firmKey}
                          onClick={() => {
                            handleFirmChange(g.firmKey);
                            close();
                          }}
                        >
                          {g.firmName}
                        </MenuItem>
                      ))}
                    </div>
                  )}
                </Popover>
              </div>

              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.11em] text-faint">
                  Evaluation plan
                </p>
                <Popover
                  align="left"
                  width={264}
                  trigger={({ open, toggle }) => (
                    <button
                      type="button"
                      onClick={toggle}
                      aria-haspopup="menu"
                      aria-expanded={open}
                      className={cn(
                        "flex h-10 w-full items-center justify-between gap-2 rounded-full border bg-raised px-4 text-left text-[13.5px] font-medium text-ink transition-colors",
                        open ? "border-gold/55" : "border-line hover:border-line-strong",
                      )}
                    >
                      <span className="truncate">{activeOption.label}</span>
                      <ChevronDownIcon className={cn("h-3.5 w-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="max-h-60 overflow-y-auto">
                      {activeFirmGroup.options.map((opt) => (
                        <MenuItem
                          key={opt.key}
                          checked={opt.key === activeOption.key}
                          onClick={() => {
                            handleOptionChange(opt.key);
                            close();
                          }}
                        >
                          <span className="flex w-full items-center justify-between gap-2">
                            <span className="truncate">{opt.label}</span>
                            {opt.isPrimary ? (
                              <span className="shrink-0 text-[10.5px] font-semibold text-gold">Primary</span>
                            ) : showAllPropFirms && opt.kind === "challenge" ? (
                              <span className="shrink-0 text-[10.5px] text-faint">Account</span>
                            ) : null}
                          </span>
                        </MenuItem>
                      ))}
                    </div>
                  )}
                </Popover>
              </div>

              <p className="text-[11.5px] text-faint">
                {showAllPropFirms ? (
                  <>
                    Showing full catalogue ·{" "}
                    <Link href="/settings?pane=trading" className="text-muted underline-offset-2 hover:text-ink hover:underline">
                      Filter in Settings
                    </Link>
                  </>
                ) : (
                  <>
                    Filtered to your accounts ·{" "}
                    <Link href="/settings?pane=trading" className="text-muted underline-offset-2 hover:text-ink hover:underline">
                      Show all in Settings
                    </Link>
                  </>
                )}
              </p>
            </div>

            {rules && (
              <div className="border-t border-line-soft pt-5 space-y-4">
                {/* Win Rate */}
                <SliderControl
                  label="Win rate"
                  display={`${winRatePct}%`}
                  min={25}
                  max={80}
                  step={1}
                  value={winRatePct}
                  onChange={(v) => {
                    updateSim((prev) => ({ ...prev, usingMyStats: false, winRatePct: v }));
                  }}
                />

                {/* Avg Win R */}
                <SliderControl
                  label="Avg win"
                  display={`${avgWinR.toFixed(1)}R`}
                  min={0.5}
                  max={Math.max(20, Math.ceil(avgWinR))}
                  step={0.1}
                  value={avgWinR}
                  editableSuffix="R"
                  onChange={(v) => {
                    const nextR = Math.max(0.5, Math.round(v * 10) / 10);
                    updateSim((prev) => ({ ...prev, usingMyStats: false, avgWinR: nextR }));
                  }}
                />

                {/* Risk / Trade */}
                <SliderControl
                  label="Risk / trade"
                  hint={`min ${formatMoney(minRiskPerTradeUsd, currency)}`}
                  display={formatMoney(effectiveRiskPerTradeUsd, currency)}
                  min={minRiskPerTradeUsd}
                  max={maxRiskPerTradeUsd}
                  step={riskStepUsd}
                  value={effectiveRiskPerTradeUsd}
                  onChange={(v) => {
                    const nextRisk = clamp(v, minRiskPerTradeUsd, maxRiskPerTradeUsd);
                    updateSim((prev) => ({ ...prev, usingMyStats: false, riskPerTradeUsd: nextRisk }));
                  }}
                />

                {/* Trades / Day */}
                <SliderControl
                  label="Trades / day"
                  display={`${tradesPerDay}`}
                  min={1}
                  max={10}
                  step={1}
                  value={tradesPerDay}
                  onChange={(v) => {
                    updateSim((prev) => ({ ...prev, usingMyStats: false, tradesPerDay: v }));
                  }}
                />
              </div>
            )}
          </div>

          {/* Expectancy summary */}
          {rules && (
            <div className="mt-6 flex items-center justify-between rounded-[14px] border border-line-soft bg-raised/65 px-4 py-3">
              <span className="text-[12px] font-medium text-muted">Expectancy</span>
              <span
                className={cn(
                  "num text-[13.5px] font-semibold",
                  expectancyR > 0 ? "text-profit" : expectancyR < 0 ? "text-loss" : "text-muted",
                )}
              >
                {expectancyR >= 0 ? "+" : ""}
                {expectancyR.toFixed(2)}R · {formatSignedMoney(Math.round(expectancyUsd), currency)}
              </span>
            </div>
          )}
        </motion.aside>
      </div>
    </div>
  );
}

function SliderControl({
  label,
  hint,
  display,
  min,
  max,
  step,
  value,
  editableSuffix,
  onChange,
}: {
  label: string;
  hint?: string;
  display: string;
  min: number;
  max: number;
  step: number;
  value: number;
  editableSuffix?: string;
  onChange: (v: number) => void;
}) {
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const pct = max > min ? clamp(((value - min) / (max - min)) * 100, 0, 100) : 0;

  const commitDraft = () => {
    const parsed = Number.parseFloat(draft);
    if (Number.isFinite(parsed) && parsed >= min) {
      onChange(parsed);
    }
    setEditing(false);
  };

  return (
    <div className="block space-y-2.5">
      <div className="flex items-center justify-between text-[13px]">
        <span className="font-medium text-muted">
          {label}
          {hint && <span className="num ml-1.5 text-[11px] font-normal text-faint">({hint})</span>}
        </span>
        {editableSuffix && editing ? (
          <span className="inline-flex items-center gap-0.5">
            <input
              type="number"
              inputMode="decimal"
              min={min}
              step={step}
              value={draft}
              autoFocus
              aria-label={label}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={commitDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitDraft();
                if (e.key === "Escape") setEditing(false);
              }}
              className="num w-14 rounded-md border border-gold/55 bg-raised px-1.5 py-0.5 text-right text-[13px] font-semibold text-ink outline-none"
            />
            <span className="num text-[13px] font-semibold text-ink">{editableSuffix}</span>
          </span>
        ) : editableSuffix ? (
          <button
            type="button"
            title={`Click to enter custom ${label.toLowerCase()}`}
            onClick={() => {
              setDraft(String(value));
              setEditing(true);
            }}
            className="num cursor-text rounded px-1 py-0.5 font-semibold text-ink transition-colors hover:bg-raised"
          >
            {display}
          </button>
        ) : (
          <span className="num font-semibold text-ink">{display}</span>
        )}
      </div>
      <div className="relative flex h-6 items-center">
        <div className="gold-slider-track relative h-1.5 w-full overflow-hidden rounded-full">
          <div className="gold-slider-fill h-full rounded-full" style={{ width: `${pct}%` }} />
        </div>
        <span
          aria-hidden
          data-dragging={dragging ? "true" : undefined}
          className="gold-slider-thumb pointer-events-none absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{ left: `${pct}%` }}
        />
        <input
          type="range"
          aria-label={label}
          min={min}
          max={max}
          step={step}
          value={value}
          onPointerDown={() => setDragging(true)}
          onPointerUp={() => setDragging(false)}
          onBlur={() => setDragging(false)}
          onChange={(e) => onChange(Number(e.target.value))}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </div>
    </div>
  );
}
