"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LayoutGroup, motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { INSTRUMENTS, resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import {
  isSymbolAllowedForFirmScope,
  type FirmInstrumentScope,
} from "@/lib/backtesting/prop-challenge";
import type { AssetClass, InstrumentSpec } from "@/lib/backtesting/types";
import { CheckIcon, SearchIcon, XIcon } from "@/components/ui/icons";

type CategoryFilter = "all" | AssetClass;

const CATEGORIES: { id: CategoryFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "futures", label: "Futures" },
  { id: "forex", label: "Forex" },
  { id: "crypto", label: "Crypto" },
  { id: "stock", label: "Stocks" },
];

const ASSET_LABEL: Record<AssetClass, string> = {
  futures: "Futures",
  forex: "Forex",
  crypto: "Crypto",
  stock: "Stocks",
};

const POPULAR_SYMBOLS = ["NQ", "ES", "GC", "CL", "EURUSD", "BTCUSD"] as const;

/** Parent future symbol → Micro contract counterpart symbol. */
const PARENT_TO_MICRO: Record<string, string> = {
  NQ: "MNQ",
  ES: "MES",
  YM: "MYM",
  RTY: "M2K",
  GC: "MGC",
  CL: "MCL",
};

const MICRO_SYMBOLS = new Set(Object.values(PARENT_TO_MICRO));

/** Clean, human-readable names displayed without truncation. */
export const CLEAN_DISPLAY_NAMES: Record<string, string> = {
  NQ: "Nasdaq-100",
  ES: "S&P 500",
  YM: "Dow Jones",
  RTY: "Russell 2000",
  GC: "Gold",
  SI: "Silver",
  CL: "Crude Oil WTI",
  NG: "Natural Gas",
  HG: "Copper",
  ZB: "30-Year US Treasury Bond",
  ZN: "10-Year US Treasury Note",
  "6E": "Euro FX",
  "6B": "British Pound",
  "6J": "Japanese Yen",
};

interface InstrumentPickerProps {
  selected: string[];
  onChange: (next: string[]) => void;
  onRowPicked?: (next: string[]) => void;
  firmScope?: FirmInstrumentScope | null;
}

const PAGE_SIZE = 60;
const ROW_H = 56;
const LIST_VIEWPORT_HEIGHT = ROW_H * 4 + 8; // 224px + 8px padding = exact 4 rows without clipping

