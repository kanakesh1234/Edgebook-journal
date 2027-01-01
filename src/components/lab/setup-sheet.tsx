"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useBacktest } from "@/lib/backtesting/store";
import { formatSignedMoney, todayKey } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { uid, cn } from "@/lib/utils";
import type {
  PlaybookExample,
  PlaybookExampleKind,
  PlaybookMissedTrade,
  PlaybookRule,
  PlaybookRuleCategory,
} from "@/lib/types";
import { MAX_PLAYBOOK_EXAMPLES_PER_KIND } from "@/lib/types";
import {
  computeMissedImpact,
  computeReplayVsLive,
  computeRuleAdherence,
  type RuleAdherence,
} from "@/lib/setup-stats";
import { processImageFile, primeImageUrl, ImageError } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import { useImageUrls } from "@/lib/hooks";
import { Button } from "@/components/ui/button";
import { TextArea, TextInput } from "@/components/ui/input";
import { Lightbox } from "@/components/ui/lightbox";
import { toast } from "@/components/ui/toast";
import { PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { pnlClass } from "@/components/ui/misc";
import { EdgeScoreCard } from "@/components/analytics/edge-score-card";
import {
  Chip,
  EASE,
  KebabMenu,
  SectionLabel,
  Segmented,
  Sheet,
  StatusPill,
  btn,
  btnText,
  plural,
  useRetained,
} from "./lab-ui";
import {
  SETUP_STAGE_META,
  fmtPct0,
  fmtProfitFactor,
  signedPct,
  type SetupInfo,
} from "./lab-model";

const TRADES_PREVIEW = 8;
const MAX_PER_KIND = MAX_PLAYBOOK_EXAMPLES_PER_KIND;
const SPRING_IOS = { type: "spring", stiffness: 460, damping: 36 } as const;

type SetupSubTab = "overview" | "rules" | "examples" | "trades";

const OverviewGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <rect x="3.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="3.5" width="7" height="7" rx="2" />
    <rect x="3.5" y="13.5" width="7" height="7" rx="2" />
    <rect x="13.5" y="13.5" width="7" height="7" rx="2" />
  </svg>
);

const RulesGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M9 6h11" />
    <path d="M9 12h11" />
    <path d="M9 18h11" />
    <path d="m3.5 6 1.5 1.5L7.5 4.5" />
    <path d="m3.5 12 1.5 1.5L7.5 10.5" />
    <circle cx="5" cy="18" r="1.2" fill="currentColor" stroke="none" />
  </svg>
);

const GalleryGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <rect x="3" y="4.5" width="18" height="15" rx="3.5" />
    <circle cx="8.5" cy="9.5" r="1.5" />
    <path d="m21 15-4.5-4.5a1.5 1.5 0 0 0-2.1 0L7 18" />
  </svg>
);

const TradesGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M3 17 9 11l4 4 8-8" />
    <path d="M16 7h5v5" />
  </svg>
);

const PlayGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
    <path d="M7.5 5.6v12.8a1 1 0 0 0 1.52.85l10.2-6.4a1 1 0 0 0 0-1.7L9.02 4.75A1 1 0 0 0 7.5 5.6Z" />
  </svg>
);

const TargetGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
  </svg>
);

const ShieldGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M12 3 5 6v6c0 4.5 3 8 7 9.5 4-1.5 7-5 7-9.5V6l-7-3Z" />
    <path d="m9.5 12.2 1.8 1.8 3.5-3.8" />
  </svg>
);

const FlagGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M5 21V4" />
    <path d="M5 4h11l-2 4 2 4H5" />
  </svg>
);

const SparkleGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 16 16" fill="currentColor" className={className} aria-hidden>
    <path d="M8 1.2 9.7 6.3 14.8 8 9.7 9.7 8 14.8 6.3 9.7 1.2 8 6.3 6.3 8 1.2Z" />
  </svg>
);

const TrapGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <path d="M12 3.5 2.8 19.5h18.4L12 3.5Z" />
    <path d="M12 9.5v4.5" />
    <circle cx="12" cy="16.8" r=".8" fill="currentColor" stroke="none" />
  </svg>
);

const ClockMissGlyph = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7.5v4.8l3 1.8" />
  </svg>
);

const SUB_TABS: {
  id: SetupSubTab;
  label: string;
  inactiveIconTone: string;
  Icon: ({ className }: { className?: string }) => ReactNode;
}[] = [
  { id: "overview", label: "Overview", inactiveIconTone: "text-gold-deep/80 dark:text-gold/80", Icon: OverviewGlyph },
  { id: "rules", label: "Rules", inactiveIconTone: "text-profit/80", Icon: RulesGlyph },
  { id: "examples", label: "Examples & Missed", inactiveIconTone: "text-gold-deep/80 dark:text-gold/80", Icon: GalleryGlyph },
  { id: "trades", label: "Trades", inactiveIconTone: "text-sky-500/80 dark:text-sky-400/80", Icon: TradesGlyph },
];

const RULE_SECTIONS: {
  id: PlaybookRuleCategory;
  label: string;
  tileClass: string;
  Icon: ({ className }: { className?: string }) => ReactNode;
}[] = [
  {
    id: "entry",
    label: "Entry",
    tileClass: "border-gold/30 bg-gold/[0.12] text-gold-deep dark:text-gold",
    Icon: TargetGlyph,
  },
  {
    id: "management",
    label: "Management",
    tileClass: "border-sky-400/30 bg-sky-400/[0.12] text-sky-400 in-[[data-theme='light']]:border-sky-500/30 in-[[data-theme='light']]:bg-sky-500/[0.1] in-[[data-theme='light']]:text-sky-600",
    Icon: ShieldGlyph,
  },
  {
    id: "exit",
    label: "Exit",
    tileClass: "border-profit/30 bg-profit/[0.12] text-profit",
    Icon: FlagGlyph,
  },
];

/**
 * Setup detail sheet — calm, Apple-style segmented view across Overview,
 * Rules & Adherence, Examples & Missed, and Trades.
 */
