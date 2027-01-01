"use client";

import { Suspense, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { useBacktest } from "@/lib/backtesting/store";
import { useApp } from "@/lib/store";
import { scopeToPrimary } from "@/lib/challenges";
import { computeEdgeScore, type EdgeScoreTradeLike } from "@/lib/edge-score";
import { EdgeScoreCard } from "@/components/analytics/edge-score-card";
import { isSessionFailed } from "@/lib/backtesting/engine/breach";
import { resolvePropMetaFromConfig } from "@/lib/backtesting/prop-challenge";
import { getFirmPayoutConfig } from "@/lib/backtesting/payout-simulator/configs";
import {
  computeSessionTradeMetrics,
  evaluateSessionEligibility,
} from "@/lib/backtesting/payout-simulator/session-engine";
import { advanceAllRequestsByTimestamp } from "@/lib/backtesting/payout-simulator/lifecycle";
import {
  getActiveOrPaidCount,
  getDeductedGross,
  hasSimulatedFloorLock,
  loadSessionRequests,
} from "@/lib/backtesting/payout-simulator/storage";
import type { SessionPayoutRequest } from "@/lib/backtesting/payout-simulator/types";
import { FirmLogo } from "@/components/lab/firm-logo";
import {
  InsightChip,
  InsightHeroCard,
  InsightIconCircle,
  InsightSectionCard,
  InsightSectionHeader,
  IconWrap,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Zap,
  Flame,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";
import { btn, btnPrimary } from "@/components/lab/lab-ui";
import { presetById } from "@/lib/prop-presets";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { SimTrade } from "@/lib/backtesting/engine/order-engine";

function simTradesToEdgeInput(trades: SimTrade[]): EdgeScoreTradeLike[] {
  return trades.map((t) => {
    const tsSec = t.exitTime ?? t.entryTime;
    const ms = Number.isFinite(tsSec) ? tsSec * 1000 : Date.now();
    return {
      pnl: t.netPnl,
      date: new Date(ms).toISOString().slice(0, 10),
      createdAt: ms,
    };
  });
}

type PropRailTab = "evaluation" | "funded";

/* ---------- Small inline icons ---------- */

const ArrowUpIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 19V5" />
    <path d="m5 12 7-7 7 7" />
  </IconWrap>
);

const ArrowDownIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 5v14" />
    <path d="m19 12-7 7-7-7" />
  </IconWrap>
);

const CheckMark = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M20 6 9 17l-5-5" />
  </IconWrap>
);

const CrossMark = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </IconWrap>
);

const WalletIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1" />
    <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4" />
  </IconWrap>
);

const ActivityIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
  </IconWrap>
);

const AlertCircleIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </IconWrap>
);

/* ---------- Formatters ---------- */

function fmtShortDate(epochSec?: number | null): string {
  if (!epochSec || !Number.isFinite(epochSec)) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "America/New_York",
    }).format(new Date(epochSec * 1000));
  } catch {
    return "—";
  }
}

function fmtTradeDate(epochSec?: number | null): string {
  if (!epochSec || !Number.isFinite(epochSec)) return "—";
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "America/New_York",
    }).format(new Date(epochSec * 1000));
  } catch {
    return "—";
  }
}

function fmtSignedMoney(val: number): string {
  if (Math.abs(val) < 0.005) return "$0.00";
  return `${val > 0 ? "+" : "−"}${formatMoney(Math.abs(val))}`;
}

function summarizeTradeSlice(trades: SimTrade[], startingBalance: number) {
  let netPnl = 0;
  let wins = 0;
  let losses = 0;
  for (const t of trades) {
    netPnl += t.netPnl;
    if (t.netPnl > 0) wins++;
    else losses++;
  }
  const winRate = trades.length > 0 ? wins / trades.length : 0;
  return {
    balance: startingBalance + netPnl,
    netPnl,
    winRate,
    wins,
    losses,
    totalTrades: trades.length,
  };
}

/* ---------- Rings ---------- */