export function InstrumentPicker({
  selected,
  onChange,
  onRowPicked,
  firmScope = null,
}: InstrumentPickerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [catalogSymbols, setCatalogSymbols] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [microArmed, setMicroArmed] = useState<Record<string, boolean>>({});
  const [fadeBottom, setFadeBottom] = useState(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const reducedMotion = useReducedMotion();

  const allowMicro = firmScope ? firmScope.allowMicroToggle : true;

  const availableCategories = useMemo<{ id: CategoryFilter; label: string }[]>(() => {
    if (!firmScope) return CATEGORIES;
    if (firmScope.assetClasses.length <= 1) return [];
    return [
      { id: "all", label: "All" },
      ...firmScope.assetClasses.map((cls) => ({
        id: cls,
        label: firmScope.categoryLabels?.[cls] ?? ASSET_LABEL[cls],
      })),
    ];
  }, [firmScope]);

  // Keep selected category valid whenever the prop firm scope changes.
  useEffect(() => {
    if (availableCategories.length === 0) {
      setCategory("all");
      return;
    }
    if (!availableCategories.some((c) => c.id === category)) {
      setCategory("all");
    }
  }, [availableCategories, category]);

  // Merge any additional symbols from the live LSE catalog endpoint.
  useEffect(() => {
    const ctrl = new AbortController();
    fetch("/api/market-data/catalog", { signal: ctrl.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { symbols?: string[] } | null) => {
        if (!ctrl.signal.aborted && Array.isArray(data?.symbols)) {
          setCatalogSymbols(data.symbols);
        }
      })
      .catch(() => {});
    return () => {
      ctrl.abort();
    };
  }, []);

  // Reset pagination & keyboard highlight when filters change.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
    setActiveIndex(-1);
  }, [query, category, firmScope]);

  const allInstruments = useMemo<InstrumentSpec[]>(() => {
    const known = new Set<string>();
    for (const inst of INSTRUMENTS) {
      known.add(inst.symbol.toUpperCase());
      if (inst.providerSymbol) known.add(inst.providerSymbol.toUpperCase());
    }
    const extras: InstrumentSpec[] = [];
    for (const raw of catalogSymbols) {
      const up = raw.trim().toUpperCase();
      const compact = up.replace(/\//g, "");
      if (!up || known.has(up) || known.has(compact)) continue;
      known.add(up);
      known.add(compact);
      extras.push(resolveInstrumentSpec(up));
    }
    // Exclude standalone micro rows; micros are toggled inline inside parent futures rows.
    const merged = [...INSTRUMENTS, ...extras].filter((inst) => !MICRO_SYMBOLS.has(inst.symbol));
    if (!firmScope) return merged;
    return merged.filter((inst) => isSymbolAllowedForFirmScope(inst.symbol, firmScope));
  }, [catalogSymbols, firmScope]);

  const microBySymbol = useMemo(() => {
    const map = new Map<string, InstrumentSpec>();
    for (const inst of INSTRUMENTS) {
      if (MICRO_SYMBOLS.has(inst.symbol)) {
        map.set(inst.symbol, inst);
      }
    }
    return map;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allInstruments.filter((inst) => {
      if (category !== "all" && inst.assetClass !== category) return false;
      if (!q) return true;
      const cleanName = (CLEAN_DISPLAY_NAMES[inst.symbol] ?? inst.name).toLowerCase();
      const microSym = allowMicro ? PARENT_TO_MICRO[inst.symbol] : undefined;
      const microSpec = microSym ? microBySymbol.get(microSym) : undefined;
      const catLabel = (firmScope?.categoryLabels?.[inst.assetClass] ?? ASSET_LABEL[inst.assetClass]).toLowerCase();
      return (
        inst.symbol.toLowerCase().includes(q) ||
        cleanName.includes(q) ||
        inst.name.toLowerCase().includes(q) ||
        inst.exchange.toLowerCase().includes(q) ||
        catLabel.includes(q) ||
        (microSym ? microSym.toLowerCase().includes(q) : false) ||
        (microSpec ? microSpec.name.toLowerCase().includes(q) : false)
      );
    });
  }, [allInstruments, microBySymbol, query, category, allowMicro, firmScope]);

  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const remaining = filtered.length - visible.length;

  const updateScrollFades = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const canScroll = el.scrollHeight > el.clientHeight + 2;
    const hasMoreBelow =
      remaining > 0 || (canScroll && el.scrollTop + el.clientHeight < el.scrollHeight - 4);
    setFadeBottom(hasMoreBelow);
    // Progressively load more as user scrolls near bottom
    if (remaining > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - ROW_H * 2) {
      setVisibleCount((c) => c + PAGE_SIZE);
    }
  }, [remaining]);

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = 0;
    }
  }, [category, query]);

  useEffect(() => {
    updateScrollFades();
  }, [visible.length, query, category, updateScrollFades]);

  useEffect(() => {
    if (activeIndex >= 0 && rowRefs.current[activeIndex]) {
      rowRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
    }
  }, [activeIndex]);

  function toggleExact(symbol: string) {
    haptic.selection();
    const adding = !selected.includes(symbol);
    const next = adding
      ? [...selected, symbol]
      : selected.filter((x) => x !== symbol);
    onChange(next);
    if (adding && next.length > 0) {
      onRowPicked?.(next);
    }
  }

  function handleRowToggle(parentSymbol: string) {
    const microSym = allowMicro ? PARENT_TO_MICRO[parentSymbol] : undefined;
    if (!microSym) {
      toggleExact(parentSymbol);
      return;
    }

    const parentSelected = selected.includes(parentSymbol);
    const microSelected = selected.includes(microSym);
    const useMicro = microSelected || (!parentSelected && Boolean(microArmed[parentSymbol]));

    if (parentSelected) {
      toggleExact(parentSymbol);
    } else if (microSelected) {
      toggleExact(microSym);
    } else {
      toggleExact(useMicro ? microSym : parentSymbol);
    }
  }

  function handleMicroToggle(parentSymbol: string) {
    if (!allowMicro) return;
    const microSym = PARENT_TO_MICRO[parentSymbol];
    if (!microSym) return;
    haptic.selection();

    const parentSelected = selected.includes(parentSymbol);
    const microSelected = selected.includes(microSym);
    const currentlyMicro = microSelected || (!parentSelected && Boolean(microArmed[parentSymbol]));

    if (!currentlyMicro) {
      // Turn Micro ON: swap parent -> micro if parent selected, or select micro immediately.
      setMicroArmed((prev) => ({ ...prev, [parentSymbol]: true }));
      if (parentSelected) {
        const next = selected.filter((s) => s !== parentSymbol && s !== microSym);
        next.splice(selected.indexOf(parentSymbol), 0, microSym);
        onChange(next);
      } else if (!microSelected) {
        onChange([...selected, microSym]);
      }
    } else {
      // Turn Micro OFF: swap micro -> parent if micro was selected.
      setMicroArmed((prev) => ({ ...prev, [parentSymbol]: false }));
      if (microSelected) {
        const next = selected.filter((s) => s !== microSym && s !== parentSymbol);
        next.splice(selected.indexOf(microSym), 0, parentSymbol);
        onChange(next);
      }
    }
  }

  function handleKeyNavigation(e: React.KeyboardEvent<HTMLElement>) {
    if (visible.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev < visible.length - 1 ? prev + 1 : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev > 0 ? prev - 1 : visible.length - 1));
    } else if (e.key === "Enter") {
      const targetIndex = activeIndex >= 0 && activeIndex < visible.length ? activeIndex : 0;
      const target = visible[targetIndex];
      if (target) {
        e.preventDefault();
        handleRowToggle(target.symbol);
      }
    }
  }

  return (
    <div className="space-y-3">
      {/* Search bar */}
      <label className="eb-focus-within-ring flex h-11 w-full cursor-text items-center gap-2.5 rounded-[12px] bg-[var(--eb-bg-fill)] px-3.5 transition-colors hover:bg-[var(--eb-bg-fill-hover)]">
        <span className="sr-only">Search instruments</span>
        <SearchIcon
          className="h-4 w-4 shrink-0 text-[var(--eb-text-tertiary)]"
          strokeWidth={1.5}
        />
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              if (query) {
                e.preventDefault();
                setQuery("");
              } else {
                inputRef.current?.blur();
              }
              return;
            }
            handleKeyNavigation(e);
          }}
          placeholder={
            firmScope
              ? `Search ${firmScope.summaryLabel.toLowerCase()}`
              : "Search instruments"
          }
          aria-controls="eb-instrument-listbox"
          className="min-w-0 flex-1 bg-transparent text-[14px] font-normal text-[var(--eb-text-primary)] placeholder:text-[var(--eb-text-tertiary)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            aria-label="Clear search"
            className="eb-interactive eb-focus-ring flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[var(--eb-text-tertiary)] hover:bg-[var(--eb-bg-fill-hover)] hover:text-[var(--eb-text-primary)]"
          >
            <XIcon className="h-3.5 w-3.5" strokeWidth={1.5} />
          </button>
        )}
      </label>

      {/* Apple segmented category control (hidden when firm only trades a single asset class) */}
      {availableCategories.length > 1 && (
        <LayoutGroup id="eb-instrument-categories">
          <div
            role="tablist"
            aria-label="Instrument category"
            className="inline-flex w-full items-center rounded-full bg-[var(--eb-bg-fill)] p-1"
          >
            {availableCategories.map((cat) => {
              const active = category === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    haptic.selection();
                    setCategory(cat.id);
                  }}
                  className={cn(
                    "eb-interactive eb-focus-ring relative z-10 flex h-9 flex-1 items-center justify-center rounded-full px-2 text-[12.5px] font-medium whitespace-nowrap",
                    active
                      ? "text-[var(--eb-text-primary)]"
                      : "text-[var(--eb-text-secondary)] hover:text-[var(--eb-text-primary)]",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="eb-cat-pill"
                      transition={
                        reducedMotion
                          ? { duration: 0 }
                          : { duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }
                      }
                      className="absolute inset-0 -z-10 rounded-full bg-[var(--eb-bg-elevated)] shadow-[0_1px_4px_rgba(0,0,0,0.28)]"
                    />
                  )}
                  {cat.label}
                </button>
              );
            })}
          </div>
        </LayoutGroup>
      )}

      {/* Single-column 4-row scroll-snap viewport (232px) with bottom fade only */}
      <div
        ref={listRef}
        id="eb-instrument-listbox"
        role="listbox"
        aria-label="Instruments"
        aria-multiselectable="true"
        tabIndex={0}
        onScroll={updateScrollFades}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setActiveIndex(-1);
            return;
          }
          handleKeyNavigation(e);
        }}
        data-fade-top="false"
        data-fade-bottom={fadeBottom}
        style={{ height: LIST_VIEWPORT_HEIGHT }}
        className="eb-scroll-mask eb-focus-ring snap-y snap-mandatory overflow-y-auto rounded-[12px] py-1"
      >
        {filtered.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-[14px] font-normal text-[var(--eb-text-secondary)]">
              No instruments found
            </p>
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery("");
                  setCategory("all");
                }}
                className="eb-interactive eb-focus-ring min-h-[40px] rounded-full px-4 text-[13px] font-medium text-[var(--eb-accent-text)] hover:bg-[var(--eb-accent-tint)]"
              >
                Clear filter
              </button>
            )}
          </div>
        ) : (
          <div>
            {visible.map((inst, index) => {
              const microSym = allowMicro ? PARENT_TO_MICRO[inst.symbol] : undefined;
              const parentSelected = selected.includes(inst.symbol);
              const microSelected = microSym ? selected.includes(microSym) : false;
              const isSelected = parentSelected || microSelected;
              const isMicroOn = Boolean(
                microSym && (microSelected || (!parentSelected && microArmed[inst.symbol])),
              );
              const isHighlighted = index === activeIndex;
              const displayName = CLEAN_DISPLAY_NAMES[inst.symbol] ?? inst.name;
              const prevInst = index > 0 ? visible[index - 1] : null;
              const prevMicro = prevInst && allowMicro ? PARENT_TO_MICRO[prevInst.symbol] : undefined;
              const prevSelected = Boolean(
                prevInst && (selected.includes(prevInst.symbol) || (prevMicro && selected.includes(prevMicro))),
              );
              const showDivider = index > 0 && !isSelected && !prevSelected;

              return (
                <div
                  key={inst.symbol}
                  ref={(el) => {
                    rowRefs.current[index] = el;
                  }}
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setActiveIndex(index);
                    handleRowToggle(inst.symbol);
                  }}
                  onMouseEnter={() => setActiveIndex(index)}
                  className={cn(
                    "eb-interactive group relative flex h-[56px] shrink-0 snap-start cursor-pointer items-center justify-between gap-3 rounded-[12px] px-3.5 select-none active:scale-[0.99]",
                    isSelected
                      ? "bg-[var(--eb-accent-tint)] hover:bg-[var(--eb-accent-tint-hover)]"
                      : isHighlighted
                        ? "bg-[var(--eb-bg-fill)]"
                        : "hover:bg-[var(--eb-bg-fill)]",
                  )}
                >
                  {showDivider && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-x-4 top-0 h-px bg-[var(--eb-hairline)]"
                    />
                  )}

                  {/* Left: bold mono ticker (+ active micro ticker) + clean full name + hover-only exchange */}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <span
                        className={cn(
                          "shrink-0 font-mono text-[14px] font-semibold tracking-[-0.01em]",
                          isSelected
                            ? "text-[var(--eb-accent-text)]"
                            : "text-[var(--eb-text-primary)]",
                        )}
                      >
                        {inst.symbol}
                      </span>
                      {isMicroOn && microSym && (
                        <span className="shrink-0 font-mono text-[11.5px] font-medium text-[var(--eb-accent-text)]">
                          {microSym}
                        </span>
                      )}
                      <span className="truncate text-[13.5px] font-normal text-[var(--eb-text-secondary)]">
                        {displayName}
                      </span>
                    </div>
                    <span className="block h-0 overflow-hidden text-[10.5px] font-medium tracking-[0.04em] text-[var(--eb-text-tertiary)] uppercase opacity-0 transition-opacity duration-150 group-hover:h-auto group-hover:opacity-100">
                      {inst.exchange}
                    </span>
                  </div>

                  {/* Right: compact 28x16 iOS Micro switch (only if micro contract exists) + gold selection check */}
                  <div className="flex shrink-0 items-center gap-3">
                    {microSym && (
                      <div
                        className="inline-flex items-center gap-1.5"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleMicroToggle(inst.symbol);
                        }}
                      >
                        <span className="text-[11px] font-medium text-[var(--eb-text-tertiary)]">
                          Micro
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={isMicroOn}
                          aria-label={`Micro contract ${microSym} for ${inst.symbol}`}
                          className={cn(
                            "eb-interactive eb-focus-ring relative h-4 w-7 rounded-full transition-colors duration-200 after:absolute after:-inset-y-2 after:-inset-x-1",
                            isMicroOn
                              ? "bg-[var(--eb-accent)]"
                              : "bg-white/[0.16] in-[[data-theme='light']]:bg-black/[0.16]",
                          )}
                        >
                          <span
                            className={cn(
                              "absolute top-[2px] h-3 w-3 rounded-full bg-white shadow-xs transition-all duration-200",
                              isMicroOn ? "left-[14px]" : "left-[2px]",
                            )}
                          />
                        </button>
                      </div>
                    )}

                    <span className="flex h-5 w-5 items-center justify-center">
                      {isSelected && (
                        <CheckIcon
                          className="eb-check-in h-4 w-4 text-[var(--eb-accent)]"
                          strokeWidth={1.75}
                        />
                      )}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
