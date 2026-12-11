"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { checklistItems, checklistScore, reviewStatusOf, type JournalEntry, type SetupQuality } from "@/lib/types";
import { currencySymbol, formatDateFull, formatDateMedium, formatSignedMoney, relativeDayLabel } from "@/lib/format";
import { feelingFromReview, feelingOf as feelingByKey } from "@/lib/feelings";
import { mistakeOf as bucketOf } from "@/lib/mistakes";
import { dayRisk } from "@/lib/risk";
import { reviewPlanForEntry } from "@/lib/plan-review";
import { RiskMeter } from "./risk-meter";
import { useImageUrls } from "@/lib/hooks";
import { dataStore } from "@/lib/services/storage";
import { formatVideoDuration, resolveVideoUrl } from "@/lib/videos";
import { PeakProfitSummary, StopTrailSummary } from "./stop-trail-card";
import { Lightbox } from "@/components/ui/lightbox";
import { TradeReviewFlow } from "./trade-review-flow";
import { Sym } from "./symbols";
import { IconButton, MenuDivider, MenuItem, Popover, SPRING } from "./journal-ui";
import { buildReviewGroups, type ReviewGroup } from "./review-model";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import { toast } from "@/components/ui/toast";
import { fmtShort } from "@/components/lessons/format";
import { statusOf, useReadProgress } from "@/components/lessons/progress";
import { useLessonIndex } from "@/components/lessons/use-lesson-index";
import { LessonPeek, LessonPicker, LessonThumb } from "./lesson-links";
import { useReplayTrade } from "./replay-trade";
import { EntryTags } from "./tag-panel";
import { PlanVsTrade } from "./plan-vs-trade";
import { useForexFactoryNews } from "./use-forexfactory-news";
import { findNearbyMajorNews } from "@/lib/minato/forexfactory";
import { TradeCommentsPanel, type TradeCommentItem } from "@/components/friends/trade-comments";
import { FirmBadge } from "@/components/ui/firm-badge";
import { haptic } from "@/lib/haptics";
import { resolveDailyBiasConfig } from "@/lib/daily-bias";
import { computeTradeGapAndIndex, formatGapShort, resolveTradePlan } from "@/lib/trade-timing";
import { DailyBiasIcon, GLASS_HUES, getConceptHue, type GlassHueId } from "./daily-bias-visuals";
import {
  DisclosureRow,
  GlyphArrowIn,
  GlyphArrowOut,
  GlyphShield,
  GlyphTarget,
  IconTile,
  SetupQualitySelector,
} from "./flow-ui";
import { cn } from "@/lib/utils";

