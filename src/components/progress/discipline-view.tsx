"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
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
import { DisciplineRulesTracker } from "@/components/progress/discipline-rules-tracker";
import {
  Flame,
  InsightIconCircle,
  InsightSectionCard,
  InsightSectionHeader,
  Sparkles,
  Target,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;
const MAX_PREVIEW_ROWS = 3;
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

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

interface SignalItem {
  id: string;
  source: "checklist" | "feeling" | "mistake";
  label: string;
  valueText: string;
  isMoney: boolean;
  tone: "profit" | "loss";
  detail: string;
}

interface MonthDisciplineTile {
  monthIndex: number;
  label: string;
  keptDays: number;
  brokenDays: number;
  keptTotal: number;
  brokenTotal: number;
  keptAvg: number | null;
  brokenAvg: number | null;
  deltaAvg: number | null;
  allKept: boolean;
  days: { date: string; status: "kept" | "broken" }[];
}

/* ------------------------------------------------------------------ */
/*  Insights-Matched Signal Icons (non-money tones: gold/violet/blue/teal) */
/* ------------------------------------------------------------------ */

function IconCheck({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8.8 12.2 2.2 2.2 4.3-4.6" />
    </svg>
  );
}

function IconAlert({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.3 4.3 2.9 17.2A2 2 0 0 0 4.6 20h14.8a2 2 0 0 0 1.7-2.8L13.7 4.3a2 2 0 0 0-3.4 0Z" />
    </svg>
  );
}

function IconMind({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M9 14.5s1.2-1.5 3-1.5 3 1.5 3 1.5" />
      <path d="M9.5 9.5h.01M14.5 9.5h.01" />
    </svg>
  );
}

function signalIconAndTone(item: SignalItem): { icon: ReactNode; tone: InsightTone } {
  if (item.source === "checklist") {
    return { icon: <IconCheck className="h-3.5 w-3.5" />, tone: "violet" };
  }
  if (item.tone === "profit") {
    return { icon: <Sparkles className="h-3.5 w-3.5" />, tone: "teal" };
  }
  if (item.source === "mistake") {
    return { icon: <IconAlert className="h-3.5 w-3.5" />, tone: "gold" };
  }
  return { icon: <IconMind className="h-3.5 w-3.5" />, tone: "blue" };
}

/* ------------------------------------------------------------------ */
/*  Main View: Mindset > Discipline                                    */
/* ------------------------------------------------------------------ */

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
  const [showAllWorks, setShowAllWorks] = useState(false);
  const [showAllHurts, setShowAllHurts] = useState(false);
  const [touchOpenId, setTouchOpenId] = useState<string | null>(null);

  const defaultYear = useMemo(() => {
    let latest = 0;
    for (const e of entries) {
      const y = Number(e.date?.slice(0, 4));
      if (Number.isInteger(y) && y > latest) latest = y;
    }
    return latest > 2000 ? latest : new Date().getFullYear();
  }, [entries]);

  const [selectedYear, setSelectedYear] = useState<number>(defaultYear);

  // Keep touch-opened rows/month tiles closing on outside tap or Escape
  useEffect(() => {
    if (!touchOpenId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-disc-view-reveal]")?.getAttribute("data-disc-view-reveal") === touchOpenId) {
        return;
      }
      setTouchOpenId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTouchOpenId(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [touchOpenId]);

  const handleTouchToggle = (id: string) => {
    if (typeof window !== "undefined" && window.matchMedia("(hover: none)").matches) {
      setTouchOpenId((cur) => (cur === id ? null : id));
    }
  };

  const discipline = useMemo(() => computeDisciplineStats(entries), [entries]);

  // Build 12-month Kept vs Broken tiles for `selectedYear`
  const { monthTiles, yearKeptDays, yearBrokenDays, yearKeptTotal, yearBrokenTotal, hasAnyEvaluatedDays } =
    useMemo(() => {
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

      const yearPrefix = `${selectedYear}-`;
      const buckets: {
        keptCount: number;
        brokenCount: number;
        keptSum: number;
        brokenSum: number;
        keptValCount: number;
        brokenValCount: number;
        days: { date: string; status: "kept" | "broken" }[];
      }[] = Array.from({ length: 12 }, () => ({
        keptCount: 0,
        brokenCount: 0,
        keptSum: 0,
        brokenSum: 0,
        keptValCount: 0,
        brokenValCount: 0,
        days: [],
      }));

      let totalCheckedAcrossAllYears = 0;
      let yKeptDays = 0;
      let yBrokenDays = 0;
      let yKeptSum = 0;
      let yBrokenSum = 0;

      const dates = [...byDay.keys()].sort((a, b) => a.localeCompare(b));
      for (const date of dates) {
        const d = byDay.get(date)!;
        if (!d.hasCheck) continue;
        totalCheckedAcrossAllYears += 1;
        if (!date.startsWith(yearPrefix)) continue;

        const mIdx = Number(date.slice(5, 7)) - 1;
        if (mIdx < 0 || mIdx > 11) continue;
        const b = buckets[mIdx]!;

        const val = unit === "r" ? (d.hasR ? d.rSum : null) : d.pnl;
        if (d.broke) {
          b.brokenCount += 1;
          yBrokenDays += 1;
          if (val !== null) {
            b.brokenSum += val;
            b.brokenValCount += 1;
            yBrokenSum += val;
          }
          b.days.push({ date, status: "broken" });
        } else {
          b.keptCount += 1;
          yKeptDays += 1;
          if (val !== null) {
            b.keptSum += val;
            b.keptValCount += 1;
            yKeptSum += val;
          }
          b.days.push({ date, status: "kept" });
        }
      }

      const tiles: MonthDisciplineTile[] = buckets.map((b, idx) => {
        const keptAvg = b.keptValCount > 0 ? b.keptSum / b.keptValCount : null;
        const brokenAvg = b.brokenValCount > 0 ? b.brokenSum / b.brokenValCount : null;
        const deltaAvg = keptAvg !== null && brokenAvg !== null ? keptAvg - brokenAvg : null;
        return {
          monthIndex: idx,
          label: SHORT_MONTHS[idx]!,
          keptDays: b.keptCount,
          brokenDays: b.brokenCount,
          keptTotal: b.keptSum,
          brokenTotal: b.brokenSum,
          keptAvg,
          brokenAvg,
          deltaAvg,
          allKept: b.keptCount > 0 && b.brokenCount === 0,
          days: b.days,
        };
      });

      return {
        monthTiles: tiles,
        yearKeptDays: yKeptDays,
        yearBrokenDays: yBrokenDays,
        yearKeptTotal: yKeptSum,
        yearBrokenTotal: yBrokenSum,
        hasAnyEvaluatedDays: totalCheckedAcrossAllYears > 0,
      };
    }, [entries, selectedYear, unit]);

  const psychRows = useMemo<PsychRow[]>(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        kind: "Feeling" | "Mistake";
        trades: number;
        wins: number;
        losses: number;
        netPnl: number;
        rSum: number;
        rCount: number;
      }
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

  // Merge comparable checklist items + mindsets/feelings/mistakes into What works | What hurts
  const { worksItems, hurtsItems } = useMemo(() => {
    const fmtPsychVal = (r: PsychRow) => {
      if (unit === "r") return r.totalR != null ? fmtR(r.totalR) : "—";
      if (r.netPnl === 0) return formatMoney(0, currency);
      return formatSignedMoney(r.netPnl, currency, { compact: Math.abs(r.netPnl) >= 1000 });
    };

    const metricOf = (r: PsychRow) => (unit === "r" ? (r.totalR ?? 0) : r.netPnl);

    // Checklist items followed every time (or skipped every time, or with no decided trades in either group) can't be compared -> leave out
    const comparableChecklist = discipline.checklistImpact.filter(
      (row): row is typeof row & { winWhenFollowed: number; winWhenSkipped: number; diffPct: number } =>
        row.followedCount > 0 &&
        row.skippedCount > 0 &&
        row.winWhenFollowed !== null &&
        row.winWhenSkipped !== null &&
        row.diffPct !== null &&
        row.diffPct !== 0,
    );

    const positiveChecklist: SignalItem[] = comparableChecklist
      .filter((r) => r.diffPct > 0)
      .sort((a, b) => b.diffPct - a.diffPct || b.totalCount - a.totalCount)
      .map((r) => ({
        id: `chk:${r.label}`,
        source: "checklist",
        label: r.label,
        valueText: `+${r.diffPct}% win`,
        isMoney: false,
        tone: "profit",
        detail: `${r.followedCount}/${r.totalCount} · ${Math.round(r.winWhenFollowed * 100)}% vs ${Math.round(r.winWhenSkipped * 100)}%`,
      }));

    const negativeChecklist: SignalItem[] = comparableChecklist
      .filter((r) => r.diffPct < 0)
      .sort((a, b) => a.diffPct - b.diffPct || b.totalCount - a.totalCount)
      .map((r) => ({
        id: `chk:${r.label}`,
        source: "checklist",
        label: r.label,
        valueText: `${r.diffPct}% win`,
        isMoney: false,
        tone: "loss",
        detail: `${r.followedCount}/${r.totalCount} · ${Math.round(r.winWhenFollowed * 100)}% vs ${Math.round(r.winWhenSkipped * 100)}%`,
      }));

    const positiveMindsets: SignalItem[] = psychRows
      .filter((r) => r.kind === "Feeling" && metricOf(r) > 0)
      .sort((a, b) => metricOf(b) - metricOf(a) || b.trades - a.trades)
      .map((r) => ({
        id: `psy:${r.key}`,
        source: r.kind === "Mistake" ? "mistake" : "feeling",
        label: r.label,
        valueText: fmtPsychVal(r),
        isMoney: true,
        tone: "profit",
        detail: `${r.trades}t · ${Math.round(r.winRate * 100)}% win`,
      }));

    const negativePsych: SignalItem[] = psychRows
      .filter((r) => metricOf(r) < 0)
      .sort((a, b) => metricOf(a) - metricOf(b) || b.trades - a.trades)
      .map((r) => ({
        id: `psy:${r.key}`,
        source: r.kind === "Mistake" ? "mistake" : "feeling",
        label: r.label,
        valueText: fmtPsychVal(r),
        isMoney: true,
        tone: "loss",
        detail: `${r.trades}t · ${Math.round(r.winRate * 100)}% win`,
      }));

    const mergedWorks: SignalItem[] = [];
    const maxW = Math.max(positiveMindsets.length, positiveChecklist.length);
    for (let i = 0; i < maxW; i++) {
      if (positiveMindsets[i]) mergedWorks.push(positiveMindsets[i]!);
      if (positiveChecklist[i]) mergedWorks.push(positiveChecklist[i]!);
    }

    const mergedHurts: SignalItem[] = [...negativePsych, ...negativeChecklist];

    return { worksItems: mergedWorks, hurtsItems: mergedHurts };
  }, [discipline.checklistImpact, psychRows, unit, currency]);

  const visibleWorks = showAllWorks ? worksItems : worksItems.slice(0, MAX_PREVIEW_ROWS);
  const visibleHurts = showAllHurts ? hurtsItems : hurtsItems.slice(0, MAX_PREVIEW_ROWS);

  const formatMetric = (val: number | null, compactAt = 1000) => {
    if (val === null) return "—";
    if (unit === "r") return fmtR(val);
    if (val === 0) return formatMoney(0, currency);
    return formatSignedMoney(val, currency, { compact: Math.abs(val) >= compactAt });
  };

  const moneyTone = (val: number | null) => {
    if (val === null) return "text-faint";
    if (val > 0) return "text-profit";
    if (val < 0) return "text-loss";
    return "text-muted";
  };

  return (
    <div className="space-y-5">
      {/* 1. HERO + FULL-YEAR GOLD CALENDAR HEATMAP + HOVER-REVEAL RULE TILES + ALWAYS FOLLOWED */}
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
          selectedYear={selectedYear}
          onSelectYear={setSelectedYear}
          onSaveRules={onSaveDisciplineRules}
          onToggleManualRule={onToggleManualRule}
        />
      )}

      {/* 2. WHAT WORKS | WHAT HURTS (Same-line hover detail slide-in, fixed row height) */}
      <div className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-2">
        <RankedSignalCard
          title="What works"
          icon={<Sparkles className="h-3.5 w-3.5" />}
          iconTone="gold"
          emptyText="No positive checklist signals or mindsets yet."
          items={visibleWorks}
          totalCount={worksItems.length}
          showAll={showAllWorks}
          onToggleShowAll={() => setShowAllWorks((v) => !v)}
          touchOpenId={touchOpenId}
          onTouchToggle={handleTouchToggle}
          delay={0.14}
          reduce={Boolean(reduce)}
        />

        <RankedSignalCard
          title="What hurts"
          icon={<Flame className="h-3.5 w-3.5" />}
          iconTone="violet"
          emptyText="No negative feelings or mistakes logged yet."
          items={visibleHurts}
          totalCount={hurtsItems.length}
          showAll={showAllHurts}
          onToggleShowAll={() => setShowAllHurts((v) => !v)}
          touchOpenId={touchOpenId}
          onTouchToggle={handleTouchToggle}
          delay={0.18}
          reduce={Boolean(reduce)}
        />
      </div>

      {/* 3. KEPT DAYS VS BROKEN DAYS: 12 Month Tiles (6 x 2) */}
      {hasAnyEvaluatedDays && (
        <motion.div
          initial={reduce ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, delay: reduce ? 0 : 0.2, ease: IOS_EASE }}
        >
          <InsightSectionCard>
            <InsightSectionHeader
              icon={<Target className="h-3.5 w-3.5" />}
              iconTone="gold"
              title="Kept days vs broken days"
              right={
                <div className="num flex flex-wrap items-center justify-end gap-3 text-[12px] font-semibold">
                  <span className="text-faint">{selectedYear}</span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-gold-strong" />
                    <span className="text-muted">Kept</span>
                    <span className={moneyTone(yearKeptDays > 0 ? yearKeptTotal : null)}>
                      {yearKeptDays > 0 ? formatMetric(yearKeptTotal, 1000) : "—"}
                    </span>
                    {yearKeptDays > 0 && (
                      <span className="font-normal text-faint">({yearKeptDays}d)</span>
                    )}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-gold/30" />
                    <span className="text-muted">Broken</span>
                    <span className={moneyTone(yearBrokenDays > 0 ? yearBrokenTotal : null)}>
                      {yearBrokenDays > 0 ? formatMetric(yearBrokenTotal, 1000) : "—"}
                    </span>
                    {yearBrokenDays > 0 && (
                      <span className="font-normal text-faint">({yearBrokenDays}d)</span>
                    )}
                  </span>
                </div>
              }
            />

            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {monthTiles.map((m, idx) => {
                const hasData = m.keptDays + m.brokenDays > 0;
                const tileId = `month:${selectedYear}-${m.monthIndex}`;
                const isTouchOpen = touchOpenId === tileId;

                if (!hasData) {
                  return (
                    <div
                      key={m.label}
                      className="flex flex-col justify-between rounded-[18px] border border-line-soft bg-[var(--inset-bg)] p-3.5 opacity-55"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="disc-caps text-[10.5px] font-medium text-faint">
                            {m.label}
                          </span>
                        </div>
                        <p className="mt-2 text-[19px] font-semibold tracking-tight text-faint tabular-nums">
                          —
                        </p>
                      </div>

                      {/* Fixed-height spacer matching active tiles */}
                      <div className="mt-2.5 space-y-0.5 text-[11px] leading-[1.4] opacity-0 select-none" aria-hidden="true">
                        <p>Kept —</p>
                        <p>Broken —</p>
                      </div>

                      <div className="mt-2.5 flex items-center gap-[3px]" aria-hidden="true">
                        {Array.from({ length: 6 }).map((_, i) => (
                          <span
                            key={i}
                            className="h-[6px] w-[6px] rounded-[2px] border border-line-soft bg-transparent"
                          />
                        ))}
                      </div>
                    </div>
                  );
                }

                const headlineVal = m.allKept
                  ? "All kept"
                  : m.deltaAvg !== null
                    ? formatMetric(m.deltaAvg, 1000)
                    : formatMetric(m.brokenAvg, 1000);

                const headlineClass = m.allKept
                  ? "text-gold"
                  : m.deltaAvg !== null
                    ? moneyTone(m.deltaAvg)
                    : moneyTone(m.brokenAvg);

                return (
                  <motion.div
                    key={m.label}
                    tabIndex={0}
                    role="group"
                    aria-label={`${m.label} ${selectedYear}: ${headlineVal}, Kept ${m.keptDays} days, Broken ${m.brokenDays} days`}
                    data-disc-view-reveal={tileId}
                    data-open={isTouchOpen ? "true" : undefined}
                    onClick={() => handleTouchToggle(tileId)}
                    initial={reduce ? false : { opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: 0.24,
                      delay: reduce ? 0 : 0.03 * idx,
                      ease: IOS_EASE,
                    }}
                    className="disc-reveal flex cursor-default flex-col justify-between rounded-[18px] border border-line bg-[var(--card-bg)] p-3.5 text-left shadow-[var(--shadow-rest)] backdrop-blur-xl outline-none"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="disc-caps text-[10.5px] font-medium text-faint">
                          {m.label}
                        </span>
                        <span className="num text-[10px] font-medium text-faint">
                          {m.keptDays + m.brokenDays}d
                        </span>
                      </div>

                      <p
                        className={cn(
                          "mt-2 text-[19px] font-semibold tracking-tight tabular-nums",
                          headlineClass,
                        )}
                      >
                        {headlineVal}
                      </p>
                    </div>

                    {/* Fixed-height hover reveal: Kept & Broken totals with day counts */}
                    <div className="disc-reveal-body num mt-2.5 space-y-0.5 text-[11px] leading-[1.4] text-muted">
                      <p className="truncate">
                        Kept{" "}
                        <strong className={cn("font-semibold", moneyTone(m.keptDays > 0 ? m.keptTotal : null))}>
                          {m.keptDays > 0 ? formatMetric(m.keptTotal, 1000) : "—"}
                        </strong>
                        <span className="text-faint"> · {m.keptDays}d</span>
                      </p>
                      <p className="truncate">
                        Broken{" "}
                        <strong className={cn("font-semibold", moneyTone(m.brokenDays > 0 ? m.brokenTotal : null))}>
                          {m.brokenDays > 0 ? formatMetric(m.brokenTotal, 1000) : "—"}
                        </strong>
                        <span className="text-faint"> · {m.brokenDays}d</span>
                      </p>
                    </div>

                    {/* Tiny single row of gold boxes for that month */}
                    <div
                      className="mt-2.5 flex items-center gap-[2px]"
                      aria-label={`${m.label} daily adherence`}
                    >
                      {m.days.map((d) => (
                        <span
                          key={d.date}
                          className={cn(
                            "h-[6px] flex-1 max-w-[7px] rounded-[1.5px]",
                            d.status === "kept"
                              ? "border border-gold-strong bg-gold-strong"
                              : "border border-gold/30 bg-gold/[0.22]",
                          )}
                        />
                      ))}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          </InsightSectionCard>
        </motion.div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Insights #2/#3 Firm-Card Styled Ranked List ("What works / hurts") */
/*  Same-line hover/focus/tap detail reveal, zero height change        */
/* ------------------------------------------------------------------ */

function RankedSignalCard({
  title,
  icon,
  iconTone,
  emptyText,
  items,
  totalCount,
  showAll,
  onToggleShowAll,
  touchOpenId,
  onTouchToggle,
  delay,
  reduce,
}: {
  title: string;
  icon: ReactNode;
  iconTone: InsightTone;
  emptyText: string;
  items: SignalItem[];
  totalCount: number;
  showAll: boolean;
  onToggleShowAll: () => void;
  touchOpenId: string | null;
  onTouchToggle: (id: string) => void;
  delay: number;
  reduce: boolean;
}) {
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, delay: reduce ? 0 : delay, ease: IOS_EASE }}
      className="flex"
    >
      <InsightSectionCard className="flex w-full flex-col">
        <InsightSectionHeader
          icon={icon}
          iconTone={iconTone}
          title={title}
          right={
            totalCount > MAX_PREVIEW_ROWS ? (
              <button
                type="button"
                onClick={onToggleShowAll}
                className="text-[12px] font-medium text-gold transition-opacity hover:opacity-80"
              >
                {showAll ? "Top 3" : `Show all (${totalCount})`}
              </button>
            ) : undefined
          }
        />

        {items.length === 0 ? (
          <p className="px-2 py-8 text-[13px] text-faint">{emptyText}</p>
        ) : (
          <div className="space-y-2">
            {items.map((item, idx) => {
              const rowId = `sig:${item.id}`;
              const isTouchOpen = touchOpenId === rowId;
              const { icon: rowIcon, tone: rowTone } = signalIconAndTone(item);
              const chipClass = item.isMoney
                ? item.tone === "profit"
                  ? "border-line bg-[var(--card-bg)] text-profit"
                  : "border-line bg-[var(--card-bg)] text-loss"
                : "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber)] dark:border-gold/25 dark:bg-gold/[0.09] dark:text-gold";

              return (
                <motion.div
                  key={item.id}
                  tabIndex={0}
                  role="group"
                  aria-label={`${item.label}: ${item.valueText} (${item.detail})`}
                  data-disc-view-reveal={rowId}
                  data-open={isTouchOpen ? "true" : undefined}
                  onClick={() => onTouchToggle(rowId)}
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.22,
                    delay: reduce ? 0 : delay + 0.04 * idx,
                    ease: IOS_EASE,
                  }}
                  className="disc-reveal flex w-full cursor-default items-center justify-between gap-2.5 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 text-left outline-none"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="w-5 shrink-0 text-[11px] font-semibold text-faint tabular-nums">
                      #{idx + 1}
                    </span>
                    <InsightIconCircle tone={rowTone} size="sm">
                      {rowIcon}
                    </InsightIconCircle>
                    <span className="truncate text-[13.5px] font-semibold text-ink">
                      {item.label}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="disc-inline-reveal">
                      <span className="num pr-0.5 text-[11.5px] font-medium text-muted">
                        {item.detail}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "num shrink-0 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold",
                        chipClass,
                      )}
                    >
                      {item.valueText}
                    </span>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </InsightSectionCard>
    </motion.div>
  );
}
