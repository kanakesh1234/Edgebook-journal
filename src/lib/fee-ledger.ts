import type { Challenge, CurrencyCode, FeeEntryKind, FeeLedgerEntry } from "./types";
import { addDays, formatMoney, todayKey } from "./format";
import { calendarUtcDate } from "./tz";

/* ------------------------------------------------------------------ */
/*  Fee & Payout Tracker Engine                                        */
/*  Tracks eval fees, resets, activations, subscriptions, payouts,     */
/*  refunds, ROI multiplier, break-even crossover, and renewals.       */
/* ------------------------------------------------------------------ */

export const FEE_KIND_LABELS: Record<FeeEntryKind, string> = {
  eval_fee: "Eval fee",
  reset: "Reset",
  activation: "Activation",
  subscription: "Subscription",
  payout: "Payout",
  other_refund: "Other / Refund",
};

export interface FeeChartPoint {
  date: string;
  paidOut: number;
  spent: number;
}

export interface FeeAccountRollup {
  challenge: Challenge;
  spent: number;
  paidOut: number;
  net: number;
  resets: number;
}

export interface FeeLedgerSummary {
  paidOut: number;
  spent: number;
  propNet: number;
  roiMultiplier: number | null;
  breakEvenDate: string | null;
  aheadSinceDate: string | null;
  roadToEven: number;
  resetsCost: number;
  resetsCount: number;
  fundedCount: number;
  costPerFundedAccount: number | null;
  mostSpentFirm: { firmName: string; spent: number } | null;
  avgPayout: number | null;
  payoutCount: number;
  chartSeries: FeeChartPoint[];
  byAccount: FeeAccountRollup[];
}

