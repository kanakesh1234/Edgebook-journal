"use client";

import { motion, useReducedMotion } from "motion/react";
import type { JournalEntry } from "@/lib/types";
import { reviewStatusOf } from "@/lib/types";
import { formatDateMedium, formatSignedMoney } from "@/lib/format";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import { formatVideoDuration } from "@/lib/videos";
import { useImageUrls } from "@/lib/hooks";
import { prefetchImageUrls } from "@/lib/images";
import { dataStore } from "@/lib/services/storage";
import { formatGapShort } from "@/lib/trade-timing";
import { formatHold, holdMinutes } from "@/lib/holdtime";
import { CheckIcon, ImageIcon, TrendingDownIcon, TrendingUpIcon } from "@/components/ui/icons";
import { FirmBadge } from "@/components/ui/firm-badge";
import { cn } from "@/lib/utils";

const SPRING = { type: "spring", stiffness: 420, damping: 34 } as const;

/** Review state as a quiet dot — never a badge. */
export function ReviewDot({ entry }: { entry: JournalEntry }) {
  const s = entry.reviewStatus ?? reviewStatusOf(entry);
  const map = {
    reviewed: ["bg-profit", "Reviewed"],
    in_progress: ["bg-gold-strong", "Review in progress"],
    incomplete: ["bg-gold-strong", "Review incomplete"],
    not_reviewed: ["bg-line-strong", "Not reviewed"],
  } as const;
  const [cls, label] = map[s] ?? map.not_reviewed;
  return <span role="img" aria-label={label} title={label} className={cn("h-2 w-2 shrink-0 rounded-full", cls)} />;
}

/**
 * One trade, one line of reading: thumbnail · what it was · how it ended.
 * Rendered as a list row (not a tile) so a month of trades scans like a logbook.
 */
