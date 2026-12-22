import type { DailyNoteConfig, DailyNoteRecord, DailyNoteVerdict } from "./daily-note";
import type { JournalEntry } from "./types";

/* ------------------------------------------------------------------ */
/*  Daily Note Insights Engine                                         */
/*                                                                      */
/*  Pure, deterministic analytics derived strictly from real journal   */
/*  records. Enforces:                                                  */
/*   - Always reports sample size (n)                                  */
/*   - Under 10 logged days -> "Not enough data"                       */
/*   - Observational phrasing: "linked with", never "caused by"        */
/* ------------------------------------------------------------------ */

export const MIN_INSIGHT_DAYS = 10;

export interface RuleImpactRow {
  ruleId: string;
  label: string;
  keptDays: number;
  brokenDays: number;
  keptAvgR: number | null;
  brokenAvgR: number | null;
  keptAvgPnl: number | null;
  brokenAvgPnl: number | null;
}

export interface MistakeCostRow {
  label: string;
  count: number;
  linkedTrades: number;
  totalPnl: number | null;
  totalR: number | null;
}

export interface EmotionIntensityBucket {
  band: "low" | "mid" | "high";
  label: string;
  range: string;
  days: number;
  avgPnl: number | null;
  avgR: number | null;
  winRate: number | null;
}

export interface BiasExecutionRow {
  verdict: DailyNoteVerdict;
  label: string;
  days: number;
  avgPnl: number | null;
  avgR: number | null;
  winRate: number | null;
  rulesKeptPct: number | null;
}

export interface WeeklySummary {
  weekStart: string;
  weekEnd: string;
  loggedDays: number;
  tradedDays: number;
  netPnl: number;
  bestHabit: { label: string; kept: number; total: number } | null;
  biggestLeak: { label: string; count: number; totalPnl: number | null } | null;
  oneFocus: { text: string; fromDate: string } | null;
}

export interface DailyNoteInsights {
  loggedDays: number;
  hasEnoughData: boolean;
  ruleImpact: RuleImpactRow[];
  mistakeCosts: MistakeCostRow[];
  emotionIntensity: EmotionIntensityBucket[];
  biasExecution: BiasExecutionRow[];
  weekly: WeeklySummary;
}

function entryR(e: JournalEntry): number | null {
  if (typeof e.rr === "number" && Number.isFinite(e.rr)) return e.rr;
  if (typeof e.rMultiple === "number" && Number.isFinite(e.rMultiple)) return e.rMultiple;
  return null;
}

