"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { firmMetaById } from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import {
  EV_MAX_ATTEMPTS,
  EV_SCORE_WEIGHT_PCT,
  MIN_JOURNAL_TRADES_FOR_SIM,
  TRUST_SCORE_WEIGHT_PCT,
  rankMarketPlans,
} from "@/lib/firm-edge/engine";
import type {
  DifficultyLevel,
  FirmEdgeMarket,
  FirmEdgeRankItem,
  FirmEdgeSnapshot,
  PendingRuleChange,
} from "@/lib/firm-edge/types";

/* ------------------------------------------------------------------ */
/*  Compact Colored SVG Icons (lucide-react is not installed)          */
/* ------------------------------------------------------------------ */

function FuturesIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M4.5 2.5v11M4.5 5h0M11.5 2.5v11" stroke="currentColor" strokeWidth="1.35" strokeLinecap="round" />
      <rect x="3" y="5" width="3" height="4.5" rx="0.8" fill="currentColor" />
      <rect x="10" y="6.5" width="3" height="4" rx="0.8" fill="currentColor" opacity="0.7" />
    </svg>
  );
}

function CfdIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.35" />
      <path d="M2.5 8h11M8 2.25c1.6 1.7 1.6 9.8 0 11.5M8 2.25c-1.6 1.7-1.6 9.8 0 11.5" stroke="currentColor" strokeWidth="1.15" />
    </svg>
  );
}

function PerpsIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M5.2 10.5a2.5 2.5 0 1 1 0-5c1.8 0 3.8 5 5.6 5a2.5 2.5 0 1 0 0-5c-1.8 0-3.8 5-5.6 5Z"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CrownIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M2.2 11.8 3.2 5l3 2.5L8 3.5l1.8 4 3-2.5 1 6.8H2.2Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function CheckCircleIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
      <path d="m5.5 8.1 1.7 1.7 3.4-3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PayoutIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path d="M8 2.5v11M10.7 5.2c0-1-1.2-1.7-2.7-1.7s-2.5.7-2.5 1.7c0 2.2 5.4 1.3 5.4 3.9 0 1.1-1.2 1.9-2.9 1.9s-2.7-.8-2.7-1.8" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" />
    </svg>
  );
}

function ClockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 4.8V8l2.2 1.4" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SparkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 1.8 9.6 6.4 14.2 8 9.6 9.6 8 14.2 6.4 9.6 1.8 8l4.6-1.6L8 1.8Z"
        fill="currentColor"
      />
    </svg>
  );
}

function InfoIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <circle cx="8" cy="8" r="6.2" stroke="currentColor" strokeWidth="1.4" />
      <path d="M8 7.2v3.6M8 5.1h.01" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />
    </svg>
  );
}

function RefreshIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M13.2 8a5.2 5.2 0 1 1-1.4-3.55M13.2 2.8v2.7h-2.7"
        stroke="currentColor"
        strokeWidth="1.45"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function ShieldAlertIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 1.8 13.2 4v3.8c0 3.2-2.2 5.6-5.2 6.5-3-.9-5.2-3.3-5.2-6.5V4L8 1.8Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path d="M8 5.3v3.1M8 10.6h.01" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

function ExternalLinkIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M6.5 3.5H3.8a1 1 0 0 0-1 1v7.7a1 1 0 0 0 1 1h7.7a1 1 0 0 0 1-1V9.5M9.5 2.8h3.7v3.7M7.2 8.8l6-6"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StarIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="m8 2 1.85 3.75 4.15.6-3 2.92.71 4.13L8 11.45 4.29 13.4 5 9.27 2 6.35l4.15-.6L8 2Z"
        fill="currentColor"
      />
    </svg>
  );
}

function ShieldIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M8 2 13 4.1v3.7c0 3-2.1 5.3-5 6.2-2.9-.9-5-3.2-5-6.2V4.1L8 2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FeeTagIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" fill="none" className={className} aria-hidden="true">
      <path
        d="M2.5 8.2V3.5a1 1 0 0 1 1-1h4.7l5.3 5.3a1 1 0 0 1 0 1.4l-4.3 4.3a1 1 0 0 1-1.4 0L2.5 8.2Z"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinejoin="round"
      />
      <circle cx="5.6" cy="5.6" r="0.9" fill="currentColor" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Formatting & Styling Helpers                                       */
/* ------------------------------------------------------------------ */

function fmtSignedUsd(val: number): string {
  const abs = Math.abs(Math.round(val)).toLocaleString("en-US");
  if (val > 0) return `+$${abs}`;
  if (val < 0) return `−$${abs}`;
  return "$0";
}

function fmtUsd(val: number): string {
  const rounded = Math.abs(val) >= 100 ? Math.round(val) : Number(val.toFixed(2));
  return `$${rounded.toLocaleString("en-US")}`;
}