export function EntryCard({
  entry,
  index = 0,
  onOpen,
  selectMode = false,
  selected = false,
  onToggle,
  showDate = false,
}: {
  entry: JournalEntry;
  index?: number;
  onOpen: (entry: JournalEntry) => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggle?: (entry: JournalEntry) => void;
  /** Ranked (non-chronological) lists need the date on the row itself. */
  showDate?: boolean;
}) {
  const reduce = useReducedMotion();
  const currency = useApp((s) => s.settings.currency);
  const challenges = useApp((s) => s.settings.challenges);
  const hideBalances = useUi((s) => s.hideBalances);
  const challenge = entry.challengeId ? challenges?.find((c) => c.id === entry.challengeId) ?? null : null;
  const activate = () => (selectMode && onToggle ? onToggle(entry) : onOpen(entry));
  const imageIds = entry.images.map((i) => i.id);
  const urls = useImageUrls(imageIds);
  const thumb = imageIds.map((id) => urls[id]).find((u): u is string => typeof u === "string") ?? null;
  const thumbLoading = !thumb && imageIds.length > 0 && imageIds.some((id) => !(id in urls));
  const tone = entry.pnl > 0 ? "text-profit" : entry.pnl < 0 ? "text-loss" : "text-muted";
  const Dir = entry.direction === "short" ? TrendingDownIcon : TrendingUpIcon;
  const gapLabel = formatGapShort(entry.gapFromPreviousMs);
  const computedHoldMin = holdMinutes(entry);
  const holdLabel = entry.holdDuration || (computedHoldMin !== null ? formatHold(computedHoldMin) : null);
  const isIncomplete = Boolean(entry.incomplete || (entry.reviewStatus ?? reviewStatusOf(entry)) === "incomplete");
  const title = [entry.instrument !== "—" ? entry.instrument : null, entry.direction, entry.tradeNumber ? `Trade ${entry.tradeNumber}` : null]
    .filter(Boolean)
    .join(" · ");

  return (
    <motion.article
      layout="position"
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ ...SPRING, delay: Math.min(index * 0.025, 0.2) }}
      whileTap={reduce ? undefined : { scale: 0.985 }}
      onClick={activate}
      onMouseEnter={() => {
        if (imageIds.length > 0) void prefetchImageUrls(imageIds, (id) => dataStore.getImage(id), 4);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          activate();
        }
      }}
      aria-pressed={selectMode ? selected : undefined}
      aria-label={`Trade ${entry.date}, ${formatSignedMoney(entry.pnl, currency, { masked: hideBalances })}`}
      className={cn(
        "group flex cursor-pointer items-center gap-3.5 rounded-[18px] border border-line bg-surface p-2.5 pr-4 transition-[border-color,box-shadow,background-color] duration-200",
        "hover:border-line-strong hover:shadow-[0_10px_26px_-16px_rgb(48_40_24/0.3)] dark:hover:shadow-[0_12px_28px_-16px_rgb(0_0_0/0.6)]",
        selectMode && selected && "!border-gold-strong bg-gold/[0.05]",
      )}
    >
      {selectMode && (
        <span
          aria-hidden
          className={cn(
            "ml-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border transition-colors",
            selected ? "border-gold-strong bg-gold-strong text-on-gold" : "border-line-strong text-transparent",
          )}
        >
          <CheckIcon className="h-3 w-3" />
        </span>
      )}

      <div className="relative h-[54px] w-[76px] shrink-0 overflow-hidden rounded-[12px] border border-line-soft bg-canvas">
        {thumb ? (
          <img src={thumb} alt="" width={76} height={54} loading="lazy" decoding="async" draggable={false} className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.05]" />
        ) : thumbLoading ? (
          <div className="grid h-full w-full animate-pulse place-items-center bg-gold/[0.07] text-gold/45">
            <ImageIcon className="h-4 w-4" />
          </div>
        ) : (
          <div className={cn("grid h-full w-full place-items-center", entry.pnl >= 0 ? "bg-profit/[0.07] text-profit/70" : "bg-loss/[0.07] text-loss/70")}>
            <Dir className="h-5 w-5" />
          </div>
        )}
        {(entry.videos?.length ?? 0) > 0 && (
          <span className="absolute left-1 top-1 flex items-center gap-0.5 rounded-full bg-black/65 px-1.5 py-px text-[10px] font-semibold text-white backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-[#ff453a]" />
            {entry.videos?.[0]?.durationSec != null ? formatVideoDuration(entry.videos[0].durationSec) : "Rec"}
          </span>
        )}
        {entry.images.length > 1 && (
          <span className="absolute bottom-1 right-1 flex items-center gap-0.5 rounded-full bg-black/55 px-1.5 py-px text-[10px] font-medium text-white backdrop-blur">
            <ImageIcon className="h-2.5 w-2.5" />
            {entry.images.length}
          </span>
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <ReviewDot entry={entry} />
          {challenge && <FirmBadge source={challenge} size="xs" />}
          <p className="truncate text-[14.5px] font-semibold capitalize tracking-[-0.01em] text-ink">
            {title || "Trade"}
          </p>
          {gapLabel && (
            <span className="num shrink-0 rounded-full border border-white/[0.07] bg-ink/[0.04] px-2 py-px text-[11px] font-medium text-faint dark:bg-white/[0.04]">
              {gapLabel}
            </span>
          )}
          {holdLabel && (
            <span className="num shrink-0 rounded-full border border-white/[0.07] bg-ink/[0.04] px-2 py-px text-[11px] font-medium text-faint dark:bg-white/[0.04]">
              {holdLabel}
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
          {showDate && <span className="shrink-0 text-[12px] text-faint">{formatDateMedium(entry.date)}</span>}
        </div>
        <p className="mt-0.5 truncate text-[13px] text-muted">
          {entry.setup ? <span className="text-gold">{entry.setup}</span> : null}
          {entry.setup && entry.notes ? <span className="text-faint"> · </span> : null}
          {entry.notes || (!entry.setup ? <span className="text-faint">No notes</span> : null)}
        </p>
      </div>

      <div className="shrink-0 text-right">
        <p className={cn("kpi text-[16px] tabular-nums", tone)}>{formatSignedMoney(entry.pnl, currency, { masked: hideBalances })}</p>
        {entry.rr != null && <p className="num mt-0.5 text-[12px] text-faint">{entry.rr > 0 ? "+" : ""}{entry.rr}R</p>}
      </div>
    </motion.article>
  );
}
