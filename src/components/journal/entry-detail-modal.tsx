"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "motion/react";
import { checklistItems, checklistScore, reviewStatusOf, type JournalEntry } from "@/lib/types";
import { formatDateFull, formatDateMedium, formatSignedMoney, relativeDayLabel } from "@/lib/format";
import { feelingFromReview, feelingOf as feelingByKey } from "@/lib/feelings";
import { mistakeOf as bucketOf } from "@/lib/mistakes";
import { dayRisk } from "@/lib/risk";
import { reviewPlanForEntry } from "@/lib/plan-review";
import { RiskMeter } from "./risk-meter";
import { useImageUrls } from "@/lib/hooks";
import { dataStore } from "@/lib/services/storage";
import { formatVideoDuration, resolveVideoUrl } from "@/lib/videos";
import { PeakProfitSummary, StopTrailSummary } from "./stop-trail-card";
import { TradeTimeline } from "./trade-timeline";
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
import { formatNy12h } from "./ny-time-picker";
import { extractExecutionMemory } from "@/lib/execution-memory";
import { ExecutionMemoryDetailPage, ExecutionMemorySummaryCard } from "./execution-memory-panel";
import { cn } from "@/lib/utils";

const tone = (n: number) => (n > 0 ? "text-profit" : n < 0 ? "text-loss" : "text-muted");
type Page = "main" | "execution" | "review" | "plan" | "rules" | "limit" | "news" | "lessons" | "notes";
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
          className={cn("fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6 md:p-8", covered && "pointer-events-none")}
        >
          <div onClick={onClose} className="absolute inset-0 bg-black/25 backdrop-blur-[18px] backdrop-saturate-150 dark:bg-black/60" />
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 14 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98, y: 6, transition: { duration: 0.14 } }}
            transition={SPRING}
            className={cn(
              "relative flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-[28px] bg-surface shadow-[0_60px_150px_-30px_rgb(0_0_0/0.5),0_16px_40px_-18px_rgb(0_0_0/0.2),0_0_0_0.5px_rgb(0_0_0/0.14)] dark:border dark:border-line-strong dark:shadow-[0_60px_150px_-30px_rgb(0_0_0/0.85),inset_0_1px_0_rgb(255_255_255/0.08)] sm:max-h-[min(90dvh,820px)] sm:rounded-[32px]",
              hasImg ? "h-[min(92dvh,820px)] max-w-[1160px] sm:h-[min(88dvh,820px)]" : "max-w-[540px]",
            )}
          >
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
                className={cn("min-h-0 flex-1 overflow-y-auto", hasImg ? "lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(380px,1fr)] lg:grid-rows-[minmax(0,1fr)] lg:overflow-hidden" : "flex flex-col")}
              >
                {hasImg && <Stage entry={entry} urls={urls} onZoom={setZoomed} onRetryMedia={() => setMediaRetry((n) => n + 1)} replay={replay} />}
                <Story
                  entry={entry} page={page} onPage={setPage} scroll replay={replay} canEdit={!!onEdit}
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
  | { kind: "image"; id: string; name: string };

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
      ...entry.images.map((im): StageMedia => ({ kind: "image", id: im.id, name: im.name })),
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

  useEffect(() => {
    setActive(0);
    setLoadedVideos({});
    setLoadingVideos({});
  }, [entry.id]);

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
  const go = (d: 1 | -1) => setActive((a) => (Math.min(a, n - 1) + d + n) % n);
  const reveal = "opacity-0 transition-[opacity,transform] duration-200 focus-visible:opacity-100 group-hover/stage:opacity-100 [@media(hover:none)]:opacity-100";

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = rate;
  }, [rate, item?.id, url]);

  const cycleRate = () => setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 2 : 1));

  const playbook = useApp((s) => s.settings.playbook);
  const saveSetup = useApp((s) => s.saveSetup);
  const linkedSetup = useMemo(() => {
    const list = playbook ?? [];
    if (entry.setupId) {
      const byId = list.find((s) => s.id === entry.setupId);
      if (byId) return byId;
    }
    const nameKey = entry.setup?.trim().toLowerCase();
    if (!nameKey) return null;
    return list.find((s) => s.name.trim().toLowerCase() === nameKey) ?? null;
  }, [playbook, entry.setupId, entry.setup]);

  const isPinned = Boolean(
    linkedSetup &&
      item?.kind === "image" &&
      (linkedSetup.examples ?? []).some((ex) => ex.imageId === item.id),
  );

  const handlePinToPlaybook = () => {
    if (!linkedSetup || !item || item.kind !== "image") return;
    const existing = linkedSetup.examples ?? [];
    if (existing.some((ex) => ex.imageId === item.id)) {
      toast.success("Already pinned", linkedSetup.name);
      return;
    }
    if (existing.length >= 4) {
      toast.error("Playbook gallery is full", "Remove an example from the setup (max 4) to pin another.");
      return;
    }
    const kind: "a_plus" | "trap" = entry.pnl < 0 ? "trap" : "a_plus";
    const captionBits = [
      entry.instrument && entry.instrument !== "—" ? entry.instrument : null,
      entry.date ? formatDateMedium(entry.date) : null,
      entry.rr != null ? `${entry.rr > 0 ? "+" : ""}${entry.rr}R` : null,
    ].filter(Boolean);
    saveSetup({
      ...linkedSetup,
      examples: [
        ...existing,
        {
          imageId: item.id,
          kind,
          caption: captionBits.join(" · ") || undefined,
          sourceTradeId: entry.id,
          createdAt: Date.now(),
        },
      ],
    });
    toast.success("Pinned to Playbook", `${linkedSetup.name} (${kind === "a_plus" ? "A+ Blueprint" : "Trap / Avoid"})`);
  };

  return (
    <section aria-label="Chart and recording" className="group/stage relative aspect-[16/10] overflow-hidden bg-ink/[0.03] lg:aspect-auto">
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
            <div className="flex flex-col items-center gap-2 text-center text-[12.5px] text-faint">
              <span>Recording unavailable in Drive</span>
              <button
                type="button"
                onClick={() => void loadVideoOnDemand(item.id)}
                className="rounded-full border border-line-strong bg-surface/80 px-3 py-1 text-[11.5px] font-medium text-ink hover:bg-ink/[0.06]"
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
            <div className="flex flex-col items-center gap-2 text-center text-[12.5px] text-faint">
              <span>Chart unavailable in Drive</span>
              <span
                role="button"
                tabIndex={0}
                onClick={(e) => { e.stopPropagation(); onRetryMedia(); }}
                onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); onRetryMedia(); } }}
                className="cursor-pointer rounded-full border border-line-strong bg-surface/80 px-3 py-1 text-[11.5px] font-medium text-ink hover:bg-ink/[0.06]"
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
                onClick={() => setActive(k)}
                className={cn(
                  "flex items-center justify-center rounded-full transition-all duration-300",
                  m.kind === "video"
                    ? cn("h-2", k === i ? "w-5 bg-gold-strong" : "w-2 bg-gold-strong/45 hover:bg-gold-strong/75")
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
      {url && item && (
        <div className="absolute bottom-4 right-4 z-20 flex items-center gap-1.5">
          {linkedSetup && item.kind === "image" && (
            <button
              type="button"
              onClick={handlePinToPlaybook}
              className={cn(
                "flex h-10 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium outline-none active:scale-95 focus-visible:ring-2 focus-visible:ring-gold-strong/60",
                glass,
                isPinned ? "text-gold-deep" : reveal,
              )}
              title={isPinned ? `Pinned to ${linkedSetup.name}` : `Pin chart to ${linkedSetup.name}`}
            >
              {isPinned ? (
                <>
                  <Sym name="check" className="h-3.5 w-3.5 text-gold-deep" strokeWidth={2.4} />
                  <span>Pinned</span>
                </>
              ) : (
                <span>Pin to Playbook</span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => onZoom({ url, kind: item.kind })}
            aria-label="Full screen"
            className={cn("grid h-10 w-10 place-items-center rounded-full outline-none active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/60", glass, reveal)}
          >
            <Sym name="expand" className="h-4 w-4" />
          </button>
        </div>
      )}
    </section>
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
              <p className="text-[12.5px] text-faint">{r.label}</p>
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
      <h3 className="text-[12.5px] text-faint">{label}</h3>
      <p className="mt-1 whitespace-pre-line text-[15px] leading-[1.55] text-ink [overflow-wrap:anywhere]">{text}</p>
    </section>
  );
}

function Callout({ label, text }: { label: string; text: string }) {
  return (
    <blockquote className="rounded-[18px] bg-gold/[0.09] px-4 py-3.5">
      <p className="text-[12.5px] font-medium text-gold">{label}</p>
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
                    <span className="flex items-center gap-1.5 truncate text-[12.5px] text-muted">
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
                    className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-faint opacity-0 outline-none transition-[opacity,background-color,color,transform] hover:bg-loss/10 hover:text-loss focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-loss/40 group-hover/row:opacity-100 active:scale-90 [@media(hover:none)]:opacity-100"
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
  execution: "Execution memory",
  review: "Review",
  plan: "Plan",
  rules: "Rules",
  limit: "Daily limit",
  news: "Major news",
  lessons: "Lessons",
  notes: "Notes",
};

function Story({ entry, page, onPage, scroll, onReflect, canEdit, onPickLesson, onPeekLesson, replay, showReplayRow }: { entry: JournalEntry; page: Page; onPage: (p: Page) => void; scroll: boolean; onReflect: () => void; canEdit: boolean; onPickLesson: () => void; onPeekLesson: (id: string) => void; replay: Replay; showReplayRow: boolean }) {
  const rel = relativeDayLabel(entry.date);
  const status = entry.reviewStatus ?? reviewStatusOf(entry);
  const reviewed = status === "reviewed";
  const groups = useMemo(() => buildReviewGroups(entry), [entry]);
  const allEntries = useApp((s) => s.entries);
  const plans = useApp((s) => s.plans);
  const dayLimits = useApp((s) => s.settings.dayLimits);
  const currency = useApp((s) => s.settings.currency);
  const hideBalances = useUi((s) => s.hideBalances);
  const settingsHandle = useApp((s) => s.settings.handle);
  const [ownerHandle, setOwnerHandle] = useState<string | null>(settingsHandle ?? null);
  const [entryComments, setEntryComments] = useState<TradeCommentItem[]>([]);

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
  const execMemory = useMemo(() => extractExecutionMemory(entry), [entry]);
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

  const rawInitialStop = execMemory.initialSl ?? entry.initialStopLoss ?? entry.stopLoss ?? null;
  const stopIsLegacyTrailed =
    rawInitialStop != null &&
    entry.entryPrice != null &&
    entry.direction != null &&
    execMemory.slStats.count > 0 &&
    (entry.direction === "long" ? rawInitialStop >= entry.entryPrice : rawInitialStop <= entry.entryPrice);
  const initialStop = stopIsLegacyTrailed ? null : rawInitialStop;
  const initialTarget = execMemory.initialTp ?? entry.takeProfit ?? null;
  const trailedSl = execMemory.slStats.count > 0 ? (execMemory.finalSl ?? (stopIsLegacyTrailed ? rawInitialStop : null)) : null;
  const trailedTp = execMemory.tpStats.count > 0 ? execMemory.finalTp : null;

  const prices = (
    [
      entry.entryPrice != null ? ["Entry", String(entry.entryPrice)] : null,
      entry.exitPrice != null ? ["Exit", String(entry.exitPrice)] : null,
      initialStop != null ? ["Stop", String(initialStop)] : null,
      initialTarget != null ? ["Target", String(initialTarget)] : null,
      trailedSl != null
        ? [
            execMemory.slStats.trailedCount > 0 ? "Trailed SL" : "Moved SL",
            `${trailedSl}${execMemory.slStats.count > 1 ? ` ×${execMemory.slStats.count}` : ""}`,
          ]
        : null,
      trailedTp != null
        ? [
            "Trailed TP",
            `${trailedTp}${execMemory.tpStats.count > 1 ? ` ×${execMemory.tpStats.count}` : ""}`,
          ]
        : null,
    ] as ([string, string] | null)[]
  ).filter((x): x is [string, string] => !!x);
  const facts = [
    entry.entryTime
      ? entry.exitTime
        ? `${formatNy12h(entry.entryTime)} – ${formatNy12h(entry.exitTime)} NY`
        : `${formatNy12h(entry.entryTime)} NY`
      : null,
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

  const execRowSummary = useMemo(() => {
    if (!execMemory.hasMemory) return undefined;
    const bits: string[] = [];
    if (execMemory.slStats.count > 0) bits.push(`${execMemory.slStats.count} SL`);
    if (execMemory.tpStats.count > 0) bits.push(`${execMemory.tpStats.count} TP`);
    if (execMemory.partialStats.count > 0) bits.push(`${execMemory.partialStats.count} partial${execMemory.partialStats.count === 1 ? "" : "s"}`);
    if (execMemory.scaleInStats.count > 0) bits.push(`${execMemory.scaleInStats.count} add${execMemory.scaleInStats.count === 1 ? "" : "s"}`);
    if (bits.length === 0 && execMemory.psychology.disciplineScore != null) {
      bits.push(`${execMemory.psychology.disciplineScore}/100`);
    }
    return bits.length > 0 ? bits.join(" · ") : "Captured";
  }, [execMemory]);
  const execRowTone: Tone =
    execMemory.slStats.widenedCount > 0 || execMemory.partialStats.fearCount > 0 || execMemory.scaleInStats.averagingRiskCount > 0
      ? "bad"
      : execMemory.psychology.disciplineScore != null && execMemory.psychology.disciplineScore >= 75
        ? "good"
        : "plain";

  // A page that does not exist for this trade (stepping to another trade) falls back to the main screen.
  const available: Record<Exclude<Page, "main">, boolean> = {
    execution: execMemory.hasMemory,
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
            <>
              <header className="shrink-0 px-6 pt-16 sm:px-9 sm:pt-[68px]">
                <p className="text-[13px] text-muted">{rel ? `${rel}, ${formatDateFull(entry.date)}` : formatDateFull(entry.date)}</p>
                <h2 className="mt-1 text-[26px] font-semibold capitalize leading-tight tracking-[-0.03em] text-ink">
                  {[entry.instrument !== "—" ? entry.instrument : null, entry.direction].filter(Boolean).join(" ") || "Trade"}
                </h2>
                {entry.setup && <p className="mt-0.5 truncate text-[14px] text-muted">{entry.setup}</p>}
                <div className="mt-5 flex items-baseline gap-3">
                  <motion.p initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 320, damping: 26 }} className={cn("kpi text-[52px] leading-none tracking-[-0.045em] tabular-nums", tone(entry.pnl))}>
                    {formatSignedMoney(entry.pnl, currency, { masked: hideBalances })}
                  </motion.p>
                  {entry.rr != null && <p className="num text-[16px] text-gold">{entry.rr > 0 ? "+" : ""}{entry.rr}R</p>}
                </div>
                {verdict && (
                  <p className="mt-3 flex items-center gap-2 text-[14.5px] font-medium text-ink">
                    <span className={cn("h-2 w-2 rounded-full", goodProcess ? "bg-profit" : "bg-loss")} />{verdict}
                  </p>
                )}
              </header>

              <div className={cn("flex-1 px-9 pb-6 pt-7", scroll && "lg:min-h-0 lg:overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgb(128_128_128/0.3)_transparent]")}>
                {prices.length > 0 && (
                  <section aria-label="Prices" className="mb-6">
                    <dl className="grid grid-cols-[repeat(auto-fit,minmax(78px,1fr))] gap-x-4 gap-y-3">
                      {prices.map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="text-[12.5px] text-faint">{k}</dt>
                          <dd className="num mt-0.5 text-[17px] font-semibold tracking-[-0.02em] text-ink">{v}</dd>
                        </div>
                      ))}
                    </dl>
                    {execMemory.partials.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {execMemory.partials.map((p) => (
                          <span
                            key={p.partialNumber}
                            className="num inline-flex items-center gap-1.5 rounded-full bg-ink/[0.05] px-2.5 py-0.5 text-[12px] text-ink"
                          >
                            <span className="text-faint">
                              {execMemory.partials.length > 1 ? `P${p.partialNumber}` : "Partial"}
                            </span>
                            <span className="font-medium">{p.qty} qty</span>
                            {p.rAtTime != null && (
                              <span className={cn("font-semibold", p.rAtTime >= 0 ? "text-profit" : "text-loss")}>
                                {p.rAtTime >= 0 ? `+${p.rAtTime}` : p.rAtTime}R
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    )}
                    {facts.length > 0 && <p className="num mt-3 text-[13px] text-muted">{facts.join("  ·  ")}</p>}
                  </section>
                )}

                {execMemory.hasMemory && (
                  <ExecutionMemorySummaryCard
                    memory={execMemory}
                    currency={currency}
                    onOpenDetail={() => onPage("execution")}
                  />
                )}

                {!execMemory.hasMemory && entry.stopAdjustments && entry.stopAdjustments.length > 0 && (
                  <div className="mb-6">
                    <StopTrailSummary
                      adjustments={entry.stopAdjustments}
                      direction={entry.direction}
                      entryPrice={entry.entryPrice ?? null}
                    />
                  </div>
                )}

                {!execMemory.hasMemory && (entry.maxProfit != null || (entry.maxLoss != null && entry.maxLoss > 0) || entry.exitReason) && (
                  <div className="mb-6">
                    <PeakProfitSummary entry={entry} />
                  </div>
                )}

                <TradeTimeline entry={entry} canEdit={canEdit} />

                <nav aria-label="Details" className="divide-y divide-ink/[0.07] border-y border-ink/[0.07]">
                  {execMemory.hasMemory && <NavRow label="Execution memory" value={execRowSummary} tone={execRowTone} onClick={() => onPage("execution")} />}
                  {hasReview && <NavRow label="Review" value={verdict ?? undefined} tone={verdict ? (goodProcess ? "good" : "bad") : "plain"} onClick={() => onPage("review")} />}
                  {planReview && <NavRow label="Plan" value={PLAN_WORD[planReview.verdict]} tone={PLAN_TONE[planReview.verdict]} onClick={() => onPage("plan")} />}
                  {available.rules && ruleScore && <NavRow label="Rules" value={`${ruleScore.confirmed} of ${ruleScore.required}`} tone={ruleScore.confirmed === ruleScore.required ? "good" : "plain"} onClick={() => onPage("rules")} />}
                  {risk && <NavRow label="Daily limit" value={`${Math.round(Math.min(risk.ratio, 9.99) * 100)}%`} tone={risk.status === "ok" ? "plain" : "bad"} onClick={() => onPage("limit")} />}
                  <NavRow label="Major news" value={newsSummaryValue} tone={newsSummaryTone} onClick={() => onPage("news")} />
                  {available.lessons && <NavRow label="Lessons" value={lessonCount > 0 ? String(lessonCount) : "Add"} onClick={() => onPage("lessons")} />}
                  {entry.notes && <NavRow label="Notes" onClick={() => onPage("notes")} />}
                  {showReplayRow && replay.plan?.ok && (
                    <button type="button" onClick={replay.start} disabled={replay.busy} className="group flex h-[58px] w-full items-center gap-3 px-1 text-left outline-none transition-colors hover:bg-ink/[0.03] active:bg-ink/[0.06] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold-strong/50 disabled:opacity-50">
                      <span className="flex-1 text-[16px] tracking-[-0.01em] text-ink">{replay.busy ? "Opening…" : "Replay"}</span>
                      <Sym name="play" className="h-3.5 w-3.5 text-faint" />
                    </button>
                  )}
                </nav>

                {ownerHandle && (
                  <div className="mt-6">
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
                <div className="shrink-0 px-9 pb-8 pt-2">
                  <button
                    type="button" onClick={onReflect}
                    className="flex h-12 w-full items-center justify-center rounded-full bg-gold-strong text-[15.5px] font-semibold text-on-gold outline-none transition-[transform,opacity] hover:opacity-95 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-gold-strong/50 focus-visible:ring-offset-2"
                  >
                    {status === "not_reviewed" ? "Review trade" : "Finish review"}
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <header className="flex shrink-0 items-center gap-2 px-9 pb-1 pt-[68px]">
                <button
                  type="button" onClick={() => onPage("main")} aria-label="Back"
                  className="-ml-2.5 grid h-9 w-9 place-items-center rounded-full text-ink outline-none transition-[background-color,transform] hover:bg-ink/[0.06] active:scale-90 focus-visible:ring-2 focus-visible:ring-gold-strong/50"
                >
                  <Sym name="chevronLeft" className="h-5 w-5" strokeWidth={2.2} />
                </button>
                <h2 className="flex-1 text-[24px] font-semibold tracking-[-0.03em] text-ink">{TITLES[cur as Exclude<Page, "main">]}</h2>
                {cur === "review" && canEdit && <button type="button" onClick={onReflect} className={textBtn}>Edit</button>}
              </header>

              <div className={cn("flex-1 space-y-5 px-9 pb-10 pt-5", scroll && "lg:min-h-0 lg:overflow-y-auto [scrollbar-width:thin] [scrollbar-color:rgb(128_128_128/0.3)_transparent]")}>
                {cur === "execution" && <ExecutionMemoryDetailPage memory={execMemory} currency={currency} />}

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
                    <p className="mt-0.5 pl-4 text-[12.5px] text-muted">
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