export function SetupSheet({
  info,
  open,
  locked,
  onClose,
  onEdit,
  onDelete,
}: {
  info: SetupInfo | null;
  open: boolean;
  locked: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const shown = useRetained(info);
  return (
    <Sheet
      open={open && !!info}
      onClose={onClose}
      locked={locked}
      label={shown ? `Setup: ${shown.setup.name}` : "Setup"}
      actions={
        shown && (
          <>
            <button type="button" className={btnText} onClick={onEdit}>
              <PencilIcon className="h-3.5 w-3.5" />
              Edit
            </button>
            <KebabMenu
              label="More actions"
              items={[
                {
                  label: "Delete setup",
                  danger: true,
                  icon: <TrashIcon />,
                  onClick: onDelete,
                },
              ]}
            />
          </>
        )
      }
    >
      {shown && <SetupBody info={shown} onEdit={onEdit} />}
    </Sheet>
  );
}

/**
 * Shared setup body used by both Lab's SetupSheet and Journal's SetupDetail
 * so rule, missed-trade, and chart-example edits never drift.
 */
export function SetupBody({
  info,
  onEdit,
}: {
  info: SetupInfo;
  onEdit?: () => void;
}) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const sessions = useBacktest((s) => s.sessions);
  const { setup, stage, rules, trades, stats } = info;
  const stageMeta = SETUP_STAGE_META[stage];

  const [subTab, setSubTab] = useState<SetupSubTab>("overview");
  const [addingRule, setAddingRule] = useState(false);
  const [addingMissed, setAddingMissed] = useState(false);
  const [pickingTradeImg, setPickingTradeImg] = useState(false);
  const [uploadKind, setUploadKind] = useState<PlaybookExampleKind>("a_plus");
  const [exampleFilter, setExampleFilter] = useState<"all" | PlaybookExampleKind>("all");
  const [draggingChart, setDraggingChart] = useState(false);
  const [uploadingKind, setUploadingKind] = useState<PlaybookExampleKind | null>(null);
  const [zoomedUrl, setZoomedUrl] = useState<string | null>(null);
  const [tradesMode, setTradesMode] = useState<"executed" | "missed">("executed");
  const [allTrades, setAllTrades] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingKindRef = useRef<PlaybookExampleKind>("a_plus");
  const pasteKey =
    typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || "")
      ? "⌘V"
      : "Ctrl+V";

  const ruleAdherence = useMemo(() => computeRuleAdherence(setup, trades), [setup, trades]);
  const adherenceById = useMemo(
    () => new Map<string, RuleAdherence>(ruleAdherence.map((r) => [r.ruleId, r])),
    [ruleAdherence],
  );
  const replaySummary = useMemo(
    () => computeReplayVsLive(setup, trades, sessions),
    [setup, trades, sessions],
  );
  const missedImpact = useMemo(() => computeMissedImpact(setup), [setup]);

  const examples = setup.examples ?? [];
  const missedTrades = setup.missedTrades ?? [];

  const tradesWithImages = useMemo(
    () =>
      [...trades]
        .filter((t) => Array.isArray(t.images) && t.images.length > 0)
        .sort((a, b) => b.pnl - a.pnl || b.date.localeCompare(a.date)),
    [trades],
  );

  const allImageIds = useMemo(() => {
    const ids = new Set<string>(examples.map((ex) => ex.imageId));
    if (pickingTradeImg) {
      for (const t of tradesWithImages) {
        for (const im of t.images ?? []) ids.add(im.id);
      }
    }
    return [...ids];
  }, [examples, pickingTradeImg, tradesWithImages]);

  const imageUrls = useImageUrls(allImageIds);

  const persistSetup = (patch: Partial<typeof setup>, errMsg = "Could not save changes") => {
    useApp
      .getState()
      .saveSetup({ ...setup, ...patch })
      .catch(() => toast.error(errMsg));
  };

  const persistRules = (next: PlaybookRule[]) => {
    const clean = next.filter((r) => r.text.trim());
    persistSetup(
      { rules: clean, entryConditions: clean.map((r) => r.text).join("\n") || undefined },
      "Could not save the rule",
    );
  };

  const countForKind = (kind: PlaybookExampleKind) =>
    examples.filter((ex) => ex.kind === kind).length;

  const persistExamples = (next: PlaybookExample[]) => {
    persistSetup({ examples: next }, "Could not update chart examples");
  };

  const persistMissed = (next: PlaybookMissedTrade[]) => {
    persistSetup({ missedTrades: next }, "Could not update missed trade log");
  };

  const uploadExampleFiles = async (files: File[], kind: PlaybookExampleKind) => {
    const remaining = Math.max(0, MAX_PER_KIND - countForKind(kind));
    if (remaining === 0) {
      toast.info(`Maximum ${MAX_PER_KIND} ${kind === "a_plus" ? "A+" : kind === "trap" ? "Trap" : "Missed"} images per setup`);
      return;
    }
    const imageFiles = files.filter((f) => f.type.startsWith("image/")).slice(0, remaining);
    if (imageFiles.length === 0) return;

    setUploadingKind(kind);
    try {
      const batch: PlaybookExample[] = [];
      for (const file of imageFiles) {
        const processed = await processImageFile(file);
        primeImageUrl(processed.meta.id, processed.blob);
        await dataStore.putImage(processed.meta.id, processed.blob);
        batch.push({ imageId: processed.meta.id, kind, createdAt: Date.now() });
      }
      if (batch.length > 0) {
        persistExamples([...examples, ...batch]);
        haptic.success();
        const label = kind === "a_plus" ? "A+ blueprint" : kind === "trap" ? "Trap chart" : "Missed chart";
        toast.success(batch.length === 1 ? `${label} added` : `${batch.length} ${label}s added`);
      }
    } catch (err) {
      toast.error(err instanceof ImageError ? err.message : "Could not upload chart screenshot");
    } finally {
      setUploadingKind(null);
    }
  };

  const triggerUpload = (kind: PlaybookExampleKind) => {
    if (countForKind(kind) >= MAX_PER_KIND) {
      toast.info(`Maximum ${MAX_PER_KIND} ${kind === "a_plus" ? "A+" : kind === "trap" ? "Trap" : "Missed"} images per setup`);
      return;
    }
    pendingKindRef.current = kind;
    fileInputRef.current?.click();
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length === 0) return;
    await uploadExampleFiles(files, pendingKindRef.current);
  };

  // Support ⌘V / Ctrl+V chart paste directly when on the Examples & Missed rail
  useEffect(() => {
    if (subTab !== "examples") return;
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const pasted: File[] = [];
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) pasted.push(f);
        }
      }
      if (pasted.length > 0) {
        e.preventDefault();
        void uploadExampleFiles(pasted, uploadKind);
      }
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  const pinTradeScreenshot = (
    imageId: string,
    tradeId: string,
    kind: PlaybookExampleKind,
    caption?: string,
  ) => {
    if (examples.some((ex) => ex.imageId === imageId)) {
      toast.info("Already pinned to this setup");
      return;
    }
    if (countForKind(kind) >= MAX_PER_KIND) {
      toast.info(`Maximum ${MAX_PER_KIND} ${kind === "a_plus" ? "A+" : kind === "trap" ? "Trap" : "Missed"} images per setup`);
      return;
    }
    persistExamples([
      ...examples,
      { imageId, kind, caption, sourceTradeId: tradeId, createdAt: Date.now() },
    ]);
    setPickingTradeImg(false);
    toast.success("Pinned to playbook");
  };

  const sortedTrades = useMemo(
    () => [...trades].sort((a, b) => b.date.localeCompare(a.date)),
    [trades],
  );
  const visibleTrades = allTrades ? sortedTrades : sortedTrades.slice(0, TRADES_PREVIEW);
  const sortedMissed = useMemo(
    () => [...missedTrades].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [missedTrades],
  );

  const hasDetails = !!(
    setup.invalidation ||
    setup.exitRules ||
    setup.minRR != null ||
    setup.instruments?.length ||
    setup.sessions?.length ||
    setup.notes ||
    setup.purpose
  );

  const sweetSpotChips = useMemo(() => {
    const out: { label: string; value: string }[] = [];
    if (stats.sweetSpots.bestSession) {
      out.push({ label: "Best session", value: stats.sweetSpots.bestSession });
    }
    if (stats.sweetSpots.bestInstrument) {
      out.push({ label: "Best symbol", value: stats.sweetSpots.bestInstrument });
    }
    if (stats.sweetSpots.bestWeekday) {
      out.push({ label: "Strongest day", value: stats.sweetSpots.bestWeekday });
    }
    return out;
  }, [stats.sweetSpots]);

  const groupedRules = useMemo(() => {
    const groups: Record<PlaybookRuleCategory, PlaybookRule[]> = {
      entry: [],
      management: [],
      exit: [],
    };
    for (const r of rules) {
      const cat: PlaybookRuleCategory = r.category ?? "entry";
      groups[cat].push(r);
    }
    return groups;
  }, [rules]);

  return (
    <div className="space-y-6 px-5 pb-8 pt-2 sm:px-7">
      {/* Header */}
      <header>
        <div className="flex flex-wrap items-center gap-2">
          {setup.color && (
            <span
              aria-hidden
              className="h-3 w-3 shrink-0 rounded-full"
              style={{ backgroundColor: setup.color }}
            />
          )}
          <h2 className="font-display text-[25px] font-semibold leading-tight tracking-[-0.025em] text-ink">
            {setup.name}
          </h2>
          <StatusPill tone={stageMeta.tone}>{stageMeta.label}</StatusPill>
          {setup.version > 1 && (
            <span className="inline-flex h-[22px] items-center rounded-full border border-line bg-ink/[0.03] px-2 font-mono text-[11px] font-medium text-faint">
              v{setup.version}
            </span>
          )}
        </div>
        <p className="mt-1 text-[13.5px] text-muted">
          {plural(rules.length, "rule")} · {plural(trades.length, "trade")}
          {missedImpact.count > 0 ? ` · ${missedImpact.count} missed` : ""}
        </p>
        {setup.strategy && (
          <p className="mt-2.5 text-[14.5px] leading-relaxed text-muted">{setup.strategy}</p>
        )}
      </header>

      {/* Apple Liquid Glass Top Rail with Gold Pill Thumb & Bespoke Symbols */}
      <nav
        aria-label="Setup sections"
        role="tablist"
        className="ap-glass no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-full border border-line/85 bg-ink/[0.04] p-1 shadow-[inset_0_1px_0_rgb(255_255_255/0.06)] dark:border-white/[0.09] dark:bg-white/[0.04]"
      >
        {SUB_TABS.map(({ id, label, inactiveIconTone, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                if (!active) haptic.selection();
                setSubTab(id);
              }}
              className={cn(
                "relative isolate flex h-8.5 shrink-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] tracking-[-0.01em] transition-colors duration-200",
                active ? "font-semibold text-on-gold" : "font-medium text-muted hover:text-ink",
              )}
            >
              {active && (
                <motion.span
                  layoutId={`setup-subtab-${setup.id}`}
                  transition={reduce ? { duration: 0 } : SPRING_IOS}
                  className="ap-thumb rounded-full"
                />
              )}
              <Icon
                className={cn(
                  "h-3.5 w-3.5 shrink-0 transition-colors",
                  active ? "text-on-gold" : inactiveIconTone,
                )}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </nav>

      {/* 1. OVERVIEW */}
      {subTab === "overview" && (
        <motion.div
          key="tab-overview"
          initial={reduce ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          className="space-y-6"
        >
          {/* Quick-Start Action Bar */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => router.push(`/backtesting/create?setup=${encodeURIComponent(setup.id)}`)}
              className="lab-btn-gold inline-flex h-9 items-center justify-center gap-2 rounded-full bg-gold-strong px-4 text-[13px] font-semibold text-on-gold transition-[background-color,transform] hover:bg-gold-strong-hover active:scale-[0.97]"
            >
              <PlayGlyph className="h-3 w-3" />
              Backtest this setup
            </button>
            {onEdit && (
              <button type="button" onClick={onEdit} className={cn(btn, "h-9 px-3.5 text-[13px]")}>
                <PencilIcon className="h-3.5 w-3.5 text-muted" />
                Edit setup
              </button>
            )}
          </div>

          {/* Expanded KPI Grid: 6 core + 4 secondary */}
          <div className="space-y-2.5">
            <dl className="lb-stats" aria-label="Primary performance">
              <Cell label="Trades" value={String(stats.trades)} />
              <Cell label="Win rate" value={fmtPct0(stats.winRate)} tone={stats.winRate != null && stats.winRate >= 0.5 ? "text-profit" : undefined} />
              <Cell
                label="P&L"
                value={stats.trades > 0 ? formatSignedMoney(stats.totalPnl) : "—"}
                tone={stats.trades > 0 ? pnlClass(stats.totalPnl) : undefined}
              />
              <Cell
                label="Expectancy"
                value={stats.expectancy != null ? formatSignedMoney(stats.expectancy) : "—"}
                tone={
                  stats.expectancy != null && stats.expectancy !== 0
                    ? pnlClass(stats.expectancy)
                    : undefined
                }
              />
              <Cell
                label="Profit factor"
                value={stats.profitFactor != null ? fmtProfitFactor(stats.profitFactor) : "—"}
                tone={stats.profitFactor != null && stats.profitFactor >= 1.5 ? "text-gold-deep dark:text-gold" : undefined}
              />
              <Cell
                label="Avg R"
                value={stats.avgR != null ? `${signedPct(stats.avgR)}R` : "—"}
                tone={stats.avgR != null && stats.avgR > 0 ? "text-profit" : stats.avgR != null && stats.avgR < 0 ? "text-loss" : undefined}
              />
            </dl>
            <dl className="lb-stats lb-stats-4" aria-label="Risk and compliance">
              <Cell
                label="Best"
                value={stats.bestTrade != null ? formatSignedMoney(stats.bestTrade) : "—"}
                tone={stats.bestTrade != null ? pnlClass(stats.bestTrade) : undefined}
              />
              <Cell
                label="Worst"
                value={stats.worstTrade != null ? formatSignedMoney(stats.worstTrade) : "—"}
                tone={stats.worstTrade != null ? pnlClass(stats.worstTrade) : undefined}
              />
              <Cell
                label="Max loss streak"
                value={stats.trades > 0 ? String(stats.maxLossStreak) : "—"}
              />
              <Cell
                label="Compliance"
                value={fmtPct0(stats.adherencePct)}
                tone={stats.adherencePct != null ? "text-gold-deep dark:text-gold" : undefined}
              />
            </dl>
          </div>

          {/* Sweet Spot Chips */}
          {sweetSpotChips.length > 0 && (
            <section aria-label="Sweet spots" className="space-y-2.5">
              <SectionLabel>Sweet spots</SectionLabel>
              <div className="flex flex-wrap gap-2">
                {sweetSpotChips.map((chip) => (
                  <span
                    key={chip.label}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.08] px-3 text-[12.5px] font-medium text-ink"
                  >
                    <SparkleGlyph className="h-3 w-3 text-gold-deep dark:text-gold" />
                    <span className="text-muted">{chip.label}</span>
                    <span className="text-faint">·</span>
                    <span className="font-semibold text-gold-deep dark:text-gold">{chip.value}</span>
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Live vs Backtest Replay Card */}
          {replaySummary.replayCount > 0 && (
            <section
              aria-label="Live versus backtest replay"
              className="rounded-[22px] border border-line bg-surface p-4.5 shadow-panel"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 place-items-center rounded-[10px] border border-gold/30 bg-gold/[0.12] text-gold-deep dark:text-gold">
                    <TradesGlyph className="h-4 w-4" />
                  </span>
                  <div>
                    <SectionLabel>Live vs Replay</SectionLabel>
                    <p className="mt-0.5 text-[12.5px] text-muted">
                      {plural(replaySummary.replayCount, "linked replay session")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => router.push("/backtesting")}
                  className={cn(btnText, "-mr-2 h-8 text-[13px]")}
                >
                  Open Backtesting →
                </button>
              </div>
              <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                <div className="rounded-2xl border border-line-soft bg-raised/60 p-3.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-gold-strong" aria-hidden />
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                      Replay
                    </p>
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 text-[18px] font-semibold tabular-nums",
                      replaySummary.replayTrades > 0
                        ? pnlClass(replaySummary.replayNetPnl)
                        : "text-ink",
                    )}
                  >
                    {replaySummary.replayTrades > 0
                      ? formatSignedMoney(replaySummary.replayNetPnl)
                      : "—"}
                  </p>
                  <p className="mt-1 text-[12px] tabular-nums text-muted">
                    {fmtPct0(replaySummary.replayWinRate)} win ·{" "}
                    {plural(replaySummary.replayTrades, "trade")}
                  </p>
                </div>
                <div className="rounded-2xl border border-line-soft bg-raised/60 p-3.5">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-profit" aria-hidden />
                    <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                      Live
                    </p>
                  </div>
                  <p
                    className={cn(
                      "mt-1.5 text-[18px] font-semibold tabular-nums",
                      replaySummary.liveTrades > 0
                        ? pnlClass(replaySummary.liveNetPnl)
                        : "text-ink",
                    )}
                  >
                    {replaySummary.liveTrades > 0
                      ? formatSignedMoney(replaySummary.liveNetPnl)
                      : "—"}
                  </p>
                  <p className="mt-1 text-[12px] tabular-nums text-muted">
                    {fmtPct0(replaySummary.liveWinRate)} win ·{" "}
                    {plural(replaySummary.liveTrades, "trade")}
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Edge Score Card */}
          {trades.length > 0 && (
            <EdgeScoreCard
              compact
              stacked
              eyebrow="Setup quality"
              title="Edge Score"
              result={info.edgeScore}
              surfaceClassName="rounded-[18px] border border-line bg-surface/75"
            />
          )}

          {/* Setup Details */}
          {hasDetails && (
            <section aria-label="Details">
              <SectionLabel>Details</SectionLabel>
              <dl className="lb-group lb-dl mt-2.5">
                {setup.purpose && <Row label="Purpose">{setup.purpose}</Row>}
                {setup.invalidation && <Row label="Invalidation">{setup.invalidation}</Row>}
                {setup.exitRules && <Row label="Target & exit">{setup.exitRules}</Row>}
                {setup.minRR != null && <Row label="Minimum R:R">{setup.minRR}R</Row>}
                {!!setup.instruments?.length && (
                  <Row label="Instruments">
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {setup.instruments.map((x) => (
                        <Chip key={x}>{x}</Chip>
                      ))}
                    </span>
                  </Row>
                )}
                {!!setup.sessions?.length && (
                  <Row label="Sessions">
                    <span className="flex flex-wrap justify-end gap-1.5">
                      {setup.sessions.map((x) => (
                        <Chip key={x}>{x}</Chip>
                      ))}
                    </span>
                  </Row>
                )}
                {setup.notes && <Row label="Notes">{setup.notes}</Row>}
              </dl>
            </section>
          )}
        </motion.div>
      )}

      {/* 2. RULES & ADHERENCE */}
      {subTab === "rules" && (
        <motion.div
          key="tab-rules"
          initial={reduce ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          className="space-y-6"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid h-8 w-8 place-items-center rounded-[10px] border border-profit/30 bg-profit/[0.12] text-profit">
                <RulesGlyph className="h-4 w-4" />
              </span>
              <div>
                <SectionLabel>Execution checklist</SectionLabel>
                <p className="mt-0.5 text-[12px] text-muted">
                  {plural(rules.length, "rule")}
                  {stats.adherencePct != null
                    ? ` · ${Math.round(stats.adherencePct * 100)}% avg compliance`
                    : ""}
                </p>
              </div>
            </div>
            {!addingRule && (
              <button
                type="button"
                className={cn(btn, "h-8.5 px-3 text-[12.5px]")}
                onClick={() => setAddingRule(true)}
              >
                <PlusIcon className="h-3.5 w-3.5 text-gold-deep dark:text-gold" />
                Add rule
              </button>
            )}
          </div>

          {rules.length === 0 && !addingRule ? (
            <div className="flex flex-col items-center rounded-[22px] border border-dashed border-line-strong bg-raised/40 px-5 py-9 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-[16px] border border-profit/30 bg-profit/[0.1] text-profit">
                <RulesGlyph className="h-5 w-5" />
              </span>
              <p className="mt-3 text-[14.5px] font-semibold text-ink">No rules defined yet</p>
              <p className="mt-1 max-w-xs text-[13px] text-muted">
                Add the Entry, Management, and Exit conditions that keep you disciplined.
              </p>
              <Button
                variant="gold"
                size="sm"
                className="mt-4"
                onClick={() => setAddingRule(true)}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Add first rule
              </Button>
            </div>
          ) : (
            <div className="space-y-5">
              {RULE_SECTIONS.map((sec) => {
                const secRules = groupedRules[sec.id];
                if (secRules.length === 0) return null;
                const SecIcon = sec.Icon;
                return (
                  <section key={sec.id} aria-label={`${sec.label} rules`}>
                    <div className="mb-2.5 flex items-center gap-2">
                      <span
                        className={cn(
                          "grid h-6 w-6 place-items-center rounded-[8px] border",
                          sec.tileClass,
                        )}
                      >
                        <SecIcon className="h-3.5 w-3.5" />
                      </span>
                      <p className="text-[12.5px] font-semibold tracking-[-0.01em] text-ink">
                        {sec.label}{" "}
                        <span className="font-normal text-faint">({secRules.length})</span>
                      </p>
                    </div>
                    <ol className="lb-group">
                      <AnimatePresence initial={false}>
                        {secRules.map((r, i) => {
                          const adh = adherenceById.get(r.id);
                          const hasAdh = adh && adh.followedCount + adh.skippedCount > 0;
                          const isRequired = r.required !== false;
                          return (
                            <motion.li
                              key={r.id}
                              initial={{ opacity: 0, height: 0 }}
                              animate={{ opacity: 1, height: "auto" }}
                              exit={{ opacity: 0, height: 0 }}
                              transition={{ duration: 0.25, ease: EASE }}
                              className="group overflow-hidden border-t border-line-soft first:border-t-0"
                            >
                              <div className="flex items-start gap-3 px-4 py-3.5">
                                <span className="lb-step mt-px">{i + 1}</span>
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <p className="text-[14.5px] leading-snug text-ink">{r.text}</p>
                                    <span
                                      className={cn(
                                        "inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[10.5px] font-medium",
                                        isRequired
                                          ? "border-gold/30 bg-gold/[0.08] text-gold-deep dark:text-gold"
                                          : "border-line bg-ink/[0.03] text-faint",
                                      )}
                                    >
                                      {isRequired && <SparkleGlyph className="h-2.5 w-2.5" />}
                                      {isRequired ? "Must-have" : "Confluence"}
                                    </span>
                                  </div>
                                  {r.description && (
                                    <p className="mt-1 text-[13px] leading-relaxed text-muted">
                                      {r.description}
                                    </p>
                                  )}
                                  {hasAdh && (
                                    <div className="mt-2 inline-flex flex-wrap items-center gap-2 rounded-full border border-line bg-raised/70 px-2.5 py-0.5 text-[11.5px] tabular-nums text-muted">
                                      <span className="inline-flex items-center gap-1 text-profit">
                                        <span>✓</span>
                                        <span className="text-muted">
                                          Followed <strong className="font-semibold text-ink">{adh.followedCount}×</strong>
                                          {adh.followedWinRate != null
                                            ? ` (${Math.round(adh.followedWinRate * 100)}% win)`
                                            : ""}
                                        </span>
                                      </span>
                                      {adh.skippedCount > 0 && (
                                        <>
                                          <span className="text-faint">·</span>
                                          <span className="inline-flex items-center gap-1 text-loss">
                                            <span>×</span>
                                            <span>
                                              Skipped {adh.skippedCount}×
                                              {adh.skippedWinRate != null
                                                ? ` (${Math.round(adh.skippedWinRate * 100)}% win)`
                                                : ""}
                                            </span>
                                          </span>
                                        </>
                                      )}
                                    </div>
                                  )}
                                </div>
                                <button
                                  type="button"
                                  aria-label={`Delete rule ${i + 1}`}
                                  onClick={() =>
                                    persistRules(rules.filter((x) => x.id !== r.id))
                                  }
                                  className="-mr-1.5 -mt-1 grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint transition-[opacity,background-color,color] hover:bg-loss/10 hover:text-loss focus-visible:opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
                                >
                                  <TrashIcon className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </motion.li>
                          );
                        })}
                      </AnimatePresence>
                    </ol>
                  </section>
                );
              })}
            </div>
          )}

          <AnimatePresence initial={false}>
            {addingRule && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={{ duration: 0.25, ease: EASE }}
                className="overflow-hidden"
              >
                <NewRule
                  onCancel={() => setAddingRule(false)}
                  onSave={(text, description, category, required) => {
                    persistRules([
                      ...rules,
                      {
                        id: uid("r"),
                        text,
                        description: description || undefined,
                        category,
                        required,
                      },
                    ]);
                    setAddingRule(false);
                  }}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}

      {/* 3. EXAMPLES & MISSED (Apple Liquid Glass "Add chart" + Hesitation Cost) */}
      {subTab === "examples" && (
        <motion.div
          key="tab-examples"
          initial={reduce ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          className="space-y-8"
        >
          {/* A+, Trap & Missed Chart Blueprints */}
          <section aria-label="Chart blueprints" className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-[10px] border border-gold/30 bg-gold/[0.12] text-gold-deep dark:text-gold">
                  <GalleryGlyph className="h-4 w-4" />
                </span>
                <div>
                  <SectionLabel>Chart blueprints ({examples.length})</SectionLabel>
                  <p className="mt-0.5 text-[12px] text-muted">
                    Up to {MAX_PER_KIND} each · A+, Trap &amp; Missed
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Tag selector for next upload / paste */}
                <div className="inline-flex items-center rounded-full border border-line bg-raised p-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setUploadKind("a_plus");
                    }}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold transition-colors",
                      uploadKind === "a_plus"
                        ? "bg-gold/[0.18] text-gold-deep dark:text-gold"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    <SparkleGlyph className="h-2.5 w-2.5" />
                    A+
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setUploadKind("trap");
                    }}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold transition-colors",
                      uploadKind === "trap"
                        ? "bg-loss/[0.14] text-loss"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    <TrapGlyph className="h-3 w-3" />
                    Trap
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      setUploadKind("missed");
                    }}
                    className={cn(
                      "inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[11.5px] font-semibold transition-colors",
                      uploadKind === "missed"
                        ? "bg-sky-400/[0.15] text-sky-400 in-[[data-theme='light']]:bg-sky-500/[0.12] in-[[data-theme='light']]:text-sky-600"
                        : "text-muted hover:text-ink",
                    )}
                  >
                    <ClockMissGlyph className="h-3 w-3" />
                    Missed
                  </button>
                </div>

                {tradesWithImages.length > 0 && countForKind(uploadKind) < MAX_PER_KIND && (
                  <button
                    type="button"
                    onClick={() => setPickingTradeImg((v) => !v)}
                    className={cn(btnText, "h-8 px-2.5 text-[12.5px]")}
                  >
                    Pin trade
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                className="hidden"
                onChange={(e) => void handleUploadFile(e)}
              />
            </div>

            {examples.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: "all", label: `All (${examples.length})` },
                    { id: "a_plus", label: `A+ (${countForKind("a_plus")})` },
                    { id: "trap", label: `Trap (${countForKind("trap")})` },
                    { id: "missed", label: `Missed (${countForKind("missed")})` },
                  ] as const
                ).map((f) => {
                  const active = exampleFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setExampleFilter(f.id)}
                      className={cn(
                        "h-7 rounded-full border px-2.5 text-[11.5px] font-medium tabular-nums transition-colors",
                        active
                          ? "border-gold/40 bg-gold/[0.1] text-gold-deep dark:text-gold"
                          : "border-line bg-surface text-muted hover:text-ink",
                      )}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Pin from winning trades picker */}
            <AnimatePresence initial={false}>
              {pickingTradeImg && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.24, ease: EASE }}
                  className="overflow-hidden"
                >
                  <div className="rounded-[20px] border border-gold/30 bg-gold/[0.04] p-4">
                    <div className="flex items-center justify-between">
                      <p className="text-[13px] font-semibold text-ink">
                        Pin from tagged journal trades
                      </p>
                      <button
                        type="button"
                        onClick={() => setPickingTradeImg(false)}
                        className="text-[12px] font-medium text-muted hover:text-ink"
                      >
                        Close
                      </button>
                    </div>
                    <div className="mt-3 grid max-h-60 grid-cols-2 gap-2.5 overflow-y-auto pr-1">
                      {tradesWithImages.flatMap((t) =>
                        (t.images ?? []).map((im) => {
                          const u = imageUrls[im.id];
                          const pinned = examples.some((ex) => ex.imageId === im.id);
                          const kind: "a_plus" | "trap" = t.pnl >= 0 ? "a_plus" : "trap";
                          return (
                            <button
                              key={`${t.id}:${im.id}`}
                              type="button"
                              disabled={pinned}
                              onClick={() =>
                                pinTradeScreenshot(
                                  im.id,
                                  t.id,
                                  kind,
                                  `${t.date} · ${t.instrument} (${formatSignedMoney(t.pnl)})`,
                                )
                              }
                              className={cn(
                                "group relative overflow-hidden rounded-xl border border-line bg-surface text-left transition-colors",
                                pinned
                                  ? "cursor-default opacity-50"
                                  : "hover:border-gold/50",
                              )}
                            >
                              <div className="aspect-[16/10] bg-ink/[0.05]">
                                {u ? (
                                  <img
                                    src={u}
                                    alt={im.name}
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="grid h-full w-full place-items-center text-[11px] text-faint">
                                    Loading…
                                  </div>
                                )}
                              </div>
                              <div className="flex items-center justify-between gap-1 px-2 py-1.5 text-[11.5px]">
                                <span className="truncate text-muted">
                                  {t.date} · {t.instrument}
                                </span>
                                <span className={cn("shrink-0 font-semibold tabular-nums", pnlClass(t.pnl))}>
                                  {formatSignedMoney(t.pnl)}
                                </span>
                              </div>
                            </button>
                          );
                        }),
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Gallery Cards + Liquid Glass "Add chart" Dropzone (matching Plan Trade) */}
            {examples.length === 0 ? (
              <motion.button
                type="button"
                whileTap={reduce ? undefined : { scale: 0.99 }}
                disabled={uploadingKind !== null}
                onClick={() => triggerUpload(uploadKind)}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDraggingChart(true);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDraggingChart(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDraggingChart(false);
                  const files = Array.from(e.dataTransfer.files ?? []);
                  if (files.length > 0) void uploadExampleFiles(files, uploadKind);
                }}
                className={cn(
                  "group relative flex min-h-[196px] w-full flex-col items-center justify-center gap-3.5 rounded-[24px] border border-dashed px-6 py-7 transition-all duration-250 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold/65",
                  draggingChart
                    ? uploadKind === "a_plus"
                      ? "border-gold/70 bg-gold/[0.08]"
                      : uploadKind === "trap"
                        ? "border-loss/65 bg-loss/[0.07]"
                        : "border-sky-400/65 bg-sky-400/[0.08]"
                    : "border-line-strong bg-raised hover:border-gold/50 hover:bg-overlay/60",
                )}
              >
                <span
                  className={cn(
                    "grid h-14 w-14 place-items-center rounded-[18px] border transition-transform duration-250 group-hover:scale-105",
                    uploadKind === "a_plus"
                      ? "border-gold/40 bg-gold/[0.14] text-gold-deep dark:text-gold"
                      : uploadKind === "trap"
                        ? "border-loss/35 bg-loss/[0.12] text-loss"
                        : "border-sky-400/35 bg-sky-400/[0.12] text-sky-400 in-[[data-theme='light']]:text-sky-600",
                  )}
                >
                  {uploadKind === "a_plus" ? (
                    <GalleryGlyph className="h-6 w-6" />
                  ) : uploadKind === "trap" ? (
                    <TrapGlyph className="h-6 w-6" />
                  ) : (
                    <ClockMissGlyph className="h-6 w-6" />
                  )}
                </span>
                <div className="space-y-1 text-center">
                  <div className="flex items-center justify-center gap-2">
                    <span className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                      {uploadingKind
                        ? "Attaching…"
                        : draggingChart
                          ? "Drop to attach"
                          : uploadKind === "a_plus"
                            ? "Add A+ chart"
                            : uploadKind === "trap"
                              ? "Add Trap chart"
                              : "Add Missed chart"}
                    </span>
                    <kbd className="rounded-md border border-line bg-surface px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-muted">
                      {pasteKey}
                    </kbd>
                  </div>
                  <p className="text-[12.5px] text-muted">
                    Drag, paste, or select multiple · up to {MAX_PER_KIND} each
                  </p>
                </div>
              </motion.button>
            ) : (
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                {examples
                  .filter((ex) => exampleFilter === "all" || ex.kind === exampleFilter)
                  .map((ex) => {
                    const url = imageUrls[ex.imageId];
                    const pillTone = ex.kind === "a_plus" ? "gold" : ex.kind === "trap" ? "loss" : "info";
                    const pillLabel = ex.kind === "a_plus" ? "A+ Blueprint" : ex.kind === "trap" ? "Trap" : "Missed";
                    return (
                      <div
                        key={ex.imageId}
                        className="group overflow-hidden rounded-[20px] border border-line bg-surface shadow-panel"
                      >
                        <div className="relative aspect-[16/10] bg-ink/[0.04]">
                          {url ? (
                            <button
                              type="button"
                              onClick={() => setZoomedUrl(url)}
                              aria-label="Inspect chart example"
                              className="h-full w-full cursor-zoom-in"
                            >
                              <img
                                src={url}
                                alt={ex.caption || pillLabel}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                              />
                            </button>
                          ) : (
                            <div className="grid h-full w-full place-items-center text-[12px] text-faint">
                              Chart unavailable
                            </div>
                          )}
                          <div className="pointer-events-none absolute left-2.5 top-2.5">
                            <StatusPill tone={pillTone} className="backdrop-blur-md">
                              {ex.kind === "a_plus" ? (
                                <>
                                  <SparkleGlyph className="h-2.5 w-2.5" />
                                  {pillLabel}
                                </>
                              ) : ex.kind === "trap" ? (
                                <>
                                  <TrapGlyph className="h-3 w-3" />
                                  {pillLabel}
                                </>
                              ) : (
                                <>
                                  <ClockMissGlyph className="h-3 w-3" />
                                  {pillLabel}
                                </>
                              )}
                            </StatusPill>
                          </div>
                          <button
                            type="button"
                            aria-label="Remove chart example"
                            onClick={() =>
                              persistExamples(examples.filter((x) => x.imageId !== ex.imageId))
                            }
                            className="absolute right-2.5 top-2.5 grid h-7 w-7 place-items-center rounded-full bg-surface/90 text-muted shadow-sm backdrop-blur-md transition-colors hover:bg-loss/15 hover:text-loss"
                          >
                            <TrashIcon className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        {ex.caption && (
                          <p className="truncate px-3.5 py-2 text-[12.5px] text-muted">{ex.caption}</p>
                        )}
                      </div>
                    );
                  })}

                {countForKind(uploadKind) < MAX_PER_KIND && (
                  <button
                    type="button"
                    disabled={uploadingKind !== null}
                    onClick={() => triggerUpload(uploadKind)}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDraggingChart(true);
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDraggingChart(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      setDraggingChart(false);
                      const files = Array.from(e.dataTransfer.files ?? []);
                      if (files.length > 0) void uploadExampleFiles(files, uploadKind);
                    }}
                    className={cn(
                      "flex aspect-[16/10] flex-col items-center justify-center gap-2 rounded-[20px] border border-dashed text-center transition-colors",
                      draggingChart
                        ? "border-gold/70 bg-gold/[0.08]"
                        : "border-line-strong bg-raised/70 hover:border-gold/50 hover:bg-raised",
                    )}
                  >
                    <span
                      className={cn(
                        "grid h-9 w-9 place-items-center rounded-[12px] border",
                        uploadKind === "a_plus"
                          ? "border-gold/35 bg-gold/[0.12] text-gold-deep dark:text-gold"
                          : uploadKind === "trap"
                            ? "border-loss/35 bg-loss/[0.1] text-loss"
                            : "border-sky-400/35 bg-sky-400/[0.1] text-sky-400 in-[[data-theme='light']]:text-sky-600",
                      )}
                    >
                      <PlusIcon className="h-4 w-4" />
                    </span>
                    <span className="text-[12.5px] font-semibold text-ink">
                      {uploadingKind
                        ? "Attaching…"
                        : uploadKind === "a_plus"
                          ? `Add A+ (${countForKind("a_plus")}/${MAX_PER_KIND})`
                          : uploadKind === "trap"
                            ? `Add Trap (${countForKind("trap")}/${MAX_PER_KIND})`
                            : `Add Missed (${countForKind("missed")}/${MAX_PER_KIND})`}
                    </span>
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Missed A+ Log ("Left on table") — shown only when Missed is selected */}
          {uploadKind === "missed" && (
          <section aria-label="Missed A+ trades" className="space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="grid h-8 w-8 place-items-center rounded-[10px] border border-gold/30 bg-gold/[0.12] text-gold-deep dark:text-gold">
                  <ClockMissGlyph className="h-4 w-4" />
                </span>
                <div>
                  <SectionLabel>Missed A+ log</SectionLabel>
                  <p className="mt-0.5 text-[12px] text-muted">Measure hesitation cost</p>
                </div>
              </div>
              {!addingMissed && sortedMissed.length > 0 && (
                <button
                  type="button"
                  className={cn(btn, "h-8.5 px-3 text-[12.5px]")}
                  onClick={() => setAddingMissed(true)}
                >
                  <PlusIcon className="h-3.5 w-3.5 text-gold-deep dark:text-gold" />
                  Log missed
                </button>
              )}
            </div>

            {missedImpact.count > 0 && (
              <dl className="grid grid-cols-3 gap-2 rounded-[18px] border border-gold/30 bg-gold/[0.07] p-3.5 tabular-nums">
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    Missed
                  </dt>
                  <dd className="mt-0.5 text-[16px] font-semibold text-ink">
                    {missedImpact.count}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    Left on table
                  </dt>
                  <dd className="mt-0.5 text-[16px] font-semibold text-gold-deep dark:text-gold">
                    {missedImpact.totalPotentialR !== 0 ? `+${missedImpact.totalPotentialR.toFixed(1)}R` : "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[11px] font-medium uppercase tracking-[0.08em] text-faint">
                    Potential P&amp;L
                  </dt>
                  <dd className="mt-0.5 text-[16px] font-semibold text-profit">
                    {missedImpact.totalPotentialPnl !== 0 ? formatSignedMoney(missedImpact.totalPotentialPnl) : "—"}
                  </dd>
                </div>
              </dl>
            )}

            <AnimatePresence initial={false}>
              {addingMissed && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.25, ease: EASE }}
                  className="overflow-hidden"
                >
                  <NewMissedTrade
                    defaultInstrument={setup.instruments?.[0] ?? ""}
                    onCancel={() => setAddingMissed(false)}
                    onSave={(item) => {
                      persistMissed([item, ...missedTrades]);
                      setAddingMissed(false);
                      toast.success("Missed A+ logged");
                    }}
                  />
                </motion.div>
              )}
            </AnimatePresence>

            {sortedMissed.length === 0 && !addingMissed ? (
              <div className="flex flex-col items-center rounded-[22px] border border-dashed border-line-strong bg-raised/40 px-5 py-8 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-[14px] border border-gold/30 bg-gold/[0.1] text-gold-deep dark:text-gold">
                  <ClockMissGlyph className="h-5 w-5" />
                </span>
                <p className="mt-3 text-[14px] font-semibold text-ink">No missed setups logged</p>
                <p className="mt-1 max-w-xs text-[13px] text-muted">
                  Record A+ setups you skipped or hesitated on to quantify missed R.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="mt-3.5"
                  onClick={() => setAddingMissed(true)}
                >
                  <PlusIcon className="h-3.5 w-3.5" />
                  Log missed A+
                </Button>
              </div>
            ) : (
              sortedMissed.length > 0 && (
                <ul className="lb-group">
                  {sortedMissed.map((m) => (
                    <li
                      key={m.id}
                      className="group flex items-start justify-between gap-3 border-t border-line-soft px-4 py-3.5 first:border-t-0"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5">
                        <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border border-gold/30 bg-gold/[0.1] text-gold-deep dark:text-gold">
                          <ClockMissGlyph className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] text-ink">
                            <span className="font-semibold">{m.instrument}</span>
                            <span className="mx-1.5 text-faint">·</span>
                            <span className="tabular-nums text-faint">{m.date}</span>
                          </p>
                          {m.reason && (
                            <p className="mt-0.5 text-[13px] leading-snug text-muted">{m.reason}</p>
                          )}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <div className="text-right tabular-nums">
                          {m.potentialR != null && (
                            <p className="text-[13.5px] font-semibold text-gold-deep dark:text-gold">
                              +{m.potentialR}R
                            </p>
                          )}
                          {m.potentialPnl != null && (
                            <p className="text-[12px] font-medium text-profit">
                              {formatSignedMoney(m.potentialPnl)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label="Delete missed trade"
                          onClick={() =>
                            persistMissed(missedTrades.filter((x) => x.id !== m.id))
                          }
                          className="grid h-8 w-8 place-items-center rounded-full text-faint transition-colors hover:bg-loss/10 hover:text-loss sm:opacity-0 sm:group-hover:opacity-100"
                        >
                          <TrashIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )
            )}
          </section>
          )}
        </motion.div>
      )}

      {/* 4. TRADES */}
      {subTab === "trades" && (
        <motion.section
          key="tab-trades"
          initial={reduce ? false : { opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: EASE }}
          aria-label="Setup trades"
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="ap-glass inline-flex items-center gap-1 rounded-full border border-line/85 bg-ink/[0.04] p-0.5 dark:border-white/[0.09] dark:bg-white/[0.04]">
              {(
                [
                  { id: "executed", label: `Executed (${sortedTrades.length})`, Icon: TradesGlyph },
                  { id: "missed", label: `Missed (${sortedMissed.length})`, Icon: ClockMissGlyph },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = tradesMode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      if (!active) haptic.selection();
                      setTradesMode(id);
                    }}
                    className={cn(
                      "relative isolate inline-flex h-7.5 items-center gap-1.5 rounded-full px-3 text-[12px] transition-colors",
                      active ? "font-semibold text-on-gold" : "font-medium text-muted hover:text-ink",
                    )}
                  >
                    {active && (
                      <motion.span
                        layoutId={`setup-trades-mode-${setup.id}`}
                        transition={reduce ? { duration: 0 } : SPRING_IOS}
                        className="ap-thumb rounded-full"
                      />
                    )}
                    <Icon className="h-3 w-3 shrink-0" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
            {tradesMode === "executed" && sortedTrades.length > TRADES_PREVIEW && (
              <button
                type="button"
                className={cn(btnText, "-mr-2 h-8 text-[13px]")}
                onClick={() => setAllTrades((v) => !v)}
              >
                {allTrades ? "Show fewer" : `Show all ${sortedTrades.length}`}
              </button>
            )}
          </div>

          {tradesMode === "executed" ? (
            sortedTrades.length === 0 ? (
              <div className="flex flex-col items-center rounded-[22px] border border-dashed border-line-strong bg-raised/40 px-5 py-9 text-center">
                <span className="grid h-12 w-12 place-items-center rounded-[16px] border border-sky-400/30 bg-sky-400/[0.1] text-sky-400 in-[[data-theme='light']]:text-sky-600">
                  <TradesGlyph className="h-5 w-5" />
                </span>
                <p className="mt-3 text-[14.5px] font-semibold text-ink">No trades tagged yet</p>
                <p className="mt-1 max-w-xs text-[13px] text-muted">
                  Assign this setup when logging or importing a trade to track its curve.
                </p>
              </div>
            ) : (
              <ul className="lb-group">
                {visibleTrades.map((e) => {
                  const isLong = e.direction === "long";
                  const isShort = e.direction === "short";
                  return (
                    <li key={e.id} className="lb-row justify-between !py-3.5">
                      <span className="flex min-w-0 items-center gap-2.5 text-[14px] text-muted">
                        <span
                          aria-hidden
                          className={cn(
                            "grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border text-[12px] font-bold",
                            isLong
                              ? "border-profit/25 bg-profit/[0.1] text-profit"
                              : isShort
                                ? "border-loss/25 bg-loss/[0.1] text-loss"
                                : "border-line bg-raised text-muted",
                          )}
                        >
                          {isLong ? "↗" : isShort ? "↘" : "•"}
                        </span>
                        <span className="min-w-0 truncate">
                          <span className="font-semibold text-ink">
                            {e.instrument !== "—" ? e.instrument : e.setup}
                          </span>
                          <span className="mx-1.5 text-faint">·</span>
                          <span className="tabular-nums text-faint">{e.date}</span>
                        </span>
                      </span>
                      <span className="flex shrink-0 items-center gap-2.5 tabular-nums">
                        {e.rr != null && (
                          <span className="inline-flex h-5 items-center rounded-full border border-gold/25 bg-gold/[0.08] px-2 text-[11.5px] font-semibold text-gold-deep dark:text-gold">
                            {e.rr > 0 ? `+${e.rr}` : e.rr}R
                          </span>
                        )}
                        <span
                          className={cn(
                            "text-[14px] font-semibold",
                            e.pnl > 0 ? "text-profit" : e.pnl < 0 ? "text-loss" : "text-faint",
                          )}
                        >
                          {formatSignedMoney(e.pnl)}
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )
          ) : sortedMissed.length === 0 ? (
            <div className="flex flex-col items-center rounded-[22px] border border-dashed border-line-strong bg-raised/40 px-5 py-9 text-center">
              <span className="grid h-12 w-12 place-items-center rounded-[16px] border border-gold/30 bg-gold/[0.1] text-gold-deep dark:text-gold">
                <ClockMissGlyph className="h-5 w-5" />
              </span>
              <p className="mt-3 text-[14.5px] font-semibold text-ink">No missed A+ trades logged</p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3.5"
                onClick={() => {
                  setSubTab("examples");
                  setUploadKind("missed");
                  setAddingMissed(true);
                }}
              >
                <PlusIcon className="h-3.5 w-3.5" />
                Log missed A+
              </Button>
            </div>
          ) : (
            <ul className="lb-group">
              {sortedMissed.map((m) => (
                <li key={m.id} className="lb-row justify-between !py-3.5">
                  <span className="flex min-w-0 items-center gap-2.5 text-[14px] text-muted">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[9px] border border-gold/30 bg-gold/[0.1] text-gold-deep dark:text-gold">
                      <ClockMissGlyph className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 truncate">
                      <span className="font-semibold text-ink">{m.instrument}</span>
                      <span className="mx-1.5 text-faint">·</span>
                      <span className="tabular-nums text-faint">{m.date}</span>
                      {m.reason && <span className="ml-1.5 text-[12.5px] text-faint">— {m.reason}</span>}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 tabular-nums">
                    {m.potentialR != null && (
                      <span className="text-[13px] font-semibold text-gold-deep dark:text-gold">
                        +{m.potentialR}R
                      </span>
                    )}
                    {m.potentialPnl != null && (
                      <span className="text-[13.5px] font-semibold text-profit">
                        {formatSignedMoney(m.potentialPnl)}
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </motion.section>
      )}

      <Lightbox src={zoomedUrl} onClose={() => setZoomedUrl(null)} alt={`${setup.name} chart example`} />
    </div>
  );
}

function Cell({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd className={tone}>{value}</dd>
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Inline composer for one new rule with category and Must-have toggle. */
function NewRule({
  onSave,
  onCancel,
}: {
  onSave: (
    text: string,
    description: string,
    category: PlaybookRuleCategory,
    required: boolean,
  ) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<PlaybookRuleCategory>("entry");
  const [required, setRequired] = useState(true);

  const submit = () => {
    if (text.trim()) onSave(text.trim(), description.trim(), category, required);
  };

  return (
    <div className="rounded-2xl border border-gold/30 bg-gold/[0.04] p-3.5">
      <TextInput
        autoFocus
        aria-label="Rule"
        placeholder="What must be true for this step?"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <TextArea
        aria-label="Rule description"
        className="mt-2 min-h-14 text-[14px]"
        placeholder="Description (optional)"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-line bg-surface p-0.5">
            {RULE_SECTIONS.map((sec) => (
              <button
                key={sec.id}
                type="button"
                onClick={() => setCategory(sec.id)}
                className={cn(
                  "rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors",
                  category === sec.id
                    ? "bg-ink/[0.08] text-ink"
                    : "text-faint hover:text-muted",
                )}
              >
                {sec.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-pressed={required}
            onClick={() => setRequired((v) => !v)}
            className={cn(
              "inline-flex h-6 items-center rounded-full border px-2.5 text-[11.5px] font-medium transition-colors",
              required
                ? "border-gold/40 bg-gold/[0.1] text-gold-deep dark:text-gold"
                : "border-line bg-surface text-muted",
            )}
          >
            {required ? "Must-have" : "Confluence"}
          </button>
        </div>
        <div className="flex gap-2">
          <Button variant="subtle" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="gold" size="sm" disabled={!text.trim()} onClick={submit}>
            Add rule
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Inline composer for logging a missed A+ trade. */
function NewMissedTrade({
  defaultInstrument,
  onSave,
  onCancel,
}: {
  defaultInstrument: string;
  onSave: (item: PlaybookMissedTrade) => void;
  onCancel: () => void;
}) {
  const [date, setDate] = useState(todayKey());
  const [instrument, setInstrument] = useState(defaultInstrument);
  const [potentialR, setPotentialR] = useState("");
  const [potentialPnl, setPotentialPnl] = useState("");
  const [reason, setReason] = useState("");

  const canSubmit = !!date.trim() && !!instrument.trim();

  const submit = () => {
    if (!canSubmit) return;
    onSave({
      id: uid("miss"),
      date: date.trim(),
      instrument: instrument.trim().toUpperCase(),
      potentialR: potentialR.trim() !== "" ? Number(potentialR) : null,
      potentialPnl: potentialPnl.trim() !== "" ? Number(potentialPnl) : null,
      reason: reason.trim() || undefined,
      createdAt: Date.now(),
    });
  };

  return (
    <div className="mt-3 space-y-2.5 rounded-2xl border border-gold/30 bg-gold/[0.04] p-3.5">
      <div className="grid grid-cols-2 gap-2.5">
        <TextInput
          type="date"
          aria-label="Date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
        <TextInput
          autoFocus
          aria-label="Instrument"
          placeholder="Instrument (e.g. NQ)"
          value={instrument}
          onChange={(e) => setInstrument(e.target.value)}
        />
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <TextInput
          inputMode="decimal"
          aria-label="Potential R"
          placeholder="Potential R (e.g. 2.5)"
          value={potentialR}
          onChange={(e) => setPotentialR(e.target.value.replace(/[^\d.-]/g, ""))}
        />
        <TextInput
          inputMode="decimal"
          aria-label="Potential P&L"
          placeholder="Potential $ (optional)"
          value={potentialPnl}
          onChange={(e) => setPotentialPnl(e.target.value.replace(/[^\d.-]/g, ""))}
        />
      </div>
      <TextInput
        aria-label="Reason missed"
        placeholder="Why was it missed? (e.g. hesitated on pullback)"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            onCancel();
          }
        }}
      />
      <div className="flex justify-end gap-2 pt-0.5">
        <Button variant="subtle" size="sm" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="gold" size="sm" disabled={!canSubmit} onClick={submit}>
          Log missed A+
        </Button>
      </div>
    </div>
  );
}
