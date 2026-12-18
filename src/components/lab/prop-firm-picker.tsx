"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, LayoutGroup, motion, useReducedMotion, type Variants } from "motion/react";
import {
  PROP_FIRMS,
  presetsForFirm,
  type PlanTrack,
  type PropFirmMeta,
  type PropPreset,
} from "@/lib/prop-presets";
import {
  firmMatchesInstrumentScope,
  type PropMarketScope,
} from "@/lib/backtesting/prop-challenge";
import type { Challenge } from "@/lib/types";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { CheckIcon, SearchIcon, XIcon } from "@/components/ui/icons";
import { FirmLogo } from "./firm-logo";

export type MarketFilter = "futures" | "cfd" | "perps" | "all";

export interface FirmCardSummary {
  plans: string[];
  sizeRange: string;
  drawdownLabel: string;
  dailyLossRange: string;
  minDaysRange: string;
}

export interface ParsedPlanInfo {
  family: string;
  subLabel: string | null;
  isConsistencyAddon: boolean;
  addonConsistencyPct: number | null;
}

export interface PlanFamilyGroup {
  key: string;
  family: string;
  primaryTrack: PlanTrack;
  hasMultipleTracks: boolean;
  hasConsistencyVariants: boolean;
  subVariants: Array<{
    key: string;
    label: string;
    track: PlanTrack;
    basePresets: PropPreset[];
    addonOptions: Array<{ pct: number; presets: PropPreset[] }>;
  }>;
}

export const compactUsd = (n: number): string => {
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 1000 && abs % 1000 === 0) return `${sign}$${abs / 1000}K`;
  if (abs >= 1000 && (abs * 2) % 1000 === 0) return `${sign}$${(abs / 1000).toFixed(1)}K`;
  return `${sign}$${abs.toLocaleString("en-US")}`;
};

export function parsePlanVariant(preset: PropPreset, firmPlanNames: Set<string>): ParsedPlanInfo {
  let raw = preset.planName.trim();
  let isConsistencyAddon = false;
  let addonConsistencyPct: number | null = null;

  const parenMatch = raw.match(/\s*\((\d+)%\s+consistency(?:\s+add-on)?\)\s*$/i);
  if (parenMatch) {
    isConsistencyAddon = true;
    addonConsistencyPct = Number(parenMatch[1]) || preset.consistencyLimitPct;
    raw = raw.slice(0, parenMatch.index).trim();
  } else if (/\s+Consistency\s*$/i.test(raw)) {
    const baseCandidate = raw.replace(/\s+Consistency\s*$/i, "").trim();
    if (firmPlanNames.has(baseCandidate)) {
      isConsistencyAddon = true;
      addonConsistencyPct = preset.consistencyLimitPct;
      raw = baseCandidate;
    }
  }

  let family = raw;
  let subLabel: string | null = null;

  const phaseMatch = raw.match(
    /^(.+?)\s+(Phase\s+\d+|Step\s+\d+|Funded|Challenge|Verification|FTMO Account|Pro Trader)$/i,
  );
  if (phaseMatch && phaseMatch[1].trim().length >= 2) {
    family = phaseMatch[1].trim();
    subLabel = phaseMatch[2].trim();
  } else {
    const ddMatch = raw.match(/^(.+?)\s+(EOD|Intraday)$/i);
    if (ddMatch && ddMatch[1].trim().length >= 3) {
      const base = ddMatch[1].trim();
      const hasSibling =
        firmPlanNames.has(base) ||
        (firmPlanNames.has(`${base} EOD`) && firmPlanNames.has(`${base} Intraday`));
      if (hasSibling) {
        family = base;
        subLabel = ddMatch[2];
      }
    }
  }

  return { family, subLabel, isConsistencyAddon, addonConsistencyPct };
}