const tone = (n: number) => (n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted");
type Page = "main" | "review" | "plan" | "rules" | "limit" | "news" | "lessons" | "notes";
type Replay = ReturnType<typeof useReplayTrade>;

/**
 * Trade sheet.
 *
 * One screen answers "how did this trade go": the result, four prices, one verdict.
 * Everything else is a row that opens its own page (push / back, like iOS Settings) — nothing is stacked or crammed.
 * AI never appears here: tagging runs silently in the background (see tag-panel.tsx); only its result is shown.
 */
export function EntryDetailModal({
  open, onClose, entry, onEdit, onMove, onDelete, position, onStep,
}: {
  position?: { index: number; total: number };
  /** Step through the list the trade was opened from (1 = next in the visible order). */
  onStep?: (dir: 1 | -1) => void;
  open: boolean;
  onClose: () => void;
  entry: JournalEntry | null;
  onEdit?: (entry: JournalEntry) => void;
  onMove?: (entry: JournalEntry) => void;
  onDelete?: (entry: JournalEntry) => void;
}) {
  const [zoomed, setZoomed] = useState<{ url: string; kind: "image" | "video" } | null>(null);
  const [reflecting, setReflecting] = useState(false);
  /** Lesson sheets stack on top of the trade sheet (it stays visible underneath, like iOS). */
  const [lessonSheet, setLessonSheet] = useState<{ kind: "pick" } | { kind: "peek"; id: string } | null>(null);
  const [mounted, setMounted] = useState(false);
  const [page, setPage] = useState<Page>("main");
  const [mediaRetry, setMediaRetry] = useState(0);
  const urls = useImageUrls(entry?.images.map((i) => i.id) ?? [], mediaRetry);
  const visible = open && !!entry;
  const covered = !!zoomed || reflecting;
  useEffect(() => setMounted(true), []);
  useEffect(() => { if (!visible) { setLessonSheet(null); setPage("main"); } }, [visible]);
  const blocked = covered || !!lessonSheet;
  const replay = useReplayTrade(entry);

  useEffect(() => {
    if (!visible) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable || blocked) return;
      if (e.key === "Escape") { if (page !== "main") setPage("main"); else onClose(); }
      if (onStep && e.key === "ArrowRight") onStep(1);
      if (onStep && e.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [visible, onStep, onClose, blocked, page]);

  const hasImg = !!entry && (entry.images.length > 0 || (entry.videos?.length ?? 0) > 0);
  const stepper = !!position && !!onStep && position.total > 1;

  const sheet = (
    <AnimatePresence>
      {visible && entry && (
        <motion.div
          key="sheet" role="dialog" aria-modal="true" aria-label="Trade"
          initial={{ opacity: 0 }} animate={{ opacity: covered ? 0 : 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }}
          transition={{ duration: 0.18 }}
          className={cn(
            "fixed inset-0 z-50 flex items-end p-0 sm:p-4 md:p-6",
            hasImg ? "justify-center sm:items-center" : "justify-center sm:items-stretch sm:justify-end",
            covered && "pointer-events-none",
          )}
        >
          <div onClick={onClose} className="absolute inset-0 bg-black/30 backdrop-blur-[20px] backdrop-saturate-150 dark:bg-black/65" />
          <motion.div
            initial={hasImg ? { opacity: 0, scale: 0.97, y: 16 } : { opacity: 0, x: 32, y: 0 }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={hasImg ? { opacity: 0, scale: 0.98, y: 8, transition: { duration: 0.14 } } : { opacity: 0, x: 24, transition: { duration: 0.14 } }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
            drag="y"
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.35 }}
            dragListener={false}
            onDragEnd={(_, info) => {
              if (info.offset.y > 90 || info.velocity.y > 500) onClose();
            }}
            className={cn(
              "relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-[30px] border border-white/[0.09] bg-surface/96 pb-[var(--safe-bottom)] shadow-[0_60px_150px_-30px_rgb(0_0_0/0.65),inset_0_1px_0_rgb(255_255_255/0.1)] backdrop-blur-2xl dark:bg-[#111217]/95 sm:max-h-full sm:rounded-[30px] sm:pb-0",
              hasImg ? "h-[min(92dvh,840px)] max-w-[1180px] sm:h-[min(88dvh,840px)]" : "h-[90dvh] sm:h-full sm:max-w-[490px]",
            )}
          >
            {/* Mobile sheet grabber handle */}
            <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
              <span className="h-1 w-9 rounded-full bg-white/20" />
            </div>
            {/* Toolbar floats over the content, so the sheet has no header bar. */}
            <div className="pointer-events-none absolute inset-x-0 top-0 z-30 flex h-16 items-center justify-between px-4">
              <div className="pointer-events-auto flex items-center gap-0.5">
                {stepper && (
                  <>
                    <IconButton label="Previous trade" icon="chevronLeft" disabled={position.index === 0} onClick={() => onStep(-1)} />
                    <IconButton label="Next trade" icon="chevronRight" disabled={position.index >= position.total - 1} onClick={() => onStep(1)} />
                  </>
                )}
              </div>
              <div className="pointer-events-auto flex items-center gap-1">
                {(onEdit || onMove || onDelete) && (
                  <Popover width={216} trigger={({ open: o, toggle }) => <IconButton label="More" icon="ellipsis" active={o} onClick={toggle} />}>
                    {(close) => (
                      <>
                        {onEdit && <MenuItem icon="pencil" onClick={() => { close(); onEdit(entry); }}>Edit</MenuItem>}
                        {onMove && <MenuItem icon="folder" onClick={() => { close(); onMove(entry); }}>Move to challenge</MenuItem>}
                        {(onEdit || onMove) && onDelete && <MenuDivider />}
                        {onDelete && <MenuItem icon="trash" danger onClick={() => { close(); onDelete(entry); }}>Delete</MenuItem>}
                      </>
                    )}
                  </Popover>
                )}
                <IconButton label="Close" icon="xmark" onClick={onClose} className="bg-ink/[0.06]" />
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={entry.id} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -14 }}
                transition={{ type: "spring", stiffness: 420, damping: 38 }}
                className={cn("min-h-0 flex-1 overflow-y-auto lg:overflow-hidden", hasImg && "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(380px,1fr)] lg:grid-rows-[minmax(0,1fr)]")}
              >
                {hasImg && <Stage entry={entry} urls={urls} onZoom={setZoomed} onRetryMedia={() => setMediaRetry((n) => n + 1)} replay={replay} />}
                <Story
                  entry={entry} page={page} onPage={setPage} scroll={hasImg} replay={replay} canEdit={!!onEdit}
                  showReplayRow={!hasImg}
                  onReflect={() => setReflecting(true)}
                  onPickLesson={() => setLessonSheet({ kind: "pick" })} onPeekLesson={(id) => setLessonSheet({ kind: "peek", id })}
                />
              </motion.div>
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <>
      {mounted && createPortal(sheet, document.body)}
      <Lightbox src={zoomed?.url ?? null} kind={zoomed?.kind ?? "image"} onClose={() => setZoomed(null)} alt={zoomed?.kind === "video" ? "Trade screen recording" : "Trade screenshot"} />
      <TradeReviewFlow open={reflecting && !!entry} entry={entry} onClose={() => setReflecting(false)} />
      <LessonPicker open={lessonSheet?.kind === "pick" && !!entry} entry={entry} onClose={() => setLessonSheet(null)} />
      <LessonPeek
        id={lessonSheet?.kind === "peek" ? lessonSheet.id : null} onClose={() => setLessonSheet(null)}
        onUnlink={onEdit && entry ? (id) => { setLessonSheet(null); void unlinkLesson(entry, id); } : undefined}
      />
    </>
  );
}

/* ───────────── Left: the chart & on-demand recording stage ───────────── */
const glass = "bg-surface/80 text-ink shadow-[0_1px_4px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.08)] backdrop-blur-xl hover:bg-surface/95 dark:shadow-[0_1px_4px_rgb(0_0_0/0.5),0_0_0_0.5px_rgb(255_255_255/0.14)]";
type StageMedia =
  | { kind: "video"; id: string; name: string; durationSec?: number }
  | { kind: "image"; id: string; name: string; caption?: string };

function Stage({
  entry,
  urls,
  onZoom,
  onRetryMedia,
  replay,
}: {
  entry: JournalEntry;
  urls: Record<string, string | null>;
  onZoom: (target: { url: string; kind: "image" | "video" }) => void;
  onRetryMedia: () => void;
  replay: Replay;
}) {
  const media: StageMedia[] = useMemo(
    () => [
      ...entry.images.map((im): StageMedia => ({ kind: "image", id: im.id, name: im.name, caption: im.caption })),
      ...(entry.videos ?? []).map((v): StageMedia => ({ kind: "video", id: v.id, name: v.name, durationSec: v.durationSec })),
    ],
    [entry.images, entry.videos],
  );
  const [active, setActive] = useState(0);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const [loadedVideos, setLoadedVideos] = useState<Record<string, string | null>>({});
  const [loadingVideos, setLoadingVideos] = useState<Record<string, boolean>>({});
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const userNavigatedRef = useRef(false);

  useEffect(() => {
    setActive(0);
    setLoadedVideos({});
    setLoadingVideos({});
    userNavigatedRef.current = false;
  }, [entry.id]);

  // If the first chart is missing in Drive but another chart loaded, show the available one automatically.
  useEffect(() => {
    if (userNavigatedRef.current) return;
    const cur = media[active];
    if (!cur || cur.kind !== "image" || urls[cur.id] !== null) return;
    const fallbackIdx = media.findIndex((m) => m.kind === "image" && typeof urls[m.id] === "string");
    if (fallbackIdx >= 0 && fallbackIdx !== active) {
      setActive(fallbackIdx);
    }
  }, [active, media, urls]);

  const loadVideoOnDemand = async (id: string) => {
    setLoadingVideos((prev) => ({ ...prev, [id]: true }));
    try {
      const resolved = await resolveVideoUrl(id, (vidId) => dataStore.getVideo(vidId));
      setLoadedVideos((prev) => ({ ...prev, [id]: resolved }));
    } finally {
      setLoadingVideos((prev) => ({ ...prev, [id]: false }));
    }
  };

  const n = media.length;
  const i = Math.min(active, Math.max(0, n - 1));
  const item = media[i];
  const videoRequested = item?.kind === "video" && (item.id in loadedVideos || Boolean(loadingVideos[item.id]));
  const url = item ? (item.kind === "video" ? loadedVideos[item.id] : urls[item.id]) : null;
  const go = (d: 1 | -1) => { userNavigatedRef.current = true; setActive((a) => (Math.min(a, n - 1) + d + n) % n); };
  const reveal = "opacity-0 transition-[opacity,transform] duration-200 focus-visible:opacity-100 group-hover/stage:opacity-100 [@media(hover:none)]:opacity-100";

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate, item?.id, url]);

  const cycleRate = () => setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 2 : 1));

  return (
    <div className="flex flex-col p-3 pb-0 lg:p-4 lg:pr-1">
    <section aria-label="Chart and recording" className="group/stage relative flex-1 aspect-[16/10] overflow-hidden rounded-[24px] border border-white/[0.09] bg-white/[0.03] shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_40px_-24px_rgba(0,0,0,0.65)] backdrop-blur-xl lg:aspect-auto">
      {item?.kind === "video" ? (
        <div className="absolute inset-0 flex items-center justify-center p-5 pb-16 sm:p-7 sm:pb-16">
          {!videoRequested ? (
            <div className="flex max-w-[300px] flex-col items-center gap-3 rounded-2xl border border-line bg-surface/90 px-6 py-5 text-center shadow-panel">
              <div className="grid h-11 w-11 place-items-center rounded-full bg-gold/15 text-gold">
                <Sym name="play" className="h-4 w-4" />
              </div>
              <div className="min-w-0 max-w-full">
                <p className="truncate text-[13.5px] font-semibold text-ink">{item.name || "Saved recording"}</p>
                {item.durationSec != null && (
                  <p className="mt-0.5 text-[12px] tabular-nums text-muted">{formatVideoDuration(item.durationSec)}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => void loadVideoOnDemand(item.id)}
                className="rounded-full bg-gold-strong px-4 py-1.5 text-[12.5px] font-semibold text-on-gold transition-opacity hover:opacity-90"
              >
                Play recording
              </button>
            </div>
          ) : loadingVideos[item.id] ? (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink/15 border-t-ink/60" />
          ) : url ? (
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.video
                ref={videoRef}
                key={item.id}
                src={url}
                preload="none"
                muted={muted}
                playsInline
                controls
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                className="max-h-full max-w-full rounded-[16px] bg-black object-contain shadow-[0_24px_56px_-22px_rgb(0_0_0/0.4),0_0_0_0.5px_rgb(0_0_0/0.08)]"
              />
            </AnimatePresence>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center text-[13px] text-faint sm:text-[12.5px]">
              <span>Recording unavailable in Drive</span>
              <button
                type="button"
                onClick={() => void loadVideoOnDemand(item.id)}
                className="inline-flex min-h-11 items-center rounded-full border border-line-strong bg-surface/80 px-4 py-1 text-[13px] font-medium text-ink hover:bg-ink/[0.06] sm:min-h-0 sm:px-3 sm:text-[11.5px]"
              >
                Retry
              </button>
            </div>
          )}
        </div>
      ) : (
        <button
          type="button"
          onClick={() => url && onZoom({ url, kind: "image" })}
          disabled={!url}
          aria-label="Enlarge chart"
          className="absolute inset-0 flex cursor-zoom-in items-center justify-center p-5 pb-16 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-strong/60 sm:p-7 sm:pb-16"
        >
          {url && item ? (
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.img
                key={item.id}
                src={url}
                alt={item.name}
                draggable={false}
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.28, ease: [0.32, 0.72, 0, 1] }}
                className="max-h-full max-w-full rounded-[16px] object-contain shadow-[0_24px_56px_-22px_rgb(0_0_0/0.4),0_0_0_0.5px_rgb(0_0_0/0.08)]"
              />
            </AnimatePresence>
          ) : url === null ? (
            <div className="flex flex-col items-center gap-2 text-center text-[13px] text-faint sm:text-[12.5px]">
              <span>Chart unavailable in Drive</span>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); onRetryMedia(); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onRetryMedia(); } }}
                className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong bg-surface/80 px-4 py-1 text-[13px] font-medium text-ink hover:bg-ink/[0.06] sm:min-h-0 sm:px-3 sm:text-[11.5px]"
              >
                Retry
              </span>
            </div>
          ) : (
            <span className="h-5 w-5 animate-spin rounded-full border-2 border-ink/15 border-t-ink/60" />
          )}
        </button>
      )}

      {item?.kind === "video" && url && (
        <div className={cn("absolute left-4 top-4 z-20 flex items-center gap-1 rounded-full px-2 py-1 text-[11.5px] font-semibold", glass)}>
          <span className="flex items-center gap-1 px-1.5 text-loss">
            <span className="h-1.5 w-1.5 rounded-full bg-loss" />
            Rec
          </span>
          <button
            type="button"
            onClick={cycleRate}
            className="rounded-full px-2 py-0.5 tabular-nums text-ink hover:bg-ink/[0.08]"
            title="Playback speed"
          >
            {rate}x
          </button>
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="rounded-full px-2 py-0.5 text-muted hover:bg-ink/[0.08] hover:text-ink"
          >
            {muted ? "Muted" : "Sound"}
          </button>
        </div>
      )}

      {n > 1 && (
        <>
          {([-1, 1] as const).map((d) => (
            <button
              key={d} type="button" onClick={() => go(d)} aria-label={d === 1 ? "Next media" : "Previous media"}
              className={cn("absolute top-1/2 z-20 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-full outline-none active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/60", glass, reveal, d === 1 ? "right-4" : "left-4")}
            >
              <Sym name={d === 1 ? "chevronRight" : "chevronLeft"} className="h-[18px] w-[18px]" strokeWidth={2.2} />
            </button>
          ))}
          <div className={cn("absolute bottom-[22px] left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3 py-2", glass)} role="tablist" aria-label="Trade media">
            {media.map((m, k) => (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={k === i}
                aria-label={m.kind === "video" ? `Recording ${k + 1}` : `Chart ${k + 1}`}
                onClick={() => { userNavigatedRef.current = true; setActive(k); }}
                className={cn(
                  "flex items-center justify-center rounded-full transition-all duration-300",
                  m.kind === "video"
                    ? cn("h-2", k === i ? "w-5 bg-[#ff375f]" : "w-2 bg-[#ff375f]/45 hover:bg-[#ff375f]/75")
                    : cn("h-1.5 bg-ink", k === i ? "w-4" : "w-1.5 opacity-30 hover:opacity-60"),
                )}
              />
            ))}
          </div>
        </>
      )}

      {replay.plan?.ok && (
        <button
          type="button" onClick={replay.start} disabled={replay.busy}
          className={cn("absolute bottom-4 left-4 z-20 flex h-10 items-center gap-2 rounded-full pl-3.5 pr-4 text-[14px] font-medium outline-none active:scale-95 focus-visible:ring-2 focus-visible:ring-gold-strong/60 disabled:opacity-60", glass)}
        >
          <Sym name="play" className="h-3.5 w-3.5" />{replay.busy ? "Opening…" : "Replay"}
        </button>
      )}
      {item?.kind === "image" && item.caption && (
        <div className={cn("pointer-events-none absolute left-1/2 z-20 max-w-[75%] -translate-x-1/2 truncate rounded-full px-3.5 py-1.5 text-[12px] font-medium", n > 1 ? "bottom-[58px]" : "bottom-4", glass)}>
          {item.caption}
        </div>
      )}
      {url && item && (
        <button
          type="button"
          onClick={() => onZoom({ url, kind: item.kind })}
          aria-label="Full screen"
          className={cn("absolute bottom-4 right-4 z-20 grid h-10 w-10 place-items-center rounded-full outline-none active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/60", glass, reveal)}
        >
          <Sym name="expand" className="h-4 w-4" />
        </button>
      )}
    </section>
    </div>
  );
}

