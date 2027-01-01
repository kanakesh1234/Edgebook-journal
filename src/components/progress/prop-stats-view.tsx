"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { Challenge, CurrencyCode, FeeLedgerEntry, JournalEntry } from "@/lib/types";
import { buildAccountEvaluation, type AccountEvaluation } from "@/lib/prop-rules";
import { computeFeeLedgerSummary } from "@/lib/fee-ledger";
import { firmMetaById } from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { FirmEdgeView } from "@/components/backtesting/firm-edge-view";
import { formatMoney, formatSignedMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  CalendarDays,
  ChevronRight,
  Flame,
  IconWrap,
  InsightChip,
  InsightHeroBadge,
  InsightHeroCard,
  InsightHeroStatBox,
  InsightIconCircle,
  InsightProgressBar,
  InsightRowShell,
  InsightSectionCard,
  InsightSectionHeader,
  InsightStatusDot,
  InsightSubCard,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  Zap,
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

export type PropAnalyticsMode = "insights" | "roi" | "edge";

/* ------------------------------------------------------------------ */
/*  Compact icons matching Backtesting Insights & ROI stroke language  */
/* ------------------------------------------------------------------ */

const TrendUpIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M22 7 13.5 15.5 8.5 10.5 2 17" />
    <path d="M16 7h6v6" />
  </IconWrap>
);

const TrendDownIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M22 17 13.5 8.5 8.5 13.5 2 7" />
    <path d="M16 17h6v-6" />
  </IconWrap>
);

const WalletIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
    <path d="M16 13h2" />
  </IconWrap>
);

const PayoutIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 3v12" />
    <path d="m7 10 5 5 5-5" />
    <path d="M4 19h16" />
  </IconWrap>
);

const RatioIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="M12 3v18" />
    <path d="M5 7h14" />
    <path d="M3 14l2-7 2 7a2 2 0 0 1-4 0Z" />
    <path d="M17 14l2-7 2 7a2 2 0 0 1-4 0Z" />
  </IconWrap>
);

const LayersIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m12 2 9 5-9 5-9-5 9-5Z" />
    <path d="m3 12 9 5 9-5" />
    <path d="m3 17 9 5 9-5" />
  </IconWrap>
);

const BuildingIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3" />
  </IconWrap>
);

const AlertIcon = ({ className }: { className?: string }) => (
  <IconWrap className={className}>
    <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </IconWrap>
);

/* ------------------------------------------------------------------ */
/*  Count-up hook (once per visit, 240ms ease-out, reduced-motion)     */
/* ------------------------------------------------------------------ */

let propRoiAnimated = false;