function fmtShortDate(iso: string | null | undefined): string {
  if (!iso) return "Not synced";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function difficultyStyle(level: DifficultyLevel): {
  label: string;
  dot: string;
  pill: string;
  text: string;
} {
  if (level === "easy") {
    return {
      label: "Easy",
      dot: "bg-[var(--tone-emerald)] dark:shadow-[0_0_8px_rgba(52,211,153,0.65)]",
      pill: "border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald)]",
      text: "text-[var(--tone-emerald)]",
    };
  }
  if (level === "moderate") {
    return {
      label: "Moderate",
      dot: "bg-[var(--tone-amber)] dark:shadow-[0_0_8px_rgba(251,191,36,0.65)]",
      pill: "border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber)]",
      text: "text-[var(--tone-amber)]",
    };
  }
  return {
    label: "Hard",
    dot: "bg-[var(--tone-rose)] dark:shadow-[0_0_8px_rgba(251,113,133,0.65)]",
    pill: "border-[var(--tone-rose-border)] bg-[var(--tone-rose-bg)] text-[var(--tone-rose)]",
    text: "text-[var(--tone-rose)]",
  };
}

const MARKET_TABS: {
  id: FirmEdgeMarket;
  label: string;
  icon: typeof FuturesIcon;
  iconColor: string;
}[] = [
  { id: "futures", label: "Futures", icon: FuturesIcon, iconColor: "text-[var(--tone-amber)]" },
  { id: "cfd", label: "CFD", icon: CfdIcon, iconColor: "text-[var(--tone-blue)]" },
  { id: "perps", label: "Perps", icon: PerpsIcon, iconColor: "text-[var(--tone-violet)]" },
];

/* ------------------------------------------------------------------ */
/*  Animated Score Ring SVG                                            */
/* ------------------------------------------------------------------ */

function ScoreRing({
  score,
  basis,
  reduced,
}: {
  score: number;
  basis: "monte_carlo" | "rules_only";
  reduced: boolean;
}) {
  const size = 92;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, score));
  const offset = c - (clamped / 100) * c;

  return (
    <div className="relative flex h-[92px] w-[92px] shrink-0 items-center justify-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
        <defs>
          <linearGradient id="fe-score-grad" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#f5c96b" />
            <stop offset="55%" stopColor="#e5a93c" />
            <stop offset="100%" stopColor="#34d399" />
          </linearGradient>
        </defs>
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
          stroke="url(#fe-score-grad)"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduced ? { strokeDashoffset: offset } : { strokeDashoffset: c }}
          animate={{ strokeDashoffset: offset }}
          transition={reduced ? { duration: 0 } : { duration: 0.75, ease: [0.22, 1, 0.36, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-[26px] font-bold leading-none tracking-tight text-ink tabular-nums">
          {clamped}
        </span>
        <span className="mt-0.5 text-[9.5px] font-semibold uppercase tracking-[0.12em] text-gold">
          {basis === "rules_only" ? "Rules" : "Score"}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Viewport-Clamped Floating Popover Portal                           */
/* ------------------------------------------------------------------ */

interface PopoverAnchor {
  rect: DOMRect;
  item: FirmEdgeRankItem;
  pinned: boolean;
}

function PlanDetailPopover({
  anchor,
  basis,
  onClose,
  onKeepOpen,
  onLeave,
  onApproveChange,
  onDismissChange,
  busyChangeId,
  reduced,
}: {
  anchor: PopoverAnchor;
  basis: "monte_carlo" | "rules_only";
  onClose: () => void;
  onKeepOpen: () => void;
  onLeave: () => void;
  onApproveChange: (changeId: string) => void;
  onDismissChange: (changeId: string) => void;
  busyChangeId: string | null;
  reduced: boolean;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string>(anchor.item.plan.id);
  const [coords, setCoords] = useState<{ top: number; left: number; width: number }>({
    top: 80,
    left: 24,
    width: 376,
  });

  // Reset selected plan whenever anchor changes to a different firm
  useEffect(() => {
    setSelectedPlanId(anchor.item.plan.id);
  }, [anchor.item.plan.id]);

  const allFirmPlans = useMemo(
    () => [anchor.item, ...anchor.item.otherPlans],
    [anchor.item],
  );
  const activeItem =
    allFirmPlans.find((p) => p.plan.id === selectedPlanId) ?? anchor.item;

  useEffect(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(384, vw - 24);
    const estHeight = popRef.current?.offsetHeight || 340;
    const gap = 10;

    let top = anchor.rect.bottom + gap;
    if (top + estHeight > vh - 14) {
      const above = anchor.rect.top - estHeight - gap;
      if (above >= 14) {
        top = above;
      } else {
        top = Math.max(14, vh - estHeight - 14);
      }
    }

    const centerX = anchor.rect.left + anchor.rect.width / 2;
    const left = Math.max(12, Math.min(vw - width - 12, centerX - width / 2));
    setCoords({ top, left, width });
  }, [anchor.rect, activeItem.plan.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onOutside = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    if (anchor.pinned) {
      window.addEventListener("mousedown", onOutside);
    }
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onOutside);
    };
  }, [anchor.pinned, onClose]);

  const { plan, simulation, review, trustScore } = activeItem;
  const diff = difficultyStyle(activeItem.difficulty);
  const meta = firmMetaById(plan.firmId);
  const firstPhase = plan.evalPhases[0] ?? plan.fundedPreset;
  const policy = plan.payoutPolicy;

  const isStaticDd = firstPhase?.drawdownMode === "static";
  const isLiveDd = !isStaticDd && firstPhase?.trailingBasis === "live";
  const ddTypeLabel = isStaticDd ? "Static" : isLiveDd ? "Intraday" : "EOD Trail";
  const ddColorClass = isStaticDd
    ? "text-[var(--tone-emerald)]"
    : isLiveDd
      ? "text-[var(--tone-rose)]"
      : "text-[var(--tone-amber)]";

  const winDays = policy.minQualifyingDays;
  const winDaysLabel =
    winDays >= 5
      ? `${winDays} win days`
      : winDays > 0
        ? `${winDays} win days`
        : "No min days";
  const winDaysSub =
    winDays > 0 && policy.minDayProfitUsd > 0
      ? `${fmtUsd(policy.minDayProfitUsd)}+/day`
      : null;
  const winDaysColor =
    winDays >= 5 ? "text-[var(--tone-rose)]" : winDays > 0 ? "text-[var(--tone-amber)]" : "text-[var(--tone-emerald)]";

  const hasBuffer = policy.bufferUsd > 0;
  const bufferLabel = hasBuffer ? fmtUsd(policy.bufferUsd) : "None";
  const bufferSub = hasBuffer
    ? policy.keepBufferOnWithdrawal
      ? "Locked"
      : "Threshold"
    : null;
  const bufferColor = hasBuffer
    ? policy.keepBufferOnWithdrawal
      ? "text-[var(--tone-rose)]"
      : "text-[var(--tone-amber)]"
    : "text-[var(--tone-emerald)]";

  const phaseTag = plan.isInstantFunded ? "Instant" : `${plan.evalPhases.length}-Step`;
  const subtitle = plan.planName.toLowerCase().includes(phaseTag.toLowerCase())
    ? plan.planName
    : `${plan.planName} · ${phaseTag}`;

  return createPortal(
    <motion.div
      ref={popRef}
      role="dialog"
      aria-label={`${plan.firmName} ${plan.planName} details`}
      onMouseEnter={onKeepOpen}
      onMouseLeave={onLeave}
      initial={reduced ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={reduced ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
      transition={reduced ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      style={{ top: coords.top, left: coords.left, width: coords.width }}
      className="fixed z-[90] max-h-[78vh] overflow-y-auto rounded-[22px] border border-[var(--hero-border)] bg-[var(--popover-bg)] p-4 shadow-[var(--popover-shadow)] backdrop-blur-2xl"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <FirmLogo firm={meta} fallbackMonogram={plan.monogram} size="sm" />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[15px] font-semibold tracking-tight text-ink">
                {plan.firmName}
              </span>
              <span className="rounded-full bg-[var(--inset-bg)] px-2 py-0.5 text-[10.5px] font-medium text-muted tabular-nums">
                {plan.sizeLabel}
              </span>
            </div>
            <p className="truncate text-[12px] text-muted">{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold",
              diff.pill,
            )}
          >
            <span className={cn("h-1.5 w-1.5 rounded-full", diff.dot)} />
            {diff.label}
          </span>
          {anchor.pinned && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close details"
              className="flex h-6 w-6 items-center justify-center rounded-full border border-line text-[12px] text-muted hover:text-ink"
            >
              ×
            </button>
          )}
        </div>
      </div>

      {/* Interactive Plan Switcher (when firm has multiple plans) */}
      {allFirmPlans.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {allFirmPlans.map((cand) => {
            const isSel = cand.plan.id === activeItem.plan.id;
            return (
              <button
                key={cand.plan.id}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  haptic.selection();
                  setSelectedPlanId(cand.plan.id);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium transition",
                  isSel
                    ? "bg-gold/[0.16] text-gold ring-1 ring-gold/40"
                    : "bg-[var(--inset-bg)] text-muted hover:bg-[var(--inset-bg-hover)] hover:text-ink",
                )}
              >
                <span className="max-w-[140px] truncate">{cand.plan.planName}</span>
                <span className="text-[10px] opacity-75 tabular-nums">{cand.score}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Clean 2x2 Apple-Glass Spec Grid (No Progress Bars) */}
      {basis === "monte_carlo" && simulation ? (
        <div className="mt-3.5 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                <CheckCircleIcon className="h-3 w-3 text-emerald-400" />
                <span>Pass</span>
              </div>
              <p className="mt-1 text-[15px] font-semibold text-ink tabular-nums">
                {Math.round(simulation.passRatePct)}%
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                <PayoutIcon className="h-3 w-3 text-gold" />
                <span>First Payout</span>
              </div>
              <p className="mt-1 text-[15px] font-semibold text-gold tabular-nums">
                {Math.round(simulation.firstPayoutRatePct)}%
              </p>
            </div>
            <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
                <ClockIcon className="h-3 w-3 text-sky-400" />
                <span>Median Days</span>
              </div>
              <p className="mt-1 text-[15px] font-semibold text-ink tabular-nums">
                {simulation.medianDaysToPayout != null ? `${simulation.medianDaysToPayout}d` : "—"}
              </p>
            </div>
            <div className="rounded-[14px] border border-gold/20 bg-gold/[0.06] px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-gold">
                <SparkIcon className="h-3 w-3 text-gold" />
                <span>Net EV</span>
              </div>
              <p
                className={cn(
                  "mt-1 text-[15px] font-semibold tabular-nums",
                  simulation.expectedValueUsd > 0
                    ? "text-emerald-400"
                    : simulation.expectedValueUsd < 0
                      ? "text-rose-400"
                      : "text-ink",
                )}
              >
                {fmtSignedUsd(simulation.expectedValueUsd)}
              </p>
            </div>
          </div>
          <div className="flex items-center justify-between px-1 text-[11px] text-muted tabular-nums">
            <span>Avg payout {fmtUsd(simulation.avgNetPayoutUsd)}</span>
            <span>Fees {fmtUsd(simulation.expectedFeesUsd)}</span>
            <span>{simulation.expectedResets.toFixed(1)}× resets</span>
          </div>
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-2 gap-2">
          <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
              <ShieldIcon className={cn("h-3 w-3", ddColorClass)} />
              <span>Drawdown</span>
            </div>
            <p className={cn("mt-1 text-[13.5px] font-semibold tabular-nums", ddColorClass)}>
              {ddTypeLabel} {fmtUsd(firstPhase?.maxLoss ?? 0)}
            </p>
          </div>

          <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
              <ClockIcon className={cn("h-3 w-3", winDaysColor)} />
              <span>Payout Rule</span>
            </div>
            <p className={cn("mt-1 text-[13.5px] font-semibold tabular-nums", winDaysColor)}>
              {winDaysLabel}
              {winDaysSub && (
                <span className="ml-1 text-[11px] font-normal text-muted">({winDaysSub})</span>
              )}
            </p>
          </div>

          <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
              <ShieldAlertIcon className={cn("h-3 w-3", bufferColor)} />
              <span>Buffer</span>
            </div>
            <p className={cn("mt-1 text-[13.5px] font-semibold tabular-nums", bufferColor)}>
              {bufferLabel}
              {bufferSub && (
                <span className="ml-1 text-[11px] font-normal text-muted">· {bufferSub}</span>
              )}
            </p>
          </div>

          <div className="rounded-[14px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2.5">
            <div className="flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-faint">
              <PayoutIcon className="h-3 w-3 text-gold" />
              <span>Split · Fee</span>
            </div>
            <p className="mt-1 text-[13.5px] font-semibold text-ink tabular-nums">
              <span className="text-gold">{policy.profitSplitPct}%</span>
              <span className="mx-1 text-faint">·</span>
              {fmtUsd(plan.evalFeeUsd)}
              {plan.billingModel === "monthly" ? "/mo" : ""}
            </p>
          </div>
        </div>
      )}

      {/* Subtle Secondary Restrictions (only when applicable) */}
      {(firstPhase?.profitTarget != null ||
        plan.activationFeeUsd > 0 ||
        policy.maxPayoutUsd != null ||
        (firstPhase?.consistencyLimitPct ?? policy.payoutConsistencyPct) != null) && (
        <div className="mt-2.5 flex flex-wrap gap-1.5 text-[10.5px] text-muted tabular-nums">
          {!plan.isInstantFunded && firstPhase?.profitTarget != null && (
            <span className="rounded-full bg-[var(--inset-bg)] px-2.5 py-0.5">
              Target <b className="text-ink">{fmtUsd(firstPhase.profitTarget)}</b>
            </span>
          )}
          {plan.activationFeeUsd > 0 && (
            <span className="rounded-full bg-[var(--inset-bg)] px-2.5 py-0.5">
              Act <b className="text-ink">{fmtUsd(plan.activationFeeUsd)}</b>
            </span>
          )}
          {policy.maxPayoutUsd != null && (
            <span className="rounded-full bg-[var(--inset-bg)] px-2.5 py-0.5">
              Cap <b className="text-ink">{fmtUsd(policy.maxPayoutUsd)}</b>
            </span>
          )}
          {(firstPhase?.consistencyLimitPct ?? policy.payoutConsistencyPct) != null && (
            <span className="rounded-full bg-[var(--tone-amber-bg)] px-2.5 py-0.5 text-[var(--tone-amber)]">
              {firstPhase?.consistencyLimitPct ?? policy.payoutConsistencyPct}% consistency
            </span>
          )}
        </div>
      )}

      {/* Minimal Reviews & Links Strip */}
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-line-soft pt-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {review.links.map((lnk) => (
            <a
              key={lnk.url}
              href={lnk.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 rounded-full bg-[var(--inset-bg)] px-2.5 py-1 text-[11px] font-medium text-muted transition hover:bg-gold/[0.12] hover:text-gold"
            >
              <span>{lnk.name === "Payout Reports" ? "Payouts" : lnk.name}</span>
              <ExternalLinkIcon className="h-2.5 w-2.5 opacity-65" />
            </a>
          ))}
        </div>
        {review.rating != null ? (
          <span className="shrink-0 text-[11px] font-semibold text-[var(--tone-emerald)] tabular-nums">
            {review.rating.toFixed(1)}★
            {trustScore != null ? ` · ${trustScore}` : ""}
          </span>
        ) : (
          <span className="shrink-0 text-[10px] text-faint">Verified {plan.verifiedAt}</span>
        )}
      </div>

      {/* Pending Rule Change Approval (if any for this firm) */}
      {activeItem.pendingChanges.length > 0 && (
        <div className="mt-3 space-y-2 rounded-[14px] border border-amber-400/35 bg-amber-400/[0.08] p-3">
          {activeItem.pendingChanges.map((ch) => (
            <div key={ch.id} className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11.5px] font-semibold text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldAlertIcon className="h-3.5 w-3.5" />
                  Rule update pending
                </span>
                <span className="text-[10.5px] font-normal opacity-80">
                  {fmtShortDate(ch.detectedAt)}
                </span>
              </div>
              <div className="space-y-1 text-[11px] tabular-nums">
                {ch.changes.map((d) => (
                  <div key={d.field} className="flex items-center justify-between text-ink">
                    <span className="text-muted">{d.label}</span>
                    <span>
                      <span className="text-faint line-through">{d.oldValue}</span>{" "}
                      <span className="font-semibold text-amber-300">→ {d.newValue}</span>
                    </span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyChangeId === ch.id}
                  onClick={() => onApproveChange(ch.id)}
                  className="rounded-full bg-gold-strong px-3 py-1 text-[11px] font-semibold text-on-gold transition hover:brightness-110 disabled:opacity-50"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={busyChangeId === ch.id}
                  onClick={() => onDismissChange(ch.id)}
                  className="rounded-full border border-line px-3 py-1 text-[11px] font-medium text-muted hover:text-ink disabled:opacity-50"
                >
                  Dismiss
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </motion.div>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/*  Main Firm Edge View                                                */
/* ------------------------------------------------------------------ */

export function FirmEdgeView() {
  const reduce = Boolean(useReducedMotion());
  const entries = useApp((s) => s.entries);

  const [market, setMarket] = useState<FirmEdgeMarket>("futures");
  const [snapshot, setSnapshot] = useState<FirmEdgeSnapshot | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [busyChangeId, setBusyChangeId] = useState<string | null>(null);

  // Popovers
  const [showFormula, setShowFormula] = useState(false);
  const [showPendingDrawer, setShowPendingDrawer] = useState(false);
  const [activePopover, setActivePopover] = useState<PopoverAnchor | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const formulaRef = useRef<HTMLDivElement>(null);
  const pendingRef = useRef<HTMLDivElement>(null);

  // Load persisted snapshot on mount
  useEffect(() => {
    let alive = true;
    void fetch("/api/firm-edge/snapshot", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (alive && data?.snapshot) setSnapshot(data.snapshot as FirmEdgeSnapshot);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  // Close header popovers on outside click / Escape
  useEffect(() => {
    if (!showFormula && !showPendingDrawer) return;
    const onDown = (e: MouseEvent) => {
      if (showFormula && formulaRef.current && !formulaRef.current.contains(e.target as Node)) {
        setShowFormula(false);
      }
      if (
        showPendingDrawer &&
        pendingRef.current &&
        !pendingRef.current.contains(e.target as Node)
      ) {
        setShowPendingDrawer(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowFormula(false);
        setShowPendingDrawer(false);
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [showFormula, showPendingDrawer]);

  const handleManualRefresh = useCallback(async () => {
    if (refreshing) return;
    haptic.selection();
    setRefreshing(true);
    try {
      const res = await fetch("/api/cron/firm-edge-refresh", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ force: true }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data?.snapshot) setSnapshot(data.snapshot as FirmEdgeSnapshot);
      }
    } finally {
      setRefreshing(false);
    }
  }, [refreshing]);

  const handleRuleDecision = useCallback(
    async (action: "approve" | "dismiss", changeId: string) => {
      haptic.selection();
      setBusyChangeId(changeId);
      try {
        const res = await fetch("/api/firm-edge/snapshot", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, changeId }),
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.snapshot) setSnapshot(data.snapshot as FirmEdgeSnapshot);
        }
      } finally {
        setBusyChangeId(null);
      }
    },
    [],
  );

  // Separate ranked lists for Futures, CFD, and Perps
  const rankingsByMarket = useMemo(() => {
    const opts = {
      approvedRuleOverrides: snapshot?.approvedRuleOverrides,
      reviewsByFirm: snapshot?.reviewsByFirm,
      pendingRuleChanges: snapshot?.pendingRuleChanges,
    };
    return {
      futures: rankMarketPlans("futures", entries, opts),
      cfd: rankMarketPlans("cfd", entries, opts),
      perps: rankMarketPlans("perps", entries, opts),
    };
  }, [entries, snapshot]);

  const activeRanking = rankingsByMarket[market];
  const pendingChanges: PendingRuleChange[] = snapshot?.pendingRuleChanges ?? [];

  const cancelPopoverClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const schedulePopoverClose = useCallback(() => {
    cancelPopoverClose();
    closeTimerRef.current = setTimeout(() => {
      setActivePopover((cur) => (cur?.pinned ? cur : null));
    }, 150);
  }, [cancelPopoverClose]);

  const openHoverPopover = useCallback(
    (item: FirmEdgeRankItem, e: ReactMouseEvent<HTMLElement>) => {
      cancelPopoverClose();
      const rect = e.currentTarget.getBoundingClientRect();
      setActivePopover((cur) => (cur?.pinned ? cur : { rect, item, pinned: false }));
    },
    [cancelPopoverClose],
  );

  const toggleTapPopover = useCallback(
    (item: FirmEdgeRankItem, e: ReactMouseEvent<HTMLElement>) => {
      cancelPopoverClose();
      const rect = e.currentTarget.getBoundingClientRect();
      setActivePopover((cur) =>
        cur?.pinned && cur.item.plan.id === item.plan.id
          ? null
          : { rect, item, pinned: true },
      );
    },
    [cancelPopoverClose],
  );

  const hero = activeRanking.hero;
  const heroDiff = hero ? difficultyStyle(hero.difficulty) : null;
  const heroMeta = hero ? firmMetaById(hero.plan.firmId) : undefined;
  const isStale = snapshot?.fetchStatus === "failed" || snapshot?.fetchStatus === "partial";
  const dateLabel = snapshot?.lastSucceededAt
    ? fmtShortDate(snapshot.lastSucceededAt)
    : hero?.plan.verifiedAt ?? "Verified";

  return (
    <div className="space-y-6">
      {/* Top Controls Bar — Market Switcher + Compact Status & Formula Info */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Market Tabs: Futures | CFD | Perps */}
        <div
          role="tablist"
          aria-label="Market category"
          className="inline-flex items-center gap-1 rounded-full border border-line bg-[var(--card-bg)] p-1 shadow-[var(--shadow-rest)] backdrop-blur-md"
        >
          {MARKET_TABS.map((t) => {
            const active = market === t.id;
            const Icon = t.icon;
            const count = rankingsByMarket[t.id].allItems.length;
            return (
              <button
                key={t.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => {
                  haptic.selection();
                  setMarket(t.id);
                  setActivePopover(null);
                }}
                className={cn(
                  "relative inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-[13px] font-medium transition-colors",
                  active ? "text-on-gold font-semibold" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="firm-edge-market-pill"
                    transition={
                      reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }
                    }
                    className="absolute inset-0 rounded-full bg-gold-strong shadow-[0_4px_16px_rgba(229,169,60,0.32)]"
                  />
                )}
                <Icon
                  className={cn(
                    "relative z-10 h-3.5 w-3.5",
                    active ? "text-on-gold" : t.iconColor,
                  )}
                />
                <span className="relative z-10">{t.label}</span>
                <span
                  className={cn(
                    "relative z-10 rounded-full px-1.5 py-0.2 text-[10.5px] tabular-nums",
                    active ? "bg-black/15 text-on-gold" : "bg-[var(--inset-bg)] text-muted dark:text-faint",
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Right Utility Cluster */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Under-30 Trades Rules-Only Badge */}
          {activeRanking.insufficientData && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--tone-amber)] tabular-nums">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-amber)]" />
              Not enough data · Rules-only ({activeRanking.tradeCount}/{MIN_JOURNAL_TRADES_FOR_SIM})
            </span>
          )}

          {/* Pending Rule Changes Approval Badge */}
          {pendingChanges.length > 0 && (
            <div ref={pendingRef} className="relative">
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setShowPendingDrawer((v) => !v);
                  setShowFormula(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-3 py-1.5 text-[11.5px] font-semibold text-[var(--tone-amber)] transition hover:brightness-95 dark:hover:brightness-110"
              >
                <ShieldAlertIcon className="h-3.5 w-3.5 text-amber-400" />
                <span>{pendingChanges.length} Rule Update</span>
              </button>

              <AnimatePresence>
                {showPendingDrawer && (
                  <motion.div
                    initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                    transition={reduce ? { duration: 0 } : { duration: 0.15 }}
                    className="absolute right-0 top-full z-50 mt-2 w-[340px] max-w-[calc(100vw-24px)] rounded-[18px] border border-[var(--tone-amber-border)] bg-[var(--popover-bg)] p-4 shadow-[var(--popover-shadow)] backdrop-blur-xl"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[12.5px] font-semibold text-ink">
                        Pending Rule Changes
                      </span>
                      <span className="text-[10.5px] text-amber-300">Awaiting approval</span>
                    </div>
                    <div className="mt-3 max-h-[55vh] space-y-2.5 overflow-y-auto">
                      {pendingChanges.map((ch) => (
                        <div
                          key={ch.id}
                          className="rounded-[12px] border border-[var(--inset-border)] bg-[var(--inset-bg)] p-2.5"
                        >
                          <div className="flex items-center justify-between text-[12px] font-semibold text-ink">
                            <span>
                              {ch.firmName} · {ch.planName}
                            </span>
                            <span className="text-[10px] text-faint">
                              {fmtShortDate(ch.detectedAt)}
                            </span>
                          </div>
                          <div className="mt-1.5 space-y-1 text-[11px] tabular-nums">
                            {ch.changes.map((d) => (
                              <div key={d.field} className="flex justify-between gap-2">
                                <span className="text-muted">{d.label}</span>
                                <span>
                                  <span className="text-faint line-through">{d.oldValue}</span>{" "}
                                  <span className="font-semibold text-amber-300">
                                    → {d.newValue}
                                  </span>
                                </span>
                              </div>
                            ))}
                          </div>
                          <div className="mt-2.5 flex items-center gap-2">
                            <button
                              type="button"
                              disabled={busyChangeId === ch.id}
                              onClick={() => handleRuleDecision("approve", ch.id)}
                              className="rounded-full bg-gold-strong px-3 py-1 text-[11px] font-semibold text-on-gold"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              disabled={busyChangeId === ch.id}
                              onClick={() => handleRuleDecision("dismiss", ch.id)}
                              className="rounded-full border border-line px-3 py-1 text-[11px] text-muted hover:text-ink"
                            >
                              Dismiss
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* Sync Date + Refresh */}
          <button
            type="button"
            onClick={handleManualRefresh}
            disabled={refreshing}
            title={
              isStale && snapshot?.lastError
                ? `${snapshot.lastError} (${dateLabel})`
                : `Refresh official rules & allowed reviews (${dateLabel})`
            }
            className={cn(
              "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium transition",
              isStale
                ? "border-amber-400/35 bg-amber-400/[0.08] text-amber-300"
                : "border-line bg-surface/70 text-muted hover:border-gold/35 hover:text-ink",
            )}
          >
            <RefreshIcon className={cn("h-3.5 w-3.5", refreshing && "animate-spin text-gold")} />
            <span className="tabular-nums">{dateLabel}</span>
          </button>

          {/* Formula Info (i) Icon Popover */}
          <div ref={formulaRef} className="relative">
            <button
              type="button"
              aria-label="Score formula"
              aria-expanded={showFormula}
              onClick={() => {
                haptic.selection();
                setShowFormula((v) => !v);
                setShowPendingDrawer(false);
              }}
              className={cn(
                "flex h-8 w-8 items-center justify-center rounded-full border transition",
                showFormula
                  ? "border-gold/55 bg-gold/[0.14] text-gold"
                  : "border-line bg-surface/70 text-muted hover:border-gold/35 hover:text-gold",
              )}
            >
              <InfoIcon className="h-4 w-4" />
            </button>

            <AnimatePresence>
              {showFormula && (
                <motion.div
                  role="dialog"
                  aria-label="Ranking formula"
                  initial={reduce ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
                  transition={reduce ? { duration: 0 } : { duration: 0.15 }}
                  className="absolute right-0 top-full z-50 mt-2 w-[330px] max-w-[calc(100vw-24px)] rounded-[18px] border border-[var(--hero-border)] bg-[var(--popover-bg)] p-4 shadow-[var(--popover-shadow)] backdrop-blur-xl"
                >
                  <div className="flex items-center gap-2 text-[12.5px] font-semibold text-gold">
                    <SparkIcon className="h-3.5 w-3.5" />
                    <span>Score Formula</span>
                  </div>

                  <div className="mt-2.5 space-y-2 text-[11.5px] leading-relaxed text-muted">
                    <div className="rounded-[12px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3 py-2 font-mono text-[11px] text-ink">
                      Score = {EV_SCORE_WEIGHT_PCT}% EV + {TRUST_SCORE_WEIGHT_PCT}% Trust
                    </div>
                    <p>
                      <b className="text-ink">EV:</b> {activeRanking.formula.iterations} Monte Carlo
                      paths from your real journal trades across eval + funded rules (split, caps,
                      fees &amp; up to {EV_MAX_ATTEMPTS - 1} resets).
                    </p>
                    <p>
                      <b className="text-ink">Trust:</b> Official API ratings &amp; payout
                      complaints only. When unrated, weight shifts 100% to EV / Rules — never
                      invented.
                    </p>
                    <p>
                      <b className="text-ink">&lt;{MIN_JOURNAL_TRADES_FOR_SIM} trades:</b> Ranked on
                      verified official rules alone (drawdown, target/DD, payout terms, friction,
                      fee value).
                    </p>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Hero Card — #1 Ranked Plan */}
      {hero && heroDiff && (
        <motion.section
          layout={!reduce}
          whileHover={reduce ? undefined : { y: -2 }}
          transition={reduce ? { duration: 0 } : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          onMouseEnter={(e) => openHoverPopover(hero, e)}
          onMouseLeave={schedulePopoverClose}
          onClick={(e) => toggleTapPopover(hero, e)}
          className="group relative cursor-pointer overflow-hidden rounded-[24px] border border-[var(--hero-border)] [background:var(--hero-bg)] p-5 shadow-[var(--hero-shadow)] transition-colors hover:border-gold/55 dark:border-gold/35 dark:shadow-[0_20px_56px_rgba(0,0,0,0.45)] sm:p-6"
        >
          {/* Subtle gold radial aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-gold/[0.09] blur-3xl transition-opacity duration-300 group-hover:opacity-100"
          />

          <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
            {/* Left: Score Ring + Identity */}
            <div className="flex items-center gap-4 sm:gap-5">
              <ScoreRing score={hero.score} basis={activeRanking.basis} reduced={reduce} />

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1 rounded-full bg-gold-strong px-2.5 py-0.5 text-[11px] font-bold text-on-gold">
                    <CrownIcon className="h-3 w-3" />
                    #1
                  </span>
                  <span
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                      heroDiff.pill,
                    )}
                  >
                    <span className={cn("h-1.5 w-1.5 rounded-full", heroDiff.dot)} />
                    {heroDiff.label}
                  </span>
                  {hero.hasPendingRuleChange && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/40 bg-amber-400/15 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                      <ShieldAlertIcon className="h-3 w-3" />
                      Rule diff
                    </span>
                  )}
                </div>

                <div className="mt-2.5 flex items-center gap-2.5">
                  <FirmLogo firm={heroMeta} fallbackMonogram={hero.plan.monogram} size="sm" />
                  <div className="min-w-0">
                    <h2 className="truncate text-[20px] font-semibold tracking-tight text-ink sm:text-[22px]">
                      {hero.plan.firmName}
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                      <span>{hero.plan.planName}</span>
                      <span className="text-faint">·</span>
                      <span className="font-medium text-gold tabular-nums">
                        {hero.plan.sizeLabel}
                      </span>
                      <span className="text-faint">·</span>
                      <span className="tabular-nums">
                        {hero.plan.payoutPolicy.profitSplitPct}%
                      </span>
                      <span className="text-faint">·</span>
                      <span className="tabular-nums">{fmtUsd(hero.plan.evalFeeUsd)}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Right: 4 Core Metric Tiles (Pass %, Payout %, Days, Expected Value) */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:min-w-[440px]">
              <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted dark:text-faint">
                  <CheckCircleIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />
                  <span>Pass</span>
                </div>
                <p className="mt-1.5 text-[20px] font-semibold text-ink tabular-nums">
                  {hero.simulation ? `${Math.round(hero.simulation.passRatePct)}%` : "—"}
                </p>
              </div>

              <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted dark:text-faint">
                  <PayoutIcon className="h-3.5 w-3.5 text-gold" />
                  <span>Payout</span>
                </div>
                <p className="mt-1.5 text-[20px] font-semibold text-gold tabular-nums">
                  {hero.simulation ? `${Math.round(hero.simulation.firstPayoutRatePct)}%` : "—"}
                </p>
              </div>

              <div className="rounded-[16px] border border-[var(--inset-border)] bg-[var(--inset-bg)] px-3.5 py-3">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-muted dark:text-faint">
                  <ClockIcon className="h-3.5 w-3.5 text-[var(--tone-blue)]" />
                  <span>Days</span>
                </div>
                <p className="mt-1.5 text-[20px] font-semibold text-ink tabular-nums">
                  {hero.simulation?.medianDaysToPayout != null
                    ? `${hero.simulation.medianDaysToPayout}d`
                    : "—"}
                </p>
              </div>

              <div className="rounded-[16px] border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-3.5 py-3 dark:border-gold/25 dark:bg-gold/[0.07]">
                <div className="flex items-center gap-1.5 text-[10.5px] font-medium uppercase tracking-[0.06em] text-gold">
                  <SparkIcon className="h-3.5 w-3.5 text-gold" />
                  <span>EV</span>
                </div>
                <p
                  className={cn(
                    "mt-1.5 text-[20px] font-semibold tabular-nums",
                    hero.simulation == null
                      ? "text-muted"
                      : hero.simulation.expectedValueUsd > 0
                        ? "text-profit"
                        : hero.simulation.expectedValueUsd < 0
                          ? "text-loss"
                          : "text-ink",
                  )}
                >
                  {hero.simulation ? fmtSignedUsd(hero.simulation.expectedValueUsd) : "—"}
                </p>
              </div>
            </div>
          </div>
        </motion.section>
      )}

      {/* Ranked Rows Below (#2..N) */}
      <div className="space-y-2">
        {activeRanking.rows.map((item) => {
          const diff = difficultyStyle(item.difficulty);
          const meta = firmMetaById(item.plan.firmId);
          const sim = item.simulation;

          return (
            <motion.div
              key={item.plan.id}
              layout={!reduce}
              whileHover={reduce ? undefined : { y: -2 }}
              transition={
                reduce
                  ? { duration: 0 }
                  : { layout: { type: "spring", stiffness: 420, damping: 34 }, duration: 0.16 }
              }
              onMouseEnter={(e) => openHoverPopover(item, e)}
              onMouseLeave={schedulePopoverClose}
              onClick={(e) => toggleTapPopover(item, e)}
              className="group flex cursor-pointer flex-wrap items-center justify-between gap-3 rounded-[16px] border border-line bg-[var(--card-bg)] px-4 py-3 shadow-[var(--shadow-rest)] transition-all hover:border-gold/40 hover:shadow-[var(--card-shadow-hover)] dark:border-line-soft dark:bg-surface/70 dark:shadow-none dark:hover:bg-surface/95 sm:flex-nowrap"
            >
              {/* Left: Rank + Difficulty + Firm & Plan */}
              <div className="flex min-w-0 flex-1 items-center gap-3">
                <span className="w-6 shrink-0 font-mono text-[12.5px] font-semibold text-faint tabular-nums">
                  #{item.rank}
                </span>

                <span
                  title={diff.label}
                  className={cn("h-2.5 w-2.5 shrink-0 rounded-full", diff.dot)}
                />

                <FirmLogo firm={meta} fallbackMonogram={item.plan.monogram} size="xs" />

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[14px] font-semibold text-ink group-hover:text-gold transition-colors">
                      {item.plan.firmName}
                    </span>
                    <span className="truncate text-[12.5px] text-muted">
                      {item.plan.planName}
                    </span>
                    <span className="shrink-0 rounded-full border border-[var(--inset-border)] bg-[var(--inset-bg)] px-2 py-0.5 text-[10.5px] font-medium text-muted tabular-nums">
                      {item.plan.sizeLabel}
                    </span>
                    {item.otherPlans.length > 0 && (
                      <span
                        title={`${item.otherPlans.length} more plan${item.otherPlans.length > 1 ? "s" : ""} — hover to switch`}
                        className="shrink-0 rounded-full bg-[var(--inset-bg)] px-2 py-0.5 text-[10px] font-medium text-muted dark:text-faint tabular-nums"
                      >
                        +{item.otherPlans.length}
                      </span>
                    )}
                    {item.hasPendingRuleChange && (
                      <span
                        title="Pending rule change"
                        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-400/15 text-amber-300"
                      >
                        <ShieldAlertIcon className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Right: Compact Colored Icon + Number Columns */}
              <div className="flex shrink-0 items-center gap-4 text-[12.5px] tabular-nums sm:gap-5">
                {sim ? (
                  <>
                    <div className="flex items-center gap-1.5" title="Pass chance">
                      <CheckCircleIcon className="h-3.5 w-3.5 text-emerald-400" />
                      <span className="w-9 text-right font-medium text-ink">
                        {Math.round(sim.passRatePct)}%
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5" title="First payout chance">
                      <PayoutIcon className="h-3.5 w-3.5 text-gold" />
                      <span className="w-9 text-right font-medium text-gold">
                        {Math.round(sim.firstPayoutRatePct)}%
                      </span>
                    </div>

                    <div className="hidden items-center gap-1.5 sm:flex" title="Median days to payout">
                      <ClockIcon className="h-3.5 w-3.5 text-sky-400" />
                      <span className="w-9 text-right text-muted">
                        {sim.medianDaysToPayout != null ? `${sim.medianDaysToPayout}d` : "—"}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5" title="Expected value after fees">
                      <SparkIcon
                        className={cn(
                          "h-3.5 w-3.5",
                          sim.expectedValueUsd > 0
                            ? "text-emerald-400"
                            : sim.expectedValueUsd < 0
                              ? "text-rose-400"
                              : "text-muted",
                        )}
                      />
                      <span
                        className={cn(
                          "w-16 text-right font-semibold",
                          sim.expectedValueUsd > 0
                            ? "text-emerald-400"
                            : sim.expectedValueUsd < 0
                              ? "text-rose-400"
                              : "text-ink",
                        )}
                      >
                        {fmtSignedUsd(sim.expectedValueUsd)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-1.5" title="Profit split">
                      <PayoutIcon className="h-3.5 w-3.5 text-gold" />
                      <span className="w-9 text-right font-medium text-gold">
                        {item.plan.payoutPolicy.profitSplitPct}%
                      </span>
                    </div>

                    <div className="hidden items-center gap-1.5 sm:flex" title="Max drawdown">
                      <ShieldIcon className="h-3.5 w-3.5 text-[var(--tone-emerald)]" />
                      <span className="w-14 text-right text-ink">
                        {fmtUsd(
                          (item.plan.evalPhases[0] ?? item.plan.fundedPreset)?.maxLoss ?? 0,
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5" title="Evaluation fee">
                      <FeeTagIcon className="h-3.5 w-3.5 text-[var(--tone-blue)]" />
                      <span className="w-14 text-right text-muted">
                        {fmtUsd(item.plan.evalFeeUsd)}
                      </span>
                    </div>
                  </>
                )}

                {/* Score Pill */}
                <span className="inline-flex w-11 items-center justify-center rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] py-0.5 text-[12.5px] font-bold text-[var(--tone-amber)] dark:border-gold/30 dark:bg-gold/[0.10] dark:text-gold">
                  {item.score}
                </span>
              </div>
            </motion.div>
          );
        })}
      </div>

      {/* Floating Detail Popover */}
      <AnimatePresence>
        {activePopover && (
          <PlanDetailPopover
            anchor={activePopover}
            basis={activeRanking.basis}
            onClose={() => setActivePopover(null)}
            onKeepOpen={cancelPopoverClose}
            onLeave={schedulePopoverClose}
            onApproveChange={(id) => void handleRuleDecision("approve", id)}
            onDismissChange={(id) => void handleRuleDecision("dismiss", id)}
            busyChangeId={busyChangeId}
            reduced={reduce}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
