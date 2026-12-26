"use client";

import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { sortEntriesChronologically, type StatUnit } from "@/lib/stats";
import { formatSignedMoney } from "@/lib/format";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import { SearchIcon, XIcon } from "@/components/ui/icons";
import { Sparkline } from "@/components/charts/sparkline";
import "@/components/lessons/lessons.css";

const IOS_EASE = [0.32, 0.72, 0, 1] as const;

type TagCategory = "all" | "setup" | "feeling" | "mistake";
type SortKey = "net" | "avgR" | "winRate" | "trades" | "name";
type SortDir = "asc" | "desc";

const FILTERS: { id: TagCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "setup", label: "Setups" },
  { id: "feeling", label: "Feelings" },
  { id: "mistake", label: "Mistakes" },
];

interface TagRow {
  id: string;
  label: string;
  category: Exclude<TagCategory, "all">;
  trades: number;
  wins: number;
  losses: number;
  winRate: number;
  netPnl: number;
  totalR: number;
  avgPnl: number;
  avgR: number | null;
  curveUsd: number[];
  curveR: number[];
}

function fmtR(v: number): string {
  const sign = v > 0 ? "+" : v < 0 ? "\u2212" : "";
  return `${sign}${Math.abs(v).toFixed(2)}R`;
}

function humanizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