function useOnceCountUp(target: number): number {
  const [val, setVal] = useState<number>(() => {
    if (typeof window === "undefined") return target;
    if (propRoiAnimated || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return target;
    }
    return 0;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (propRoiAnimated || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVal(target);
      return;
    }
    propRoiAnimated = true;
    const duration = 240;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(target * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else setVal(target);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return val;
}

/* ------------------------------------------------------------------ */
/*  Designed Firm Donut (dashed gold ring at 0%, animated arc > 0%)    */
/* ------------------------------------------------------------------ */

function PropFirmDonut({
  id,
  spent,
  payouts,
  net,
  reduced,
}: {
  id: string;
  spent: number;
  payouts: number;
  net: number;
  reduced: boolean;
}) {
  const size = 54;
  const stroke = 4.25;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const total = spent + payouts;
  const payoutShare = total > 0 ? Math.min(1, Math.max(0, payouts / total)) : 0;
  const hasPayout = payouts > 0;
  const offset = c - payoutShare * c;
  const gradId = `prop-roi-donut-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <div className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center" aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={net > 0 ? "#34d399" : "#f5c96b"} />
            <stop offset="100%" stopColor="#e5a93c" />
          </linearGradient>
        </defs>

        {hasPayout ? (
          <>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="var(--track-bg)"
              strokeWidth={stroke}
            />
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth={stroke}
              strokeLinecap="round"
              strokeDasharray={c}
              initial={reduced ? { strokeDashoffset: offset } : { strokeDashoffset: c }}
              animate={{ strokeDashoffset: offset }}
              transition={reduced ? { duration: 0 } : { duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
            />
          </>
        ) : (
          <>
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r - 4}
              fill="none"
              stroke="var(--inset-border)"
              strokeWidth="1"
            />
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="var(--ring-dash)"
              strokeWidth={stroke - 0.75}
              strokeDasharray="4.5 4.5"
              strokeLinecap="round"
              initial={reduced ? { opacity: 1 } : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={reduced ? { duration: 0 } : { duration: 0.45, ease: "easeOut" }}
            />
          </>
        )}
      </svg>
      <span className="pointer-events-none absolute text-[11px] font-semibold text-gold tabular-nums">
        {hasPayout ? `${Math.round(payoutShare * 100)}%` : "0%"}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Viewport-Clamped Portal Popover (matches Backtesting ROI 1:1)      */
/* ------------------------------------------------------------------ */

interface PopoverAnchor {
  id: string;
  rect: DOMRect;
  content: ReactNode;
  pinned: boolean;
}

function PropPortalPopover({
  anchor,
  reduced,
  onClose,
}: {
  anchor: PopoverAnchor;
  reduced: boolean;
  onClose: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 80,
    left: 24,
    width: 268,
  });

  useEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(276, vw - 24);
    const estHeight = popRef.current?.offsetHeight || 196;
    const gap = 10;

    let top = anchor.rect.bottom + gap;
    if (top + estHeight > vh - 14) {
      const above = anchor.rect.top - estHeight - gap;
      top = above >= 14 ? above : Math.max(14, vh - estHeight - 14);
    }
    const centerX = anchor.rect.left + anchor.rect.width / 2;
    const left = Math.max(12, Math.min(vw - width - 12, centerX - width / 2));
    setCoords({ top, left, width });
  }, [anchor.rect, anchor.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onScroll = () => onClose();
    window.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      ref={popRef}
      role="tooltip"
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.97 }}
      transition={reduced ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="fixed z-[90] rounded-[18px] border border-[var(--hero-border)] bg-[var(--popover-bg)] p-3.5 text-left shadow-[var(--popover-shadow)] backdrop-blur-2xl"
    >
      {anchor.content}
    </motion.div>,
    document.body,
  );
}

function PopRow({
  label,
  value,
  tone = "neutral",
}: {
  label: string;
  value: string;
  tone?: "neutral" | "gold" | "good" | "bad";
}) {
  return (
    <div className="flex items-center justify-between gap-3 py-1 text-[12px] tabular-nums">
      <span className="text-muted">{label}</span>
      <span
        className={cn(
          "font-medium",
          tone === "gold"
            ? "text-gold"
            : tone === "good"
              ? "text-profit"
              : tone === "bad"
                ? "text-loss"
                : "text-ink",
        )}
      >
        {value}
      </span>
    </div>
  );
}

function useHoverPopover() {
  const [activePop, setActivePop] = useState<PopoverAnchor | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    cancelClose();
    closeTimerRef.current = setTimeout(() => {
      setActivePop((cur) => (cur?.pinned ? cur : null));
    }, 120);
  }, [cancelClose]);

  useEffect(() => () => cancelClose(), [cancelClose]);

  const bindPop = useCallback(
    (id: string, content: ReactNode) => ({
      onClick: (e: ReactMouseEvent<HTMLElement>) => {
        const target = e.target as HTMLElement;
        if (target.closest("a, input, button[data-no-pop='true']")) return;
        cancelClose();
        const rect = e.currentTarget.getBoundingClientRect();
        setActivePop((cur) =>
          cur?.pinned && cur.id === id ? null : { id, rect, content, pinned: true },
        );
      },
    }),
    [cancelClose],
  );

  return { activePop, setActivePop, cancelClose, scheduleClose, bindPop };
}

/* ------------------------------------------------------------------ */
/*  Monthly & Weekly Cadence Helper for Live Prop Trades               */
/* ------------------------------------------------------------------ */

type PropMonthGrade = "Prime" | "Strong" | "Mixed" | "Tough";

interface PropWeekBucket {
  weekIndex: number;
  label: string;
  dateRange: string;
  goodSetups: number;
  totalTrades: number;
  winRatePct: number;
  netPnl: number;
}

interface PropMonthBucket {
  monthKey: string;
  label: string;
  grade: PropMonthGrade;
  goodSetups: number;
  goodSetupsPerWeek: number;
  totalTrades: number;
  winRatePct: number;
  netPnl: number;
  weeks: PropWeekBucket[];
}

const MONTH_NAMES = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

function computePropMonthlyCadence(entries: JournalEntry[]): {
  months: PropMonthBucket[];
  bestMonth: PropMonthBucket | null;
  lastMonth: PropMonthBucket | null;
  totalTrades: number;
  totalGoodSetups: number;
  avgGoodPerMonth: number;
  avgGoodPerWeek: number;
} {
  if (entries.length === 0) {
    return {
      months: [],
      bestMonth: null,
      lastMonth: null,
      totalTrades: 0,
      totalGoodSetups: 0,
      avgGoodPerMonth: 0,
      avgGoodPerWeek: 0,
    };
  }

  const byMonth = new Map<string, JournalEntry[]>();
  for (const e of entries) {
    if (!e.date || e.date.length < 7) continue;
    const mk = e.date.slice(0, 7);
    const list = byMonth.get(mk) ?? [];
    list.push(e);
    byMonth.set(mk, list);
  }

  const isGoodSetup = (e: JournalEntry): boolean => {
    if (e.setupQuality === "A+" || e.setupQuality === "A") return true;
    if (e.reflection?.followedSetup === true && e.pnl > 0) return true;
    return e.pnl > 0;
  };

  const months: PropMonthBucket[] = [];
  let totalTrades = 0;
  let totalGoodSetups = 0;

  for (const [monthKey, list] of byMonth.entries()) {
    const [yrStr, moStr] = monthKey.split("-");
    const moIdx = Math.max(0, Math.min(11, Number(moStr) - 1));
    const label = `${MONTH_NAMES[moIdx]} ${yrStr}`;

    const wins = list.filter((e) => e.pnl > 0).length;
    const goodSetups = list.filter(isGoodSetup).length;
    const netPnl = list.reduce((s, e) => s + e.pnl, 0);
    const winRatePct = list.length > 0 ? (wins / list.length) * 100 : 0;

    let grade: PropMonthGrade = "Mixed";
    if (netPnl > 0 && winRatePct >= 55) grade = "Prime";
    else if (netPnl > 0) grade = "Strong";
    else if (netPnl < 0 && winRatePct < 40) grade = "Tough";

    // Bucket into W1..W5 by day of month
    const weekMap = new Map<number, JournalEntry[]>();
    for (const e of list) {
      const day = Math.max(1, Math.min(31, Number(e.date.slice(8, 10)) || 1));
      const wi = Math.min(5, Math.floor((day - 1) / 7) + 1);
      const wList = weekMap.get(wi) ?? [];
      wList.push(e);
      weekMap.set(wi, wList);
    }

    const weeks: PropWeekBucket[] = [...weekMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([wi, wList]) => {
        const startDay = (wi - 1) * 7 + 1;
        const endDay = Math.min(31, wi * 7);
        const wWins = wList.filter((e) => e.pnl > 0).length;
        const wGood = wList.filter(isGoodSetup).length;
        const wPnl = wList.reduce((s, e) => s + e.pnl, 0);
        return {
          weekIndex: wi,
          label: `W${wi}`,
          dateRange: `${MONTH_NAMES[moIdx]} ${startDay}–${endDay}`,
          goodSetups: wGood,
          totalTrades: wList.length,
          winRatePct: wList.length > 0 ? (wWins / wList.length) * 100 : 0,
          netPnl: wPnl,
        };
      });

    const activeWeeks = Math.max(1, weeks.length);
    totalTrades += list.length;
    totalGoodSetups += goodSetups;

    months.push({
      monthKey,
      label,
      grade,
      goodSetups,
      goodSetupsPerWeek: goodSetups / activeWeeks,
      totalTrades: list.length,
      winRatePct,
      netPnl,
      weeks,
    });
  }

  months.sort((a, b) => b.monthKey.localeCompare(a.monthKey));
  const bestMonth = [...months].sort((a, b) => b.netPnl - a.netPnl || b.goodSetups - a.goodSetups)[0] ?? null;
  const lastMonth = months[0] ?? null;
  const totalWeeks = months.reduce((s, m) => s + Math.max(1, m.weeks.length), 0);

  return {
    months,
    bestMonth,
    lastMonth,
    totalTrades,
    totalGoodSetups,
    avgGoodPerMonth: months.length > 0 ? totalGoodSetups / months.length : 0,
    avgGoodPerWeek: totalWeeks > 0 ? totalGoodSetups / totalWeeks : 0,
  };
}

function gradeStyle(grade: PropMonthGrade): {
  dotTone: InsightTone;
  pillTone: InsightTone;
  bar: string;
} {
  switch (grade) {
    case "Prime":
      return {
        dotTone: "emerald",
        pillTone: "emerald",
        bar: "bg-gradient-to-r from-emerald-400 to-gold",
      };
    case "Strong":
      return {
        dotTone: "gold",
        pillTone: "gold",
        bar: "bg-gold",
      };
    case "Mixed":
      return {
        dotTone: "blue",
        pillTone: "blue",
        bar: "bg-sky-400/70",
      };
    default:
      return {
        dotTone: "loss",
        pillTone: "loss",
        bar: "bg-rose-400/70",
      };
  }
}

function fmtRatio(mult: number | null): string {
  if (mult == null) return "—";
  return `1 : ${mult.toFixed(2)}`;
}

function fmtMoneySigned(n: number, currency: CurrencyCode, compact = false): string {
  if (Math.abs(n) < 0.005) return formatMoney(0, currency);
  return formatSignedMoney(n, currency, compact ? { compact: true } : undefined);
}

function formatSizeLabel(balance?: number | null): string {
  if (!balance || balance <= 0) return "Prop";
  if (balance >= 1000) return `$${Math.round(balance / 1000)}K`;
  return `$${balance}`;
}

/* ------------------------------------------------------------------ */
/*  Metric Tile (matches Backtesting Insights 4-tile strip)            */
/* ------------------------------------------------------------------ */

function PropMetricTile({
  icon,
  iconTone,
  label,
  value,
  sub,
  tone = "neutral",
  active = false,
  ...rest
}: {
  icon: ReactNode;
  iconTone: InsightTone;
  label: string;
  value: string;
  sub?: string;
  tone?: "neutral" | "gold" | "good" | "bad";
  active?: boolean;
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...rest}
      className={cn(
        "group rounded-[20px] border border-line bg-[var(--card-bg)] p-4 shadow-[var(--shadow-rest)] backdrop-blur-xl transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/35 hover:shadow-[var(--card-shadow-hover)]",
        rest.tabIndex === 0 && "cursor-pointer outline-none focus-visible:border-gold/55",
        active && "border-gold/45",
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium uppercase tracking-[0.07em] text-faint">
          {label}
        </span>
        <InsightIconCircle tone={iconTone}>{icon}</InsightIconCircle>
      </div>
      <p
        className={cn(
          "mt-2.5 text-[22px] font-semibold tracking-tight tabular-nums",
          tone === "gold"
            ? "text-gold"
            : tone === "good"
              ? "text-profit"
              : tone === "bad"
                ? "text-loss"
                : "text-ink",
        )}
      >
        {value}
      </p>
      {sub && <p className="mt-0.5 truncate text-[11.5px] text-muted tabular-nums">{sub}</p>}
    </div>
  );
}

/* ================================================================== */
/*  Prop Analytics View: Insights | ROI | Firm Edge                    */
/* ================================================================== */

export function PropStatsView({
  mode = "insights",
  challenges,
  entries,
  feeLedger,
  activeChallenge,
  currency,
  entriesOverride,
}: {
  mode?: PropAnalyticsMode;
  challenges: Challenge[];
  entries: JournalEntry[];
  feeLedger: FeeLedgerEntry[];
  activeChallenge: Challenge | null;
  currency: CurrencyCode;
  entriesOverride?: JournalEntry[];
}) {
  const reduce = Boolean(useReducedMotion());

  // Firm Edge works with or without configured prop accounts — matches Backtesting Firm Edge 1:1
  if (mode === "edge") {
    return <FirmEdgeView entriesOverride={entriesOverride} />;
  }

  return (
    <PropLiveAnalytics
      mode={mode}
      challenges={challenges}
      entries={entries}
      feeLedger={feeLedger}
      activeChallenge={activeChallenge}
      currency={currency}
      reduce={reduce}
    />
  );
}

function PropLiveAnalytics({
  mode,
  challenges,
  entries,
  feeLedger,
  activeChallenge,
  currency,
  reduce,
}: {
  mode: "insights" | "roi";
  challenges: Challenge[];
  entries: JournalEntry[];
  feeLedger: FeeLedgerEntry[];
  activeChallenge: Challenge | null;
  currency: CurrencyCode;
  reduce: boolean;
}) {
  const { activePop, setActivePop, cancelClose, scheduleClose, bindPop } = useHoverPopover();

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

  const propEntries = useMemo(() => {
    const propIds = new Set(propChallenges.map((c) => c.id));
    const linked = entries.filter((e) => e.challengeId && propIds.has(e.challengeId));
    return linked.length > 0 ? linked : entries;
  }, [entries, propChallenges]);

  const cadence = useMemo(() => computePropMonthlyCadence(propEntries), [propEntries]);
  const [expandedMonth, setExpandedMonth] = useState<string | null>(
    () => cadence.months[0]?.monthKey ?? null,
  );

  const career = useMemo(() => {
    const evals = evaluations.filter((ev) => ev.accountKind === "evaluation");
    const funded = evaluations.filter(
      (ev) => ev.accountKind === "funded" || ev.accountStatus === "passed",
    );
    const passed = evals.filter((ev) => ev.accountStatus === "passed").length;
    const failed = evaluations.filter(
      (ev) => ev.accountStatus === "failed" || ev.health === "breached",
    ).length;
    const activeEvals = evals.filter((ev) => ev.accountStatus === "active").length;
    const finished = passed + failed;
    const passRatePct = finished > 0 ? Math.round((passed / finished) * 100) : null;
    const paidAccounts = evaluations.filter((ev) => ev.payoutsTotal > 0).length;

    const spent = feeSummary.spent;
    const payouts = feeSummary.paidOut;
    const netFromProps = feeSummary.propNet;
    const spendToGain = spent > 0 ? payouts / spent : null;
    const roiPct = spent > 0 ? ((payouts - spent) / spent) * 100 : null;
    const recoveredPct =
      spent > 0 ? Math.min(100, Math.round((payouts / spent) * 100)) : payouts > 0 ? 100 : 0;

    return {
      totalAccounts: evaluations.length,
      evalCount: evals.length,
      fundedCount: funded.length,
      paidAccounts,
      activeEvals,
      finished,
      passed,
      failed,
      passRatePct,
      netFromProps,
      spent,
      payouts,
      payoutCount: feeSummary.payoutCount,
      spendToGain,
      roiPct,
      recoveredPct,
    };
  }, [evaluations, feeSummary]);

  const feeBreakdown = useMemo(() => {
    let evalFees = 0;
    let resets = 0;
    let resetCount = 0;
    let activations = 0;
    let subscriptions = 0;
    for (const f of feeLedger) {
      if (f.kind === "eval_fee") evalFees += f.amount;
      else if (f.kind === "reset") {
        resets += f.amount;
        resetCount += 1;
      } else if (f.kind === "activation") activations += f.amount;
      else if (f.kind === "subscription") subscriptions += f.amount;
    }
    return { evalFees, resets, resetCount, activations, subscriptions };
  }, [feeLedger]);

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
    const counts = { drawdown: 0, dailyLoss: 0, other: 0 };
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
        { label: "Trailing / max drawdown", count: counts.drawdown, tone: "loss" as InsightTone },
        { label: "Daily loss limit", count: counts.dailyLoss, tone: "gold" as InsightTone },
        { label: "Manual / other", count: counts.other, tone: "neutral" as InsightTone },
      ],
    };
  }, [evaluations]);

  const firmGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        firmId: string;
        firmName: string;
        accounts: number;
        funded: number;
        passed: number;
        failed: number;
        spent: number;
        payouts: number;
      }
    >();

    for (const ev of evaluations) {
      const firmName = ev.challenge.firmName?.trim() || "Custom";
      const firmId = ev.challenge.firmId?.trim() || firmName.toLowerCase().replace(/\s+/g, "-");
      const cur = map.get(firmId) ?? {
        firmId,
        firmName,
        accounts: 0,
        funded: 0,
        passed: 0,
        failed: 0,
        spent: 0,
        payouts: 0,
      };
      cur.accounts += 1;
      if (ev.accountKind === "funded" || ev.accountStatus === "passed") cur.funded += 1;
      if (ev.accountStatus === "passed") cur.passed += 1;
      else if (ev.accountStatus === "failed" || ev.health === "breached") cur.failed += 1;
      cur.spent += ev.feesTotal;
      cur.payouts += ev.payoutsTotal;
      map.set(firmId, cur);
    }

    return [...map.values()].sort(
      (a, b) => b.payouts - b.spent - (a.payouts - a.spent) || b.accounts - a.accounts,
    );
  }, [evaluations]);

  const animatedNetGain = useOnceCountUp(career.netFromProps);

  const enterMotion = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

  if (propChallenges.length === 0) {
    return (
      <InsightSectionCard className="py-14 text-center">
        <div className="mx-auto flex justify-center">
          <InsightIconCircle tone="gold" size="lg">
            <Sparkles className="h-4.5 w-4.5" />
          </InsightIconCircle>
        </div>
        <h2 className="mt-4 text-[18px] font-semibold tracking-tight text-ink">
          No prop accounts yet
        </h2>
        <p className="mx-auto mt-1.5 max-w-sm text-[13px] text-muted">
          Add an evaluation or funded account in Trading Lab to track fees, payouts, and pass rate.
        </p>
        <div className="mt-5">
          <Link
            href="/lab"
            className="inline-flex h-10 items-center rounded-full bg-gold-strong px-5 text-[13px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover"
          >
            Open Trading Lab
          </Link>
        </div>
      </InsightSectionCard>
    );
  }

  /* ================================================================ */
  /*  ROI MODE (matches Backtesting PayoutsRoiView 1:1)               */
  /* ================================================================ */
  if (mode === "roi") {
    const netState: "profit" | "loss" | "zero" =
      career.netFromProps > 0 ? "profit" : career.netFromProps < 0 ? "loss" : "zero";

    const heroStats: {
      id: string;
      label: string;
      value: string;
      icon: ReactNode;
      iconTone: InsightTone;
      valueTone: "neutral" | "gold" | "good" | "bad";
      highlight?: boolean;
      popover: ReactNode;
    }[] = [
      {
        id: "prop-roi-spent",
        label: "Spent",
        value: formatMoney(career.spent, currency, { compact: true }),
        icon: <WalletIcon className="h-3.5 w-3.5" />,
        iconTone: "violet",
        valueTone: "neutral",
        popover: (
          <>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Spend breakdown
            </p>
            <PopRow label="Accounts" value={`${career.totalAccounts}`} />
            <PopRow label="Evaluation fees" value={formatMoney(feeBreakdown.evalFees, currency)} />
            {feeBreakdown.activations > 0 && (
              <PopRow label="Activation fees" value={formatMoney(feeBreakdown.activations, currency)} />
            )}
            {feeBreakdown.subscriptions > 0 && (
              <PopRow label="Subscriptions" value={formatMoney(feeBreakdown.subscriptions, currency)} />
            )}
            <PopRow
              label={`Resets (${feeBreakdown.resetCount})`}
              value={formatMoney(feeBreakdown.resets, currency)}
            />
            <div className="my-1.5 h-px bg-line-soft" />
            <PopRow label="Total spent" value={formatMoney(career.spent, currency)} />
          </>
        ),
      },
      {
        id: "prop-roi-payouts",
        label: "Payouts",
        value: formatMoney(career.payouts, currency, { compact: true }),
        icon: <PayoutIcon className="h-3.5 w-3.5" />,
        iconTone: "gold",
        valueTone: career.payouts > 0 ? "gold" : "neutral",
        highlight: career.payouts > 0,
        popover: (
          <>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Payout breakdown
            </p>
            <PopRow label="Withdrawals" value={`${career.payoutCount}`} />
            <PopRow label="Paid accounts" value={`${career.paidAccounts}`} />
            <div className="my-1.5 h-px bg-line-soft" />
            <PopRow
              label="Total received"
              value={formatMoney(career.payouts, currency)}
              tone={career.payouts > 0 ? "gold" : "neutral"}
            />
          </>
        ),
      },
      {
        id: "prop-roi-ratio",
        label: "Ratio",
        value: fmtRatio(career.spendToGain),
        icon: <RatioIcon className="h-3.5 w-3.5" />,
        iconTone: "blue",
        valueTone: career.spendToGain != null && career.spendToGain >= 1 ? "gold" : "neutral",
        popover: (
          <>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Return ratio
            </p>
            <PopRow label="Spend : Gain" value={fmtRatio(career.spendToGain)} tone="gold" />
            <PopRow
              label="Net ROI"
              value={
                career.roiPct != null
                  ? `${career.roiPct >= 0 ? "+" : ""}${Math.round(career.roiPct)}%`
                  : "—"
              }
              tone={
                career.roiPct != null && career.roiPct > 0
                  ? "good"
                  : career.roiPct != null && career.roiPct < 0
                    ? "bad"
                    : "neutral"
              }
            />
            <PopRow
              label="Break-even left"
              value={formatMoney(Math.max(0, career.spent - career.payouts), currency)}
            />
          </>
        ),
      },
      {
        id: "prop-roi-pass",
        label: "Pass",
        value: career.passRatePct != null ? `${career.passRatePct}%` : "—",
        icon: <ShieldCheck className="h-3.5 w-3.5" />,
        iconTone: "teal",
        valueTone: "neutral",
        popover: (
          <>
            <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Account outcomes
            </p>
            <PopRow
              label="Funded / Passed"
              value={`${career.fundedCount}`}
              tone={career.fundedCount > 0 ? "gold" : "neutral"}
            />
            <PopRow
              label="Failed"
              value={`${career.failed}`}
              tone={career.failed > 0 ? "bad" : "neutral"}
            />
            <PopRow label="In evaluation" value={`${career.activeEvals}`} />
            <div className="my-1.5 h-px bg-line-soft" />
            <PopRow label="Total accounts" value={`${career.totalAccounts}`} />
          </>
        ),
      },
    ];

    const journeyNodes: {
      id: string;
      label: string;
      count: number;
      tone: InsightTone;
      icon: ReactNode;
      popover: ReactNode;
    }[] = [
      {
        id: "prop-journey-bought",
        label: "Bought",
        count: career.totalAccounts,
        tone: "violet",
        icon: <WalletIcon className="h-4 w-4" />,
        popover: (
          <>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Accounts bought
            </p>
            <PopRow label="Total accounts" value={`${career.totalAccounts}`} />
            <PopRow label="Resets" value={`${feeBreakdown.resetCount}`} />
            <PopRow label="Total spend" value={formatMoney(career.spent, currency)} />
          </>
        ),
      },
      {
        id: "prop-journey-funded",
        label: "Funded",
        count: career.fundedCount,
        tone: "teal",
        icon: <ShieldCheck className="h-4 w-4" />,
        popover: (
          <>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Funded accounts
            </p>
            <PopRow label="Funded" value={`${career.fundedCount}`} tone="gold" />
            <PopRow
              label="Pass rate"
              value={career.passRatePct != null ? `${career.passRatePct}%` : "—"}
            />
            <PopRow
              label="Failed"
              value={`${career.failed}`}
              tone={career.failed > 0 ? "bad" : "neutral"}
            />
          </>
        ),
      },
      {
        id: "prop-journey-paid",
        label: "Paid",
        count: career.paidAccounts,
        tone: "gold",
        icon: <PayoutIcon className="h-4 w-4" />,
        popover: (
          <>
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
              Paid accounts
            </p>
            <PopRow
              label="Accounts paid"
              value={`${career.paidAccounts}`}
              tone={career.paidAccounts > 0 ? "gold" : "neutral"}
            />
            <PopRow label="Withdrawals" value={`${career.payoutCount}`} />
            <PopRow
              label="Net received"
              value={formatMoney(career.payouts, currency)}
              tone={career.payouts > 0 ? "gold" : "neutral"}
            />
          </>
        ),
      },
    ];

    return (
      <div className="space-y-5">
        {/* 1. Gold-Bordered Net Gain Hero Card */}
        <motion.div {...enterMotion(0)}>
          <InsightHeroCard>
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
              <div className="min-w-0">
                <InsightHeroBadge
                  icon={
                    netState === "profit" ? (
                      <TrendUpIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />
                    ) : netState === "loss" ? (
                      <TrendDownIcon className="h-3.5 w-3.5 text-[var(--tone-amber)]" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-[var(--tone-amber)]" />
                    )
                  }
                  label="Net Gain"
                  meta={`${career.totalAccounts} ${career.totalAccounts === 1 ? "acct" : "accts"}`}
                />

                <p
                  className={cn(
                    "mt-3 font-display text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums sm:text-[52px]",
                    netState === "profit"
                      ? "text-profit"
                      : netState === "loss"
                        ? "text-loss"
                        : "text-ink",
                  )}
                >
                  {fmtMoneySigned(animatedNetGain, currency)}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {career.roiPct != null && (
                    <InsightChip
                      tone={netState === "profit" ? "emerald" : netState === "loss" ? "loss" : "gold"}
                    >
                      {career.roiPct >= 0 ? "+" : ""}
                      {Math.round(career.roiPct)}% ROI
                    </InsightChip>
                  )}
                  <InsightChip tone={career.fundedCount > 0 ? "gold" : "neutral"}>
                    {career.fundedCount} funded
                  </InsightChip>
                </div>
              </div>

              <div className="grid shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4 lg:min-w-[460px]">
                {heroStats.map((s) => (
                  <InsightHeroStatBox
                    key={s.id}
                    tabIndex={0}
                    role="button"
                    aria-expanded={activePop?.id === s.id}
                    label={s.label}
                    value={s.value}
                    icon={s.icon}
                    iconTone={s.iconTone}
                    highlight={s.highlight}
                    valueTone={s.valueTone}
                    {...bindPop(s.id, s.popover)}
                  />
                ))}
              </div>
            </div>

            {/* Break-even progress bar */}
            <div className="mt-5 border-t border-line-soft pt-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-faint">
                    Break-even
                  </span>
                  <InsightChip
                    tone={
                      career.recoveredPct >= 100
                        ? "emerald"
                        : career.recoveredPct > 0
                          ? "gold"
                          : "neutral"
                    }
                    className="px-2 py-0 text-[10.5px]"
                  >
                    {career.recoveredPct}%
                  </InsightChip>
                </div>
                <span className="font-medium text-muted">
                  <span
                    className={cn(
                      "font-semibold",
                      career.payouts > 0 ? "text-gold" : "text-ink",
                    )}
                  >
                    {formatMoney(career.payouts, currency)}
                  </span>{" "}
                  recovered of{" "}
                  <span className="font-semibold text-ink">
                    {formatMoney(career.spent, currency)}
                  </span>
                </span>
              </div>
              <InsightProgressBar
                pct={career.recoveredPct}
                heightClass="h-2"
                barClassName={
                  career.recoveredPct >= 100
                    ? "bg-gradient-to-r from-emerald-400 to-gold"
                    : "bg-gradient-to-r from-amber-400 to-gold"
                }
                zeroDashed
              />
            </div>
          </InsightHeroCard>
        </motion.div>

        {/* 2. Journey Strip: Bought -> Funded -> Paid */}
        <motion.div {...enterMotion(0.05)}>
          <InsightSectionCard className="px-3 py-3 sm:px-6 sm:py-4">
            <div className="grid grid-cols-[minmax(0,auto)_minmax(10px,1fr)_minmax(0,auto)_minmax(10px,1fr)_minmax(0,auto)] items-center gap-1 sm:gap-4">
              {journeyNodes.map((node, idx) => (
                <div key={node.id} className="contents">
                  <div
                    tabIndex={0}
                    role="button"
                    aria-expanded={activePop?.id === node.id}
                    {...bindPop(node.id, node.popover)}
                    className="group flex min-w-0 cursor-pointer items-center gap-2 rounded-[14px] border border-transparent px-1.5 py-1.5 outline-none transition-[transform,border-color] duration-[180ms] hover:-translate-y-0.5 hover:border-gold focus-visible:border-gold sm:gap-3 sm:rounded-[16px] sm:px-2.5"
                  >
                    <InsightIconCircle tone={node.tone} size="md">
                      {node.icon}
                    </InsightIconCircle>
                    <div className="min-w-0 tabular-nums">
                      <span className="block truncate text-[10px] font-medium uppercase tracking-[0.04em] text-faint sm:text-[10.5px] sm:tracking-[0.07em]">
                        {node.label}
                      </span>
                      <span className="text-[17px] font-semibold leading-tight text-ink sm:text-[20px]">
                        {node.count}
                      </span>
                    </div>
                  </div>

                  {idx < journeyNodes.length - 1 && (
                    <div className="relative flex min-w-[10px] items-center" aria-hidden="true">
                      <motion.div
                        initial={reduce ? { scaleX: 1 } : { scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={
                          reduce
                            ? { duration: 0 }
                            : { duration: 0.5, delay: 0.1 + idx * 0.1, ease: [0.22, 1, 0.36, 1] }
                        }
                        style={{ transformOrigin: "left center" }}
                        className={cn(
                          "h-[2px] w-full rounded-full",
                          idx === 0
                            ? "bg-gradient-to-r from-violet-400/70 to-teal-400/70"
                            : "bg-gradient-to-r from-teal-400/70 to-amber-400/70",
                        )}
                      />
                      <ChevronRight className="-ml-1.5 h-3.5 w-3.5 shrink-0 text-gold/75" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </InsightSectionCard>
        </motion.div>

        {/* 3. Firms: Side-by-side cards with FirmLogo + PropFirmDonut */}
        {firmGroups.length > 0 && (
          <motion.div {...enterMotion(0.1)}>
            <InsightSectionCard>
              <InsightSectionHeader
                icon={<BuildingIcon className="h-3.5 w-3.5" />}
                iconTone="gold"
                title="Firms"
                right={`${firmGroups.length} ${firmGroups.length === 1 ? "firm" : "firms"}`}
              />

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {firmGroups.map((f) => {
                  const meta = firmMetaById(f.firmId);
                  const popId = `prop-firm-${f.firmId}`;
                  const firmNet = f.payouts - f.spent;
                  const firmRatio = f.spent > 0 ? f.payouts / f.spent : null;

                  const popover = (
                    <>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                        {f.firmName}
                      </p>
                      <PopRow label="Spent" value={formatMoney(f.spent, currency)} />
                      <PopRow
                        label="Payouts"
                        value={formatMoney(f.payouts, currency)}
                        tone={f.payouts > 0 ? "gold" : "neutral"}
                      />
                      <PopRow label="Ratio" value={fmtRatio(firmRatio)} tone="gold" />
                      <PopRow label="Accounts" value={`${f.accounts} (${f.funded} funded)`} />
                      <div className="my-1.5 h-px bg-line-soft" />
                      <PopRow
                        label="Net"
                        value={fmtMoneySigned(firmNet, currency)}
                        tone={firmNet > 0 ? "good" : firmNet < 0 ? "bad" : "neutral"}
                      />
                    </>
                  );

                  return (
                    <InsightSubCard
                      key={f.firmId}
                      tabIndex={0}
                      role="button"
                      aria-expanded={activePop?.id === popId}
                      {...bindPop(popId, popover)}
                      className={cn(
                        "flex cursor-pointer items-center justify-between gap-4 outline-none focus-visible:border-gold/55",
                        activePop?.id === popId && "border-gold/45 bg-[var(--inset-bg-hover)]",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3.5">
                        <FirmLogo firm={meta} fallbackMonogram={f.firmName.slice(0, 2).toUpperCase()} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-[15px] font-semibold tracking-tight text-ink">
                            {f.firmName}
                          </p>
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            <InsightChip
                              tone={f.funded > 0 ? "gold" : "neutral"}
                              className="px-2 py-0.5 text-[10.5px]"
                            >
                              {f.funded} funded
                            </InsightChip>
                            <span className="text-[11.5px] text-muted tabular-nums">
                              {f.accounts} {f.accounts === 1 ? "acct" : "accts"}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-4">
                        <PropFirmDonut
                          id={f.firmId}
                          spent={f.spent}
                          payouts={f.payouts}
                          net={firmNet}
                          reduced={reduce}
                        />
                        <div className="min-w-[78px] text-right tabular-nums">
                          <p
                            className={cn(
                              "text-[17px] font-semibold leading-tight",
                              firmNet > 0 ? "text-profit" : firmNet < 0 ? "text-loss" : "text-ink",
                            )}
                          >
                            {fmtMoneySigned(firmNet, currency, true)}
                          </p>
                          <p className="mt-0.5 text-[11px] text-faint">
                            {formatMoney(f.spent, currency, { compact: true })} spent
                          </p>
                        </div>
                      </div>
                    </InsightSubCard>
                  );
                })}
              </div>
            </InsightSectionCard>
          </motion.div>
        )}

        {/* 4. Accounts: InsightRowShell rows with spend->payout bar & hover popover */}
        <motion.div {...enterMotion(0.15)}>
          <InsightSectionCard>
            <InsightSectionHeader
              icon={<LayersIcon className="h-3.5 w-3.5" />}
              iconTone="gold"
              title="Accounts"
              right={`${evaluations.length} ${evaluations.length === 1 ? "account" : "accounts"}`}
            />

            <div className="space-y-2">
              {evaluations.map((ev) => {
                const c = ev.challenge;
                const popId = `prop-acct-${c.id}`;
                const meta = firmMetaById(c.firmId ?? "");
                const isFunded = ev.accountKind === "funded" || ev.accountStatus === "passed";
                const isFailed = ev.accountStatus === "failed" || ev.health === "breached";
                const dotTone: InsightTone = isFunded ? "gold" : isFailed ? "loss" : "blue";
                const chipTone: InsightTone = isFunded ? "gold" : isFailed ? "loss" : "blue";
                const stageLabel =
                  ev.accountKind === "funded"
                    ? "Funded"
                    : ev.accountStatus === "passed"
                      ? "Passed"
                      : isFailed
                        ? "Failed"
                        : "Eval";
                const rowNet = ev.payoutsTotal - ev.feesTotal;
                const rowRatio = ev.feesTotal > 0 ? ev.payoutsTotal / ev.feesTotal : null;
                const rowPct =
                  ev.feesTotal > 0
                    ? Math.min(100, Math.round((ev.payoutsTotal / ev.feesTotal) * 100))
                    : ev.payoutsTotal > 0
                      ? 100
                      : 0;
                const firmLabel = c.firmName?.trim() || "Custom";
                const sizeLabel = formatSizeLabel(c.startingBalance);

                const popover = (
                  <>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      {c.name}
                    </p>
                    <PopRow label="Balance" value={formatMoney(ev.currentBalance, currency)} />
                    <PopRow label="Total spent" value={formatMoney(ev.feesTotal, currency)} />
                    <PopRow
                      label="Payouts"
                      value={formatMoney(ev.payoutsTotal, currency)}
                      tone={ev.payoutsTotal > 0 ? "gold" : "neutral"}
                    />
                    <PopRow label="Ratio" value={fmtRatio(rowRatio)} tone="gold" />
                    <div className="my-1.5 h-px bg-line-soft" />
                    <PopRow
                      label="Net"
                      value={fmtMoneySigned(rowNet, currency)}
                      tone={rowNet > 0 ? "good" : rowNet < 0 ? "bad" : "neutral"}
                    />
                  </>
                );

                return (
                  <InsightRowShell
                    key={c.id}
                    active={activePop?.id === popId}
                    tabIndex={0}
                    role="button"
                    aria-expanded={activePop?.id === popId}
                    {...bindPop(popId, popover)}
                    className="flex cursor-pointer flex-wrap items-center gap-3 px-4 py-3 outline-none focus-visible:border-gold/55"
                  >
                    <div className="flex min-w-[200px] flex-1 items-center gap-2.5 md:max-w-[300px]">
                      <InsightStatusDot tone={dotTone} />
                      <FirmLogo
                        firm={meta}
                        fallbackMonogram={firmLabel.slice(0, 2).toUpperCase()}
                        size="xs"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <Link
                            href="/lab"
                            className="truncate text-[13.5px] font-semibold text-ink transition-colors hover:text-gold"
                          >
                            {c.name}
                          </Link>
                          <InsightChip tone={chipTone} className="shrink-0 px-2 py-0 text-[10px]">
                            {stageLabel}
                          </InsightChip>
                        </div>
                        <p className="truncate text-[11px] text-muted">
                          {firmLabel} · {c.planName?.trim() || sizeLabel}
                        </p>
                      </div>
                    </div>

                    <div className="hidden flex-1 items-center gap-2.5 md:flex">
                      <InsightProgressBar
                        pct={rowPct}
                        barClassName={
                          rowPct >= 100
                            ? "bg-gradient-to-r from-emerald-400 to-gold"
                            : "bg-gold"
                        }
                        zeroDashed
                      />
                      <span className="shrink-0 text-[11.5px] text-muted tabular-nums">
                        {formatMoney(ev.feesTotal, currency, { compact: true })} →{" "}
                        {formatMoney(ev.payoutsTotal, currency, { compact: true })}
                      </span>
                    </div>

                    <div className="ml-auto shrink-0 tabular-nums">
                      <span
                        className={cn(
                          "min-w-[74px] text-right text-[14px] font-semibold",
                          rowNet > 0 ? "text-profit" : rowNet < 0 ? "text-loss" : "text-ink",
                        )}
                      >
                        {fmtMoneySigned(rowNet, currency, true)}
                      </span>
                    </div>
                  </InsightRowShell>
                );
              })}
            </div>
          </InsightSectionCard>
        </motion.div>

        <AnimatePresence>
          {activePop && (
            <PropPortalPopover
              anchor={activePop}
              reduced={reduce}
              onClose={() => setActivePop(null)}
            />
          )}
        </AnimatePresence>
      </div>
    );
  }

  /* ================================================================ */
  /*  INSIGHTS MODE (matches BacktestingInsightsView 1:1)             */
  /* ================================================================ */
  const maxGoodSetups = Math.max(1, ...cadence.months.map((m) => m.goodSetups));
  const bestKey = cadence.bestMonth?.monthKey ?? null;
  const lastKey = cadence.lastMonth?.monthKey ?? null;
  const worstDay = tightestDays[0] ?? null;

  const activeMeta = activeEval ? firmMetaById(activeEval.challenge.firmId ?? "") : undefined;
  const activeFirmName = activeEval?.challenge.firmName?.trim() || "Prop Account";
  const activePlanName =
    activeEval?.challenge.planName?.trim() ||
    (activeEval?.accountKind === "funded" ? "Funded" : "Evaluation");
  const activeStageTone: InsightTone =
    activeEval?.accountKind === "funded" || activeEval?.accountStatus === "passed"
      ? "gold"
      : activeEval?.accountStatus === "failed" || activeEval?.health === "breached"
        ? "loss"
        : "blue";
  const activeStageLabel =
    activeEval?.accountKind === "funded"
      ? "Funded"
      : activeEval?.accountStatus === "passed"
        ? "Passed"
        : activeEval?.accountStatus === "failed" || activeEval?.health === "breached"
          ? "Failed"
          : "Evaluation";

  const targetProgressPct =
    activeEval &&
    activeEval.accountKind === "evaluation" &&
    activeEval.profitTargetAmount != null &&
    activeEval.profitTargetAmount > 0
      ? Math.max(
          0,
          Math.min(
            100,
            Math.round(
              ((activeEval.profitTargetAmount - Math.max(0, activeEval.distanceToTarget)) /
                activeEval.profitTargetAmount) *
                100,
            ),
          ),
        )
      : null;

  return (
    <div className="space-y-5">
      {/* 1. Gold-Bordered Active Prop Account Hero (matching Backtesting "Best Fit" Hero) */}
      {activeEval && (
        <motion.div {...enterMotion(0)}>
          <InsightHeroCard>
            <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-start">
              <div className="min-w-0 flex-1">
                <InsightHeroBadge
                  icon={<Trophy className="h-3.5 w-3.5 text-[var(--tone-amber)]" />}
                  label="Active Account"
                  meta={`${career.totalAccounts} ${career.totalAccounts === 1 ? "acct" : "accts"}`}
                />

                <div className="mt-3 flex items-center gap-3">
                  <FirmLogo
                    firm={activeMeta}
                    fallbackMonogram={activeFirmName.slice(0, 2).toUpperCase()}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <h2 className="font-display text-[22px] font-semibold tracking-[-0.02em] text-ink sm:text-[24px]">
                        {activeEval.challenge.name}
                      </h2>
                      <span className="text-[13.5px] font-medium text-muted">
                        {activeFirmName} · {activePlanName}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <InsightChip tone={activeStageTone}>{activeStageLabel}</InsightChip>
                  {activeEval.challenge.drawdownMode && (
                    <InsightChip tone="neutral" className="font-medium">
                      {activeEval.challenge.drawdownMode === "static"
                        ? "Static DD"
                        : activeEval.challenge.trailingBasis === "eod"
                          ? "EOD Trailing"
                          : "Live Trailing"}
                    </InsightChip>
                  )}
                  {activeEval.challenge.dailyLossLimit != null && (
                    <InsightChip tone="violet" className="font-medium">
                      DLL {formatMoney(activeEval.challenge.dailyLossLimit, currency, { compact: true })}
                    </InsightChip>
                  )}
                  <Link
                    href="/lab"
                    className="ml-1 inline-flex items-center gap-0.5 text-[12px] font-medium text-muted transition-colors hover:text-gold"
                  >
                    Lab <ChevronRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>

              {/* Compact 4-tile KPI Cluster with hover popovers */}
              <div className="grid w-full shrink-0 grid-cols-2 gap-2.5 sm:grid-cols-4 lg:w-auto lg:min-w-[440px]">
                <InsightHeroStatBox
                  tabIndex={0}
                  role="button"
                  aria-expanded={activePop?.id === "ins-room"}
                  label="Room"
                  value={
                    Number.isFinite(activeEval.roomToFail)
                      ? formatMoney(activeEval.roomToFail, currency, { compact: true })
                      : "∞"
                  }
                  highlight
                  valueTone={
                    Number.isFinite(activeEval.roomToFail) && activeEval.roomToFail <= 0
                      ? "bad"
                      : "gold"
                  }
                  {...bindPop(
                    "ins-room",
                    <>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                        Drawdown Cushion
                      </p>
                      <PopRow
                        label="Room to floor"
                        value={
                          Number.isFinite(activeEval.roomToFail)
                            ? formatMoney(activeEval.roomToFail, currency)
                            : "No max DD"
                        }
                        tone={
                          Number.isFinite(activeEval.roomToFail) && activeEval.roomToFail <= 0
                            ? "bad"
                            : "gold"
                        }
                      />
                      <PopRow
                        label="Floor"
                        value={formatMoney(activeEval.drawdown.threshold, currency)}
                      />
                      <PopRow
                        label="Balance"
                        value={formatMoney(activeEval.currentBalance, currency)}
                      />
                    </>,
                  )}
                />

                <InsightHeroStatBox
                  tabIndex={0}
                  role="button"
                  aria-expanded={activePop?.id === "ins-balance"}
                  label="Balance"
                  value={formatMoney(activeEval.currentBalance, currency, { compact: true })}
                  {...bindPop(
                    "ins-balance",
                    <>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                        Account Equity
                      </p>
                      <PopRow
                        label="Current"
                        value={formatMoney(activeEval.currentBalance, currency)}
                      />
                      {activeEval.challenge.startingBalance != null && (
                        <PopRow
                          label="Starting"
                          value={formatMoney(activeEval.challenge.startingBalance, currency)}
                        />
                      )}
                      {activeEval.accountKind === "evaluation" &&
                        activeEval.profitTargetAmount != null && (
                          <PopRow
                            label="To target"
                            value={formatMoney(Math.max(0, activeEval.distanceToTarget), currency)}
                            tone="gold"
                          />
                        )}
                      <PopRow label="Trades" value={`${activeEval.tradesCount}`} />
                    </>,
                  )}
                />

                <InsightHeroStatBox
                  tabIndex={0}
                  role="button"
                  aria-expanded={activePop?.id === "ins-pass"}
                  label="Pass"
                  value={career.passRatePct != null ? `${career.passRatePct}%` : "—"}
                  valueTone={
                    career.passRatePct != null && career.passRatePct >= 50 ? "good" : "neutral"
                  }
                  {...bindPop(
                    "ins-pass",
                    <>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                        Career Pass Rate
                      </p>
                      <PopRow label="Passed" value={`${career.passed}`} tone="good" />
                      <PopRow
                        label="Failed"
                        value={`${career.failed}`}
                        tone={career.failed > 0 ? "bad" : "neutral"}
                      />
                      <PopRow label="Active evals" value={`${career.activeEvals}`} />
                    </>,
                  )}
                />

                <InsightHeroStatBox
                  tabIndex={0}
                  role="button"
                  aria-expanded={activePop?.id === "ins-net"}
                  label="Net"
                  value={fmtMoneySigned(career.netFromProps, currency, true)}
                  valueTone={
                    career.netFromProps > 0
                      ? "good"
                      : career.netFromProps < 0
                        ? "bad"
                        : "gold"
                  }
                  {...bindPop(
                    "ins-net",
                    <>
                      <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                        Career Prop Net
                      </p>
                      <PopRow label="Paid to firms" value={formatMoney(career.spent, currency)} />
                      <PopRow
                        label="Payouts"
                        value={formatMoney(career.payouts, currency)}
                        tone={career.payouts > 0 ? "gold" : "neutral"}
                      />
                      <div className="my-1.5 h-px bg-line-soft" />
                      <PopRow
                        label="Net"
                        value={fmtMoneySigned(career.netFromProps, currency)}
                        tone={
                          career.netFromProps > 0
                            ? "good"
                            : career.netFromProps < 0
                              ? "bad"
                              : "neutral"
                        }
                      />
                    </>,
                  )}
                />
              </div>
            </div>

            {/* Target Progress Strip (for active evaluations) */}
            {targetProgressPct != null && activeEval.profitTargetAmount != null && (
              <div className="mt-5 border-t border-line-soft pt-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-faint">
                      Target Progress
                    </span>
                    <InsightChip
                      tone={targetProgressPct >= 100 ? "emerald" : "gold"}
                      className="px-2 py-0 text-[10.5px]"
                    >
                      {targetProgressPct}%
                    </InsightChip>
                  </div>
                  <span className="font-medium text-muted">
                    <span className="font-semibold text-ink">
                      {formatMoney(Math.max(0, activeEval.distanceToTarget), currency)}
                    </span>{" "}
                    to target
                  </span>
                </div>
                <InsightProgressBar
                  pct={targetProgressPct}
                  heightClass="h-2"
                  barClassName="bg-gradient-to-r from-emerald-400 to-gold"
                  zeroDashed
                />
              </div>
            )}
          </InsightHeroCard>
        </motion.div>
      )}

      {/* 2. Cadence & Survival 4-Tile Strip (matching Backtesting Insights) */}
      <motion.div {...enterMotion(0.05)} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <PropMetricTile
          icon={<Flame className="h-3.5 w-3.5" />}
          iconTone="gold"
          label="Best Month"
          value={cadence.bestMonth ? cadence.bestMonth.label : "—"}
          sub={
            cadence.bestMonth
              ? `${cadence.bestMonth.goodSetups} setups · ${fmtMoneySigned(cadence.bestMonth.netPnl, currency, true)}`
              : "No prop trades yet"
          }
          tone="gold"
        />
        <PropMetricTile
          icon={<Target className="h-3.5 w-3.5" />}
          iconTone="emerald"
          label="Good / Month"
          value={cadence.months.length > 0 ? cadence.avgGoodPerMonth.toFixed(1) : "—"}
          sub={
            cadence.totalTrades > 0
              ? `${cadence.totalGoodSetups} of ${cadence.totalTrades} trades`
              : "Log trades to track"
          }
          tone="good"
        />
        <PropMetricTile
          icon={<Zap className="h-3.5 w-3.5" />}
          iconTone="blue"
          label="Good / Week"
          value={cadence.months.length > 0 ? cadence.avgGoodPerWeek.toFixed(1) : "—"}
          sub={`${cadence.months.length} ${cadence.months.length === 1 ? "mo" : "mos"} tracked`}
        />
        <PropMetricTile
          icon={<ShieldCheck className="h-3.5 w-3.5" />}
          iconTone={worstDay && worstDay.pnl < 0 ? "loss" : "violet"}
          label="Tightest Day"
          value={worstDay ? fmtMoneySigned(worstDay.pnl, currency, true) : "—"}
          sub={worstDay ? `${worstDay.date} · ${worstDay.trades}t` : "Clean record"}
          tone={worstDay && worstDay.pnl < 0 ? "bad" : "neutral"}
        />
      </motion.div>

      {/* 3. Tightest Days + What Ends Your Accounts (2-column InsightSectionCards) */}
      <motion.div {...enterMotion(0.1)} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<Zap className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Tightest Days"
            right={
              activeEval?.challenge.dailyLossLimit != null
                ? `DLL ${formatMoney(activeEval.challenge.dailyLossLimit, currency, { compact: true })}`
                : "Worst sessions"
            }
          />

          {tightestDays.length === 0 ? (
            <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-4 py-8 text-center text-[13px] text-faint">
              No trades logged on {activeEval?.challenge.name ?? "active account"} yet.
            </div>
          ) : (
            <div className="space-y-2">
              {tightestDays.map((d) => (
                <InsightRowShell key={d.date} className="overflow-hidden">
                  <Link
                    href={`/journal?date=${d.date}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 text-[13px]"
                  >
                    <div className="flex items-center gap-2.5">
                      <InsightStatusDot tone={d.pnl < 0 ? "loss" : d.pnl > 0 ? "emerald" : "neutral"} />
                      <span className="font-semibold text-ink tabular-nums">{d.date}</span>
                    </div>
                    <InsightChip tone="neutral" className="px-2 py-0 text-[10.5px] font-medium">
                      {d.trades} {d.trades === 1 ? "trade" : "trades"}
                    </InsightChip>
                    <span
                      className={cn(
                        "min-w-[78px] text-right font-semibold tabular-nums",
                        d.pnl > 0 ? "text-profit" : d.pnl < 0 ? "text-loss" : "text-muted",
                      )}
                    >
                      {fmtMoneySigned(d.pnl, currency)}
                    </span>
                  </Link>
                </InsightRowShell>
              ))}
            </div>
          )}
        </InsightSectionCard>

        <InsightSectionCard>
          <InsightSectionHeader
            icon={<AlertIcon className="h-3.5 w-3.5" />}
            iconTone="loss"
            title="What Ends Your Accounts"
            right={`${failureReasons.total} ${failureReasons.total === 1 ? "failure" : "failures"}`}
          />

          {failureReasons.total === 0 ? (
            <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-4 py-8 text-center text-[13px] text-faint">
              No failed accounts recorded yet.
            </div>
          ) : (
            <div className="space-y-2">
              {failureReasons.rows.map((r) => {
                const pct = Math.round((r.count / failureReasons.total) * 100);
                return (
                  <InsightRowShell key={r.label} className="px-4 py-3">
                    <div className="mb-2 flex items-center justify-between gap-2 text-[13px]">
                      <div className="flex items-center gap-2">
                        <InsightStatusDot tone={r.tone} />
                        <span className="font-medium text-ink">{r.label}</span>
                      </div>
                      <span className="text-[12px] font-semibold text-muted tabular-nums">
                        {r.count} of {failureReasons.total}
                      </span>
                    </div>
                    <InsightProgressBar
                      pct={pct}
                      barClassName={
                        r.tone === "loss"
                          ? "bg-gradient-to-r from-rose-400 to-amber-400"
                          : r.tone === "gold"
                            ? "bg-gold"
                            : "bg-muted/60"
                      }
                      zeroDashed
                    />
                  </InsightRowShell>
                );
              })}
            </div>
          )}
        </InsightSectionCard>
      </motion.div>

      {/* 4. Month-by-Month & Weekly Setup Breakdown (matching Backtesting Insights) */}
      {cadence.months.length > 0 && (
        <motion.div {...enterMotion(0.15)}>
          <InsightSectionCard>
            <InsightSectionHeader
              icon={<CalendarDays className="h-3.5 w-3.5" />}
              iconTone="gold"
              title="Monthly & Weekly Setups"
              right={`${cadence.months.length} ${cadence.months.length === 1 ? "month" : "months"}`}
            />

            <div className="space-y-2">
              {cadence.months.map((m) => {
                const isOpen = expandedMonth === m.monthKey;
                const gs = gradeStyle(m.grade);
                const barPct = Math.max(8, Math.round((m.goodSetups / maxGoodSetups) * 100));
                const isBest = m.monthKey === bestKey && cadence.months.length > 1;
                const isLast = m.monthKey === lastKey && m.monthKey !== bestKey;

                return (
                  <InsightRowShell key={m.monthKey} active={isOpen} className="overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setExpandedMonth(isOpen ? null : m.monthKey)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left"
                    >
                      <ChevronRight
                        className={cn(
                          "h-4 w-4 shrink-0 text-faint transition-transform duration-200",
                          isOpen && "rotate-90 text-gold",
                        )}
                      />

                      <div className="flex min-w-[130px] items-center gap-2">
                        <InsightStatusDot tone={gs.dotTone} />
                        <span className="text-[14px] font-semibold text-ink tabular-nums">
                          {m.label}
                        </span>
                        {isBest && (
                          <InsightChip tone="gold" className="px-2 text-[10px]">
                            Best
                          </InsightChip>
                        )}
                        {isLast && (
                          <InsightChip tone="neutral" className="px-2 text-[10px] font-medium">
                            Latest
                          </InsightChip>
                        )}
                      </div>

                      <div className="hidden flex-1 items-center gap-2.5 md:flex">
                        <InsightProgressBar pct={barPct} barClassName={gs.bar} animate={false} />
                        <InsightChip tone={gs.pillTone} className="px-2 text-[10.5px]">
                          {m.grade}
                        </InsightChip>
                      </div>

                      <div className="ml-auto flex items-center gap-4 text-[12.5px] tabular-nums sm:gap-6">
                        <div className="text-right">
                          <span className="font-semibold text-ink">{m.goodSetups}</span>
                          <span className="ml-1 text-[11px] text-faint">setups</span>
                        </div>
                        <div className="hidden text-right sm:block">
                          <span className="font-semibold text-gold">
                            {m.goodSetupsPerWeek.toFixed(1)}
                          </span>
                          <span className="ml-1 text-[11px] text-faint">/wk</span>
                        </div>
                        <div className="hidden text-right sm:block">
                          <span className="font-medium text-muted">
                            {Math.round(m.winRatePct)}%
                          </span>
                        </div>
                        <div
                          className={cn(
                            "min-w-[78px] text-right font-semibold",
                            m.netPnl > 0
                              ? "text-profit"
                              : m.netPnl < 0
                                ? "text-loss"
                                : "text-muted",
                          )}
                        >
                          {fmtMoneySigned(m.netPnl, currency, true)}
                        </div>
                      </div>
                    </button>

                    <AnimatePresence initial={false}>
                      {isOpen && (
                        <motion.div
                          initial={reduce ? false : { height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={reduce ? undefined : { height: 0, opacity: 0 }}
                          transition={{ duration: 0.2, ease: "easeOut" }}
                          className="overflow-hidden border-t border-line-soft"
                        >
                          <div className="grid grid-cols-2 gap-2.5 p-3.5 sm:grid-cols-3 lg:grid-cols-5">
                            {m.weeks.map((w) => (
                              <div
                                key={w.weekIndex}
                                className="rounded-[14px] border border-line-soft bg-surface/65 p-3 transition-colors hover:border-gold/25"
                              >
                                <div className="flex items-center justify-between">
                                  <span className="text-[11px] font-semibold text-gold">
                                    {w.label}
                                  </span>
                                  <span className="text-[10.5px] text-faint tabular-nums">
                                    {w.dateRange}
                                  </span>
                                </div>
                                <div className="mt-2 flex items-baseline justify-between tabular-nums">
                                  <span className="text-[18px] font-semibold text-ink">
                                    {w.goodSetups}
                                    <span className="ml-1 text-[10.5px] font-normal text-faint">
                                      good
                                    </span>
                                  </span>
                                  <span className="text-[11px] text-muted">
                                    {w.totalTrades}t · {Math.round(w.winRatePct)}%
                                  </span>
                                </div>
                                <p
                                  className={cn(
                                    "mt-1 text-[12px] font-semibold tabular-nums",
                                    w.netPnl > 0
                                      ? "text-profit"
                                      : w.netPnl < 0
                                        ? "text-loss"
                                        : "text-muted",
                                  )}
                                >
                                  {fmtMoneySigned(w.netPnl, currency, true)}
                                </p>
                              </div>
                            ))}
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </InsightRowShell>
                );
              })}
            </div>
          </InsightSectionCard>
        </motion.div>
      )}

      <AnimatePresence>
        {activePop && (
          <PropPortalPopover
            anchor={activePop}
            reduced={reduce}
            onClose={() => setActivePop(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
