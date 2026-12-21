"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useBacktest } from "@/lib/backtesting/store";
import {
  buildFundedAccountRulesFromEval,
  resolveBasePayoutPolicy,
  resolveFundedCandidates,
} from "@/lib/prop-payout-policies";
import { drawdownTypeLabel } from "@/lib/backtesting/prop-challenge";
import { btn, btnPrimary, Segmented } from "@/components/lab/lab-ui";
import { CheckIcon } from "@/components/ui/icons";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { PropPayoutPolicy } from "@/lib/backtesting/types";

function RuleBox({
  label,
  value,
  subValue,
}: {
  label: string;
  value: string;
  subValue?: string;
}) {
  return (
    <div className="rounded-[14px] border border-line-soft bg-white/[0.03] p-3.5 in-[data-theme='light']:bg-black/[0.03]">
      <span className="text-[10.5px] font-medium uppercase tracking-[0.06em] text-faint">
        {label}
      </span>
      <p className="mt-1 break-words text-[15px] font-semibold leading-snug text-ink tabular-nums">
        {value}
      </p>
      {subValue && (
        <p className="mt-0.5 break-words text-[11.5px] text-muted">{subValue}</p>
      )}
    </div>
  );
}

function fmtDate(epochSec: number): string {
  if (!epochSec) return "Now";
  try {
    return new Date(epochSec * 1000).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/New_York",
    });
  } catch {
    return "—";
  }
}