function extractEntryTags(entry: JournalEntry): Array<{ label: string; category: Exclude<TagCategory, "all"> }> {
  const found: Array<{ label: string; category: Exclude<TagCategory, "all"> }> = [];
  const seen = new Set<string>();
  const add = (raw: string | null | undefined, category: Exclude<TagCategory, "all">) => {
    const clean = raw?.trim();
    if (!clean) return;
    const label = humanizeTag(clean);
    const key = `${category}:${label.toLowerCase()}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ label, category });
  };

  add(entry.setup, "setup");

  const psy = entry.review?.psychology;
  add(psy?.emotionBefore, "feeling");
  add(psy?.emotionAfter, "feeling");
  add(entry.review?.postLossGate?.emotionalState, "feeling");
  if (psy?.fomo) add("FOMO", "mistake");
  if (psy?.revenge) add("Revenge trade", "mistake");
  if (psy?.fearExit) add("Fear exit", "mistake");

  const exec = entry.review?.execution;
  if (exec?.movedStop) add("Moved stop", "mistake");
  if (exec?.chased) add("Chased entry", "mistake");
  if (exec?.exitedEarly) add("Exited early", "mistake");

  const fu = entry.review?.followUp;
  if (fu?.tags?.length) {
    for (const t of fu.tags) add(t.key, "mistake");
  } else {
    add(fu?.mistakeCategory ?? fu?.mistake, "mistake");
  }

  return found;
}

export function TagsView({
  entries,
  unit,
  currency,
}: {
  entries: JournalEntry[];
  unit: StatUnit;
  currency: CurrencyCode;
}) {
  const reduce = useReducedMotion();
  const [filter, setFilter] = useState<TagCategory>("all");
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 150);
  const [sortKey, setSortKey] = useState<SortKey>("net");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const allRows = useMemo<TagRow[]>(() => {
    const sorted = sortEntriesChronologically(entries);
    const map = new Map<
      string,
      {
        id: string;
        label: string;
        category: Exclude<TagCategory, "all">;
        trades: number;
        wins: number;
        losses: number;
        netPnl: number;
        rSum: number;
        rCount: number;
        curveUsd: number[];
        curveR: number[];
      }
    >();

    for (const e of sorted) {
      for (const tag of extractEntryTags(e)) {
        const id = `${tag.category}:${tag.label.toLowerCase()}`;
        let acc = map.get(id);
        if (!acc) {
          acc = {
            id,
            label: tag.label,
            category: tag.category,
            trades: 0,
            wins: 0,
            losses: 0,
            netPnl: 0,
            rSum: 0,
            rCount: 0,
            curveUsd: [0],
            curveR: [0],
          };
          map.set(id, acc);
        }
        acc.trades += 1;
        acc.netPnl += e.pnl;
        if (e.pnl > 0) acc.wins += 1;
        else if (e.pnl < 0) acc.losses += 1;
        acc.curveUsd.push(acc.netPnl);
        if (e.rr != null && Number.isFinite(e.rr)) {
          acc.rSum += e.rr;
          acc.rCount += 1;
          acc.curveR.push(acc.rSum);
        }
      }
    }

    return [...map.values()].map((a) => {
      const decided = a.wins + a.losses;
      return {
        id: a.id,
        label: a.label,
        category: a.category,
        trades: a.trades,
        wins: a.wins,
        losses: a.losses,
        winRate: decided > 0 ? a.wins / decided : 0,
        netPnl: a.netPnl,
        totalR: a.rSum,
        avgPnl: a.trades > 0 ? a.netPnl / a.trades : 0,
        avgR: a.rCount > 0 ? a.rSum / a.rCount : null,
        curveUsd: a.curveUsd,
        curveR: a.curveR,
      };
    });
  }, [entries]);

  const categoryCounts = useMemo(() => {
    const counts: Record<TagCategory, number> = {
      all: allRows.length,
      setup: 0,
      feeling: 0,
      mistake: 0,
    };
    for (const r of allRows) {
      counts[r.category] += 1;
    }
    return counts;
  }, [allRows]);

  const toggleSort = (nextKey: SortKey) => {
    haptic.selection();
    if (sortKey === nextKey) {
      setSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSortKey(nextKey);
      setSortDir(nextKey === "name" ? "asc" : "desc");
    }
  };

  const rows = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const filtered = allRows.filter((r) => {
      if (filter !== "all" && r.category !== filter) return false;
      if (q && !r.label.toLowerCase().includes(q)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "name":
          cmp = a.label.localeCompare(b.label);
          break;
        case "trades":
          cmp = a.trades - b.trades;
          break;
        case "winRate":
          cmp = a.winRate - b.winRate;
          break;
        case "avgR":
          if (a.avgR === null && b.avgR === null) cmp = 0;
          else if (a.avgR === null) return 1;
          else if (b.avgR === null) return -1;
          else cmp = a.avgR - b.avgR;
          break;
        case "net": {
          const va = unit === "r" ? a.totalR : a.netPnl;
          const vb = unit === "r" ? b.totalR : b.netPnl;
          cmp = va - vb;
          break;
        }
      }
      if (cmp !== 0) return sortDir === "desc" ? -cmp : cmp;
      return a.id.localeCompare(b.id);
    });
  }, [allRows, filter, debouncedQuery, sortKey, sortDir, unit]);

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: IOS_EASE }}
      className="panel overflow-hidden"
      aria-label="Tag matrix"
    >
      <div className="flex flex-col gap-3 border-b border-line-soft px-5 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">Matrix</p>
            <h2 className="mt-0.5 text-[16px] font-semibold tracking-[-0.015em] text-ink">Tags</h2>
          </div>

          <div
            role="tablist"
            aria-label="Tag category"
            className="no-scrollbar flex items-center gap-1 overflow-x-auto pb-0.5"
          >
            {FILTERS.map((f) => {
              const active = filter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    if (!active) haptic.selection();
                    setFilter(f.id);
                  }}
                  className={cn(
                    "relative shrink-0 rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors",
                    active ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="tags-filter-pill"
                      transition={{ type: "spring", stiffness: 520, damping: 38 }}
                      className="absolute inset-0 -z-0 rounded-full border border-line-strong bg-raised shadow-xs"
                    />
                  )}
                  <span className="relative z-10 inline-flex items-center gap-1.5">
                    <span>{f.label}</span>
                    <span className="num text-[11px] text-faint">{categoryCounts[f.id]}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <label className="sf w-full">
          <span className="sr-only">Search tags</span>
          <SearchIcon className="h-[16px] w-[16px]" />
          <input
            type="text"
            inputMode="search"
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tags"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear tag search"
              onClick={() => setQuery("")}
              className="sf-clear"
            >
              <XIcon className="h-3 w-3" />
            </button>
          )}
        </label>
      </div>

      {rows.length === 0 ? (
        <div className="px-5 py-12 text-center text-[13px] text-faint">
          {query.trim() ? (
            <div className="space-y-2">
              <p>No matching tags for &ldquo;{query.trim()}&rdquo;.</p>
              <button
                type="button"
                onClick={() => setQuery("")}
                className="text-[12px] font-medium text-gold hover:underline"
              >
                Clear search
              </button>
            </div>
          ) : (
            `No ${filter === "all" ? "tags" : `${filter}s`} logged yet.`
          )}
        </div>
      ) : (
        <div className="divide-y divide-line-soft">
          <div className="grid grid-cols-[minmax(0,1.4fr)_56px_76px_88px] items-center gap-3 px-5 py-2.5 text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint sm:grid-cols-[minmax(0,1.5fr)_116px_64px_68px_84px_96px]">
            <SortHeader
              label="Name"
              active={sortKey === "name"}
              dir={sortDir}
              align="left"
              onClick={() => toggleSort("name")}
            />
            <span className="hidden text-center sm:inline">Curve</span>
            <SortHeader
              label="Trades"
              active={sortKey === "trades"}
              dir={sortDir}
              align="right"
              onClick={() => toggleSort("trades")}
            />
            <SortHeader
              label="Win %"
              active={sortKey === "winRate"}
              dir={sortDir}
              align="right"
              className="hidden sm:inline-flex"
              onClick={() => toggleSort("winRate")}
            />
            <SortHeader
              label="R/trade"
              active={sortKey === "avgR"}
              dir={sortDir}
              align="right"
              onClick={() => toggleSort("avgR")}
            />
            <SortHeader
              label="Net"
              active={sortKey === "net"}
              dir={sortDir}
              align="right"
              onClick={() => toggleSort("net")}
            />
          </div>

          {rows.map((row) => {
            const net = unit === "r" ? row.totalR : row.netPnl;
            const avg = unit === "r" ? row.avgR : row.avgPnl;
            const spark = unit === "r" ? row.curveR : row.curveUsd;
            const tone = net > 0 ? "profit" : net < 0 ? "loss" : "neutral";

            return (
              <div
                key={row.id}
                className="grid grid-cols-[minmax(0,1.4fr)_56px_76px_88px] items-center gap-3 px-5 py-3 text-[13.5px] transition-colors hover:bg-well sm:grid-cols-[minmax(0,1.5fr)_116px_64px_68px_84px_96px]"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-ink">#{row.label}</p>
                  <p className="mt-0.5 text-[11px] capitalize text-faint">{row.category}</p>
                </div>

                <div className="hidden justify-center sm:flex">
                  <Sparkline values={spark} tone={tone} className="h-9 w-[96px]" />
                </div>

                <span className="num text-right text-[13px] text-muted">{row.trades}</span>

                <span className="num hidden text-right text-[13px] text-muted sm:inline">
                  {Math.round(row.winRate * 100)}%
                </span>

                <span
                  className={cn(
                    "num text-right text-[13px]",
                    avg != null && avg > 0
                      ? "text-profit"
                      : avg != null && avg < 0
                        ? "text-loss"
                        : "text-muted",
                  )}
                >
                  {avg == null
                    ? "—"
                    : unit === "r"
                      ? fmtR(avg)
                      : formatSignedMoney(avg, currency, { compact: true })}
                </span>

                <span
                  className={cn(
                    "num text-right text-[13.5px]",
                    tone === "profit" ? "text-profit" : tone === "loss" ? "text-loss" : "text-muted",
                  )}
                >
                  {unit === "r" ? fmtR(net) : formatSignedMoney(net, currency)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </motion.section>
  );
}

function SortHeader({
  label,
  active,
  dir,
  align,
  className,
  onClick,
}: {
  label: string;
  active: boolean;
  dir: SortDir;
  align: "left" | "right";
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 uppercase transition-colors hover:text-ink",
        align === "right" ? "justify-end" : "justify-start",
        active ? "text-ink" : "text-faint",
        className,
      )}
    >
      <span>{label}</span>
      {active && (
        <span className="num text-[10px]" aria-hidden>
          {dir === "desc" ? "↓" : "↑"}
        </span>
      )}
    </button>
  );
}
