"use client";

import { memo } from "react";
import type { JournalEntry } from "@/lib/types";
import { reviewStatusOf } from "@/lib/types";
import { relativeDayLabel } from "@/lib/format";
import { useImageUrls } from "@/lib/hooks";
import { prefetchImageUrls } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import { useApp } from "@/lib/store";
import { FirmBadge } from "@/components/ui/firm-badge";
import { Sym } from "./symbols";
import { dayShort, groupMonthDay, monthLabel, pathLabel, pct, tradeTitle, type Node } from "./journal-model";
import { mistakeOf } from "@/lib/mistakes";
import { formatGapShort } from "@/lib/trade-timing";
import { cn } from "@/lib/utils";

export type Money = (n: number) => string;
const tone = (n: number) => (n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted");

export type RowProps = {
  money: Money; selectMode: boolean; selectedIds: Set<string>;
  onOpen: (e: JournalEntry) => void;
  onToggle: (e: JournalEntry, shift: boolean) => void;
  onContext: (e: JournalEntry, x: number, y: number) => void;
};

/** Leading-edge dot, like an unread mark: present only when the trade still needs a review. */
function ReviewMark({ entry }: { entry: JournalEntry }) {
  const s = entry.reviewStatus ?? reviewStatusOf(entry);
  if (s === "reviewed") return <span className="w-2 shrink-0" />;
  return <span role="img" aria-label="Needs review" title="Needs review" className="h-2 w-2 shrink-0 rounded-full bg-gold-strong" />;
}

function SelectDot({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-all duration-200", on ? "scale-100 border-gold-strong bg-gold-strong text-on-gold" : "border-line-strong text-transparent")}>
      <Sym name="check" className="h-3 w-3" strokeWidth={2.6} />
    </span>
  );
}

function useThumb(entry: JournalEntry): { url: string | null; loading: boolean } {
  const ids = entry.images.map((i) => i.id);
  const urls = useImageUrls(ids);
  for (const id of ids) {
    const u = urls[id];
    if (typeof u === "string") return { url: u, loading: false };
  }
  const loading = ids.length > 0 && ids.some((id) => !(id in urls));
  return { url: null, loading };
}

/** The mistake a trade was filed under — a quiet tag, shown only when the review recorded one. */
function MistakeTag({ entry, className }: { entry: JournalEntry; className?: string }) {
  const m = mistakeOf(entry);
  if (!m) return null;
  return (
    <span title={m.source === "audit" ? `Flagged from your data: ${m.text ?? m.label}` : m.text ? `${m.label} — “${m.text}”` : m.label} className={cn("inline-flex items-center gap-1 rounded-full bg-loss/[0.09] px-2 py-px text-[11.5px] font-medium normal-case text-loss", className)}>
      <Sym name={m.source === "audit" ? "sparkles" : "tag"} className="h-3 w-3" strokeWidth={1.8} />{m.label}
    </span>
  );
}

/* ───────────── List row ───────────── */
export const TradeRow = memo(function TradeRow({ entry, showDate, p }: { entry: JournalEntry; showDate?: boolean; p: RowProps }) {
  const thumb = useThumb(entry);
  const selected = p.selectedIds.has(entry.id);
  const challenge = useApp((s) => (entry.challengeId ? s.settings.challenges?.find((c) => c.id === entry.challengeId) : undefined));
  const gapLabel = formatGapShort(entry.gapFromPreviousMs);
  const isIncomplete = Boolean(entry.incomplete || (entry.reviewStatus ?? reviewStatusOf(entry)) === "incomplete");
  return (
    <button
      type="button" role="listitem"
      onClick={(e) => (p.selectMode ? p.onToggle(entry, e.shiftKey) : p.onOpen(entry))}
      onMouseEnter={() => {
        if (entry.images.length > 0) void prefetchImageUrls(entry.images.map((i) => i.id), (id) => dataStore.getImage(id), 4);
      }}
      onContextMenu={(e) => { e.preventDefault(); p.onContext(entry, e.clientX, e.clientY); }}
      aria-pressed={p.selectMode ? selected : undefined}
      className={cn(
        "relative flex w-full items-center gap-3 rounded-[12px] px-2.5 py-2 text-left outline-none transition-colors duration-150",
        "after:absolute after:bottom-0 after:left-[88px] after:right-2.5 after:h-px after:bg-line-soft last:after:hidden",
        "hover:bg-ink/[0.04] active:bg-ink/[0.07] focus-visible:ring-2 focus-visible:ring-gold-strong/50",
        selected && "bg-gold/[0.11] hover:bg-gold/[0.13]",
      )}
    >
      {p.selectMode ? <SelectDot on={selected} /> : <ReviewMark entry={entry} />}
      <div className="relative h-[42px] w-[62px] shrink-0 overflow-hidden rounded-[9px] bg-ink/[0.05]">
        {thumb.url ? (
          <img src={thumb.url} alt="" width={62} height={42} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
        ) : thumb.loading ? (
          <div className="grid h-full w-full animate-pulse place-items-center bg-gold/[0.07] text-gold/45">
            <Sym name="photo" className="h-3.5 w-3.5" />
          </div>
        ) : (
          <div className={cn("grid h-full w-full place-items-center", tone(entry.pnl))}>
            <Sym name={entry.direction === "short" ? "arrowDownRight" : "arrowUpRight"} className="h-5 w-5 opacity-70" />
          </div>
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          {challenge && <FirmBadge source={challenge} size="xs" />}
          <p className="truncate text-[15px] font-medium capitalize tracking-[-0.01em] text-ink">
            {tradeTitle(entry)}
            {entry.tradeNumber ? <span className="ml-2 font-normal text-faint">Trade {entry.tradeNumber}</span> : null}
            <MistakeTag entry={entry} className="ml-2 translate-y-[-1px]" />
            {entry.lessonIds?.length ? (
              <span title={`${entry.lessonIds.length} linked ${entry.lessonIds.length === 1 ? "lesson" : "lessons"}`} className="ml-2 inline-flex translate-y-[2px] items-center gap-0.5 font-normal text-gold">
                <Sym name="bulb" className="h-3.5 w-3.5" /><span className="sr-only">{entry.lessonIds.length} linked lessons</span>
                {entry.lessonIds.length > 1 && <span aria-hidden className="num text-[11.5px]">{entry.lessonIds.length}</span>}
              </span>
            ) : null}
          </p>
          {gapLabel && (
            <span className="num shrink-0 rounded-full border border-white/[0.07] bg-ink/[0.04] px-2 py-px text-[11px] font-medium text-faint dark:bg-white/[0.04]">
              {gapLabel}
            </span>
          )}
          {entry.setupQuality ? (
            <span className="shrink-0 rounded-full border border-white/[0.1] bg-white/[0.05] px-2 py-px text-[11px] font-bold tabular-nums text-[#D8B36A]">
              {entry.setupQuality}
            </span>
          ) : (
            <span
              title="Ungraded trade — open Review to grade"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#D8B36A]/30 bg-[#D8B36A]/[0.09] px-2 py-px text-[10.5px] font-semibold text-[#D8B36A]"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#D8B36A]" aria-hidden />
              <span>grade</span>
            </span>
          )}
          {entry.postExitTracking?.status === "tracking" && (
            <span
              title="Tracking price post-exit against original SL & TP"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-gold/40 bg-gold/[0.12] px-2 py-px text-[10.5px] font-semibold text-gold"
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" aria-hidden />
              <span>Tracking</span>
            </span>
          )}
          {isIncomplete && (
            <span className="shrink-0 rounded-full border border-gold/25 bg-gold/[0.08] px-2 py-px text-[11px] font-medium text-gold">
              Complete
            </span>
          )}
        </div>
        <p className="mt-px truncate text-[13px] text-muted">
          {showDate && <span>{dayShort(entry.date)}{entry.setup || entry.notes ? " · " : ""}</span>}
          {entry.setup}
          {entry.setup && entry.notes ? " · " : ""}
          {entry.notes || (!entry.setup && !showDate ? <span className="text-faint">No notes</span> : null)}
        </p>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("kpi text-[15px] tabular-nums", tone(entry.pnl))}>{p.money(entry.pnl)}</p>
        {entry.rr != null && <p className="num mt-px text-[12px] text-faint">{entry.rr > 0 ? "+" : ""}{entry.rr}R</p>}
      </div>
    </button>
  );
});

/* ───────────── Grid tile ───────────── */
export const TradeTile = memo(function TradeTile({ entry, showDate, p, anchor }: { entry: JournalEntry; showDate?: boolean; p: RowProps; anchor?: string }) {
  const thumb = useThumb(entry);
  const selected = p.selectedIds.has(entry.id);
  const unreviewed = (entry.reviewStatus ?? reviewStatusOf(entry)) !== "reviewed";
  const isIncomplete = Boolean(entry.incomplete || (entry.reviewStatus ?? reviewStatusOf(entry)) === "incomplete");
  const gapLabel = formatGapShort(entry.gapFromPreviousMs);
  const challenge = useApp((s) => (entry.challengeId ? s.settings.challenges?.find((c) => c.id === entry.challengeId) : undefined));
  return (
    <button
      type="button" role="listitem"
      onClick={(e) => (p.selectMode ? p.onToggle(entry, e.shiftKey) : p.onOpen(entry))}
      onMouseEnter={() => {
        if (entry.images.length > 0) void prefetchImageUrls(entry.images.map((i) => i.id), (id) => dataStore.getImage(id), 4);
      }}
      onContextMenu={(e) => { e.preventDefault(); p.onContext(entry, e.clientX, e.clientY); }}
      aria-pressed={p.selectMode ? selected : undefined}
      id={anchor} className="group flex w-full flex-col items-stretch justify-start self-start scroll-mt-[calc(var(--tb)+56px)] text-left outline-none"
    >
      <div className={cn(
        "relative aspect-[4/3] overflow-hidden rounded-[14px] bg-ink/[0.05] transition-[transform,box-shadow] duration-200 ease-out",
        "group-hover:shadow-[0_8px_24px_-12px_rgb(0_0_0/0.35)] group-active:scale-[0.98] group-focus-visible:ring-2 group-focus-visible:ring-gold-strong/60",
        selected && "ring-[3px] ring-gold-strong",
      )}>
        {thumb.url ? (
          <img src={thumb.url} alt="" loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover" />
        ) : thumb.loading ? (
          <div className="grid h-full w-full animate-pulse place-items-center bg-gold/[0.07] text-gold/45">
            <Sym name="photo" className="h-5 w-5" />
          </div>
        ) : (
          <div className={cn("grid h-full w-full place-items-center", tone(entry.pnl))}>
            <Sym name={entry.direction === "short" ? "arrowDownRight" : "arrowUpRight"} className="h-8 w-8 opacity-50" strokeWidth={1.3} />
          </div>
        )}
        {p.selectMode && <span className="absolute left-2 top-2"><SelectDot on={selected} /></span>}
        {!p.selectMode && entry.postExitTracking?.status === "tracking" && (
          <span
            title="Tracking price post-exit against original SL & TP"
            className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full border border-gold/45 bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-gold backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-gold" aria-hidden />
            <span>Tracking</span>
          </span>
        )}
        {!p.selectMode && !entry.setupQuality && (
          <span
            title="Ungraded trade — open Review to grade"
            className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full border border-[#D8B36A]/35 bg-black/65 px-2 py-0.5 text-[10.5px] font-semibold text-[#D8B36A] backdrop-blur-md"
          >
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#D8B36A]" aria-hidden />
            <span>grade</span>
          </span>
        )}
        {!p.selectMode && entry.setupQuality && isIncomplete && (
          <span className="absolute right-2 top-2 rounded-full bg-black/55 px-2 py-0.5 text-[10.5px] font-medium text-gold backdrop-blur-md">
            Complete
          </span>
        )}
        {!p.selectMode && entry.setupQuality && !isIncomplete && unreviewed && <span aria-label="Needs review" className="absolute right-2.5 top-2.5 h-2 w-2 rounded-full bg-gold-strong ring-2 ring-white/70" />}
        {entry.lessonIds?.length ? (
          <span title="Linked to a lesson" className="absolute bottom-2 left-2 grid h-[22px] w-[22px] place-items-center rounded-full bg-black/45 text-white backdrop-blur-md">
            <Sym name="bulb" className="h-3.5 w-3.5" />
          </span>
        ) : null}
        {entry.images.length > 1 && (
          <span className="absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/45 px-1.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
            <Sym name="photo" className="h-3 w-3" />{entry.images.length}
          </span>
        )}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {challenge && <FirmBadge source={challenge} size="xs" />}
          <p className="truncate text-[14px] font-medium capitalize text-ink">{tradeTitle(entry)}</p>
        </div>
        <p className={cn("kpi shrink-0 text-[14px] tabular-nums", tone(entry.pnl))}>{p.money(entry.pnl)}</p>
      </div>
      <MistakeTag entry={entry} className="mb-0.5 ml-0.5" />
      <p className="truncate px-0.5 text-[12.5px] text-muted">{[showDate ? dayShort(entry.date) : null, gapLabel, entry.setup, entry.rr != null ? `${entry.rr > 0 ? "+" : ""}${entry.rr}R` : null].filter(Boolean).join(" · ") || "\u00A0"}</p>
    </button>
  );
});

/* ───────────── Timeline: list or grid, grouped by month (list also by day) ───────────── */
export function Timeline({ entries, layout, grouped, p }: { entries: JournalEntry[]; layout: "list" | "grid"; grouped: boolean; p: RowProps }) {
  const gridCls = "grid grid-cols-2 items-start gap-x-4 gap-y-7 sm:grid-cols-[repeat(auto-fill,minmax(224px,1fr))]";
  const rows = (items: JournalEntry[], showDate: boolean) => (
    <div role="list" className="-mx-2.5">{items.map((e) => <TradeRow key={e.id} entry={e} showDate={showDate} p={p} />)}</div>
  );
  const tiles = (items: JournalEntry[]) => {
    const seen = new Set<string>();
    return (
      <div role="list" className={gridCls}>
        {items.map((e) => { const first = !seen.has(e.date); seen.add(e.date); return <TradeTile key={e.id} entry={e} showDate p={p} anchor={first ? `day-${e.date}` : undefined} />; })}
      </div>
    );
  };

  if (!grouped) return layout === "list" ? rows(entries, true) : tiles(entries);

  const groups = groupMonthDay(entries);
  const showMonths = groups.length > 1;
  return (
    <div>
      {groups.map((g) => (
        <section key={g.key} aria-label={monthLabel(g.key)} className="mb-12">
          {showMonths && (
            <div className="sticky top-[var(--tb)] z-10 mb-1 flex items-baseline justify-between bg-canvas/85 py-3 backdrop-blur-md">
              <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-ink">{monthLabel(g.key)}</h2>
              <p className="num text-[13px] text-muted">
                {g.summary.count} {g.summary.count === 1 ? "trade" : "trades"} <span className="mx-1 text-faint">·</span><span className={tone(g.summary.net)}>{p.money(g.summary.net)}</span>
              </p>
            </div>
          )}
          {layout === "grid" ? (
            <div className={showMonths ? "pt-1" : ""}>{tiles(g.days.flatMap((d) => d.items))}</div>
          ) : (
            g.days.map((d) => {
              const rel = relativeDayLabel(d.date);
              return (
                <div key={d.date} id={`day-${d.date}`} className="mb-3 scroll-mt-[calc(var(--tb)+56px)]">
                  <div className="flex items-baseline justify-between pb-1 pt-3">
                    <p className="text-[13px] font-semibold text-ink/80">{dayShort(d.date)}{rel && <span className="ml-2 font-medium text-gold">{rel}</span>}</p>
                    <p className={cn("num text-[13px]", tone(d.net))}>{p.money(d.net)}</p>
                  </div>
                  {rows(d.items, false)}
                </div>
              );
            })
          )}
        </section>
      ))}
    </div>
  );
}

/* ───────────── Folder level (Year / Month / Day) ───────────── */
export function FolderList({ nodes, onOpen, money }: { nodes: Node[]; onOpen: (key: string) => void; money: Money }) {
  return (
    <div role="list" className="-mx-2.5">
      {nodes.map((n) => {
        const day = n.key.length === 10;
        return (
          <button
            key={n.key} type="button" role="listitem" onClick={() => onOpen(n.key)}
            className="group relative flex w-full items-center gap-3.5 rounded-[12px] px-2.5 py-3 text-left outline-none transition-colors duration-150 after:absolute after:bottom-0 after:left-[52px] after:right-2.5 after:h-px after:bg-line-soft last:after:hidden hover:bg-ink/[0.04] active:bg-ink/[0.07] focus-visible:ring-2 focus-visible:ring-gold-strong/50"
          >
            <Sym name={day ? "calendar" : "folder"} className="h-[26px] w-[26px] text-gold-strong" strokeWidth={1.4} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[16px] font-medium tracking-[-0.01em] text-ink">{day ? dayShort(n.key) : pathLabel(n.key)}</p>
              <p className="text-[13px] text-muted">{n.count} {n.count === 1 ? "trade" : "trades"}, {pct(n.wins, n.count)} won</p>
            </div>
            <p className={cn("kpi text-[15px] tabular-nums", tone(n.net))}>{money(n.net)}</p>
            <Sym name="chevronRight" className="h-3.5 w-3.5 text-faint transition-transform duration-200 group-hover:translate-x-0.5" strokeWidth={2} />
          </button>
        );
      })}
    </div>
  );
}