/* ───────────── Building blocks ───────────── */
function GroupHeader({ title, aside }: { title: string; aside?: React.ReactNode }) {
  return (
    <div className="mb-2 flex min-h-7 items-center gap-2 px-1">
      <h3 className="flex-1 text-[13px] font-medium text-muted">{title}</h3>
      {aside}
    </div>
  );
}

/** Grouped surface. Rows are separated by an inset hairline, like iOS Settings. */
function Inset({ children, lead }: { children: React.ReactNode; lead?: boolean | "thumb" }) {
  return (
    <div className={cn(
      "overflow-hidden rounded-[18px] bg-ink/[0.035] [&>*]:relative [&>*]:after:absolute [&>*]:after:bottom-0 [&>*]:after:right-0 [&>*]:after:h-px [&>*]:after:bg-ink/[0.06] [&>*:last-child]:after:hidden",
      lead === "thumb" ? "[&>*]:after:left-[64px]" : lead ? "[&>*]:after:left-[54px]" : "[&>*]:after:left-4",
    )}>
      {children}
    </div>
  );
}

const textBtn = "-mr-2 flex h-8 items-center gap-1.5 rounded-full px-3 text-[13.5px] font-medium text-gold outline-none transition-[background-color,transform] hover:bg-gold/10 active:scale-95 focus-visible:ring-2 focus-visible:ring-gold-strong/50";
const TONE_TEXT = { good: "text-profit", bad: "text-loss", warn: "text-gold", plain: "text-muted" } as const;
type Tone = keyof typeof TONE_TEXT;

/** A line in the list on the main page. Tapping it opens its own page. */
function NavRow({ label, value, tone: t = "plain", onClick }: { label: string; value?: string; tone?: Tone; onClick: () => void }) {
  return (
    <button
      type="button" onClick={onClick}
      className="group flex h-[58px] w-full items-center gap-3 px-1 text-left outline-none transition-colors hover:bg-ink/[0.03] active:bg-ink/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-strong/50"
    >
      <span className="flex-1 text-[16px] tracking-[-0.01em] text-ink">{label}</span>
      {value && <span className={cn("text-[15px]", TONE_TEXT[t])}>{value}</span>}
      <Sym name="chevronRight" className="h-4 w-4 text-faint transition-transform group-hover:translate-x-0.5" strokeWidth={2.2} />
    </button>
  );
}

function Yes({ ok, bad }: { ok: boolean; bad?: boolean }) {
  const good = bad ? !ok : ok;
  return <span className={cn("text-[14.5px] font-medium", good ? "text-profit" : "text-loss")}>{ok ? "Yes" : "No"}</span>;
}

function ReviewGroupView({ g, i = 0 }: { g: ReviewGroup; i?: number }) {
  return (
    <motion.section
      aria-label={g.title}
      initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 34, delay: Math.min(i * 0.05, 0.2) }}
    >
      <GroupHeader title={g.title} />
      <Inset>
        {g.rows.map((r, k) =>
          r.long && typeof r.value === "string" ? (
            <div key={k} className="px-4 py-3.5">
              <p className="text-[13px] text-faint sm:text-[12.5px]">{r.label}</p>
              <p className="mt-1 whitespace-pre-line text-[15px] leading-[1.55] tracking-[-0.005em] text-ink">{r.value}</p>
            </div>
          ) : (
            <div key={k} className="flex min-h-[44px] items-center justify-between gap-6 px-4 py-2">
              <p className="text-[14.5px] text-ink">{r.label}</p>
              {typeof r.value === "boolean" ? (
                <Yes ok={r.value} bad={BADSET.has(r.label)} />
              ) : (
                <p className={cn("text-right text-[14.5px]", r.label === "Process verdict" ? (/fail/i.test(r.value) ? "font-medium text-loss" : "font-medium text-profit") : "text-muted")}>{r.value}</p>
              )}
            </div>
          ),
        )}
      </Inset>
    </motion.section>
  );
}
const BADSET = new Set(["FOMO", "Revenge", "Fear of exiting", "Make-it-back"]);

/* ───────────── What the trader actually answered ───────────── */
type Answer = { title: string; value: string; tone: Tone; meter?: number };
const MISTAKES: Record<string, string> = { none: "No mistake", early: "Entered early", chased: "Chased price", stop: "Moved stop", size: "Oversized", plan: "Broke plan", revenge: "Revenge trade", overtrade: "Overtraded" };
const SEVERITY = [
  { label: "Slip", bar: "bg-gold" },
  { label: "Costly", bar: "bg-loss/80" },
  { label: "Blunder", bar: "bg-loss" },
] as const;
/** Labels of fields the answers above already cover (or derive) — hidden from "More". */
const HANDLED = new Set([
  "Followed plan", "Good trade despite loss", "Bad trade despite win", "Process verdict", "Followed setup", "Respected risk", "Followed stop",
  "Drive", "FOMO", "Revenge", "Fear of exiting", "Make-it-back", "Biggest mistake", "Mistake", "Mistake note", "Mistake other", "Blunder level",
  "Felt after", "Emotion after", "Mistake category", "Category source", "Category confidence",
  "Next time", "Went well", "Didn’t go well", "Cause",
]);

function feelingOf(e: JournalEntry): { label: string; tone: Tone } | null {
  const p = e.review?.psychology;
  if (!p) return null;
  const k = feelingFromReview(p);
  const f = k ? feelingByKey(k) : null;
  if (f) return { label: f.label, tone: f.tone === "good" ? "good" : f.tone === "risk" ? "bad" : "plain" };
  if (p.makeItBack) return { label: "Make-it-back", tone: "bad" };
  return null;
}
function mistakeOf(e: JournalEntry): { label: string; none: boolean } | null {
  const f = e.review?.followUp;
  if (!f?.mistake) return null;
  const label = f.mistake === "other" ? f.mistakeOther?.trim() || "Other" : MISTAKES[f.mistake] ?? f.mistake;
  return { label, none: f.mistake === "none" };
}
function buildAnswers(e: JournalEntry): Answer[] {
  const r = e.review;
  const out: Answer[] = [];
  const plan = r?.outcome?.followedPlan;
  if (plan != null) out.push({ title: "Plan", value: plan ? "Followed" : "Not followed", tone: plan ? "good" : "bad" });
  const feel = feelingOf(e);
  if (feel) out.push({ title: "Feeling", value: feel.label, tone: feel.tone });
  const v = r?.outcome?.processVerdict;
  if (v) { const bad = v === "process-failure"; out.push({ title: "Process", value: bad ? "Needs work" : "Good", tone: bad ? "bad" : "good" }); }
  const m = mistakeOf(e);
  if (m) out.push({ title: "Mistake", value: m.label.length > 40 ? "Written in" : m.label, tone: m.none ? "good" : "bad" });
  // Free-text mistakes are filed under a category in the background. Only the result is shown.
  const bucket = bucketOf(e);
  if (m && !m.none && bucket && !bucket.pending && r?.followUp?.mistake === "other") out.push({ title: "Category", value: bucket.label, tone: "plain" });
  const lvl = Number(r?.followUp?.blunderLevel ?? 0);
  if (m && !m.none && lvl >= 1 && lvl <= 3) out.push({ title: "Severity", value: SEVERITY[lvl - 1].label, tone: lvl === 1 ? "warn" : "bad", meter: lvl });
  return out;
}
function buildProse(e: JournalEntry): { label: string; text: string }[] {
  const items: { label: string; text: string }[] = [];
  const add = (label: string, t?: string | null) => { if (t && t.trim()) items.push({ label, text: t.trim() }); };
  const f = e.review?.followUp;
  if (f?.mistake === "other" && (f.mistakeOther?.trim().length ?? 0) > 40) add("Mistake", f.mistakeOther); // too long for a row, so it gets a card
  add("What went wrong", f?.mistakeNote);
  add("Went well", e.reflection?.wentWell);
  add("Didn’t go well", e.reflection?.wentPoorly);
  add("What caused it", e.reflection?.cause);
  return items;
}

