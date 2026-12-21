"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { useApp, persistFailedSince } from "@/lib/store";
import { todayKey } from "@/lib/format";
import type {
  AccountKind,
  AccountSessionClock,
  AccountStatus,
  Challenge,
  ConsistencyBasis,
  ConsistencyScope,
  DailyLossMode,
  DailyLossStep,
  DrawdownMode,
  TrailingBasis,
} from "@/lib/types";
import {
  PROP_FIRMS,
  challengePatchFromPreset,
  firmMetaById,
  presetById,
  presetsForFirm,
  type PlanTrack,
  type PropFirmMeta,
  type PropPreset,
} from "@/lib/prop-presets";
import { resolveBasePayoutPolicy, resolveInactivityDays } from "@/lib/prop-payout-policies";
import { cn, uid } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, TextArea, TextInput } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronRightIcon,
  SearchIcon,
  XIcon,
} from "@/components/ui/icons";
import { Segmented, StatusPill, useRetained } from "./lab-ui";
import { FirmLogo } from "./firm-logo";
import { fetchAndApplyPropRefresh, usePropRulesRevision } from "./use-prop-rules-refresh";
import {
  buildPlanFamilies,
  compactUsd,
  parsePlanVariant,
  summarizeFirm,
  type FirmCardSummary,
  type ParsedPlanInfo,
} from "./prop-firm-picker";
import "@/components/lessons/lessons.css";

export type FormState = { mode: "new" } | { mode: "edit"; challenge: Challenge };

type WizardStep = "firm" | "plan" | "rules" | "details";
type MarketFilter = "futures" | "cfd" | "perps" | "all";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

const STEPS: { id: WizardStep; label: string; title: string }[] = [
  { id: "firm", label: "Firm", title: "Pick your firm" },
  { id: "plan", label: "Plan & size", title: "Plan & size" },
  { id: "rules", label: "Rules", title: "Rules" },
  { id: "details", label: "Details", title: "Details" },
];

const gridContainerVariants: Variants = {
  hidden: {},
  show: {
    transition: {
      staggerChildren: 0.028,
      delayChildren: 0.04,
    },
  },
};

const gridItemVariants: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.985 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { duration: 0.36, ease: EASE_IOS },
  },
};

const stepTransitionVariants: Variants = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 24, filter: "blur(3px)" }),
  center: { opacity: 1, x: 0, filter: "blur(0px)", transition: { duration: 0.32, ease: EASE_IOS } },
  exit: (dir: number) => ({ opacity: 0, x: dir * -20, filter: "blur(2px)", transition: { duration: 0.2, ease: EASE_IOS } }),
};

const num = (v: string) => v.replace(/[^\d.]/g, "");
const intOnly = (v: string) => v.replace(/[^\d]/g, "");
const fullUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/* ------------------------------------------------------------------ */
/*  Micro visual widgets (SVG trajectory, consistency ring, bars)      */
/* ------------------------------------------------------------------ */

function TrajectoryMiniChart({ preset }: { preset: PropPreset }) {
  const start = preset.startingBalance;
  const target = preset.accountKind === "evaluation" && preset.profitTarget ? start + preset.profitTarget : null;
  const fail = start - preset.maxLoss;
  const isEval = target != null;

  return (
    <div className="relative mt-3.5 overflow-hidden rounded-[14px] border border-line-soft bg-canvas/60 px-3 pt-2.5 pb-2">
      <div className="num flex items-center justify-between text-[10.5px]">
        {isEval ? (
          <>
            <span className="text-faint">Start {compactUsd(start)}</span>
            <span className="font-medium text-profit">Target {fullUsd(target)}</span>
          </>
        ) : (
          <>
            <span className="font-medium text-gold">
              {preset.drawdownMode === "static"
                ? "Static floor"
                : preset.trailingBasis === "eod"
                  ? "EOD trailing"
                  : "Intraday trailing"}
            </span>
            <span className="text-faint">Start {compactUsd(start)}</span>
          </>
        )}
      </div>
      <svg viewBox="0 0 200 38" className="mt-1 h-[36px] w-full overflow-visible" aria-hidden>
        {isEval && (
          <line x1="0" y1="3" x2="200" y2="3" stroke="var(--profit)" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="3 3" />
        )}
        <line x1="0" y1="21" x2="200" y2="21" stroke="var(--line-strong)" strokeOpacity="0.5" strokeWidth="1" />
        {isEval ? (
          <path
            d="M 2 21 C 34 25, 56 16, 84 18 C 114 20, 146 9, 198 3"
            fill="none"
            stroke="var(--gold)"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        ) : (
          <>
            <path
              d="M 2 21 C 42 17, 84 12, 132 9 C 160 7, 180 6, 198 4"
              fill="none"
              stroke="var(--profit)"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            <path
              d={
                preset.drawdownMode === "static"
                  ? "M 2 35 L 198 35"
                  : "M 2 35 C 52 33, 96 27, 138 20 L 198 20"
              }
              fill="none"
              stroke="var(--loss)"
              strokeOpacity="0.7"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          </>
        )}
      </svg>
      <div className="num flex items-center justify-between pb-1.5 text-[10.5px]">
        <span className="text-faint">
          {preset.sessionClock === "futures" ? "6pm NY" : preset.sessionClock === "cfd" ? "5pm NY" : "Daily"}
        </span>
        <span className="font-medium text-loss">Fail {fullUsd(fail)}</span>
      </div>
      <div className="border-t border-dashed border-loss/50" aria-hidden />
    </div>
  );
}

function ConsistencyRing({ pct }: { pct: number | null }) {
  const r = 8;
  const c = 2 * Math.PI * r;
  const dash = pct != null ? (Math.min(100, Math.max(0, pct)) / 100) * c : 0;
  return (
    <svg viewBox="0 0 22 22" className="h-[18px] w-[18px] shrink-0 -rotate-90" aria-hidden>
      <circle cx="11" cy="11" r={r} fill="none" stroke="var(--line-strong)" strokeWidth="2.2" />
      {pct != null && (
        <circle
          cx="11"
          cy="11"
          r={r}
          fill="none"
          stroke="var(--gold)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeDasharray={`${dash} ${c}`}
        />
      )}
    </svg>
  );
}

function SizeBars({ label }: { label: string | null }) {
  const count = label ? Math.min(5, Math.max(1, parseInt(label, 10) || 3)) : 0;
  return (
    <span className="inline-flex h-3.5 items-end gap-[2px]" aria-hidden>
      {[1, 2, 3, 4, 5].map((n) => (
        <span
          key={n}
          className={cn(
            "w-[3px] rounded-full transition-colors",
            n <= count ? "bg-gold" : "bg-line-strong/60",
          )}
          style={{ height: `${5 + n * 1.8}px` }}
        />
      ))}
    </span>
  );
}

function RuleBadge({
  edited,
  accepted,
  hasPreset,
  firmLabel,
  onReset,
}: {
  edited: boolean;
  accepted?: boolean;
  hasPreset: boolean;
  firmLabel?: string;
  onReset?: () => void;
}) {
  if (accepted) {
    return (
      <span
        className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-ink text-canvas shadow-xs"
        aria-label="Accepted"
      >
        <CheckIcon className="h-3.5 w-3.5" />
      </span>
    );
  }
  if (!hasPreset) return null;
  if (edited) {
    return (
      <span className="inline-flex items-center gap-1.5">
        <span
          data-on="true"
          className="sf-btn pointer-events-none !h-6 !min-w-0 !px-2.5 !text-[11px] !font-semibold"
        >
          Edited
        </span>
        {onReset && (
          <button
            type="button"
            onClick={onReset}
            className="sf-btn !h-6 !min-w-0 !px-2.5 !text-[11px]"
          >
            Reset
          </button>
        )}
      </span>
    );
  }
  return (
    <span className="inline-flex h-6 max-w-[120px] items-center truncate rounded-full bg-ink/[0.045] px-2.5 text-[11px] font-medium text-faint">
      {firmLabel ?? "Default"}
    </span>
  );
}

type RuleCardId =
  | "profit"
  | "maxLoss"
  | "dailyLoss"
  | "maxSize"
  | "consistency"
  | "minDays"
  | "minPayout"
  | "inactivity";

function SolidMeter({ pct, tone = "gold" }: { pct: number; tone?: "gold" | "profit" }) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  return (
    <div className="h-[10px] w-full overflow-hidden rounded-full bg-ink/[0.06] dark:bg-white/[0.06]">
      <div
        className={cn(
          "h-full rounded-full transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]",
          tone === "profit" ? "bg-profit" : "bg-gold-strong",
        )}
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function HatchedMeter({ pct }: { pct: number }) {
  const clamped = Math.min(100, Math.max(0, Number.isFinite(pct) ? pct : 0));
  return (
    <div className="h-[10px] w-full overflow-hidden rounded-full bg-ink/[0.06] dark:bg-white/[0.06]">
      {clamped > 0 && (
        <div
          className="h-full rounded-full border border-loss/75 transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]"
          style={{
            width: `${Math.max(clamped, 6)}%`,
            backgroundImage:
              "repeating-linear-gradient(-45deg, color-mix(in srgb, var(--loss) 85%, transparent) 0px, color-mix(in srgb, var(--loss) 85%, transparent) 3px, transparent 3px, transparent 6px)",
          }}
        />
      )}
    </div>
  );
}

function CapsuleMeter({ filled, total = 10 }: { filled: number; total?: number }) {
  const clamped = Math.min(total, Math.max(0, Math.round(filled)));
  return (
    <div className="grid grid-cols-10 gap-1" aria-hidden>
      {Array.from({ length: total }, (_, idx) => {
        const on = idx < clamped;
        return (
          <span
            key={idx}
            className={cn(
              "h-[20px] rounded-[5px] transition-colors duration-200",
              on ? "bg-gold-strong shadow-xs" : "bg-ink/[0.06] dark:bg-white/[0.06]",
            )}
          />
        );
      })}
    </div>
  );
}

function RuleInlineEditor({
  value,
  min,
  max,
  step,
  onChange,
  defaultText,
  onReset,
  onDone,
  ariaLabel,
}: {
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
  defaultText?: string | null;
  onReset?: () => void;
  onDone: () => void;
  ariaLabel: string;
}) {
  const safeVal = Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));
  const dec = () => onChange(Math.max(min, Math.round((safeVal - step) * 100) / 100));
  const inc = () => onChange(Math.min(max, Math.round((safeVal + step) * 100) / 100));

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.2, ease: EASE_IOS }}
      onClick={(e) => e.stopPropagation()}
      className="mt-4 space-y-3.5"
    >
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={`Decrease ${ariaLabel}`}
          onClick={dec}
          disabled={safeVal <= min}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-line bg-raised text-[15px] font-medium text-ink transition-colors hover:border-line-strong active:scale-95 disabled:opacity-35"
        >
          −
        </button>
        <input
          type="range"
          aria-label={ariaLabel}
          min={min}
          max={max}
          step={step}
          value={safeVal}
          onChange={(e) => onChange(Number(e.target.value))}
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-ink/[0.12] accent-[var(--gold-strong)] dark:bg-white/[0.14]"
        />
        <button
          type="button"
          aria-label={`Increase ${ariaLabel}`}
          onClick={inc}
          disabled={safeVal >= max}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-[10px] border border-line bg-raised text-[15px] font-medium text-ink transition-colors hover:border-line-strong active:scale-95 disabled:opacity-35"
        >
          +
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-0.5">
        {defaultText && onReset ? (
          <button
            type="button"
            onClick={onReset}
            className="num truncate text-[11.5px] font-medium text-faint transition-colors hover:text-ink"
          >
            {defaultText}
          </button>
        ) : (
          <span className="text-[11.5px] text-faint">Custom value</span>
        )}
        <button
          type="button"
          onClick={onDone}
          className="inline-flex h-7 shrink-0 items-center rounded-full bg-gold-strong px-3.5 text-[12px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover active:scale-95"
        >
          Done
        </button>
      </div>
    </motion.div>
  );
}

/* ------------------------------------------------------------------ */
/*  Full-Screen Centered Canvas Portal (No Side Drawer)                */
/* ------------------------------------------------------------------ */

