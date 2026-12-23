"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type FocusEvent as ReactFocusEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  computePortfolioEconomics,
  type SessionEconomicsRow,
} from "@/lib/backtesting/firm-analytics";
import { saveBacktestSession, type PersistedSession } from "@/lib/backtesting/persistence";
import { firmMetaById } from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { formatMoney } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  ChevronRight,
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
  type InsightTone,
} from "@/components/backtesting/backtesting-insights";

/* ------------------------------------------------------------------ */
/*  Compact icons matching Insights IconWrap stroke language           */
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

/* ------------------------------------------------------------------ */
/*  Count-up hook (once per visit, 240ms ease-out, reduced-motion)     */
/* ------------------------------------------------------------------ */

let roiVisitAnimated = false;

function useOnceCountUp(target: number): number {
  const [val, setVal] = useState<number>(() => {
    if (typeof window === "undefined") return target;
    if (roiVisitAnimated || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      return target;
    }
    return 0;
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (roiVisitAnimated || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVal(target);
      return;
    }
    roiVisitAnimated = true;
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

function FirmDonut({
  id,
  spentUsd,
  netPayoutsUsd,
  netGainUsd,
  reduced,
}: {
  id: string;
  spentUsd: number;
  netPayoutsUsd: number;
  netGainUsd: number;
  reduced: boolean;
}) {
  const size = 54;
  const stroke = 4.25;
  const r = (size - stroke) / 2 - 1;
  const c = 2 * Math.PI * r;
  const total = spentUsd + netPayoutsUsd;
  const payoutShare = total > 0 ? Math.min(1, Math.max(0, netPayoutsUsd / total)) : 0;
  const hasPayout = netPayoutsUsd > 0;
  const offset = c - payoutShare * c;
  const gradId = `roi-donut-${id.replace(/[^a-zA-Z0-9_-]/g, "")}`;

  return (
    <div className="relative flex h-[54px] w-[54px] shrink-0 items-center justify-center" aria-hidden>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={netGainUsd > 0 ? "#34d399" : "#f5c96b"} />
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
              stroke="currentColor"
              strokeWidth={stroke}
              className="text-white/[0.08] in-[data-theme='light']:text-black/[0.08]"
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
            {/* Subtle inner hairline ring */}
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r - 4}
              fill="none"
              stroke="currentColor"
              strokeWidth="1"
              className="text-white/[0.07] in-[data-theme='light']:text-black/[0.08]"
            />
            {/* Designed dashed gold ring at 0% — intentional, never looks broken */}
            <motion.circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke="rgba(229, 185, 107, 0.45)"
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
      <span
        className={cn(
          "pointer-events-none absolute text-[11px] font-semibold tabular-nums",
          hasPayout ? "text-gold" : "text-gold/75",
        )}
      >
        {hasPayout ? `${Math.round(payoutShare * 100)}%` : "0%"}
      </span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Viewport-Clamped Portal Popover (never covers the hovered target)  */
/* ------------------------------------------------------------------ */

interface RoiPopoverAnchor {
  id: string;
  rect: DOMRect;
  content: ReactNode;
  pinned: boolean;
}

function RoiPortalPopover({
  anchor,
  reduced,
  onClose,
  onKeepOpen,
  onLeave,
}: {
  anchor: RoiPopoverAnchor;
  reduced: boolean;
  onClose: () => void;
  onKeepOpen: () => void;
  onLeave: () => void;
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

    // Place cleanly below target, or cleanly above if near viewport bottom — never overlaps target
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
    window.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      ref={popRef}
      role="tooltip"
      onMouseEnter={onKeepOpen}
      onMouseLeave={onLeave}
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.97 }}
      transition={reduced ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="fixed z-[90] rounded-[18px] border border-gold/25 bg-[#121318]/96 p-3.5 text-left shadow-[0_22px_54px_rgba(0,0,0,0.68)] backdrop-blur-2xl in-[data-theme='light']:bg-white/96 in-[data-theme='light']:shadow-[0_14px_34px_rgba(0,0,0,0.14)]"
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

function fmtRatio(mult: number | null): string {
  if (mult == null) return "—";
  return `1 : ${mult.toFixed(2)}`;
}

function fmtSignedMoney(n: number): string {
  if (Math.abs(n) < 0.005) return "$0";
  return `${n > 0 ? "+" : "−"}${formatMoney(Math.abs(n))}`;
}

/* ================================================================== */
/*  ROI Tab (shared design language with Insights & Firm Edge)         */
/* ================================================================== */

export function PayoutsRoiView({
  sessions,
  onReload,
}: {
  sessions: PersistedSession[];
  onReload: () => Promise<void>;
  onNewSession?: () => void;
}) {
  const reduce = Boolean(useReducedMotion());
  const econ = useMemo(() => computePortfolioEconomics(sessions), [sessions]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [evalInput, setEvalInput] = useState("");
  const [actInput, setActInput] = useState("");
  const [resetsInput, setResetsInput] = useState("");
  const [saving, setSaving] = useState(false);

  const [activePop, setActivePop] = useState<RoiPopoverAnchor | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const animatedNetGain = useOnceCountUp(econ.netGainAfterSpendUsd);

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

  const bindPop = useCallback(
    (id: string, content: ReactNode) => ({
      onMouseEnter: (e: ReactMouseEvent<HTMLElement>) => {
        cancelClose();
        const rect = e.currentTarget.getBoundingClientRect();
        setActivePop((cur) => (cur?.pinned ? cur : { id, rect, content, pinned: false }));
      },
      onMouseLeave: () => scheduleClose(),
      onFocus: (e: ReactFocusEvent<HTMLElement>) => {
        cancelClose();
        const rect = e.currentTarget.getBoundingClientRect();
        setActivePop({ id, rect, content, pinned: false });
      },
      onBlur: (e: ReactFocusEvent<HTMLElement>) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setActivePop((cur) => (cur?.id === id && !cur.pinned ? null : cur));
        }
      },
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
    [cancelClose, scheduleClose],
  );

  const startEdit = (row: SessionEconomicsRow) => {
    setActivePop(null);
    setEditingId(row.sessionId);
    setEvalInput(String(row.evalCostUsd));
    setActInput(String(row.activationCostUsd));
    setResetsInput(String(row.resetsCount));
  };

  const handleSaveCost = async (sessionId: string) => {
    const target = sessions.find((s) => s.id === sessionId);
    if (!target) return;
    setSaving(true);
    try {
      const nextEval = Number(evalInput);
      const nextAct = Number(actInput);
      const nextResets = Math.max(0, Math.floor(Number(resetsInput) || 0));
      await saveBacktestSession({
        ...target,
        config: {
          ...target.config,
          purchaseCostUsd: Number.isFinite(nextEval) && nextEval >= 0 ? nextEval : 0,
          activationFeeUsd: Number.isFinite(nextAct) && nextAct >= 0 ? nextAct : 0,
          resetsCount: nextResets,
        },
      });
      await onReload();
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  /* ---- Empty state (no second primary button; header "New session" is the only primary) ---- */
  if (econ.totalPropAccounts === 0) {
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
      </InsightSectionCard>
    );
  }

  const netState: "profit" | "loss" | "zero" =
    econ.netGainAfterSpendUsd > 0
      ? "profit"
      : econ.netGainAfterSpendUsd < 0
        ? "loss"
        : "zero";

  const totalResets = Math.max(0, econ.totalAttemptsWithResets - econ.totalPropAccounts);
  const evalFeesTotal = econ.rows.reduce((s, r) => s + r.evalCostUsd, 0);
  const actFeesTotal = econ.rows.reduce((s, r) => s + r.activationCostUsd, 0);
  const resetFeesTotal = Math.max(0, econ.totalSpentUsd - evalFeesTotal - actFeesTotal);
  const totalPayoutCount = econ.rows.reduce((s, r) => s + r.payoutCount, 0);
  const paidAccountsCount = econ.rows.filter((r) => r.netPayoutsUsd > 0).length;
  const activeEvalCount = Math.max(
    0,
    econ.totalPropAccounts - econ.fundedCount - econ.breachedCount,
  );
  const recoveredPct =
    econ.totalSpentUsd > 0
      ? Math.min(100, Math.round((econ.totalNetPayoutsUsd / econ.totalSpentUsd) * 100))
      : econ.totalNetPayoutsUsd > 0
        ? 100
        : 0;

  const enterMotion = (delay: number) =>
    reduce
      ? {}
      : {
          initial: { opacity: 0, y: 10 },
          animate: { opacity: 1, y: 0 },
          transition: { duration: 0.24, delay, ease: [0.22, 1, 0.36, 1] as const },
        };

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
      id: "hero-spent",
      label: "Spent",
      value: formatMoney(econ.totalSpentUsd),
      icon: <WalletIcon className="h-3.5 w-3.5" />,
      iconTone: "violet",
      valueTone: "neutral",
      popover: (
        <>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Spend breakdown
          </p>
          <PopRow label="Accounts" value={`${econ.totalPropAccounts}`} />
          <PopRow label="Evaluation fees" value={formatMoney(evalFeesTotal)} />
          {actFeesTotal > 0 && <PopRow label="Activation fees" value={formatMoney(actFeesTotal)} />}
          <PopRow label={`Resets (${totalResets})`} value={formatMoney(resetFeesTotal)} />
          <div className="my-1.5 h-px bg-line-soft" />
          <PopRow label="Total spent" value={formatMoney(econ.totalSpentUsd)} />
        </>
      ),
    },
    {
      id: "hero-payouts",
      label: "Payouts",
      value: formatMoney(econ.totalNetPayoutsUsd),
      icon: <PayoutIcon className="h-3.5 w-3.5" />,
      iconTone: "gold",
      valueTone: econ.totalNetPayoutsUsd > 0 ? "gold" : "neutral",
      highlight: econ.totalNetPayoutsUsd > 0,
      popover: (
        <>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Payout breakdown
          </p>
          <PopRow label="Withdrawals" value={`${totalPayoutCount}`} />
          <PopRow label="Gross payouts" value={formatMoney(econ.totalGrossPayoutsUsd)} />
          <PopRow label="Firm split" value={formatMoney(econ.totalFirmSplitPaidUsd)} />
          <div className="my-1.5 h-px bg-line-soft" />
          <PopRow
            label="Net received"
            value={formatMoney(econ.totalNetPayoutsUsd)}
            tone={econ.totalNetPayoutsUsd > 0 ? "gold" : "neutral"}
          />
        </>
      ),
    },
    {
      id: "hero-ratio",
      label: "Ratio",
      value: fmtRatio(econ.spendToGainMultiple),
      icon: <RatioIcon className="h-3.5 w-3.5" />,
      iconTone: "blue",
      valueTone:
        econ.spendToGainMultiple != null && econ.spendToGainMultiple >= 1 ? "gold" : "neutral",
      popover: (
        <>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Return ratio
          </p>
          <PopRow label="Spend : Gain" value={fmtRatio(econ.spendToGainMultiple)} tone="gold" />
          <PopRow
            label="Net ROI"
            value={
              econ.roiPct != null
                ? `${econ.roiPct >= 0 ? "+" : ""}${Math.round(econ.roiPct)}%`
                : "—"
            }
            tone={
              econ.roiPct != null && econ.roiPct > 0
                ? "good"
                : econ.roiPct != null && econ.roiPct < 0
                  ? "bad"
                  : "neutral"
            }
          />
          <PopRow
            label="Break-even left"
            value={formatMoney(Math.max(0, econ.totalSpentUsd - econ.totalNetPayoutsUsd))}
          />
        </>
      ),
    },
    {
      id: "hero-pass",
      label: "Pass",
      value: `${Math.round(econ.passRatePct)}%`,
      icon: <ShieldCheck className="h-3.5 w-3.5" />,
      iconTone: "teal",
      valueTone: "neutral",
      popover: (
        <>
          <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Account outcomes
          </p>
          <PopRow
            label="Funded"
            value={`${econ.fundedCount}`}
            tone={econ.fundedCount > 0 ? "gold" : "neutral"}
          />
          <PopRow
            label="Failed"
            value={`${econ.breachedCount}`}
            tone={econ.breachedCount > 0 ? "bad" : "neutral"}
          />
          <PopRow label="In evaluation" value={`${activeEvalCount}`} />
          <div className="my-1.5 h-px bg-line-soft" />
          <PopRow label="Total attempts" value={`${econ.totalAttemptsWithResets}`} />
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
      id: "journey-bought",
      label: "Bought",
      count: econ.totalPropAccounts,
      tone: "violet",
      icon: <WalletIcon className="h-4 w-4" />,
      popover: (
        <>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Evaluations bought
          </p>
          <PopRow label="Accounts" value={`${econ.totalPropAccounts}`} />
          <PopRow label="Resets" value={`${totalResets}`} />
          <PopRow label="Total spend" value={formatMoney(econ.totalSpentUsd)} />
        </>
      ),
    },
    {
      id: "journey-funded",
      label: "Funded",
      count: econ.fundedCount,
      tone: "teal",
      icon: <ShieldCheck className="h-4 w-4" />,
      popover: (
        <>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Funded accounts
          </p>
          <PopRow label="Funded" value={`${econ.fundedCount}`} tone="gold" />
          <PopRow label="Pass rate" value={`${Math.round(econ.passRatePct)}%`} />
          <PopRow label="Failed" value={`${econ.breachedCount}`} tone={econ.breachedCount > 0 ? "bad" : "neutral"} />
        </>
      ),
    },
    {
      id: "journey-paid",
      label: "Paid",
      count: paidAccountsCount,
      tone: "gold",
      icon: <PayoutIcon className="h-4 w-4" />,
      popover: (
        <>
          <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
            Paid accounts
          </p>
          <PopRow label="Accounts paid" value={`${paidAccountsCount}`} tone={paidAccountsCount > 0 ? "gold" : "neutral"} />
          <PopRow label="Withdrawals" value={`${totalPayoutCount}`} />
          <PopRow label="Net received" value={formatMoney(econ.totalNetPayoutsUsd)} tone={econ.totalNetPayoutsUsd > 0 ? "gold" : "neutral"} />
        </>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      {/* 1. Gold-Bordered Hero Card (reusing Insights "Best Fit" card & stat boxes) */}
      <motion.div {...enterMotion(0)}>
        <InsightHeroCard>
          <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            {/* Left: Badge, huge Net Gain, ROI & Funded chips */}
            <div className="min-w-0">
              <InsightHeroBadge
                icon={
                  netState === "profit" ? (
                    <TrendUpIcon className="h-3.5 w-3.5 text-emerald-300" />
                  ) : netState === "loss" ? (
                    <TrendDownIcon className="h-3.5 w-3.5 text-amber-300" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-amber-300" />
                  )
                }
                label="Net Gain"
                meta={`${econ.totalPropAccounts} ${econ.totalPropAccounts === 1 ? "eval" : "evals"}`}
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
                {fmtSignedMoney(animatedNetGain)}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {econ.roiPct != null && (
                  <InsightChip
                    tone={netState === "profit" ? "emerald" : netState === "loss" ? "loss" : "gold"}
                  >
                    {econ.roiPct >= 0 ? "+" : ""}
                    {Math.round(econ.roiPct)}% ROI
                  </InsightChip>
                )}
                <InsightChip tone={econ.fundedCount > 0 ? "gold" : "neutral"}>
                  {econ.fundedCount} funded
                </InsightChip>
              </div>
            </div>

            {/* Right: Four colored-icon stat boxes INSIDE the hero */}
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

          {/* Bottom strip: Break-even progress bar */}
          <div className="mt-5 border-t border-line-soft pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[12px] tabular-nums">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-[0.07em] text-faint">
                  Break-even
                </span>
                <InsightChip
                  tone={recoveredPct >= 100 ? "emerald" : recoveredPct > 0 ? "gold" : "neutral"}
                  className="px-2 py-0 text-[10.5px]"
                >
                  {recoveredPct}%
                </InsightChip>
              </div>
              <span className="font-medium text-muted">
                <span className={cn("font-semibold", econ.totalNetPayoutsUsd > 0 ? "text-gold" : "text-ink")}>
                  {formatMoney(econ.totalNetPayoutsUsd)}
                </span>{" "}
                recovered of{" "}
                <span className="font-semibold text-ink">{formatMoney(econ.totalSpentUsd)}</span>
              </span>
            </div>
            <InsightProgressBar
              pct={recoveredPct}
              heightClass="h-2"
              barClassName={
                recoveredPct >= 100
                  ? "bg-gradient-to-r from-emerald-400 to-gold"
                  : "bg-gradient-to-r from-amber-400 to-gold"
              }
              zeroDashed
            />
          </div>
        </InsightHeroCard>
      </motion.div>

      {/* 2. Journey Strip: Bought 4 > Funded 2 > Paid 0 */}
      <motion.div {...enterMotion(0.05)}>
        <InsightSectionCard className="px-5 py-4 sm:px-6">
          <div className="grid grid-cols-[auto_1fr_auto_1fr_auto] items-center gap-2 sm:gap-4">
            {journeyNodes.map((node, idx) => (
              <div key={node.id} className="contents">
                <div
                  tabIndex={0}
                  role="button"
                  aria-expanded={activePop?.id === node.id}
                  {...bindPop(node.id, node.popover)}
                  className="group flex cursor-pointer items-center gap-3 rounded-[16px] border border-transparent px-2.5 py-1.5 outline-none transition-all duration-200 hover:-translate-y-0.5 hover:border-gold/30 hover:bg-white/[0.03] focus-visible:border-gold/50"
                >
                  <InsightIconCircle tone={node.tone} size="lg">
                    {node.icon}
                  </InsightIconCircle>
                  <div className="tabular-nums">
                    <span className="block text-[10.5px] font-medium uppercase tracking-[0.07em] text-faint">
                      {node.label}
                    </span>
                    <span className="text-[20px] font-semibold leading-tight text-ink">
                      {node.count}
                    </span>
                  </div>
                </div>

                {idx < journeyNodes.length - 1 && (
                  <div className="relative flex items-center" aria-hidden="true">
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

      {/* 3. Firms: Side-by-side cards (like Insights #2/#3 elevated) */}
      {econ.byFirm.length > 0 && (
        <motion.div {...enterMotion(0.1)}>
          <InsightSectionCard>
            <InsightSectionHeader
              icon={<BuildingIcon className="h-3.5 w-3.5" />}
              iconTone="gold"
              title="Firms"
              right={`${econ.byFirm.length} ${econ.byFirm.length === 1 ? "firm" : "firms"}`}
            />

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {econ.byFirm.map((f) => {
                const meta = firmMetaById(f.firmId);
                const popId = `firm-${f.firmId}`;
                const firmNet = f.netPayoutsUsd - f.spentUsd;
                const popover = (
                  <>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                      {f.firmName}
                    </p>
                    <PopRow label="Spent" value={formatMoney(f.spentUsd)} />
                    <PopRow
                      label="Payouts"
                      value={formatMoney(f.netPayoutsUsd)}
                      tone={f.netPayoutsUsd > 0 ? "gold" : "neutral"}
                    />
                    <PopRow label="Ratio" value={fmtRatio(f.spendToGainMultiple)} tone="gold" />
                    <PopRow label="Accounts" value={`${f.accounts} (${f.funded} funded)`} />
                    <div className="my-1.5 h-px bg-line-soft" />
                    <PopRow
                      label="Net"
                      value={fmtSignedMoney(firmNet)}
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
                      activePop?.id === popId && "border-gold/45 bg-white/[0.05]",
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-3.5">
                      <FirmLogo firm={meta} fallbackMonogram="PF" size="md" />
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
                      <FirmDonut
                        id={f.firmId}
                        spentUsd={f.spentUsd}
                        netPayoutsUsd={f.netPayoutsUsd}
                        netGainUsd={firmNet}
                        reduced={reduce}
                      />
                      <div className="min-w-[78px] text-right tabular-nums">
                        <p
                          className={cn(
                            "text-[17px] font-semibold leading-tight",
                            firmNet > 0 ? "text-profit" : firmNet < 0 ? "text-loss" : "text-ink",
                          )}
                        >
                          {fmtSignedMoney(firmNet)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-faint">
                          {formatMoney(f.spentUsd)} spent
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

      {/* 4. Accounts: Styled like the Insights "May 2026" rows */}
      <motion.div {...enterMotion(0.15)}>
        <InsightSectionCard>
          <InsightSectionHeader
            icon={<LayersIcon className="h-3.5 w-3.5" />}
            iconTone="gold"
            title="Accounts"
            right={`${econ.rows.length} ${econ.rows.length === 1 ? "account" : "accounts"}`}
          />

          <div className="space-y-2">
            {econ.rows.map((r) => {
              const isEditing = editingId === r.sessionId;
              const popId = `acct-${r.sessionId}`;
              const meta = firmMetaById(r.firmId);
              const isFunded = r.stage === "funded" || r.status === "passed";
              const isFailed = r.status === "failed" || r.status === "breached";
              const dotTone: InsightTone = isFunded ? "gold" : isFailed ? "loss" : "blue";
              const chipTone: InsightTone = isFunded ? "gold" : isFailed ? "loss" : "blue";
              const stageLabel =
                r.stage === "funded"
                  ? "Funded"
                  : r.status === "passed"
                    ? "Passed"
                    : isFailed
                      ? "Failed"
                      : "Eval";
              const rowPct =
                r.totalSpentUsd > 0
                  ? Math.min(100, Math.round((r.netPayoutsUsd / r.totalSpentUsd) * 100))
                  : r.netPayoutsUsd > 0
                    ? 100
                    : 0;

              const popover = (
                <>
                  <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-faint">
                    {r.sessionName}
                  </p>
                  <PopRow label="Eval fee" value={formatMoney(r.evalCostUsd)} />
                  {r.activationCostUsd > 0 && (
                    <PopRow label="Activation" value={formatMoney(r.activationCostUsd)} />
                  )}
                  {r.resetsCount > 0 && <PopRow label="Resets" value={`${r.resetsCount}`} />}
                  <PopRow label="Total spent" value={formatMoney(r.totalSpentUsd)} />
                  <PopRow
                    label={`Payouts (${r.payoutCount})`}
                    value={formatMoney(r.netPayoutsUsd)}
                    tone={r.netPayoutsUsd > 0 ? "gold" : "neutral"}
                  />
                  <PopRow label="Ratio" value={fmtRatio(r.spendToGainMultiple)} tone="gold" />
                </>
              );

              return (
                <InsightRowShell
                  key={r.sessionId}
                  active={isEditing || activePop?.id === popId}
                  tabIndex={isEditing ? -1 : 0}
                  role={isEditing ? undefined : "button"}
                  aria-expanded={isEditing ? undefined : activePop?.id === popId}
                  {...(isEditing ? {} : bindPop(popId, popover))}
                  className={cn(
                    "flex flex-wrap items-center gap-3 px-4 py-3 outline-none focus-visible:border-gold/55",
                    !isEditing && "cursor-pointer",
                  )}
                >
                  {/* Status dot + Logo + Name + Stage chip */}
                  <div className="flex min-w-[210px] flex-1 items-center gap-2.5 md:max-w-[300px]">
                    <InsightStatusDot tone={dotTone} />
                    <FirmLogo firm={meta} fallbackMonogram="PF" size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/backtesting/detail?id=${r.sessionId}`}
                          className="truncate text-[13.5px] font-semibold text-ink transition-colors hover:text-gold"
                        >
                          {r.sessionName}
                        </Link>
                        <InsightChip tone={chipTone} className="shrink-0 px-2 py-0 text-[10px]">
                          {stageLabel}
                        </InsightChip>
                      </div>
                      <p className="truncate text-[11px] text-muted">
                        {r.firmName} · {r.sizeLabel}
                      </p>
                    </div>
                  </div>

                  {/* Middle: Spend-to-payout bar (just like May 2026 bar) */}
                  {!isEditing && (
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
                        {formatMoney(r.totalSpentUsd)} → {formatMoney(r.netPayoutsUsd)}
                      </span>
                    </div>
                  )}

                  {/* Right: Edit cost (revealed on hover/focus) + Net */}
                  {isEditing ? (
                    <div className="ml-auto flex flex-wrap items-center gap-2">
                      <label className="text-[11px] text-faint">
                        Eval $
                        <input
                          type="number"
                          min={0}
                          value={evalInput}
                          onChange={(e) => setEvalInput(e.target.value)}
                          className="ml-1 h-7 w-16 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-[12px] text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                        />
                      </label>
                      <label className="text-[11px] text-faint">
                        Act $
                        <input
                          type="number"
                          min={0}
                          value={actInput}
                          onChange={(e) => setActInput(e.target.value)}
                          className="ml-1 h-7 w-14 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-[12px] text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                        />
                      </label>
                      <label className="text-[11px] text-faint">
                        Resets
                        <input
                          type="number"
                          min={0}
                          value={resetsInput}
                          onChange={(e) => setResetsInput(e.target.value)}
                          className="ml-1 h-7 w-12 rounded-lg border border-line bg-white/[0.05] px-1.5 text-right text-[12px] text-ink outline-none focus:border-gold in-[data-theme='light']:bg-black/[0.04]"
                        />
                      </label>
                      <button
                        type="button"
                        data-no-pop="true"
                        disabled={saving}
                        onClick={() => handleSaveCost(r.sessionId)}
                        className="rounded-full border border-gold/40 bg-gold/15 px-3 py-1 text-[11.5px] font-semibold text-gold hover:bg-gold/25"
                      >
                        Save
                      </button>
                      <button
                        type="button"
                        data-no-pop="true"
                        onClick={() => setEditingId(null)}
                        className="rounded-full border border-line px-2.5 py-1 text-[11.5px] text-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="ml-auto flex shrink-0 items-center gap-3 tabular-nums">
                      <button
                        type="button"
                        data-no-pop="true"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(r);
                        }}
                        className="rounded-full border border-line px-2.5 py-1 text-[11px] font-medium text-muted opacity-0 transition-opacity duration-200 hover:border-gold/45 hover:text-gold focus-visible:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100"
                      >
                        Edit cost
                      </button>
                      <span
                        className={cn(
                          "min-w-[74px] text-right text-[14px] font-semibold",
                          r.netGainAfterSpendUsd > 0
                            ? "text-profit"
                            : r.netGainAfterSpendUsd < 0
                              ? "text-loss"
                              : "text-ink",
                        )}
                      >
                        {fmtSignedMoney(r.netGainAfterSpendUsd)}
                      </span>
                    </div>
                  )}
                </InsightRowShell>
              );
            })}
          </div>
        </InsightSectionCard>
      </motion.div>

      {/* Non-overlapping viewport-clamped portal popover */}
      <AnimatePresence>
        {activePop && (
          <RoiPortalPopover
            anchor={activePop}
            reduced={reduce}
            onClose={() => setActivePop(null)}
            onKeepOpen={cancelClose}
            onLeave={scheduleClose}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