export function summarizeFirm(firmId: string): FirmCardSummary {
  const presets = presetsForFirm(firmId);
  const rawNames = new Set(presets.map((p) => p.planName.trim()));
  const planSet = new Set<string>();
  let minSize = Infinity;
  let maxSize = 0;
  let minDll = Infinity;
  let maxDll = 0;
  let minDays = Infinity;
  let maxDays = 0;
  const ddModes = new Set<string>();

  for (const p of presets) {
    planSet.add(parsePlanVariant(p, rawNames).family);
    if (p.startingBalance < minSize) minSize = p.startingBalance;
    if (p.startingBalance > maxSize) maxSize = p.startingBalance;
    if (p.drawdownMode === "static") ddModes.add("Static");
    else if (p.trailingBasis === "eod") ddModes.add("EOD");
    else ddModes.add("Intraday");
    if (p.dailyLossLimit != null && p.dailyLossLimit > 0) {
      if (p.dailyLossLimit < minDll) minDll = p.dailyLossLimit;
      if (p.dailyLossLimit > maxDll) maxDll = p.dailyLossLimit;
    }
    if (p.minTradingDays != null && p.minTradingDays > 0) {
      if (p.minTradingDays < minDays) minDays = p.minTradingDays;
      if (p.minTradingDays > maxDays) maxDays = p.minTradingDays;
    }
  }

  const sizeRange =
    minSize === Infinity
      ? "Custom"
      : minSize === maxSize
        ? compactUsd(minSize)
        : `${compactUsd(minSize)}–${compactUsd(maxSize)}`;
  const dailyLossRange =
    minDll === Infinity
      ? "None"
      : minDll === maxDll
        ? compactUsd(minDll)
        : `${compactUsd(minDll)}–${compactUsd(maxDll)}`;
  const minDaysRange =
    minDays === Infinity ? "None" : minDays === maxDays ? `${minDays}d` : `${minDays}–${maxDays}d`;

  return {
    plans: [...planSet],
    sizeRange,
    drawdownLabel: [...ddModes].slice(0, 2).join(" · ") || "Trailing",
    dailyLossRange,
    minDaysRange,
  };
}

export function buildPlanFamilies(firmId: string): PlanFamilyGroup[] {
  const presets = presetsForFirm(firmId);
  const nameSet = new Set(presets.map((p) => p.planName.trim()));

  type SubBucket = {
    key: string;
    track: PlanTrack;
    subLabel: string | null;
    basePresets: PropPreset[];
    addonMap: Map<number, PropPreset[]>;
  };
  type FamilyBucket = {
    family: string;
    tracks: Set<PlanTrack>;
    subs: Map<string, SubBucket>;
  };

  const famMap = new Map<string, FamilyBucket>();
  for (const p of presets) {
    const parsed = parsePlanVariant(p, nameSet);
    let fam = famMap.get(parsed.family);
    if (!fam) {
      fam = { family: parsed.family, tracks: new Set<PlanTrack>(), subs: new Map() };
      famMap.set(parsed.family, fam);
    }
    fam.tracks.add(p.planTrack);

    const subKey = `${p.planTrack}::${parsed.subLabel ?? ""}`;
    let sub = fam.subs.get(subKey);
    if (!sub) {
      sub = {
        key: subKey,
        track: p.planTrack,
        subLabel: parsed.subLabel,
        basePresets: [],
        addonMap: new Map(),
      };
      fam.subs.set(subKey, sub);
    }

    if (parsed.isConsistencyAddon) {
      const pct = parsed.addonConsistencyPct ?? p.consistencyLimitPct ?? 0;
      const list = sub.addonMap.get(pct) ?? [];
      list.push(p);
      sub.addonMap.set(pct, list);
    } else {
      sub.basePresets.push(p);
    }
  }

  return [...famMap.values()].map((fam) => {
    const multiTrack = fam.tracks.size > 1;
    const subVariants = [...fam.subs.values()].map((sub) => {
      const trackTag =
        sub.track === "instant" ? "Instant" : sub.track === "funded" ? "Funded" : "Evaluation";
      let label = sub.subLabel ?? trackTag;
      if (sub.subLabel && multiTrack) {
        const impliesStage = /funded|account|pro trader/i.test(sub.subLabel);
        if (!impliesStage) {
          label = `${sub.track === "evaluation" ? "Eval" : trackTag} · ${sub.subLabel}`;
        }
      }
      const addonOptions = [...sub.addonMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([pct, items]) => ({ pct, presets: items }));
      return {
        key: sub.key,
        label,
        track: sub.track,
        basePresets: sub.basePresets,
        addonOptions,
      };
    });
    const primaryTrack: PlanTrack = fam.tracks.has("evaluation")
      ? "evaluation"
      : fam.tracks.has("funded")
        ? "funded"
        : "instant";
    return {
      key: fam.family,
      family: fam.family,
      primaryTrack,
      hasMultipleTracks: multiTrack,
      hasConsistencyVariants: subVariants.some((s) => s.addonOptions.length > 0),
      subVariants,
    };
  });
}

