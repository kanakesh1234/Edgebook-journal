"use client";

import "./tokens.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { SetupQuality } from "@/lib/types";
import { formatSignedMoney } from "@/lib/format";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { FEELINGS, type FeelingKey } from "@/lib/feelings";
import { MISTAKE_CATEGORIES, categoryOf } from "@/lib/mistakes";
import { auditLabel } from "@/lib/audit";
import { computePeakCapture, summarizeStopTrail } from "@/lib/stop-trail";
import { detectKillZoneFromTime, resolveTradePlan } from "@/lib/trade-timing";
import type { AutopsyState, ReviewFieldKey } from "../autopsy";
import { TagPanel } from "../tag-panel";
import { RiskMeter } from "../risk-meter";
import { IconCheckMark, IconChevron, IconTrail } from "./icons";
import { usePaletteOverride } from "./usePaletteOverride";

const INLINE_FEELINGS = FEELINGS.slice(0, 6);
const OVERFLOW_FEELINGS = FEELINGS.slice(6);

const GRADES: SetupQuality[] = ["A+", "A", "B", "C"];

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
        className="lr-pill inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-[13.5px] font-medium"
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
              className="lr-card p-3"
              style={{ backdropFilter: "blur(24px)" }}
            >
              <p className="lr-section-label mb-2.5 px-1">More feelings</p>
              <div className="flex flex-wrap gap-1.5">
                {OVERFLOW_FEELINGS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    data-selected={selected === f.key}
                    onClick={() => {
                      haptic.selection();
                      onSelect(f.key);
                      setOpen(false);
                    }}
                    className="lr-pill h-8 rounded-full px-3 text-[13px] font-medium"
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </motion.div>
          </div>,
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
}: {
  a: AutopsyState;
  embedded?: boolean;
  highlightField?: ReviewFieldKey | null;
  highlightSeq?: number;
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
      className={cn("lr-scope lr-ambient-layer space-y-5 pb-6", !embedded && "lr-wide")}
      data-lr-palette={palette}
      data-lr-gray={grayscale ? "1" : undefined}
    >
      {/* 1. Compact Trade Facts Header */}
      <div className="lr-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h2 className="text-[22px] font-semibold tracking-[-0.025em]" style={{ color: "var(--lr-text-primary)" }}>
                Review
              </h2>
              {contextMeta && (
                <span className="text-[12.5px]" style={{ color: "var(--lr-text-muted)" }}>
                  {contextMeta}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px] tabular-nums" style={{ color: "var(--lr-text-secondary)" }}>
              {entry.direction && (
                <span
                  className="font-semibold"
                  style={{ color: entry.direction === "long" ? "var(--lr-profit)" : "var(--lr-loss)" }}
                >
                  {entry.direction === "long" ? "Long" : "Short"}
                </span>
              )}
              {entry.instrument && <span>{entry.instrument}</span>}
              {priceMeta && <span style={{ color: "var(--lr-text-muted)" }}>· {priceMeta}</span>}
              {holdMeta && <span style={{ color: "var(--lr-text-muted)" }}>· {holdMeta}</span>}
            </div>
          </div>

          <div className="text-right">
            <p
              className="text-[36px] sm:text-[42px] font-semibold leading-none tracking-[-0.035em] tabular-nums"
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
            {(excursionTotal > 0 || trail.movedCount > 0) && (
              <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 text-[11.5px] tabular-nums" style={{ color: "var(--lr-text-muted)" }}>
                {excursionTotal > 0 && (
                  <span>
                    MAE {maeVal > 0 ? formatSignedMoney(-maeVal, a.currency) : "—"} · MFE{" "}
                    {mfeVal > 0 ? formatSignedMoney(mfeVal, a.currency) : "—"}
                    {capture?.capturePct != null ? ` · ${capture.capturePct}% kept` : ""}
                  </span>
                )}
                {trail.movedCount > 0 && (
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium"
                    style={{ background: "var(--lr-bg-elevated)", color: "var(--lr-text-secondary)" }}
                  >
                    <IconTrail className="h-3 w-3" />
                    SL {trail.movedCount}×
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {a.risk && <RiskMeter risk={a.risk} currency={a.currency} compact />}

      {/* 2. Core 3 Judgment Controls — tailored per input type */}
      <div className="lr-card p-5 space-y-5">
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-12">
          {/* Setup Quality: 4 crisp architectural grade tiles */}
          <div
            ref={(el) => {
              fieldRefs.current.setupQuality = el;
            }}
            style={hlStyle("setupQuality")}
            className="space-y-2.5 sm:col-span-7 p-0.5"
          >
            <span className="lr-section-label block">Setup quality</span>
            <div role="radiogroup" aria-label="Setup quality" className="grid grid-cols-4 gap-2">
              {GRADES.map((g) => {
                const active = effectiveQuality === g;
                return (
                  <button
                    key={g}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-selected={active}
                    onClick={() => {
                      haptic.selection();
                      a.setSetupQuality(g);
                    }}
                    className="lr-pill flex h-11 items-center justify-center rounded-xl text-[15px] font-semibold tracking-[-0.01em] active:scale-[0.97]"
                  >
                    {g}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Followed Plan: compact binary decision */}
          <div
            ref={(el) => {
              fieldRefs.current.followedPlan = el;
            }}
            style={hlStyle("followedPlan")}
            className="space-y-2.5 sm:col-span-5 p-0.5"
          >
            <span className="lr-section-label block">Followed plan?</span>
            <div role="radiogroup" aria-label="Followed plan" className="grid grid-cols-2 gap-2">
              {([true, false] as const).map((val) => {
                const active = a.followedPlan === val;
                return (
                  <button
                    key={String(val)}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    data-selected={active}
                    data-tone={val ? "profit" : "loss"}
                    onClick={() => {
                      haptic.selection();
                      a.setFollowedPlan(val);
                    }}
                    className="lr-pill flex h-11 items-center justify-center rounded-xl text-[14px] font-semibold active:scale-[0.97]"
                  >
                    {val ? "Yes" : "No"}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Feeling: clean horizontal pill cloud + More popover */}
        <div
          ref={(el) => {
            fieldRefs.current.emotion = el;
          }}
          style={hlStyle("emotion", { borderColor: "var(--lr-border)" })}
          className="space-y-2.5 border-t pt-4 p-0.5"
        >
          <span className="lr-section-label block">Feeling</span>
          <div className="flex flex-wrap items-center gap-2">
            {INLINE_FEELINGS.map((f) => (
              <button
                key={f.key}
                type="button"
                aria-pressed={a.emotion === f.key}
                data-selected={a.emotion === f.key}
                onClick={() => {
                  haptic.selection();
                  a.setEmotion(a.emotion === f.key ? "" : f.key);
                }}
                className="lr-pill h-9 rounded-full px-3.5 text-[13.5px] font-medium active:scale-[0.97]"
              >
                {f.label}
              </button>
            ))}
            {selectedOverflowFeeling && (
              <button
                type="button"
                aria-pressed
                data-selected="true"
                onClick={() => {
                  haptic.selection();
                  a.setEmotion("");
                }}
                className="lr-pill h-9 rounded-full px-3.5 text-[13.5px] font-medium active:scale-[0.97]"
              >
                {selectedOverflowFeeling.label}
              </button>
            )}
            <MoreFeelingsPopover
              selected={a.emotion}
              onSelect={(k) => a.setEmotion(a.emotion === k ? "" : k)}
              palette={palette}
              grayscale={grayscale}
            />
          </div>
        </div>
      </div>

      {/* 3. Progressive Autopsy Follow-ups */}
      <AnimatePresence initial={false}>
        {a.emotion !== "" && (
          <motion.div
            key="autopsy-followups"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={EXPAND}
            className="lr-card p-5 space-y-5"
          >
            {/* Good Process */}
            <div
              ref={(el) => {
                fieldRefs.current.goodProcess = el;
              }}
              style={hlStyle("goodProcess")}
              className="flex flex-wrap items-center justify-between gap-3 p-0.5"
            >
              <span className="lr-section-label">Good process?</span>
              <div role="radiogroup" aria-label="Good process" className="inline-flex gap-2">
                {([
                  { val: true, label: "Yes", tone: "profit" as const },
                  { val: false, label: "Not really", tone: "loss" as const },
                ] as const).map((opt) => {
                  const active = a.goodProcess === opt.val;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      data-selected={active}
                      data-tone={opt.tone}
                      onClick={() => {
                        haptic.selection();
                        a.setGoodProcess(opt.val);
                      }}
                      className="lr-pill h-9 rounded-xl px-4 text-[13.5px] font-semibold active:scale-[0.97]"
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Compact Answered Summary Strip (when mistake/blunder already chosen) */}
            {(askNote || askLesson) && mObj && (
              <div
                className="flex flex-wrap items-center gap-2 border-t pt-4"
                style={{ borderColor: "var(--lr-border)" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    haptic.selection();
                    a.setEditing("mistake");
                  }}
                  className="lr-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium"
                  data-selected="true"
                  data-tone={a.mistake === "none" ? "profit" : undefined}
                >
                  {a.mistake === "none" && <IconCheckMark className="h-3 w-3" />}
                  <span>Mistake: {mLabel}</span>
                  <IconChevron className="h-3 w-3 opacity-60" />
                </button>

                {a.mistake !== "none" && (a.category || a.sorting) && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      a.setEditing("category");
                    }}
                    className="lr-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium"
                  >
                    <span>Category: {a.sorting && !a.category ? "Sorting…" : categoryOf(a.category?.key)?.label ?? "—"}</span>
                    <IconChevron className="h-3 w-3 opacity-60" />
                  </button>
                )}

                {bObj && a.mistake !== "none" && (
                  <button
                    type="button"
                    onClick={() => {
                      haptic.selection();
                      a.setEditing("blunder");
                    }}
                    className="lr-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12.5px] font-medium"
                    data-selected="true"
                    data-tone={a.blunder && a.blunder >= 2 ? "loss" : undefined}
                  >
                    <span>Severity: {bObj.label}</span>
                    <IconChevron className="h-3 w-3 opacity-60" />
                  </button>
                )}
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
                    className="flex items-start justify-between gap-3 rounded-xl p-3"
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
                    <button
                      key={m.key}
                      type="button"
                      data-selected={shownMistake === m.key}
                      data-tone={m.key === "none" ? "profit" : undefined}
                      onClick={() => a.chooseMistake(m.key)}
                      className="lr-pill h-9 rounded-full px-3.5 text-[13px] font-medium active:scale-[0.97]"
                    >
                      {m.label}
                    </button>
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
                      <button
                        key={c.key}
                        type="button"
                        data-selected={a.category?.key === c.key}
                        onClick={() => a.chooseCategory(c.key)}
                        className="lr-pill h-8 rounded-full px-3 text-[12.5px] font-medium"
                      >
                        {c.label}
                      </button>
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
                <div role="radiogroup" aria-label="Severity" className="grid grid-cols-3 gap-2">
                  {BLUNDER_LEVELS.map((l) => {
                    const active = shownBlunder === String(l.level);
                    return (
                      <button
                        key={l.level}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-selected={active}
                        data-tone={l.level >= 2 ? "loss" : undefined}
                        onClick={() => a.chooseBlunder(l.level as Blunder)}
                        className="lr-pill flex h-10 items-center justify-center rounded-xl text-[13.5px] font-semibold"
                      >
                        {l.label}
                      </button>
                    );
                  })}
                </div>
                {shownBlunder && (
                  <p className="text-[12.5px]" style={{ color: "var(--lr-text-secondary)" }}>
                    {BLUNDER_LEVELS[Number(shownBlunder) - 1]!.caption}
                  </p>
                )}
              </div>
            )}

            {/* Notes: What happened & Lesson */}
            {(askNote || askLesson) && (
              <div className={cn("grid grid-cols-1 gap-4", askNote && askLesson && "sm:grid-cols-2")}>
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
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