function dayMetricsMap(entries: JournalEntry[]): Map<string, { pnl: number; rSum: number; rCount: number; trades: number }> {
  const map = new Map<string, { pnl: number; rSum: number; rCount: number; trades: number }>();
  for (const e of entries) {
    const cur = map.get(e.date) ?? { pnl: 0, rSum: 0, rCount: 0, trades: 0 };
    cur.pnl += e.pnl;
    cur.trades += 1;
    const r = entryR(e);
    if (r !== null) {
      cur.rSum += r;
      cur.rCount += 1;
    }
    map.set(e.date, cur);
  }
  return map;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function isSubstantiveNote(note: DailyNoteRecord): boolean {
  return Boolean(
    note.readiness != null ||
      note.sleep != null ||
      note.focus != null ||
      note.planVerdict != null ||
      Object.keys(note.ruleChecks ?? {}).length > 0 ||
      note.mindBefore != null ||
      note.mindAfter != null ||
      (note.mistakes?.length ?? 0) > 0 ||
      (note.missedSetups?.length ?? 0) > 0 ||
      note.tomorrowIf?.trim() ||
      note.tomorrowThen?.trim(),
  );
}

export function computeDailyNoteInsights(
  dailyNotes: Record<string, DailyNoteRecord>,
  entries: JournalEntry[],
  config: DailyNoteConfig,
  weekDates: string[],
): DailyNoteInsights {
  const notes = Object.values(dailyNotes).filter(isSubstantiveNote);
  const loggedDays = notes.length;
  const hasEnoughData = loggedDays >= MIN_INSIGHT_DAYS;

  const byDate = dayMetricsMap(entries);
  const entryById = new Map(entries.map((e) => [e.id, e]));

  // 1. Rule-kept vs rule-broken average R (and P&L fallback)
  const ruleImpact: RuleImpactRow[] = config.rules.map((rule) => {
    let keptDays = 0;
    let brokenDays = 0;
    let keptRSum = 0;
    let keptRCount = 0;
    let brokenRSum = 0;
    let brokenRCount = 0;
    let keptPnlSum = 0;
    let keptPnlDays = 0;
    let brokenPnlSum = 0;
    let brokenPnlDays = 0;

    for (const note of notes) {
      const checked = note.ruleChecks?.[rule.id];
      if (checked === undefined) continue;
      const day = byDate.get(note.date);
      if (checked) {
        keptDays++;
        if (day) {
          keptPnlSum += day.pnl;
          keptPnlDays++;
          if (day.rCount > 0) {
            keptRSum += day.rSum;
            keptRCount++;
          }
        }
      } else {
        brokenDays++;
        if (day) {
          brokenPnlSum += day.pnl;
          brokenPnlDays++;
          if (day.rCount > 0) {
            brokenRSum += day.rSum;
            brokenRCount++;
          }
        }
      }
    }

    return {
      ruleId: rule.id,
      label: rule.label,
      keptDays,
      brokenDays,
      keptAvgR: keptRCount > 0 ? round2(keptRSum / keptRCount) : null,
      brokenAvgR: brokenRCount > 0 ? round2(brokenRSum / brokenRCount) : null,
      keptAvgPnl: keptPnlDays > 0 ? round2(keptPnlSum / keptPnlDays) : null,
      brokenAvgPnl: brokenPnlDays > 0 ? round2(brokenPnlSum / brokenPnlDays) : null,
    };
  });

  // 2. Mistake frequency and cost (from linked trades)
  const mistakeAgg = new Map<string, { count: number; linkedTrades: number; pnlSum: number; rSum: number; rCount: number }>();
  for (const note of notes) {
    for (const m of note.mistakes ?? []) {
      const label = m.label.trim();
      if (!label) continue;
      const cur = mistakeAgg.get(label) ?? { count: 0, linkedTrades: 0, pnlSum: 0, rSum: 0, rCount: 0 };
      cur.count += 1;
      if (m.tradeId) {
        const trade = entryById.get(m.tradeId);
        if (trade) {
          cur.linkedTrades += 1;
          cur.pnlSum += trade.pnl;
          const r = entryR(trade);
          if (r !== null) {
            cur.rSum += r;
            cur.rCount += 1;
          }
        }
      }
      mistakeAgg.set(label, cur);
    }
  }
  const mistakeCosts: MistakeCostRow[] = [...mistakeAgg.entries()]
    .map(([label, v]) => ({
      label,
      count: v.count,
      linkedTrades: v.linkedTrades,
      totalPnl: v.linkedTrades > 0 ? round2(v.pnlSum) : null,
      totalR: v.rCount > 0 ? round2(v.rSum) : null,
    }))
    .sort((a, b) => {
      // Sort by most costly (lowest P&L) first, then highest count
      if (a.totalPnl !== null && b.totalPnl !== null && a.totalPnl !== b.totalPnl) {
        return a.totalPnl - b.totalPnl;
      }
      return b.count - a.count;
    });

  // 3. Emotion intensity vs result (Lo, Repin & Steenbarger 2005: low 1-2, mid 3, high 4-5)
  const bands: Array<{ band: "low" | "mid" | "high"; label: string; range: string; match: (i: number) => boolean }> = [
    { band: "low", label: "Calm", range: "1–2", match: (i) => i <= 2 },
    { band: "mid", label: "Alert", range: "3", match: (i) => i === 3 },
    { band: "high", label: "Charged", range: "4–5", match: (i) => i >= 4 },
  ];

  const emotionIntensity: EmotionIntensityBucket[] = bands.map((b) => {
    let days = 0;
    let pnlSum = 0;
    let pnlDays = 0;
    let wins = 0;
    let decided = 0;
    let rSum = 0;
    let rDays = 0;

    for (const note of notes) {
      // Use peak intensity recorded for the day (mindBefore, mindAfter, or readiness)
      const candidates = [note.mindBefore?.intensity, note.mindAfter?.intensity, note.readiness].filter(
        (v): v is 1 | 2 | 3 | 4 | 5 => typeof v === "number",
      );
      if (candidates.length === 0) continue;
      const peak = Math.max(...candidates);
      if (!b.match(peak)) continue;
      days++;
      const day = byDate.get(note.date);
      if (day) {
        pnlSum += day.pnl;
        pnlDays++;
        if (day.pnl > 0) {
          wins++;
          decided++;
        } else if (day.pnl < 0) {
          decided++;
        }
        if (day.rCount > 0) {
          rSum += day.rSum;
          rDays++;
        }
      }
    }

    return {
      band: b.band,
      label: b.label,
      range: b.range,
      days,
      avgPnl: pnlDays > 0 ? Math.round(pnlSum / pnlDays) : null,
      avgR: rDays > 0 ? round2(rSum / rDays) : null,
      winRate: decided > 0 ? wins / decided : null,
    };
  });

  // 4. Bias accuracy vs execution
  const verdicts: Array<{ verdict: DailyNoteVerdict; label: string }> = [
    { verdict: "right", label: "Right" },
    { verdict: "partly", label: "Partly" },
    { verdict: "wrong", label: "Wrong" },
  ];

  const biasExecution: BiasExecutionRow[] = verdicts.map((v) => {
    let days = 0;
    let pnlSum = 0;
    let pnlDays = 0;
    let wins = 0;
    let decided = 0;
    let rSum = 0;
    let rDays = 0;
    let rulesKeptSum = 0;
    let rulesTotalSum = 0;

    for (const note of notes) {
      if (note.planVerdict !== v.verdict) continue;
      days++;
      const day = byDate.get(note.date);
      if (day) {
        pnlSum += day.pnl;
        pnlDays++;
        if (day.pnl > 0) {
          wins++;
          decided++;
        } else if (day.pnl < 0) {
          decided++;
        }
        if (day.rCount > 0) {
          rSum += day.rSum;
          rDays++;
        }
      }
      const checks = note.ruleChecks ?? {};
      for (const r of config.rules) {
        if (checks[r.id] !== undefined) {
          rulesTotalSum++;
          if (checks[r.id]) rulesKeptSum++;
        }
      }
    }

    return {
      verdict: v.verdict,
      label: v.label,
      days,
      avgPnl: pnlDays > 0 ? Math.round(pnlSum / pnlDays) : null,
      avgR: rDays > 0 ? round2(rSum / rDays) : null,
      winRate: decided > 0 ? wins / decided : null,
      rulesKeptPct: rulesTotalSum > 0 ? rulesKeptSum / rulesTotalSum : null,
    };
  });

  // 5. Weekly view: best habit, biggest leak, one focus
  const weekSet = new Set(weekDates);
  const weekNotes = notes.filter((n) => weekSet.has(n.date)).sort((a, b) => a.date.localeCompare(b.date));
  let weekNetPnl = 0;
  let weekTradedDays = 0;
  for (const d of weekDates) {
    const day = byDate.get(d);
    if (day) {
      weekNetPnl += day.pnl;
      weekTradedDays++;
    }
  }

  let bestHabit: WeeklySummary["bestHabit"] = null;
  for (const rule of config.rules) {
    let kept = 0;
    let total = 0;
    for (const n of weekNotes) {
      const val = n.ruleChecks?.[rule.id];
      if (val !== undefined) {
        total++;
        if (val) kept++;
      }
    }
    if (total > 0) {
      const rate = kept / total;
      const bestRate = bestHabit ? bestHabit.kept / bestHabit.total : -1;
      if (rate > bestRate || (rate === bestRate && kept > (bestHabit?.kept ?? 0))) {
        bestHabit = { label: rule.label, kept, total };
      }
    }
  }

  const weekMistakes = new Map<string, { count: number; pnlSum: number; linked: number }>();
  for (const n of weekNotes) {
    for (const m of n.mistakes ?? []) {
      const cur = weekMistakes.get(m.label) ?? { count: 0, pnlSum: 0, linked: 0 };
      cur.count += 1;
      if (m.tradeId) {
        const t = entryById.get(m.tradeId);
        if (t) {
          cur.pnlSum += t.pnl;
          cur.linked += 1;
        }
      }
      weekMistakes.set(m.label, cur);
    }
  }
  let biggestLeak: WeeklySummary["biggestLeak"] = null;
  for (const [label, v] of weekMistakes.entries()) {
    if (
      !biggestLeak ||
      v.count > biggestLeak.count ||
      (v.count === biggestLeak.count && v.linked > 0 && (biggestLeak.totalPnl === null || v.pnlSum < biggestLeak.totalPnl))
    ) {
      biggestLeak = { label, count: v.count, totalPnl: v.linked > 0 ? round2(v.pnlSum) : null };
    }
  }

  let oneFocus: WeeklySummary["oneFocus"] = null;
  for (let i = weekNotes.length - 1; i >= 0; i--) {
    const n = weekNotes[i];
    if (n.tomorrowIf?.trim() || n.tomorrowThen?.trim()) {
      const ifPart = n.tomorrowIf?.trim();
      const thenPart = n.tomorrowThen?.trim();
      const text = ifPart && thenPart ? `If ${ifPart}, then ${thenPart}` : ifPart || thenPart || "";
      oneFocus = { text, fromDate: n.date };
      break;
    }
  }

  return {
    loggedDays,
    hasEnoughData,
    ruleImpact,
    mistakeCosts,
    emotionIntensity,
    biasExecution,
    weekly: {
      weekStart: weekDates[0] ?? "",
      weekEnd: weekDates[weekDates.length - 1] ?? "",
      loggedDays: weekNotes.length,
      tradedDays: weekTradedDays,
      netPnl: round2(weekNetPnl),
      bestHabit,
      biggestLeak,
      oneFocus,
    },
  };
}