const EASE_OUT = [0.2, 0.8, 0.2, 1] as const;

const gridContainerVariants: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.015, delayChildren: 0.02 } },
};

const gridItemVariants: Variants = {
  hidden: { opacity: 0, y: 6 },
  show: { opacity: 1, y: 0, transition: { duration: 0.18, ease: EASE_OUT } },
};

export interface PropFirmPickerModalProps {
  open: boolean;
  onClose: () => void;
  selectedFirmId: string | null;
  onSelectFirm: (firmId: string) => void;
  existingChallenges?: Challenge[];
  instrumentScope?: PropMarketScope;
  secondaryActions?: ReactNode;
}

/**
 * Compact Apple-style firm picker sheet/popover reusing PROP_FIRMS + FirmLogo.
 * Used by Backtesting New replay ("picker" mode) cleanly without duplicating firm data.
 */
export function PropFirmPickerModal({
  open,
  onClose,
  selectedFirmId,
  onSelectFirm,
  existingChallenges = [],
  instrumentScope = "all",
  secondaryActions,
}: PropFirmPickerModalProps) {
  const reduce = useReducedMotion();
  const [search, setSearch] = useState("");
  const [marketFilter, setMarketFilter] = useState<MarketFilter>(
    instrumentScope === "all" ? "futures" : instrumentScope,
  );
  const [activeIdx, setActiveIdx] = useState(-1);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<(HTMLButtonElement | null)[]>([]);

  // Reset filter to match instrument scope whenever opened.
  useEffect(() => {
    if (!open) return;
    setSearch("");
    setActiveIdx(-1);
    setMarketFilter(instrumentScope === "all" ? "futures" : instrumentScope);
    const t = setTimeout(() => searchRef.current?.focus({ preventScroll: true }), 40);
    return () => clearTimeout(t);
  }, [open, instrumentScope]);

  // Esc to close, `/` to focus search, Arrow keys + Enter to navigate
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (search) setSearch("");
        else onClose();
        return;
      }
      if (e.key === "/") {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== "INPUT" && tag !== "TEXTAREA") {
          e.preventDefault();
          searchRef.current?.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, search, onClose]);

  const scopedFirms = useMemo(
    () => PROP_FIRMS.filter((f) => firmMatchesInstrumentScope(f, instrumentScope)),
    [instrumentScope],
  );

  const firmSummaries = useMemo(() => {
    const map = new Map<string, FirmCardSummary>();
    for (const f of scopedFirms) map.set(f.id, summarizeFirm(f.id));
    return map;
  }, [scopedFirms]);

  const userFirmCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of existingChallenges) {
      if (c.firmId) map.set(c.firmId, (map.get(c.firmId) ?? 0) + 1);
    }
    return map;
  }, [existingChallenges]);

  const marketCounts = useMemo(
    () => ({
      futures: scopedFirms.filter((f) => f.markets.includes("futures")).length,
      cfd: scopedFirms.filter((f) => f.markets.includes("cfd")).length,
      perps: scopedFirms.filter((f) => f.markets.includes("perps")).length,
      all: scopedFirms.length,
    }),
    [scopedFirms],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedFirms.filter((f) => {
      if (marketFilter !== "all" && !f.markets.includes(marketFilter)) return false;
      if (!q) return true;
      const summary = firmSummaries.get(f.id);
      return (
        f.name.toLowerCase().includes(q) ||
        f.website.toLowerCase().includes(q) ||
        (summary?.plans.some((p) => p.toLowerCase().includes(q)) ?? false)
      );
    });
  }, [scopedFirms, search, marketFilter, firmSummaries]);

  const { yourFirms, restFirms } = useMemo(() => {
    const mine: PropFirmMeta[] = [];
    const rest: PropFirmMeta[] = [];
    for (const f of filtered) {
      if ((userFirmCounts.get(f.id) ?? 0) > 0) mine.push(f);
      else rest.push(f);
    }
    mine.sort((a, b) => a.name.localeCompare(b.name));
    rest.sort((a, b) => a.name.localeCompare(b.name));
    return { yourFirms: mine, restFirms: rest };
  }, [filtered, userFirmCounts]);

  const flatList = useMemo(() => [...yourFirms, ...restFirms], [yourFirms, restFirms]);

  useEffect(() => {
    if (activeIdx >= 0 && rowRefs.current[activeIdx]) {
      rowRefs.current[activeIdx]?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIdx]);

  function handleKeyNavigation(e: React.KeyboardEvent<HTMLElement>) {
    if (flatList.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (i < flatList.length - 1 ? i + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (i > 0 ? i - 1 : flatList.length - 1));
    } else if (e.key === "Enter") {
      const target = flatList[activeIdx >= 0 ? activeIdx : 0];
      if (target) {
        e.preventDefault();
        haptic.selection();
        onSelectFirm(target.id);
        onClose();
      }
    }
  }

  const tabs = (
    [
      { id: "futures" as const, label: "Futures", count: marketCounts.futures },
      { id: "cfd" as const, label: "Forex", count: marketCounts.cfd },
      { id: "perps" as const, label: "Perps", count: marketCounts.perps },
      { id: "all" as const, label: "All", count: marketCounts.all },
    ]
  ).filter((t) => t.id === "all" || t.count > 0);

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.18, ease: EASE_OUT }}
            onClick={onClose}
            className="fixed inset-0 bg-black/55 backdrop-blur-md"
          />

          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Choose your prop firm"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.985 }}
            transition={{ duration: reduce ? 0 : 0.18, ease: EASE_OUT }}
            onKeyDown={handleKeyNavigation}
            className="eb-screen relative z-10 flex max-h-[min(640px,calc(100dvh-32px))] w-full max-w-[520px] flex-col overflow-hidden rounded-[20px] bg-[var(--eb-bg-elevated)]/95 shadow-[var(--eb-shadow-popover)] backdrop-blur-2xl ring-1 ring-inset ring-[var(--eb-hairline-strong)]"
          >
            {/* Header + Search + Market Tabs */}
            <div className="space-y-3 border-b border-[var(--eb-hairline)] px-5 pt-5 pb-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--eb-text-primary)]">
                    Choose your firm
                  </h2>
                  {instrumentScope !== "all" && (
                    <p className="mt-0.5 text-[12px] font-normal text-[var(--eb-text-secondary)]">
                      Filtered to{" "}
                      {instrumentScope === "futures"
                        ? "futures"
                        : instrumentScope === "cfd"
                          ? "forex"
                          : "crypto perps"}{" "}
                      firms matching your instrument
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close firm picker"
                  className="eb-interactive eb-focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[var(--eb-bg-fill)] text-[var(--eb-text-secondary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                >
                  <XIcon className="h-4 w-4" strokeWidth={1.5} />
                </button>
              </div>

              {/* Search bar with `/` shortcut hint */}
              <label className="eb-focus-within-ring flex h-11 w-full cursor-text items-center gap-2.5 rounded-[12px] bg-[var(--eb-bg-fill)] px-3.5 transition-colors hover:bg-[var(--eb-bg-fill-hover)]">
                <span className="sr-only">Search prop firms</span>
                <SearchIcon className="h-4 w-4 shrink-0 text-[var(--eb-text-tertiary)]" strokeWidth={1.5} />
                <input
                  ref={searchRef}
                  type="text"
                  inputMode="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  spellCheck={false}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setActiveIdx(0);
                  }}
                  placeholder={`Search ${scopedFirms.length} firms`}
                  className="min-w-0 flex-1 bg-transparent text-[14px] text-[var(--eb-text-primary)] placeholder:text-[var(--eb-text-tertiary)]"
                />
                {search ? (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearch("");
                      searchRef.current?.focus();
                    }}
                    className="eb-focus-ring grid h-7 w-7 place-items-center rounded-full text-[var(--eb-text-tertiary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
                  >
                    <XIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
                  </button>
                ) : (
                  <kbd
                    aria-hidden
                    className="hidden rounded-[6px] bg-[var(--eb-bg-elevated)] px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--eb-text-tertiary)] ring-1 ring-inset ring-[var(--eb-hairline)] sm:inline-block"
                  >
                    /
                  </kbd>
                )}
              </label>

              {/* Market filter segmented control with counts */}
              {tabs.length > 1 && (
                <LayoutGroup id="eb-picker-markets">
                  <div
                    role="tablist"
                    aria-label="Market filter"
                    className="inline-flex w-full items-center rounded-full bg-[var(--eb-bg-fill)] p-1"
                  >
                    {tabs.map((tab) => {
                      const active = marketFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => {
                            haptic.selection();
                            setMarketFilter(tab.id);
                            setActiveIdx(-1);
                          }}
                          className={cn(
                            "eb-interactive eb-focus-ring relative z-10 flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-[12.5px] font-medium whitespace-nowrap",
                            active
                              ? "text-[var(--eb-text-primary)]"
                              : "text-[var(--eb-text-secondary)] hover:text-[var(--eb-text-primary)]",
                          )}
                        >
                          {active && (
                            <motion.span
                              layoutId="eb-picker-market-pill"
                              transition={reduce ? { duration: 0 } : { duration: 0.2, ease: EASE_OUT }}
                              className="absolute inset-0 -z-10 rounded-full bg-[var(--eb-bg-elevated)] shadow-[0_1px_3px_rgba(0,0,0,0.22),0_0_0_0.5px_var(--eb-hairline-strong)]"
                            />
                          )}
                          <span>{tab.label}</span>
                          <span className="text-[11px] font-normal text-[var(--eb-text-tertiary)] tabular-nums">
                            {tab.count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </LayoutGroup>
              )}
            </div>

            {/* Firm list */}
            <div className="eb-scroll-mask flex-1 overflow-y-auto px-3 py-3">
              {flatList.length === 0 ? (
                <div className="flex min-h-[180px] flex-col items-center justify-center gap-2 px-4 py-8 text-center">
                  <p className="text-[14px] text-[var(--eb-text-secondary)]">
                    No matching firms
                  </p>
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="eb-focus-ring min-h-[44px] rounded-full px-4 text-[13px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)]"
                    >
                      Clear search
                    </button>
                  )}
                </div>
              ) : (
                <motion.div
                  variants={reduce ? undefined : gridContainerVariants}
                  initial="hidden"
                  animate="show"
                  className="space-y-4 px-1"
                >
                  {yourFirms.length > 0 && (
                    <div className="space-y-1">
                      <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]">
                        Your firms
                      </p>
                      {yourFirms.map((f, i) => {
                        const globalIndex = i;
                        const summary = firmSummaries.get(f.id);
                        const planCount = summary?.plans.length ?? 0;
                        const acctCount = userFirmCounts.get(f.id) ?? 0;
                        const selected = selectedFirmId === f.id;
                        const metaText = `${acctCount} account${acctCount === 1 ? "" : "s"}${summary?.sizeRange ? ` · ${summary.sizeRange}` : ""}`;

                        return (
                          <FirmPickerRow
                            key={f.id}
                            refCallback={(el) => {
                              rowRefs.current[globalIndex] = el;
                            }}
                            firm={f}
                            metaText={metaText}
                            planCount={planCount}
                            selected={selected}
                            highlighted={activeIdx === globalIndex}
                            onHover={() => setActiveIdx(globalIndex)}
                            onSelect={() => {
                              haptic.selection();
                              onSelectFirm(f.id);
                              onClose();
                            }}
                          />
                        );
                      })}
                    </div>
                  )}

                  {restFirms.length > 0 && (
                    <div className="space-y-1">
                      {yourFirms.length > 0 && (
                        <p className="px-2 pb-1 text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--eb-text-tertiary)]">
                          All firms · A–Z
                        </p>
                      )}
                      {restFirms.map((f, i) => {
                        const globalIndex = yourFirms.length + i;
                        const summary = firmSummaries.get(f.id);
                        const planCount = summary?.plans.length ?? 0;
                        const selected = selectedFirmId === f.id;
                        const metaText = summary?.sizeRange
                          ? `${summary.sizeRange}${planCount ? ` · ${planCount} ${planCount === 1 ? "plan" : "plans"}` : ""}`
                          : `${planCount} plans`;

                        return (
                          <FirmPickerRow
                            key={f.id}
                            refCallback={(el) => {
                              rowRefs.current[globalIndex] = el;
                            }}
                            firm={f}
                            metaText={metaText}
                            planCount={planCount}
                            selected={selected}
                            highlighted={activeIdx === globalIndex}
                            onHover={() => setActiveIdx(globalIndex)}
                            onSelect={() => {
                              haptic.selection();
                              onSelectFirm(f.id);
                              onClose();
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                </motion.div>
              )}
            </div>

            {secondaryActions && (
              <div className="border-t border-[var(--eb-hairline)] px-4 py-2.5">
                {secondaryActions}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

function FirmPickerRow({
  firm,
  metaText,
  selected,
  highlighted,
  refCallback,
  onHover,
  onSelect,
}: {
  firm: PropFirmMeta;
  metaText: string;
  planCount: number;
  selected: boolean;
  highlighted: boolean;
  refCallback: (el: HTMLButtonElement | null) => void;
  onHover: () => void;
  onSelect: () => void;
}) {
  return (
    <motion.button
      ref={refCallback}
      type="button"
      variants={gridItemVariants}
      onClick={onSelect}
      onMouseEnter={onHover}
      aria-selected={selected}
      className={cn(
        "eb-interactive eb-focus-ring flex min-h-[54px] w-full items-center justify-between gap-3 rounded-[12px] px-3 py-2 text-left",
        selected
          ? "bg-[var(--eb-accent-tint)]"
          : highlighted
            ? "bg-[var(--eb-bg-fill)]"
            : "hover:bg-[var(--eb-bg-fill)]",
      )}
    >
      <div className="flex min-w-0 items-center gap-3">
        <FirmLogo firm={firm} size="sm" className="rounded-[10px]" />
        <div className="min-w-0">
          <p
            className={cn(
              "truncate text-[14.5px] font-medium",
              selected ? "text-[var(--eb-accent-text)]" : "text-[var(--eb-text-primary)]",
            )}
          >
            {firm.name}
          </p>
          <p className="truncate text-[12px] font-normal text-[var(--eb-text-secondary)] tabular-nums">
            {metaText}
          </p>
        </div>
      </div>

      {selected && (
        <CheckIcon
          className="eb-check-in h-4 w-4 shrink-0 text-[var(--eb-accent)]"
          strokeWidth={1.75}
        />
      )}
    </motion.button>
  );
}