function RoomRing({
  pct,
  roomText,
  floorText,
  tone,
}: {
  pct: number;
  roomText: string;
  floorText: string;
  tone: "gold" | "warn" | "loss";
}) {
  const clamped = Math.max(0, Math.min(100, pct));
  const size = 112;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / 100) * c;
  const strokeColor =
    tone === "loss"
      ? "var(--tone-rose)"
      : tone === "warn"
        ? "var(--tone-amber)"
        : "var(--gold, #D8B36A)";

  return (
    <div className="flex flex-col items-center">
      <div className="relative grid place-items-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--track-bg)"
            strokeWidth={stroke}
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
            className="transition-[stroke-dashoffset] duration-500"
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[15px] font-semibold tracking-tight text-ink tabular-nums">
            {roomText}
          </span>
          <span className="text-[9.5px] font-medium uppercase tracking-[0.06em] text-faint">
            room
          </span>
        </div>
      </div>
      <span className="mt-1.5 text-[11px] font-medium text-muted tabular-nums">{floorText}</span>
    </div>
  );
}

function LockedEdgeRing({ count, minRequired = 5 }: { count: number; minRequired?: number }) {
  const clamped = Math.max(0, Math.min(minRequired, count));
  const size = 56;
  const stroke = 5;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const offset = c - (clamped / minRequired) * c;

  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--track-bg)"
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--gold, #D8B36A)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={offset}
        />
      </svg>
      <span className="absolute text-[13px] font-semibold text-ink tabular-nums">
        {clamped}/{minRequired}
      </span>
    </div>
  );
}

/* ---------- Tiles ---------- */

function SessionStatTile({
  icon,
  iconTone,
  label,
  value,
  sub,
  valueTone = "neutral",
  onClick,
  href,
  className,
}: {
  icon: ReactNode;
  iconTone: InsightTone;
  label: string;
  value: string;
  sub?: string;
  valueTone?: "neutral" | "gold" | "good" | "bad";
  onClick?: () => void;
  href?: string;
  className?: string;
}) {
  const tileClass = cn(
    "flex h-full flex-col rounded-[20px] border border-line bg-[var(--card-bg)] p-4 text-left shadow-[var(--shadow-rest)] backdrop-blur-xl transition-[transform,border-color,box-shadow] duration-[180ms] hover:-translate-y-0.5 hover:border-gold hover:shadow-[var(--card-shadow-hover)]",
    (onClick || href) && "cursor-pointer",
    className,
  );
  const inner = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10.5px] font-medium uppercase tracking-[0.07em] text-faint">
          {label}
        </span>
        <InsightIconCircle tone={iconTone} size="sm">
          {icon}
        </InsightIconCircle>
      </div>
      <div className="mt-3">
        <p
          className={cn(
            "text-[20px] font-semibold tracking-tight tabular-nums",
            valueTone === "gold"
              ? "text-gold"
              : valueTone === "good"
                ? "text-profit"
                : valueTone === "bad"
                  ? "text-loss"
                  : "text-ink",
          )}
        >
          {value}
        </p>
        {sub && <p className="mt-0.5 text-[11px] text-muted tabular-nums">{sub}</p>}
      </div>
    </>
  );
  if (href) {
    return (
      <Link href={href} prefetch className={tileClass}>
        {inner}
      </Link>
    );
  }
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={tileClass}>
      {inner}
    </Tag>
  );
}

