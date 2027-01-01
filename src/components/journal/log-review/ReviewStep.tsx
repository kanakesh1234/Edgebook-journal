"use client";

import "./tokens.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { EntryImage, SetupQuality } from "@/lib/types";
import { formatSignedMoney } from "@/lib/format";
import { useApp } from "@/lib/store";
import { dataStore } from "@/lib/services/storage";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { FEELINGS, type FeelingKey } from "@/lib/feelings";
import { MISTAKE_CATEGORIES, categoryOf } from "@/lib/mistakes";
import { auditLabel } from "@/lib/audit";
import { computePeakCapture, summarizeStopTrail } from "@/lib/stop-trail";
import { detectKillZoneFromTime, resolveTradePlan } from "@/lib/trade-timing";
import { resolveImageUrl } from "@/lib/images";
import type { AutopsyState, ReviewFieldKey } from "../autopsy";
import { TagPanel } from "../tag-panel";
import { RiskMeter } from "../risk-meter";
import { IconCheckMark, IconChevron, IconTrail } from "./icons";
import { usePaletteOverride } from "./usePaletteOverride";
import { GlassCard, InsetGroup, InsetRow, Pill, SegmentedControl, SPRING_PRESS } from "@/components/ui/apple";

const INLINE_FEELINGS = FEELINGS.slice(0, 6);
const OVERFLOW_FEELINGS = FEELINGS.slice(6);

const GRADES: { id: SetupQuality; label: string }[] = [
  { id: "A+", label: "A+" },
  { id: "A", label: "A" },
  { id: "B", label: "B" },
  { id: "C", label: "C" },
];

const MISTAKES: { key: string; label: string }[] = [
  { key: "none", label: "No mistake" },
  { key: "early", label: "Entered early" },
  { key: "chased", label: "Chased price" },
  { key: "no-setup", label: "No setup" },
  { key: "moved-stop", label: "Moved stop" },
  { key: "early-exit", label: "Closed early" },
  { key: "size", label: "Oversized" },
  { key: "revenge", label: "Revenge" },
  { key: "other", label: "Other" },
];

type Blunder = 0 | 1 | 2 | 3;
const BLUNDER_LEVELS: { level: 1 | 2 | 3; label: string; noun: string; caption: string }[] = [
  { level: 1, label: "Slip", noun: "slip", caption: "Small deviation with little cost." },
  { level: 2, label: "Costly", noun: "costly error", caption: "A rule was broken and it hurt." },
  { level: 3, label: "Blunder", noun: "blunder", caption: "Serious breach of your process." },
];

const EXPAND = { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const };

function MoreFeelingsPopover({
  selected,
  onSelect,
  palette,
  grayscale,
}: {
  selected: FeelingKey | "";
  onSelect: (key: FeelingKey) => void;
  palette: string;
  grayscale: boolean;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  const updatePos = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const popW = 292;
    const popH = 188;
    const spaceBelow = window.innerHeight - r.bottom;
    const top = spaceBelow >= popH + 12 ? r.bottom + 8 : Math.max(12, r.top - popH - 8);
    const left = Math.max(12, Math.min(window.innerWidth - popW - 12, r.left));
    setPos({ top, left });
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || popRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", updatePos);
    window.addEventListener("scroll", updatePos, true);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", updatePos);
      window.removeEventListener("scroll", updatePos, true);
    };
  }, [open, updatePos]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          haptic.selection();
          if (!open) updatePos();
          setOpen((v) => !v);
        }}
        className="lr-pill inline-flex h-8 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium"
        data-selected={open}
      >
        <span>More</span>
        <span aria-hidden className="text-[11px] opacity-70">
          ···
        </span>
      </button>

      {open &&
        pos &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="lr-scope"
            data-lr-palette={palette}
            data-lr-gray={grayscale ? "1" : undefined}
            style={{ position: "fixed", top: pos.top, left: pos.left, width: 292, zIndex: 110 }}
          >
            <motion.div
              ref={popRef}
              role="dialog"
              aria-label="More feelings"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
              animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -2 }}
              transition={{ duration: 0.16 }}
              className="lr-card p-3 shadow-2xl"
              style={{
                background: "var(--lr-bg-elevated)",
                backdropFilter: "blur(24px)",
                WebkitBackdropFilter: "blur(24px)",
              }}
            >
              <p className="lr-section-label mb-2.5 px-1">More feelings</p>
              <div className="flex flex-wrap gap-1.5">
                {OVERFLOW_FEELINGS.map((f) => (
                  <Pill
                    key={f.key}
                    size="xs"
                    selected={selected === f.key}
                    tone="gold"
                    onClick={() => {
                      haptic.selection();
                      onSelect(f.key);
                      setOpen(false);
                    }}
                  >
                    {f.label}
                  </Pill>
                ))}
              </div>
            </motion.div>
          </div>,
          document.body,
        )}
    </>
  );
}

