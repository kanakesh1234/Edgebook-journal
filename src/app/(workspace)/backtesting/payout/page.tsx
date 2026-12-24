"use client";

import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { useBacktest } from "@/lib/backtesting/store";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import { getFirmPayoutConfig } from "@/lib/backtesting/payout-simulator/configs";
import {
  advanceAllRequestsByTimestamp,
  fastForwardRequestOneStage,
  findDuplicateRequest,
  getRemainingStageMs,
  getRequestStatusLabel,
  getStageDefs,
  markRequestDenied,
  PAYOUT_STAGES,
} from "@/lib/backtesting/payout-simulator/lifecycle";
import {
  computePayoutMath,
  computeSessionTradeMetrics,
  evaluateSessionEligibility,
  fmtUsd,
} from "@/lib/backtesting/payout-simulator/session-engine";
import {
  getActiveOrPaidCount,
  getDeductedGross,
  hasSimulatedFloorLock,
  loadSessionRequests,
  saveSessionRequest,
  saveSessionRequestsBulk,
  saveSessionRequestWithStatus,
} from "@/lib/backtesting/payout-simulator/storage";
import type {
  PayoutMood,
  SessionPayoutRequest,
} from "@/lib/backtesting/payout-simulator/types";
import {
  AlertIcon,
  ArrowsSwapIcon,
  BankIcon,
  FastForwardIcon,
  LockIcon,
  MOOD_META,
  NetworkBadge,
  ShieldIcon,
  SparkleIcon,
  WalletIcon,
} from "@/components/backtesting/payout-icons";
import { CheckIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

const MOOD_LIST: PayoutMood[] = ["calm", "confident", "relieved", "anxious", "impatient"];
const STEP_SPRING = { type: "spring" as const, stiffness: 380, damping: 32, mass: 0.9 };

type FlowStep = "amount" | "method" | "confirm" | "status";
const FLOW_STEPS: { id: FlowStep; label: string }[] = [
  { id: "amount", label: "Amount" },
  { id: "method", label: "Method" },
  { id: "confirm", label: "Confirm" },
  { id: "status", label: "Status" },
];

function shortAddr(addr?: string): string {
  if (!addr) return "";
  const t = addr.trim();
  if (t.length <= 14) return t;
  return `${t.slice(0, 8)}…${t.slice(-4)}`;
}

function formatRemainingShort(ms: number): string {
  if (ms <= 0) return "Advancing…";
  const totalSec = Math.ceil(ms / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours >= 24) {
    const days = Math.floor(hours / 24);
    const remH = hours % 24;
    return `${days}d ${remH}h`;
  }
  if (hours > 0) return `${hours}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function formatClockTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function PayoutPageInner() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("id") ?? "";
  const queryAmount = searchParams.get("amount");
  const queryStart = searchParams.get("start");
  const queryReqId = searchParams.get("req");

  const config = useBacktest((s) => s.config);
  const storeSessionId = useBacktest((s) => s.sessionId);
  const status = useBacktest((s) => s.status);
  const account = useBacktest((s) => s.accountState);
  const closedTrades = useBacktest((s) => s.closedTrades);
  const fundedStage = useBacktest((s) => s.fundedStage);
  const loadSession = useBacktest((s) => s.loadSession);
  const syncPayoutRequests = useBacktest((s) => s.syncPayoutRequests);

  const alreadyLoaded = Boolean(
    sessionId &&
      useBacktest.getState().sessionId === sessionId &&
      useBacktest.getState().config,
  );
  const [loading, setLoading] = useState(!alreadyLoaded);
  const [notFound, setNotFound] = useState(false);

  const [stepIdx, setStepIdx] = useState(0);
  const [stepDir, setStepDir] = useState(1);
  const [amountInput, setAmountInput] = useState("");
  const [methodId, setMethodId] = useState("");
  const [cryptoCurrencyId, setCryptoCurrencyId] = useState("");
  const [simAddress, setSimAddress] = useState("");
  const [mood, setMood] = useState<PayoutMood>("calm");
  const [whyText, setWhyText] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);

  const [requests, setRequests] = useState<SessionPayoutRequest[]>([]);
  const [activeRequestId, setActiveRequestId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedBreachId, setSelectedBreachId] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const queryInitDoneRef = useRef(false);
  const submittingRef = useRef(false);
  const attemptKeyRef = useRef<string>(`att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const goStep = (next: number) => {
    setStepDir(next >= stepIdx ? 1 : -1);
    setStepIdx(next);
  };

  const replaceUrlReq = (sid: string, reqId: string | null) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    url.searchParams.set("id", sid);
    if (reqId) {
      url.searchParams.set("req", reqId);
    } else {
      url.searchParams.delete("req");
    }
    url.searchParams.delete("amount");
    url.searchParams.delete("start");
    window.history.replaceState(null, "", url.pathname + url.search);
  };

  useEffect(() => {
    if (!sessionId) {
      setLoading(false);
      setNotFound(true);
      return;
    }
    let alive = true;
    const isReady = () => {
      const st = useBacktest.getState();
      return st.sessionId === sessionId && Boolean(st.config);
    };
    if (!isReady()) setLoading(true);
    setNotFound(false);
    queryInitDoneRef.current = false;
    void (async () => {
      if (!isReady()) {
        await loadSession(sessionId);
      }
      if (!alive) return;
      const st = useBacktest.getState();
      const loaded = st.sessionId === sessionId && Boolean(st.config);
      setNotFound(!loaded);
      if (loaded) {
        const persisted = st.fundedStage?.payoutRequests;
        const merged = loadSessionRequests(sessionId, persisted);
        const { requests: caughtUp, changed } = advanceAllRequestsByTimestamp(merged, Date.now());
        if (changed) {
          saveSessionRequestsBulk(sessionId, caughtUp);
          void syncPayoutRequests(caughtUp);
        }
        setRequests(caughtUp);
      }
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [sessionId, loadSession, syncPayoutRequests]);

  const hasActiveRequest = useMemo(
    () => requests.some((r) => r.outcome === "active"),
    [requests],
  );

  // Only tick every 1s when an active payout countdown is running.
  useEffect(() => {
    if (!hasActiveRequest) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasActiveRequest]);

  // Re-sync from storage on window focus or cross-tab storage event
  useEffect(() => {
    if (!sessionId) return;
    const onSync = () => {
      const persisted = useBacktest.getState().fundedStage?.payoutRequests;
      const merged = loadSessionRequests(sessionId, persisted);
      const { requests: caughtUp, changed } = advanceAllRequestsByTimestamp(merged, Date.now());
      if (changed) {
        saveSessionRequestsBulk(sessionId, caughtUp);
        void syncPayoutRequests(caughtUp);
      }
      setRequests(caughtUp);
    };
    window.addEventListener("focus", onSync);
    window.addEventListener("storage", onSync);
    return () => {
      window.removeEventListener("focus", onSync);
      window.removeEventListener("storage", onSync);
    };
  }, [sessionId, syncPayoutRequests]);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, [menuOpen]);

  const propRules = config?.propRules ?? null;
  const firmConfig = useMemo(
    () => getFirmPayoutConfig(propRules?.firmId),
    [propRules?.firmId],
  );

  const isFunded = Boolean(fundedStage?.promoted) || account?.stage === "funded";
  const promoIdx = fundedStage?.promotedTradeIndex ?? 0;
  const scopedTrades = useMemo(
    () => (isFunded ? closedTrades.slice(promoIdx) : closedTrades),
    [isFunded, closedTrades, promoIdx],
  );

  // Deduct ALL unique non-denied requests (both active/processing and paid) exactly once
  const deductedGross = useMemo(() => getDeductedGross(requests), [requests]);
  const simCount = useMemo(() => getActiveOrPaidCount(requests), [requests]);
  const floorLockedBySim = useMemo(
    () => Boolean(account?.floorLocked) || hasSimulatedFloorLock(requests),
    [account?.floorLocked, requests],
  );

  const resolvedRules = useMemo(() => {
    if (!firmConfig || !config || !propRules) return null;
    const purchaseSplit =
      propRules.payoutPolicy?.profitSplitPct && propRules.payoutPolicy.profitSplitPct > 0
        ? propRules.payoutPolicy.profitSplitPct
        : null;
    return firmConfig.resolveRules({
      planName: propRules.planName ?? "",
      sizeLabel: propRules.sizeLabel ?? `$${Math.round(config.startingBalance / 1000)}K`,
      startingBalance: config.startingBalance,
      maxDrawdown: propRules.maxDrawdown ?? 0,
      purchaseSplitPct: purchaseSplit,
      payoutCountCompleted: (account?.payouts.length ?? 0) + simCount,
      floorAlreadyLocked: floorLockedBySim,
    });
  }, [firmConfig, config, propRules, account?.payouts.length, simCount, floorLockedBySim]);

  const isFailed = isSessionFailed(status, account);

  const metrics = useMemo(() => {
    if (!config || !account || !resolvedRules) return null;
    const currentMll = floorLockedBySim
      ? resolvedRules.mllAfterPayout
      : account.drawdownThreshold ?? resolvedRules.initialMllFloor;
    const alreadyDeducted = account.totalWithdrawnGross ?? 0;
    const extraWithdrawn = Math.max(0, deductedGross - alreadyDeducted);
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

  const selectedMethod = useMemo(() => {
    if (!firmConfig) return null;
    return firmConfig.methods.find((m) => m.id === methodId) ?? firmConfig.methods[0] ?? null;
  }, [firmConfig, methodId]);

  useEffect(() => {
    if (firmConfig && !methodId && firmConfig.methods[0]) {
      setMethodId(firmConfig.methods[0].id);
    }
  }, [firmConfig, methodId]);

  const selectedCurrency = useMemo(() => {
    const list = selectedMethod?.supportedCurrencies;
    if (!list || list.length === 0) return null;
    return list.find((c) => c.id === cryptoCurrencyId) ?? list[0]!;
  }, [selectedMethod, cryptoCurrencyId]);

  useEffect(() => {
    if (selectedMethod?.supportedCurrencies?.length && !cryptoCurrencyId) {
      setCryptoCurrencyId(selectedMethod.supportedCurrencies[0]!.id);
    }
  }, [selectedMethod, cryptoCurrencyId]);

  const usualRisk = useMemo(() => {
    if (!metrics || !resolvedRules) return 0;
    return metrics.avgLossUsd > 0
      ? Math.round(metrics.avgLossUsd)
      : Math.max(10, Math.round(resolvedRules.initialMaxDrawdown * 0.1));
  }, [metrics, resolvedRules]);

  const eligibility = useMemo(() => {
    if (!resolvedRules || !metrics) return null;
    return evaluateSessionEligibility({
      rules: resolvedRules,
      metrics,
      payoutCountCompleted: (account?.payouts.length ?? 0) + simCount,
      selectedMethod,
      breached: isFailed,
    });
  }, [resolvedRules, metrics, account?.payouts.length, simCount, selectedMethod, isFailed]);

  const effectiveGross = useMemo(() => {
    if (!eligibility) return 0;
    const trimmed = amountInput.trim();
    if (trimmed === "") return 0;
    const n = Number(trimmed);
    return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0;
  }, [amountInput, eligibility]);

  const mathPreview = useMemo(() => {
    if (!resolvedRules || !metrics) return null;
    return computePayoutMath({
      rules: resolvedRules,
      metrics,
      grossAmountInput: effectiveGross,
      usualRiskPerTrade: usualRisk,
    });
  }, [resolvedRules, metrics, effectiveGross, usualRisk]);

  const activeRequest = useMemo(
    () => requests.find((r) => r.id === activeRequestId) ?? null,
    [requests, activeRequestId],
  );

  const latestInFlight = useMemo(
    () => requests.find((r) => r.outcome === "active") ?? null,
    [requests],
  );

  // Initialize from deep-link params or pre-fill available max
  useEffect(() => {
    if (loading || !firmConfig || !eligibility || queryInitDoneRef.current) return;
    queryInitDoneRef.current = true;
    if (queryReqId) {
      const existing = requests.find((r) => r.id === queryReqId);
      if (existing) {
        setActiveRequestId(existing.id);
        setStepIdx(3);
        return;
      }
    }
    if (queryAmount) {
      const parsed = Number(queryAmount);
      if (Number.isFinite(parsed) && parsed > 0) {
        const clamped = Math.min(eligibility.withdrawableGrossMax, parsed);
        setAmountInput(String(Math.round(clamped * 100) / 100));
        if (queryStart === "method" && eligibility.eligible && clamped >= eligibility.withdrawableGrossMin) {
          setStepIdx(1);
        }
        return;
      }
    }
    if (eligibility.withdrawableGrossMax > 0) {
      setAmountInput(String(eligibility.withdrawableGrossMax));
    }
  }, [loading, firmConfig, eligibility, requests, queryReqId, queryAmount, queryStart]);

  // Auto-advance ALL active requests in this session when saved timestamps elapse
  useEffect(() => {
    if (!sessionId || requests.length === 0) return;
    if (!requests.some((r) => r.outcome === "active")) return;
    const { requests: next, changed } = advanceAllRequestsByTimestamp(requests, nowMs);
    if (changed) {
      saveSessionRequestsBulk(sessionId, next);
      setRequests(next);
      void syncPayoutRequests(next);
    }
  }, [nowMs, requests, sessionId, syncPayoutRequests]);

  if (loading) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="h-6 w-32 animate-pulse rounded-full bg-white/[0.06]" />
        <div className="mt-6 h-72 animate-pulse rounded-[28px] bg-white/[0.03]" />
      </div>
    );
  }

  if (notFound || !config || !storeSessionId || !account) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-[20px] font-semibold text-ink">Session not found</h1>
        <Link
          href="/backtesting"
          className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111]"
        >
          Back to Backtesting
        </Link>
      </div>
    );
  }

  if (config.accountType !== "prop" || !propRules) {
    return (
      <div className="mx-auto max-w-md px-4 py-20 text-center">
        <h1 className="text-[20px] font-semibold text-ink">Prop payouts only</h1>
        <Link
          href={`/backtesting/detail?id=${storeSessionId}`}
          className="mt-5 inline-flex h-11 items-center justify-center rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111]"
        >
          Back to Session
        </Link>
      </div>
    );
  }

  if (!firmConfig || !resolvedRules || !metrics || !eligibility || !mathPreview) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="flex items-center justify-between">
          <Link
            href={`/backtesting/detail?id=${storeSessionId}`}
            className="text-[13px] font-medium text-muted transition hover:text-ink"
          >
            ← {config.sessionName || "Session"}
          </Link>
          <span className="rounded-full border border-gold/30 bg-gold/[0.09] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-gold">
            SIMULATED
          </span>
        </div>
        <section className="mt-8 rounded-[28px] border border-line bg-[var(--card-panel-bg)] p-8 text-center shadow-[var(--shadow-lift)] dark:border-white/[0.08]">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-amber-400/[0.12] text-amber-300">
            <LockIcon className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-[19px] font-semibold text-ink">
            {propRules.firmName ?? "Firm"} rules not verified yet
          </h1>
          <Link
            href={`/backtesting/detail?id=${storeSessionId}`}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111]"
          >
            Back to Session
          </Link>
        </section>
      </div>
    );
  }

  if (isFailed && !queryReqId) {
    return (
      <div className="mx-auto max-w-xl px-4 py-14">
        <div className="flex items-center justify-between">
          <Link
            href={`/backtesting/detail?id=${storeSessionId}`}
            className="text-[13px] font-medium text-muted transition hover:text-ink"
          >
            ← {config.sessionName || "Session"}
          </Link>
          <span className="rounded-full border border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-[var(--tone-rose)]">
            FAILED
          </span>
        </div>
        <section className="mt-8 rounded-[28px] border border-[var(--tone-rose-border)] bg-[var(--card-panel-bg)] p-8 text-center shadow-[var(--shadow-lift)]">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]">
            <AlertIcon className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-[20px] font-semibold text-ink">Challenge failed</h1>
          <p className="mt-2 text-[13px] text-muted">
            {account.breachInfo?.reason ?? "Payouts are disabled on failed sessions."}
          </p>
          <Link
            href={`/backtesting/detail?id=${storeSessionId}`}
            className="mt-6 inline-flex h-11 items-center justify-center rounded-full bg-gold px-6 text-[13.5px] font-semibold text-[#111]"
          >
            Back to Session
          </Link>
        </section>
      </div>
    );
  }

  const currentStep = FLOW_STEPS[stepIdx] ?? FLOW_STEPS[0]!;

  const amountError: string | null = !eligibility.eligible
    ? eligibility.blockingReasons[0] ?? "Not eligible for payout."
    : effectiveGross <= 0
      ? "Enter an amount."
      : effectiveGross < eligibility.withdrawableGrossMin
        ? `Minimum payout is ${fmtUsd(eligibility.withdrawableGrossMin)}.`
        : effectiveGross > eligibility.withdrawableGrossMax + 0.005
          ? `Exceeds available ${fmtUsd(eligibility.withdrawableGrossMax)}.`
          : mathPreview.wouldBreach
            ? `Would breach ${fmtUsd(mathPreview.mllAfter)} floor.`
            : null;

  const isAmountValid = amountError === null;
  const isMethodValid = !selectedMethod?.isCrypto || simAddress.trim().length >= 6;
  const canConfirm =
    !submitting &&
    isAmountValid &&
    isMethodValid &&
    !mathPreview.wouldBreach &&
    !mathPreview.belowBuffer;

  const handleSubmitRequest = () => {
    if (submittingRef.current || !canConfirm || !selectedMethod) return;
    submittingRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const now = Date.now();
      const latestStored = loadSessionRequests(
        storeSessionId,
        useBacktest.getState().fundedStage?.payoutRequests,
      );

      // Block duplicate / double-click submissions
      const dup = findDuplicateRequest(latestStored, {
        sessionId: storeSessionId,
        grossAmount: mathPreview.grossAmount,
        methodId: selectedMethod.id,
        idempotencyKey: attemptKeyRef.current,
        nowMs: now,
      });
      if (dup) {
        setRequests(latestStored);
        setActiveRequestId(dup.id);
        replaceUrlReq(storeSessionId, dup.id);
        goStep(3);
        return;
      }

      const firstStage = PAYOUT_STAGES[0]!;
      const req: SessionPayoutRequest = {
        id: `req-${now}-${Math.random().toString(36).slice(2, 6)}`,
        idempotencyKey: attemptKeyRef.current,
        sessionId: storeSessionId,
        firmId: firmConfig.firmId,
        firmName: firmConfig.firmName,
        planName: resolvedRules.planName,
        sizeLabel: resolvedRules.sizeLabel,
        methodId: selectedMethod.id,
        methodLabel: selectedMethod.label,
        cryptoCurrency:
          selectedMethod.isCrypto && selectedCurrency
            ? `${selectedCurrency.label} (${selectedCurrency.network})`
            : undefined,
        simulatedAddress:
          selectedMethod.isCrypto && simAddress.trim() ? simAddress.trim() : undefined,
        grossAmount: mathPreview.grossAmount,
        traderSplitPct: resolvedRules.traderSplitPct,
        liveFundSplitPct: resolvedRules.liveFundSplitPct,
        firmSplitPct: resolvedRules.firmSplitPct,
        traderNetUsd: mathPreview.traderNetUsd,
        liveFundUsd: mathPreview.liveFundUsd,
        firmShareUsd: mathPreview.firmShareUsd,
        balanceBefore: metrics.balance,
        balanceAfter: mathPreview.balanceAfter,
        mllBefore: metrics.currentMllFloor,
        mllAfter: mathPreview.mllAfter,
        roomBefore: Math.max(0, metrics.balance - metrics.currentMllFloor),
        roomAfter: mathPreview.roomLeft,
        usualRiskPerTrade: usualRisk,
        mood,
        whyThisAmount: whyText.trim() || "—",
        agreedRules: [
          `Split: ${resolvedRules.traderSplitPct}% trader / ${resolvedRules.firmSplitPct}% firm`,
          `Floor after: ${resolvedRules.mllAfterPayoutNote}`,
          `Window: ${resolvedRules.payoutWindowLabel}`,
          `Processing: ${resolvedRules.processingLabel}`,
        ],
        createdAtMs: now,
        stageDurationsMs: PAYOUT_STAGES.map((s) => s.waitMs),
        currentStatusIndex: 0,
        statusEnteredAtMs: now,
        outcome: "active",
        denialLabel: null,
        denialReason: null,
        statusHistory: [{ statusId: firstStage.id, label: firstStage.label, atMs: now }],
      };

      // 1. Save FIRST before any UI or URL transition
      const saveRes = saveSessionRequestWithStatus(req);
      setRequests(saveRes.requests);
      void syncPayoutRequests(saveRes.requests);

      if (!saveRes.ok) {
        setSubmitError(saveRes.error ?? "Local storage was full — saved to session backup.");
      }

      // 2. Persist request ID into the URL without reloading the page
      setActiveRequestId(req.id);
      replaceUrlReq(storeSessionId, req.id);
      goStep(3);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleFastForwardOne = () => {
    if (!activeRequest || activeRequest.outcome !== "active") return;
    const updated = fastForwardRequestOneStage(activeRequest, Date.now());
    const nextList = saveSessionRequest(updated);
    setRequests(nextList);
    void syncPayoutRequests(nextList);
    setMenuOpen(false);
  };

  const handleSimulateDenial = () => {
    if (!activeRequest || activeRequest.outcome !== "active") return;
    const opt =
      resolvedRules.denialOptions.find((d) => d.id === selectedBreachId) ??
      resolvedRules.denialOptions[0]!;
    const updated = markRequestDenied(activeRequest, {
      label: opt.label,
      reason: opt.reason,
      nowMs: Date.now(),
    });
    const nextList = saveSessionRequest(updated);
    setRequests(nextList);
    void syncPayoutRequests(nextList);
    setMenuOpen(false);
  };

  const activeStages = activeRequest ? getStageDefs(activeRequest) : getStageDefs(null);
  const activeStatusDef = activeRequest
    ? activeStages[activeRequest.currentStatusIndex] ?? activeStages[0]!
    : null;
  const remainingWaitMs = activeRequest ? getRemainingStageMs(activeRequest, nowMs) : 0;

  return (
    <div className="relative mx-auto max-w-xl px-4 pb-24 pt-6 sm:px-6">
      {/* Subtle ambient gold glow */}
      <div
        className="pointer-events-none fixed left-1/2 top-24 -z-10 h-64 w-[28rem] -translate-x-1/2 rounded-full opacity-[0.06] blur-[110px]"
        style={{ background: "radial-gradient(circle, #E2B866 0%, transparent 70%)" }}
        aria-hidden
      />

      {/* Top Bar: Back + Rules link (closed by default) + SIMULATED badge */}
      <div className="flex items-center justify-between gap-3">
        <Link
          href={`/backtesting/detail?id=${storeSessionId}`}
          className="group inline-flex items-center gap-1.5 text-[13px] font-medium text-muted transition hover:text-ink"
        >
          <span className="transition-transform group-hover:-translate-x-0.5" aria-hidden>
            ←
          </span>
          {config.sessionName || "Session"}
        </Link>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setRulesOpen((v) => !v)}
            className={cn(
              "text-[12.5px] font-medium transition",
              rulesOpen ? "text-gold" : "text-muted hover:text-ink",
            )}
          >
            Rules
          </button>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.09] px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-gold">
            <span className="h-1.5 w-1.5 rounded-full bg-gold" />
            SIMULATED
          </span>
        </div>
      </div>

      {/* In-flight payout banner if user navigated back to Step 0 while a payout is still active */}
      {currentStep.id !== "status" && latestInFlight && (
        <div className="mt-4 flex items-center justify-between gap-3 rounded-[18px] border border-gold/35 bg-gold/[0.08] px-4 py-3 text-[12.5px]">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-gold" />
            <span className="truncate text-ink">
              Active payout: <b className="tabular-nums">{fmtUsd(latestInFlight.traderNetUsd)}</b> ·{" "}
              <span className="text-gold">{getRequestStatusLabel(latestInFlight)}</span>
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setActiveRequestId(latestInFlight.id);
              replaceUrlReq(storeSessionId, latestInFlight.id);
              goStep(3);
            }}
            className="shrink-0 font-semibold text-gold hover:underline"
          >
            Track →
          </button>
        </div>
      )}

      {/* Collapsible Firm Rules Drawer (closed by default) */}
      <AnimatePresence>
        {rulesOpen && (
          <motion.section
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden"
          >
            <div className="mt-4 rounded-[22px] border border-line bg-[var(--card-panel-bg)] p-5 shadow-[var(--shadow-rest)] dark:border-white/[0.08]">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-ink">
                  {resolvedRules.firmName} · {resolvedRules.planName} · {resolvedRules.sizeLabel}
                </span>
                <button
                  type="button"
                  onClick={() => setRulesOpen(false)}
                  className="text-[12px] text-faint hover:text-ink"
                >
                  Close
                </button>
              </div>
              <ul className="mt-3 divide-y divide-line-soft text-[12.5px] dark:divide-white/[0.06]">
                {eligibility.checks.map((chk) => (
                  <li key={chk.id} className="flex items-center justify-between gap-3 py-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          "grid h-4 w-4 shrink-0 place-items-center rounded-full",
                          !chk.verified
                            ? "bg-amber-400/15 text-amber-300"
                            : chk.passed
                              ? "bg-emerald-400/15 text-emerald-400"
                              : "bg-rose-400/15 text-rose-400",
                        )}
                      >
                        {chk.passed && chk.verified ? (
                          <CheckIcon className="h-2.5 w-2.5" />
                        ) : (
                          <span className="h-1 w-1 rounded-full bg-current" />
                        )}
                      </span>
                      <span className="text-muted">{chk.label}</span>
                    </div>
                    {!chk.verified ? (
                      <span className="rounded-full border border-amber-400/30 bg-amber-400/[0.10] px-2 py-0.5 text-[10px] font-semibold uppercase text-amber-300">
                        unverified
                      </span>
                    ) : (
                      <span className="tabular-nums text-ink">{chk.current}</span>
                    )}
                  </li>
                ))}
                <li className="flex items-center justify-between gap-3 py-2">
                  <span className="text-muted">Split</span>
                  <span className="tabular-nums text-ink">
                    {resolvedRules.traderSplitPct}/{resolvedRules.firmSplitPct}
                  </span>
                </li>
                <li className="flex items-center justify-between gap-3 py-2">
                  <span className="text-muted">Official SLA</span>
                  <span className="text-ink">{resolvedRules.processingLabel}</span>
                </li>
                <li className="flex items-center justify-between gap-3 py-2">
                  <span className="text-muted">Floor after payout</span>
                  <span className="tabular-nums text-ink">{fmtUsd(resolvedRules.mllAfterPayout)}</span>
                </li>
              </ul>
            </div>
          </motion.section>
        )}
      </AnimatePresence>

      {/* Header + 4-Step Progress Dots */}
      <div className="mt-7 flex items-end justify-between gap-4">
        <div>
          <p className="text-[12px] font-medium text-faint">
            {resolvedRules.firmName} · {resolvedRules.planName} · {resolvedRules.sizeLabel}
          </p>
          <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.025em] text-ink">
            {currentStep.label}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 pb-2" aria-label="Step progress">
          {FLOW_STEPS.map((s, i) => {
            const done = i < stepIdx;
            const current = i === stepIdx;
            const clickable = done && currentStep.id !== "status";
            return (
              <button
                key={s.id}
                type="button"
                disabled={!clickable}
                title={s.label}
                onClick={() => clickable && goStep(i)}
                className={cn(
                  "h-1.5 rounded-full transition-all duration-300",
                  current
                    ? "w-7 bg-gold shadow-[0_0_10px_rgba(226,184,102,0.5)]"
                    : done
                      ? "w-2.5 bg-gold/55 hover:bg-gold cursor-pointer"
                      : "w-2 bg-line-strong dark:bg-white/[0.12]",
                )}
              />
            );
          })}
        </div>
      </div>

      {/* Main Card — One Screen Per Step */}
      <div className="mt-6">
        <AnimatePresence mode="wait" initial={false}>
          <motion.section
            key={currentStep.id}
            initial={{ opacity: 0, x: stepDir * 18, scale: 0.99 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: stepDir * -18, scale: 0.99 }}
            transition={STEP_SPRING}
            className="rounded-[28px] border border-line bg-[var(--card-panel-bg)] p-7 shadow-[var(--shadow-lift)] backdrop-blur-xl dark:border-white/[0.08] dark:shadow-[0_24px_64px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)] sm:p-9"
          >
            {/* ==================== 1. AMOUNT ==================== */}
            {currentStep.id === "amount" && (
              <div className="flex flex-col items-center text-center">
                <div className="flex items-baseline justify-center gap-1.5 pt-4">
                  <span className="text-[34px] font-medium text-faint">$</span>
                  <input
                    type="number"
                    min={eligibility.withdrawableGrossMin}
                    max={eligibility.withdrawableGrossMax}
                    step="0.01"
                    value={amountInput}
                    placeholder="0"
                    onChange={(e) => setAmountInput(e.target.value)}
                    aria-label="Withdrawal amount"
                    className="w-56 bg-transparent text-center text-[52px] font-semibold leading-none tracking-[-0.035em] text-ink tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                  />
                </div>

                <div className="mt-4 flex items-center gap-2 text-[13px] text-faint tabular-nums">
                  <span>Available {fmtUsd(eligibility.withdrawableGrossMax)}</span>
                  <span aria-hidden>·</span>
                  <button
                    type="button"
                    disabled={eligibility.withdrawableGrossMax <= 0}
                    onClick={() => setAmountInput(String(eligibility.withdrawableGrossMax))}
                    className="font-semibold text-gold transition hover:brightness-110 disabled:opacity-40"
                  >
                    Max
                  </button>
                </div>

                <p className="mt-6 text-[16px] font-medium text-ink tabular-nums">
                  You receive{" "}
                  <span className="font-semibold text-gold">
                    {fmtUsd(mathPreview.traderNetUsd)}
                  </span>
                </p>

                {amountError && (
                  <p className="mt-4 text-[13px] text-[var(--tone-rose)]">{amountError}</p>
                )}

                <div className="mt-10 w-full">
                  <motion.button
                    type="button"
                    disabled={!isAmountValid}
                    whileHover={isAmountValid ? { scale: 1.01 } : undefined}
                    whileTap={isAmountValid ? { scale: 0.985 } : undefined}
                    onClick={() => goStep(1)}
                    className={cn(
                      "inline-flex h-12 w-full items-center justify-center rounded-full text-[14px] font-semibold transition",
                      isAmountValid
                        ? "bg-gold text-[#111] shadow-[0_8px_24px_rgba(226,184,102,0.28)] hover:brightness-105"
                        : "cursor-not-allowed border border-line bg-[var(--inset-bg)] text-muted dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-faint",
                    )}
                  >
                    Continue
                  </motion.button>
                </div>
              </div>
            )}

            {/* ==================== 2. METHOD ==================== */}
            {currentStep.id === "method" && (
              <div>
                <div className="space-y-3">
                  {firmConfig.methods.map((m) => {
                    const active = selectedMethod?.id === m.id;
                    return (
                      <motion.button
                        key={m.id}
                        type="button"
                        whileHover={{ y: -1 }}
                        whileTap={{ scale: 0.99 }}
                        onClick={() => setMethodId(m.id)}
                        className={cn(
                          "flex w-full items-center gap-3.5 rounded-[20px] border p-4 text-left transition-all",
                          active
                            ? "border-gold/55 bg-gold/[0.08]"
                            : "border-[var(--inset-border)] bg-[var(--inset-bg)] hover:border-gold/35 hover:bg-[var(--inset-bg-hover)]",
                        )}
                      >
                        <span
                          className={cn(
                            "grid h-10 w-10 shrink-0 place-items-center rounded-2xl",
                            m.isCrypto
                              ? "bg-sky-400/15 text-sky-400"
                              : "bg-emerald-400/15 text-emerald-400",
                          )}
                        >
                          {m.isCrypto ? (
                            <WalletIcon className="h-5 w-5" />
                          ) : (
                            <BankIcon className="h-5 w-5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[14.5px] font-semibold text-ink">
                              {m.label}
                            </span>
                            {m.status === "unverified" && (
                              <span className="rounded-full border border-amber-400/35 bg-amber-400/[0.10] px-2 py-0.5 text-[9.5px] font-semibold uppercase text-amber-300">
                                unverified
                              </span>
                            )}
                          </div>
                        </div>
                        <span
                          className={cn(
                            "grid h-5 w-5 shrink-0 place-items-center rounded-full border transition",
                            active
                              ? "border-gold bg-gold text-[#111]"
                              : "border-line-strong bg-transparent dark:border-white/[0.18]",
                          )}
                        >
                          {active && <CheckIcon className="h-3 w-3" />}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>

                {selectedMethod?.isCrypto && (
                  <div className="mt-6 space-y-5">
                    {selectedMethod.supportedCurrencies &&
                      selectedMethod.supportedCurrencies.length > 0 && (
                        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                          {selectedMethod.supportedCurrencies.map((c) => {
                            const active = selectedCurrency?.id === c.id;
                            return (
                              <motion.button
                                key={c.id}
                                type="button"
                                whileHover={{ y: -1.5 }}
                                whileTap={{ scale: 0.97 }}
                                onClick={() => {
                                  setCryptoCurrencyId(c.id);
                                  if (
                                    simAddress.startsWith("0xSIM") ||
                                    simAddress.startsWith("SIMSoL")
                                  ) {
                                    setSimAddress(c.sampleAddress);
                                  }
                                }}
                                className={cn(
                                  "flex items-center gap-2.5 rounded-[16px] border px-3 py-2.5 text-left transition-all",
                                  active
                                    ? "border-gold/60 bg-gold/[0.10]"
                                    : "border-[var(--inset-border)] bg-[var(--inset-bg)] hover:border-gold/35",
                                )}
                              >
                                <NetworkBadge id={c.id} size="md" />
                                <div className="min-w-0">
                                  <span className="block truncate text-[12.5px] font-semibold text-ink">
                                    {c.network.replace(" (ERC-20)", "")}
                                  </span>
                                  <span className="block text-[10.5px] text-faint">
                                    {c.label}
                                  </span>
                                </div>
                              </motion.button>
                            );
                          })}
                        </div>
                      )}

                    <div className="relative">
                      <input
                        id="sim-crypto-addr"
                        type="text"
                        autoComplete="off"
                        spellCheck={false}
                        placeholder="Simulated wallet address"
                        value={simAddress}
                        onChange={(e) => setSimAddress(e.target.value)}
                        className="h-12 w-full rounded-[16px] border border-line bg-[var(--inset-bg)] pl-4 pr-24 font-mono text-[12.5px] text-ink outline-none transition placeholder:font-sans placeholder:text-faint focus:border-gold/60"
                      />
                      {selectedCurrency && (
                        <button
                          type="button"
                          onClick={() => setSimAddress(selectedCurrency.sampleAddress)}
                          className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-full border border-gold/35 bg-gold/[0.14] px-3 py-1.5 text-[11.5px] font-semibold text-gold transition hover:bg-gold/[0.22]"
                        >
                          <SparkleIcon className="h-3.5 w-3.5" />
                          Dummy
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-9 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    onClick={() => goStep(0)}
                    className="text-[13px] font-medium text-muted transition hover:text-ink"
                  >
                    ← Back
                  </button>
                  <motion.button
                    type="button"
                    disabled={!isMethodValid}
                    whileHover={isMethodValid ? { scale: 1.015 } : undefined}
                    whileTap={isMethodValid ? { scale: 0.98 } : undefined}
                    onClick={() => goStep(2)}
                    className={cn(
                      "inline-flex h-11 items-center justify-center rounded-full px-7 text-[13.5px] font-semibold transition",
                      isMethodValid
                        ? "bg-gold text-[#111] shadow-[0_8px_24px_rgba(226,184,102,0.28)] hover:brightness-105"
                        : "cursor-not-allowed border border-line bg-[var(--inset-bg)] text-muted dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-faint",
                    )}
                  >
                    Continue
                  </motion.button>
                </div>
              </div>
            )}

            {/* ==================== 3. CONFIRM ==================== */}
            {currentStep.id === "confirm" && (
              <div>
                {/* 3 Core Numbers: You receive, Balance after, Room left */}
                <div className="space-y-6">
                  <div>
                    <span className="text-[11px] font-medium uppercase tracking-[0.09em] text-faint">
                      You receive
                    </span>
                    <p className="mt-1.5 text-[42px] font-semibold leading-none tracking-[-0.03em] text-gold tabular-nums">
                      {fmtUsd(mathPreview.traderNetUsd)}
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-4 border-t border-line-soft pt-6 dark:border-white/[0.07]">
                    <div>
                      <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                        Balance after
                      </span>
                      <p className="mt-1.5 text-[24px] font-semibold tracking-[-0.02em] text-ink tabular-nums">
                        {fmtUsd(mathPreview.balanceAfter)}
                      </p>
                    </div>
                    <div>
                      <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                        Room left
                      </span>
                      <p
                        className={cn(
                          "mt-1.5 text-[24px] font-semibold tracking-[-0.02em] tabular-nums",
                          mathPreview.wouldBreach
                            ? "text-[var(--tone-rose)]"
                            : mathPreview.warnUnderUsualRisk
                              ? "text-[var(--tone-amber)]"
                              : "text-ink",
                        )}
                      >
                        {fmtUsd(mathPreview.roomLeft)}
                      </p>
                      <span className="mt-0.5 block text-[11.5px] text-faint tabular-nums">
                        Floor {fmtUsd(mathPreview.mllAfter)}
                      </span>
                    </div>
                  </div>
                </div>

                {(mathPreview.wouldBreach || mathPreview.warnUnderUsualRisk) && (
                  <div
                    className={cn(
                      "mt-5 flex items-center gap-2.5 rounded-[16px] border px-4 py-3 text-[12.5px]",
                      mathPreview.wouldBreach
                        ? "border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]"
                        : "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber)]",
                    )}
                  >
                    <AlertIcon className="h-4 w-4 shrink-0" />
                    <span>
                      {mathPreview.wouldBreach
                        ? `Blocked — balance (${fmtUsd(mathPreview.balanceAfter)}) below floor (${fmtUsd(mathPreview.mllAfter)}).`
                        : `Room (${fmtUsd(mathPreview.roomLeft)}) is under usual risk (${fmtUsd(usualRisk)}).`}
                    </span>
                  </div>
                )}

                {submitError && (
                  <p className="mt-4 text-[12.5px] text-[var(--tone-amber)]">{submitError}</p>
                )}

                {/* Minimal Psychology Check */}
                <div className="mt-6 space-y-2.5 border-t border-line-soft pt-5 dark:border-white/[0.07]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {MOOD_LIST.map((mId) => {
                      const meta = MOOD_META[mId];
                      const active = mood === mId;
                      return (
                        <button
                          key={mId}
                          type="button"
                          onClick={() => setMood(mId)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition",
                            active
                              ? `${meta.activeBorder} ${meta.activeBg} ${meta.activeText}`
                              : "border-[var(--inset-border)] bg-[var(--inset-bg)] text-muted hover:text-ink",
                          )}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
                          {meta.label}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    placeholder="Why this amount? (optional)"
                    value={whyText}
                    onChange={(e) => setWhyText(e.target.value)}
                    className="h-10 w-full rounded-[14px] border border-line bg-[var(--inset-bg)] px-3.5 text-[13px] text-ink outline-none transition placeholder:text-faint focus:border-gold/50"
                  />
                </div>

                <div className="mt-8 flex items-center justify-between gap-4">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => goStep(1)}
                    className="text-[13px] font-medium text-muted transition hover:text-ink disabled:opacity-40"
                  >
                    ← Back
                  </button>
                  <motion.button
                    type="button"
                    disabled={!canConfirm}
                    whileHover={canConfirm ? { scale: 1.015 } : undefined}
                    whileTap={canConfirm ? { scale: 0.98 } : undefined}
                    onClick={handleSubmitRequest}
                    className={cn(
                      "inline-flex h-11 items-center justify-center rounded-full px-8 text-[13.5px] font-semibold transition",
                      canConfirm
                        ? "bg-gold text-[#111] shadow-[0_8px_24px_rgba(226,184,102,0.28)] hover:brightness-105"
                        : "cursor-not-allowed border border-line bg-[var(--inset-bg)] text-muted dark:border-white/[0.08] dark:bg-white/[0.05] dark:text-faint",
                    )}
                  >
                    {submitting ? "Saving…" : "Confirm"}
                  </motion.button>
                </div>
              </div>
            )}

            {/* ==================== 4. STATUS ==================== */}
            {currentStep.id === "status" && activeRequest && activeStatusDef && (
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "grid h-11 w-11 shrink-0 place-items-center rounded-2xl",
                        activeRequest.outcome === "paid"
                          ? "bg-emerald-400/15 text-emerald-400"
                          : activeRequest.outcome === "denied"
                            ? "bg-rose-400/15 text-rose-400"
                            : "bg-gold/15 text-gold",
                      )}
                    >
                      {activeRequest.outcome === "paid" ? (
                        <CheckIcon className="h-5 w-5" />
                      ) : activeRequest.outcome === "denied" ? (
                        <AlertIcon className="h-5 w-5" />
                      ) : (
                        <ArrowsSwapIcon className="h-5 w-5" />
                      )}
                    </span>
                    <div>
                      <p className="text-[24px] font-semibold leading-none tracking-[-0.02em] text-ink tabular-nums">
                        {fmtUsd(activeRequest.traderNetUsd)}
                      </p>
                      <p className="mt-1 text-[12px] text-faint">
                        {activeRequest.cryptoCurrency ?? activeRequest.methodLabel}
                        {activeRequest.simulatedAddress
                          ? ` · ${shortAddr(activeRequest.simulatedAddress)}`
                          : ""}
                      </p>
                    </div>
                  </div>

                  {/* Small ⋯ Menu for Fast forward & Simulate denial */}
                  {activeRequest.outcome === "active" && (
                    <div ref={menuRef} className="relative">
                      <button
                        type="button"
                        aria-label="Simulation controls"
                        onClick={() => setMenuOpen((v) => !v)}
                        className="grid h-9 w-9 place-items-center rounded-full border border-line bg-[var(--inset-bg)] text-[15px] text-muted transition hover:border-gold/40 hover:text-ink"
                      >
                        ⋯
                      </button>
                      <AnimatePresence>
                        {menuOpen && (
                          <motion.div
                            initial={{ opacity: 0, y: -6, scale: 0.95 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: -4, scale: 0.96 }}
                            transition={{ type: "spring", stiffness: 450, damping: 30 }}
                            className="absolute right-0 top-11 z-30 w-56 rounded-[18px] border border-line bg-[var(--popover-bg)] p-2 shadow-[var(--popover-shadow)] backdrop-blur-xl dark:border-white/[0.12]"
                          >
                            <button
                              type="button"
                              onClick={handleFastForwardOne}
                              className="flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left text-[12.5px] font-medium text-ink transition hover:bg-[var(--inset-bg-hover)]"
                            >
                              <FastForwardIcon className="h-4 w-4 text-gold" />
                              Fast forward 1 step
                            </button>
                            <div className="my-1.5 border-t border-line-soft dark:border-white/[0.07]" />
                            <div className="px-2 pb-1">
                              <select
                                value={selectedBreachId || resolvedRules.denialOptions[0]?.id || ""}
                                onChange={(e) => setSelectedBreachId(e.target.value)}
                                className="h-8 w-full rounded-[10px] border border-line bg-[var(--inset-bg)] px-2 text-[11.5px] text-ink outline-none"
                              >
                                {resolvedRules.denialOptions.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                onClick={handleSimulateDenial}
                                className="mt-1.5 flex w-full items-center gap-2 rounded-[10px] bg-rose-400/[0.12] px-3 py-1.5 text-[12px] font-medium text-rose-300 transition hover:bg-rose-400/[0.20]"
                              >
                                <AlertIcon className="h-3.5 w-3.5" />
                                Simulate denial
                              </button>
                            </div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                {/* Vertical 4-Stage Timeline: Requested -> Under review -> Approved -> Paid */}
                <ol className="relative mt-7 space-y-3">
                  {activeStages.map((st, idx) => {
                    const isPast = idx < activeRequest.currentStatusIndex;
                    const isCurrent =
                      idx === activeRequest.currentStatusIndex &&
                      activeRequest.outcome === "active";
                    const isPaidFinal =
                      idx === activeRequest.currentStatusIndex &&
                      activeRequest.outcome === "paid";
                    const isDeniedHere =
                      idx === activeRequest.currentStatusIndex &&
                      activeRequest.outcome === "denied";
                    const histEntry = activeRequest.statusHistory.find(
                      (h) => h.statusId === st.id,
                    );

                    return (
                      <li
                        key={st.id}
                        className={cn(
                          "flex items-center justify-between gap-3 rounded-[18px] border px-4 py-3.5 transition-all",
                          isDeniedHere
                            ? "border-rose-400/40 bg-rose-400/[0.09]"
                            : isCurrent
                              ? "border-gold/50 bg-gold/[0.09]"
                              : isPaidFinal
                                ? "border-emerald-400/40 bg-emerald-400/[0.08]"
                                : isPast
                                  ? "border-[var(--inset-border)] bg-[var(--inset-bg)]"
                                  : "border-line-soft bg-[var(--inset-bg)] opacity-55 dark:opacity-40",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="relative grid h-7 w-7 shrink-0 place-items-center">
                            {isCurrent && (
                              <span className="absolute inset-0 animate-ping rounded-full bg-gold/30" />
                            )}
                            <span
                              className={cn(
                                "relative grid h-7 w-7 place-items-center rounded-full text-[11px] font-bold",
                                isDeniedHere
                                  ? "bg-rose-400/20 text-rose-300"
                                  : isPaidFinal || isPast
                                    ? "bg-emerald-400/20 text-emerald-400"
                                    : isCurrent
                                      ? "bg-gold/25 text-gold"
                                      : "border border-line-strong text-muted dark:border-white/[0.12] dark:text-faint",
                              )}
                            >
                              {isPast || isPaidFinal ? (
                                <CheckIcon className="h-3.5 w-3.5" />
                              ) : isDeniedHere ? (
                                <AlertIcon className="h-3.5 w-3.5" />
                              ) : (
                                idx + 1
                              )}
                            </span>
                          </span>
                          <div className="min-w-0">
                            <span className="block truncate text-[13.5px] font-semibold text-ink">
                              {st.label}
                            </span>
                            {histEntry && (
                              <span className="block text-[11px] text-faint tabular-nums">
                                {formatClockTime(histEntry.atMs)}
                              </span>
                            )}
                          </div>
                        </div>

                        <span
                          className={cn(
                            "shrink-0 text-[11.5px] font-semibold tabular-nums",
                            isCurrent
                              ? "text-gold"
                              : isPast || isPaidFinal
                                ? "text-emerald-400"
                                : isDeniedHere
                                  ? "text-rose-300"
                                  : "text-faint",
                          )}
                        >
                          {isPast || isPaidFinal
                            ? "Done"
                            : isDeniedHere
                              ? "Denied"
                              : isCurrent
                                ? formatRemainingShort(remainingWaitMs)
                                : st.waitLabel}
                        </span>
                      </li>
                    );
                  })}
                </ol>

                {activeRequest.outcome === "denied" && activeRequest.denialReason && (
                  <p className="mt-5 text-[12.5px] text-rose-300">
                    <b>{activeRequest.denialLabel}:</b> {activeRequest.denialReason}
                  </p>
                )}

                {activeRequest.outcome === "paid" && (
                  <div className="mt-5 flex items-center justify-between border-t border-white/[0.07] pt-4 text-[12.5px]">
                    <span className="inline-flex items-center gap-1.5 text-emerald-400">
                      <ShieldIcon className="h-4 w-4" />
                      Safe risk / trade
                    </span>
                    <span className="font-semibold text-ink tabular-nums">
                      {fmtUsd(Math.round(activeRequest.roomAfter * 0.1 * 100) / 100)} –{" "}
                      {fmtUsd(Math.round(activeRequest.roomAfter * 0.2 * 100) / 100)}
                    </span>
                  </div>
                )}

                <div className="mt-8 flex items-center justify-between gap-4">
                  <Link
                    href={`/backtesting/detail?id=${storeSessionId}`}
                    className="text-[13px] font-medium text-muted transition hover:text-ink"
                  >
                    ← Back to session
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      attemptKeyRef.current = `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
                      setActiveRequestId(null);
                      replaceUrlReq(storeSessionId, null);
                      setAmountInput(
                        eligibility.withdrawableGrossMax > 0
                          ? String(eligibility.withdrawableGrossMax)
                          : "",
                      );
                      goStep(0);
                    }}
                    className="text-[13px] font-medium text-gold transition hover:brightness-110"
                  >
                    New payout
                  </button>
                </div>
              </div>
            )}
          </motion.section>
        </AnimatePresence>
      </div>
    </div>
  );
}

export default function BacktestPayoutPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-xl px-4 py-16">
          <div className="h-8 w-40 animate-pulse rounded-full bg-white/[0.06]" />
        </div>
      }
    >
      <PayoutPageInner />
    </Suspense>
  );
}