function RuleStatusTile({
  icon,
  iconTone,
  label,
  value,
  ok,
  className,
}: {
  icon: ReactNode;
  iconTone: InsightTone;
  label: string;
  value: string;
  ok: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex h-full flex-col justify-between rounded-[18px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-3.5 transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <InsightIconCircle tone={iconTone} size="sm">
          {icon}
        </InsightIconCircle>
        <span
          aria-label={ok ? "Rule passed" : "Rule breached"}
          className={cn(
            "grid h-5 w-5 shrink-0 place-items-center rounded-full border",
            ok
              ? "border-emerald-400/35 bg-emerald-400/12 text-profit"
              : "border-loss/40 bg-loss/12 text-loss",
          )}
        >
          {ok ? <CheckMark className="h-3 w-3" /> : <CrossMark className="h-3 w-3" />}
        </span>
      </div>
      <div className="mt-2.5">
        <span className="block text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
          {label}
        </span>
        <p className="mt-0.5 truncate text-[14px] font-semibold text-ink tabular-nums">{value}</p>
      </div>
    </div>
  );
}

function SlimTradesList({
  trades,
  chartsHref,
}: {
  trades: SimTrade[];
  chartsHref: string;
}) {
  const [showAll, setShowAll] = useState(false);
  const reversed = useMemo(() => [...trades].reverse(), [trades]);
  const visible = showAll ? reversed : reversed.slice(0, 10);

  return (
    <div id="session-trades">
      <InsightSectionCard>
        <InsightSectionHeader
          icon={<ActivityIcon className="h-3.5 w-3.5" />}
          iconTone="blue"
          title="Trades"
          right={
            <div className="flex items-center gap-3">
              <span>{trades.length}</span>
              {trades.length > 0 && (
                <Link
                  href={chartsHref}
                  prefetch
                  className="text-[12px] font-medium text-gold hover:underline"
                >
                  Charts
                </Link>
              )}
            </div>
          }
        />

        {trades.length === 0 ? (
          <p className="px-1 py-2 text-[13px] text-muted">No closed trades yet.</p>
        ) : (
          <div className="space-y-1.5">
            {visible.map((t) => {
              const isLong = t.side === "buy";
              const isWin = t.netPnl >= 0;
              return (
                <div
                  key={t.id || `${t.orderId}-${t.entryTime}`}
                  className="flex items-center justify-between gap-3 rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-2.5 text-[13px] tabular-nums transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      aria-label={isLong ? "Long" : "Short"}
                      className={cn(
                        "grid h-6 w-6 shrink-0 place-items-center rounded-full border",
                        isLong
                          ? "border-emerald-400/30 bg-emerald-400/12 text-profit"
                          : "border-loss/35 bg-loss/12 text-loss",
                      )}
                    >
                      {isLong ? (
                        <ArrowUpIcon className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownIcon className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="font-semibold text-ink">{t.symbol}</span>
                    <span className="text-[11.5px] text-faint">×{t.quantity}</span>
                    <span className="hidden truncate text-[12px] text-muted sm:inline">
                      {t.entryPrice.toFixed(2)} →{" "}
                      {t.exitPrice != null ? t.exitPrice.toFixed(2) : "—"}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-4">
                    <span className="text-[11.5px] text-faint">
                      {fmtTradeDate(t.exitTime ?? t.entryTime)}
                    </span>
                    <span
                      className={cn(
                        "min-w-[78px] text-right font-semibold",
                        isWin ? "text-profit" : "text-loss",
                      )}
                    >
                      {fmtSignedMoney(t.netPnl)}
                    </span>
                  </div>
                </div>
              );
            })}

            {reversed.length > 10 && (
              <div className="pt-1 text-center">
                <button
                  type="button"
                  onClick={() => setShowAll((v) => !v)}
                  className="text-[12px] font-medium text-gold hover:underline"
                >
                  {showAll ? "Show less" : `Show all (${reversed.length})`}
                </button>
              </div>
            )}
          </div>
        )}
      </InsightSectionCard>
    </div>
  );
}

/* ---------- Main Page ---------- */

function BacktestDetailInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("id");
  const reduce = useReducedMotion();

  const config = useBacktest((s) => s.config);
  const storeSessionId = useBacktest((s) => s.sessionId);
  const status = useBacktest((s) => s.status);
  const account = useBacktest((s) => s.accountState);
  const closedTrades = useBacktest((s) => s.closedTrades);
  const fundedStage = useBacktest((s) => s.fundedStage);
  const loadSession = useBacktest((s) => s.loadSession);
  const restartSession = useBacktest((s) => s.restartSession);
  const promoteToFunded = useBacktest((s) => s.promoteToFunded);
  const allLiveEntries = useApp((s) => s.entries);
  const rawSettings = useApp((s) => s.settings);

  const liveEdgeScore = useMemo(() => {
    const scoped = scopeToPrimary(rawSettings, allLiveEntries);
    return computeEdgeScore(scoped.entries, {
      startingBalance: scoped.settings.startingEquity,
    });
  }, [rawSettings, allLiveEntries]);

  const alreadyLoaded = Boolean(
    sessionId &&
      useBacktest.getState().sessionId === sessionId &&
      useBacktest.getState().config,
  );
  const [propTab, setPropTab] = useState<PropRailTab | null>(null);
  const [promoting, setPromoting] = useState(false);
  const [loading, setLoading] = useState(!alreadyLoaded);
  const [notFound, setNotFound] = useState(false);
  const [simRequests, setSimRequests] = useState<SessionPayoutRequest[]>([]);

  // Pre-warm charts and payout routes for this session so action clicks respond immediately.
  useEffect(() => {
    if (!sessionId) return;
    const enc = encodeURIComponent(sessionId);
    router.prefetch(`/backtesting/session?id=${enc}`);
    router.prefetch(`/backtesting/payout?id=${enc}`);
  }, [router, sessionId]);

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
    setPropTab(null);
    void (async () => {
      if (!isReady()) {
        await loadSession(sessionId);
      }
      if (!alive) return;
      const loaded = isReady();
      setNotFound(!loaded);
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [sessionId, loadSession]);

  useEffect(() => {
    if (!storeSessionId) return;
    const merged = loadSessionRequests(storeSessionId, fundedStage?.payoutRequests);
    const { requests } = advanceAllRequestsByTimestamp(merged, Date.now());
    setSimRequests(requests);
  }, [storeSessionId, fundedStage?.payoutRequests]);

  const propMeta = useMemo(() => resolvePropMetaFromConfig(config), [config]);

  const firmSimConfig = useMemo(
    () => getFirmPayoutConfig(config?.propRules?.firmId),
    [config?.propRules?.firmId],
  );

  const isProp = config?.accountType === "prop" && Boolean(propMeta);
  const isFailed = isSessionFailed(status, account);
  const isFunded = Boolean(fundedStage?.promoted) || account?.stage === "funded";
  const isPassed = !isFailed && !isFunded && (status === "passed" || Boolean(account?.passed));

  const deductedGross = useMemo(() => getDeductedGross(simRequests), [simRequests]);
  const simCount = useMemo(() => getActiveOrPaidCount(simRequests), [simRequests]);
  const floorLockedBySim = useMemo(
    () => Boolean(account?.floorLocked) || hasSimulatedFloorLock(simRequests),
    [account?.floorLocked, simRequests],
  );

  const promoIdx = fundedStage?.promotedTradeIndex ?? closedTrades.length;
  const evalTrades = useMemo(
    () => (isFunded ? closedTrades.slice(0, promoIdx) : closedTrades),
    [isFunded, closedTrades, promoIdx],
  );
  const fundedTrades = useMemo(
    () => (isFunded ? closedTrades.slice(promoIdx) : []),
    [isFunded, closedTrades, promoIdx],
  );

  const resolvedRules = useMemo(() => {
    if (!firmSimConfig || !config || !config.propRules) return null;
    const purchaseSplit =
      config.propRules.payoutPolicy?.profitSplitPct &&
      config.propRules.payoutPolicy.profitSplitPct > 0
        ? config.propRules.payoutPolicy.profitSplitPct
        : null;
    return firmSimConfig.resolveRules({
      planName: config.propRules.planName ?? "",
      sizeLabel:
        config.propRules.sizeLabel ?? `$${Math.round(config.startingBalance / 1000)}K`,
      startingBalance: config.startingBalance,
      maxDrawdown: config.propRules.maxDrawdown ?? 0,
      purchaseSplitPct: purchaseSplit,
      payoutCountCompleted: (account?.payouts.length ?? 0) + simCount,
      floorAlreadyLocked: floorLockedBySim,
    });
  }, [firmSimConfig, config, account?.payouts.length, simCount, floorLockedBySim]);

  const simMetrics = useMemo(() => {
    if (!config || !account || !resolvedRules) return null;
    const currentMll = floorLockedBySim
      ? resolvedRules.mllAfterPayout
      : account.drawdownThreshold ?? resolvedRules.initialMllFloor;
    const extraWithdrawn = Math.max(0, deductedGross - (account.totalWithdrawnGross ?? 0));
    return computeSessionTradeMetrics({
      trades: isFunded ? fundedTrades : evalTrades,
      startingBalance: config.startingBalance,
      currentBalance: account.balance,
      currentEquity: account.equity,
      currentMllFloor: currentMll,
      floorLocked: floorLockedBySim,
      minDayProfitUsd: resolvedRules.minDayProfitUsd,
      withdrawnGrossSoFar: extraWithdrawn,
    });
  }, [
    config,
    account,
    resolvedRules,
    isFunded,
    fundedTrades,
    evalTrades,
    floorLockedBySim,
    deductedGross,
  ]);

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

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-10">
        <div className="h-8 w-48 animate-pulse rounded-full bg-white/[0.06]" />
        <div className="mt-5 h-44 animate-pulse rounded-[24px] bg-white/[0.04]" />
      </div>
    );
  }

  if (notFound || !config || !storeSessionId || !account) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-[20px] font-semibold text-ink">Session not found</h1>
        <Link href="/backtesting" className={cn(btnPrimary, "mt-6 px-6")}>
          Back to Backtesting
        </Link>
      </div>
    );
  }

  const preset = presetById(config.propRules?.presetId);
  const isInstantFunded =
    isFunded &&
    (fundedStage?.promotedTradeIndex ?? 0) === 0 &&
    fundedStage?.promotedAt == null &&
    preset?.accountKind === "funded";

  const activePropTab: PropRailTab = isInstantFunded
    ? "funded"
    : propTab ?? (isFunded ? "funded" : "evaluation");

  const propRailItems: { id: PropRailTab; label: string }[] = isInstantFunded
    ? [{ id: "funded", label: "Funded" }]
    : [
        { id: "evaluation", label: "Evaluation" },
        { id: "funded", label: "Funded" },
      ];

  const viewingEvalArchive = isProp && isFunded && activePropTab === "evaluation";
  const activeTrades = isProp
    ? activePropTab === "funded"
      ? fundedTrades
      : evalTrades
    : closedTrades;

  const evalSummary = viewingEvalArchive
    ? summarizeTradeSlice(evalTrades, account.startingBalance)
    : null;

  const displayBalance = viewingEvalArchive
    ? evalSummary!.balance
    : simMetrics && isProp
      ? simMetrics.balance
      : account.balance;

  const displayNetPnl = viewingEvalArchive
    ? evalSummary!.netPnl
    : Math.round((displayBalance - account.startingBalance) * 100) / 100;

  const displayWinRate = viewingEvalArchive ? evalSummary!.winRate : account.winRate;
  const displayWins = viewingEvalArchive ? evalSummary!.wins : account.winCount;
  const displayLosses = viewingEvalArchive ? evalSummary!.losses : account.lossCount;
  const displayTotalTrades = viewingEvalArchive ? evalSummary!.totalTrades : account.totalTrades;

  const maxDD = config.propRules?.maxDrawdown ?? null;
  const floor = isProp
    ? simMetrics
      ? simMetrics.currentMllFloor
      : account.drawdownThreshold ?? (maxDD != null ? account.startingBalance - maxDD : null)
    : null;

  const roomLeft =
    floor != null ? Math.round((displayBalance - floor) * 100) / 100 : null;
  const roomPct =
    roomLeft != null && maxDD && maxDD > 0
      ? Math.max(0, Math.min(100, (roomLeft / maxDD) * 100))
      : roomLeft != null && roomLeft > 0
        ? 100
        : 0;

  const withdrawable =
    !isFailed && isProp && isFunded
      ? simEligibility
        ? simEligibility.withdrawableGrossMax
        : Math.max(0, account.payoutEligibility?.withdrawableGrossMax ?? 0)
      : 0;
  const canRequestPayout =
    !isFailed &&
    isProp &&
    isFunded &&
    Boolean(simEligibility?.eligible ?? (account.payoutEligibility?.eligible && withdrawable > 0));

  const edgeScore = computeEdgeScore(simTradesToEdgeInput(activeTrades), {
    startingBalance: account.startingBalance,
  });
  const compareNote =
    edgeScore.isReliable && liveEdgeScore.isReliable
      ? `Replay ${Math.round(edgeScore.score)} vs Live ${Math.round(liveEdgeScore.score)}`
      : undefined;

  const breachInfo = account.breachInfo;
  const breachRuleLabel =
    breachInfo?.rule ??
    (breachInfo?.kind === "daily_loss"
      ? "Daily loss limit"
      : breachInfo?.kind === "inactivity"
        ? "Inactivity limit"
        : "Max drawdown");
  const breachOneLine = [
    breachRuleLabel,
    breachInfo?.price != null ? `@ ${breachInfo.price.toFixed(2)}` : null,
    fmtShortDate(breachInfo?.time),
  ]
    .filter(Boolean)
    .join(" · ");

  const instruments = config.instruments?.length ? config.instruments : [config.instrumentSymbol];
  const chartsHref = `/backtesting/session?id=${encodeURIComponent(storeSessionId)}`;
  const payoutHref = `/backtesting/payout?id=${encodeURIComponent(storeSessionId)}`;
  const scrollToTrades = () => {
    const el = document.getElementById("session-trades");
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const splitPct =
    resolvedRules?.traderSplitPct ??
    config.propRules?.payoutPolicy?.profitSplitPct ??
    90;

  const stageLabel = isFailed
    ? "Failed"
    : isFunded
      ? "Funded"
      : isPassed
        ? "Passed"
        : isProp
          ? "Evaluation"
          : "Personal";
  const stageTone: InsightTone = isFailed
    ? "loss"
    : isFunded || isPassed
      ? "gold"
      : "neutral";

  const showFailedHero = isFailed && !viewingEvalArchive;

  return (
    <div className="mx-auto max-w-5xl space-y-5 px-4 pb-20 pt-2 sm:px-6">
      {/* Stage Rail (only when 2 stages exist) */}
      {isProp && propRailItems.length > 1 && (
        <div className="apple pt-1">
          <nav aria-label="Prop account stages" className="ap-dock ap-glass no-scrollbar">
            {propRailItems.map((t) => {
              const active = activePropTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => setPropTab(t.id)}
                  className={cn(active ? "text-on-gold" : "text-muted hover:text-ink")}
                >
                  {active && (
                    <motion.span
                      layoutId="backtest-stage-rail-pill"
                      transition={
                        reduce
                          ? { duration: 0 }
                          : { type: "spring", stiffness: 500, damping: 36 }
                      }
                      className="ap-thumb"
                    />
                  )}
                  <span className="relative z-10">{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {/* Compact Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
        <div className="min-w-0">
          <Link
            href="/backtesting"
            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-muted transition hover:text-ink"
          >
            <span aria-hidden>←</span>
            Backtesting
          </Link>
          <div className="mt-1.5 flex flex-wrap items-center gap-2.5">
            {propMeta && <FirmLogo firm={propMeta.firm} fallbackMonogram="PF" size="sm" />}
            <h1 className="text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">
              {config.sessionName || "Untitled Session"}
            </h1>
            <InsightChip tone={stageTone}>{stageLabel}</InsightChip>
          </div>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {[
              propMeta
                ? [propMeta.firmName, propMeta.planName, propMeta.sizeLabel].filter(Boolean).join(" · ")
                : `Personal · ${formatMoney(account.startingBalance)}`,
              `${instruments.join(" + ")} · ${config.timeframe}`,
            ].join(" · ")}
          </p>
        </div>
      </div>

      {/* 1. HERO: Failed (red-bordered) vs Active (gold-bordered with room-to-floor ring) */}
      {showFailedHero ? (
        <section className="relative overflow-hidden rounded-[24px] border border-loss/45 bg-loss/[0.06] p-5 shadow-[var(--shadow-rest)] backdrop-blur-2xl sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-5">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2.5">
                <InsightIconCircle tone="loss" size="md">
                  <AlertCircleIcon className="h-4 w-4" />
                </InsightIconCircle>
                <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[24px]">
                  Challenge failed
                </h2>
              </div>
              <p className="mt-2 text-[13.5px] font-medium text-loss tabular-nums">
                {breachOneLine}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={restartSession}
                className={cn(btnPrimary, "h-10 rounded-full px-5")}
              >
                Restart
              </button>
              <button
                type="button"
                onClick={scrollToTrades}
                className={cn(btn, "h-10 rounded-full px-5 hover:border-gold")}
              >
                Review trades
              </button>
              <Link
                href={chartsHref}
                prefetch
                className={cn(btn, "h-10 rounded-full px-4 hover:border-gold")}
              >
                Charts
              </Link>
            </div>
          </div>
        </section>
      ) : (
        <InsightHeroCard>
          <div className="flex flex-wrap items-center justify-between gap-6">
            <div className="min-w-0 flex-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                Balance
              </span>
              <div className="mt-1.5 flex flex-wrap items-baseline gap-3">
                <p className="font-display text-[36px] font-semibold leading-none tracking-[-0.03em] text-ink tabular-nums sm:text-[44px]">
                  {formatMoney(displayBalance)}
                </p>
                <InsightChip
                  tone={displayNetPnl > 0 ? "emerald" : displayNetPnl < 0 ? "loss" : "neutral"}
                >
                  {fmtSignedMoney(displayNetPnl)}
                </InsightChip>
              </div>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <Link
                  href={chartsHref}
                  prefetch
                  className={cn(btnPrimary, "h-10 rounded-full px-5")}
                >
                  {isFunded ? "Open Funded Charts" : "Open Charts"}
                </Link>

                {isPassed && (
                  <button
                    type="button"
                    disabled={promoting}
                    onClick={async () => {
                      setPromoting(true);
                      try {
                        await promoteToFunded();
                        setPropTab("funded");
                      } finally {
                        setPromoting(false);
                      }
                    }}
                    className={cn(btn, "h-10 rounded-full border-gold/40 px-5 text-gold hover:border-gold")}
                  >
                    {promoting ? "Promoting…" : "Promote to Funded"}
                  </button>
                )}

                {isProp && isFunded && (canRequestPayout ? (
                  <Link
                    href={payoutHref}
                    prefetch
                    className={cn(btn, "h-10 rounded-full border-gold/40 px-5 text-gold hover:border-gold")}
                  >
                    Request Payout
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled
                    className={cn(btn, "h-10 cursor-not-allowed rounded-full px-5 opacity-55")}
                  >
                    Request Payout
                  </button>
                ))}
              </div>
            </div>

            {floor != null && roomLeft != null && (
              <RoomRing
                pct={roomPct}
                roomText={roomLeft <= 0 ? "$0" : formatMoney(roomLeft)}
                floorText={`Floor ${formatMoney(floor)}`}
                tone={roomLeft <= 0 ? "loss" : roomPct < 25 ? "warn" : "gold"}
              />
            )}
          </div>
        </InsightHeroCard>
      )}

      {/* 2. FIVE STAT TILES WITH TINTED ICON CIRCLES */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <SessionStatTile
          icon={<Trophy className="h-3.5 w-3.5" />}
          iconTone="gold"
          label="Profit"
          value={fmtSignedMoney(displayNetPnl)}
          valueTone={displayNetPnl > 0 ? "good" : displayNetPnl < 0 ? "bad" : "neutral"}
        />
        <SessionStatTile
          icon={<Target className="h-3.5 w-3.5" />}
          iconTone="violet"
          label="Win rate"
          value={`${Math.round(displayWinRate * 100)}%`}
          sub={`${displayWins}W / ${displayLosses}L`}
        />
        <SessionStatTile
          icon={<ActivityIcon className="h-3.5 w-3.5" />}
          iconTone="blue"
          label="Trades"
          value={String(displayTotalTrades)}
          sub={`${account.tradingDays}d`}
        />
        <SessionStatTile
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          iconTone="teal"
          label="Room left"
          value={
            roomLeft == null
              ? "—"
              : roomLeft <= 0
                ? "Breached"
                : formatMoney(roomLeft)
          }
          valueTone={roomLeft != null && roomLeft <= 0 ? "bad" : "neutral"}
          sub={floor != null ? `Floor ${formatMoney(floor)}` : undefined}
        />
        <SessionStatTile
          icon={<WalletIcon className="h-3.5 w-3.5" />}
          iconTone="gold"
          label="Withdrawable"
          value={formatMoney(withdrawable)}
          valueTone={withdrawable > 0 ? "gold" : "neutral"}
          className="col-span-2 sm:col-span-1"
          href={canRequestPayout ? payoutHref : undefined}
        />
      </div>

      {/* 3. RULES AS SMALL ICON TILES (floor, daily loss, target, max size, split) */}
      {isProp && propMeta && (
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Rules"
          />
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <RuleStatusTile
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              iconTone="teal"
              label="Floor"
              value={floor != null ? formatMoney(floor) : "—"}
              ok={!isFailed && (roomLeft == null || roomLeft > 0)}
            />
            <RuleStatusTile
              icon={<Flame className="h-3.5 w-3.5" />}
              iconTone="violet"
              label="Daily loss"
              value={
                propMeta.rules.dailyLossLimit && propMeta.rules.dailyLossLimit > 0
                  ? formatMoney(propMeta.rules.dailyLossLimit)
                  : "None"
              }
              ok={breachInfo?.kind !== "daily_loss" && !account.dailyLossPaused}
            />
            <RuleStatusTile
              icon={<Target className="h-3.5 w-3.5" />}
              iconTone="gold"
              label="Target"
              value={
                isFunded
                  ? "Funded"
                  : propMeta.rules.profitTarget && propMeta.rules.profitTarget > 0
                    ? formatMoney(propMeta.rules.profitTarget)
                    : "None"
              }
              ok={
                !isFailed &&
                (isFunded ||
                  isPassed ||
                  !propMeta.rules.profitTarget ||
                  displayNetPnl >= propMeta.rules.profitTarget)
              }
            />
            <RuleStatusTile
              icon={<Zap className="h-3.5 w-3.5" />}
              iconTone="blue"
              label="Max size"
              value={
                propMeta.rules.maxContractsRaw ??
                (propMeta.rules.maxContracts ? String(propMeta.rules.maxContracts) : "Unlimited")
              }
              ok={
                !propMeta.rules.maxContracts ||
                activeTrades.every((t) => t.quantity <= propMeta.rules.maxContracts!)
              }
            />
            <RuleStatusTile
              icon={<Sparkles className="h-3.5 w-3.5" />}
              iconTone="gold"
              label="Split"
              value={`${splitPct}/${100 - splitPct}`}
              ok={!isFailed}
              className="col-span-2 sm:col-span-1"
            />
          </div>
        </InsightSectionCard>
      )}

      {/* 4. EDGE SCORE (locked = small N/5 ring with NO sentence; reliable = compact card) */}
      {edgeScore.isReliable ? (
        <EdgeScoreCard
          compact
          requireReliable
          eyebrow="Replay quality"
          title="Edge score"
          subtitle={compareNote}
          result={edgeScore}
          surfaceClassName="rounded-[24px] border border-line bg-[var(--card-bg)]"
        />
      ) : (
        <InsightSectionCard className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <InsightIconCircle tone="violet">
              <Sparkles className="h-3.5 w-3.5" />
            </InsightIconCircle>
            <h3 className="text-[15px] font-semibold tracking-tight text-ink">Edge score</h3>
          </div>
          <LockedEdgeRing count={edgeScore.tradeCount} minRequired={5} />
        </InsightSectionCard>
      )}

      {/* 5. TRADES AS SLIM ROWS WITH DIRECTION ARROWS */}
      <SlimTradesList trades={activeTrades} chartsHref={chartsHref} />
    </div>
  );
}

export default function BacktestDetailPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-5xl px-4 py-10">
          <div className="h-8 w-48 animate-pulse rounded-full bg-white/[0.06]" />
        </div>
      }
    >
      <BacktestDetailInner />
    </Suspense>
  );
}