export function computeFeeLedgerSummary(
  ledger: FeeLedgerEntry[] = [],
  challenges: Challenge[] = [],
): FeeLedgerSummary {
  const sorted = [...ledger].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt);

  let paidOut = 0;
  let spent = 0;
  let resetsCost = 0;
  let resetsCount = 0;
  let payoutCount = 0;

  const firmSpend = new Map<string, number>();
  const challengeById = new Map(challenges.map((c) => [c.id, c]));

  for (const e of sorted) {
    if (e.kind === "payout") {
      paidOut += e.amount;
      payoutCount += 1;
    } else if (e.kind === "other_refund") {
      spent -= e.amount;
    } else {
      spent += e.amount;
      if (e.kind === "reset") {
        resetsCost += e.amount;
        resetsCount += 1;
      }
      const firm =
        e.firmName?.trim() ||
        (e.challengeId ? challengeById.get(e.challengeId)?.firmName : undefined) ||
        "Other";
      firmSpend.set(firm, (firmSpend.get(firm) ?? 0) + e.amount);
    }
  }

  paidOut = Math.round(paidOut * 100) / 100;
  spent = Math.round(Math.max(0, spent) * 100) / 100;
  const propNet = Math.round((paidOut - spent) * 100) / 100;
  const roiMultiplier = spent > 0 && paidOut > 0 ? Math.round((paidOut / spent) * 100) / 100 : null;

  // Build daily cumulative step series + exact break-even crossover date
  const byDate = new Map<string, { paidOutDelta: number; spentDelta: number }>();
  for (const e of sorted) {
    const slot = byDate.get(e.date) ?? { paidOutDelta: 0, spentDelta: 0 };
    if (e.kind === "payout") slot.paidOutDelta += e.amount;
    else if (e.kind === "other_refund") slot.spentDelta -= e.amount;
    else slot.spentDelta += e.amount;
    byDate.set(e.date, slot);
  }

  const chartSeries: FeeChartPoint[] = [];
  let runPaid = 0;
  let runSpent = 0;
  let breakEvenDate: string | null = null;
  let aheadSinceDate: string | null = null;

  for (const date of [...byDate.keys()].sort()) {
    const d = byDate.get(date)!;
    const prevAhead = runPaid >= runSpent && runPaid > 0;
    runPaid = Math.round((runPaid + d.paidOutDelta) * 100) / 100;
    runSpent = Math.round(Math.max(0, runSpent + d.spentDelta) * 100) / 100;
    chartSeries.push({ date, paidOut: runPaid, spent: runSpent });

    const nowAhead = runPaid >= runSpent && runPaid > 0;
    if (!breakEvenDate && nowAhead) {
      breakEvenDate = date;
    }
    if (!prevAhead && nowAhead) {
      aheadSinceDate = date;
    } else if (!nowAhead) {
      aheadSinceDate = null;
    }
  }

  // Road to even (if net < 0): payout needed at 90% default split (or primary funded split)
  const fundedAccounts = challenges.filter((c) => c.accountKind === "funded");
  const defaultSplit = (fundedAccounts[0]?.profitSplitPct ?? 90) / 100;
  const roadToEven = propNet < 0 ? Math.ceil((Math.abs(propNet) / Math.max(0.1, defaultSplit)) * 100) / 100 : 0;

  const fundedCount = fundedAccounts.length;
  const costPerFundedAccount = fundedCount > 0 && spent > 0 ? Math.round((spent / fundedCount) * 100) / 100 : null;

  let mostSpentFirm: { firmName: string; spent: number } | null = null;
  for (const [firmName, val] of firmSpend.entries()) {
    if (val > 0 && (!mostSpentFirm || val > mostSpentFirm.spent)) {
      mostSpentFirm = { firmName, spent: Math.round(val * 100) / 100 };
    }
  }

  const avgPayout = payoutCount > 0 ? Math.round((paidOut / payoutCount) * 100) / 100 : null;

  const byAccount: FeeAccountRollup[] = challenges.map((c) => {
    let aSpent = 0;
    let aPaid = 0;
    let aResets = 0;
    for (const e of sorted) {
      if (e.challengeId !== c.id) continue;
      if (e.kind === "payout") aPaid += e.amount;
      else if (e.kind === "other_refund") aSpent -= e.amount;
      else {
        aSpent += e.amount;
        if (e.kind === "reset") aResets += 1;
      }
    }
    aSpent = Math.round(Math.max(0, aSpent) * 100) / 100;
    aPaid = Math.round(aPaid * 100) / 100;
    return {
      challenge: c,
      spent: aSpent,
      paidOut: aPaid,
      net: Math.round((aPaid - aSpent) * 100) / 100,
      resets: aResets,
    };
  });

  return {
    paidOut,
    spent,
    propNet,
    roiMultiplier,
    breakEvenDate,
    aheadSinceDate,
    roadToEven,
    resetsCost: Math.round(resetsCost * 100) / 100,
    resetsCount,
    fundedCount,
    costPerFundedAccount,
    mostSpentFirm,
    avgPayout,
    payoutCount,
    chartSeries,
    byAccount,
  };
}

/* ------------------------------ Monthly Renewals ------------------------------ */

export interface UpcomingRenewal {
  challenge: Challenge;
  billingDay: number;
  amount: number;
  nextDate: string; // YYYY-MM-DD (NY)
  monthKey: string; // YYYY-MM
  daysUntil: number; // 0 = today, negative = past due this month
  isDeadAccount: boolean;
}

