"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import {
  PROP_FIRMS,
  PROP_PRESETS,
  firmMetaById,
  presetsForFirm,
  type PropPreset,
} from "@/lib/prop-presets";
import {
  monteCarloRulesFromPreset,
  runMonteCarlo,
  type MonteCarloDrawdownMode,
} from "@/lib/lab/monte-carlo";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { ChevronDownIcon, SparklesIcon } from "@/components/ui/icons";
import { MenuItem, Popover } from "./lab-ui";
import { PassOddsFan } from "./pass-odds-fan";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

const EVAL_PRESETS = PROP_PRESETS.filter(
  (p) => p.accountKind === "evaluation" && p.profitTarget != null && p.profitTarget > 0 && p.maxLoss > 0,
);

const EVAL_FIRMS = PROP_FIRMS.filter((f) =>
  EVAL_PRESETS.some((p) => p.firmId === f.id),
);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function ddModeLabel(mode: MonteCarloDrawdownMode): string {
  if (mode === "eod") return "EOD trailing";
  if (mode === "intraday") return "Intraday trailing";
  return "Static DD";
}

function defaultEvalPreset(primaryPresetId?: string | null): PropPreset {
  if (primaryPresetId) {
    const match = EVAL_PRESETS.find((p) => p.id === primaryPresetId);
    if (match) return match;
  }
  return (
    EVAL_PRESETS.find((p) => p.firmId === "topstep" && p.startingBalance === 50000) ??
    EVAL_PRESETS[0]
  );
}