function Meter({ level }: { level: number }) {
  return (
    <span aria-hidden className="flex items-center gap-0.5">
      {[1, 2, 3].map((n) => <span key={n} className={cn("h-1.5 w-3.5 rounded-full", n <= level ? SEVERITY[level - 1].bar : "bg-ink/[0.12]")} />)}
    </span>
  );
}

function AnswerList({ items }: { items: Answer[] }) {
  return (
    <Inset>
      {items.map((a) => (
        <div key={a.title} className="flex min-h-[50px] items-center gap-3 px-4 py-2">
          <p className="flex-1 text-[15px] text-ink">{a.title}</p>
          <span className="flex items-center gap-2.5">
            {a.meter ? <Meter level={a.meter} /> : null}
            <span className={cn("text-[15px] font-medium", TONE_TEXT[a.tone])}>{a.value}</span>
          </span>
        </div>
      ))}
    </Inset>
  );
}

function ProseCard({ label, text }: { label: string; text: string }) {
  return (
    <section aria-label={label} className="rounded-[18px] bg-ink/[0.035] px-4 py-3.5">
      <h3 className="text-[13px] text-faint sm:text-[12.5px]">{label}</h3>
      <p className="mt-1 whitespace-pre-line text-[15px] leading-[1.55] text-ink [overflow-wrap:anywhere]">{text}</p>
    </section>
  );
}

function Callout({ label, text }: { label: string; text: string }) {
  return (
    <blockquote className="rounded-[18px] bg-gold/[0.09] px-4 py-3.5">
      <p className="text-[13px] font-medium text-gold sm:text-[12.5px]">{label}</p>
      <p className="mt-1 whitespace-pre-line text-[16px] font-medium leading-[1.5] tracking-[-0.01em] text-ink">{text}</p>
    </blockquote>
  );
}

