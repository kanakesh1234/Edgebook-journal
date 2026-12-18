"use client";

import type { RefObject } from "react";
import { motion } from "motion/react";
import { todayKey } from "@/lib/format";
import { BT_FILTERS, type BtFilter } from "@/components/lab/lab-model";
import { Sym, type SymName } from "./symbols";
import { IconButton, MenuDivider, MenuHeading, MenuItem, Popover, SPRING } from "./journal-ui";
import type { MistakeFilter, Outcome, SortKey, ViewMode } from "./journal-model";
import { cn } from "@/lib/utils";

const VIEWS: { id: ViewMode; label: string; icon: SymName }[] = [
  { id: "list", label: "List", icon: "list" },
  { id: "grid", label: "Grid", icon: "grid" },
  { id: "folders", label: "Folders", icon: "folder" },
];
const SORTS: { id: SortKey; label: string }[] = [
  { id: "newest", label: "Newest first" }, { id: "oldest", label: "Oldest first" },
  { id: "best", label: "Best result" }, { id: "worst", label: "Worst result" }, { id: "rr", label: "Highest R" },
  { id: "mistake", label: "By mistake" },
];
const OUTCOMES: { id: Outcome; label: string }[] = [
  { id: "all", label: "All results" }, { id: "win", label: "Wins" }, { id: "loss", label: "Losses" }, { id: "flat", label: "Break-even" },
];

export type Crumb = { label: string; onClick: () => void };