export function PassOddsView() {
  const reduce = useReducedMotion();
  const entries = useApp((s) => s.entries);
  const settings = useApp((s) => s.settings);
  const currency = settings.currency;

  const primaryChallenge = useMemo(() => {
    const pid = settings.primaryChallengeId;
    if (!pid) return null;
    return (settings.challenges ?? []).find((c) => c.id === pid) ?? null;
  }, [settings.challenges, settings.primaryChallengeId]);

  const initialPreset = useMemo(
    () => defaultEvalPreset(primaryChallenge?.presetId),
    [primaryChallenge?.presetId],
  );

  const [firmId, setFirmId] = useState<string>(initialPreset.firmId);
  const [presetId, setPresetId] = useState<string>(initialPreset.id);

  const firmPresets = useMemo(
    () =>
      presetsForFirm(firmId).filter(
        (p) => p.accountKind === "evaluation" && p.profitTarget != null && p.profitTarget > 0 && p.maxLoss > 0,
      ),
    [firmId],
  );

  const activePreset = useMemo(
    () => firmPresets.find((p) => p.id === presetId) ?? firmPresets[0] ?? initialPreset,
    [firmPresets, presetId, initialPreset],
  );

  const activeFirm = useMemo(() => firmMetaById(activePreset.firmId), [activePreset.firmId]);
  const rules = useMemo(() => monteCarloRulesFromPreset(activePreset), [activePreset]);

  const minRiskPerTradeUsd = Math.max(1, Math.round(rules.maxDrawdownUsd * 0.05));
  const maxRiskPerTradeUsd = Math.max(1500, minRiskPerTradeUsd);
  const riskStepUsd = minRiskPerTradeUsd % 25 === 0 ? 25 : 5;

  const [winRatePct, setWinRatePct] = useState<number>(52);
  const [avgWinR, setAvgWinR] = useState<number>(1.6);
  const [riskPerTradeUsd, setRiskPerTradeUsd] = useState<number>(() =>
    clamp(Math.round((rules.maxDrawdownUsd * 0.125) / 25) * 25, minRiskPerTradeUsd, maxRiskPerTradeUsd),
  );
  const [tradesPerDay, setTradesPerDay] = useState<number>(3);
  const [seed, setSeed] = useState<number>(42);
  const [usingMyStats, setUsingMyStats] = useState<boolean>(false);

  useEffect(() => {
    setRiskPerTradeUsd((prev) => clamp(prev, minRiskPerTradeUsd, maxRiskPerTradeUsd));
  }, [minRiskPerTradeUsd, maxRiskPerTradeUsd]);

  const effectiveRiskPerTradeUsd = clamp(riskPerTradeUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd);

  const userStats = useMemo(() => {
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
    const derivedRisk = clamp(Math.round(meanLossUsd / 25) * 25, minRiskPerTradeUsd, maxRiskPerTradeUsd);

    const uniqueDays = new Set(entries.map((e) => e.date)).size;
    const derivedTpd = clamp(Math.round(entries.length / Math.max(1, uniqueDays)), 1, 10);

    return {
      count: decided.length,
      winRate,
      avgWinR: derivedWinR,
      riskPerTradeUsd: derivedRisk,
      tradesPerDay: derivedTpd,
    };
  }, [entries, rules.maxDrawdownUsd, minRiskPerTradeUsd, maxRiskPerTradeUsd]);

  const result = useMemo(
    () =>
      runMonteCarlo({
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
      }),
    [rules, winRatePct, avgWinR, effectiveRiskPerTradeUsd, minRiskPerTradeUsd, tradesPerDay, seed],
  );

  const expectancyR = (winRatePct / 100) * avgWinR - (1 - winRatePct / 100) * 1;
  const expectancyUsd = expectancyR * effectiveRiskPerTradeUsd;

  const handleFirmChange = (nextFirmId: string) => {
    haptic.selection();
    setFirmId(nextFirmId);
    const nextPresets = presetsForFirm(nextFirmId).filter(
      (p) => p.accountKind === "evaluation" && p.profitTarget != null && p.profitTarget > 0 && p.maxLoss > 0,
    );
    if (nextPresets[0]) {
      setPresetId(nextPresets[0].id);
    }
  };

  const handlePresetChange = (nextPresetId: string) => {
    haptic.selection();
    setPresetId(nextPresetId);
  };

  const applyMyStats = () => {
    if (!userStats) return;
    haptic.selection();
    setWinRatePct(userStats.winRate);
    setAvgWinR(userStats.avgWinR);
    setRiskPerTradeUsd(userStats.riskPerTradeUsd);
    setTradesPerDay(userStats.tradesPerDay);
    setUsingMyStats(true);
  };

  const handleReseed = () => {
    haptic.selection();
    setSeed((s) => (s * 1103515245 + 12345) & 0x7fffffff);
  };

  const passToneClass =
    result.passRatePct >= 55
      ? "text-profit"
      : result.passRatePct >= 35
        ? "text-gold"
        : "text-loss";

  const displayFailPct =
    result.timeoutRatePct === 0
      ? Math.max(0, 100 - result.passRatePct)
      : result.failRatePct;

  const simKey = `${activePreset.id}-${winRatePct}-${avgWinR}-${effectiveRiskPerTradeUsd}-${tradesPerDay}-${seed}`;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          {activeFirm && (
            <span
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[13px] border bg-raised font-mono text-[12px] font-bold text-ink"
              style={{ borderColor: `${activeFirm.accent}55` }}
            >
              {activeFirm.monogram}
            </span>
          )}
          <div>
            <h2 className="font-display text-[26px] font-semibold tracking-[-0.024em] text-ink sm:text-[30px]">
              Pass Odds
            </h2>
            <p className="text-[13px] text-muted">
              {activePreset.firmName} · {activePreset.planName} {activePreset.sizeLabel}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <motion.button
            type="button"
            disabled={!userStats}
            whileTap={reduce || !userStats ? undefined : { scale: 0.97 }}
            onClick={applyMyStats}
            className={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
              userStats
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
            whileTap={reduce ? undefined : { scale: 0.97 }}
            onClick={handleReseed}
            className="inline-flex h-9 items-center rounded-full border border-line bg-raised px-3.5 text-[12.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            Reseed
          </motion.button>
        </div>
      </div>

      {/* Main 12-col Split */}
      <div className="grid items-start gap-5 lg:grid-cols-12">
        {/* Left 8 cols: KPIs + Fan Chart + Sensitivity */}
        <div className="space-y-5 lg:col-span-8">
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
        </div>

        {/* Right 4 cols: Firm Preset & Edge Sliders */}
        <motion.aside
          initial={reduce ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: 0.08, ease: EASE_IOS }}
          className="lb-card flex flex-col p-5 sm:p-6 lg:col-span-4"
          style={{ height: "auto" }}
        >
          <div className="space-y-5">
            {/* Preset selectors */}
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
                      <span className="truncate">{activeFirm?.name ?? activePreset.firmName}</span>
                      <ChevronDownIcon className={cn("h-3.5 w-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="max-h-60 overflow-y-auto">
                      {EVAL_FIRMS.map((f) => (
                        <MenuItem
                          key={f.id}
                          checked={f.id === firmId}
                          onClick={() => {
                            handleFirmChange(f.id);
                            close();
                          }}
                        >
                          {f.name}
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
                      <span className="truncate">{activePreset.planName} · {activePreset.sizeLabel}</span>
                      <ChevronDownIcon className={cn("h-3.5 w-3.5 shrink-0 text-faint transition-transform", open && "rotate-180")} />
                    </button>
                  )}
                >
                  {(close) => (
                    <div className="max-h-60 overflow-y-auto">
                      {firmPresets.map((p) => (
                        <MenuItem
                          key={p.id}
                          checked={p.id === activePreset.id}
                          onClick={() => {
                            handlePresetChange(p.id);
                            close();
                          }}
                        >
                          {p.planName} · {p.sizeLabel}
                        </MenuItem>
                      ))}
                    </div>
                  )}
                </Popover>
              </div>
            </div>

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
                  setUsingMyStats(false);
                  setWinRatePct(v);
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
                  setUsingMyStats(false);
                  setAvgWinR(Math.max(0.5, Math.round(v * 10) / 10));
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
                  setUsingMyStats(false);
                  setRiskPerTradeUsd(clamp(v, minRiskPerTradeUsd, maxRiskPerTradeUsd));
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
                  setUsingMyStats(false);
                  setTradesPerDay(v);
                }}
              />
            </div>
          </div>

          {/* Expectancy summary */}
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
