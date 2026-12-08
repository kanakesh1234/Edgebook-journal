"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { INSTRUMENTS, resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import type { AssetClass, InstrumentSpec } from "@/lib/backtesting/types";
import { CheckIcon, SearchIcon, XIcon } from "@/components/ui/icons";
import "@/components/lessons/lessons.css";
import "@/components/lab/lab.css";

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

interface InstrumentPickerProps {
  selected: string[];
  onChange: (next: string[]) => void;
}

const PAGE_SIZE = 48;

export function InstrumentPicker({ selected, onChange }: InstrumentPickerProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [catalogSymbols, setCatalogSymbols] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const inputRef = useRef<HTMLInputElement>(null);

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

  // Reset pagination whenever the user changes the search query or asset class filter.
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, category]);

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
    return [...INSTRUMENTS, ...extras];
  }, [catalogSymbols]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allInstruments.filter((inst) => {
      if (category !== "all" && inst.assetClass !== category) return false;
      if (!q) return true;
      return (
        inst.symbol.toLowerCase().includes(q) ||
        inst.name.toLowerCase().includes(q) ||
        inst.exchange.toLowerCase().includes(q) ||
        ASSET_LABEL[inst.assetClass].toLowerCase().includes(q)
      );
    });
  }, [allInstruments, query, category]);

  const visible = useMemo(() => filtered.slice(0, visibleCount), [filtered, visibleCount]);
  const remaining = filtered.length - visible.length;

  function toggle(symbol: string) {
    haptic.selection();
    onChange(
      selected.includes(symbol)
        ? selected.filter((x) => x !== symbol)
        : [...selected, symbol],
    );
  }

  return (
    <div className="space-y-3">
      {/* Selected pairs strip */}
      {selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selected.map((sym) => (
            <button
              key={sym}
              type="button"
              onClick={() => toggle(sym)}
              aria-label={`Remove ${sym}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gradient-to-b from-gold-strong to-gold-deep px-3.5 text-[13px] font-semibold text-on-gold shadow-[0_6px_14px_-6px_var(--gold-strong),inset_0_1px_0_rgb(255_255_255/0.28)] transition-transform active:scale-[0.96]"
            >
              <span className="font-mono">{sym}</span>
              <XIcon className="h-3 w-3 opacity-80" />
            </button>
          ))}
          {selected.length > 1 && (
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                onChange([]);
              }}
              className="px-2 py-1 text-[12px] font-medium text-muted transition-colors hover:text-ink"
            >
              Clear all
            </button>
          )}
        </div>
      )}

      {/* Apple-style search box (.sf) */}
      <label className="sf w-full">
        <span className="sr-only">Search trading pairs</span>
        <SearchIcon className="h-[17px] w-[17px] text-faint" />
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
              if (query) setQuery("");
              else inputRef.current?.blur();
            } else if (e.key === "Enter" && filtered.length > 0) {
              e.preventDefault();
              toggle(filtered[0].symbol);
            }
          }}
          placeholder={`Search ${allInstruments.length} pairs (NQ, EURUSD, XAUUSD, BTCUSD…)`}
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="sf-clear"
          >
            <XIcon className="h-3 w-3" />
          </button>
        ) : null}
      </label>

      {/* Asset class filter pills */}
      <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Asset class">
        {CATEGORIES.map((cat) => {
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-on={active ? "true" : undefined}
              onClick={() => {
                haptic.selection();
                setCategory(cat.id);
              }}
              className="sf-btn !h-8 !px-3 !text-[12.5px]"
            >
              {cat.label}
            </button>
          );
        })}
      </div>

      {/* Premium Apple-style card grid (.lab-portal) */}
      <div className="max-h-[300px] overflow-y-auto pr-1">
        {filtered.length === 0 ? (
          <div className="rounded-[20px] border border-line bg-raised px-4 py-8 text-center text-[13.5px] text-muted">
            No pairs match &ldquo;{query.trim()}&rdquo;
          </div>
        ) : (
          <div className="space-y-2.5">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {visible.map((inst) => {
                const on = selected.includes(inst.symbol);
                return (
                  <button
                    key={inst.symbol}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(inst.symbol)}
                    className={cn(
                      "lab-portal !animate-none group relative w-full overflow-hidden !rounded-[20px] px-4 py-3 text-left",
                      on && "!border-gold/60 !bg-gold/[0.08]",
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[14.5px] font-semibold tracking-[-0.01em] text-ink">
                            {inst.symbol}
                          </span>
                          <span className="rounded-full bg-ink/[0.06] px-2 py-0.5 text-[10.5px] font-medium text-muted">
                            {inst.exchange}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-[12.5px] text-muted">
                          {inst.name}
                        </p>
                      </div>
                      <span
                        className={cn(
                          "grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-colors",
                          on
                            ? "border-gold-deep bg-gradient-to-b from-gold-strong to-gold-deep text-on-gold"
                            : "border-line bg-raised text-transparent group-hover:border-line-strong",
                        )}
                        aria-hidden
                      >
                        <CheckIcon className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            {remaining > 0 && (
              <button
                type="button"
                onClick={() => {
                  haptic.selection();
                  setVisibleCount((count) => count + PAGE_SIZE);
                }}
                className="w-full rounded-[14px] border border-line bg-raised px-4 py-2 text-[12.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                Show {Math.min(PAGE_SIZE, remaining)} more ({remaining.toLocaleString()} remaining)
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