export function FundedPayoutPanel({
  sessionId,
  compact = false,
  onOpenCharts,
}: {
  sessionId: string;
  compact?: boolean;
  onOpenCharts?: () => void;
}) {
  const config = useBacktest((s) => s.config);
  const status = useBacktest((s) => s.status);
  const account = useBacktest((s) => s.accountState);
  const fundedStage = useBacktest((s) => s.fundedStage);
  const promoteToFunded = useBacktest((s) => s.promoteToFunded);
  const requestPayout = useBacktest((s) => s.requestPayout);

  const propRules = config?.propRules;
  const startingBalance = config?.startingBalance ?? 50000;

  const isFunded = Boolean(fundedStage?.promoted) || account?.stage === "funded";

  const isEvalPassed =
    !isFunded &&
    config?.accountType === "prop" &&
    !account?.breached &&
    (status === "passed" || Boolean(account?.passed));

  const candidates = useMemo(() => {
    if (!propRules) return [];
    return resolveFundedCandidates(propRules, startingBalance);
  }, [propRules, startingBalance]);

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const activePresetId = selectedPresetId ?? candidates[0]?.id ?? null;

  const previewFunded = useMemo(() => {
    if (!propRules) return null;
    return buildFundedAccountRulesFromEval(propRules, startingBalance, activePresetId);
  }, [propRules, startingBalance, activePresetId]);

  const eligibility = account?.payoutEligibility ?? null;
  const [amountInput, setAmountInput] = useState<string>("");
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!config || config.accountType !== "prop" || !propRules || !account) {
    return null;
  }

  const policy: PropPayoutPolicy =
    eligibility?.policy ??
    propRules.payoutPolicy ??
    resolveBasePayoutPolicy({
      presetId: propRules.presetId,
      firmId: propRules.firmId,
      planName: propRules.planName,
      startingBalance,
      maxDrawdown: propRules.maxDrawdown,
      lockLevelDelta: propRules.lockLevelDelta,
      payoutLocksFloor: propRules.payoutLocksFloor,
      payoutsLowerDrawdownBalance: propRules.payoutsLowerDrawdownBalance,
      minTradingDays: propRules.minTradingDays,
      minDayProfit: propRules.minDayProfit,
      consistencyLimitPct: propRules.consistencyRule?.enabled
        ? propRules.consistencyRule.maxDailyProfitPct
        : null,
      consistencyScope: propRules.consistencyScope,
      consistencyExactIsOver: propRules.consistencyExactIsOver,
    });

  // 1. Evaluation Passed — Ready to Promote to Funded Stage (Gold & White Apple styling)
  if (isEvalPassed && previewFunded) {
    const fr = previewFunded.rules;
    const fp = previewFunded.payoutPolicy;
    return (
      <section className="rounded-[20px] border border-gold/30 bg-gold/[0.04] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.10] px-3 py-1 text-[11.5px] font-semibold text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              Evaluation Passed
            </span>
            <h2 className="mt-2.5 text-[18px] font-semibold tracking-tight text-ink">
              Promote to {propRules.firmName ?? "Funded"} {fr.planName ?? "Funded"}
            </h2>
            <p className="mt-1 max-w-2xl text-[13px] text-muted">
              Starts a fresh {propRules.sizeLabel ?? ""} funded account at{" "}
              {formatMoney(startingBalance)} under {propRules.firmName}&apos;s official funded
              and payout rules.
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setFeedback(null);
              try {
                await promoteToFunded(activePresetId);
              } finally {
                setBusy(false);
              }
            }}
            className={cn(btnPrimary, "h-11 px-6")}
          >
            {busy ? "Promoting…" : "Promote to Funded"}
          </button>
        </div>

        {candidates.length > 1 && (
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-faint">
              Funded Payout Track
            </p>
            <Segmented
              value={activePresetId ?? candidates[0]!.id}
              onChange={(v) => setSelectedPresetId(v)}
              options={candidates.map((c) => ({ id: c.id, label: c.planName }))}
              label="Funded Payout Track"
              layoutId="funded-track-segment"
            />
          </div>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <RuleBox
            label="Drawdown"
            value={formatMoney(fr.maxDrawdown)}
            subValue={drawdownTypeLabel(fr)}
          />
          <RuleBox
            label="Profit Split"
            value={
              fp.first100SplitCapUsd
                ? `100% → ${fp.profitSplitPct}%`
                : fp.tieredSplitThresholdUsd
                  ? `${fp.tieredSplitBelowPct}% → ${fp.profitSplitPct}%`
                  : `${fp.profitSplitPct}/${100 - fp.profitSplitPct}`
            }
            subValue="Trader / firm"
          />
          <RuleBox
            label="Buffer"
            value={fp.bufferUsd > 0 ? formatMoney(fp.bufferUsd) : "None"}
            subValue={fp.keepBufferOnWithdrawal ? "Kept above start" : "No reserve locked"}
          />
          <RuleBox
            label="Min / Max Payout"
            value={formatMoney(fp.minPayoutUsd)}
            subValue={
              fp.maxPayoutUsd
                ? `Max ${formatMoney(fp.maxPayoutUsd)}${fp.maxPayoutPctOfProfit ? ` (${fp.maxPayoutPctOfProfit}%)` : ""}`
                : fp.maxPayoutPctOfProfit
                  ? `Up to ${fp.maxPayoutPctOfProfit}%`
                  : "Uncapped"
            }
          />
          <RuleBox
            label="Qualifying Days"
            value={fp.minQualifyingDays > 0 ? `${fp.minQualifyingDays} days` : "Day 1"}
            subValue={
              fp.minDayProfitUsd > 0 ? `≥ ${formatMoney(fp.minDayProfitUsd)}/day` : "Per cycle"
            }
          />
          <RuleBox
            label="Consistency"
            value={fp.payoutConsistencyPct ? `${fp.payoutConsistencyPct}%` : "None"}
            subValue={fp.payoutConsistencyPct ? "Since last payout" : "Not enforced"}
          />
          <RuleBox
            label="Floor Lock"
            value={
              fp.payoutLocksFloor
                ? fp.lockLevelDeltaUsd === 0
                  ? "$0 lock"
                  : `+${formatMoney(fp.lockLevelDeltaUsd)}`
                : "Standard"
            }
            subValue={fp.payoutLocksFloor ? "Locks on payout" : "Trailing / static"}
          />
          <RuleBox
            label="Cadence"
            value={
              fp.minCalendarDaysBetweenPayouts > 0
                ? `${fp.minCalendarDaysBetweenPayouts}d`
                : "On-demand"
            }
            subValue="Calendar window"
          />
        </div>
      </section>
    );
  }

  // 2. Evaluation still in progress (Preview upcoming Funded stage rules + Consistency / Target status)
  if (!isFunded) {
    const preview = buildFundedAccountRulesFromEval(propRules, startingBalance);
    const targetHit =
      propRules.profitTarget != null &&
      propRules.profitTarget > 0 &&
      account.netPnl >= propRules.profitTarget;
    const consBlocked = Boolean(account.consistencyViolated && targetHit);

    return (
      <div className="space-y-4">
        {consBlocked && (
          <section className="rounded-[20px] border border-gold/35 bg-gold/[0.06] p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0 flex-1">
                <span className="inline-flex items-center gap-2 rounded-full border border-gold/35 bg-gold/[0.12] px-3 py-1 text-[11.5px] font-semibold text-gold">
                  Target Met · Consistency Required
                </span>
                <h2 className="mt-2.5 text-[16.5px] font-semibold tracking-tight text-ink">
                  {propRules.consistencyRule?.maxDailyProfitPct}% Consistency Rule Blocking Eval Pass
                </h2>
                <p className="mt-1 text-[13px] text-muted">
                  Profit target ({formatMoney(propRules.profitTarget ?? 0)}) is cleared with{" "}
                  <b className="text-ink">
                    {account.netPnl >= 0 ? "+" : "−"}
                    {formatMoney(Math.abs(account.netPnl))}
                  </b>
                  , but single-day best profit is{" "}
                  <b className="text-gold">{account.consistencyPct?.toFixed(1)}%</b>.{" "}
                  {account.consistencyMoreProfitNeeded && account.consistencyMoreProfitNeeded > 0
                    ? `Earn ${formatMoney(account.consistencyMoreProfitNeeded)} more on separate trading day(s) to unlock Funded Stage.`
                    : "Trade another day to satisfy consistency."}
                </p>
              </div>
              {onOpenCharts && (
                <button type="button" onClick={onOpenCharts} className={btnPrimary}>
                  Resume on Charts
                </button>
              )}
            </div>
          </section>
        )}

        <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-faint">
                Funded Stage Preview
              </p>
              <h2 className="mt-1 text-[16px] font-semibold text-ink">
                {propRules.firmName} {preview.rules.planName ?? "Funded"} (after passing eval)
              </h2>
            </div>
            {onOpenCharts && (
              <button type="button" onClick={onOpenCharts} className={btn}>
                Trade Evaluation on Charts
              </button>
            )}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <RuleBox
              label="Profit Split"
              value={`${preview.payoutPolicy.profitSplitPct}/${100 - preview.payoutPolicy.profitSplitPct}`}
              subValue="Trader share"
            />
            <RuleBox
              label="Required Buffer"
              value={
                preview.payoutPolicy.bufferUsd > 0
                  ? formatMoney(preview.payoutPolicy.bufferUsd)
                  : "None"
              }
              subValue={
                preview.payoutPolicy.keepBufferOnWithdrawal
                  ? "Withdraw above buffer"
                  : "No reserve locked"
              }
            />
            <RuleBox
              label="Min Payout"
              value={formatMoney(preview.payoutPolicy.minPayoutUsd)}
              subValue={
                preview.payoutPolicy.maxPayoutUsd
                  ? `Max ${formatMoney(preview.payoutPolicy.maxPayoutUsd)}`
                  : "Uncapped"
              }
            />
            <RuleBox
              label="Qualifying Days"
              value={
                preview.payoutPolicy.minQualifyingDays > 0
                  ? `${preview.payoutPolicy.minQualifyingDays} days`
                  : "Any day"
              }
              subValue={
                preview.payoutPolicy.payoutConsistencyPct
                  ? `${preview.payoutPolicy.payoutConsistencyPct}% consistency`
                  : "No funded consistency"
              }
            />
          </div>
        </section>
      </div>
    );
  }

  // 3. Funded Stage Active (or Instant Funded) — Strict Gold & White Apple Card / Wallet UI
  const fundedProfit = account.equity - startingBalance;
  const bufferUsd = policy.bufferUsd ?? 0;
  const bufferClearedUsd = Math.min(bufferUsd, Math.max(0, account.balance - startingBalance));
  const bufferPct =
    bufferUsd > 0 ? Math.min(100, Math.round((bufferClearedUsd / bufferUsd) * 100)) : 100;

  const maxAvail = eligibility?.withdrawableGrossMax ?? 0;
  const parsedAmount = Number(amountInput);
  const effectiveGross =
    amountInput.trim() === ""
      ? maxAvail
      : Number.isFinite(parsedAmount)
        ? Math.max(0, parsedAmount)
        : 0;
  const splitPct = eligibility?.profitSplitPct ?? policy.profitSplitPct;
  const estNet = Math.round(effectiveGross * (splitPct / 100) * 100) / 100;
  const estFirmCut = Math.round((effectiveGross - estNet) * 100) / 100;
  const postBalance = Math.round((account.balance - effectiveGross) * 100) / 100;

  const handleWithdraw = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const targetGross = amountInput.trim() === "" ? maxAvail : Number(amountInput);
      const res = await requestPayout(targetGross);
      if (res.ok) {
        setFeedback({
          kind: "ok",
          text: `Withdrew ${formatMoney(res.payout.grossAmount)} gross — ${formatMoney(res.payout.netPayout)} to you (${res.payout.profitSplitPct}%), ${formatMoney(res.payout.firmShare)} firm split.`,
        });
        setAmountInput("");
      } else {
        setFeedback({ kind: "err", text: res.error });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Funded Header & Buffer Progress */}
      <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.10] px-3 py-1 text-[11.5px] font-semibold text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              Funded Stage Active
            </span>
            <h2 className="mt-2 text-[18px] font-semibold tracking-tight text-ink">
              {propRules.firmName} {propRules.planName ?? "Funded"} ({propRules.sizeLabel ?? ""})
            </h2>
            {policy.summary && (
              <p className="mt-1 text-[12.5px] text-muted">{policy.summary}</p>
            )}
          </div>
          {!compact && (
            <Link href={`/backtesting/session?id=${sessionId}`} className={btn}>
              Trade Funded Charts
            </Link>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <RuleBox
            label="Funded Balance"
            value={formatMoney(account.balance)}
            subValue={`${fundedProfit >= 0 ? "+" : "−"}${formatMoney(Math.abs(fundedProfit))} net`}
          />
          <RuleBox
            label="Drawdown Floor"
            value={
              account.drawdownThreshold != null
                ? formatMoney(account.drawdownThreshold)
                : "—"
            }
            subValue={
              account.floorLocked
                ? "Locked"
                : `${drawdownTypeLabel(propRules)} (${formatMoney(propRules.maxDrawdown)})`
            }
          />
          <RuleBox
            label="Profit Split"
            value={`${splitPct}%`}
            subValue={`${100 - splitPct}% firm share`}
          />
          <RuleBox
            label="Withdrawn"
            value={formatMoney(account.totalWithdrawnNet)}
            subValue={`${account.payouts.length} payout${account.payouts.length === 1 ? "" : "s"}`}
          />
        </div>

        {bufferUsd > 0 && (
          <div className="mt-4 rounded-[14px] border border-line-soft bg-white/[0.025] p-4 in-[data-theme='light']:bg-black/[0.025]">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-medium text-ink">Safety Buffer / Reserve</span>
              <span className="tabular-nums text-muted">
                {formatMoney(bufferClearedUsd)} / {formatMoney(bufferUsd)} ({bufferPct}%)
              </span>
            </div>
            <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.08] in-[data-theme='light']:bg-black/[0.08]">
              <div
                className="h-full rounded-full bg-gold transition-all duration-300"
                style={{ width: `${bufferPct}%` }}
              />
            </div>
            <p className="mt-2 text-[11.5px] text-faint">
              {bufferPct >= 100
                ? policy.keepBufferOnWithdrawal
                  ? `Buffer cleared — profits above ${formatMoney(startingBalance + bufferUsd)} are eligible.`
                  : "Buffer cleared and unlocked."
                : `Earn ${formatMoney(bufferUsd - bufferClearedUsd)} more profit to clear the mandatory buffer.`}
            </p>
          </div>
        )}
      </section>

      {/* Mandatory Checklist & Apple-Style Payout Request */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">
              Mandatory Rules
            </h3>
            <span
              className={cn(
                "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                eligibility?.eligible
                  ? "border border-gold/30 bg-gold/[0.12] text-gold"
                  : "bg-white/[0.06] text-muted in-[data-theme='light']:bg-black/[0.06]",
              )}
            >
              {eligibility?.eligible
                ? "Ready to withdraw"
                : `${eligibility?.blockingReasons.length ?? 0} pending`}
            </span>
          </div>

          <ul className="mt-4 divide-y divide-line-soft rounded-[14px] border border-line-soft bg-white/[0.02] px-3.5 in-[data-theme='light']:bg-black/[0.02]">
            {(eligibility?.checks ?? []).map((chk) => (
              <li
                key={chk.id}
                className="flex items-center justify-between gap-3 py-2.5 text-[12.5px]"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className={cn(
                      "grid h-4 w-4 shrink-0 place-items-center rounded-full",
                      chk.passed
                        ? "bg-gold/20 text-gold"
                        : "bg-white/[0.06] text-faint in-[data-theme='light']:bg-black/[0.07]",
                    )}
                    aria-hidden
                  >
                    {chk.passed ? (
                      <CheckIcon className="h-2.5 w-2.5" />
                    ) : (
                      <span className="h-1 w-1 rounded-full bg-current" />
                    )}
                  </span>
                  <span className={cn("truncate", chk.passed ? "text-ink" : "text-muted")}>
                    {chk.label}
                  </span>
                </div>
                <span className="shrink-0 tabular-nums text-[12px] text-faint">
                  {chk.current} · {chk.required}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Apple-style Payout Request Card */}
        <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">
              Request Payout
            </h3>
            <span className="text-[12px] text-faint tabular-nums">
              Available <b className="text-ink">{formatMoney(maxAvail)}</b>
            </span>
          </div>

          <div className="mt-4">
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[20px] font-semibold text-faint">
                $
              </span>
              <input
                type="number"
                min={policy.minPayoutUsd}
                max={maxAvail}
                step="0.01"
                disabled={!eligibility?.eligible || busy}
                value={amountInput}
                placeholder={maxAvail > 0 ? String(maxAvail) : "0"}
                onChange={(e) => setAmountInput(e.target.value)}
                className="h-14 w-full rounded-[14px] border border-line bg-white/[0.04] pl-9 pr-4 text-[22px] font-semibold tracking-tight text-ink tabular-nums outline-none transition focus:border-gold disabled:opacity-45 in-[data-theme='light']:bg-black/[0.03]"
              />
            </div>

            <div className="mt-2.5 flex items-center gap-2">
              {[
                { label: `Min (${formatMoney(policy.minPayoutUsd)})`, val: policy.minPayoutUsd },
                { label: "50%", val: Math.round((maxAvail / 2) * 100) / 100 },
                { label: "Max", val: maxAvail },
              ].map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  disabled={!eligibility?.eligible || maxAvail <= 0}
                  onClick={() => setAmountInput(String(preset.val))}
                  className="flex-1 rounded-full border border-line bg-white/[0.03] py-1.5 text-[12px] font-medium text-muted transition hover:border-gold/40 hover:text-ink disabled:opacity-35 in-[data-theme='light']:bg-black/[0.03]"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 divide-y divide-line-soft rounded-[14px] border border-line-soft bg-white/[0.02] px-3.5 text-[12.5px] in-[data-theme='light']:bg-black/[0.02]">
            <div className="flex justify-between py-2.5">
              <span className="text-muted">Your payout ({splitPct}%)</span>
              <span className="font-semibold text-gold tabular-nums">{formatMoney(estNet)}</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-muted">Firm share ({100 - splitPct}%)</span>
              <span className="text-ink tabular-nums">{formatMoney(estFirmCut)}</span>
            </div>
            <div className="flex justify-between py-2.5">
              <span className="text-muted">Balance after</span>
              <span className="font-medium text-ink tabular-nums">{formatMoney(postBalance)}</span>
            </div>
          </div>

          {feedback && (
            <p
              className={cn(
                "mt-3 rounded-[12px] px-3.5 py-2.5 text-[12.5px]",
                feedback.kind === "ok"
                  ? "border border-gold/30 bg-gold/[0.10] text-gold"
                  : "border border-loss/30 bg-loss/[0.08] text-loss",
              )}
            >
              {feedback.text}
            </p>
          )}

          <button
            type="button"
            disabled={!eligibility?.eligible || busy}
            onClick={handleWithdraw}
            className={cn(btnPrimary, "mt-4 h-11 w-full")}
          >
            {busy
              ? "Processing…"
              : eligibility?.eligible
                ? `Request ${formatMoney(estNet)} Payout`
                : eligibility?.blockingReasons[0] ?? "Payout Locked"}
          </button>
        </section>
      </div>

      {/* Payout History */}
      {account.payouts.length > 0 && (
        <section className="rounded-[20px] border border-line bg-surface/65 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">Payout History</h3>
            <span className="text-[12px] text-faint tabular-nums">
              Net {formatMoney(account.totalWithdrawnNet)} · Firm{" "}
              {formatMoney(account.totalFirmSplitPaid)}
            </span>
          </div>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-[12.5px] tabular-nums">
              <thead className="border-b border-line text-[11px] uppercase tracking-[0.06em] text-faint">
                <tr>
                  <th className="py-2 pr-3 font-medium">#</th>
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 pr-3 font-medium">Gross</th>
                  <th className="py-2 pr-3 font-medium">Split</th>
                  <th className="py-2 pr-3 font-medium text-right">Net</th>
                  <th className="py-2 pr-3 font-medium text-right">Firm</th>
                  <th className="py-2 font-medium text-right">Balance After</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {account.payouts.map((po, idx) => (
                  <tr key={po.id}>
                    <td className="py-2.5 pr-3 text-faint">#{idx + 1}</td>
                    <td className="py-2.5 pr-3 text-ink">{fmtDate(po.requestedAt)}</td>
                    <td className="py-2.5 pr-3 text-ink">{formatMoney(po.grossAmount)}</td>
                    <td className="py-2.5 pr-3 text-muted">
                      {po.profitSplitPct}/{100 - po.profitSplitPct}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-semibold text-gold">
                      +{formatMoney(po.netPayout)}
                    </td>
                    <td className="py-2.5 pr-3 text-right text-muted">
                      {formatMoney(po.firmShare)}
                    </td>
                    <td className="py-2.5 text-right text-ink">{formatMoney(po.balanceAfter)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