function clampDayOfMonth(year: number, month1: number, day: number): string {
  const lastDay = new Date(Date.UTC(year, month1, 0, 12, 0, 0)).getUTCDate();
  const clamped = Math.min(Math.max(1, day), lastDay);
  return `${year}-${String(month1).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

export function computeUpcomingRenewals(
  challenges: Challenge[],
  ledger: FeeLedgerEntry[] = [],
  dismissedRenewals: Record<string, string> = {},
  today: string = todayKey(),
): UpcomingRenewal[] {
  const [ty, tm] = today.split("-").map(Number);
  const currentMonthKey = `${ty}-${String(tm).padStart(2, "0")}`;
  const out: UpcomingRenewal[] = [];

  for (const c of challenges) {
    if (c.renewalDisabled || !c.billingDayOfMonth || c.billingDayOfMonth < 1) continue;
    const amount = c.billingAmount && c.billingAmount > 0 ? c.billingAmount : 0;
    if (amount <= 0) continue;

    // Check current month's billing date first
    const curBillDate = clampDayOfMonth(ty, tm, c.billingDayOfMonth);
    const alreadyLoggedThisMonth = ledger.some(
      (e) =>
        e.challengeId === c.id &&
        e.kind === "subscription" &&
        e.date.startsWith(currentMonthKey),
    );
    const isDismissedThisMonth = dismissedRenewals[`${c.id}:${currentMonthKey}`] === currentMonthKey;

    let targetDate = curBillDate;
    let targetMonthKey = currentMonthKey;

    if (alreadyLoggedThisMonth || isDismissedThisMonth) {
      // Advance to next month
      const nextM = tm === 12 ? 1 : tm + 1;
      const nextY = tm === 12 ? ty + 1 : ty;
      targetMonthKey = `${nextY}-${String(nextM).padStart(2, "0")}`;
      targetDate = clampDayOfMonth(nextY, nextM, c.billingDayOfMonth);
    }

    const diffDays = Math.round(
      (calendarUtcDate(targetDate).getTime() - calendarUtcDate(today).getTime()) / 86_400_000,
    );

    const isDeadAccount = c.accountStatus === "failed" || c.accountStatus === "archived";

    // Surface upcoming within 14 days OR overdue in current month
    if (diffDays <= 14 || isDeadAccount) {
      out.push({
        challenge: c,
        billingDay: c.billingDayOfMonth,
        amount,
        nextDate: targetDate,
        monthKey: targetMonthKey,
        daysUntil: diffDays,
        isDeadAccount,
      });
    }
  }

  return out.sort((a, b) => a.daysUntil - b.daysUntil);
}

/* ------------------------------ CSV Export ------------------------------ */

function csvEscape(v: string): string {
  if (/[",\n\r]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

export function exportFeeLedgerCsv(
  ledger: FeeLedgerEntry[],
  challenges: Challenge[],
  currency: CurrencyCode = "USD",
): string {
  const byId = new Map(challenges.map((c) => [c.id, c]));
  const header = ["Date", "Type", "Account", "Firm", "Amount", "Formatted", "Source", "Notes"];
  const rows = [...ledger]
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt)
    .map((e) => {
      const ch = e.challengeId ? byId.get(e.challengeId) : undefined;
      const signed = e.kind === "payout" || e.kind === "other_refund" ? e.amount : -e.amount;
      return [
        e.date,
        FEE_KIND_LABELS[e.kind],
        ch?.name ?? "Firm-level",
        e.firmName ?? ch?.firmName ?? "",
        String(signed),
        formatMoney(signed, currency),
        e.autoSource ?? "manual",
        e.note ?? "",
      ]
        .map(csvEscape)
        .join(",");
    });
  return [header.join(","), ...rows].join("\n");
}

export function defaultRenewalDateForToday(today = todayKey()): string {
  return today;
}

export function isRenewalReminderDueTomorrow(r: UpcomingRenewal): boolean {
  return r.daysUntil === 1 || r.daysUntil === 0;
}

export function renewalStatusLabel(r: UpcomingRenewal): string {
  if (r.isDeadAccount) return "Account closed/failed — cancel renewal?";
  if (r.daysUntil < 0) return `Due ${Math.abs(r.daysUntil)}d ago (${r.nextDate})`;
  if (r.daysUntil === 0) return "Renews today";
  if (r.daysUntil === 1) return "Renews tomorrow";
  if (r.daysUntil <= 7) return `Renews in ${r.daysUntil} days`;
  return `Next: ${r.nextDate} (in ${addDays(todayKey(), r.daysUntil).slice(5)})`;
}
