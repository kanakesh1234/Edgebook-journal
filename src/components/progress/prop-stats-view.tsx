"use client";

import { useMemo } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import type { Challenge, CurrencyCode, FeeLedgerEntry, JournalEntry } from "@/lib/types";
import { buildAccountEvaluation, type AccountEvaluation } from "@/lib/prop-rules";
import { computeFeeLedgerSummary } from "@/lib/fee-ledger";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

export function PropStatsView({
  challenges,
  entries,
  feeLedger,
  activeChallenge,
  currency,
}: {
  challenges: Challenge[];
  entries: JournalEntry[];
  feeLedger: FeeLedgerEntry[];
  activeChallenge: Challenge | null;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();

  const propChallenges = useMemo(
    () => challenges.filter((c) => c.accountKind !== "personal"),
    [challenges],
  );

  const evaluations = useMemo<AccountEvaluation[]>(
    () => propChallenges.map((c) => buildAccountEvaluation(c, entries, feeLedger)),
    [propChallenges, entries, feeLedger],
  );

  const feeSummary = useMemo(
    () => computeFeeLedgerSummary(feeLedger, propChallenges),
    [feeLedger, propChallenges],
  );

  const career = useMemo(() => {
    const evals = evaluations.filter((ev) => ev.accountKind === "evaluation");
    const passed = evals.filter((ev) => ev.accountStatus === "passed").length;
    const failed = evals.filter(
      (ev) => ev.accountStatus === "failed" || ev.health === "breached",
    ).length;
    const finished = passed + failed;
    const passRatePct = finished > 0 ? Math.round((passed / finished) * 100) : null;

    return {
      finished,
      passed,
      failed,
      passRatePct,
      netFromProps: feeSummary.propNet,
      paidToFirms: feeSummary.spent,
      payouts: feeSummary.paidOut,
      payoutCount: feeSummary.payoutCount,
    };
  }, [evaluations, feeSummary]);

  const activeEval = useMemo(() => {
    if (activeChallenge && activeChallenge.accountKind !== "personal") {
      const match = evaluations.find((ev) => ev.challenge.id === activeChallenge.id);
      if (match) return match;
    }
    return evaluations.find((ev) => ev.accountStatus === "active") ?? evaluations[0] ?? null;
  }, [activeChallenge, evaluations]);

  const tightestDays = useMemo(() => {
    if (!activeEval) return [];
    const byDay = new Map<string, { date: string; pnl: number; trades: number }>();
    for (const e of entries) {
      if (e.challengeId !== activeEval.challenge.id) continue;
      const cur = byDay.get(e.date) ?? { date: e.date, pnl: 0, trades: 0 };
      cur.pnl += e.pnl;
      cur.trades += 1;
      byDay.set(e.date, cur);
    }
    return [...byDay.values()]
      .sort((a, b) => a.pnl - b.pnl || a.date.localeCompare(b.date))
      .slice(0, 4);
  }, [activeEval, entries]);

  const failureReasons = useMemo(() => {
    const failedList = evaluations.filter(
      (ev) => ev.accountStatus === "failed" || ev.health === "breached",
    );
    const counts = {
      drawdown: 0,
      dailyLoss: 0,
      other: 0,
    };
    for (const ev of failedList) {
      if (ev.dailyLoss.status === "breached") counts.dailyLoss += 1;
      else if (ev.drawdown.breached || (Number.isFinite(ev.roomToFail) && ev.roomToFail <= 0)) {
        counts.drawdown += 1;
      } else {
        counts.other += 1;
      }
    }
    return {
      total: failedList.length,
      rows: [
        { label: "Trailing / max drawdown", count: counts.drawdown },
        { label: "Daily loss limit", count: counts.dailyLoss },
        { label: "Manual / other", count: counts.other },
      ],
    };
  }, [evaluations]);

  const firmPlanRows = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        firm: string;
        plan: string;
        accounts: number;
        passed: number;
        failed: number;
        spent: number;
        payouts: number;
      }
    >();

    for (const ev of evaluations) {
      const firm = ev.challenge.firmName?.trim() || "Custom";
      const plan =
        ev.challenge.planName?.trim() ||
        (ev.accountKind === "funded" ? "Funded" : "Evaluation");
      const key = `${firm}::${plan}`;
      const cur = map.get(key) ?? {
        key,
        firm,
        plan,
        accounts: 0,
        passed: 0,
        failed: 0,
        spent: 0,
        payouts: 0,
      };
      cur.accounts += 1;
      if (ev.accountStatus === "passed") cur.passed += 1;
      else if (ev.accountStatus === "failed" || ev.health === "breached") cur.failed += 1;
      cur.spent += ev.feesTotal;
      cur.payouts += ev.payoutsTotal;
      map.set(key, cur);
    }

    return [...map.values()].sort(
      (a, b) => b.payouts - b.spent - (a.payouts - a.spent) || b.accounts - a.accounts,
    );
  }, [evaluations]);

  if (propChallenges.length === 0) {
    return (
      <section className="panel px-6 py-12 text-center" aria-label="Prop career">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-gold">Prop</p>
        <h2 className="mt-2 font-display text-[20px] font-semibold tracking-[-0.015em] text-ink">
          No prop accounts yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-md text-[13px] text-muted">
          Add an evaluation or funded account in Trading Lab to track fees, payouts, and pass rate.
        </p>
        <div className="mt-5">
          <Link
            href="/lab"
            className="inline-flex h-9 items-center rounded-full bg-gold-strong px-4 text-[13px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover"
          >
            Open Trading Lab
          </Link>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-5">
      {/* Career Summary (5 KPI cards) */}
      <motion.div
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: IOS_EASE }}
        className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5"
        aria-label="Prop career summary"
      >
        <div className="panel p-4 sm:p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
            Net from props
          </p>
          <p
            className={cn(
              "kpi num mt-2 text-[24px] leading-none",
              career.netFromProps > 0
                ? "text-profit"
                : career.netFromProps < 0
                  ? "text-loss"
                  : "text-ink",
            )}
          >
            {career.netFromProps === 0
              ? formatMoney(0, currency)
              : formatSignedMoney(career.netFromProps, currency, { compact: true })}
          </p>
          <p className="mt-1.5 text-[11.5px] text-faint">Payouts minus fees ($)</p>
        </div>

        <div className="panel p-4 sm:p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
            Evals finished
          </p>
          <p className="kpi num mt-2 text-[24px] leading-none text-ink">{career.finished}</p>
          <p className="num mt-1.5 text-[11.5px] text-faint">
            {career.passed} passed · {career.failed} failed
          </p>
        </div>

        <div className="panel p-4 sm:p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
            Pass rate
          </p>
          <p className="kpi num mt-2 text-[24px] leading-none text-ink">
            {career.passRatePct != null ? `${career.passRatePct}%` : "—"}
          </p>
          <p className="mt-1.5 text-[11.5px] text-faint">
            {career.finished > 0 ? `${career.passed} of ${career.finished}` : "No finished evals"}
          </p>
        </div>

        <div className="panel p-4 sm:p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
            Paid to firms
          </p>
          <p className="kpi num mt-2 text-[24px] leading-none text-ink">
            {formatMoney(career.paidToFirms, currency, { compact: true })}
          </p>
          <p className="mt-1.5 text-[11.5px] text-faint">Evals &amp; activations ($)</p>
        </div>

        <div className="panel col-span-2 p-4 sm:col-span-1 sm:p-5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
            Payouts
          </p>
          <p className="kpi num mt-2 text-[24px] leading-none text-profit">
            {formatMoney(career.payouts, currency, { compact: true })}
          </p>
          <p className="num mt-1.5 text-[11.5px] text-faint">
            {career.payoutCount > 0 ? `${career.payoutCount} received ($)` : "None yet"}
          </p>
        </div>
      </motion.div>

      {/* Active Challenge Room to Floor + Tightest Days */}
      {activeEval && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <motion.section
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.04, ease: IOS_EASE }}
            className="panel flex flex-col justify-between p-5 lg:col-span-6"
            aria-label="Room to floor"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">
                  Active account
                </p>
                <h2 className="mt-1 text-[16px] font-semibold tracking-[-0.015em] text-ink">
                  {activeEval.challenge.name}
                </h2>
              </div>
              <Link
                href="/lab"
                className="text-[12px] font-medium text-muted transition-colors hover:text-ink"
              >
                Lab ›
              </Link>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-4">
              <div>
                <p className="text-[11px] text-faint">Room to floor</p>
                <p
                  className={cn(
                    "kpi num mt-1 text-[26px] leading-none",
                    !Number.isFinite(activeEval.roomToFail)
                      ? "text-muted"
                      : activeEval.roomToFail <= 0
                        ? "text-loss"
                        : "text-ink",
                  )}
                >
                  {Number.isFinite(activeEval.roomToFail)
                    ? formatMoney(activeEval.roomToFail, currency)
                    : "No max DD"}
                </p>
                <p className="num mt-1.5 text-[11.5px] text-faint">
                  Floor {formatMoney(activeEval.drawdown.threshold, currency)}
                </p>
              </div>

              <div>
                <p className="text-[11px] text-faint">Balance</p>
                <p className="kpi num mt-1 text-[26px] leading-none text-ink">
                  {formatMoney(activeEval.currentBalance, currency)}
                </p>
                <p className="num mt-1.5 text-[11.5px] text-faint">
                  {activeEval.accountKind === "evaluation" && activeEval.profitTargetAmount != null
                    ? `${formatMoney(activeEval.distanceToTarget, currency)} to target`
                    : `${activeEval.tradesCount} trades`}
                </p>
              </div>
            </div>
          </motion.section>

          <motion.section
            initial={reduce ? false : { opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, delay: 0.06, ease: IOS_EASE }}
            className="panel overflow-hidden lg:col-span-6"
            aria-label="Tightest days"
          >
            <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
              <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
                Tightest days
              </h2>
              <span className="num text-[11.5px] text-faint">
                {activeEval.challenge.dailyLossLimit != null
                  ? `DLL ${formatMoney(activeEval.challenge.dailyLossLimit, currency)}`
                  : "Worst sessions"}
              </span>
            </div>

            {tightestDays.length === 0 ? (
              <div className="px-5 py-8 text-center text-[13px] text-faint">
                No trades logged on {activeEval.challenge.name} yet.
              </div>
            ) : (
              <div className="divide-y divide-line-soft">
                {tightestDays.map((d) => (
                  <Link
                    key={d.date}
                    href={`/journal?date=${d.date}`}
                    className="flex items-center justify-between gap-3 px-5 py-3 text-[13px] transition-colors hover:bg-well"
                  >
                    <span className="num font-medium text-ink">{d.date}</span>
                    <span className="num text-[12px] text-faint">
                      {d.trades} {d.trades === 1 ? "trade" : "trades"}
                    </span>
                    <span
                      className={cn(
                        "num font-medium",
                        d.pnl > 0 ? "text-profit" : d.pnl < 0 ? "text-loss" : "text-muted",
                      )}
                    >
                      {d.pnl === 0
                        ? formatMoney(0, currency)
                        : formatSignedMoney(d.pnl, currency)}
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </motion.section>
        </div>
      )}

      {/* What ends your accounts */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.08, ease: IOS_EASE }}
        className="panel overflow-hidden"
        aria-label="What ends your accounts"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            What ends your accounts
          </h2>
          <span className="num text-[11.5px] text-faint">
            {failureReasons.total} {failureReasons.total === 1 ? "failure" : "failures"}
          </span>
        </div>

        {failureReasons.total === 0 ? (
          <div className="px-5 py-8 text-center text-[13px] text-faint">
            No failed accounts recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-line-soft">
            {failureReasons.rows.map((r) => {
              const pct = Math.round((r.count / failureReasons.total) * 100);
              return (
                <div
                  key={r.label}
                  className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_64px] items-center gap-3 px-5 py-3 text-[13px]"
                >
                  <span className="truncate font-medium text-ink">{r.label}</span>
                  <div className="h-1.5 overflow-hidden rounded-full bg-line-soft">
                    <div
                      className="h-full rounded-full bg-loss/80 transition-[width] duration-300"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="num text-right text-muted">
                    {r.count} of {failureReasons.total}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </motion.section>

      {/* By firm and plan */}
      <motion.section
        initial={reduce ? false : { opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, delay: 0.1, ease: IOS_EASE }}
        className="panel overflow-hidden"
        aria-label="By firm and plan"
      >
        <div className="flex items-baseline justify-between border-b border-line-soft px-5 py-4">
          <h2 className="text-[15px] font-semibold tracking-[-0.012em] text-ink">
            By firm and plan
          </h2>
          <span className="num text-[11.5px] text-faint">
            {firmPlanRows.length} {firmPlanRows.length === 1 ? "group" : "groups"}
          </span>
        </div>

        <div className="divide-y divide-line-soft">
          <div className="grid grid-cols-[minmax(0,1.5fr)_56px_64px_76px_76px] items-center gap-3 px-5 py-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">
            <span>Firm · Plan</span>
            <span className="text-right">Accts</span>
            <span className="text-right">Pass / Fail</span>
            <span className="text-right">Paid</span>
            <span className="text-right">Net</span>
          </div>

          {firmPlanRows.map((row) => {
            const net = row.payouts - row.spent;
            return (
              <div
                key={row.key}
                className="grid grid-cols-[minmax(0,1.5fr)_56px_64px_76px_76px] items-center gap-3 px-5 py-3 text-[13px]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">{row.firm}</p>
                  <p className="truncate text-[11px] text-faint">{row.plan}</p>
                </div>
                <span className="num text-right text-muted">{row.accounts}</span>
                <span className="num text-right text-muted">
                  {row.passed} / {row.failed}
                </span>
                <span className="num text-right text-muted">
                  {formatMoney(row.spent, currency, { compact: true })}
                </span>
                <span
                  className={cn(
                    "num text-right font-medium",
                    net > 0 ? "text-profit" : net < 0 ? "text-loss" : "text-muted",
                  )}
                >
                  {net === 0
                    ? formatMoney(0, currency)
                    : formatSignedMoney(net, currency, { compact: true })}
                </span>
              </div>
            );
          })}
        </div>
      </motion.section>
    </div>
  );
}