/** Clean Charts Island Card with lazy resolved thumbnails + full-screen Liquid Glass lightbox viewer. */
function ReviewChartsIsland({
  images,
  onAddChart,
}: {
  images: EntryImage[];
  onAddChart?: () => void;
}) {
  const reduce = useReducedMotion();
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    for (const img of images) {
      if (urls[img.id]) continue;
      void resolveImageUrl(img.id, (id) => dataStore.getImage(id)).then((u) => {
        if (active && u) {
          setUrls((prev) => (prev[img.id] ? prev : { ...prev, [img.id]: u }));
        }
      });
    }
    return () => {
      active = false;
    };
  }, [images, urls]);

  useEffect(() => {
    if (lightboxIdx === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setLightboxIdx(null);
      } else if (e.key === "ArrowRight" && images.length > 1) {
        setLightboxIdx((i) => (i === null ? null : (i + 1) % images.length));
      } else if (e.key === "ArrowLeft" && images.length > 1) {
        setLightboxIdx((i) => (i === null ? null : (i - 1 + images.length) % images.length));
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [lightboxIdx, images.length]);

  const activeImg = lightboxIdx !== null ? images[lightboxIdx] : null;
  const activeUrl = activeImg ? urls[activeImg.id] : null;

  if (images.length === 0) {
    return (
      <GlassCard padding="sm">
        <div className="flex items-center justify-between gap-3 px-1 py-0.5">
          <div className="min-w-0">
            <span className="lr-section-label block">Charts</span>
            <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--lr-text-muted)" }}>
              No chart attached yet
            </p>
          </div>
          {onAddChart && (
            <motion.button
              type="button"
              whileTap={reduce ? undefined : { scale: 0.96 }}
              transition={SPRING_PRESS}
              onClick={() => {
                haptic.selection();
                onAddChart();
              }}
              className="lr-pill shrink-0 rounded-full px-3 py-1.5 text-[12px] font-semibold"
            >
              Add chart
            </motion.button>
          )}
        </div>
      </GlassCard>
    );
  }

  return (
    <>
      <GlassCard padding="md" className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="lr-section-label">Charts</span>
            <span className="text-[11.5px] font-medium tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
              {images.length}
            </span>
          </div>
          {onAddChart && (
            <button
              type="button"
              onClick={() => {
                haptic.selection();
                onAddChart();
              }}
              className="text-[12px] font-medium transition-colors hover:underline"
              style={{ color: "var(--lr-accent-bright)" }}
            >
              Manage
            </button>
          )}
        </div>

        <div className={cn("grid gap-2.5", images.length > 1 ? "grid-cols-2" : "grid-cols-1")}>
          {images.map((img, i) => {
            const src = urls[img.id];
            return (
              <motion.button
                key={img.id}
                type="button"
                whileTap={reduce ? undefined : { scale: 0.985 }}
                transition={SPRING_PRESS}
                aria-label={`Open chart ${i + 1} full screen`}
                onClick={() => {
                  haptic.selection();
                  setLightboxIdx(i);
                }}
                className="group relative aspect-[16/10] w-full overflow-hidden rounded-[14px] border text-left transition-colors"
                style={{
                  borderColor: "var(--lr-border)",
                  background: "var(--lr-bg-elevated)",
                }}
              >
                {src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={src}
                    alt={img.name || `Chart ${i + 1}`}
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                ) : (
                  <div className="grid h-full w-full place-items-center text-[12px]" style={{ color: "var(--lr-text-muted)" }}>
                    Loading…
                  </div>
                )}
                <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/65 to-transparent px-2.5 py-1.5 text-[11px] font-medium text-white/90 opacity-0 transition-opacity group-hover:opacity-100">
                  Tap to expand
                </span>
              </motion.button>
            );
          })}
        </div>
      </GlassCard>

      {lightboxIdx !== null &&
        activeImg &&
        typeof document !== "undefined" &&
        createPortal(
          <AnimatePresence>
            <motion.div
              key="review-chart-lightbox"
              role="dialog"
              aria-modal="true"
              aria-label="Chart full screen viewer"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              onClick={() => setLightboxIdx(null)}
              className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 p-4 sm:p-8"
              style={{ backdropFilter: "blur(24px)", WebkitBackdropFilter: "blur(24px)" }}
            >
              <button
                type="button"
                aria-label="Close chart viewer"
                onClick={() => setLightboxIdx(null)}
                className="absolute right-5 top-5 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/10 text-[18px] text-white transition-colors hover:bg-white/20"
              >
                ×
              </button>
              {images.length > 1 && (
                <>
                  <button
                    type="button"
                    aria-label="Previous chart"
                    onClick={(e) => {
                      e.stopPropagation();
                      haptic.selection();
                      setLightboxIdx((i) => (i === null ? null : (i - 1 + images.length) % images.length));
                    }}
                    className="absolute left-4 sm:left-6 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
                  >
                    ‹
                  </button>
                  <button
                    type="button"
                    aria-label="Next chart"
                    onClick={(e) => {
                      e.stopPropagation();
                      haptic.selection();
                      setLightboxIdx((i) => (i === null ? null : (i + 1) % images.length));
                    }}
                    className="absolute right-4 sm:right-6 grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-white/10 text-white hover:bg-white/20"
                  >
                    ›
                  </button>
                </>
              )}
              <div onClick={(e) => e.stopPropagation()} className="max-h-[86vh] max-w-[92vw]">
                {activeUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activeUrl}
                    alt={activeImg.name || "Trade chart"}
                    className="max-h-[84vh] max-w-[90vw] rounded-2xl border border-white/10 object-contain shadow-2xl"
                  />
                )}
              </div>
            </motion.div>
          </AnimatePresence>,
          document.body,
        )}
    </>
  );
}