/** Create / edit a prop firm or personal trading account in a full-screen centered canvas. */
export function ChallengeFormSheet({
  state,
  formKey,
  onClose,
}: {
  state: FormState | null;
  formKey: number;
  onClose: () => void;
}) {
  const shown = useRetained(state);
  const open = !!state;
  const reduce = useReducedMotion();
  const containerRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const trigger = document.activeElement as HTMLElement | null;
    const prevOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = "hidden";

    const focusTimer = window.setTimeout(() => {
      const el = containerRef.current;
      if (el && !el.contains(document.activeElement)) {
        el.focus({ preventScroll: true });
      }
    }, 30);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        onCloseRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKey);
      document.documentElement.style.overflow = prevOverflow;
      trigger?.focus?.({ preventScroll: true });
    };
  }, [open]);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && shown && (
        <motion.div
          key="challenge-canvas"
          ref={containerRef}
          role="dialog"
          aria-modal="true"
          aria-label={shown.mode === "edit" ? "Edit account" : "New account"}
          tabIndex={-1}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
          transition={{ duration: reduce ? 0.12 : 0.26, ease: EASE_IOS }}
          className="fixed inset-0 z-[75] overflow-y-auto overscroll-contain bg-canvas text-ink outline-none"
        >
          <WizardCanvas
            key={`${shown.mode === "edit" ? shown.challenge.id : "new"}:${formKey}`}
            editing={shown.mode === "edit" ? shown.challenge : null}
            scrollHostRef={containerRef}
            onClose={onClose}
          />
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

/* ------------------------------------------------------------------ */
/*  4-Step Full-Width Centered Wizard                                  */
/* ------------------------------------------------------------------ */

function WizardCanvas({
  editing,
  scrollHostRef,
  onClose,
}: {
  editing: Challenge | null;
  scrollHostRef: React.RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const existingChallenges = useApp((s) => s.settings.challenges ?? []);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const formId = "challenge-canvas-form";

  const [step, setStepState] = useState<WizardStep>(editing ? "rules" : "firm");
  const [direction, setDirection] = useState<number>(1);
  const [busy, setBusy] = useState(false);

  const [presetMode, setPresetMode] = useState<"preset" | "custom">(
    editing && !editing.presetId ? "custom" : "preset",
  );
  const [firmSearch, setFirmSearch] = useState("");
  const [marketFilter, setMarketFilter] = useState<MarketFilter>("all");
  const [firmId, setFirmId] = useState(editing?.firmId ?? "");
  const [customFirmName, setCustomFirmName] = useState(
    editing && !editing.presetId ? (editing.firmName ?? "") : "",
  );
  const [selectedPlanTab, setSelectedPlanTab] = useState<string>("");
  const [selectedSubTab, setSelectedSubTab] = useState<string>("");
  const [consistencyAddonOn, setConsistencyAddonOn] = useState(false);
  const [selectedConsistencyPct, setSelectedConsistencyPct] = useState<number | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState(editing?.presetId ?? "");
  const [optionalDllDisabled, setOptionalDllDisabled] = useState<Record<string, boolean>>({});
  const [activeRuleCard, setActiveRuleCard] = useState<RuleCardId | null>(null);
  const [rulesAccepted, setRulesAccepted] = useState(false);
  const [moreDetailsOpen, setMoreDetailsOpen] = useState(Boolean(editing));
  const [tradeSource, setTradeSource] = useState<"import" | "manual">("manual");

  const [name, setName] = useState(editing?.name ?? "");
  const [nameTouched, setNameTouched] = useState(Boolean(editing?.name));
  const [accountNumber, setAccountNumber] = useState(editing?.accountNumber ?? "");
  const [accountKind, setAccountKind] = useState<AccountKind>(editing?.accountKind ?? "evaluation");
  const [planTrack, setPlanTrack] = useState<PlanTrack>(
    editing?.planTrack ?? (editing?.accountKind === "funded" ? "funded" : "evaluation"),
  );
  const [accountStatus, setAccountStatus] = useState<AccountStatus>(editing?.accountStatus ?? "active");
  const [sessionClock, setSessionClock] = useState<AccountSessionClock>(
    editing ? editing.sessionClock ?? "calendar" : "futures",
  );

  const [startingBalance, setStartingBalance] = useState(editing?.startingBalance?.toString() ?? "50000");
  const [targetBalance, setTargetBalance] = useState(editing?.targetBalance?.toString() ?? "53000");
  const [maxDrawdown, setMaxDrawdown] = useState(editing?.maxDrawdown?.toString() ?? "2000");
  const [drawdownMode, setDrawdownMode] = useState<DrawdownMode>(editing?.drawdownMode ?? "dynamic");
  const [trailingBasis, setTrailingBasis] = useState<TrailingBasis>(
    editing ? editing.trailingBasis ?? "live" : "eod",
  );
  const [lockLevelDelta, setLockLevelDelta] = useState(
    editing?.lockLevelDelta != null ? String(editing.lockLevelDelta) : "",
  );
  const [drawdownFloor, setDrawdownFloor] = useState(editing?.drawdownFloor?.toString() ?? "");
  const [payoutLocksFloor, setPayoutLocksFloor] = useState(Boolean(editing?.payoutLocksFloor));
  const [payoutsLowerDrawdownBalance, setPayoutsLowerDrawdownBalance] = useState(
    editing?.payoutsLowerDrawdownBalance !== false,
  );

  // Step 4: Balance mode ("new" vs "already")
  const [alreadyTrading, setAlreadyTrading] = useState(
    Boolean((editing?.priorPnl ?? 0) !== 0 || editing?.initialFloor != null),
  );
  const [currentBalanceInput, setCurrentBalanceInput] = useState(() => {
    const start = editing?.startingBalance ?? 50000;
    const prior = editing?.priorPnl ?? 0;
    return editing && prior !== 0 ? String(start + prior) : "";
  });
  const [initialFloor, setInitialFloor] = useState(
    editing?.initialFloor != null ? String(editing.initialFloor) : "",
  );
  const [daysTradedSoFar, setDaysTradedSoFar] = useState("");
  const [accountCount, setAccountCount] = useState(1);

  const [dailyProfitTarget] = useState(editing?.dailyProfitTarget?.toString() ?? "");
  const [dailyLossLimit, setDailyLossLimit] = useState(editing?.dailyLossLimit?.toString() ?? "");
  const [dailyLossMode, setDailyLossMode] = useState<DailyLossMode>(editing?.dailyLossMode ?? "soft");
  const [dailyLossPctOfDayStart, setDailyLossPctOfDayStart] = useState(
    editing?.dailyLossPctOfDayStart != null ? String(editing.dailyLossPctOfDayStart) : "",
  );
  const [dailyLossSteps, setDailyLossSteps] = useState<DailyLossStep[]>(editing?.dailyLossSteps ?? []);
  const [tradeLimit, setTradeLimit] = useState(editing?.tradeLimit?.toString() ?? "");
  const [maxContracts, setMaxContracts] = useState(editing?.maxContracts ?? "");

  const [consistencyLimitPct, setConsistencyLimitPct] = useState(
    editing?.consistencyLimitPct != null ? String(editing.consistencyLimitPct) : "",
  );
  const [consistencyScope, setConsistencyScope] = useState<ConsistencyScope>(
    editing?.consistencyScope ?? (accountKind === "funded" ? "payout" : "pass"),
  );
  const [consistencyBasis, setConsistencyBasis] = useState<ConsistencyBasis>(
    editing?.consistencyBasis ?? "total_profit",
  );
  const [consistencyExactIsOver, setConsistencyExactIsOver] = useState(Boolean(editing?.consistencyExactIsOver));
  const [consistencyWarningOnly, setConsistencyWarningOnly] = useState(
    editing?.consistencyWarningOnly !== false,
  );

  const [minTradingDays, setMinTradingDays] = useState(
    editing?.minTradingDays != null ? String(editing.minTradingDays) : "",
  );
  const [minDayProfit, setMinDayProfit] = useState(
    editing?.minDayProfit != null ? String(editing.minDayProfit) : "",
  );

  const [billingDayOfMonth, setBillingDayOfMonth] = useState(
    editing?.billingDayOfMonth != null ? String(editing.billingDayOfMonth) : "",
  );
  const [billingAmount, setBillingAmount] = useState(
    editing?.billingAmount != null ? String(editing.billingAmount) : "",
  );
  const [resetFee, setResetFee] = useState(editing?.resetFee != null ? String(editing.resetFee) : "");
  const [activationFee, setActivationFee] = useState(
    editing?.activationFee != null ? String(editing.activationFee) : "",
  );
  const [initialFeePaid, setInitialFeePaid] = useState("");
  const [logInitialFee, setLogInitialFee] = useState(false);

  const [profitSplitPct, setProfitSplitPct] = useState(
    editing?.profitSplitPct != null ? String(editing.profitSplitPct) : "90",
  );
  const [minPayoutUsd, setMinPayoutUsd] = useState(
    editing?.minPayoutUsd != null ? String(editing.minPayoutUsd) : "",
  );
  const [inactivityDays, setInactivityDays] = useState(
    editing?.inactivityDays != null ? String(editing.inactivityDays) : "",
  );

  const [startDate, setStartDate] = useState(editing?.startDate ?? "");
  const [endDate, setEndDate] = useState(editing?.endDate ?? "");
  const [instruments, setInstruments] = useState(editing?.instruments?.join(", ") ?? "");
  const [notes, setNotes] = useState(editing?.notes ?? "");
  const [error, setError] = useState<string | null>(null);
  const { revision: propRulesRevision } = usePropRulesRevision();
  const [syncingLive, setSyncingLive] = useState(false);

  const ruleSignature = `${selectedPresetId}|${accountKind}|${startingBalance}|${targetBalance}|${profitSplitPct}|${minPayoutUsd}|${inactivityDays}|${maxDrawdown}|${drawdownMode}|${trailingBasis}|${dailyLossLimit}|${dailyLossMode}|${maxContracts}|${consistencyLimitPct}|${minTradingDays}`;
  const prevRuleSignatureRef = useRef(ruleSignature);
  useEffect(() => {
    if (prevRuleSignatureRef.current !== ruleSignature) {
      prevRuleSignatureRef.current = ruleSignature;
      setRulesAccepted(false);
    }
  }, [ruleSignature]);

  const stepIndex = STEPS.findIndex((s) => s.id === step);

  const navigateStep = (next: WizardStep) => {
    const nextIdx = STEPS.findIndex((s) => s.id === next);
    setDirection(nextIdx >= stepIndex ? 1 : -1);
    setActiveRuleCard(null);
    setStepState(next);
    scrollHostRef.current?.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  };

  // Press `/` on Step 1 to focus search
  useEffect(() => {
    if (step !== "firm") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/") return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  const marketCounts = useMemo(() => {
    const futures = PROP_FIRMS.filter((f) => f.markets.includes("futures")).length;
    const cfd = PROP_FIRMS.filter((f) => f.markets.includes("cfd")).length;
    const perps = PROP_FIRMS.filter((f) => f.markets.includes("perps")).length;
    return { futures, cfd, perps, all: PROP_FIRMS.length };
  }, [propRulesRevision]);

  const firmSummaries = useMemo(() => {
    const map = new Map<string, FirmCardSummary>();
    for (const f of PROP_FIRMS) map.set(f.id, summarizeFirm(f.id));
    return map;
  }, [propRulesRevision]);

  const userFirmCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of existingChallenges) {
      if (c.firmId) map.set(c.firmId, (map.get(c.firmId) ?? 0) + 1);
    }
    return map;
  }, [existingChallenges]);

  const filteredFirms = useMemo(() => {
    const q = firmSearch.trim().toLowerCase();
    const compact = q.replace(/[^a-z0-9]/g, "");
    const matchText = (value: string) => {
      const lower = value.toLowerCase();
      if (lower.includes(q)) return true;
      return compact.length > 0 && lower.replace(/[^a-z0-9]/g, "").includes(compact);
    };
    return PROP_FIRMS.filter((f) => {
      if (!q && marketFilter !== "all" && !f.markets.includes(marketFilter)) return false;
      if (!q) return true;
      const summary = firmSummaries.get(f.id);
      return (
        matchText(f.name) ||
        matchText(f.id) ||
        matchText(f.monogram) ||
        matchText(f.website) ||
        (summary?.plans.some((p) => matchText(p)) ?? false)
      );
    });
  }, [firmSearch, marketFilter, firmSummaries]);

  const yourFirms = useMemo(
    () => filteredFirms.filter((f) => (userFirmCounts.get(f.id) ?? 0) > 0),
    [filteredFirms, userFirmCounts],
  );
  const futuresFirms = useMemo(
    () => filteredFirms.filter((f) => (userFirmCounts.get(f.id) ?? 0) === 0 && f.markets.includes("futures")),
    [filteredFirms, userFirmCounts],
  );
  const forexOnlyFirms = useMemo(
    () =>
      filteredFirms.filter(
        (f) =>
          (userFirmCounts.get(f.id) ?? 0) === 0 &&
          f.markets.includes("cfd") &&
          (marketFilter === "cfd" || !f.markets.includes("futures")),
      ),
    [filteredFirms, userFirmCounts, marketFilter],
  );
  const perpsFirms = useMemo(
    () =>
      filteredFirms.filter(
        (f) =>
          (userFirmCounts.get(f.id) ?? 0) === 0 &&
          f.markets.includes("perps") &&
          (marketFilter === "perps" || (!f.markets.includes("futures") && !f.markets.includes("cfd"))),
      ),
    [filteredFirms, userFirmCounts, marketFilter],
  );

  const selectedFirmMeta = useMemo(() => firmMetaById(firmId), [firmId, propRulesRevision]);
  const firmPresets = useMemo(() => (firmId ? presetsForFirm(firmId) : []), [firmId, propRulesRevision]);
  const activePreset = useMemo(() => presetById(selectedPresetId), [selectedPresetId, propRulesRevision]);

  const firmPlanNameSet = useMemo(
    () => new Set(firmPresets.map((p) => p.planName.trim())),
    [firmPresets],
  );

  const activePlanInfo = useMemo(
    () => (activePreset ? parsePlanVariant(activePreset, firmPlanNameSet) : null),
    [activePreset, firmPlanNameSet],
  );

  const siblingPhasePresets = useMemo(() => {
    if (presetMode !== "preset" || !activePreset || !activePlanInfo) return [];

    const stageSortWeight = (p: PropPreset, subLabel: string | null) => {
      const text = `${subLabel ?? ""} ${p.planName} ${p.phase}`.toLowerCase();
      if (p.accountKind === "funded" || /\b(funded|ftmo account|pro trader|master|live|xfa|express)\b/.test(text)) {
        return 40;
      }
      if (/\b(phase\s*1|step\s*1|stage\s*1|challenge)\b/.test(text)) return 10;
      if (/\b(phase\s*2|step\s*2|stage\s*2|verification)\b/.test(text)) return 20;
      if (/\b(phase\s*3|step\s*3|stage\s*3)\b/.test(text)) return 30;
      return 15;
    };

    const stageShortLabel = (p: PropPreset, subLabel: string | null) => {
      if (subLabel) return subLabel;
      if (p.accountKind === "funded") return "Funded";
      const m = p.planName.match(/\b(Phase\s*\d+|Step\s*\d+|Stage\s*\d+|Challenge|Verification)\b/i);
      if (m) return m[1];
      return p.phase || "Evaluation";
    };

    const candidates = firmPresets
      .map((p) => ({ preset: p, parsed: parsePlanVariant(p, firmPlanNameSet) }))
      .filter(
        ({ preset, parsed }) =>
          parsed.family === activePlanInfo.family &&
          preset.startingBalance === activePreset.startingBalance &&
          parsed.isConsistencyAddon === activePlanInfo.isConsistencyAddon &&
          parsed.addonConsistencyPct === activePlanInfo.addonConsistencyPct,
      );

    // Deduplicate identical stage labels (preferring activePreset or matching drawdown mode)
    const byLabel = new Map<string, { preset: PropPreset; label: string; weight: number }>();
    for (const { preset, parsed } of candidates) {
      const label = stageShortLabel(preset, parsed.subLabel);
      const weight = stageSortWeight(preset, parsed.subLabel);
      const existing = byLabel.get(label);
      if (
        !existing ||
        preset.id === activePreset.id ||
        (existing.preset.id !== activePreset.id &&
          preset.drawdownMode === activePreset.drawdownMode &&
          preset.trailingBasis === activePreset.trailingBasis)
      ) {
        byLabel.set(label, { preset, label, weight });
      }
    }

    return [...byLabel.values()].sort(
      (a, b) => a.weight - b.weight || a.label.localeCompare(b.label),
    );
  }, [presetMode, activePreset, activePlanInfo, firmPresets, firmPlanNameSet]);

  const activeStageLabel = useMemo(() => {
    const match = siblingPhasePresets.find((s) => s.preset.id === activePreset?.id);
    if (match) return match.label;
    if (activePlanInfo?.subLabel) return activePlanInfo.subLabel;
    if (accountKind === "funded") return "Funded";
    if (accountKind === "personal") return "Personal";
    return "Evaluation";
  }, [siblingPhasePresets, activePreset, activePlanInfo, accountKind]);

  const planFamilies = useMemo(
    () => (firmId ? buildPlanFamilies(firmId) : []),
    [firmId],
  );

  const currentFamilyKey = useMemo(() => {
    if (planFamilies.some((f) => f.key === selectedPlanTab)) return selectedPlanTab;
    return planFamilies[0]?.key ?? "";
  }, [planFamilies, selectedPlanTab]);

  const currentFamily = useMemo(
    () => planFamilies.find((f) => f.key === currentFamilyKey) ?? null,
    [planFamilies, currentFamilyKey],
  );

  const currentSubKey = useMemo(() => {
    if (!currentFamily) return "";
    if (currentFamily.subVariants.some((s) => s.key === selectedSubTab)) return selectedSubTab;
    return currentFamily.subVariants[0]?.key ?? "";
  }, [currentFamily, selectedSubTab]);

  const currentSubVariant = useMemo(
    () => currentFamily?.subVariants.find((s) => s.key === currentSubKey) ?? null,
    [currentFamily, currentSubKey],
  );

  const consistencyAddonOptions = currentSubVariant?.addonOptions ?? [];
  const hasConsistencyOptions = consistencyAddonOptions.length > 0;

  const activeConsistencyPct = useMemo(() => {
    if (!hasConsistencyOptions) return null;
    if (selectedConsistencyPct != null && consistencyAddonOptions.some((o) => o.pct === selectedConsistencyPct)) {
      return selectedConsistencyPct;
    }
    return consistencyAddonOptions[0]?.pct ?? null;
  }, [hasConsistencyOptions, consistencyAddonOptions, selectedConsistencyPct]);

  const visiblePresets = useMemo(() => {
    if (!currentSubVariant) return [];
    if (consistencyAddonOn && hasConsistencyOptions) {
      const match = currentSubVariant.addonOptions.find((o) => o.pct === activeConsistencyPct);
      if (match) return match.presets;
    }
    return currentSubVariant.basePresets.length > 0
      ? currentSubVariant.basePresets
      : (currentSubVariant.addonOptions[0]?.presets ?? []);
  }, [currentSubVariant, consistencyAddonOn, hasConsistencyOptions, activeConsistencyPct]);

  const startNum = Number(startingBalance) || 0;
  const targetBalanceNum = Number(targetBalance) || 0;
  const profitTargetDelta = accountKind === "evaluation" && targetBalanceNum > startNum ? targetBalanceNum - startNum : 0;
  const maxLossNum = Number(maxDrawdown) || 0;
  const failBalance = Math.max(0, startNum - maxLossNum);
  const dailyLossNum = dailyLossLimit ? Number(dailyLossLimit) : null;

  const derivedPriorPnl = useMemo(() => {
    if (!alreadyTrading || currentBalanceInput === "") return null;
    const cur = Number(currentBalanceInput);
    if (!Number.isFinite(cur) || startNum <= 0) return null;
    return Math.round((cur - startNum) * 100) / 100;
  }, [alreadyTrading, currentBalanceInput, startNum]);

  const nameSuggestions = useMemo(() => {
    const sizeStr = startNum > 0 ? compactUsd(startNum).replace("$", "") : "50K";
    const firmLabel =
      presetMode === "preset" && activePreset
        ? activePreset.firmName
        : accountKind === "personal"
          ? "Personal"
          : customFirmName.trim() || "Account";
    const planLabel =
      presetMode === "preset" && activePreset
        ? activePreset.planName
        : accountKind === "funded"
          ? "Funded"
          : "Eval";
    const nextIdx = existingChallenges.filter((c) => c.firmId === firmId && firmId).length + 1;
    return [
      ...new Set([
        `${firmLabel} ${sizeStr} #${nextIdx}`,
        `${planLabel} ${sizeStr}`,
        accountKind === "funded" ? `Funded ${sizeStr}` : `Eval #${nextIdx}`,
        `Main ${sizeStr}`,
      ]),
    ];
  }, [startNum, presetMode, activePreset, accountKind, customFirmName, existingChallenges, firmId]);

  const overrides = useMemo(() => {
    if (!activePreset || presetMode !== "preset") return new Set<string>();
    const patch = challengePatchFromPreset(activePreset);
    const diff = new Set<string>();
    if (String(patch.startingBalance ?? "") !== startingBalance) diff.add("startingBalance");
    const targetStr = patch.targetBalance != null ? String(patch.targetBalance) : "";
    if (accountKind === "evaluation" && targetStr !== targetBalance) diff.add("targetBalance");
    if (String(patch.maxDrawdown ?? "") !== maxDrawdown) diff.add("maxDrawdown");
    if ((patch.drawdownMode ?? "dynamic") !== drawdownMode) diff.add("drawdownMode");
    if (drawdownMode === "dynamic" && (patch.trailingBasis ?? "eod") !== trailingBasis) {
      diff.add("trailingBasis");
    }
    const lockStr = patch.lockLevelDelta != null ? String(patch.lockLevelDelta) : "";
    if (drawdownMode === "dynamic" && lockStr !== lockLevelDelta) diff.add("lockLevelDelta");
    const dllStr = patch.dailyLossLimit != null ? String(patch.dailyLossLimit) : "";
    if (dllStr !== dailyLossLimit) diff.add("dailyLossLimit");
    if ((patch.dailyLossMode ?? "soft") !== dailyLossMode) diff.add("dailyLossMode");
    const consStr = patch.consistencyLimitPct != null ? String(patch.consistencyLimitPct) : "";
    if (consStr !== consistencyLimitPct) diff.add("consistencyLimitPct");
    const minDaysStr = patch.minTradingDays != null ? String(patch.minTradingDays) : "";
    if (minDaysStr !== minTradingDays) diff.add("minTradingDays");
    const minDayPnlStr = patch.minDayProfit != null ? String(patch.minDayProfit) : "";
    if (accountKind === "funded" && minDayPnlStr !== minDayProfit) diff.add("minDayProfit");
    if ((patch.maxContracts ?? "") !== maxContracts) diff.add("maxContracts");
    if ((patch.payoutsLowerDrawdownBalance !== false) !== payoutsLowerDrawdownBalance) {
      diff.add("payoutsLowerDrawdownBalance");
    }
    if (Boolean(patch.payoutLocksFloor) !== payoutLocksFloor) diff.add("payoutLocksFloor");
    return diff;
  }, [
    activePreset,
    presetMode,
    startingBalance,
    targetBalance,
    accountKind,
    maxDrawdown,
    drawdownMode,
    trailingBasis,
    lockLevelDelta,
    dailyLossLimit,
    dailyLossMode,
    consistencyLimitPct,
    minTradingDays,
    minDayProfit,
    maxContracts,
    payoutsLowerDrawdownBalance,
    payoutLocksFloor,
  ]);

  const applyPreset = (preset: PropPreset, dllOffOverride?: boolean) => {
    const patch = challengePatchFromPreset(preset);
    const rawNames = new Set(presetsForFirm(preset.firmId).map((p) => p.planName.trim()));
    const parsed = parsePlanVariant(preset, rawNames);
    setPresetMode("preset");
    setSelectedPresetId(preset.id);
    setFirmId(preset.firmId);
    setSelectedPlanTab(parsed.family);
    setSelectedSubTab(`${preset.planTrack}::${parsed.subLabel ?? ""}`);
    setConsistencyAddonOn(parsed.isConsistencyAddon);
    setSelectedConsistencyPct(parsed.isConsistencyAddon ? parsed.addonConsistencyPct : null);

    if (!editing && !nameTouched) {
      setName(`${preset.firmName} ${preset.sizeLabel} ${preset.planName}`);
    }
    setAccountKind(patch.accountKind ?? "evaluation");
    setPlanTrack(preset.planTrack);
    setSessionClock(patch.sessionClock ?? "futures");
    setStartingBalance(patch.startingBalance != null ? String(patch.startingBalance) : "");
    setTargetBalance(patch.targetBalance != null ? String(patch.targetBalance) : "");
    setMaxDrawdown(patch.maxDrawdown != null ? String(patch.maxDrawdown) : "");
    setDrawdownMode(patch.drawdownMode ?? "dynamic");
    setTrailingBasis(patch.trailingBasis ?? "eod");
    setLockLevelDelta(patch.lockLevelDelta != null ? String(patch.lockLevelDelta) : "");
    setDrawdownFloor("");
    setPayoutLocksFloor(Boolean(patch.payoutLocksFloor));
    setPayoutsLowerDrawdownBalance(patch.payoutsLowerDrawdownBalance !== false);

    const turnOffDll =
      dllOffOverride !== undefined ? dllOffOverride : Boolean(optionalDllDisabled[preset.id]);
    setDailyLossLimit(
      preset.dailyLossOptional && turnOffDll
        ? ""
        : patch.dailyLossLimit != null
          ? String(patch.dailyLossLimit)
          : "",
    );
    setDailyLossMode(patch.dailyLossMode ?? "soft");
    setDailyLossPctOfDayStart(
      patch.dailyLossPctOfDayStart != null ? String(patch.dailyLossPctOfDayStart) : "",
    );
    setDailyLossSteps(patch.dailyLossSteps ?? []);
    setMaxContracts(patch.maxContracts ?? "");
    setConsistencyLimitPct(patch.consistencyLimitPct != null ? String(patch.consistencyLimitPct) : "");
    setConsistencyScope(patch.consistencyScope ?? (preset.accountKind === "funded" ? "payout" : "pass"));
    setConsistencyBasis(patch.consistencyBasis ?? "total_profit");
    setConsistencyExactIsOver(Boolean(patch.consistencyExactIsOver));
    setConsistencyWarningOnly(patch.consistencyWarningOnly !== false);
    setMinTradingDays(patch.minTradingDays != null ? String(patch.minTradingDays) : "");
    setMinDayProfit(patch.minDayProfit != null ? String(patch.minDayProfit) : "");
    const resolvedPolicy = resolveBasePayoutPolicy({
      presetId: preset.id,
      firmId: preset.firmId,
      planName: preset.planName,
      startingBalance: preset.startingBalance,
      maxDrawdown: preset.maxLoss,
      lockLevelDelta: preset.lockLevelDelta,
      payoutLocksFloor: preset.payoutLocksFloor,
      payoutsLowerDrawdownBalance: preset.payoutsLowerDrawdownBalance,
      minTradingDays: preset.minTradingDays,
      minDayProfit: preset.minDayProfit,
      consistencyLimitPct: preset.consistencyLimitPct,
      consistencyScope: preset.consistencyScope,
      consistencyExactIsOver: preset.consistencyExactIsOver,
    });
    setProfitSplitPct(String(resolvedPolicy.profitSplitPct));
    setMinPayoutUsd(resolvedPolicy.minPayoutUsd > 0 ? String(resolvedPolicy.minPayoutUsd) : "");
    const inactDays = resolveInactivityDays(preset.firmId, preset.accountKind === "funded" ? "funded" : "evaluation");
    setInactivityDays(inactDays != null ? String(inactDays) : "");
    setResetFee(preset.resetFee != null ? String(preset.resetFee) : "");
    setActivationFee(preset.activationFee != null ? String(preset.activationFee) : "");

    if (preset.billingModel === "monthly" && preset.listPrice != null) {
      setBillingAmount(String(preset.listPrice));
    } else if (!editing) {
      setBillingAmount("");
    }
    if (!editing && preset.listPrice != null && preset.listPrice > 0) {
      setInitialFeePaid(String(preset.listPrice));
      setLogInitialFee(true);
    } else if (!editing) {
      setInitialFeePaid("");
      setLogInitialFee(false);
    }
  };

  const resetField = (key: string) => {
    if (!activePreset) return;
    const p = challengePatchFromPreset(activePreset);
    switch (key) {
      case "startingBalance":
        setStartingBalance(p.startingBalance != null ? String(p.startingBalance) : "");
        break;
      case "targetBalance":
        setTargetBalance(p.targetBalance != null ? String(p.targetBalance) : "");
        break;
      case "maxDrawdown":
        setMaxDrawdown(p.maxDrawdown != null ? String(p.maxDrawdown) : "");
        break;
      case "drawdownMode":
        setDrawdownMode(p.drawdownMode ?? "dynamic");
        break;
      case "trailingBasis":
        setTrailingBasis(p.trailingBasis ?? "eod");
        break;
      case "lockLevelDelta":
        setLockLevelDelta(p.lockLevelDelta != null ? String(p.lockLevelDelta) : "");
        break;
      case "dailyLossLimit":
        setDailyLossLimit(p.dailyLossLimit != null ? String(p.dailyLossLimit) : "");
        break;
      case "dailyLossMode":
        setDailyLossMode(p.dailyLossMode ?? "soft");
        break;
      case "maxContracts":
        setMaxContracts(p.maxContracts ?? "");
        break;
      case "consistencyLimitPct":
        setConsistencyLimitPct(p.consistencyLimitPct != null ? String(p.consistencyLimitPct) : "");
        break;
      case "minTradingDays":
        setMinTradingDays(p.minTradingDays != null ? String(p.minTradingDays) : "");
        break;
      case "minDayProfit":
        setMinDayProfit(p.minDayProfit != null ? String(p.minDayProfit) : "");
        break;
      case "payoutsLowerDrawdownBalance":
        setPayoutsLowerDrawdownBalance(p.payoutsLowerDrawdownBalance !== false);
        break;
      case "payoutLocksFloor":
        setPayoutLocksFloor(Boolean(p.payoutLocksFloor));
        break;
    }
  };

  const selectFirm = (id: string) => {
    setPresetMode("preset");
    setFirmId(id);
    setSelectedPresetId("");
    setSelectedPlanTab("");
    setSelectedSubTab("");
    setConsistencyAddonOn(false);
    setSelectedConsistencyPct(null);
    navigateStep("plan");
  };

  const startPersonal = () => {
    setPresetMode("custom");
    setFirmId("");
    setCustomFirmName("");
    setSelectedPresetId("");
    setAccountKind("personal");
    setPlanTrack("evaluation");
    setSessionClock("calendar");
    setTargetBalance("");
    setConsistencyLimitPct("");
    setMinTradingDays("");
    setMinDayProfit("");
    setMaxContracts("");
    setResetFee("");
    setActivationFee("");
    setInitialFeePaid("");
    setLogInitialFee(false);
    if (!editing && !nameTouched) setName("Personal Account");
    navigateStep("rules");
  };

  const startCustomProp = () => {
    setPresetMode("custom");
    setFirmId("");
    setSelectedPresetId("");
    setAccountKind("evaluation");
    setPlanTrack("evaluation");
    setSessionClock("futures");
    if (!editing && !nameTouched && firmSearch.trim()) {
      setCustomFirmName(firmSearch.trim());
      setName(`${firmSearch.trim()} Evaluation`);
    }
    navigateStep("rules");
  };

  const handleBack = () => {
    if (step === "firm") {
      onClose();
    } else if (step === "plan") {
      navigateStep("firm");
    } else if (step === "rules") {
      if (editing) onClose();
      else navigateStep(presetMode === "preset" && firmId ? "plan" : "firm");
    } else if (step === "details") {
      navigateStep("rules");
    }
  };

  const save = async () => {
    const start = Number(startingBalance);
    if (!Number.isFinite(start) || start <= 0) {
      navigateStep("rules");
      return setError("Enter a valid starting balance.");
    }

    const baseName =
      name.trim() ||
      (activePreset
        ? `${activePreset.firmName} ${activePreset.sizeLabel} ${activePreset.planName}`
        : accountKind === "personal"
          ? "Personal Account"
          : `${customFirmName.trim() || "Custom"} Account`);

    const target = targetBalance ? Number(targetBalance) : null;
    if (accountKind === "evaluation" && target != null && (!Number.isFinite(target) || target <= start)) {
      navigateStep("rules");
      return setError("Target balance must exceed starting balance.");
    }

    const billDay = billingDayOfMonth ? Math.min(31, Math.max(1, Number(billingDayOfMonth))) : null;
    const resolvedFirmName =
      presetMode === "preset" && activePreset
        ? activePreset.firmName
        : accountKind === "personal"
          ? undefined
          : customFirmName.trim() || editing?.firmName;

    const priorDaysNote =
      alreadyTrading && daysTradedSoFar && Number(daysTradedSoFar) > 0
        ? `Prior days traded: ${Number(daysTradedSoFar)}`
        : "";
    const combinedNotes = [notes.trim(), priorDaysNote].filter(Boolean).join("\n") || undefined;

    const copies = editing ? 1 : Math.min(20, Math.max(1, accountCount));

    setError(null);
    setBusy(true);
    const t0 = Date.now();
    try {
      let firstCreatedId: string | null = null;

      for (let i = 0; i < copies; i++) {
        const chId = editing?.id ?? uid(`ch-${Date.now().toString(36)}-${i}`);
        if (i === 0) firstCreatedId = chId;
        const finalName = copies > 1 ? `${baseName} #${i + 1}` : baseName;
        const finalNum = accountNumber.trim()
          ? copies > 1
            ? `${accountNumber.trim()}-${i + 1}`
            : accountNumber.trim()
          : undefined;

        const saved: Challenge = {
          id: chId,
          name: finalName,
          notes: combinedNotes,
          startingBalance: start,
          targetBalance: accountKind === "evaluation" ? target : null,
          drawdownMode,
          trailingBasis: drawdownMode === "dynamic" ? trailingBasis : null,
          maxDrawdown: maxDrawdown ? Number(maxDrawdown) : null,
          drawdownFloor: drawdownMode === "dynamic" && drawdownFloor ? Number(drawdownFloor) : null,
          lockLevelDelta:
            drawdownMode === "dynamic" && lockLevelDelta !== "" ? Number(lockLevelDelta) : null,
          payoutLocksFloor: drawdownMode === "dynamic" ? payoutLocksFloor : false,
          payoutsLowerDrawdownBalance,
          priorPnl: derivedPriorPnl,
          initialFloor: alreadyTrading && initialFloor !== "" ? Number(initialFloor) : null,
          accountKind,
          planTrack: accountKind === "personal" ? undefined : planTrack,
          accountStatus,
          accountNumber: finalNum,
          firmId: presetMode === "preset" && activePreset ? activePreset.firmId : undefined,
          firmName: resolvedFirmName,
          planName:
            presetMode === "preset" && activePreset
              ? `${activePreset.planName} · ${activePreset.sizeLabel}`
              : editing?.planName,
          presetId: presetMode === "preset" && selectedPresetId ? selectedPresetId : undefined,
          presetVerifiedAt: presetMode === "preset" && activePreset ? activePreset.verifiedAt : undefined,
          sessionClock,
          startDate: startDate || undefined,
          endDate: endDate || undefined,
          dailyProfitTarget: dailyProfitTarget ? Number(dailyProfitTarget) : null,
          dailyLossLimit: dailyLossLimit ? Number(dailyLossLimit) : null,
          dailyLossMode,
          dailyLossPctOfDayStart: dailyLossPctOfDayStart ? Number(dailyLossPctOfDayStart) : null,
          dailyLossSteps: dailyLossSteps.length > 0 ? dailyLossSteps : undefined,
          tradeLimit: tradeLimit ? Number(tradeLimit) : null,
          maxContracts: maxContracts.trim() || null,
          consistencyLimitPct: consistencyLimitPct ? Number(consistencyLimitPct) : null,
          consistencyScope: consistencyLimitPct ? consistencyScope : undefined,
          consistencyBasis: consistencyLimitPct ? consistencyBasis : undefined,
          consistencyExactIsOver: consistencyLimitPct ? consistencyExactIsOver : undefined,
          consistencyWarningOnly: consistencyLimitPct ? consistencyWarningOnly : undefined,
          minTradingDays: minTradingDays ? Number(minTradingDays) : null,
          minDayProfit: accountKind === "funded" && minDayProfit ? Number(minDayProfit) : null,
          billingDayOfMonth: billDay,
          billingAmount: billingAmount ? Number(billingAmount) : null,
          resetFee: resetFee ? Number(resetFee) : null,
          activationFee: activationFee ? Number(activationFee) : null,
          overriddenFields: overrides.size > 0 ? [...overrides] : undefined,
          profitSplitPct: profitSplitPct ? Number(profitSplitPct) : null,
          minPayoutUsd: accountKind === "funded" && minPayoutUsd ? Number(minPayoutUsd) : null,
          inactivityDays: accountKind !== "personal" && inactivityDays ? Number(inactivityDays) : null,
          instruments: instruments
            ? instruments
                .split(",")
                .map((s) => s.trim().toUpperCase())
                .filter(Boolean)
            : undefined,
          createdAt: editing?.createdAt ?? Date.now() + i,
          updatedAt: Date.now() + i,
        };

        await useApp.getState().saveChallenge(saved);

        if (!editing && logInitialFee && Number(initialFeePaid) > 0) {
          await useApp.getState().saveFeeEntry({
            id: uid(`fee-${Date.now().toString(36)}-${i}`),
            kind: activePreset?.billingModel === "monthly" ? "subscription" : "eval_fee",
            amount: Number(initialFeePaid),
            date: todayKey(),
            challengeId: saved.id,
            firmName: resolvedFirmName,
            note: activePreset ? `${activePreset.planName} ${activePreset.sizeLabel}` : "Eval fee",
            autoSource: "manual",
            createdAt: Date.now() + i,
            updatedAt: Date.now() + i,
          });
        }
      }

      if (!editing && firstCreatedId && !useApp.getState().settings.primaryChallengeId) {
        await useApp.getState().setPrimaryChallenge(firstCreatedId);
      }
      if (!persistFailedSince(t0) && !editing) {
        toast.success(copies > 1 ? `${copies} accounts created` : "Account created");
      }
      onClose();
    } catch {
      setError("Could not save account. Try again.");
      setBusy(false);
    }
  };

  const renderFirmCard = (f: PropFirmMeta, accountBadgeCount?: number) => {
    const selected = firmId === f.id && presetMode === "preset";
    const summary = firmSummaries.get(f.id);
    const planCount = summary?.plans.length ?? 0;
    const metaLine = accountBadgeCount
      ? `${accountBadgeCount} active${summary?.sizeRange ? ` · ${summary.sizeRange}` : ""}`
      : summary?.sizeRange
        ? `${summary.sizeRange}${planCount ? ` · ${planCount} ${planCount === 1 ? "plan" : "plans"}` : ""}`
        : f.markets.map((m) => (m === "cfd" ? "Forex" : m === "perps" ? "Perps" : "Futures")).join(" · ");

    return (
      <motion.button
        key={f.id}
        type="button"
        variants={reduce ? undefined : gridItemVariants}
        whileHover={reduce ? undefined : { y: -2, transition: { duration: 0.22, ease: EASE_IOS } }}
        whileTap={reduce ? undefined : { scale: 0.985 }}
        onClick={() => selectFirm(f.id)}
        className={cn(
          "lab-portal group relative min-h-[96px] w-full overflow-hidden px-5 py-4 text-left",
          selected && "border-gold/60 bg-gold/[0.07]",
        )}
      >
        <div className="relative flex w-full flex-1 items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-4">
            <FirmLogo
              firm={f}
              size="md"
              className="transition-transform duration-300 group-hover:scale-[1.05]"
            />
            <div className="min-w-0">
              <p className="truncate text-[15.5px] font-semibold leading-snug tracking-[-0.016em] text-ink">
                {f.name}
              </p>
              <p className={cn("num mt-0.5 truncate text-[12.5px]", accountBadgeCount ? "text-gold-deep dark:text-gold" : "text-muted")}>
                {metaLine}
              </p>
            </div>
          </div>
          <ChevronRightIcon className="h-4 w-4 shrink-0 text-faint opacity-0 transition-all duration-200 group-hover:translate-x-0.5 group-hover:text-ink group-hover:opacity-100" />
        </div>
      </motion.button>
    );
  };

  const backLabel =
    step === "firm"
      ? "Back"
      : step === "plan"
        ? "Firms"
        : step === "rules"
          ? editing
            ? "Back"
            : presetMode === "preset" && firmId
              ? "Plan & size"
              : "Firms"
          : "Rules";

  const submitLabel = editing
    ? "Save changes"
    : accountCount > 1
      ? `Create ${accountCount} accounts`
      : "Create account";

  return (
    <div className="min-h-full bg-canvas">
      {/* ==================================================================
          FULL-WIDTH APPLE-STYLE CANVAS BODY
          ================================================================== */}
      <form
        id={formId}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        className="mx-auto w-full max-w-[1480px] px-6 pt-5 pb-24 sm:px-10 lg:px-14"
      >
        {/* Top utility row (Save when editing + Close) + Hero Header */}
        <div className="mb-8 space-y-5">
          <div className="flex items-center justify-end gap-2">
            {editing && (
              <Button type="submit" form={formId} variant="gold" size="sm" loading={busy}>
                Save
              </Button>
            )}
            <motion.button
              type="button"
              aria-label="Close"
              whileTap={reduce ? undefined : { scale: 0.9 }}
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-full bg-ink/[0.06] text-muted transition-colors hover:bg-ink/[0.11] hover:text-ink"
            >
              <XIcon className="h-4 w-4" />
            </motion.button>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-[12.5px] font-medium tracking-[0.01em] text-muted">
                {editing ? "Edit account" : "New account"}
              </p>
              <h1 className="mt-1 font-display text-[34px] font-semibold leading-[1.06] tracking-[-0.03em] text-ink sm:text-[42px]">
                {STEPS[stepIndex]?.title ?? "Pick your firm"}
              </h1>
            </div>

            {step === "firm" ? (
              <div
                role="radiogroup"
                aria-label="Market filter"
                className="inline-flex flex-wrap items-center gap-1 rounded-full border border-line bg-surface p-1"
              >
                {(
                  [
                    { id: "futures", label: "Futures", count: marketCounts.futures },
                    { id: "cfd", label: "Forex", count: marketCounts.cfd },
                    { id: "perps", label: "Perps", count: marketCounts.perps },
                    { id: "all", label: "All", count: marketCounts.all },
                  ] as { id: MarketFilter; label: string; count: number }[]
                )
                  .filter((opt) => opt.id === "all" || opt.count > 0)
                  .map((opt) => {
                    const active = marketFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => setMarketFilter(opt.id)}
                        className={cn(
                          "relative isolate inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium transition-colors",
                          active ? "text-on-gold" : "text-muted hover:text-ink",
                        )}
                      >
                        {active && (
                          <motion.span
                            layoutId="ch-market-pill"
                            className="absolute inset-0 -z-10 rounded-full bg-gold-strong"
                            transition={
                              reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40 }
                            }
                          />
                        )}
                        <span>{opt.label}</span>
                        <span
                          className={cn(
                            "num text-[11.5px]",
                            active ? "text-on-gold/75" : "text-faint",
                          )}
                        >
                          {opt.count}
                        </span>
                      </button>
                    );
                  })}
              </div>
            ) : (
              <motion.button
                type="button"
                whileTap={reduce ? undefined : { scale: 0.95 }}
                onClick={handleBack}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line bg-surface px-4 text-[13px] font-medium text-ink/85 transition-colors hover:border-line-strong hover:bg-raised hover:text-ink"
              >
                <ArrowLeftIcon className="h-3.5 w-3.5" />
                <span>{backLabel}</span>
              </motion.button>
            )}
          </div>

          <nav aria-label="Account setup steps" className="grid w-full grid-cols-4 gap-3 sm:gap-4">
            {STEPS.map((s, idx) => {
              const active = idx === stepIndex;
              const completed = idx < stepIndex;
              const disabled = s.id === "plan" && (presetMode === "custom" || !firmId);
              const fillPct = completed ? "100%" : active ? "32%" : "0%";
              return (
                <button
                  key={s.id}
                  type="button"
                  disabled={disabled}
                  onClick={() => navigateStep(s.id)}
                  className="group flex flex-col items-start gap-2 text-left disabled:cursor-not-allowed disabled:opacity-40"
                >
                  <span className="h-[3px] w-full overflow-hidden rounded-full bg-line-soft">
                    <motion.span
                      className={cn(
                        "block h-full rounded-full",
                        active || completed ? "bg-gold-strong" : "bg-transparent",
                      )}
                      initial={false}
                      animate={{ width: fillPct }}
                      transition={{ duration: reduce ? 0 : 0.38, ease: EASE_IOS }}
                    />
                  </span>
                  <span
                    className={cn(
                      "truncate text-[12.5px] font-medium transition-colors",
                      active
                        ? "text-ink"
                        : completed
                          ? "text-muted group-hover:text-ink"
                          : "text-faint group-hover:text-muted",
                    )}
                  >
                    {s.label}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        <AnimatePresence mode="wait" custom={direction} initial={false}>
          {/* ==============================================================
              STEP 1: FIRM
              ============================================================== */}
          {step === "firm" && (
            <motion.section
              key="step-firm"
              custom={direction}
              variants={reduce ? undefined : stepTransitionVariants}
              initial={reduce ? { opacity: 0 } : "enter"}
              animate={reduce ? { opacity: 1 } : "center"}
              exit={reduce ? { opacity: 0 } : "exit"}
              aria-label="Choose prop firm"
              className="space-y-7"
            >
              {/* Full-width Apple search bar (.sf) + secondary action row */}
              <div className="space-y-3.5">
                <label className="sf w-full">
                  <span className="sr-only">Search prop firms</span>
                  <SearchIcon className="h-[18px] w-[18px]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    inputMode="search"
                    enterKeyHint="search"
                    autoComplete="off"
                    spellCheck={false}
                    value={firmSearch}
                    onChange={(e) => setFirmSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        if (firmSearch) setFirmSearch("");
                        else searchInputRef.current?.blur();
                      }
                    }}
                    placeholder={`Search ${PROP_FIRMS.length} firms`}
                  />
                  {firmSearch ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setFirmSearch("");
                        searchInputRef.current?.focus();
                      }}
                      className="sf-clear"
                    >
                      <XIcon className="h-3 w-3" />
                    </button>
                  ) : (
                    <kbd className="sf-kbd" aria-hidden>
                      /
                    </kbd>
                  )}
                </label>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button type="button" onClick={startPersonal} className="sf-btn shrink-0">
                    <span className="num text-[13px] opacity-70" aria-hidden>
                      $
                    </span>
                    <span>Personal account</span>
                  </button>
                  <button type="button" onClick={startCustomProp} className="sf-btn shrink-0">
                    <span aria-hidden>+</span>
                    <span>My firm isn&apos;t listed</span>
                  </button>
                  <button
                    type="button"
                    onClick={onClose}
                    className="px-2 py-1.5 text-[13px] font-medium text-muted transition-colors hover:text-ink"
                  >
                    Skip, add later
                  </button>
                </div>
              </div>

              {/* Your firms */}
              {yourFirms.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between text-[13px] text-muted">
                    <span className="font-medium text-ink/85">Your firms</span>
                    <span className="num text-faint">{yourFirms.length} · A–Z</span>
                  </div>
                  <motion.div
                    variants={reduce ? undefined : gridContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  >
                    {yourFirms.map((f) => renderFirmCard(f, userFirmCounts.get(f.id)))}
                  </motion.div>
                </div>
              )}

              {/* Futures */}
              {futuresFirms.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between text-[13px] text-muted">
                    <span className="font-medium text-ink/85">Futures</span>
                    <span className="num text-faint">{futuresFirms.length} · A–Z</span>
                  </div>
                  <motion.div
                    variants={reduce ? undefined : gridContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  >
                    {futuresFirms.map((f) => renderFirmCard(f))}
                  </motion.div>
                </div>
              )}

              {/* Forex & CFD */}
              {forexOnlyFirms.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between text-[13px] text-muted">
                    <span className="font-medium text-ink/85">Forex &amp; CFD</span>
                    <span className="num text-faint">{forexOnlyFirms.length} · A–Z</span>
                  </div>
                  <motion.div
                    variants={reduce ? undefined : gridContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  >
                    {forexOnlyFirms.map((f) => renderFirmCard(f))}
                  </motion.div>
                </div>
              )}

              {/* Perps */}
              {perpsFirms.length > 0 && (
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between text-[13px] text-muted">
                    <span className="font-medium text-ink/85">Perps</span>
                    <span className="num text-faint">{perpsFirms.length} · A–Z</span>
                  </div>
                  <motion.div
                    variants={reduce ? undefined : gridContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4"
                  >
                    {perpsFirms.map((f) => renderFirmCard(f))}
                  </motion.div>
                </div>
              )}

              {filteredFirms.length === 0 && (
                <div className="lab-hero-surface flex flex-col items-center justify-center gap-2 py-12 text-center">
                  <p className="text-[14px] font-medium text-ink">No matching firms</p>
                  <button
                    type="button"
                    onClick={startCustomProp}
                    className="text-[13px] font-medium text-gold-deep hover:underline dark:text-gold"
                  >
                    Create custom firm{firmSearch.trim() ? ` "${firmSearch.trim()}"` : ""} →
                  </button>
                </div>
              )}
            </motion.section>
          )}

          {/* ==============================================================
              STEP 2: PLAN & SIZE
              ============================================================== */}
          {step === "plan" && selectedFirmMeta && (
            <motion.section
              key="step-plan"
              custom={direction}
              variants={reduce ? undefined : stepTransitionVariants}
              initial={reduce ? { opacity: 0 } : "enter"}
              animate={reduce ? { opacity: 1 } : "center"}
              exit={reduce ? { opacity: 0 } : "exit"}
              aria-label="Select plan and size"
              className="space-y-6"
            >
              {/* Firm Banner */}
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex min-w-0 items-center gap-3.5">
                  <FirmLogo firm={selectedFirmMeta} size="lg" />
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-[26px] font-semibold leading-[1.1] tracking-[-0.025em] text-ink sm:text-[30px]">
                      {selectedFirmMeta.name}
                    </h2>
                    <p className="num mt-0.5 truncate text-[12.5px] text-faint">
                      {(() => {
                        const summary = firmSummaries.get(selectedFirmMeta.id);
                        const planList = summary?.plans.slice(0, 4).join(" · ");
                        return [planList, summary?.sizeRange].filter(Boolean).join(" · ");
                      })()}
                    </p>
                  </div>
                </div>

                {visiblePresets.some((p) => p.dailyLossOptional) && (
                  <span className="inline-flex h-8 shrink-0 items-center rounded-full border border-line bg-surface px-3.5 text-[12px] font-medium text-muted">
                    Optional daily loss
                  </span>
                )}
              </div>

              {/* Clean Base Plan Family Selector + Secondary Variant & Consistency Controls */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div
                    className="flex flex-wrap items-center gap-2"
                    role="tablist"
                    aria-label="Firm plans"
                  >
                    {planFamilies.map((fam) => {
                      const active = fam.key === currentFamilyKey;
                      return (
                        <button
                          key={fam.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setSelectedPlanTab(fam.key);
                            setSelectedSubTab("");
                            setConsistencyAddonOn(false);
                            setSelectedConsistencyPct(null);
                          }}
                          className={cn(
                            "relative isolate inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-[13px] font-medium transition-colors",
                            active
                              ? "border-gold/55 text-ink"
                              : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                          )}
                        >
                          {active && (
                            <motion.span
                              layoutId="ch-plan-tab"
                              className="absolute inset-0 -z-10 rounded-full bg-gold/[0.12]"
                              transition={{ type: "spring", stiffness: 520, damping: 40 }}
                            />
                          )}
                          <span>{fam.family}</span>
                          {!fam.hasMultipleTracks && (
                            <span className="text-[10px] uppercase tracking-[0.06em] text-faint">
                              {fam.primaryTrack === "instant"
                                ? "Instant"
                                : fam.primaryTrack === "funded"
                                  ? "Funded"
                                  : "Eval"}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={startCustomProp}
                      className="sf-btn !h-9 shrink-0 !px-4 !text-[13px]"
                    >
                      + Custom
                    </button>
                  </div>

                  {/* Apple-Style Consistency Toggle + Firm Consistency Options */}
                  {hasConsistencyOptions && (
                    <div className="flex flex-wrap items-center gap-2.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={consistencyAddonOn}
                        onClick={() => {
                          setConsistencyAddonOn((prev) => {
                            const next = !prev;
                            if (next && activeConsistencyPct == null && consistencyAddonOptions[0]) {
                              setSelectedConsistencyPct(consistencyAddonOptions[0].pct);
                            }
                            return next;
                          });
                        }}
                        className="inline-flex items-center gap-2.5 rounded-full border border-line bg-surface py-1.5 pl-3 pr-2 text-[12.5px] font-medium text-ink transition-colors hover:border-line-strong"
                      >
                        <span className="text-muted">
                          {currentSubVariant?.basePresets.some((p) => p.consistencyLimitPct != null)
                            ? "Consistency add-on"
                            : "Consistency"}
                        </span>
                        <span
                          className={cn(
                            "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200",
                            consistencyAddonOn ? "bg-gold-strong" : "bg-ink/[0.14]",
                          )}
                        >
                          <motion.span
                            layout
                            transition={
                              reduce
                                ? { duration: 0 }
                                : { type: "spring", stiffness: 560, damping: 36 }
                            }
                            className={cn(
                              "block h-[18px] w-[18px] rounded-full bg-white shadow-sm",
                              consistencyAddonOn && "ml-auto",
                            )}
                          />
                        </span>
                      </button>

                      <AnimatePresence initial={false}>
                        {consistencyAddonOn && (
                          <motion.div
                            key="consistency-pills"
                            initial={reduce ? { opacity: 0 } : { opacity: 0, x: -6, scale: 0.96 }}
                            animate={{ opacity: 1, x: 0, scale: 1 }}
                            exit={reduce ? { opacity: 0 } : { opacity: 0, x: -6, scale: 0.96 }}
                            transition={{ duration: reduce ? 0.1 : 0.22, ease: EASE_IOS }}
                            className="flex items-center gap-1.5"
                            role="radiogroup"
                            aria-label="Consistency options"
                          >
                            {consistencyAddonOptions.map((opt) => {
                              const active = opt.pct === activeConsistencyPct;
                              return (
                                <button
                                  key={opt.pct}
                                  type="button"
                                  role="radio"
                                  aria-checked={active}
                                  onClick={() => setSelectedConsistencyPct(opt.pct)}
                                  className={cn(
                                    "num relative isolate inline-flex h-8 items-center rounded-full border px-3 text-[12px] font-semibold transition-colors",
                                    active
                                      ? "border-gold/60 text-ink"
                                      : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                                  )}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="ch-consistency-pill"
                                      className="absolute inset-0 -z-10 rounded-full bg-gold/[0.14]"
                                      transition={{ type: "spring", stiffness: 520, damping: 40 }}
                                    />
                                  )}
                                  {opt.pct}%
                                </button>
                              );
                            })}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  )}
                </div>

                {/* Sub-variant Pills (only when the chosen family has multiple stages/phases/drawdown modes) */}
                {currentFamily && currentFamily.subVariants.length > 1 && (
                  <div
                    className="flex flex-wrap items-center gap-1.5"
                    role="tablist"
                    aria-label={`${currentFamily.family} variants`}
                  >
                    {currentFamily.subVariants.map((sub) => {
                      const active = sub.key === currentSubKey;
                      return (
                        <button
                          key={sub.key}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            setSelectedSubTab(sub.key);
                            setConsistencyAddonOn(false);
                            setSelectedConsistencyPct(null);
                          }}
                          className={cn(
                            "relative isolate inline-flex h-7 items-center rounded-full border px-3 text-[12px] font-medium transition-colors",
                            active
                              ? "border-gold/45 text-ink"
                              : "border-line-soft bg-surface/70 text-muted hover:border-line-strong hover:text-ink",
                          )}
                        >
                          {active && (
                            <motion.span
                              layoutId="ch-sub-tab"
                              className="absolute inset-0 -z-10 rounded-full bg-gold/[0.1]"
                              transition={{ type: "spring", stiffness: 520, damping: 40 }}
                            />
                          )}
                          {sub.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Responsive Apple Block Grid for Size Cards */}
              {currentSubVariant && visiblePresets.length > 0 && (
                <motion.div
                  key={`${currentFamilyKey}::${currentSubKey}::${consistencyAddonOn ? (activeConsistencyPct ?? "on") : "base"}`}
                  variants={reduce ? undefined : gridContainerVariants}
                  initial="hidden"
                  animate="show"
                  className={cn(
                    "grid gap-4",
                    visiblePresets.length === 1
                      ? "max-w-[420px] grid-cols-1"
                      : visiblePresets.length === 2
                        ? "max-w-[820px] grid-cols-1 sm:grid-cols-2"
                        : visiblePresets.length === 4 || visiblePresets.length >= 7
                          ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
                          : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
                  )}
                >
                  {visiblePresets.map((p) => {
                    const selected = selectedPresetId === p.id;
                    const dllOff = Boolean(optionalDllDisabled[p.id]);
                    const targetPct =
                      p.profitTarget && p.startingBalance > 0
                        ? Math.round((p.profitTarget / p.startingBalance) * 1000) / 10
                        : null;
                    const ctaLabel =
                      p.planTrack === "instant"
                        ? "Log as instant"
                        : p.accountKind === "funded"
                          ? "Log as funded"
                          : "Log as evaluation";

                    return (
                      <motion.div
                        key={p.id}
                        variants={reduce ? undefined : gridItemVariants}
                        whileHover={reduce ? undefined : { y: -2, transition: { duration: 0.22, ease: EASE_IOS } }}
                        className={cn(
                          "lab-portal group relative flex flex-col overflow-hidden p-5",
                          selected && "border-gold/65 ring-1 ring-gold/25",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <span className="num text-[26px] font-semibold leading-none tracking-[-0.03em] text-ink">
                              {p.sizeLabel}
                            </span>
                            <p className="mt-1 truncate text-[12px] text-faint">
                              {p.planName} · {p.phase}
                            </p>
                          </div>
                          <StatusPill tone={selected ? "gold" : p.accountKind === "funded" ? "profit" : "neutral"}>
                            {selected ? (
                              <>
                                <CheckIcon className="h-3 w-3" />
                                Picked
                              </>
                            ) : p.planTrack === "instant" ? (
                              "Instant"
                            ) : p.accountKind === "funded" ? (
                              "Funded"
                            ) : (
                              "Eval"
                            )}
                          </StatusPill>
                        </div>

                        <TrajectoryMiniChart preset={p} />

                        <dl className="mt-3.5 grid grid-cols-3 gap-1.5 border-b border-line-soft pb-3.5">
                          <div className="min-w-0">
                            <dt className="text-[10.5px] text-faint">
                              {p.accountKind === "evaluation" ? "Target" : "Fee"}
                            </dt>
                            <dd className="num mt-0.5 truncate text-[13px] font-semibold text-ink">
                              {p.accountKind === "evaluation" && p.profitTarget != null
                                ? compactUsd(p.profitTarget)
                                : p.listPrice != null
                                  ? `$${p.listPrice}`
                                  : "Earned"}
                            </dd>
                            {targetPct != null && (
                              <p className="num text-[10px] text-profit">+{targetPct}%</p>
                            )}
                          </div>

                          <div className="min-w-0">
                            <dt className="text-[10.5px] text-faint">Max loss</dt>
                            <dd className="num mt-0.5 truncate text-[13px] font-semibold text-ink">
                              {compactUsd(p.maxLoss)}
                            </dd>
                            <p className="truncate text-[10px] text-faint">
                              {p.drawdownMode === "static"
                                ? "Static"
                                : p.trailingBasis === "eod"
                                  ? "EOD"
                                  : "Intraday"}
                            </p>
                          </div>

                          <div className="min-w-0">
                            <dt className="text-[10.5px] text-faint">Daily loss</dt>
                            {p.dailyLossLimit == null ? (
                              <dd className="mt-0.5 text-[13px] font-medium text-muted">None</dd>
                            ) : p.dailyLossOptional ? (
                              <dd className="mt-0.5">
                                <span className="inline-flex rounded-md border border-line bg-raised p-[2px] text-[10px]">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOptionalDllDisabled((prev) => ({ ...prev, [p.id]: false }));
                                      if (selectedPresetId === p.id) applyPreset(p, false);
                                    }}
                                    className={cn(
                                      "num rounded-[4px] px-1 py-0.5 font-medium transition-colors",
                                      !dllOff ? "bg-ink text-canvas" : "text-muted hover:text-ink",
                                    )}
                                  >
                                    {compactUsd(p.dailyLossLimit)}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setOptionalDllDisabled((prev) => ({ ...prev, [p.id]: true }));
                                      if (selectedPresetId === p.id) applyPreset(p, true);
                                    }}
                                    className={cn(
                                      "rounded-[4px] px-1 py-0.5 font-medium transition-colors",
                                      dllOff ? "bg-ink text-canvas" : "text-muted hover:text-ink",
                                    )}
                                  >
                                    Off
                                  </button>
                                </span>
                              </dd>
                            ) : (
                              <>
                                <dd className="num mt-0.5 truncate text-[13px] font-semibold text-ink">
                                  {compactUsd(p.dailyLossLimit)}
                                </dd>
                                <p className="text-[10px] text-faint">
                                  {p.dailyLossMode === "hard" ? "hard" : "soft"}
                                </p>
                              </>
                            )}
                          </div>
                        </dl>

                        <div className="mt-3.5 grid grid-cols-2 gap-2">
                          <div className="rounded-[14px] border border-line-soft/80 bg-ink/[0.03] px-2.5 py-2.5">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] text-faint">Max size</span>
                              <SizeBars label={p.maxContracts} />
                            </div>
                            <p className="num mt-1 truncate text-[12px] font-semibold text-ink">
                              {p.maxContracts ?? "Flex"}
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-line-soft/80 bg-ink/[0.03] px-2.5 py-2.5">
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-[10px] text-faint">Consistency</span>
                              <ConsistencyRing pct={p.consistencyLimitPct} />
                            </div>
                            <p className="num mt-1 truncate text-[12px] font-semibold text-ink">
                              {p.consistencyLimitPct != null ? `${p.consistencyLimitPct}%` : "None"}
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-line-soft/80 bg-ink/[0.03] px-2.5 py-2.5">
                            <span className="text-[10px] text-faint">Drawdown</span>
                            <p className="mt-1 truncate text-[12px] font-semibold text-ink">
                              {p.drawdownMode === "static"
                                ? "Static"
                                : p.trailingBasis === "eod"
                                  ? "EOD trail"
                                  : "Intraday"}
                            </p>
                          </div>

                          <div className="rounded-[14px] border border-line-soft/80 bg-ink/[0.03] px-2.5 py-2.5">
                            <span className="text-[10px] text-faint">
                              {p.accountKind === "funded" ? "Payout days" : "Min days"}
                            </span>
                            <p className="num mt-1 truncate text-[12px] font-semibold text-ink">
                              {p.minTradingDays != null
                                ? `${p.minTradingDays}d${p.minDayProfit ? ` · $${p.minDayProfit}+` : ""}`
                                : "None"}
                            </p>
                          </div>
                        </div>

                        <motion.button
                          type="button"
                          whileTap={reduce ? undefined : { scale: 0.98 }}
                          onClick={() => {
                            applyPreset(p);
                            navigateStep("rules");
                          }}
                          className={cn(
                            "mt-4 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[13px] font-semibold transition-colors",
                            selected
                              ? "bg-gold-strong text-on-gold hover:bg-gold-strong-hover"
                              : "border border-line-strong bg-raised text-ink hover:border-gold/55",
                          )}
                        >
                          <span>{ctaLabel}</span>
                          <ArrowRightIcon className="h-3.5 w-3.5" />
                        </motion.button>
                      </motion.div>
                    );
                  })}
                </motion.div>
              )}
            </motion.section>
          )}

          {/* ==============================================================
              STEP 3: RULES (Exact Ink 2-Column Split)
              ============================================================== */}
          {step === "rules" && (
            <motion.section
              key="step-rules"
              custom={direction}
              variants={reduce ? undefined : stepTransitionVariants}
              initial={reduce ? { opacity: 0 } : "enter"}
              animate={reduce ? { opacity: 1 } : "center"}
              exit={reduce ? { opacity: 0 } : "exit"}
              aria-label="Review and customize rules"
              className="space-y-6"
            >
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
                {/* LEFT COLUMN: Firm Banner + 6 Editable Rule Cards + Verified Source Footer */}
                <div className="space-y-4">
                  {presetMode === "preset" && activePreset ? (
                    <div className="lab-hero-surface px-5 py-4 sm:px-6">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex min-w-0 items-center gap-3.5">
                          {selectedFirmMeta && <FirmLogo firm={selectedFirmMeta} size="md" />}
                          <div className="min-w-0">
                            <p className="truncate text-[15px] font-semibold tracking-[-0.015em] text-ink">
                              {activePreset.planName} · {activePreset.sizeLabel}
                            </p>
                            <p className="mt-0.5 truncate text-[12px] text-faint">
                              {activePreset.firmName} · Checked {activePreset.verifiedAt}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={syncingLive}
                            onClick={async () => {
                              if (syncingLive) return;
                              setSyncingLive(true);
                              try {
                                const next = await fetchAndApplyPropRefresh({
                                  force: true,
                                  firmId: activePreset.firmId,
                                });
                                if (next) {
                                  const updated = presetById(activePreset.id);
                                  if (updated && overrides.size === 0) applyPreset(updated);
                                  toast.success(`Synced ${activePreset.firmName} rules`);
                                } else {
                                  toast.error("Could not reach official site right now");
                                }
                              } finally {
                                setSyncingLive(false);
                              }
                            }}
                            className="sf-btn !h-8 !min-w-0 !px-3.5 !text-[12px] disabled:opacity-50"
                          >
                            {syncingLive ? "Syncing…" : "Sync live"}
                          </button>
                          {overrides.size > 0 && (
                            <button
                              type="button"
                              onClick={() => applyPreset(activePreset)}
                              data-on="true"
                              className="sf-btn !h-8 !min-w-0 !px-3.5 !text-[12px]"
                            >
                              Reset ({overrides.size})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => navigateStep("plan")}
                            className="sf-btn !h-8 !min-w-0 !px-3.5 !text-[12px]"
                          >
                            Switch plan
                          </button>
                        </div>
                      </div>

                      {siblingPhasePresets.length >= 2 && (
                        <div className="apple mt-3.5 border-t border-line-soft pt-3.5">
                          <nav
                            aria-label="Challenge stages"
                            className="ap-dock ap-glass no-scrollbar"
                          >
                            {siblingPhasePresets.map((stage) => {
                              const isCurrent = stage.preset.id === activePreset.id;
                              const targetPct =
                                stage.preset.accountKind === "evaluation" &&
                                stage.preset.profitTarget &&
                                stage.preset.startingBalance > 0
                                  ? Math.round((stage.preset.profitTarget / stage.preset.startingBalance) * 1000) / 10
                                  : null;
                              return (
                                <button
                                  key={stage.preset.id}
                                  type="button"
                                  aria-current={isCurrent ? "page" : undefined}
                                  onClick={() => applyPreset(stage.preset)}
                                  className={cn(
                                    "whitespace-nowrap",
                                    isCurrent ? "text-on-gold" : "text-muted hover:text-ink",
                                  )}
                                >
                                  {isCurrent && (
                                    <motion.span
                                      layoutId="ch-stage-rail-pill"
                                      transition={
                                        reduce
                                          ? { duration: 0 }
                                          : { type: "spring", stiffness: 500, damping: 36 }
                                      }
                                      className="ap-thumb"
                                    />
                                  )}
                                  <span className="relative z-10 inline-flex items-center gap-1.5">
                                    <span>{stage.label}</span>
                                    {targetPct != null && (
                                      <span
                                        className={cn(
                                          "num text-[11px]",
                                          isCurrent ? "text-on-gold/80" : "text-gold",
                                        )}
                                      >
                                        +{targetPct}%
                                      </span>
                                    )}
                                  </span>
                                </button>
                              );
                            })}
                          </nav>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="lab-hero-surface flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
                      {accountKind !== "personal" ? (
                        <div className="min-w-0 flex-1">
                          <label htmlFor="ch-custom-firm" className="block text-[12px] font-medium text-muted">
                            Firm name
                          </label>
                          <input
                            id="ch-custom-firm"
                            type="text"
                            placeholder="Custom Prop Firm"
                            value={customFirmName}
                            onChange={(e) => setCustomFirmName(e.target.value)}
                            className="mt-1.5 h-10 w-full rounded-full bg-ink/[0.04] px-4 text-[14px] font-medium text-ink placeholder:text-faint/70 transition-colors hover:bg-ink/[0.06] focus:bg-raised focus:outline-none focus:ring-2 focus:ring-gold/30"
                          />
                        </div>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <p className="text-[15px] font-semibold tracking-[-0.015em] text-ink">Personal account</p>
                          <p className="mt-0.5 text-[12px] text-faint">Set your capital and personal risk guardrails</p>
                        </div>
                      )}

                      <div className="flex flex-wrap items-end gap-3">
                        <div className="w-36">
                          <label htmlFor="ch-startbal" className="block text-[12px] font-medium text-muted">
                            Starting balance
                          </label>
                          <div className="mt-1.5 flex h-10 items-center gap-1 rounded-full bg-ink/[0.04] px-3.5 transition-colors focus-within:bg-raised focus-within:ring-2 focus-within:ring-gold/30">
                            <span className="num text-[13px] text-faint">$</span>
                            <input
                              id="ch-startbal"
                              type="text"
                              inputMode="decimal"
                              value={startingBalance}
                              onChange={(e) => setStartingBalance(num(e.target.value))}
                              placeholder="50000"
                              className="num tabular-nums w-full bg-transparent text-[14px] font-semibold text-ink focus:outline-none"
                            />
                          </div>
                        </div>

                        {accountKind !== "personal" && (
                          <Segmented<"evaluation" | "funded">
                            role="radiogroup"
                            label="Account stage"
                            layoutId="ch-custom-stage"
                            size="sm"
                            value={accountKind === "funded" ? "funded" : "evaluation"}
                            onChange={(v) => {
                              setAccountKind(v);
                              setPlanTrack(v);
                            }}
                            options={[
                              { id: "evaluation", label: "Eval" },
                              { id: "funded", label: "Funded" },
                            ]}
                          />
                        )}
                      </div>
                    </div>
                  )}

                  {/* 6 Click-to-Edit Rule Cards (match 38-ink-step3-rule-edit.png) */}
                  <motion.div
                    variants={reduce ? undefined : gridContainerVariants}
                    initial="hidden"
                    animate="show"
                    className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
                  >
                    {/* 1. Profit target / Profit split */}
                    {accountKind === "evaluation" ? (
                      <motion.div
                        variants={reduce ? undefined : gridItemVariants}
                        whileHover={reduce || activeRuleCard === "profit" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                        onClick={() => setActiveRuleCard("profit")}
                        className={cn(
                          "lab-hero-surface order-1 flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                          activeRuleCard === "profit"
                            ? "!border-gold/80 ring-1 ring-gold/25"
                            : "hover:border-line-strong",
                        )}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor="ch-pt-delta" className="cursor-pointer text-[12.5px] font-medium text-muted">
                              Profit target
                            </label>
                            <RuleBadge
                              accepted={rulesAccepted}
                              hasPreset={Boolean(activePreset)}
                              firmLabel={activePreset?.firmName}
                              edited={overrides.has("targetBalance")}
                              onReset={() => resetField("targetBalance")}
                            />
                          </div>
                          <div className="mt-3.5 flex items-baseline gap-1">
                            <span className="num text-[22px] font-medium text-faint">$</span>
                            <input
                              id="ch-pt-delta"
                              type="text"
                              inputMode="decimal"
                              onFocus={() => setActiveRuleCard("profit")}
                              onClick={(e) => e.stopPropagation()}
                              value={profitTargetDelta > 0 ? String(profitTargetDelta) : ""}
                              onChange={(e) => {
                                const v = num(e.target.value);
                                setTargetBalance(v ? String(startNum + Number(v)) : "");
                              }}
                              placeholder="3000"
                              className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                            />
                          </div>
                          <p className="num mt-1.5 text-[11.5px] text-faint">
                            {startNum > 0 && profitTargetDelta > 0
                              ? `+${((profitTargetDelta / startNum) * 100).toFixed(1).replace(/\.0$/, "")}% of ${compactUsd(startNum)}`
                              : "To pass"}
                          </p>
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {activeRuleCard === "profit" ? (
                            <RuleInlineEditor
                              key="editor-profit"
                              ariaLabel="Profit target"
                              value={profitTargetDelta}
                              min={0}
                              max={Math.max(10000, Math.round(startNum * 0.25))}
                              step={startNum >= 100000 ? 500 : 250}
                              onChange={(v) => setTargetBalance(v > 0 ? String(startNum + v) : "")}
                              defaultText={
                                activePreset?.profitTarget != null
                                  ? `${activePreset.firmName} · ${fullUsd(activePreset.profitTarget)}`
                                  : null
                              }
                              onReset={activePreset ? () => resetField("targetBalance") : undefined}
                              onDone={() => setActiveRuleCard(null)}
                            />
                          ) : (
                            <motion.div
                              key="meter-profit"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="mt-5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px] text-faint">
                                <span>Target</span>
                                <span className="num">
                                  {startNum > 0 && profitTargetDelta > 0
                                    ? `${((profitTargetDelta / startNum) * 100).toFixed(1).replace(/\.0$/, "")}% of ${compactUsd(startNum)}`
                                    : "—"}
                                </span>
                              </div>
                              <SolidMeter
                                tone="profit"
                                pct={startNum > 0 ? (profitTargetDelta / startNum) * 800 : 0}
                              />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    ) : (
                      <motion.div
                        variants={reduce ? undefined : gridItemVariants}
                        whileHover={reduce || activeRuleCard === "profit" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                        onClick={() => setActiveRuleCard("profit")}
                        className={cn(
                          "lab-hero-surface order-1 flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                          activeRuleCard === "profit"
                            ? "!border-gold/80 ring-1 ring-gold/25"
                            : "hover:border-line-strong",
                        )}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor="ch-split" className="cursor-pointer text-[12.5px] font-medium text-muted">
                              Profit split
                            </label>
                            {rulesAccepted ? (
                              <RuleBadge accepted hasPreset={false} edited={false} />
                            ) : (
                              <span className="inline-flex h-6 items-center rounded-full bg-ink/[0.045] px-2.5 text-[11px] font-medium text-faint">
                                Payout
                              </span>
                            )}
                          </div>
                          <div className="mt-3.5 flex items-baseline gap-1">
                            <input
                              id="ch-split"
                              type="text"
                              inputMode="decimal"
                              onFocus={() => setActiveRuleCard("profit")}
                              onClick={(e) => e.stopPropagation()}
                              value={profitSplitPct}
                              onChange={(e) => setProfitSplitPct(num(e.target.value))}
                              placeholder="90"
                              className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                            />
                            <span className="num text-[18px] font-medium text-faint">%</span>
                          </div>
                          <p className="mt-1.5 text-[11.5px] text-faint">Trader share</p>
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {activeRuleCard === "profit" ? (
                            <RuleInlineEditor
                              key="editor-split"
                              ariaLabel="Profit split"
                              value={Number(profitSplitPct) || 90}
                              min={50}
                              max={100}
                              step={5}
                              onChange={(v) => setProfitSplitPct(String(v))}
                              defaultText={activePreset ? `${activePreset.firmName} · 90%` : "Default · 90%"}
                              onReset={() => setProfitSplitPct("90")}
                              onDone={() => setActiveRuleCard(null)}
                            />
                          ) : (
                            <motion.div
                              key="meter-split"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="mt-5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px] text-faint">
                                <span>Payout share</span>
                                <span className="num">{profitSplitPct || 90}%</span>
                              </div>
                              <SolidMeter tone="gold" pct={Number(profitSplitPct) || 0} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )}

                    {/* 2. Max loss */}
                    <motion.div
                      variants={reduce ? undefined : gridItemVariants}
                      whileHover={reduce || activeRuleCard === "maxLoss" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                      onClick={() => setActiveRuleCard("maxLoss")}
                      className={cn(
                        "lab-hero-surface order-1 flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                        activeRuleCard === "maxLoss"
                          ? "!border-gold/80 ring-1 ring-gold/25"
                          : "hover:border-line-strong",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="ch-dd" className="cursor-pointer text-[12.5px] font-medium text-muted">
                            Max loss
                          </label>
                          <RuleBadge
                            accepted={rulesAccepted}
                            hasPreset={Boolean(activePreset)}
                            firmLabel={activePreset?.firmName}
                            edited={overrides.has("maxDrawdown") || overrides.has("drawdownMode") || overrides.has("trailingBasis")}
                            onReset={() => {
                              resetField("maxDrawdown");
                              resetField("drawdownMode");
                              resetField("trailingBasis");
                            }}
                          />
                        </div>
                        <div className="mt-3.5 flex items-baseline gap-1">
                          <span className="num text-[22px] font-medium text-faint">$</span>
                          <input
                            id="ch-dd"
                            type="text"
                            inputMode="decimal"
                            onFocus={() => setActiveRuleCard("maxLoss")}
                            onClick={(e) => e.stopPropagation()}
                            value={maxDrawdown}
                            onChange={(e) => setMaxDrawdown(num(e.target.value))}
                            placeholder="2000"
                            className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                          />
                        </div>
                        <div
                          className="mt-2 flex flex-wrap items-center justify-between gap-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="num text-[11.5px] text-faint">
                            {startNum > 0 && maxLossNum > 0
                              ? `${((maxLossNum / startNum) * 100).toFixed(1).replace(/\.0$/, "")}% of ${compactUsd(startNum)}`
                              : "Drawdown"}
                          </span>
                          <span className="inline-flex rounded-full bg-ink/[0.045] p-[2px] text-[10.5px]">
                            {([
                              { id: "eod", label: "EOD" },
                              { id: "live", label: "Intraday" },
                              { id: "static", label: "Static" },
                            ] as const).map((opt) => {
                              const active =
                                opt.id === "static"
                                  ? drawdownMode === "static"
                                  : drawdownMode === "dynamic" && trailingBasis === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    if (opt.id === "static") {
                                      setDrawdownMode("static");
                                    } else {
                                      setDrawdownMode("dynamic");
                                      setTrailingBasis(opt.id);
                                    }
                                  }}
                                  className={cn(
                                    "rounded-full px-2 py-0.5 font-medium transition-colors",
                                    active ? "bg-raised text-ink shadow-xs" : "text-faint hover:text-ink",
                                  )}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </span>
                        </div>
                      </div>

                      <AnimatePresence mode="wait" initial={false}>
                        {activeRuleCard === "maxLoss" ? (
                          <RuleInlineEditor
                            key="editor-maxloss"
                            ariaLabel="Max loss"
                            value={maxLossNum}
                            min={0}
                            max={Math.max(10000, Math.round(startNum * 0.2))}
                            step={startNum >= 100000 ? 500 : 250}
                            onChange={(v) => setMaxDrawdown(v > 0 ? String(v) : "")}
                            defaultText={
                              activePreset
                                ? `${activePreset.firmName} · ${fullUsd(activePreset.maxLoss)}`
                                : null
                            }
                            onReset={
                              activePreset
                                ? () => {
                                    resetField("maxDrawdown");
                                    resetField("drawdownMode");
                                    resetField("trailingBasis");
                                  }
                                : undefined
                            }
                            onDone={() => setActiveRuleCard(null)}
                          />
                        ) : (
                          <motion.div
                            key="meter-maxloss"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                            className="mt-5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-faint">
                              <span>
                                {drawdownMode === "static"
                                  ? "Static floor"
                                  : trailingBasis === "eod"
                                    ? "EOD trailing"
                                    : "Intraday trailing"}
                              </span>
                              <span className="num">
                                {startNum > 0 && maxLossNum > 0
                                  ? `${((maxLossNum / startNum) * 100).toFixed(1).replace(/\.0$/, "")}% of ${compactUsd(startNum)}`
                                  : "—"}
                              </span>
                            </div>
                            <HatchedMeter pct={startNum > 0 ? (maxLossNum / startNum) * 800 : 0} />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>

                    {/* 3. Daily loss */}
                    <motion.div
                      variants={reduce ? undefined : gridItemVariants}
                      whileHover={reduce || activeRuleCard === "dailyLoss" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                      onClick={() => setActiveRuleCard("dailyLoss")}
                      className={cn(
                        "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                        dailyLossNum && dailyLossNum > 0 ? "order-1" : "order-2",
                        activeRuleCard === "dailyLoss"
                          ? "!border-gold/80 ring-1 ring-gold/25"
                          : "hover:border-line-strong",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="ch-dll" className="cursor-pointer text-[12.5px] font-medium text-muted">
                            Daily loss
                          </label>
                          <RuleBadge
                            accepted={rulesAccepted}
                            hasPreset={Boolean(activePreset)}
                            firmLabel={activePreset?.firmName}
                            edited={overrides.has("dailyLossLimit") || overrides.has("dailyLossMode")}
                            onReset={() => {
                              resetField("dailyLossLimit");
                              resetField("dailyLossMode");
                            }}
                          />
                        </div>
                        <div className="mt-3.5 flex items-baseline gap-1">
                          <span className="num text-[22px] font-medium text-faint">$</span>
                          <input
                            id="ch-dll"
                            type="text"
                            inputMode="decimal"
                            onFocus={() => setActiveRuleCard("dailyLoss")}
                            onClick={(e) => e.stopPropagation()}
                            value={dailyLossLimit}
                            onChange={(e) => setDailyLossLimit(num(e.target.value))}
                            placeholder="None"
                            className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                          />
                        </div>
                        <div
                          className="mt-2 flex items-center justify-between gap-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <span className="text-[11.5px] text-faint">
                            {dailyLossNum ? (dailyLossMode === "hard" ? "Fails account" : "Pauses day") : "No daily cap"}
                          </span>
                          {dailyLossNum != null && dailyLossNum > 0 && (
                            <span className="inline-flex rounded-full bg-ink/[0.045] p-[2px] text-[10.5px]">
                              {(["soft", "hard"] as const).map((mode) => (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() => setDailyLossMode(mode)}
                                  className={cn(
                                    "rounded-full px-2 py-0.5 font-medium capitalize transition-colors",
                                    dailyLossMode === mode ? "bg-raised text-ink shadow-xs" : "text-faint hover:text-ink",
                                  )}
                                >
                                  {mode}
                                </button>
                              ))}
                            </span>
                          )}
                        </div>
                      </div>

                      <AnimatePresence mode="wait" initial={false}>
                        {activeRuleCard === "dailyLoss" ? (
                          <RuleInlineEditor
                            key="editor-dll"
                            ariaLabel="Daily loss"
                            value={dailyLossNum ?? 0}
                            min={0}
                            max={Math.max(5000, Math.round(startNum * 0.1))}
                            step={startNum >= 100000 ? 250 : 100}
                            onChange={(v) => setDailyLossLimit(v > 0 ? String(v) : "")}
                            defaultText={
                              activePreset
                                ? `${activePreset.firmName} · ${activePreset.dailyLossLimit != null ? fullUsd(activePreset.dailyLossLimit) : "None"}`
                                : null
                            }
                            onReset={
                              activePreset
                                ? () => {
                                    resetField("dailyLossLimit");
                                    resetField("dailyLossMode");
                                  }
                                : undefined
                            }
                            onDone={() => setActiveRuleCard(null)}
                          />
                        ) : (
                          <motion.div
                            key="meter-dll"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                            className="mt-5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-faint">
                              <span>Daily cap</span>
                              <span className="num">
                                {startNum > 0 && dailyLossNum
                                  ? `${((dailyLossNum / startNum) * 100).toFixed(1).replace(/\.0$/, "")}% of ${compactUsd(startNum)}`
                                  : "Off"}
                              </span>
                            </div>
                            <HatchedMeter
                              pct={startNum > 0 && dailyLossNum ? (dailyLossNum / startNum) * 1200 : 0}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>

                    {/* 4. Max size */}
                    {(() => {
                      const parsedSize = parseInt(maxContracts, 10);
                      const numericSize = Number.isFinite(parsedSize) && parsedSize > 0 ? parsedSize : 0;
                      return (
                        <motion.div
                          variants={reduce ? undefined : gridItemVariants}
                          whileHover={reduce || activeRuleCard === "maxSize" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                          onClick={() => setActiveRuleCard("maxSize")}
                          className={cn(
                            "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                            maxContracts.trim() ? "order-1" : "order-2",
                            activeRuleCard === "maxSize"
                              ? "!border-gold/80 ring-1 ring-gold/25"
                              : "hover:border-line-strong",
                          )}
                        >
                          <div>
                            <div className="flex items-center justify-between gap-2">
                              <label htmlFor="ch-mc" className="cursor-pointer text-[12.5px] font-medium text-muted">
                                Max size
                              </label>
                              <RuleBadge
                                accepted={rulesAccepted}
                                hasPreset={Boolean(activePreset)}
                                firmLabel={activePreset?.firmName}
                                edited={overrides.has("maxContracts")}
                                onReset={() => resetField("maxContracts")}
                              />
                            </div>
                            <div className="mt-3.5 flex items-baseline gap-1.5">
                              <input
                                id="ch-mc"
                                type="text"
                                onFocus={() => setActiveRuleCard("maxSize")}
                                onClick={(e) => e.stopPropagation()}
                                value={maxContracts}
                                onChange={(e) => setMaxContracts(e.target.value)}
                                placeholder="Flex"
                                className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                              />
                            </div>
                            <p className="mt-1.5 text-[11.5px] text-faint">Contracts / lots</p>
                          </div>

                          <AnimatePresence mode="wait" initial={false}>
                            {activeRuleCard === "maxSize" ? (
                              <RuleInlineEditor
                                key="editor-maxsize"
                                ariaLabel="Max size"
                                value={numericSize}
                                min={0}
                                max={30}
                                step={1}
                                onChange={(v) => setMaxContracts(v > 0 ? String(v) : "")}
                                defaultText={
                                  activePreset
                                    ? `${activePreset.firmName} · ${activePreset.maxContracts ?? "Flex"}`
                                    : null
                                }
                                onReset={activePreset ? () => resetField("maxContracts") : undefined}
                                onDone={() => setActiveRuleCard(null)}
                              />
                            ) : (
                              <motion.div
                                key="meter-maxsize"
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                transition={{ duration: 0.16 }}
                                className="mt-5"
                              >
                                <CapsuleMeter filled={numericSize} total={10} />
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      );
                    })()}

                    {/* 5. Consistency */}
                    <motion.div
                      variants={reduce ? undefined : gridItemVariants}
                      whileHover={reduce || activeRuleCard === "consistency" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                      onClick={() => setActiveRuleCard("consistency")}
                      className={cn(
                        "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                        consistencyLimitPct ? "order-1" : "order-2",
                        activeRuleCard === "consistency"
                          ? "!border-gold/80 ring-1 ring-gold/25"
                          : "hover:border-line-strong",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="ch-cons" className="cursor-pointer text-[12.5px] font-medium text-muted">
                            Consistency
                          </label>
                          <RuleBadge
                            accepted={rulesAccepted}
                            hasPreset={Boolean(activePreset)}
                            firmLabel={activePreset?.firmName}
                            edited={overrides.has("consistencyLimitPct")}
                            onReset={() => resetField("consistencyLimitPct")}
                          />
                        </div>
                        <div className="mt-3.5 flex items-baseline gap-1">
                          <input
                            id="ch-cons"
                            type="text"
                            inputMode="decimal"
                            onFocus={() => setActiveRuleCard("consistency")}
                            onClick={(e) => e.stopPropagation()}
                            value={consistencyLimitPct}
                            onChange={(e) => setConsistencyLimitPct(num(e.target.value))}
                            placeholder="None"
                            className="num tabular-nums w-28 bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                          />
                          {consistencyLimitPct && <span className="num text-[18px] font-medium text-faint">%</span>}
                        </div>
                        <p className="mt-1.5 text-[11.5px] text-faint">
                          {consistencyLimitPct
                            ? consistencyScope === "payout"
                              ? "Payout cap"
                              : "Best-day cap"
                            : "No cap"}
                        </p>
                      </div>

                      <AnimatePresence mode="wait" initial={false}>
                        {activeRuleCard === "consistency" ? (
                          <RuleInlineEditor
                            key="editor-consistency"
                            ariaLabel="Consistency limit"
                            value={consistencyLimitPct ? Number(consistencyLimitPct) : 0}
                            min={0}
                            max={100}
                            step={5}
                            onChange={(v) => setConsistencyLimitPct(v > 0 ? String(v) : "")}
                            defaultText={
                              activePreset
                                ? `${activePreset.firmName} · ${activePreset.consistencyLimitPct != null ? `${activePreset.consistencyLimitPct}%` : "None"}`
                                : null
                            }
                            onReset={activePreset ? () => resetField("consistencyLimitPct") : undefined}
                            onDone={() => setActiveRuleCard(null)}
                          />
                        ) : (
                          <motion.div
                            key="meter-consistency"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                            className="mt-5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between text-[11px] text-faint">
                              <span>Single-day cap</span>
                              <span className="num">{consistencyLimitPct ? `${consistencyLimitPct}%` : "Off"}</span>
                            </div>
                            <SolidMeter
                              tone="gold"
                              pct={consistencyLimitPct ? Number(consistencyLimitPct) : 0}
                            />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>

                    {/* 6. Min days */}
                    <motion.div
                      variants={reduce ? undefined : gridItemVariants}
                      whileHover={reduce || activeRuleCard === "minDays" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                      onClick={() => setActiveRuleCard("minDays")}
                      className={cn(
                        "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                        minTradingDays ? "order-1" : "order-2",
                        activeRuleCard === "minDays"
                          ? "!border-gold/80 ring-1 ring-gold/25"
                          : "hover:border-line-strong",
                      )}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <label htmlFor="ch-mindays" className="cursor-pointer text-[12.5px] font-medium text-muted">
                            {accountKind === "funded" ? "Payout days" : "Min days"}
                          </label>
                          <RuleBadge
                            accepted={rulesAccepted}
                            hasPreset={Boolean(activePreset)}
                            firmLabel={activePreset?.firmName}
                            edited={overrides.has("minTradingDays")}
                            onReset={() => resetField("minTradingDays")}
                          />
                        </div>
                        <div className="mt-3.5 flex items-baseline gap-1.5">
                          <input
                            id="ch-mindays"
                            type="text"
                            inputMode="numeric"
                            onFocus={() => setActiveRuleCard("minDays")}
                            onClick={(e) => e.stopPropagation()}
                            value={minTradingDays}
                            onChange={(e) => setMinTradingDays(intOnly(e.target.value))}
                            placeholder="None"
                            className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                          />
                          {minTradingDays && <span className="text-[14px] font-medium text-faint">days</span>}
                        </div>
                        <p className="num mt-1.5 text-[11.5px] text-faint">
                          {accountKind === "funded" && minDayProfit ? `$${minDayProfit}+ day` : "Trading days"}
                        </p>
                      </div>

                      <AnimatePresence mode="wait" initial={false}>
                        {activeRuleCard === "minDays" ? (
                          <RuleInlineEditor
                            key="editor-mindays"
                            ariaLabel="Minimum trading days"
                            value={minTradingDays ? Number(minTradingDays) : 0}
                            min={0}
                            max={20}
                            step={1}
                            onChange={(v) => setMinTradingDays(v > 0 ? String(v) : "")}
                            defaultText={
                              activePreset
                                ? `${activePreset.firmName} · ${activePreset.minTradingDays != null ? `${activePreset.minTradingDays}d` : "None"}`
                                : null
                            }
                            onReset={activePreset ? () => resetField("minTradingDays") : undefined}
                            onDone={() => setActiveRuleCard(null)}
                          />
                        ) : (
                          <motion.div
                            key="meter-mindays"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            transition={{ duration: 0.16 }}
                            className="mt-5"
                          >
                            <CapsuleMeter filled={minTradingDays ? Number(minTradingDays) : 0} total={10} />
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>

                    {/* 7. Minimum payout (Funded stage rule) */}
                    {accountKind === "funded" && (
                      <motion.div
                        variants={reduce ? undefined : gridItemVariants}
                        whileHover={reduce || activeRuleCard === "minPayout" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                        onClick={() => setActiveRuleCard("minPayout")}
                        className={cn(
                          "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                          minPayoutUsd ? "order-1" : "order-2",
                          activeRuleCard === "minPayout"
                            ? "!border-gold/80 ring-1 ring-gold/25"
                            : "hover:border-line-strong",
                        )}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor="ch-minpayout" className="cursor-pointer text-[12.5px] font-medium text-muted">
                              Minimum payout
                            </label>
                            <RuleBadge
                              accepted={rulesAccepted}
                              hasPreset={Boolean(activePreset)}
                              firmLabel={activePreset?.firmName}
                              edited={false}
                            />
                          </div>
                          <div className="mt-3.5 flex items-baseline gap-1">
                            <span className="num text-[22px] font-medium text-faint">$</span>
                            <input
                              id="ch-minpayout"
                              type="text"
                              inputMode="decimal"
                              onFocus={() => setActiveRuleCard("minPayout")}
                              onClick={(e) => e.stopPropagation()}
                              value={minPayoutUsd}
                              onChange={(e) => setMinPayoutUsd(num(e.target.value))}
                              placeholder="None"
                              className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                            />
                          </div>
                          <p className="mt-1.5 text-[11.5px] text-faint">Withdrawal threshold</p>
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {activeRuleCard === "minPayout" ? (
                            <RuleInlineEditor
                              key="editor-minpayout"
                              ariaLabel="Minimum payout"
                              value={minPayoutUsd ? Number(minPayoutUsd) : 0}
                              min={0}
                              max={5000}
                              step={50}
                              onChange={(v) => setMinPayoutUsd(v > 0 ? String(v) : "")}
                              defaultText={activePreset ? `${activePreset.firmName} payout rule` : null}
                              onDone={() => setActiveRuleCard(null)}
                            />
                          ) : (
                            <motion.div
                              key="meter-minpayout"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="mt-5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px] text-faint">
                                <span>Min request</span>
                                <span className="num">{minPayoutUsd ? fullUsd(Number(minPayoutUsd)) : "Any"}</span>
                              </div>
                              <SolidMeter tone="gold" pct={minPayoutUsd ? Math.min(100, (Number(minPayoutUsd) / 1000) * 100) : 0} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )}

                    {/* 8. Inactivity limit (breach rule if firm enforces one) */}
                    {accountKind !== "personal" && (
                      <motion.div
                        variants={reduce ? undefined : gridItemVariants}
                        whileHover={reduce || activeRuleCard === "inactivity" ? undefined : { y: -1.5, transition: { duration: 0.2, ease: EASE_IOS } }}
                        onClick={() => setActiveRuleCard("inactivity")}
                        className={cn(
                          "lab-hero-surface flex cursor-pointer flex-col justify-between p-5 transition-all duration-200 sm:p-6",
                          inactivityDays ? "order-1" : "order-2",
                          activeRuleCard === "inactivity"
                            ? "!border-gold/80 ring-1 ring-gold/25"
                            : "hover:border-line-strong",
                        )}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <label htmlFor="ch-inactivity" className="cursor-pointer text-[12.5px] font-medium text-muted">
                              Inactivity rule
                            </label>
                            <RuleBadge
                              accepted={rulesAccepted}
                              hasPreset={Boolean(activePreset)}
                              firmLabel={activePreset?.firmName}
                              edited={false}
                            />
                          </div>
                          <div className="mt-3.5 flex items-baseline gap-1.5">
                            <input
                              id="ch-inactivity"
                              type="text"
                              inputMode="numeric"
                              onFocus={() => setActiveRuleCard("inactivity")}
                              onClick={(e) => e.stopPropagation()}
                              value={inactivityDays}
                              onChange={(e) => setInactivityDays(intOnly(e.target.value))}
                              placeholder="None"
                              className="num tabular-nums w-full bg-transparent text-[28px] font-semibold leading-none tracking-[-0.025em] text-ink placeholder:text-faint/55 focus:outline-none"
                            />
                            {inactivityDays && <span className="text-[14px] font-medium text-faint">days</span>}
                          </div>
                          <p className="mt-1.5 text-[11.5px] text-faint">
                            {inactivityDays ? "Breaches account if idle" : "No inactivity breach"}
                          </p>
                        </div>

                        <AnimatePresence mode="wait" initial={false}>
                          {activeRuleCard === "inactivity" ? (
                            <RuleInlineEditor
                              key="editor-inactivity"
                              ariaLabel="Inactivity days"
                              value={inactivityDays ? Number(inactivityDays) : 0}
                              min={0}
                              max={90}
                              step={1}
                              onChange={(v) => setInactivityDays(v > 0 ? String(v) : "")}
                              defaultText={
                                activePreset && resolveInactivityDays(activePreset.firmId)
                                  ? `${activePreset.firmName} · ${resolveInactivityDays(activePreset.firmId)}d`
                                  : "None"
                              }
                              onReset={
                                activePreset
                                  ? () => {
                                      const d = resolveInactivityDays(
                                        activePreset.firmId,
                                        activePreset.accountKind === "funded" ? "funded" : "evaluation",
                                      );
                                      setInactivityDays(d != null ? String(d) : "");
                                    }
                                  : undefined
                              }
                              onDone={() => setActiveRuleCard(null)}
                            />
                          ) : (
                            <motion.div
                              key="meter-inactivity"
                              initial={{ opacity: 0 }}
                              animate={{ opacity: 1 }}
                              exit={{ opacity: 0 }}
                              transition={{ duration: 0.16 }}
                              className="mt-5 space-y-1.5"
                            >
                              <div className="flex items-center justify-between text-[11px] text-faint">
                                <span>Idle breach limit</span>
                                <span className="num">{inactivityDays ? `${inactivityDays}d` : "Off"}</span>
                              </div>
                              <HatchedMeter pct={inactivityDays ? Math.min(100, (Number(inactivityDays) / 60) * 100) : 0} />
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    )}
                  </motion.div>

                  {/* Verified source footer */}
                  {presetMode === "preset" && activePreset && (
                    <div className="flex flex-wrap items-center justify-between gap-2 px-1 pt-1 text-[12px] text-faint">
                      <span>
                        {rulesAccepted
                          ? `${activePreset.firmName}'s rules, accepted`
                          : `From ${activePreset.firmName}'s rules, updated ${activePreset.verifiedAt}`}
                      </span>
                      {(selectedFirmMeta?.sources?.[0] || selectedFirmMeta?.website) && (
                        <a
                          href={selectedFirmMeta.sources?.[0] ?? selectedFirmMeta.website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-medium text-muted transition-colors hover:text-ink"
                        >
                          Source ↗
                        </a>
                      )}
                    </div>
                  )}
                </div>

                {/* RIGHT COLUMN: Fixed Summary Box (does not slide when scrolling) */}
                <aside className="lab-hero-surface p-6 lg:self-start">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {selectedFirmMeta && <FirmLogo firm={selectedFirmMeta} size="sm" />}
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold tracking-[-0.015em] text-ink">
                          {activePreset
                            ? `${activePlanInfo?.family ?? activePreset.planName} · ${activePreset.sizeLabel}`
                            : accountKind === "personal"
                              ? "Personal account"
                              : customFirmName.trim() || "Custom plan"}
                        </p>
                        <p className="truncate text-[11.5px] text-faint">
                          {activePreset
                            ? activeStageLabel.toLowerCase() === (accountKind === "funded" ? "funded" : "evaluation")
                              ? activeStageLabel
                              : `${activeStageLabel} · ${accountKind === "funded" ? "Funded" : "Evaluation"}`
                            : accountKind === "funded"
                              ? "Funded"
                              : accountKind === "personal"
                                ? "Personal"
                                : "Evaluation"}
                        </p>
                      </div>
                    </div>
                    {rulesAccepted ? (
                      <span className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-line-strong bg-raised px-2.5 text-[11px] font-medium text-ink">
                        <CheckIcon className="h-3 w-3" />
                        <span>Rules set</span>
                      </span>
                    ) : (
                      activePreset && (
                        <span
                          data-on={overrides.size > 0 ? "true" : undefined}
                          className={cn(
                            "inline-flex h-6 shrink-0 items-center rounded-full px-2.5 text-[11px] font-medium",
                            overrides.size > 0
                              ? "sf-btn pointer-events-none !h-6 !min-w-0 !px-2.5 !text-[11px]"
                              : "bg-ink/[0.045] text-faint",
                          )}
                        >
                          {overrides.size > 0 ? "Custom" : `${activePreset.firmName} defaults`}
                        </span>
                      )
                    )}
                  </div>

                  {/* Starts at */}
                  <div className="mt-5">
                    <p className="text-[11.5px] font-medium text-faint">Starts at</p>
                    <p className="num tabular-nums mt-0.5 text-[30px] font-semibold leading-none tracking-[-0.03em] text-ink">
                      {startNum > 0 ? fullUsd(startNum) : "—"}
                    </p>
                  </div>

                  {/* Visual Meter Blocks: Profit target (Solid) & Max loss (Hatched) */}
                  <div className="mt-5 space-y-4">
                    {accountKind === "evaluation" && (
                      <div className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                          <span className="text-muted">Profit target</span>
                          <span className="num font-semibold text-ink">
                            {profitTargetDelta > 0
                              ? `+${fullUsd(profitTargetDelta)}${startNum > 0 ? ` · ${((profitTargetDelta / startNum) * 100).toFixed(1).replace(/\.0$/, "")}%` : ""}`
                              : "—"}
                          </span>
                        </div>
                        <SolidMeter
                          tone="profit"
                          pct={startNum > 0 ? (profitTargetDelta / startNum) * 800 : 0}
                        />
                        <p className="num text-[11px] text-faint">
                          Passes at <span className="font-medium text-profit">{targetBalanceNum > startNum ? fullUsd(targetBalanceNum) : "—"}</span>
                        </p>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-2 text-[12.5px]">
                        <span className="text-muted">Max loss</span>
                        <span className="num font-semibold text-ink">
                          {maxLossNum > 0
                            ? `-${fullUsd(maxLossNum)}${startNum > 0 ? ` · ${((maxLossNum / startNum) * 100).toFixed(1).replace(/\.0$/, "")}%` : ""}`
                            : "—"}
                        </span>
                      </div>
                      <HatchedMeter pct={startNum > 0 ? (maxLossNum / startNum) * 800 : 0} />
                      <p className="num text-[11px] text-faint">
                        Fails at <span className="font-medium text-loss">{maxLossNum > 0 ? fullUsd(failBalance) : "—"}</span>
                      </p>
                    </div>
                  </div>

                  {/* Hairline-Separated Key / Value Rows (active rules first, None/unset rules last) */}
                  <dl className="mt-4 divide-y divide-line-soft text-[13px]">
                    {[
                      {
                        label: "Drawdown",
                        value:
                          drawdownMode === "static"
                            ? "Static"
                            : trailingBasis === "eod"
                              ? "EOD trailing"
                              : "Intraday trailing",
                        active: true,
                        gold: false,
                      },
                      {
                        label: "Daily loss",
                        value: dailyLossNum ? `${fullUsd(dailyLossNum)} · ${dailyLossMode}` : "None",
                        active: Boolean(dailyLossNum),
                        gold: false,
                      },
                      ...(accountKind === "funded"
                        ? [
                            {
                              label: "Min payout",
                              value: minPayoutUsd ? fullUsd(Number(minPayoutUsd)) : "Any",
                              active: Boolean(minPayoutUsd),
                              gold: Boolean(minPayoutUsd),
                            },
                          ]
                        : []),
                      {
                        label: "Consistency",
                        value: consistencyLimitPct ? `${consistencyLimitPct}%` : "None",
                        active: Boolean(consistencyLimitPct),
                        gold: false,
                      },
                      {
                        label: accountKind === "funded" ? "Payout days" : "Min days",
                        value: minTradingDays ? `${minTradingDays}d` : "None",
                        active: Boolean(minTradingDays),
                        gold: false,
                      },
                      ...(accountKind !== "personal"
                        ? [
                            {
                              label: "Inactivity",
                              value: inactivityDays ? `${inactivityDays}d breach` : "None",
                              active: Boolean(inactivityDays),
                              gold: false,
                            },
                          ]
                        : []),
                      {
                        label: "Max size",
                        value: maxContracts.trim() || "Flex",
                        active: Boolean(maxContracts.trim()),
                        gold: false,
                      },
                    ]
                      .sort((a, b) => Number(b.active) - Number(a.active))
                      .map((row) => (
                        <div key={row.label} className="flex items-center justify-between gap-3 py-2.5">
                          <dt className="text-faint">{row.label}</dt>
                          <dd
                            className={cn(
                              "num tabular-nums font-medium",
                              row.gold ? "text-gold" : row.active ? "text-ink" : "text-faint",
                            )}
                          >
                            {row.value}
                          </dd>
                        </div>
                      ))}
                  </dl>
                </aside>
              </div>

              {/* Bottom Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <motion.button
                  type="button"
                  whileTap={reduce ? undefined : { scale: 0.96 }}
                  onClick={handleBack}
                  className="sf-btn !h-10 !px-4 !text-[13.5px]"
                >
                  <ArrowLeftIcon className="h-3.5 w-3.5" />
                  <span>{backLabel}</span>
                </motion.button>

                <div className="flex items-center gap-3">
                  {rulesAccepted && (
                    <span className="hidden text-[12.5px] text-faint sm:inline">
                      {activePreset
                        ? `${activePreset.firmName}'s rules, accepted`
                        : "Rules accepted"}
                    </span>
                  )}

                  {rulesAccepted ? (
                    <motion.button
                      type="button"
                      whileTap={reduce ? undefined : { scale: 0.98 }}
                      onClick={() => navigateStep("details")}
                      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-gold-strong px-6 text-[14px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover"
                    >
                      <span>Continue</span>
                      <ArrowRightIcon className="h-4 w-4" />
                    </motion.button>
                  ) : (
                    <motion.button
                      type="button"
                      whileTap={reduce ? undefined : { scale: 0.98 }}
                      onClick={() => {
                        setActiveRuleCard(null);
                        setRulesAccepted(true);
                      }}
                      className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-gold-strong px-6 text-[14px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover"
                    >
                      <span>
                        {activePreset
                          ? `Accept ${activePreset.firmName}'s rules`
                          : "Accept rules"}
                      </span>
                    </motion.button>
                  )}
                </div>
              </div>
            </motion.section>
          )}

          {/* ==============================================================
              STEP 4: DETAILS (Exact Ink 39-ink-step4-details.png 2-Col Split)
              ============================================================== */}
          {step === "details" && (
            <motion.section
              key="step-details"
              custom={direction}
              variants={reduce ? undefined : stepTransitionVariants}
              initial={reduce ? { opacity: 0 } : "enter"}
              animate={reduce ? { opacity: 1 } : "center"}
              exit={reduce ? { opacity: 0 } : "exit"}
              aria-label="Account details"
              className="space-y-6"
            >
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_380px]">
                {/* LEFT COLUMN: Unified Hairline-Row Details Card */}
                <div className="lab-hero-surface divide-y divide-line-soft overflow-hidden">
                  {/* 1. Name */}
                  <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start sm:gap-5 sm:px-6">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <label htmlFor="ch-name" className="text-[13.5px] font-medium text-ink">
                          Name
                        </label>
                        {name.trim().length > 0 && (
                          <span
                            className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-ink text-canvas"
                            aria-label="Completed"
                          >
                            <CheckIcon className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[12px] text-faint">Shown across edgebook</p>
                    </div>
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-2 rounded-full bg-ink/[0.05] px-4 py-2.5 transition-colors hover:bg-ink/[0.07] focus-within:bg-raised focus-within:ring-2 focus-within:ring-gold/30">
                        <input
                          id="ch-name"
                          maxLength={80}
                          placeholder="Topstep 50K #1"
                          value={name}
                          onChange={(e) => {
                            setNameTouched(true);
                            setName(e.target.value);
                          }}
                          className="min-w-0 flex-1 bg-transparent text-[14px] font-medium text-ink placeholder:text-faint focus:outline-none"
                        />
                        <span className="num shrink-0 text-[11.5px] text-faint">
                          {name.length}/80
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {nameSuggestions.map((chip) => {
                          const active = name === chip;
                          return (
                            <motion.button
                              key={chip}
                              type="button"
                              whileTap={reduce ? undefined : { scale: 0.96 }}
                              onClick={() => {
                                setNameTouched(true);
                                setName(chip);
                              }}
                              className={cn(
                                "inline-flex h-7 items-center rounded-full border px-3 text-[11.5px] font-medium transition-colors",
                                active
                                  ? "border-gold-strong bg-gold-strong text-on-gold"
                                  : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
                              )}
                            >
                              {chip}
                            </motion.button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* 2. Account number */}
                  <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start sm:gap-5 sm:px-6">
                    <div>
                      <label htmlFor="ch-num" className="text-[13.5px] font-medium text-ink">
                        Account number
                      </label>
                      <p className="mt-0.5 text-[12px] text-faint">
                        {selectedFirmMeta ? `From ${selectedFirmMeta.name} · optional` : "Optional"}
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      <input
                        id="ch-num"
                        placeholder="As your firm shows it"
                        value={accountNumber}
                        onChange={(e) => setAccountNumber(e.target.value)}
                        className="num w-full rounded-full bg-ink/[0.05] px-4 py-2.5 text-[14px] text-ink placeholder:text-faint transition-colors hover:bg-ink/[0.07] focus:bg-raised focus:outline-none focus:ring-2 focus:ring-gold/30"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const clip = await navigator.clipboard.readText();
                              if (clip) setAccountNumber(clip.trim().slice(0, 40));
                            } catch {
                              /* clipboard unavailable */
                            }
                          }}
                          className="inline-flex h-7 items-center rounded-full border border-line bg-raised px-3 text-[11.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
                        >
                          Paste
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountNumber("")}
                          className="inline-flex h-7 items-center rounded-full border border-line bg-raised px-3 text-[11.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
                        >
                          Add later
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* 3. Balance */}
                  <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start sm:gap-5 sm:px-6">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <p className="text-[13.5px] font-medium text-ink">Balance</p>
                        {(!alreadyTrading
                          ? startNum > 0
                          : currentBalanceInput.trim().length > 0 &&
                            Number.isFinite(Number(currentBalanceInput)) &&
                            Number(currentBalanceInput) > 0) && (
                          <span
                            className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-ink text-canvas"
                            aria-label="Completed"
                          >
                            <CheckIcon className="h-2.5 w-2.5" />
                          </span>
                        )}
                      </div>
                      <p className="mt-0.5 text-[12px] text-faint">Where it stands today</p>
                    </div>
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setAlreadyTrading(false)}
                          className={cn(
                            "num inline-flex h-8 items-center rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
                            !alreadyTrading
                              ? "border-gold-strong bg-gold-strong text-on-gold"
                              : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
                          )}
                        >
                          New · {startNum > 0 ? fullUsd(startNum) : "$50,000"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAlreadyTrading(true)}
                          className={cn(
                            "inline-flex h-8 items-center rounded-full border px-3.5 text-[12.5px] font-medium transition-colors",
                            alreadyTrading
                              ? "border-gold-strong bg-gold-strong text-on-gold"
                              : "border-line bg-raised text-muted hover:border-line-strong hover:text-ink",
                          )}
                        >
                          Already trading
                        </button>
                      </div>

                      <AnimatePresence initial={false}>
                        {alreadyTrading && (
                          <motion.div
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: reduce ? 0 : 0.22, ease: EASE_IOS }}
                            className="overflow-hidden"
                          >
                            <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-3">
                              <Field label="Current balance" htmlFor="ch-curbal">
                                <TextInput
                                  id="ch-curbal"
                                  inputMode="decimal"
                                  className="tabular"
                                  placeholder={String(startNum || 50000)}
                                  value={currentBalanceInput}
                                  onChange={(e) => setCurrentBalanceInput(num(e.target.value))}
                                />
                              </Field>
                              <Field label="Max-loss floor" htmlFor="ch-initfloor">
                                <TextInput
                                  id="ch-initfloor"
                                  inputMode="decimal"
                                  className="tabular"
                                  placeholder={String(failBalance || 48000)}
                                  value={initialFloor}
                                  onChange={(e) => setInitialFloor(num(e.target.value))}
                                />
                              </Field>
                              <Field label="Days traded" htmlFor="ch-daystraded">
                                <TextInput
                                  id="ch-daystraded"
                                  inputMode="numeric"
                                  className="tabular"
                                  placeholder="0"
                                  value={daysTradedSoFar}
                                  onChange={(e) => setDaysTradedSoFar(intOnly(e.target.value))}
                                />
                              </Field>
                            </div>
                            {derivedPriorPnl != null && (
                              <p className="num mt-2 text-[12px] text-faint">
                                Prior P&amp;L:{" "}
                                <span
                                  className={cn(
                                    "font-semibold",
                                    derivedPriorPnl > 0
                                      ? "text-profit"
                                      : derivedPriorPnl < 0
                                        ? "text-loss"
                                        : "text-ink",
                                  )}
                                >
                                  {derivedPriorPnl >= 0 ? "+" : ""}
                                  {fullUsd(derivedPriorPnl)}
                                </span>
                              </p>
                            )}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  </div>

                  {/* 4. How many */}
                  {!editing && (
                    <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center sm:gap-5 sm:px-6">
                      <div>
                        <p className="text-[13.5px] font-medium text-ink">How many</p>
                        <p className="mt-0.5 text-[12px] text-faint">
                          {accountCount > 1 ? `Creates #1–#${accountCount}` : "Same rules, one each"}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="inline-flex h-9 items-center gap-1 rounded-full border border-line bg-raised px-1.5">
                          <button
                            type="button"
                            aria-label="Decrease account count"
                            onClick={() => setAccountCount((c) => Math.max(1, c - 1))}
                            className="grid h-6 w-6 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink"
                          >
                            −
                          </button>
                          <span className="num min-w-[24px] text-center text-[13.5px] font-semibold text-ink">
                            {accountCount}
                          </span>
                          <button
                            type="button"
                            aria-label="Increase account count"
                            onClick={() => setAccountCount((c) => Math.min(20, c + 1))}
                            className="grid h-6 w-6 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.08] hover:text-ink"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* 5. Fee you paid */}
                  {!editing && accountKind !== "personal" && (
                    <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-center sm:gap-5 sm:px-6">
                      <div>
                        <label htmlFor="ch-fee" className="text-[13.5px] font-medium text-ink">
                          Fee you paid
                        </label>
                        <p className="mt-0.5 text-[12px] text-faint">Eval fee · optional</p>
                      </div>
                      <div className="flex items-center gap-2 rounded-full bg-ink/[0.05] px-4 py-2.5 transition-colors hover:bg-ink/[0.07] focus-within:bg-raised focus-within:ring-2 focus-within:ring-gold/30">
                        <span className="num text-[14px] text-faint">$</span>
                        <input
                          id="ch-fee"
                          type="text"
                          inputMode="decimal"
                          placeholder="0.00"
                          value={initialFeePaid}
                          onChange={(e) => {
                            const v = num(e.target.value);
                            setInitialFeePaid(v);
                            setLogInitialFee(Number(v) > 0);
                          }}
                          className="num w-full bg-transparent text-[14px] font-medium text-ink placeholder:text-faint focus:outline-none"
                        />
                      </div>
                    </div>
                  )}

                  {/* 6. Trades come in */}
                  <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:items-start sm:gap-5 sm:px-6">
                    <div>
                      <p className="text-[13.5px] font-medium text-ink">Trades come in</p>
                      <p className="mt-0.5 text-[12px] text-faint">You can change this later</p>
                    </div>
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {(
                        [
                          { id: "import", title: "Import a file", desc: "A CSV from your platform" },
                          { id: "manual", title: "Log by hand", desc: "In the Journal" },
                        ] as const
                      ).map((opt) => {
                        const active = tradeSource === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setTradeSource(opt.id)}
                            className={cn(
                              "flex items-center justify-between gap-3 rounded-[20px] border px-4 py-3 text-left transition-colors",
                              active
                                ? "border-gold/55 bg-gold/[0.08]"
                                : "border-line-soft bg-ink/[0.03] hover:border-line-strong hover:bg-ink/[0.05]",
                            )}
                          >
                            <div>
                              <p className="text-[13px] font-semibold text-ink">{opt.title}</p>
                              <p className="text-[11.5px] text-faint">{opt.desc}</p>
                            </div>
                            <span
                              className={cn(
                                "grid h-4 w-4 shrink-0 place-items-center rounded-full border transition-colors",
                                active ? "border-gold-strong bg-gold-strong" : "border-line-strong",
                              )}
                            >
                              {active && <span className="h-1.5 w-1.5 rounded-full bg-on-gold" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* 7. More options */}
                  <div>
                    <button
                      type="button"
                      onClick={() => setMoreDetailsOpen((v) => !v)}
                      aria-expanded={moreDetailsOpen}
                      className="flex w-full items-center justify-between px-5 py-3.5 text-left text-[13px] font-medium text-muted transition-colors hover:text-ink sm:px-6"
                    >
                      <span>More options</span>
                      <ChevronDownIcon
                        className={cn(
                          "h-4 w-4 text-faint transition-transform duration-200",
                          moreDetailsOpen && "rotate-180",
                        )}
                      />
                    </button>

                    <AnimatePresence initial={false}>
                      {moreDetailsOpen && (
                        <motion.div
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: reduce ? 0 : 0.22, ease: EASE_IOS }}
                          className="overflow-hidden border-t border-line-soft"
                        >
                          <div className="space-y-4 p-5 sm:px-6">
                            {editing && (
                              <div className="space-y-1.5">
                                <p className="text-[12.5px] font-medium text-muted">Status</p>
                                <Segmented
                                  role="radiogroup"
                                  label="Account status"
                                  layoutId="ch-status"
                                  size="sm"
                                  className="w-full"
                                  value={accountStatus}
                                  onChange={setAccountStatus}
                                  options={[
                                    { id: "active", label: "Active" },
                                    { id: "passed", label: "Passed" },
                                    { id: "failed", label: "Failed" },
                                    { id: "archived", label: "Archived" },
                                  ]}
                                />
                              </div>
                            )}

                            {accountKind !== "personal" && (
                              <div className="grid grid-cols-2 gap-3">
                                <Field label="Billing day" hint="1–31" htmlFor="ch-billday">
                                  <TextInput
                                    id="ch-billday"
                                    inputMode="numeric"
                                    className="tabular"
                                    placeholder="15"
                                    value={billingDayOfMonth}
                                    onChange={(e) => setBillingDayOfMonth(intOnly(e.target.value))}
                                  />
                                </Field>
                                <Field label="Monthly fee" htmlFor="ch-billamt">
                                  <TextInput
                                    id="ch-billamt"
                                    inputMode="decimal"
                                    className="tabular"
                                    placeholder="49"
                                    value={billingAmount}
                                    onChange={(e) => setBillingAmount(num(e.target.value))}
                                  />
                                </Field>
                                <Field label="Start date" htmlFor="ch-startdate">
                                  <TextInput
                                    id="ch-startdate"
                                    type="date"
                                    value={startDate}
                                    onChange={(e) => setStartDate(e.target.value)}
                                  />
                                </Field>
                                <Field label="End date" htmlFor="ch-enddate">
                                  <TextInput
                                    id="ch-enddate"
                                    type="date"
                                    value={endDate}
                                    onChange={(e) => setEndDate(e.target.value)}
                                  />
                                </Field>
                              </div>
                            )}

                            <Field label="Instruments" htmlFor="ch-instruments">
                              <TextInput
                                id="ch-instruments"
                                placeholder="MNQ, NQ, ES"
                                value={instruments}
                                onChange={(e) => setInstruments(e.target.value)}
                              />
                            </Field>

                            <Field label="Notes" htmlFor="ch-notes">
                              <TextArea
                                id="ch-notes"
                                className="min-h-16"
                                placeholder="Optional notes"
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                              />
                            </Field>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* RIGHT COLUMN: Sticky Live Account Preview (matching Ink 39-ink-step4-details.png) */}
                <aside className="lab-hero-surface p-6 lg:self-start">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      {selectedFirmMeta && <FirmLogo firm={selectedFirmMeta} size="md" />}
                      <div className="min-w-0">
                        <p className="truncate text-[14.5px] font-semibold text-ink">
                          {name.trim() || "New account"}
                        </p>
                        <p className="num truncate text-[12px] text-faint">
                          {activePreset
                            ? `${activePreset.planName} · ${activePreset.sizeLabel}`
                            : accountKind === "personal"
                              ? "Personal"
                              : "Custom"}
                        </p>
                      </div>
                    </div>
                    <StatusPill tone={accountKind === "funded" ? "profit" : "neutral"}>
                      {accountKind === "funded" ? "Funded" : accountKind === "personal" ? "Personal" : "Eval"}
                    </StatusPill>
                  </div>

                  <div className="mt-5">
                    <p className="text-[11.5px] text-faint">Balance</p>
                    <p className="num tabular-nums mt-0.5 text-[32px] font-semibold leading-none tracking-[-0.03em] text-ink">
                      {alreadyTrading && currentBalanceInput
                        ? fullUsd(Number(currentBalanceInput))
                        : startNum > 0
                          ? fullUsd(startNum)
                          : "$50,000"}
                    </p>
                    <p className="mt-1 text-[11.5px] text-faint">
                      {alreadyTrading && daysTradedSoFar
                        ? `${daysTradedSoFar} days traded`
                        : "Day 1 · nothing traded yet"}
                    </p>
                  </div>

                  <div className="mt-5 space-y-4">
                    {accountKind === "evaluation" && profitTargetDelta > 0 && (() => {
                      const progressPct =
                        alreadyTrading && derivedPriorPnl != null && derivedPriorPnl > 0
                          ? Math.min(100, Math.max(0, (derivedPriorPnl / profitTargetDelta) * 100))
                          : 0;
                      const remaining = Math.max(
                        0,
                        profitTargetDelta - (alreadyTrading && derivedPriorPnl != null ? derivedPriorPnl : 0),
                      );
                      return (
                        <div>
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="text-muted">To target</span>
                            <span className="num font-medium text-ink">
                              {fullUsd(remaining)} left
                            </span>
                          </div>
                          <div className="relative mt-2 flex h-2.5 items-center rounded-full bg-ink/[0.08]">
                            {progressPct > 0 && (
                              <div
                                className="h-full rounded-full bg-profit/80"
                                style={{ width: `${progressPct}%` }}
                              />
                            )}
                            <span
                              className="absolute h-3.5 w-3.5 rounded-full bg-ink ring-2 ring-surface shadow-xs"
                              style={{ left: `clamp(0px, calc(${progressPct}% - 7px), calc(100% - 14px))` }}
                              aria-hidden
                            />
                          </div>
                        </div>
                      );
                    })()}

                    {maxLossNum > 0 && (
                      <div>
                        <div className="flex items-center justify-between text-[12px]">
                          <span className="text-muted">Room to max loss</span>
                          <span className="num font-medium text-ink">{fullUsd(maxLossNum)}</span>
                        </div>
                        <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink/[0.08]">
                          <div className="h-full w-full rounded-full bg-gold-strong/85" />
                        </div>
                        <p className="num mt-1 text-[11px] text-faint">
                          Fails at {fullUsd(failBalance)}
                        </p>
                      </div>
                    )}
                  </div>

                  <dl className="mt-5 divide-y divide-line-soft border-t border-line-soft text-[12.5px]">
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-faint">Account</dt>
                      <dd className="num font-medium text-ink">{accountNumber.trim() || "—"}</dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-faint">Trades</dt>
                      <dd className="font-medium text-ink">
                        {tradeSource === "import" ? "Import CSV" : "Log by hand"}
                      </dd>
                    </div>
                    <div className="flex items-center justify-between py-2.5">
                      <dt className="text-faint">Rules</dt>
                      <dd className="font-medium text-ink">
                        {overrides.size > 0
                          ? "Custom"
                          : activePreset
                            ? `${activePreset.firmName} defaults`
                            : "Custom"}
                      </dd>
                    </div>
                  </dl>

                  {(() => {
                    const checks = [
                      name.trim().length > 0,
                      !alreadyTrading || currentBalanceInput.trim().length > 0,
                      accountNumber.trim().length > 0,
                      Number(initialFeePaid) > 0,
                    ];
                    const filled = checks.filter(Boolean).length;
                    return (
                      <div className="mt-4 flex items-center justify-between border-t border-line-soft pt-3.5 text-[12px]">
                        <span className="num text-faint">{filled} of 4 filled</span>
                        <span className="flex items-center gap-1.5" aria-hidden>
                          {checks.map((ok, i) => (
                            <span
                              key={i}
                              className={cn(
                                "h-1.5 w-1.5 rounded-full transition-colors",
                                ok ? "bg-gold-strong" : "bg-ink/[0.14]",
                              )}
                            />
                          ))}
                        </span>
                      </div>
                    );
                  })()}
                </aside>
              </div>

              {/* Bottom Action Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                <motion.button
                  type="button"
                  whileTap={reduce ? undefined : { scale: 0.96 }}
                  onClick={() => navigateStep("rules")}
                  className="sf-btn !h-10 !px-4 !text-[13.5px]"
                >
                  <ArrowLeftIcon className="h-3.5 w-3.5" />
                  <span>Rules</span>
                </motion.button>

                <div className="flex items-center gap-3">
                  <span className="hidden text-[12.5px] text-faint sm:inline">
                    {name.trim() || "Account"} · {alreadyTrading ? "active" : `new ${startNum > 0 ? compactUsd(startNum) : ""}`}
                  </span>
                  <motion.button
                    type="submit"
                    disabled={busy}
                    whileTap={reduce ? undefined : { scale: 0.98 }}
                    className="inline-flex h-11 items-center justify-center gap-1.5 rounded-full bg-gold-strong px-6 text-[14px] font-semibold text-on-gold transition-colors hover:bg-gold-strong-hover disabled:opacity-55"
                  >
                    <span>{busy ? "Saving…" : submitLabel}</span>
                  </motion.button>
                </div>
              </div>
            </motion.section>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {error && (
            <motion.p
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="mx-auto mt-5 max-w-2xl rounded-[18px] border border-loss/25 bg-loss/[0.06] px-4 py-3 text-[13px] text-loss"
            >
              {error}
            </motion.p>
          )}
        </AnimatePresence>
      </form>
    </div>
  );
}
