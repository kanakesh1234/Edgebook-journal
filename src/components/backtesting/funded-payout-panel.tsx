"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { getFirmPayoutConfig } from "@/lib/backtesting/payout-simulator/configs";
import {
  computeSessionTradeMetrics,
  evaluateSessionEligibility,
  fmtUsd,
} from "@/lib/backtesting/payout-simulator/session-engine";
import {
  advanceAllRequestsByTimestamp,
  getRemainingStageMs,
  getRequestStatusLabel,
} from "@/lib/backtesting/payout-simulator/lifecycle";
import {
  getActiveOrPaidCount,
  getDeductedGross,
  hasSimulatedFloorLock,
  loadSessionRequests,
  saveSessionRequestsBulk,
} from "@/lib/backtesting/payout-simulator/storage";
import type { SessionPayoutRequest } from "@/lib/backtesting/payout-simulator/types";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import { useBacktest } from "@/lib/backtesting/store";
import {
  buildFundedAccountRulesFromEval,
  resolveFundedCandidates,
} from "@/lib/prop-payout-policies";
import { drawdownTypeLabel } from "@/lib/backtesting/prop-challenge";
import { btn, btnPrimary, Segmented } from "@/components/lab/lab-ui";
import { CheckIcon } from "@/components/ui/icons";
import {
  AlertIcon,
  ArrowsSwapIcon,
  LockIcon,
  NetworkBadge,
  ShieldIcon,
  SparkleIcon,
} from "@/components/backtesting/payout-icons";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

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
    <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-3.5">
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
  onOpenCharts,
}: {
  sessionId: string;
  compact?: boolean;
  onOpenCharts?: () => void;
}) {
  const router = useRouter();
  const config = useBacktest((s) => s.config);
  const status = useBacktest((s) => s.status);
  const account = useBacktest((s) => s.accountState);
  const closedTrades = useBacktest((s) => s.closedTrades);
  const fundedStage = useBacktest((s) => s.fundedStage);
  const promoteToFunded = useBacktest((s) => s.promoteToFunded);
  const syncPayoutRequests = useBacktest((s) => s.syncPayoutRequests);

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

  const [busy, setBusy] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [simRequests, setSimRequests] = useState<SessionPayoutRequest[]>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const hasActiveRequest = useMemo(
    () => simRequests.some((r) => r.outcome === "active"),
    [simRequests],
  );

  // Pre-warm payout flow route so Request payout responds immediately.
  useEffect(() => {
    if (sessionId) {
      router.prefetch(`/backtesting/payout?id=${encodeURIComponent(sessionId)}`);
    }
  }, [router, sessionId]);

  useEffect(() => {
    const sync = () => {
      const now = Date.now();
      const merged = loadSessionRequests(sessionId, fundedStage?.payoutRequests);
      const { requests: advanced, changed } = advanceAllRequestsByTimestamp(merged, now);
      if (changed) {
        saveSessionRequestsBulk(sessionId, advanced);
        void syncPayoutRequests(advanced);
      } else if (
        advanced.length > 0 &&
        (!fundedStage?.payoutRequests || fundedStage.payoutRequests.length < advanced.length)
      ) {
        void syncPayoutRequests(advanced);
      }
      setSimRequests(advanced);
      setNowMs(now);
    };
    sync();
    window.addEventListener("focus", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("focus", sync);
      window.removeEventListener("storage", sync);
    };
  }, [sessionId, fundedStage?.payoutRequests, syncPayoutRequests]);

  // Only tick every 1s when there is an active in-flight payout request.
  useEffect(() => {
    if (!hasActiveRequest) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      const merged = loadSessionRequests(sessionId, fundedStage?.payoutRequests);
      const { requests: advanced, changed } = advanceAllRequestsByTimestamp(merged, now);
      if (changed) {
        saveSessionRequestsBulk(sessionId, advanced);
        void syncPayoutRequests(advanced);
      }
      setSimRequests(advanced);
      setNowMs(now);
    }, 1000);
    return () => window.clearInterval(id);
  }, [hasActiveRequest, sessionId, fundedStage?.payoutRequests, syncPayoutRequests]);

  const firmSimConfig = useMemo(
    () => getFirmPayoutConfig(propRules?.firmId),
    [propRules?.firmId],
  );

  const promoIdx = fundedStage?.promotedTradeIndex ?? 0;
  const scopedTrades = useMemo(
    () => (isFunded ? closedTrades.slice(promoIdx) : closedTrades),
    [isFunded, closedTrades, promoIdx],
  );

  const deductedGross = useMemo(() => getDeductedGross(simRequests), [simRequests]);
  const simCount = useMemo(() => getActiveOrPaidCount(simRequests), [simRequests]);
  const floorLockedBySim = useMemo(
    () => Boolean(account?.floorLocked) || hasSimulatedFloorLock(simRequests),
    [account?.floorLocked, simRequests],
  );

  const resolvedRules = useMemo(() => {
    if (!firmSimConfig || !config || !propRules) return null;
    const purchaseSplit =
      propRules.payoutPolicy?.profitSplitPct && propRules.payoutPolicy.profitSplitPct > 0
        ? propRules.payoutPolicy.profitSplitPct
        : null;
    return firmSimConfig.resolveRules({
      planName: propRules.planName ?? "",
      sizeLabel: propRules.sizeLabel ?? `$${Math.round(config.startingBalance / 1000)}K`,
      startingBalance: config.startingBalance,
      maxDrawdown: propRules.maxDrawdown ?? 0,
      purchaseSplitPct: purchaseSplit,
      payoutCountCompleted: (account?.payouts.length ?? 0) + simCount,
      floorAlreadyLocked: floorLockedBySim,
    });
  }, [firmSimConfig, config, propRules, account?.payouts.length, simCount, floorLockedBySim]);

  const isFailed = isSessionFailed(status, account);

  const simMetrics = useMemo(() => {
    if (!config || !account || !resolvedRules) return null;
    const currentMll = floorLockedBySim
      ? resolvedRules.mllAfterPayout
      : account.drawdownThreshold ?? resolvedRules.initialMllFloor;
    const extraWithdrawn = Math.max(0, deductedGross - (account.totalWithdrawnGross ?? 0));
    return computeSessionTradeMetrics({
      trades: scopedTrades,
      startingBalance: config.startingBalance,
      currentBalance: account.balance,
      currentEquity: account.equity,
      currentMllFloor: currentMll,
      floorLocked: floorLockedBySim,
      minDayProfitUsd: resolvedRules.minDayProfitUsd,
      withdrawnGrossSoFar: extraWithdrawn,
    });
  }, [config, account, resolvedRules, scopedTrades, floorLockedBySim, deductedGross]);

  const simEligibility = useMemo(() => {
    if (!resolvedRules || !simMetrics) return null;
    return evaluateSessionEligibility({
      rules: resolvedRules,
      metrics: simMetrics,
      payoutCountCompleted: (account?.payouts.length ?? 0) + simCount,
      selectedMethod: firmSimConfig?.methods[0] ?? null,
      breached: isFailed,
    });
  }, [resolvedRules, simMetrics, account?.payouts.length, simCount, firmSimConfig, isFailed]);

  if (!config || config.accountType !== "prop" || !propRules || !account) {
    return null;
  }

  // 1. Evaluation Passed — Ready to Promote to Funded Stage
  if (isEvalPassed && previewFunded) {
    const fr = previewFunded.rules;
    const fp = previewFunded.payoutPolicy;
    return (
      <section className="rounded-[24px] border border-gold/30 bg-gold/[0.04] p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-gold/30 bg-gold/[0.10] px-3 py-1 text-[11.5px] font-semibold text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              Evaluation Passed
            </span>
            <h2 className="mt-2.5 text-[18px] font-semibold tracking-tight text-ink">
              Promote to {propRules.firmName ?? "Funded"} {fr.planName ?? "Funded"}
            </h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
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
            value={`${fp.profitSplitPct}/${100 - fp.profitSplitPct}`}
          />
          <RuleBox
            label="Buffer"
            value={fp.bufferUsd > 0 ? formatMoney(fp.bufferUsd) : "None"}
          />
          <RuleBox
            label="Min Payout"
            value={fp.minPayoutUsd > 0 ? formatMoney(fp.minPayoutUsd) : "No min"}
          />
        </div>
      </section>
    );
  }

  // 2. Evaluation still in progress — Single clean summary card
  if (!isFunded) {
    const fallbackBal = Math.max(0, Math.round((account.balance - deductedGross) * 100) / 100);
    const displayBalance = simMetrics ? simMetrics.balance : fallbackBal;
    const displayAvail = simEligibility
      ? simEligibility.withdrawableGrossMax
      : Math.max(0, Math.round(((account.payoutEligibility?.withdrawableGrossMax ?? 0) - deductedGross) * 100) / 100);
    const displayFloor = simMetrics
      ? simMetrics.currentMllFloor
      : account.drawdownThreshold ?? startingBalance - propRules.maxDrawdown;
    const eligible = simEligibility ? simEligibility.eligible : false;
    const lockReason =
      simEligibility?.blockingReasons[0] ??
      (account.consistencyViolated
        ? `${propRules.consistencyRule?.maxDailyProfitPct}% consistency rule required.`
        : "Complete evaluation to unlock payouts.");
    const totalHistoryCount = simRequests.length + account.payouts.length;

    return (
      <div className="space-y-4">
        <section className="rounded-[28px] border border-line bg-[var(--card-panel-bg)] p-6 shadow-[var(--shadow-lift)] backdrop-blur-xl dark:border-white/[0.08] dark:shadow-[0_24px_64px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-8">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12.5px] font-medium text-muted">
              {[propRules.firmName, propRules.planName, propRules.sizeLabel].filter(Boolean).join(" · ")}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.09] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-gold">
              <span className="h-1.5 w-1.5 rounded-full bg-gold" />
              SIMULATED
            </span>
          </div>

          <div className="mt-6">
            <span className="text-[11px] font-medium uppercase tracking-[0.09em] text-faint">
              Balance
            </span>
            <p className="mt-1.5 text-[42px] font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums sm:text-[48px]">
              {fmtUsd(displayBalance)}
            </p>
          </div>

          <div className="mt-7 grid grid-cols-2 gap-4 border-t border-line-soft pt-6 dark:border-white/[0.07]">
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                <SparkleIcon className="h-3.5 w-3.5 text-gold" />
                Available to withdraw
              </span>
              <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.02em] text-gold tabular-nums">
                {fmtUsd(displayAvail)}
              </p>
            </div>
            <div>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                <ShieldIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />
                Drawdown floor
              </span>
              <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.02em] text-ink tabular-nums">
                {fmtUsd(displayFloor)}
              </p>
            </div>
          </div>

          <div className="mt-7 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              {eligible ? (
                <Link
                  href={`/backtesting/payout?id=${encodeURIComponent(sessionId)}`}
                  prefetch
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111] shadow-[0_8px_24px_rgba(226,184,102,0.28)] transition hover:brightness-105 active:scale-[0.98]"
                >
                  Request payout
                </Link>
              ) : (
                <button
                  type="button"
                  disabled
                  className="inline-flex h-11 cursor-not-allowed items-center gap-2 rounded-full border border-line bg-[var(--inset-bg)] px-6 text-[13.5px] font-semibold text-muted dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-faint"
                >
                  <LockIcon className="h-3.5 w-3.5" />
                  Request payout
                </button>
              )}
              {!eligible && (
                <p className="text-[12.5px] text-[var(--tone-rose)]">{lockReason}</p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="text-[13px] font-medium text-muted transition hover:text-ink"
            >
              History{totalHistoryCount > 0 ? ` (${totalHistoryCount})` : ""}
            </button>
          </div>
        </section>

        {historyOpen && (
          <HistoryDrawer
            sessionId={sessionId}
            simRequests={simRequests}
            sessionPayouts={account.payouts}
            firmSimConfig={firmSimConfig}
            nowMs={nowMs}
          />
        )}
      </div>
    );
  }

  // 3. Funded Stage Active — Minimalist Apple Summary Card
  const fallbackBal = Math.max(0, Math.round((account.balance - deductedGross) * 100) / 100);
  const displayBalance = simMetrics ? simMetrics.balance : fallbackBal;
  const displayAvail = simEligibility
    ? simEligibility.withdrawableGrossMax
    : Math.max(
        0,
        Math.round(((account.payoutEligibility?.withdrawableGrossMax ?? 0) - deductedGross) * 100) / 100,
      );
  const displayFloor = simMetrics
    ? simMetrics.currentMllFloor
    : account.drawdownThreshold ?? startingBalance - propRules.maxDrawdown;

  const eligible = simEligibility
    ? simEligibility.eligible
    : Boolean(account.payoutEligibility?.eligible) && displayAvail > 0;
  const lockReason =
    simEligibility?.blockingReasons[0] ??
    account.payoutEligibility?.blockingReasons[0] ??
    "Not eligible for payout yet.";

  const totalHistoryCount = simRequests.length + account.payouts.length;

  return (
    <div className="space-y-4">
      <section className="rounded-[28px] border border-line bg-[var(--card-panel-bg)] p-6 shadow-[var(--shadow-lift)] backdrop-blur-xl dark:border-white/[0.08] dark:shadow-[0_24px_64px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-8">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12.5px] font-medium text-muted">
            {[propRules.firmName, propRules.planName, propRules.sizeLabel].filter(Boolean).join(" · ")}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.09] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-gold">
            <span className="h-1.5 w-1.5 rounded-full bg-gold" />
            SIMULATED
          </span>
        </div>

        {/* Large Balance */}
        <div className="mt-6">
          <span className="text-[11px] font-medium uppercase tracking-[0.09em] text-faint">
            Balance
          </span>
          <p className="mt-1.5 text-[42px] font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums sm:text-[48px]">
            {fmtUsd(displayBalance)}
          </p>
        </div>

        {/* Available to withdraw & Drawdown floor */}
        <div className="mt-7 grid grid-cols-2 gap-4 border-t border-line-soft pt-6 dark:border-white/[0.07]">
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
              <SparkleIcon className="h-3.5 w-3.5 text-gold" />
              Available to withdraw
            </span>
            <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.02em] text-gold tabular-nums">
              {fmtUsd(displayAvail)}
            </p>
          </div>
          <div>
            <span className="inline-flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
              <ShieldIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />
              Drawdown floor
            </span>
            <p className="mt-1.5 text-[22px] font-semibold tracking-[-0.02em] text-ink tabular-nums">
              {fmtUsd(displayFloor)}
            </p>
          </div>
        </div>

        {/* Single primary Request payout button + History link */}
        <div className="mt-7 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-2">
            {eligible ? (
              <Link
                href={`/backtesting/payout?id=${encodeURIComponent(sessionId)}`}
                prefetch
                className="inline-flex h-11 items-center gap-2 rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111] shadow-[0_8px_24px_rgba(226,184,102,0.28)] transition hover:brightness-105 active:scale-[0.98]"
              >
                Request payout
              </Link>
            ) : (
              <button
                type="button"
                disabled
                className="inline-flex h-11 cursor-not-allowed items-center gap-2 rounded-full border border-line bg-[var(--inset-bg)] px-6 text-[13.5px] font-semibold text-muted dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-faint"
              >
                <LockIcon className="h-3.5 w-3.5" />
                Request payout
              </button>
            )}
            {!eligible && (
              <p className="text-[12.5px] text-[var(--tone-rose)]">{lockReason}</p>
            )}
          </div>

          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="text-[13px] font-medium text-muted transition hover:text-ink"
          >
            History{totalHistoryCount > 0 ? ` (${totalHistoryCount})` : ""}
          </button>
        </div>
      </section>

      <AnimatePresence>
        {historyOpen && (
          <HistoryDrawer
            sessionId={sessionId}
            simRequests={simRequests}
            sessionPayouts={account.payouts}
            firmSimConfig={firmSimConfig}
            nowMs={nowMs}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function HistoryDrawer({
  sessionId,
  simRequests,
  sessionPayouts,
  firmSimConfig,
  nowMs,
}: {
  sessionId: string;
  simRequests: SessionPayoutRequest[];
  sessionPayouts: {
    id: string;
    requestedAt: number;
    grossAmount: number;
    netPayout: number;
    balanceAfter: number;
  }[];
  firmSimConfig: ReturnType<typeof getFirmPayoutConfig>;
  nowMs: number;
}) {
  const empty = simRequests.length === 0 && sessionPayouts.length === 0;
  return (
    <motion.section
      initial={{ opacity: 0, y: -6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={{ type: "spring", stiffness: 420, damping: 32 }}
      className="rounded-[24px] border border-line bg-[var(--card-panel-bg)] p-5 shadow-[var(--shadow-rest)] backdrop-blur-xl dark:border-white/[0.07] dark:shadow-[0_16px_40px_rgba(0,0,0,0.35)] sm:p-6"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold uppercase tracking-[0.08em] text-faint">
          Payout History
        </span>
      </div>

      {empty ? (
        <p className="mt-4 text-[13px] text-faint">No payouts yet.</p>
      ) : (
        <ul className="mt-3 divide-y divide-line-soft dark:divide-white/[0.06]">
          {simRequests.map((r) => {
            const remMs = getRemainingStageMs(r, nowMs);
            const remSecs = Math.ceil(remMs / 1000);
            const remFormatted =
              remSecs >= 3600
                ? `${Math.floor(remSecs / 3600)}h ${Math.floor((remSecs % 3600) / 60)}m`
                : remSecs >= 60
                  ? `${Math.floor(remSecs / 60)}m ${remSecs % 60}s`
                  : `${remSecs}s`;
            const baseLabel = getRequestStatusLabel(r);
            const statusLabel =
              r.outcome === "denied"
                ? r.denialReason
                  ? `${baseLabel} · ${r.denialReason}`
                  : baseLabel
                : r.outcome === "paid"
                  ? "Paid"
                  : `${baseLabel}${remMs > 0 ? ` · ${remFormatted}` : ""}`;

            return (
              <li key={r.id}>
                <Link
                  href={`/backtesting/payout?id=${encodeURIComponent(sessionId)}&req=${encodeURIComponent(r.id)}`}
                  className="group flex items-center justify-between gap-3 py-3 transition hover:opacity-100"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={cn(
                        "grid h-8 w-8 shrink-0 place-items-center rounded-xl",
                        r.outcome === "paid"
                          ? "bg-emerald-400/15 text-emerald-400"
                          : r.outcome === "denied"
                            ? "bg-rose-400/15 text-rose-400"
                            : "bg-gold/15 text-gold",
                      )}
                    >
                      {r.outcome === "paid" ? (
                        <CheckIcon className="h-4 w-4" />
                      ) : r.outcome === "denied" ? (
                        <AlertIcon className="h-4 w-4" />
                      ) : (
                        <ArrowsSwapIcon className="h-4 w-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-ink tabular-nums">
                          {fmtUsd(r.traderNetUsd)}
                        </span>
                        <span className="text-[11.5px] text-faint tabular-nums">
                          ({fmtUsd(r.grossAmount)} gross)
                        </span>
                        {r.cryptoCurrency && (
                          <span className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[10.5px] text-muted">
                            <NetworkBadge id={r.cryptoCurrency} size="sm" />
                            {r.cryptoCurrency}
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 truncate text-[11.5px] text-faint">
                        {statusLabel}
                      </p>
                    </div>
                  </div>
                  <span
                    className={cn(
                      "shrink-0 text-[12px] font-medium transition group-hover:translate-x-0.5",
                      r.outcome === "denied"
                        ? "text-rose-300"
                        : r.outcome === "paid"
                          ? "text-emerald-400"
                          : "text-gold",
                    )}
                  >
                    {r.outcome === "active" ? "Track →" : "View →"}
                  </span>
                </Link>
              </li>
            );
          })}

          {sessionPayouts.map((po) => (
            <li key={po.id} className="flex items-center justify-between gap-3 py-3 text-[13px]">
              <div className="flex items-center gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-emerald-400/15 text-emerald-400">
                  <CheckIcon className="h-4 w-4" />
                </span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-ink tabular-nums">
                      {formatMoney(po.netPayout)}
                    </span>
                    <span className="text-[11.5px] text-faint tabular-nums">
                      ({formatMoney(po.grossAmount)} gross)
                    </span>
                  </div>
                  <p className="text-[11.5px] text-faint">{fmtDate(po.requestedAt)}</p>
                </div>
              </div>
              <span className="text-[12px] font-medium text-emerald-400">Paid</span>
            </li>
          ))}
        </ul>
      )}
    </motion.section>
  );
}