export function ReviewStep({
  a,
  embedded = false,
  highlightField,
  highlightSeq = 0,
  onAddChart,
}: {
  a: AutopsyState;
  embedded?: boolean;
  highlightField?: ReviewFieldKey | null;
  highlightSeq?: number;
  onAddChart?: () => void;
}) {
  const { palette, grayscale } = usePaletteOverride();
  const plans = useApp((s) => s.plans);
  const dailyPlans = useApp((s) => s.dailyPlans);
  const entry = a.entry;
  const fieldRefs = useRef<Partial<Record<ReviewFieldKey, HTMLDivElement | null>>>({});

  useEffect(() => {
    if (!highlightField || highlightSeq <= 0) return;
    const el = fieldRefs.current[highlightField];
    if (el) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [highlightField, highlightSeq]);

  if (!entry) return null;

  const inheritedPlan = resolveTradePlan(entry, plans, dailyPlans);
  const planBias =
    inheritedPlan?.dailyBias?.current?.dailyBias ??
    (inheritedPlan?.bias
      ? { id: inheritedPlan.bias, label: inheritedPlan.bias.charAt(0).toUpperCase() + inheritedPlan.bias.slice(1) }
      : null);
  const planKillZone = inheritedPlan?.killZone ?? detectKillZoneFromTime(entry.entryTime);
  const contextMeta = [
    inheritedPlan ? (planBias?.label ? `Plan · ${planBias.label}` : "Plan") : null,
    planKillZone || null,
  ]
    .filter(Boolean)
    .join(" · ");

  const holdMeta =
    entry.holdDuration ||
    (entry.holdMinutes != null
      ? entry.holdMinutes < 60
        ? `${entry.holdMinutes} min`
        : `${Math.floor(entry.holdMinutes / 60)}h${entry.holdMinutes % 60 ? ` ${entry.holdMinutes % 60}m` : ""}`
      : null);

  const priceMeta =
    entry.entryPrice != null && entry.exitPrice != null
      ? `${entry.entryPrice} → ${entry.exitPrice}`
      : entry.entryPrice != null
        ? `Entry ${entry.entryPrice}`
        : null;

  const capture = computePeakCapture(entry.maxProfit, entry.pnl);
  const mfeVal = entry.maxProfit != null && entry.maxProfit > 0 ? entry.maxProfit : 0;
  const maeVal = entry.maxLoss != null && entry.maxLoss > 0 ? Math.abs(entry.maxLoss) : 0;
  const excursionTotal = mfeVal + maeVal;
  const trail = summarizeStopTrail(entry.stopAdjustments, entry.direction, entry.entryPrice ?? null);

  const noMistake = a.mistake === "none";
  const hasMistake = a.mistake !== "" && !noMistake;
  const otherOpen = a.mistake === "other" && (a.mistakeOther.trim().length === 0 || a.editing === "mistake");
  const askMistake = a.goodProcess !== null && (a.mistake === "" || a.editing === "mistake" || otherOpen);
  const askBlunder = hasMistake && !otherOpen && a.editing !== "category" && (!a.blunderDone || a.editing === "blunder");
  const askNote = hasMistake && !otherOpen && a.blunderDone && a.editing === null;
  const askLesson = a.mistake !== "" && !otherOpen && (noMistake || a.blunderDone) && a.editing === null;
  const shownMistake = a.pending?.kind === "mistake" ? a.pending.value : a.mistake;
  const shownBlunder = a.pending?.kind === "blunder" ? a.pending.value : a.blunder ? String(a.blunder) : "";
  const noun = a.blunder ? BLUNDER_LEVELS[a.blunder - 1]!.noun : "mistake";

  const effectiveQuality = a.setupQuality ?? entry.setupQuality ?? null;
  const selectedOverflowFeeling = OVERFLOW_FEELINGS.find((f) => f.key === a.emotion) ?? null;

  const isFieldUnanswered = (field: ReviewFieldKey): boolean => {
    if (field === "setupQuality") return !effectiveQuality;
    if (field === "followedPlan") return a.followedPlan === null;
    if (field === "emotion") return a.emotion === "";
    if (field === "goodProcess") return a.goodProcess === null;
    if (field === "mistake") return a.mistake === "";
    if (field === "blunder") return !a.blunderDone;
    if (field === "mistakeNote") return a.mistakeNote.trim().length === 0;
    if (field === "lesson") return a.lesson.trim().length === 0;
    return false;
  };

  const hlStyle = (field: ReviewFieldKey, extra?: React.CSSProperties): React.CSSProperties | undefined => {
    const active = highlightField === field && highlightSeq > 0 && isFieldUnanswered(field);
    if (!active && !extra) return undefined;
    return {
      ...extra,
      ...(active ? { boxShadow: "0 0 0 2px var(--lr-accent-border)", borderRadius: "14px" } : null),
    };
  };

  const mObj = MISTAKES.find((x) => x.key === a.mistake);
  const bObj = a.blunder ? BLUNDER_LEVELS[a.blunder - 1] : null;
  const mLabel = a.mistake === "other" && a.mistakeOther.trim() ? a.mistakeOther.trim() : mObj?.label;

  return (
    <div
      className={cn("lr-scope lr-ambient-layer space-y-4 pb-6", !embedded && "lr-wide")}
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      {/* 1. Calm Header */}
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2
            className="text-[28px] sm:text-[32px] font-semibold tracking-[-0.03em] leading-tight"
            style={{ color: "var(--lr-text-primary)" }}
          >
            Review
          </h2>
          {contextMeta && (
            <p className="mt-0.5 text-[13px] font-medium" style={{ color: "var(--lr-text-muted)" }}>
              {contextMeta}
            </p>
          )}
        </div>
      </div>

      {/* 2. Trade Summary Card */}
      <GlassCard padding="md" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px] font-medium tabular-nums">
              {entry.direction && (
                <span
                  className="font-semibold"
                  style={{ color: entry.direction === "long" ? "var(--lr-profit)" : "var(--lr-loss)" }}
                >
                  {entry.direction === "long" ? "Long" : "Short"}
                </span>
              )}
              {entry.instrument && <span style={{ color: "var(--lr-text-primary)" }}>{entry.instrument}</span>}
              {entry.quantity != null && entry.quantity > 1 && (
                <span style={{ color: "var(--lr-text-muted)" }}>× {entry.quantity}</span>
              )}
            </div>
            {(priceMeta || holdMeta) && (
              <p className="text-[12.5px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                {[priceMeta, holdMeta].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>

          <p
            className="text-[34px] sm:text-[38px] font-semibold leading-none tracking-[-0.035em] tabular-nums"
            style={{
              color:
                entry.pnl > 0
                  ? "var(--lr-profit)"
                  : entry.pnl < 0
                    ? "var(--lr-loss)"
                    : "var(--lr-text-primary)",
            }}
          >
            {formatSignedMoney(entry.pnl, a.currency)}
          </p>
        </div>

        {(excursionTotal > 0 || trail.movedCount > 0 || (entry.partialExits?.length ?? 0) > 0) && (
          <div
            className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t pt-2.5 text-[12px] tabular-nums"
            style={{ borderColor: "var(--lr-border)", color: "var(--lr-text-muted)" }}
          >
            {excursionTotal > 0 && (
              <span>
                MFE <strong style={{ color: "var(--lr-profit)" }}>{mfeVal > 0 ? formatSignedMoney(mfeVal, a.currency) : "—"}</strong>
                {" · "}
                MAE <strong style={{ color: "var(--lr-loss)" }}>{maeVal > 0 ? formatSignedMoney(-maeVal, a.currency) : "—"}</strong>
                {capture?.capturePct != null ? ` · ${capture.capturePct}% kept` : ""}
              </span>
            )}
            {trail.movedCount > 0 && (
              <span className="inline-flex items-center gap-1" style={{ color: "var(--lr-text-secondary)" }}>
                <IconTrail className="h-3 w-3" style={{ color: "var(--lr-accent-bright)" }} />
                SL trailed {trail.movedCount}×
              </span>
            )}
            {entry.partialExits && entry.partialExits.length > 0 && (
              <span style={{ color: "var(--lr-text-secondary)" }}>
                {entry.partialExits.length} {entry.partialExits.length === 1 ? "partial" : "partials"}
              </span>
            )}
          </div>
        )}
      </GlassCard>

      {a.risk && <RiskMeter risk={a.risk} currency={a.currency} compact />}

      {/* 3. Charts Island Card */}
      <ReviewChartsIsland images={entry.images ?? []} onAddChart={onAddChart} />

      {/* 4. Core Judgment Card — Setup quality, Followed plan?, Feeling */}
      <GlassCard padding="md" className="space-y-5">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-12">
          {/* Setup quality */}
          <div
            ref={(el) => {
              fieldRefs.current.setupQuality = el;
            }}
            style={hlStyle("setupQuality")}
            className="space-y-2 sm:col-span-7 p-0.5"
          >
            <span className="lr-section-label block">Setup quality</span>
            <SegmentedControl
              value={effectiveQuality}
              label="Setup quality"
              layoutId="review-quality-thumb"
              size="md"
              fullWidth
              onChange={(g) => a.setSetupQuality(g)}
              options={GRADES}
            />
          </div>

          {/* Followed plan? */}
          <div
            ref={(el) => {
              fieldRefs.current.followedPlan = el;
            }}
            style={hlStyle("followedPlan")}
            className="space-y-2 sm:col-span-5 p-0.5"
          >
            <span className="lr-section-label block">Followed plan?</span>
            <SegmentedControl
              value={a.followedPlan === null ? null : a.followedPlan ? "yes" : "no"}
              label="Followed plan"
              layoutId="review-plan-thumb"
              size="md"
              fullWidth
              onChange={(v) => a.setFollowedPlan(v === "yes")}
              options={[
                { id: "yes", label: "Yes", tone: "profit" },
                { id: "no", label: "No", tone: "loss" },
              ]}
            />
          </div>
        </div>

        {/* Feeling */}
        <div
          ref={(el) => {
            fieldRefs.current.emotion = el;
          }}
          style={hlStyle("emotion", { borderColor: "var(--lr-border)" })}
          className="space-y-2.5 border-t pt-4 p-0.5"
        >
          <span className="lr-section-label block">Feeling</span>
          <div className="flex flex-wrap items-center gap-1.5">
            {INLINE_FEELINGS.map((f) => (
              <Pill
                key={f.key}
                size="sm"
                selected={a.emotion === f.key}
                tone="gold"
                onClick={() => {
                  haptic.selection();
                  a.setEmotion(a.emotion === f.key ? "" : f.key);
                }}
              >
                {f.label}
              </Pill>
            ))}
            {selectedOverflowFeeling && (
              <Pill
                size="sm"
                selected
                tone="gold"
                onClick={() => {
                  haptic.selection();
                  a.setEmotion("");
                }}
              >
                {selectedOverflowFeeling.label}
              </Pill>
            )}
            <MoreFeelingsPopover
              selected={a.emotion}
              onSelect={(k) => a.setEmotion(a.emotion === k ? "" : k)}
              palette={palette}
              grayscale={grayscale}
            />
          </div>
        </div>
      </GlassCard>

      {/* 5. Progressive Autopsy Follow-ups */}
      <AnimatePresence initial={false}>
        {a.emotion !== "" && (
          <motion.div
            key="autopsy-followups"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={EXPAND}
          >
            <GlassCard padding="md" className="space-y-4">
              {/* Good Process */}
              <div
                ref={(el) => {
                  fieldRefs.current.goodProcess = el;
                }}
                style={hlStyle("goodProcess")}
                className="flex flex-wrap items-center justify-between gap-3 p-0.5"
              >
                <span className="lr-section-label">Good process?</span>
                <SegmentedControl
                  value={a.goodProcess === null ? null : a.goodProcess ? "yes" : "no"}
                  label="Good process"
                  layoutId="review-process-thumb"
                  size="slim"
                  onChange={(v) => a.setGoodProcess(v === "yes")}
                  options={[
                    { id: "yes", label: "Yes", tone: "profit" },
                    { id: "no", label: "Not really", tone: "loss" },
                  ]}
                />
              </div>

              {/* Clean Answered Summary InsetGroup (zero cluttered chips) */}
              {(askNote || askLesson) && mObj && (
                <div className="border-t pt-4" style={{ borderColor: "var(--lr-border)" }}>
                  <InsetGroup>
                    <InsetRow label="Mistake">
                      <button
                        type="button"
                        onClick={() => {
                          haptic.selection();
                          a.setEditing("mistake");
                        }}
                        className="inline-flex items-center gap-1.5 text-[13.5px] font-medium transition-opacity hover:opacity-80"
                        style={{ color: a.mistake === "none" ? "var(--lr-profit)" : "var(--lr-text-primary)" }}
                      >
                        {a.mistake === "none" && <IconCheckMark className="h-3.5 w-3.5" />}
                        <span>{mLabel}</span>
                        <IconChevron className="h-3.5 w-3.5 opacity-55" />
                      </button>
                    </InsetRow>

                    {a.mistake !== "none" && (a.category || a.sorting) && (
                      <InsetRow label="Category">
                        <button
                          type="button"
                          onClick={() => {
                            haptic.selection();
                            a.setEditing("category");
                          }}
                          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium transition-opacity hover:opacity-80"
                          style={{ color: "var(--lr-text-primary)" }}
                        >
                          <span>
                            {a.sorting && !a.category ? "Sorting…" : categoryOf(a.category?.key)?.label ?? "—"}
                          </span>
                          <IconChevron className="h-3.5 w-3.5 opacity-55" />
                        </button>
                      </InsetRow>
                    )}

                    {bObj && a.mistake !== "none" && (
                      <InsetRow label="Severity">
                        <button
                          type="button"
                          onClick={() => {
                            haptic.selection();
                            a.setEditing("blunder");
                          }}
                          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium transition-opacity hover:opacity-80"
                          style={{ color: a.blunder && a.blunder >= 2 ? "var(--lr-loss)" : "var(--lr-accent-bright)" }}
                        >
                          <span>{bObj.label}</span>
                          <IconChevron className="h-3.5 w-3.5 opacity-55" />
                        </button>
                      </InsetRow>
                    )}
                  </InsetGroup>
                </div>
              )}

              {/* Mistake Picker + AI Audit Banner */}
              {askMistake && (
                <div
                  ref={(el) => {
                    fieldRefs.current.mistake = el;
                  }}
                  style={hlStyle("mistake", { borderColor: "var(--lr-border)" })}
                  className="space-y-3 border-t pt-4 p-0.5"
                >
                  {a.audit && a.audit.key !== "none" && !a.auditDismissed && (a.mistake === "" || a.mistake === "none") && (
                    <div
                      className="flex items-start justify-between gap-3 rounded-[14px] p-3"
                      style={{
                        background: "var(--lr-accent-bg)",
                        border: "1px solid var(--lr-accent-border)",
                      }}
                    >
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold" style={{ color: "var(--lr-text-primary)" }}>
                          {auditLabel(a.audit)}
                        </p>
                        <p className="mt-0.5 text-[12.5px]" style={{ color: "var(--lr-text-secondary)" }}>
                          {a.audit.reason}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[12.5px] font-semibold">
                        <button type="button" onClick={a.acceptAudit} style={{ color: "var(--lr-accent-bright)" }}>
                          Use
                        </button>
                        <button type="button" onClick={a.dismissAudit} style={{ color: "var(--lr-text-muted)" }}>
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  <span className="lr-section-label block">Mistake</span>
                  <div className="flex flex-wrap gap-1.5">
                    {MISTAKES.map((m) => (
                      <Pill
                        key={m.key}
                        size="sm"
                        selected={shownMistake === m.key}
                        tone={m.key === "none" ? "profit" : "gold"}
                        onClick={() => a.chooseMistake(m.key)}
                      >
                        {m.label}
                      </Pill>
                    ))}
                  </div>

                  {a.mistake === "other" && (
                    <div className="flex items-center gap-2 pt-1">
                      <input
                        id="autopsy-other"
                        maxLength={60}
                        value={a.mistakeOther}
                        onChange={(e) => a.setMistakeOther(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            a.confirmOther();
                          }
                        }}
                        placeholder="Name the mistake (e.g. Ignored news)"
                        className="lr-input min-w-0 flex-1 px-3 py-2 text-[13.5px]"
                      />
                      <button
                        type="button"
                        disabled={a.mistakeOther.trim().length === 0}
                        onClick={a.confirmOther}
                        className="h-9 rounded-xl px-4 text-[13px] font-semibold disabled:opacity-40"
                        style={{ background: "var(--lr-accent)", color: "var(--lr-accent-on)" }}
                      >
                        Continue
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Category Picker */}
              {a.editing === "category" && (
                <div className="space-y-2.5 border-t pt-4" style={{ borderColor: "var(--lr-border)" }}>
                  <span className="lr-section-label block">Category</span>
                  <div className="flex flex-wrap gap-1.5">
                    {MISTAKE_CATEGORIES.filter((c) => c.key !== "other")
                      .concat(MISTAKE_CATEGORIES.filter((c) => c.key === "other"))
                      .map((c) => (
                        <Pill
                          key={c.key}
                          size="xs"
                          selected={a.category?.key === c.key}
                          tone="gold"
                          onClick={() => a.chooseCategory(c.key)}
                        >
                          {c.label}
                        </Pill>
                      ))}
                  </div>
                  {categoryOf(a.category?.key)?.hint && (
                    <p className="text-[12.5px]" style={{ color: "var(--lr-text-muted)" }}>
                      {categoryOf(a.category?.key)?.hint}
                    </p>
                  )}
                </div>
              )}

              {/* Severity / Blunder Level */}
              {askBlunder && (
                <div
                  ref={(el) => {
                    fieldRefs.current.blunder = el;
                  }}
                  style={hlStyle("blunder", { borderColor: "var(--lr-border)" })}
                  className="space-y-2.5 border-t pt-4 p-0.5"
                >
                  <span className="lr-section-label block">Severity</span>
                  <SegmentedControl
                    value={shownBlunder || null}
                    label="Severity"
                    layoutId="review-severity-thumb"
                    size="md"
                    fullWidth
                    onChange={(v) => a.chooseBlunder(Number(v) as Blunder)}
                    options={BLUNDER_LEVELS.map((l) => ({
                      id: String(l.level),
                      label: l.label,
                      tone: l.level >= 2 ? "loss" : "gold",
                    }))}
                  />
                  {shownBlunder && (
                    <p className="text-[12.5px]" style={{ color: "var(--lr-text-secondary)" }}>
                      {BLUNDER_LEVELS[Number(shownBlunder) - 1]!.caption}
                    </p>
                  )}
                </div>
              )}

              {/* Notes: What happened & Lesson */}
              {(askNote || askLesson) && (
                <div className={cn("grid grid-cols-1 gap-3.5 pt-1", askNote && askLesson && "sm:grid-cols-2")}>
                  {askNote && (
                    <div
                      ref={(el) => {
                        fieldRefs.current.mistakeNote = el;
                      }}
                      style={hlStyle("mistakeNote")}
                      className="space-y-1.5 p-0.5"
                    >
                      <label htmlFor="autopsy-note" className="lr-field-label block">
                        What happened
                      </label>
                      <textarea
                        id="autopsy-note"
                        rows={3}
                        maxLength={400}
                        value={a.mistakeNote}
                        onChange={(e) => a.setMistakeNote(e.target.value)}
                        placeholder={`What led to this ${noun}…`}
                        className="lr-input w-full resize-none px-3 py-2.5 text-[13.5px] leading-relaxed"
                      />
                    </div>
                  )}

                  {askLesson && (
                    <div
                      ref={(el) => {
                        fieldRefs.current.lesson = el;
                      }}
                      style={hlStyle("lesson")}
                      className="space-y-1.5 p-0.5"
                    >
                      <label htmlFor="autopsy-lesson" className="lr-field-label block">
                        Lesson to carry forward
                      </label>
                      <textarea
                        id="autopsy-lesson"
                        rows={3}
                        maxLength={280}
                        value={a.lesson}
                        onChange={(e) => a.setLesson(e.target.value)}
                        placeholder="One concrete line for next time…"
                        className="lr-input w-full resize-none px-3 py-2.5 text-[13.5px] leading-relaxed"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* AI Tagging Panel */}
              {!noMistake && a.mistake !== "" && (a.tagging || a.tagBusy) && (
                <div className="pt-1">
                  <TagPanel
                    view={a.tagging}
                    busy={a.tagBusy}
                    onPick={a.pickTag}
                    onDismiss={a.dismissTags}
                    onOpenPicker={() => a.setEditing("category")}
                  />
                </div>
              )}
            </GlassCard>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
