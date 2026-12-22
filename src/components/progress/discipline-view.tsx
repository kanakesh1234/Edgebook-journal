"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import type {
  Challenge,
  CurrencyCode,
  DisciplineRulesConfig,
  JournalEntry,
  NoTradeLog,
  TradePlan,
} from "@/lib/types";
import { computeDisciplineStats, sortEntriesChronologically, type StatUnit } from "@/lib/stats";
import { extractExecutionMemory } from "@/lib/execution-memory";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import { EquityCurve, type CurvePoint } from "@/components/charts/equity-curve";
import { DisciplineRulesTracker } from "@/components/progress/discipline-rules-tracker";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

const MAX_CHECKLIST_SIGNALS = 5;
const MAX_PSYCH_LEAKS = 3;
const MAX_PSYCH_EDGES = 2;

function humanizeLabel(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

/** Merge duplicate feeling/mistake aliases (e.g. "Fomo" & "FOMO", "Revenge" & "Revenge trade"). */
function canonicalizePsychTag(
  raw: string,
  kind: "Feeling" | "Mistake",
): { key: string; label: string; kind: "Feeling" | "Mistake" } | null {
  const normalized = raw.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ").toLowerCase();
  if (!normalized || normalized === "none" || normalized === "n/a" || normalized === "na") {
    return null;
  }
  if (normalized === "fomo") return { key: "fomo", label: "FOMO", kind: "Mistake" };
  if (normalized === "revenge" || normalized === "revenge trade" || normalized === "revenge trading") {
    return { key: "revenge trade", label: "Revenge trade", kind: "Mistake" };
  }
  if (normalized === "hesitation" || normalized === "hesitated") {
    return { key: "hesitation", label: "Hesitation", kind: "Mistake" };
  }
  return { key: normalized, label: humanizeLabel(raw), kind };
}

interface PsychRow {
  key: string;
  label: string;
  kind: "Feeling" | "Mistake";
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  totalR: number | null;
}

export function DisciplineView({
  entries,
  allEntries,
  challenges = [],
  startingEquity = 0,
  plans = [],
  dailyPlans = {},
  dayLogs = [],
  disciplineRules,
  onSaveDisciplineRules,
  onToggleManualRule,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  allEntries?: JournalEntry[];
  challenges?: Challenge[];
  startingEquity?: number;
  plans?: TradePlan[];
  dailyPlans?: Record<string, TradePlan>;
  dayLogs?: NoTradeLog[];
  disciplineRules?: Partial<DisciplineRulesConfig> | null;
  onSaveDisciplineRules?: (rules: DisciplineRulesConfig) => void | Promise<void>;
  onToggleManualRule?: (date: string, ruleId: string) => void | Promise<void>;
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [showAllChecklist, setShowAllChecklist] = useState(false);
  const [showAllPsych, setShowAllPsych] = useState(false);
  const discipline = useMemo(() => computeDisciplineStats(entries), [entries]);

  const { keptCurve, brokenCurve, keptTotalR, brokenTotalR, keptAvgR, brokenAvgR } = useMemo(() => {
    const sorted = sortEntriesChronologically(entries);
    const byDay = new Map<
      string,
      { pnl: number; rSum: number; hasR: boolean; broke: boolean; hasCheck: boolean }
    >();

    for (const e of sorted) {
      const brokeEntry =
        e.reflection?.followedSetup === false ||
        e.reflection?.followedRisk === false ||
        (e.preTradeChecklist?.some((c) => !c.confirmed) ?? false);
      const hasCheck =
        e.reflection?.followedSetup != null ||
        e.reflection?.followedRisk != null ||
        Boolean(e.preTradeChecklist && e.preTradeChecklist.length > 0);

      const d = byDay.get(e.date) ?? {
        pnl: 0,
        rSum: 0,
        hasR: false,
        broke: false,
        hasCheck: false,
      };
      d.pnl += e.pnl;
      if (e.rr != null && Number.isFinite(e.rr)) {
        d.rSum += e.rr;
        d.hasR = true;
      }
      if (brokeEntry) d.broke = true;
      if (hasCheck) d.hasCheck = true;
      byDay.set(e.date, d);
    }

    const dates = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
    const keptDaysList: { date: string; pnl: number; rSum: number; hasR: boolean }[] = [];
    const brokenDaysList: { date: string; pnl: number; rSum: number; hasR: boolean }[] = [];

    for (const date of dates) {
      const d = byDay.get(date)!;
      if (!d.hasCheck) continue;
      if (d.broke) brokenDaysList.push({ date, pnl: d.pnl, rSum: d.rSum, hasR: d.hasR });
      else keptDaysList.push({ date, pnl: d.pnl, rSum: d.rSum, hasR: d.hasR });
    }

    const buildCurve = (
      list: { date: string; pnl: number; rSum: number; hasR: boolean }[],
    ): CurvePoint[] => {
      const filtered = unit === "r" ? list.filter((d) => d.hasR) : list;
      if (filtered.length === 0) return [];
      let running = 0;
      const pts: CurvePoint[] = [{ date: filtered[0]!.date, equity: 0, pnl: 0, kind: "start" }];
      for (const d of filtered) {
        const delta = unit === "r" ? d.rSum : d.pnl;
        running += delta;
        pts.push({ date: d.date, equity: running, pnl: delta, kind: "day" });
      }
      return pts;
    };

    const keptRDays = keptDaysList.filter((d) => d.hasR);
    const brokenRDays = brokenDaysList.filter((d) => d.hasR);
    const kSumR = keptRDays.reduce((s, d) => s + d.rSum, 0);
    const bSumR = brokenRDays.reduce((s, d) => s + d.rSum, 0);

    return {
      keptCurve: buildCurve(keptDaysList),
      brokenCurve: buildCurve(brokenDaysList),
      keptTotalR: keptRDays.length > 0 ? kSumR : null,
      brokenTotalR: brokenRDays.length > 0 ? bSumR : null,
      keptAvgR: keptRDays.length > 0 ? kSumR / keptRDays.length : null,
      brokenAvgR: brokenRDays.length > 0 ? bSumR / brokenRDays.length : null,
    };
  }, [entries, unit]);

  const psychRows = useMemo<PsychRow[]>(() => {
    const map = new Map<
      string,
      { key: string; label: string; kind: "Feeling" | "Mistake"; trades: number; wins: number; losses: number; netPnl: number; rSum: number; rCount: number }
    >();

    for (const e of entries) {
      const tags: { label: string; kind: "Feeling" | "Mistake" }[] = [];
      const seen = new Set<string>();
      const add = (raw: string | null | undefined, kind: "Feeling" | "Mistake") => {
        const clean = raw?.trim();
        if (!clean) return;
        const canon = canonicalizePsychTag(clean, kind);
        if (!canon || seen.has(canon.key)) return;
        seen.add(canon.key);
        tags.push({ label: canon.label, kind: canon.kind });
      };

      const psy = e.review?.psychology;
      if (psy?.fomo) add("FOMO", "Mistake");
      if (psy?.revenge) add("Revenge trade", "Mistake");
      if (psy?.fearExit) add("Fear exit", "Mistake");
      add(psy?.emotionBefore, "Feeling");
      add(psy?.emotionAfter, "Feeling");
      add(e.review?.postLossGate?.emotionalState, "Feeling");

      const exec = e.review?.execution;
      if (exec?.movedStop) add("Moved stop", "Mistake");
      if (exec?.chased) add("Chased entry", "Mistake");
      if (exec?.exitedEarly) add("Exited early", "Mistake");

      // Link auto-captured execution memory signals into Discipline psychology breakdown
      const mem = extractExecutionMemory(e);
      if (mem.hasMemory) {
        if (mem.slStats.widenedCount > 0) add("Widened stop", "Mistake");
        else if (mem.slStats.count > 0) add("Moved stop", "Mistake");
        if (mem.partialStats.fearCount > 0) add("Fear partial", "Mistake");
        if (mem.scaleInStats.averagingRiskCount > 0) add("Averaging risk", "Mistake");
        if (mem.psychology.chokedTrade) add("Choked trade", "Mistake");
      }

      const fu = e.review?.followUp;
      if (fu?.tags?.length) {
        for (const t of fu.tags) add(t.key, "Mistake");
      } else {
        add(fu?.mistakeCategory ?? fu?.mistake, "Mistake");
      }

      for (const t of tags) {
        const key = t.label.toLowerCase();
        const acc = map.get(key) ?? {
          key,
          label: t.label,
          kind: t.kind,
          trades: 0,
          wins: 0,
          losses: 0,
          netPnl: 0,
          rSum: 0,
          rCount: 0,
        };
        // Prefer "Mistake" if a tag appears as both Mistake and Feeling
        if (t.kind === "Mistake") acc.kind = "Mistake";
        acc.trades += 1;
        acc.netPnl += e.pnl;
        if (e.pnl > 0) acc.wins += 1;
        else if (e.pnl < 0) acc.losses += 1;
        if (e.rr != null && Number.isFinite(e.rr)) {
          acc.rSum += e.rr;
          acc.rCount += 1;
        }
        map.set(key, acc);
      }
    }

    return [...map.values()]
      .map((a) => {
        const decided = a.wins + a.losses;
        return {
          key: a.key,
          label: a.label,
          kind: a.kind,
          trades: a.trades,
          wins: a.wins,
          losses: a.losses,
          winRate: decided > 0 ? a.wins / decided : 0,
          netPnl: a.netPnl,
          totalR: a.rCount > 0 ? a.rSum : null,
        };
      })
      .sort((a, b) => Math.abs(b.netPnl) - Math.abs(a.netPnl));
  }, [entries]);

  // Auto-ranked checklist signals: surface items with real win-rate contrast, non-zero impact, or repeat skips.
  const { rankedChecklist, topChecklist } = useMemo(() => {
    const scored = discipline.checklistImpact.map((row) => {
      const skippedCount = row.totalCount - row.followedCount;
      const hasContrast = row.followedCount > 0 && skippedCount > 0;
      const isSignal = row.diffPct !== 0 || skippedCount >= 2;
      return { row, skippedCount, hasContrast, isSignal };
    });
    scored.sort((a, b) => {
      if (a.hasContrast !== b.hasContrast) return a.hasContrast ? -1 : 1;
      if (a.isSignal !== b.isSignal) return a.isSignal ? -1 : 1;
      if (Math.abs(b.row.diffPct) !== Math.abs(a.row.diffPct)) {
        return Math.abs(b.row.diffPct) - Math.abs(a.row.diffPct);
      }
      if (b.row.totalCount !== a.row.totalCount) return b.row.totalCount - a.row.totalCount;
      return b.skippedCount - a.skippedCount;
    });
    const signals = scored.filter((s) => s.isSignal);
    const top = (signals.length > 0 ? signals : scored).slice(0, MAX_CHECKLIST_SIGNALS);
    return { rankedChecklist: scored, topChecklist: top };
  }, [discipline.checklistImpact]);

  // Auto-ranked psychology briefing: top 3 costliest leaks + top 2 winning mindsets (excluding lucky mistakes).
  const { topLeaks, topEdgeStates, topPsychCount } = useMemo(() => {
    const metricOf = (r: PsychRow) => (unit === "r" ? (r.totalR ?? 0) : r.netPnl);
    const leaks = psychRows
      .filter((r) => metricOf(r) < 0)
      .sort((a, b) => metricOf(a) - metricOf(b) || b.trades - a.trades)
      .slice(0, MAX_PSYCH_LEAKS);
    const edgeStates = psychRows
      .filter((r) => r.kind === "Feeling" && metricOf(r) > 0)
      .sort((a, b) => metricOf(b) - metricOf(a) || b.trades - a.trades)
      .slice(0, MAX_PSYCH_EDGES);
    return {
      topLeaks: leaks,
      topEdgeStates: edgeStates,
      topPsychCount: leaks.length + edgeStates.length,
    };
  }, [psychRows, unit]);

  const hasCheckedDays = discipline.keptDays + discipline.brokenDays > 0;

  return (
    <div className="space-y-5">
      {onSaveDisciplineRules && onToggleManualRule && (
        <DisciplineRulesTracker
          entries={entries}
          allEntries={allEntries ?? entries}
          challenges={challenges}
          startingEquity={startingEquity}
          currency={currency}
          unit={unit}
          plans={plans}
          dailyPlans={dailyPlans}
          dayLogs={dayLogs}
          rules={disciplineRules}
          onSaveRules={onSaveDisciplineRules}
          onToggleManualRule={onToggleManualRule}
        />
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      {/* Kept vs broken days curve */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
        className="panel flex flex-col overflow-hidden lg:col-span-8"
        aria-label="Kept days vs broken days"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 pt-5 sm:px-6">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
              Adherence
            </p>
            <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
              Kept days vs broken days
            </h2>
          </div>

          <div className="num flex flex-wrap items-center gap-3 text-[12.5px]">
            <span className="inline-flex items-center gap-1.5 text-profit">
              <span className="h-2 w-2 rounded-full bg-profit" />
              Kept{" "}
              {discipline.keptDays === 0
                ? "—"
                : unit === "r"
                  ? keptTotalR != null
                    ? fmtR(keptTotalR)
                    : "—"
                  : formatSignedMoney(discipline.keptTotalPnl, currency, { compact: true })}
            </span>
            <span className="inline-flex items-center gap-1.5 text-loss">
              <span className="h-2 w-2 rounded-full bg-loss" />
              Broken{" "}
              {discipline.brokenDays === 0
                ? "—"
                : unit === "r"
                  ? brokenTotalR != null
                    ? fmtR(brokenTotalR)
                    : "—"
                  : formatSignedMoney(discipline.brokenTotalPnl, currency, { compact: true })}
            </span>
          </div>
        </div>

        <div className="px-2 pb-3 pt-2 sm:px-4">
          <EquityCurve
            points={keptCurve}
            comparisonPoints={brokenCurve}
            currency={currency}
            unit={unit}
            tone={
              keptCurve.length < 2
                ? "neutral"
                : (keptCurve[keptCurve.length - 1]?.equity ?? 0) >= 0
                  ? "profit"
                  : "loss"
            }
            baselineLabel={unit === "r" ? "0.0R" : "$0"}
            emptyLabel="Log setup/risk adherence or checklists on at least two kept days."
            rangeKey={`disc:${unit}:${entries.length}:${keptCurve.length}:${brokenCurve.length}`}
          />
        </div>
      </motion.section>

      {/* Day averages + Logging completeness */}
      <motion.aside
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.04, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-4"
        aria-label="Day averages and logging completeness"
      >
        <div className="border-b border-line-soft px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Day averages
          </p>
        </div>

        <div className="grid grid-cols-2 gap-px border-b border-line-soft bg-line-soft">
          <div className="bg-surface px-4 py-4">
            <p className="text-[11px] text-faint">Kept day</p>
            <p
              className={cn(
                "num mt-1 text-[16px] font-medium",
                !hasCheckedDays || discipline.keptDays === 0
                  ? "text-faint"
                  : unit === "r"
                    ? keptAvgR != null && keptAvgR > 0
                      ? "text-profit"
                      : keptAvgR != null && keptAvgR < 0
                        ? "text-loss"
                        : "text-muted"
                    : discipline.keptAvgPnl > 0
                      ? "text-profit"
                      : discipline.keptAvgPnl < 0
                        ? "text-loss"
                        : "text-muted",
              )}
            >
              {discipline.keptDays === 0
                ? "—"
                : unit === "r"
                  ? keptAvgR != null
                    ? fmtR(keptAvgR)
                    : "—"
                  : discipline.keptAvgPnl === 0
                    ? formatMoney(0, currency)
                    : formatSignedMoney(discipline.keptAvgPnl, currency, { compact: true })}
            </p>
            <p className="num mt-0.5 text-[11px] text-faint">{discipline.keptDays} days</p>
          </div>

          <div className="bg-surface px-4 py-4">
            <p className="text-[11px] text-faint">Broken day</p>
            <p
              className={cn(
                "num mt-1 text-[16px] font-medium",
                !hasCheckedDays || discipline.brokenDays === 0
                  ? "text-faint"
                  : unit === "r"
                    ? brokenAvgR != null && brokenAvgR > 0
                      ? "text-profit"
                      : brokenAvgR != null && brokenAvgR < 0
                        ? "text-loss"
                        : "text-muted"
                    : discipline.brokenAvgPnl > 0
                      ? "text-profit"
                      : discipline.brokenAvgPnl < 0
                        ? "text-loss"
                        : "text-muted",
              )}
            >
              {discipline.brokenDays === 0
                ? "—"
                : unit === "r"
                  ? brokenAvgR != null
                    ? fmtR(brokenAvgR)
                    : "—"
                  : discipline.brokenAvgPnl === 0
                    ? formatMoney(0, currency)
                    : formatSignedMoney(discipline.brokenAvgPnl, currency, { compact: true })}
            </p>
            <p className="num mt-0.5 text-[11px] text-faint">{discipline.brokenDays} days</p>
          </div>
        </div>

        <div className="space-y-3.5 px-5 py-4">
          <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
            Logging completeness
          </p>
          {(
            [
              { label: "R-multiples", pct: discipline.rrTrackedPct },
              { label: "Notes", pct: discipline.notesLoggedPct },
              { label: "Checklist", pct: discipline.checklistTickedPct },
            ] as const
          ).map((item) => {
            const pctVal = Math.round(item.pct * 100);
            return (
              <div key={item.label} className="space-y-1">
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-muted">{item.label}</span>
                  <span className="num font-medium text-ink">{pctVal}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-line-soft">
                  <div
                    className="h-full rounded-full bg-gold-strong transition-[width] duration-300"
                    style={{ width: `${pctVal}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </motion.aside>

      {/* Checklist: top live signals only */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-6"
        aria-label="Checklist impact"
      >
        <div>
          <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                Pre-trade
              </p>
              <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                Key checklist signals
              </h2>
            </div>
            <span className="text-[11.5px] text-faint">Live impact</span>
          </div>

          {rankedChecklist.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-faint">
              No pre-trade checklist items recorded yet.
            </div>
          ) : (
            <div className="divide-y divide-line-soft">
              {(showAllChecklist ? rankedChecklist : topChecklist).map(({ row, skippedCount, hasContrast }) => {
                const followWinPct = Math.round(row.winWhenFollowed * 100);
                const skipWinPct = Math.round(row.winWhenSkipped * 100);
                const badgeText = hasContrast
                  ? row.diffPct > 0
                    ? `+${row.diffPct}%`
                    : `${row.diffPct}%`
                  : row.followedCount === 0
                    ? `Skipped ×${skippedCount}`
                    : `${followWinPct}% win`;
                const badgeTone = hasContrast
                  ? row.diffPct > 0
                    ? "bg-profit/12 text-profit"
                    : row.diffPct < 0
                      ? "bg-loss/12 text-loss"
                      : "bg-well text-muted"
                  : row.followedCount === 0
                    ? "bg-loss/12 text-loss"
                    : followWinPct >= 50
                      ? "bg-profit/12 text-profit"
                      : "bg-well text-muted";
                return (
                  <div
                    key={row.label}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{row.label}</p>
                      <p className="num mt-0.5 text-[11.5px] text-faint">
                        {hasContrast
                          ? `${row.followedCount}/${row.totalCount} followed · ${followWinPct}% vs ${skipWinPct}%`
                          : row.followedCount === 0
                            ? `Skipped ${skippedCount} of ${row.totalCount} ${row.totalCount === 1 ? "trade" : "trades"}`
                            : `Followed ${row.followedCount}/${row.totalCount} · ${followWinPct}% win`}
                      </p>
                    </div>
                    <span
                      className={cn(
                        "num shrink-0 rounded-full px-2.5 py-0.5 text-[12px] font-medium",
                        badgeTone,
                      )}
                    >
                      {badgeText}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {rankedChecklist.length > topChecklist.length && (
          <div className="flex items-center justify-between border-t border-line-soft px-5 py-2.5 text-[11.5px] text-faint">
            <span>
              {showAllChecklist
                ? `Showing all ${rankedChecklist.length} checks`
                : `Top ${topChecklist.length} of ${rankedChecklist.length} · auto-ranked`}
            </span>
            <button
              type="button"
              onClick={() => setShowAllChecklist((v) => !v)}
              className="font-medium text-muted transition-colors hover:text-ink"
            >
              {showAllChecklist ? "Show key only" : `Show all (${rankedChecklist.length})`}
            </button>
          </div>
        )}
      </motion.section>

      {/* Psychology: costliest leaks & best mindset only */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.1, ease: IOS_EASE }}
        className="panel flex flex-col justify-between overflow-hidden lg:col-span-6"
        aria-label="Feelings and mistakes"
      >
        <div>
          <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                Psychology
              </p>
              <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                Leaks &amp; edge states
              </h2>
            </div>
            <span className="text-[11.5px] text-faint">Net impact</span>
          </div>

          {psychRows.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13px] text-faint">
              No feelings or mistakes logged in trade reviews yet.
            </div>
          ) : showAllPsych || topPsychCount === 0 ? (
            <div className="divide-y divide-line-soft">
              {psychRows.map((row) => {
                const isUnavailableR = unit === "r" && row.totalR === null;
                const val = unit === "r" ? row.totalR : row.netPnl;
                return (
                  <div
                    key={row.key}
                    className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-ink">{row.label}</p>
                      <p className="num mt-0.5 text-[11.5px] text-faint">
                        {row.kind} · {row.trades} {row.trades === 1 ? "trade" : "trades"} ·{" "}
                        {Math.round(row.winRate * 100)}% win
                      </p>
                    </div>
                    <span
                      className={cn(
                        "num shrink-0 text-[13.5px] font-medium",
                        isUnavailableR
                          ? "text-faint"
                          : val != null && val > 0
                            ? "text-profit"
                            : val != null && val < 0
                              ? "text-loss"
                              : "text-muted",
                      )}
                    >
                      {isUnavailableR
                        ? "—"
                        : unit === "r"
                          ? fmtR(val ?? 0)
                          : row.netPnl === 0
                            ? formatMoney(0, currency)
                            : formatSignedMoney(row.netPnl, currency, { compact: true })}
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div>
              {topLeaks.length > 0 && (
                <div>
                  <p className="border-b border-line-soft bg-well/40 px-5 py-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-faint">
                    Costliest leaks
                  </p>
                  <div className="divide-y divide-line-soft">
                    {topLeaks.map((row) => {
                      const isUnavailableR = unit === "r" && row.totalR === null;
                      const val = unit === "r" ? row.totalR : row.netPnl;
                      return (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{row.label}</p>
                            <p className="num mt-0.5 text-[11.5px] text-faint">
                              {row.kind} · {row.trades} {row.trades === 1 ? "trade" : "trades"} ·{" "}
                              {Math.round(row.winRate * 100)}% win
                            </p>
                          </div>
                          <span className="num shrink-0 text-[13.5px] font-medium text-loss">
                            {isUnavailableR
                              ? "—"
                              : unit === "r"
                                ? fmtR(val ?? 0)
                                : formatSignedMoney(row.netPnl, currency, { compact: true })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {topEdgeStates.length > 0 && (
                <div className={topLeaks.length > 0 ? "border-t border-line-soft" : undefined}>
                  <p className="border-b border-line-soft bg-well/40 px-5 py-1.5 text-[10.5px] font-medium uppercase tracking-[0.1em] text-faint">
                    Best mindset
                  </p>
                  <div className="divide-y divide-line-soft">
                    {topEdgeStates.map((row) => {
                      const isUnavailableR = unit === "r" && row.totalR === null;
                      const val = unit === "r" ? row.totalR : row.netPnl;
                      return (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-3 px-5 py-3.5 text-[13px]"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-ink">{row.label}</p>
                            <p className="num mt-0.5 text-[11.5px] text-faint">
                              {row.trades} {row.trades === 1 ? "trade" : "trades"} ·{" "}
                              {Math.round(row.winRate * 100)}% win
                            </p>
                          </div>
                          <span className="num shrink-0 text-[13.5px] font-medium text-profit">
                            {isUnavailableR
                              ? "—"
                              : unit === "r"
                                ? fmtR(val ?? 0)
                                : formatSignedMoney(row.netPnl, currency, { compact: true })}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {topPsychCount > 0 && psychRows.length > topPsychCount && (
          <div className="flex items-center justify-between border-t border-line-soft px-5 py-2.5 text-[11.5px] text-faint">
            <span>
              {showAllPsych
                ? `Showing all ${psychRows.length} tags`
                : `Top ${topPsychCount} of ${psychRows.length} · auto-ranked`}
            </span>
            <button
              type="button"
              onClick={() => setShowAllPsych((v) => !v)}
              className="font-medium text-muted transition-colors hover:text-ink"
            >
              {showAllPsych ? "Show key only" : `Show all (${psychRows.length})`}
            </button>
          </div>
        )}
      </motion.section>
      </div>
    </div>
  );
}