export function JournalToolbar(p: {
  view: ViewMode; onView: (v: ViewMode) => void;
  crumbs: Crumb[]; onUp?: () => void; onSidebar: () => void;
  query: string; onQuery: (q: string) => void; searchRef: RefObject<HTMLInputElement | null>;
  outcome: Outcome; onOutcome: (o: Outcome) => void;
  instrument: string; instruments: string[]; onInstrument: (i: string) => void;
  strategy?: string; strategies?: { id: string; name: string; color: string }[]; onStrategy?: (id: string) => void;
  firm?: string; firms?: { id: string; label: string }[]; onFirm?: (id: string) => void;
  replayWindow?: string; replayWindows?: { id: string; label: string }[]; onReplayWindow?: (id: string) => void;
  replayStatus?: BtFilter; onReplayStatus?: (status: BtFilter) => void;
  mistake: MistakeFilter; mistakes: { key: string; label: string; count: number }[]; onMistake: (m: MistakeFilter) => void;
  sort: SortKey; onSort: (s: SortKey) => void;
  onJump: (date: string) => void;
  selectMode: boolean; onSelectMode: () => void; canSelect: boolean;
}) {
  const filterCount =
    (p.outcome !== "all" ? 1 : 0) +
    (p.instrument !== "all" ? 1 : 0) +
    (p.strategy && p.strategy !== "all" ? 1 : 0) +
    (p.firm && p.firm !== "all" ? 1 : 0) +
    (p.replayWindow && p.replayWindow !== "all" ? 1 : 0) +
    (p.replayStatus && p.replayStatus !== "all" ? 1 : 0) +
    (p.mistake !== "all" ? 1 : 0);
  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 py-2">
      <div className="flex min-w-0 flex-1 items-center gap-0.5">
      <IconButton label="Toggle sidebar" icon="sidebar" onClick={p.onSidebar} />
      {p.onUp && <IconButton label="Back" icon="chevronLeft" onClick={p.onUp} />}

      {p.crumbs.length > 1 && <nav aria-label="Location" className="ml-1 hidden min-w-0 items-center sm:flex">
        {p.crumbs.map((c, i) => {
          const last = i === p.crumbs.length - 1;
          return (
            <span key={i} className="flex min-w-0 items-center">
              {i > 0 && <Sym name="chevronRight" className="mx-0.5 h-3 w-3 text-faint" strokeWidth={2} />}
              <button
                type="button" onClick={c.onClick} aria-current={last ? "page" : undefined} disabled={last}
                className={cn("truncate rounded-md px-1.5 py-1 text-[14px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold-strong/50",
                  last ? "font-semibold text-ink" : "text-muted hover:text-ink")}
              >
                {c.label}
              </button>
            </span>
          );
        })}
      </nav>}
      </div>

      <div className="flex items-center gap-1">
        {/* View switcher */}
        <div role="radiogroup" aria-label="View" className="mr-1 flex h-8 items-center rounded-[10px] border border-line/60 bg-well p-0.5 dark:border-line">
          {VIEWS.map((v) => {
            const on = p.view === v.id;
            return (
              <button
                key={v.id} type="button" role="radio" aria-checked={on} aria-label={v.label} title={v.label} onClick={() => p.onView(v.id)}
                className={cn("relative grid h-7 w-8 place-items-center sm:w-9 rounded-[8px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-gold-strong/50", on ? "text-ink" : "text-muted hover:text-ink")}
              >
                {on && <motion.span layoutId="journal-view-thumb" transition={SPRING} className="absolute inset-0 rounded-[8px] bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.14),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-raised dark:shadow-[0_1px_4px_rgb(0_0_0/0.5),inset_0_1px_0_rgb(255_255_255/0.08)]" />}
                <Sym name={v.icon} className="relative h-[17px] w-[17px]" />
              </button>
            );
          })}
        </div>

        <Popover trigger={({ toggle, open }) => <IconButton label="Filter" icon="filter" onClick={toggle} active={open} dot={filterCount > 0} />}>
          {(close) => (
            <>
              <MenuHeading>Result</MenuHeading>
              {OUTCOMES.map((o) => <MenuItem key={o.id} checked={p.outcome === o.id} onClick={() => { p.onOutcome(o.id); close(); }}>{o.label}</MenuItem>)}
              {p.instruments.length > 0 && (
                <>
                  <MenuDivider />
                  <MenuHeading>Instrument</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    <MenuItem checked={p.instrument === "all"} onClick={() => { p.onInstrument("all"); close(); }}>All instruments</MenuItem>
                    {p.instruments.map((i) => <MenuItem key={i} checked={p.instrument === i} onClick={() => { p.onInstrument(i); close(); }}>{i}</MenuItem>)}
                  </div>
                </>
              )}
              {p.strategies && p.strategies.length > 0 && p.onStrategy && (
                <>
                  <MenuDivider />
                  <MenuHeading>Strategy</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    <MenuItem checked={(p.strategy ?? "all") === "all"} onClick={() => { p.onStrategy?.("all"); close(); }}>All strategies</MenuItem>
                    {p.strategies.map((st) => (
                      <MenuItem key={st.id} checked={p.strategy === st.id} onClick={() => { p.onStrategy?.(st.id); close(); }}>
                        <span className="inline-flex items-center gap-2">
                          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: st.color }} />
                          <span className="truncate">{st.name}</span>
                        </span>
                      </MenuItem>
                    ))}
                    <MenuItem checked={p.strategy === "none"} onClick={() => { p.onStrategy?.("none"); close(); }}>No strategy</MenuItem>
                  </div>
                </>
              )}
              {p.firms && p.firms.length > 2 && p.onFirm && (
                <>
                  <MenuDivider />
                  <MenuHeading>Prop firm</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    {p.firms.map((f) => (
                      <MenuItem key={f.id} checked={(p.firm ?? "all") === f.id} onClick={() => { p.onFirm?.(f.id); close(); }}>
                        {f.label}
                      </MenuItem>
                    ))}
                  </div>
                </>
              )}
              {p.replayWindows && p.replayWindows.length > 2 && p.onReplayWindow && (
                <>
                  <MenuDivider />
                  <MenuHeading>Time window</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    {p.replayWindows.map((w) => (
                      <MenuItem key={w.id} checked={(p.replayWindow ?? "all") === w.id} onClick={() => { p.onReplayWindow?.(w.id); close(); }}>
                        {w.label}
                      </MenuItem>
                    ))}
                  </div>
                </>
              )}
              {p.onReplayStatus && (
                <>
                  <MenuDivider />
                  <MenuHeading>Challenge result</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    {BT_FILTERS.filter((f) => f.id === "all" || f.id === "passed" || f.id === "failed" || f.id === "open" || f.id === "completed").map((f) => (
                      <MenuItem key={f.id} checked={(p.replayStatus ?? "all") === f.id} onClick={() => { p.onReplayStatus?.(f.id); close(); }}>
                        {f.label}
                      </MenuItem>
                    ))}
                  </div>
                </>
              )}
              {p.mistakes.length > 0 && (
                <>
                  <MenuDivider />
                  <MenuHeading>Mistake</MenuHeading>
                  <div className="max-h-48 overflow-y-auto">
                    <MenuItem checked={p.mistake === "all"} onClick={() => { p.onMistake("all"); close(); }}>All trades</MenuItem>
                    <MenuItem checked={p.mistake === "any"} onClick={() => { p.onMistake("any"); close(); }}>Any mistake</MenuItem>
                    <MenuItem checked={p.mistake === "none"} onClick={() => { p.onMistake("none"); close(); }}>No mistake</MenuItem>
                    {p.mistakes.map((m) => <MenuItem key={m.key} checked={p.mistake === m.key} onClick={() => { p.onMistake(m.key); close(); }}>{m.label} · {m.count}</MenuItem>)}
                  </div>
                </>
              )}
              {filterCount > 0 && (
                <>
                  <MenuDivider />
                  <MenuItem onClick={() => { p.onOutcome("all"); p.onInstrument("all"); p.onStrategy?.("all"); p.onMistake("all"); close(); }}>Clear filters</MenuItem>
                </>
              )}
            </>
          )}
        </Popover>

        <Popover width={200} trigger={({ toggle, open }) => <IconButton label="Sort" icon="sort" onClick={toggle} active={open} dot={p.sort !== "newest"} />}>
          {(close) => (
            <>
              <MenuHeading>Sort by</MenuHeading>
              {SORTS.map((s) => <MenuItem key={s.id} checked={p.sort === s.id} onClick={() => { p.onSort(s.id); close(); }}>{s.label}</MenuItem>)}
            </>
          )}
        </Popover>

        <label className="relative grid h-8 w-8 cursor-pointer place-items-center rounded-[9px] text-ink/75 transition-[background-color,transform] hover:bg-ink/[0.06] hover:text-ink active:scale-[0.94] focus-within:ring-2 focus-within:ring-gold-strong/50" title="Go to date">
          <Sym name="calendar" />
          <input type="date" aria-label="Go to date" max={todayKey()} onChange={(e) => p.onJump(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>

        {p.canSelect && (
          <button
            type="button" onClick={p.onSelectMode}
            className="ml-0.5 h-8 rounded-[9px] px-2.5 text-[14px] font-medium text-gold outline-none transition-colors hover:bg-gold/10 active:bg-gold/15 focus-visible:ring-2 focus-visible:ring-gold-strong/50"
          >
            {p.selectMode ? "Done" : "Select"}
          </button>
        )}
      </div>

      <label
        className={cn(
          "group order-last flex h-8 w-full items-center rounded-[10px] border border-line/60 bg-well pl-2.5 pr-1.5 transition-[width,background-color,border-color] duration-300 dark:border-line md:order-none md:w-48 md:focus-within:w-72",
          "focus-within:border-gold/45 focus-within:bg-raised focus-within:ring-2 focus-within:ring-gold-strong/30",
        )}
      >
        <Sym name="search" className="h-4 w-4 text-faint" />
        <input
          ref={p.searchRef} aria-label="Search journal" placeholder="Search" value={p.query} onChange={(e) => p.onQuery(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Escape") { p.onQuery(""); (e.target as HTMLInputElement).blur(); } }}
          className="min-w-0 flex-1 bg-transparent px-2 text-[14px] text-ink outline-none placeholder:text-faint"
        />
        {p.query ? (
          <button type="button" aria-label="Clear search" onClick={() => p.onQuery("")} className="grid h-5 w-5 place-items-center rounded-full bg-ink/15 text-ink/70 transition-transform active:scale-90">
            <Sym name="xmark" className="h-2.5 w-2.5" strokeWidth={2.4} />
          </button>
        ) : (
          <kbd className="pointer-events-none hidden rounded-[5px] px-1.5 font-mono text-[11px] text-faint md:block">/</kbd>
        )}
      </label>
    </div>
  );
}