function MoreDetails({ groups }: { groups: ReviewGroup[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button
        type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)}
        className="flex h-11 w-full items-center justify-between rounded-[14px] px-4 text-left text-[14.5px] font-medium text-gold outline-none transition-colors hover:bg-gold/[0.07] active:bg-gold/[0.12] focus-visible:ring-2 focus-visible:ring-gold-strong/50"
      >
        <span>{open ? "Less" : "More"}</span>
        <Sym name="chevronDown" className={cn("h-3.5 w-3.5 transition-transform duration-200", open && "rotate-180")} strokeWidth={2.2} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={SPRING} className="overflow-hidden">
            <div className="space-y-6 pt-4">{groups.map((g, i) => <ReviewGroupView key={g.id} g={g} i={i} />)}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ───────────── Lessons linked to this trade ───────────── */
async function unlinkLesson(entry: JournalEntry, lessonId: string) {
  try {
    await useApp.getState().setEntryLessons(entry.id, (entry.lessonIds ?? []).filter((x) => x !== lessonId));
    toast.success("Lesson unlinked");
  } catch {
    toast.error("Couldn’t unlink the lesson", "Check your connection and try again.");
  }
}

function LinkedLessons({ entry, canEdit, onPick, onPeek }: { entry: JournalEntry; canEdit: boolean; onPick: () => void; onPeek: (id: string) => void }) {
  const { lessons, byId } = useLessonIndex();
  const progress = useReadProgress();
  const ids = entry.lessonIds ?? [];

  if (ids.length === 0) {
    return canEdit ? (
      <button type="button" onClick={onPick} className="flex h-[56px] w-full items-center gap-3 rounded-[18px] bg-ink/[0.035] px-4 text-left outline-none transition-[background-color,transform] hover:bg-ink/[0.06] active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-gold-strong/50">
        <Sym name="plus" className="h-4 w-4 text-gold" strokeWidth={2.2} />
        <span className="flex-1 text-[15px] font-medium text-gold">Link a lesson</span>
      </button>
    ) : <p className="px-1 text-[14px] text-muted">No lessons linked.</p>;
  }

  return (
    <section aria-label="Lessons" className="space-y-3">
      <Inset lead="thumb">
        <AnimatePresence initial={false}>
          {ids.map((id) => {
            const l = byId.get(id);
            const loading = lessons === null;
            const gone = !loading && !l;
            const st = statusOf(progress[id]);
            return (
              <motion.div key={id} layout="position" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.12 } }} transition={SPRING} className="group/row flex min-h-[62px] items-center gap-1 pr-2">
                <button
                  type="button" disabled={gone} onClick={() => onPeek(id)}
                  className="group flex min-w-0 flex-1 items-center gap-3 rounded-[12px] py-2 pl-3 pr-1 text-left outline-none transition-colors hover:bg-ink/[0.03] active:bg-ink/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-strong/50 disabled:pointer-events-none"
                >
                  {loading ? <span className="h-10 w-10 shrink-0 animate-pulse rounded-[10px] bg-ink/[0.07]" /> : <LessonThumb l={l} className={cn("h-10 w-10", gone && "opacity-40 grayscale")} />}
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-[14.5px] font-medium tracking-[-0.01em]", gone ? "text-muted" : "text-ink")}>{l?.title ?? (loading ? "Loading…" : "Lesson unavailable")}</span>
                    <span className="flex items-center gap-1.5 truncate text-[13px] text-muted sm:text-[12.5px]">
                      {l ? `${l.readMins} min · ${fmtShort(l.createdAt)}` : gone ? "No longer available" : " "}
                      {st === "read" && <span className="flex items-center gap-0.5 font-medium text-profit"><Sym name="check" className="h-3 w-3" strokeWidth={2.6} />Read</span>}
                      {st === "reading" && <span className="num font-medium text-gold">{Math.round((progress[id]?.p ?? 0) * 100)}%</span>}
                    </span>
                  </span>
                  {!gone && <Sym name="chevronRight" className="h-4 w-4 shrink-0 text-faint" strokeWidth={2} />}
                </button>
                {canEdit && (
                  <button
                    type="button" aria-label={`Unlink ${l?.title ?? "lesson"}`} title="Unlink" onClick={() => void unlinkLesson(entry, id)}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-faint opacity-0 outline-none transition-[opacity,background-color,color,transform] hover:bg-loss/10 hover:text-loss focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-loss/40 group-hover/row:opacity-100 active:scale-90 sm:h-8 sm:w-8 [@media(hover:none)]:opacity-100"
                  >
                    <Sym name="unlink" className="h-4 w-4" />
                  </button>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
      </Inset>
      {canEdit && <button type="button" onClick={onPick} className={cn(textBtn, "ml-0 pl-1")}><Sym name="plus" className="h-3.5 w-3.5" strokeWidth={2.2} />Add</button>}
    </section>
  );
}

/* ───────────── Right: the story ───────────── */
const PLAN_WORD = { followed: "Followed", partly: "Partly", departed: "Left plan", unknown: "On record" } as const;
const PLAN_TONE = { followed: "good", partly: "warn", departed: "bad", unknown: "plain" } as const;
const TITLES: Record<Exclude<Page, "main">, string> = {
  review: "Review",
  plan: "Plan",
  rules: "Rules",
  limit: "Daily limit",
  news: "Major news",
  lessons: "Lessons",
  notes: "Notes",
};

const QUALITY_BADGE_TONE: Record<SetupQuality, string> = {
  "A+": "border-[#D8B36A]/50 bg-[#D8B36A]/[0.16] text-[#F0D18D] shadow-[0_6px_18px_-8px_rgba(216,179,106,0.55)]",
  A: "border-[#30D158]/45 bg-[#30D158]/[0.15] text-[#5CE17D] shadow-[0_6px_18px_-8px_rgba(48,209,88,0.45)]",
  B: "border-[#FF9F0A]/45 bg-[#FF9F0A]/[0.15] text-[#FFB340] shadow-[0_6px_18px_-8px_rgba(255,159,10,0.4)]",
  C: "border-[#FF453A]/45 bg-[#FF453A]/[0.14] text-[#FF746B] shadow-[0_6px_18px_-8px_rgba(255,69,58,0.4)]",
};

const BIAS_PILL_STYLE: Record<string, { dot: string; label: string; cls: string }> = {
  bullish: { dot: "bg-[#30D158]", label: "Bullish", cls: "border-[#30D158]/30 bg-[#30D158]/[0.1] text-[#5CE17D]" },
  bearish: { dot: "bg-[#FF453A]", label: "Bearish", cls: "border-[#FF453A]/30 bg-[#FF453A]/[0.1] text-[#FF746B]" },
  neutral: { dot: "bg-[#64D2FF]", label: "Neutral", cls: "border-[#64D2FF]/30 bg-[#64D2FF]/[0.1] text-[#70D7FF]" },
  unclear: { dot: "bg-[#8E8E93]", label: "Unclear", cls: "border-white/[0.12] bg-white/[0.05] text-muted" },
};

function GlassNavCard({
  hue,
  icon,
  label,
  value,
  tone: t = "plain",
  onClick,
}: {
  hue: GlassHueId;
  icon: React.ReactNode;
  label: string;
  value?: string;
  tone?: Tone;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex min-h-[54px] w-full items-center gap-3 rounded-[18px] border border-white/[0.08] bg-white/[0.03] px-3.5 py-2.5 text-left shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md outline-none transition-all duration-150 hover:border-white/[0.14] hover:bg-white/[0.055] active:scale-[0.99] focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60"
    >
      <IconTile hue={hue} className="h-8 w-8 rounded-[10px]">{icon}</IconTile>
      <span className="flex-1 text-[14.5px] font-medium tracking-[-0.01em] text-ink">{label}</span>
      {value && <span className={cn("max-w-[140px] truncate text-[13px] font-semibold tabular-nums", TONE_TEXT[t])}>{value}</span>}
      <Sym name="chevronRight" className="h-3.5 w-3.5 shrink-0 text-faint transition-transform duration-150 group-hover:translate-x-0.5" strokeWidth={2.2} />
    </button>
  );
}

function Story({ entry, page, onPage, scroll, onReflect, canEdit, onPickLesson, onPeekLesson, replay, showReplayRow }: { entry: JournalEntry; page: Page; onPage: (p: Page) => void; scroll: boolean; onReflect: () => void; canEdit: boolean; onPickLesson: () => void; onPeekLesson: (id: string) => void; replay: Replay; showReplayRow: boolean }) {
  const reduced = useReducedMotion();
  const rel = relativeDayLabel(entry.date);
  const status = entry.reviewStatus ?? reviewStatusOf(entry);
  const reviewed = status === "reviewed";
  const groups = useMemo(() => buildReviewGroups(entry), [entry]);
  const allEntries = useApp((s) => s.entries);
  const plans = useApp((s) => s.plans);
  const dailyBiasConfig = useApp((s) => s.settings.dailyBiasConfig);
  const dayLimits = useApp((s) => s.settings.dayLimits);
  const challenges = useApp((s) => s.settings.challenges);
  const currency = useApp((s) => s.settings.currency);
  const sym = currencySymbol(currency);
  const hideBalances = useUi((s) => s.hideBalances);
  const challenge = entry.challengeId ? challenges?.find((c) => c.id === entry.challengeId) ?? null : null;
  const settingsHandle = useApp((s) => s.settings.handle);
  const [ownerHandle, setOwnerHandle] = useState<string | null>(settingsHandle ?? null);
  const [entryComments, setEntryComments] = useState<TradeCommentItem[]>([]);
  const [gradingOpen, setGradingOpen] = useState(false);
  const [activeConceptId, setActiveConceptId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState(entry.notes ?? "");
  const [savingInline, setSavingInline] = useState(false);

  useEffect(() => {
    setNotesDraft(entry.notes ?? "");
    setGradingOpen(false);
    setActiveConceptId(null);
  }, [entry.id, entry.notes]);

  const saveInlinePatch = async (patch: Partial<JournalEntry>) => {
    if (!canEdit) return;
    setSavingInline(true);
    try {
      await useApp.getState().updateEntryFast(entry.id, { ...entry, ...patch });
      haptic.success();
    } catch {
      toast.error("Couldn’t save change");
    } finally {
      setSavingInline(false);
    }
  };

  useEffect(() => {
    if (settingsHandle) {
      setOwnerHandle(settingsHandle);
      return;
    }
    let cancelled = false;
    fetch("/api/profile/handle", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { handle?: string | null } | null) => {
        if (!cancelled && d?.handle) setOwnerHandle(d.handle);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [settingsHandle]);

  useEffect(() => {
    if (!ownerHandle) return;
    let cancelled = false;
    fetch(`/api/friends/comments?handle=${encodeURIComponent(ownerHandle)}&entryId=${encodeURIComponent(entry.id)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { comments?: TradeCommentItem[] } | null) => {
        if (!cancelled && Array.isArray(d?.comments)) setEntryComments(d.comments);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [ownerHandle, entry.id]);
  const risk = useMemo(() => dayRisk(entry.date, allEntries, plans, dayLimits), [entry.date, allEntries, plans, dayLimits]);
  const planReview = useMemo(() => reviewPlanForEntry(entry, plans, allEntries, dayLimits), [entry, plans, allEntries, dayLimits]);
  const ff = useForexFactoryNews(entry.date, Boolean(entry.date));
  const nearbyNews = useMemo(
    () => (entry.entryTime ? findNearbyMajorNews(entry.entryTime, ff.events, 15) : null),
    [entry.entryTime, ff.events],
  );
  const answers = useMemo(() => buildAnswers(entry), [entry]);
  const prose = useMemo(() => buildProse(entry), [entry]);
  const extra = useMemo(
    () => groups.filter((g) => g.id !== "r-checklist").map((g) => ({ ...g, rows: g.rows.filter((r) => !HANDLED.has(r.label)) })).filter((g) => g.rows.length > 0),
    [groups],
  );
  const editedAt = entry.review?.reviewedAt ?? entry.reflection?.updatedAt;
  const edited = editedAt ? new Date(editedAt).toLocaleDateString("en-US", { day: "numeric", month: "short" }) : null;

  const prices = (
    [
      entry.entryPrice != null ? ["Entry", String(entry.entryPrice)] : null,
      entry.exitPrice != null ? ["Exit", String(entry.exitPrice)] : null,
      entry.stopLoss != null ? ["Stop", String(entry.stopLoss)] : null,
      entry.takeProfit != null ? ["Target", String(entry.takeProfit)] : null,
    ] as ([string, string] | null)[]
  ).filter((x): x is [string, string] => !!x);
  const facts = [
    entry.entryTime ? (entry.exitTime ? `${entry.entryTime}–${entry.exitTime}` : entry.entryTime) : null,
    entry.holdDuration || null,
    entry.quantity != null ? `Size ${entry.quantity}` : null,
  ].filter(Boolean) as string[];

  const rules: { label: string; ok: boolean | null }[] = entry.preTradeChecklist?.length
    ? entry.preTradeChecklist.map((i) => ({ label: i.label, ok: i.confirmed }))
    : entry.checklist ? checklistItems(entry.checklist).map((i) => ({ label: i.label, ok: i.item.answer })) : [];
  const ruleScore = entry.preTradeChecklist?.length
    ? { confirmed: entry.preTradeChecklist.filter((i) => i.confirmed).length, required: entry.preTradeChecklist.length }
    : entry.checklist ? checklistScore(entry.checklist) : null;

  const verdictKey = entry.review?.outcome?.processVerdict;
  const verdictMap: Record<string, string> = { "a-plus": "A+ trade", "process-success": "Good process", "process-failure": "Needs work" };
  const verdict = verdictKey ? verdictMap[verdictKey] : null;
  const goodProcess = verdictKey !== "process-failure";
  const lesson = entry.reflection?.lesson || entry.review?.concepts?.improve || entry.review?.followUp?.watchNext;
  const hasReview = answers.length > 0 || prose.length > 0 || !!lesson || extra.length > 0;
  const lessonCount = entry.lessonIds?.length ?? 0;

  const newsSummaryValue = ff.loading
    ? "Checking…"
    : nearbyNews
      ? `${nearbyNews.name} (${nearbyNews.time})`
      : ff.hasMajorNews
        ? `${ff.events.length} red-folder`
        : "No major news";
  const newsSummaryTone: Tone = nearbyNews ? "bad" : ff.hasMajorNews ? "warn" : "plain";

  // A page that does not exist for this trade (stepping to another trade) falls back to the main screen.
  const available: Record<Exclude<Page, "main">, boolean> = {
    review: hasReview,
    plan: !!planReview,
    rules: !!ruleScore && rules.length > 0,
    limit: !!risk,
    news: true,
    lessons: canEdit || lessonCount > 0,
    notes: !!entry.notes,
  };
  const cur: Page = page !== "main" && available[page] ? page : "main";
  const sub = cur !== "main";

  return (
    <div className={cn("flex flex-col", scroll && "lg:h-full lg:overflow-hidden")}>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={cur}
          initial={{ opacity: 0, x: sub ? 28 : -28 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: sub ? -28 : 28, transition: { duration: 0.1 } }}
          transition={{ type: "spring", stiffness: 460, damping: 40 }}
          className={cn("flex min-h-0 flex-1 flex-col", scroll && "lg:overflow-hidden")}
        >
          {!sub ? (
            (() => {
              const inheritedPlan = resolveTradePlan(entry, plans);
              const resolvedBiasCfg = resolveDailyBiasConfig(dailyBiasConfig);
              const biasCurrent = inheritedPlan?.dailyBias?.current ?? {};
              const filledConceptCards = resolvedBiasCfg.categories.filter((card) => {
                const val = (biasCurrent as Record<string, unknown>)[card.id];
                if (!val) return false;
                if (typeof val === "string") return val.trim().length > 0;
                if (Array.isArray(val)) return val.length > 0;
                if (typeof val === "object") {
                  return Object.values(val as Record<string, unknown>).some((v) =>
                    typeof v === "string" ? v.trim().length > 0 : Array.isArray(v) ? v.length > 0 : Boolean(v),
                  );
                }
                return false;
              });
              const activeConcept = filledConceptCards.find((c) => c.id === activeConceptId) ?? null;
              const planBiasKey = inheritedPlan?.bias ?? null;
              const planBiasStyle = planBiasKey ? BIAS_PILL_STYLE[planBiasKey] : null;

              const gapMs =
                entry.gapFromPreviousMs ??
                computeTradeGapAndIndex(
                  allEntries.filter((e) => e.id !== entry.id),
                  { id: entry.id, date: entry.date, entryTime: entry.entryTime, exitTime: entry.exitTime, createdAt: entry.createdAt },
                ).gapFromPreviousMs;
              const gapLabel = formatGapShort(gapMs);

              const mfe = typeof entry.maxProfit === "number" && entry.maxProfit > 0 ? entry.maxProfit : 0;
              const mae = typeof entry.maxLoss === "number" && entry.maxLoss > 0 ? entry.maxLoss : 0;
              const maxExcursion = Math.max(mfe, mae, 1);
              const mfePct = Math.min(100, (mfe / maxExcursion) * 100);
              const maePct = Math.min(100, (mae / maxExcursion) * 100);
              const hasExcursion = mfe > 0 || mae > 0;

              const firstNewsTime = nearbyNews?.time ?? ff.events[0]?.time ?? null;
              const newsPillLabel = ff.loading
                ? "News…"
                : ff.events.length > 0
                  ? `${ff.events.length} event${ff.events.length === 1 ? "" : "s"}${firstNewsTime ? ` · ${firstNewsTime}` : ""}`
                  : "No news";

              return (
                <>
                  <div className={cn("flex-1 space-y-5 px-4 pb-6 pt-[62px] sm:px-7", scroll && "lg:min-h-0 lg:overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgb(128_128_128/0.25)_transparent]")}>
                    {/* 1. Hero Liquid Glass Card */}
                    <div className="relative">
                      <div
                        aria-hidden
                        className="pointer-events-none absolute -inset-2 -z-10 rounded-[32px] blur-2xl"
                        style={{
                          background:
                            entry.pnl > 0
                              ? "radial-gradient(65% 75% at 50% 45%, rgba(48,209,88,0.20), transparent 72%)"
                              : entry.pnl < 0
                                ? "radial-gradient(65% 75% at 50% 45%, rgba(255,69,58,0.20), transparent 72%)"
                                : "radial-gradient(65% 75% at 50% 45%, rgba(216,179,106,0.10), transparent 72%)",
                        }}
                      />
                      <div
                        className={cn(
                          "rounded-[24px] border p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-xl",
                          entry.pnl > 0
                            ? "border-[#30D158]/28 bg-[#30D158]/[0.05]"
                            : entry.pnl < 0
                              ? "border-[#FF453A]/28 bg-[#FF453A]/[0.05]"
                              : "border-white/[0.1] bg-white/[0.03]",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="text-[12px] font-medium text-muted">
                              {rel ? `${rel}, ${formatDateMedium(entry.date)}` : formatDateFull(entry.date)}
                            </span>
                            {entry.instrument && entry.instrument !== "—" && (
                              <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2 py-0.5 text-[11px] font-semibold tracking-[0.02em] text-ink">
                                {entry.instrument}
                              </span>
                            )}
                          </div>
                          {entry.direction && (
                            <span
                              className={cn(
                                "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11.5px] font-semibold capitalize",
                                entry.direction === "long"
                                  ? "border-[#30D158]/35 bg-[#30D158]/[0.14] text-[#5CE17D]"
                                  : "border-[#FF453A]/35 bg-[#FF453A]/[0.14] text-[#FF746B]",
                              )}
                            >
                              <span>{entry.direction === "long" ? "↗" : "↘"}</span>
                              <span>{entry.direction}</span>
                            </span>
                          )}
                        </div>

                        <div className="mt-4 flex items-end justify-between gap-3">
                          <div className="min-w-0">
                            <motion.p
                              initial={reduced ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ type: "spring", stiffness: 320, damping: 26 }}
                              className={cn("kpi text-[42px] font-semibold leading-none tracking-[-0.04em] tabular-nums sm:text-[48px]", tone(entry.pnl))}
                            >
                              {formatSignedMoney(entry.pnl, currency, { masked: hideBalances })}
                            </motion.p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              {entry.rr != null && (
                                <span className="rounded-full border border-white/[0.1] bg-white/[0.05] px-2.5 py-0.5 text-[12px] font-semibold tabular-nums text-ink/90">
                                  {entry.rr > 0 ? "+" : ""}{entry.rr}R
                                </span>
                              )}
                              {entry.setup && (
                                <span className="truncate rounded-full border border-white/[0.08] bg-white/[0.04] px-2.5 py-0.5 text-[12px] font-medium text-muted">
                                  {entry.setup}
                                </span>
                              )}
                              {challenge && (
                                <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] py-0.5 pl-1 pr-2.5 text-[11.5px] font-medium text-ink/85">
                                  <FirmBadge source={challenge} size="xs" />
                                  <span className="truncate max-w-[120px]">{challenge.name}</span>
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Editable Setup Quality Badge / Pulsing Gold Grade Dot */}
                          <button
                            type="button"
                            disabled={!canEdit || savingInline}
                            onClick={() => {
                              haptic.selection();
                              setGradingOpen((o) => !o);
                            }}
                            title={entry.setupQuality ? "Change setup quality" : "Grade setup quality"}
                            className={cn(
                              "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-[16px] border px-3.5 text-[16px] font-bold tabular-nums transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/65",
                              entry.setupQuality
                                ? QUALITY_BADGE_TONE[entry.setupQuality]
                                : "border-[#D8B36A]/40 bg-[#D8B36A]/[0.12] text-[13px] font-semibold text-[#F0D18D] hover:bg-[#D8B36A]/[0.18]",
                            )}
                          >
                            {entry.setupQuality ? (
                              <span>{entry.setupQuality}</span>
                            ) : (
                              <>
                                <span className="h-2 w-2 animate-pulse rounded-full bg-[#D8B36A]" aria-hidden />
                                <span>grade</span>
                              </>
                            )}
                          </button>
                        </div>

                        {/* Inline Setup Quality Selector */}
                        <AnimatePresence initial={false}>
                          {gradingOpen && canEdit && (
                            <motion.div
                              key="inline-grade"
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: "auto", opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ type: "spring", stiffness: 320, damping: 28 }}
                              className="overflow-hidden"
                            >
                              <div className="mt-4 border-t border-white/[0.08] pt-3.5">
                                <SetupQualitySelector
                                  layoutId={`autopsy-grade-${entry.id}`}
                                  value={entry.setupQuality ?? null}
                                  onChange={(q) => {
                                    void saveInlinePatch({ setupQuality: q });
                                    setGradingOpen(false);
                                  }}
                                />
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* 2. Entry → Exit Timeline Strip + Duration + Gap */}
                    {(entry.entryPrice != null || entry.exitPrice != null || entry.entryTime || entry.exitTime) && (
                      <section aria-label="Execution timeline" className="rounded-[22px] border border-white/[0.08] bg-white/[0.03] p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md">
                        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2.5">
                          {/* Blue Entry */}
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <IconTile hue="blue" className="h-6 w-6 rounded-[8px]"><GlyphArrowIn /></IconTile>
                              <span className="text-[11.5px] font-semibold text-[#409CFF]">{entry.entryTime || "Entry"}</span>
                            </div>
                            <p className="mt-1.5 truncate text-[17px] font-semibold tracking-[-0.02em] tabular-nums text-ink">
                              {entry.entryPrice != null ? entry.entryPrice : "—"}
                            </p>
                          </div>

                          {/* Center duration connector */}
                          <div className="flex flex-col items-center justify-center gap-1">
                            <div className="flex items-center gap-1">
                              <span className="h-px w-3 bg-white/[0.14]" aria-hidden />
                              <span className="rounded-full border border-white/[0.12] bg-white/[0.06] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-ink/90">
                                {entry.holdDuration || "→"}
                              </span>
                              <span className="h-px w-3 bg-white/[0.14]" aria-hidden />
                            </div>
                          </div>

                          {/* Orange Exit */}
                          <div className="min-w-0 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <span className="text-[11.5px] font-semibold text-[#FFB340]">{entry.exitTime || "Exit"}</span>
                              <IconTile hue="orange" className="h-6 w-6 rounded-[8px]"><GlyphArrowOut /></IconTile>
                            </div>
                            <p className="mt-1.5 truncate text-[17px] font-semibold tracking-[-0.02em] tabular-nums text-ink">
                              {entry.exitPrice != null ? entry.exitPrice : "—"}
                            </p>
                          </div>
                        </div>

                        {(entry.quantity != null || entry.exitReason) && (
                          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
                            {entry.quantity != null && (
                              <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted">
                                Qty {entry.quantity}
                              </span>
                            )}
                            {entry.exitReason && (
                              <span className="rounded-full border border-white/[0.09] bg-white/[0.04] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-muted">
                                {entry.exitReason}
                              </span>
                            )}
                          </div>
                        )}
                      </section>
                    )}

                    {/* 3. Animated MFE / MAE Visual Bar */}
                    {hasExcursion && (
                      <section aria-label="MFE and MAE" className="rounded-[20px] border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-md">
                        <div className="flex items-center justify-between text-[12px] font-semibold tabular-nums">
                          <span className="text-[#FF746B]">{mae > 0 ? `−${sym}${mae.toLocaleString()}` : "—"}</span>
                          <span className="text-[10.5px] font-medium uppercase tracking-[0.08em] text-faint">MAE · Entry · MFE</span>
                          <span className="text-[#5CE17D]">{mfe > 0 ? `+${sym}${mfe.toLocaleString()}` : "—"}</span>
                        </div>
                        <div className="mt-2.5 grid grid-cols-2 items-center gap-0.5">
                          {/* Left half: MAE (red) growing left from center */}
                          <div className="flex h-2.5 justify-end overflow-hidden rounded-l-full bg-white/[0.05]">
                            <motion.div
                              initial={reduced ? false : { width: 0 }}
                              animate={{ width: `${maePct}%` }}
                              transition={{ type: "spring", stiffness: 260, damping: 26 }}
                              className="h-full rounded-l-full bg-gradient-to-l from-[#FF453A]/90 to-[#FF453A]/45"
                            />
                          </div>
                          {/* Right half: MFE (green) growing right from center */}
                          <div className="flex h-2.5 justify-start overflow-hidden rounded-r-full bg-white/[0.05]">
                            <motion.div
                              initial={reduced ? false : { width: 0 }}
                              animate={{ width: `${mfePct}%` }}
                              transition={{ type: "spring", stiffness: 260, damping: 26 }}
                              className="h-full rounded-r-full bg-gradient-to-r from-[#30D158]/90 to-[#30D158]/45"
                            />
                          </div>
                        </div>
                      </section>
                    )}

                    {/* 4. Inherited Daily Plan Row + Single News Pill */}
                    <div className="flex flex-wrap items-center gap-2">
                      {planBiasStyle && (
                        <button
                          type="button"
                          onClick={() => planReview ? onPage("plan") : undefined}
                          className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold backdrop-blur-md transition-opacity hover:opacity-90", planBiasStyle.cls)}
                        >
                          <span className={cn("h-1.5 w-1.5 rounded-full", planBiasStyle.dot)} aria-hidden />
                          <span>{planBiasStyle.label}</span>
                        </button>
                      )}

                      {filledConceptCards.map((card) => {
                        const spec = getConceptHue(card.id);
                        const active = activeConceptId === card.id;
                        return (
                          <button
                            key={card.id}
                            type="button"
                            title={card.label}
                            aria-label={card.label}
                            onClick={() => {
                              haptic.selection();
                              setActiveConceptId(active ? null : card.id);
                            }}
                            className={cn(
                              "grid h-8 w-8 place-items-center rounded-[10px] border transition-all active:scale-95",
                              spec.tile,
                              spec.iconText,
                              active ? "ring-2 ring-[#D8B36A]/65 border-[#D8B36A]/50" : "border-white/[0.1]",
                            )}
                          >
                            <DailyBiasIcon id={card.icon} className="h-4 w-4" />
                          </button>
                        );
                      })}

                      <button
                        type="button"
                        onClick={() => onPage("news")}
                        className={cn(
                          "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium tabular-nums backdrop-blur-md transition-colors hover:bg-white/[0.08]",
                          nearbyNews
                            ? "border-[#FF453A]/35 bg-[#FF453A]/[0.1] text-[#FF746B]"
                            : ff.hasMajorNews
                              ? "border-[#FF9F0A]/30 bg-[#FF9F0A]/[0.09] text-[#FFB340]"
                              : "border-white/[0.1] bg-white/[0.04] text-muted",
                        )}
                      >
                        <span
                          className={cn(
                            "h-1.5 w-1.5 rounded-full",
                            nearbyNews ? "bg-[#FF453A]" : ff.hasMajorNews ? "bg-[#FF9F0A]" : "bg-[#8E8E93]",
                          )}
                          aria-hidden
                        />
                        <span>{newsPillLabel}</span>
                      </button>
                    </div>

                    {/* Selected Daily Bias Concept Card Quick Inspect */}
                    <AnimatePresence initial={false}>
                      {activeConcept && (
                        <motion.div
                          key={`concept-${activeConcept.id}`}
                          initial={{ opacity: 0, y: -4 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ type: "spring", stiffness: 340, damping: 28 }}
                          className="rounded-[16px] border border-white/[0.1] bg-white/[0.04] px-3.5 py-2.5 text-[12.5px] text-ink/90 backdrop-blur-md"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-ink">{activeConcept.label}</span>
                            <button type="button" onClick={() => setActiveConceptId(null)} className="text-[11px] text-muted hover:text-ink">Close</button>
                          </div>
                          <p className="mt-1 text-muted">
                            {(() => {
                              const raw = (biasCurrent as Record<string, unknown>)[activeConcept.id];
                              if (typeof raw === "string") return raw;
                              if (Array.isArray(raw)) return raw.join(" · ");
                              if (raw && typeof raw === "object") {
                                return Object.values(raw as Record<string, unknown>).filter(Boolean).join(" · ");
                              }
                              return "Filled";
                            })()}
                          </p>
                        </motion.div>
                      )}
                    </AnimatePresence>

                    {/* 5. Collapsible Liquid Glass Detail Groups & Nav Cards */}
                    <div className="space-y-2.5">
                      {(entry.stopLoss != null || entry.takeProfit != null || (entry.stopAdjustments?.length ?? 0) > 0) && (
                        <DisclosureRow
                          title="SL / TP"
                          icons={
                            <>
                              <IconTile hue="red" className="h-7 w-7 rounded-[9px]"><GlyphShield /></IconTile>
                              <IconTile hue="green" className="h-7 w-7 rounded-[9px]"><GlyphTarget /></IconTile>
                            </>
                          }
                          hasValue
                          summary={
                            [
                              entry.stopLoss != null ? `SL ${entry.stopLoss}` : null,
                              entry.takeProfit != null ? `TP ${entry.takeProfit}` : null,
                            ]
                              .filter(Boolean)
                              .join(" · ") || undefined
                          }
                          defaultOpen={false}
                        >
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] px-3 py-2.5">
                                <span className="text-[11px] font-medium text-[#FF746B]">Stop loss</span>
                                <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-ink">{entry.stopLoss ?? "—"}</p>
                              </div>
                              <div className="rounded-[14px] border border-white/[0.08] bg-white/[0.025] px-3 py-2.5">
                                <span className="text-[11px] font-medium text-[#5CE17D]">Take profit</span>
                                <p className="mt-0.5 text-[16px] font-semibold tabular-nums text-ink">{entry.takeProfit ?? "—"}</p>
                              </div>
                            </div>
                            {entry.stopAdjustments && entry.stopAdjustments.length > 0 && (
                              <StopTrailSummary
                                adjustments={entry.stopAdjustments}
                                direction={entry.direction}
                                entryPrice={entry.entryPrice ?? null}
                              />
                            )}
                          </div>
                        </DisclosureRow>
                      )}

                      {/* Inline-editable Notes Disclosure Row */}
                      <DisclosureRow
                        title="Notes"
                        icons={
                          <IconTile hue="gold" className="h-7 w-7 rounded-[9px]">
                            <Sym name="pencil" className="h-3.5 w-3.5" strokeWidth={2.1} />
                          </IconTile>
                        }
                        hasValue={Boolean(notesDraft.trim())}
                        summary={notesDraft.trim() ? notesDraft.trim().slice(0, 36) : undefined}
                        defaultOpen={false}
                      >
                        {canEdit ? (
                          <textarea
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                            onBlur={() => {
                              if (notesDraft !== (entry.notes ?? "")) {
                                void saveInlinePatch({ notes: notesDraft });
                              }
                            }}
                            rows={3}
                            placeholder="Notes…"
                            className="w-full resize-none rounded-[14px] border border-white/[0.1] bg-black/25 px-3.5 py-2.5 text-[14px] leading-relaxed text-ink placeholder:text-faint/55 focus:border-[#D8B36A]/55 focus:outline-none"
                          />
                        ) : (
                          <p className="whitespace-pre-line text-[14px] leading-relaxed text-muted">
                            {entry.notes || "—"}
                          </p>
                        )}
                      </DisclosureRow>

                      {/* Colored Tags inline (only renders when tags exist) */}
                      <EntryTags entry={entry} />

                      {hasReview && (
                        <GlassNavCard
                          hue={verdict ? (goodProcess ? "green" : "red") : "gold"}
                          icon={<Sym name="check" className="h-4 w-4" strokeWidth={2.4} />}
                          label="Review"
                          value={verdict ?? undefined}
                          tone={verdict ? (goodProcess ? "good" : "bad") : "plain"}
                          onClick={() => onPage("review")}
                        />
                      )}
                      {available.rules && ruleScore && (
                        <GlassNavCard
                          hue="blue"
                          icon={<Sym name="check" className="h-4 w-4" strokeWidth={2.2} />}
                          label="Rules"
                          value={`${ruleScore.confirmed}/${ruleScore.required}`}
                          tone={ruleScore.confirmed === ruleScore.required ? "good" : "plain"}
                          onClick={() => onPage("rules")}
                        />
                      )}
                      {risk && (
                        <GlassNavCard
                          hue={risk.status === "ok" ? "teal" : "red"}
                          icon={<GlyphShield />}
                          label="Daily limit"
                          value={`${Math.round(Math.min(risk.ratio, 9.99) * 100)}%`}
                          tone={risk.status === "ok" ? "plain" : "bad"}
                          onClick={() => onPage("limit")}
                        />
                      )}
                      {available.lessons && (
                        <GlassNavCard
                          hue="purple"
                          icon={<Sym name="plus" className="h-4 w-4" strokeWidth={2.2} />}
                          label="Lessons"
                          value={lessonCount > 0 ? String(lessonCount) : undefined}
                          onClick={() => onPage("lessons")}
                        />
                      )}
                      {showReplayRow && replay.plan?.ok && (
                        <GlassNavCard
                          hue="indigo"
                          icon={<Sym name="play" className="h-3.5 w-3.5" />}
                          label={replay.busy ? "Opening…" : "Replay"}
                          onClick={replay.start}
                        />
                      )}
                    </div>

                    {ownerHandle && (
                      <div className="pt-2">
                        <TradeCommentsPanel
                          ownerHandle={ownerHandle}
                          entryId={entry.id}
                          comments={entryComments}
                          isOwner
                          onAdded={(c) => setEntryComments((prev) => [...prev, c])}
                          onDeleted={(id) => setEntryComments((prev) => prev.filter((c) => c.id !== id))}
                        />
                      </div>
                    )}
                  </div>

                  {!reviewed && (
                    <div className="shrink-0 border-t border-white/[0.07] bg-surface/85 px-4 pb-[calc(1.5rem+var(--safe-bottom))] pt-3 backdrop-blur-xl dark:bg-[#111217]/85 sm:px-7 sm:pb-6">
                      <button
                        type="button" onClick={onReflect}
                        className="flex h-12 w-full items-center justify-center rounded-full bg-gold-strong text-[15.5px] font-semibold text-on-gold shadow-[0_12px_28px_-10px_rgba(216,179,106,0.55)] outline-none transition-[transform,opacity] hover:opacity-95 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-gold-strong/50 focus-visible:ring-offset-2"
                      >
                        {status === "not_reviewed" ? "Review trade" : "Finish review"}
                      </button>
                    </div>
                  )}
                </>
              );
            })()
          ) : (
            <>
              <header className="flex shrink-0 items-center gap-2 px-4 pb-1 pt-[68px] sm:px-9">
                <button
                  type="button" onClick={() => onPage("main")} aria-label="Back"
                  className="-ml-2.5 grid h-11 w-11 place-items-center rounded-full text-ink outline-none transition-[background-color,transform] hover:bg-ink/[0.06] active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/50 sm:h-9 sm:w-9"
                >
                  <Sym name="chevronLeft" className="h-5 w-5" strokeWidth={2.2} />
                </button>
                <h2 className="flex-1 text-[24px] font-semibold tracking-[-0.03em] text-ink">{TITLES[cur as Exclude<Page, "main">]}</h2>
                {cur === "review" && canEdit && <button type="button" onClick={onReflect} className={textBtn}>Edit</button>}
              </header>

              <div className={cn("flex-1 space-y-5 px-4 pb-[calc(2.5rem+var(--safe-bottom))] pt-5 sm:px-9 sm:pb-10", scroll && "lg:min-h-0 lg:overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgb(128_128_128/0.3)_transparent]")}>
                {cur === "review" && (
                  <>
                    {edited && <p className="-mt-2 text-[13px] text-muted">Reviewed {edited}</p>}
                    {answers.length > 0 && <AnswerList items={answers} />}
                    <EntryTags entry={entry} />
                    {prose.map((p) => <ProseCard key={p.label} label={p.label} text={p.text} />)}
                    {lesson && <Callout label="Next time" text={lesson} />}
                    {extra.length > 0 && <MoreDetails groups={extra} />}
                  </>
                )}

                {cur === "plan" && <PlanVsTrade entry={entry} />}

                {cur === "limit" && risk && <RiskMeter risk={risk} currency={currency} label={`${formatDateMedium(entry.date)} vs your limit`} />}

                {cur === "news" && (
                  <TradeNewsPage
                    date={entry.date}
                    entryTime={entry.entryTime}
                    events={ff.events}
                    hasMajorNews={ff.hasMajorNews}
                    nearby={nearbyNews}
                  />
                )}

                {cur === "lessons" && <LinkedLessons entry={entry} canEdit={canEdit} onPick={onPickLesson} onPeek={onPeekLesson} />}

                {cur === "notes" && <p className="whitespace-pre-line text-[15.5px] leading-[1.6] text-ink">{entry.notes}</p>}

                {cur === "rules" && ruleScore && (
                  <section aria-label="Rules">
                    <div className="mb-4 h-1.5 overflow-hidden rounded-full bg-ink/[0.07]">
                      <motion.div initial={{ width: 0 }} animate={{ width: `${(ruleScore.confirmed / Math.max(1, ruleScore.required)) * 100}%` }} transition={{ type: "spring", stiffness: 120, damping: 24 }} className={cn("h-full rounded-full", ruleScore.confirmed === ruleScore.required ? "bg-profit" : "bg-gold-strong")} />
                    </div>
                    <Inset>
                      {rules.map((r) => (
                        <div key={r.label} className="flex items-start gap-3 px-4 py-3.5">
                          <span className={cn("mt-px grid h-5 w-5 shrink-0 place-items-center rounded-full", r.ok ? "bg-profit/15 text-profit" : r.ok === false ? "bg-loss/15 text-loss" : "bg-ink/[0.07] text-faint")}>
                            {r.ok ? <Sym name="check" className="h-3 w-3" strokeWidth={2.6} /> : r.ok === false ? <Sym name="xmark" className="h-3 w-3" strokeWidth={2.6} /> : null}
                          </span>
                          <p className={cn("text-[14.5px] leading-snug", r.ok === false ? "text-muted" : "text-ink")}>{r.label}</p>
                        </div>
                      ))}
                    </Inset>
                  </section>
                )}
              </div>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/**
 * Push-in subpage (like iOS Settings) for the trade date's Major-Impact (Red-Folder)
 * ForexFactory news events and their exact NY times.
 */
function TradeNewsPage({
  date,
  entryTime,
  events,
  hasMajorNews,
  nearby,
}: {
  date: string;
  entryTime?: string;
  events: { id: string; name: string; currency: string; time: string; timeLabel: string; forecast?: string; previous?: string }[];
  hasMajorNews: boolean;
  nearby: { id: string; name: string; time: string; deltaMinutes: number } | null;
}) {
  return (
    <section aria-label="ForexFactory Major News" className="space-y-4">
      <p className="-mt-2 text-[13px] text-muted">
        ForexFactory high-impact (red-folder) schedule for {formatDateMedium(date)}
      </p>

      {nearby && (
        <Callout
          label="Entry near red-folder release"
          text={`Your ${entryTime} entry was ${nearby.deltaMinutes === 0 ? "at the exact minute of" : `${nearby.deltaMinutes} min from`} ${nearby.name} (${nearby.time} NY).`}
        />
      )}

      {hasMajorNews ? (
        <Inset>
          {events.map((ev) => {
            const isNear = nearby?.id === ev.id;
            return (
              <div key={ev.id} className="flex min-h-[54px] items-center justify-between gap-4 px-4 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-[15px] font-medium text-ink">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-loss" aria-hidden />
                    <span className="truncate">{ev.name}</span>
                  </p>
                  {(ev.forecast || ev.previous) && (
                    <p className="mt-0.5 pl-4 text-[13px] text-muted sm:text-[12.5px]">
                      {[ev.forecast ? `Forecast ${ev.forecast}` : null, ev.previous ? `Prev ${ev.previous}` : null]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                </div>
                <span
                  className={cn(
                    "num shrink-0 text-[14.5px] font-medium",
                    isNear ? "text-loss" : "text-muted",
                  )}
                >
                  {ev.time} NY
                </span>
              </div>
            );
          })}
        </Inset>
      ) : (
        <ProseCard
          label="ForexFactory"
          text={`No major-impact (red-folder) economic releases scheduled on ForexFactory for ${formatDateMedium(date)}.`}
        />
      )}
    </section>
  );
}
