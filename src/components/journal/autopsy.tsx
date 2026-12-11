"use client";

/**
 * Autopsy — Apple HIG Liquid Glass Review step.
 *
 * IMPORTANT: everything here reads the LIVE trade from the store (by id), never
 * a copy captured earlier. Screenshots attached a moment ago are therefore always
 * seen, so the review is never wrongly marked "incomplete".
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { JournalEntry, TradeReviewData } from "@/lib/types";
import { formatSignedMoney } from "@/lib/format";
import { useApp } from "@/lib/store";
import { cn } from "@/lib/utils";
import { haptic } from "@/lib/haptics";
import { FEELINGS, feelingFromReview, feelingOf, type FeelingKey } from "@/lib/feelings";
import { MISTAKE_CATEGORIES, categoryOf, isMistakeKey, type MistakeKey } from "@/lib/mistakes";
import { tagTrade, type Decision, type TagInputs } from "@/lib/tagging";
import { TagPanel } from "./tag-panel";
import { dayRisk } from "@/lib/risk";
import { auditLabel, auditTrade, isPresetKey, type Audit } from "@/lib/audit";
import { computePeakCapture, summarizeStopTrail } from "@/lib/stop-trail";
import { detectKillZoneFromTime, resolveTradePlan } from "@/lib/trade-timing";
import {
  FLOW_FADE,
  IconChevronRight,
  InsetGroup,
  PrimaryButton,
  Reveal,
  SegmentedControl,
  SettingsTile,
  SetupQualitySelector,
  StepTitle,
  TextBlock,
  TextBox,
} from "./flow-ui";
import { HIG_SPRING } from "./liquid-glass-tokens";
import { RiskMeter } from "./risk-meter";

type Emotion = FeelingKey | "";
/** The bucket this mistake is filed under, and who decided: a quick-pick, the AI, the local fallback, or the trader. */
type Category = { key: MistakeKey; source: "preset" | "ai" | "rules" | "you"; confidence: number; /** Offered by the tagger but not filed: waiting for the trader. */ suggested?: boolean };

export type ReviewFieldKey =
  | "setupQuality"
  | "followedPlan"
  | "emotion"
  | "goodProcess"
  | "mistake"
  | "blunder"
  | "mistakeNote"
  | "lesson";

const INLINE_FEELINGS = FEELINGS.slice(0, 6);
const OVERFLOW_FEELINGS = FEELINGS.slice(6);

const MISTAKES: { key: string; label: string }[] = [
  { key: "none", label: "No mistake" },
  { key: "early", label: "Entered early" },
  { key: "chased", label: "Chased price" },
  { key: "stop", label: "Moved stop" },
  { key: "size", label: "Oversized" },
  { key: "plan", label: "Broke plan" },
  { key: "revenge", label: "Revenge trade" },
  { key: "overtrade", label: "Overtraded" },
  { key: "other", label: "Others" },
];

type Blunder = 0 | 1 | 2 | 3;
const BLUNDER_LEVELS: { level: 1 | 2 | 3; label: string; noun: string; caption: string }[] = [
  { level: 1, label: "Slip", noun: "slip", caption: "A small deviation with little cost." },
  { level: 2, label: "Costly", noun: "costly error", caption: "A rule was broken and it hurt." },
  { level: 3, label: "Blunder", noun: "blunder", caption: "A serious breach of your process." },
];

export function useAutopsy(entryId: string | null, active: boolean, fallback?: JournalEntry | null) {
  const live = useApp((s) => (entryId ? s.entries.find((e) => e.id === entryId) : undefined));
  const currency = useApp((s) => s.settings.currency);
  const entry = live ?? fallback ?? null;
  const effectiveId = entryId ?? fallback?.id ?? null;
  const entryRef = useRef(entry);
  entryRef.current = entry;
  // The day's loss limit against the day as it really went. Includes the pending trade when not yet committed to store.
  const allEntries = useApp((s) => s.entries);
  const plans = useApp((s) => s.plans);
  const dayLimits = useApp((s) => s.settings.dayLimits);
  const risk = useMemo(() => {
    if (!entry) return null;
    const list = live ? allEntries : [...allEntries, entry];
    return dayRisk(entry.date, list, plans, dayLimits);
  }, [entry, live, allEntries, plans, dayLimits]);

  const [setupQuality, setSetupQualityState] = useState<JournalEntry["setupQuality"]>(null);
  const [followedPlan, setFollowedPlan] = useState<boolean | null>(null);
  const [emotion, setEmotion] = useState<Emotion>("");
  const [goodProcess, setGoodProcess] = useState<boolean | null>(null);
  const [lesson, setLesson] = useState("");
  const [mistake, setMistake] = useState("");
  const [blunder, setBlunder] = useState<Blunder | null>(null);
  const [mistakeNote, setMistakeNote] = useState("");
  /** Custom mistake name, written by the trader when they pick "Others". */
  const [mistakeOther, setMistakeOther] = useState("");
  /** True once the trader has confirmed their custom mistake text. */
  const [otherDone, setOtherDone] = useState(false);
  /** Which answered step is being re-opened from its summary pill. */
  const [editing, setEditing] = useState<"mistake" | "blunder" | "category" | null>(null);
  /** Filing of the mistake into the shared categories. Written-in mistakes ("Others") are sorted by AI in the background. */
  const [category, setCategory] = useState<Category | null>(null);
  const [sorting, setSorting] = useState(false);
  /** What the tagger concluded from EVERYTHING written so far (see lib/tagging). Filed tags and open suggestions. */
  const [tagging, setTagging] = useState<Decision | null>(null);
  const [tagsReviewed, setTagsReviewed] = useState(false);
  const tagCache = useRef<{ hash: string; promise: Promise<Decision | null> } | null>(null);
  const categoryRef = useRef<Category | null>(null);
  categoryRef.current = category;
  const sortRun = useRef(0);
  const sortedText = useRef("");
  /** The audit's independent read of the whole trade. Runs once when the review opens; the saved copy is re-run with the answers. */
  const [audit, setAudit] = useState<Audit | null>(null);
  const [auditDismissed, setAuditDismissed] = useState(false);
  const auditedFor = useRef<string | null>(null);
  useEffect(() => { if (!active) { auditedFor.current = null; setAudit(null); setAuditDismissed(false); } }, [active]);
  useEffect(() => {
    if (!active || !effectiveId || auditedFor.current === effectiveId) return;
    const e = entryRef.current; if (!e) return;
    auditedFor.current = effectiveId;
    const st = useApp.getState();
    void auditTrade(e, st.entries, st.plans, undefined, st.settings.dayLimits).then((a) => { if (auditedFor.current === effectiveId) setAudit(a); });
  }, [active, effectiveId]);
  /** The just-tapped option, shown selected for a beat before its step folds away. */
  const [pending, setPending] = useState<{ kind: "mistake" | "blunder"; value: string } | null>(null);
  const settleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(settleTimer.current), []);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hydrate from an existing (in-progress) review when the autopsy becomes active.
  // Hydrate once per session so answers survive going Back and Continue again.
  const hydratedFor = useRef<string | null>(null);
  useEffect(() => { if (!active) hydratedFor.current = null; }, [active]);
  useEffect(() => {
    if (!active || !effectiveId) return;
    if (hydratedFor.current === effectiveId) return;
    hydratedFor.current = effectiveId;
    const e = entryRef.current;
    const r = e?.review;
    setSetupQualityState(e?.setupQuality ?? null);
    setFollowedPlan(r?.outcome?.followedPlan ?? null);
    setEmotion(feelingFromReview(r?.psychology));
    setGoodProcess(r?.outcome?.processVerdict === "a-plus" ? true : r?.outcome?.processVerdict === "process-failure" ? false : null);
    setLesson(r?.followUp?.biggestMistake ?? e?.reflection?.lesson ?? "");
    setMistake(r?.followUp?.mistake ?? "");
    setBlunder(r?.followUp?.blunderLevel ?? null);
    setMistakeNote(r?.followUp?.mistakeNote ?? "");
    setMistakeOther(r?.followUp?.mistakeOther ?? "");
    setOtherDone(r?.followUp?.mistake === "other" && !!r?.followUp?.mistakeOther?.trim());
    const savedKey = r?.followUp?.mistakeCategory;
    setCategory(savedKey && isMistakeKey(savedKey) ? { key: savedKey, source: r?.followUp?.mistakeCategorySource ?? "preset", confidence: r?.followUp?.mistakeCategoryConfidence ?? 1 } : null);
    sortedText.current = r?.followUp?.mistakeOther?.trim() ?? "";
    setTagging(r?.followUp?.tagging ? { tags: r.followUp.tags ?? [], tagging: r.followUp.tagging } : null);
    setTagsReviewed(!!r?.followUp?.tagging?.reviewed);
    tagCache.current = null;
    sortRun.current++; setSorting(false);
    setEditing(null);
    setPending(null);
    setError(null);
  }, [active, entryId]);

  const settle = (kind: "mistake" | "blunder", value: string, apply: () => void) => {
    setPending({ kind, value });
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(() => { apply(); setEditing(null); setPending(null); }, 240);
  };
  /** Everything the trader has filled in so far, as the tagger wants it. A category picked by hand is passed as final. */
  const inputsNow = (): TagInputs => ({
    mistake, mistakeOther: mistakeOther.trim() || undefined, mistakeNote: mistakeNote.trim() || undefined, lesson: lesson.trim() || undefined,
    followedPlan, feeling: emotion || undefined, goodProcess, blunder,
    pickedCategory: categoryRef.current?.source === "you" ? categoryRef.current.key : undefined,
  });
  /** Reads ALL the trader's words + the trade's data. Never blocks: offline rules answer if AI is slow or off. Cached per exact input. */
  const runTagging = (inp: TagInputs, timeoutMs = 50_000): Promise<Decision | null> => {
    const e = entryRef.current;
    if (!e || inp.mistake === "" || inp.mistake === "none") return Promise.resolve(null);
    const hash = JSON.stringify(inp);
    if (tagCache.current?.hash === hash) return tagCache.current.promise;
    const id = ++sortRun.current;
    setSorting(true);
    const st = useApp.getState();
    const promise = tagTrade(e, st.entries, st.plans, inp, timeoutMs)
      .then((d): Decision => { if (id === sortRun.current) setTagging({ tags: d.tags, tagging: d.tagging }); return { tags: d.tags, tagging: d.tagging }; })
      .finally(() => { if (id === sortRun.current) setSorting(false); });
    tagCache.current = { hash, promise };
    return promise;
  };
  // Live: re-read a moment after the trader stops typing or picks a mistake, so AI tags are ready right away.
  const liveKey = JSON.stringify([mistake, mistakeOther.trim(), mistakeNote.trim(), lesson.trim(), followedPlan, emotion, goodProcess, blunder, category?.source === "you" ? category.key : null]);
  useEffect(() => {
    if (!active || !effectiveId) return;
    if (mistake === "" || mistake === "none") { setTagging(null); return; }
    if (mistake === "other" && !otherDone && mistakeOther.trim().length < 3) return;
    const t = window.setTimeout(() => void runTagging(inputsNow()), 650);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveKey, active, effectiveId, otherDone]);
  const chooseCategory = (key: MistakeKey) => {
    sortRun.current++; // an answer still in flight must not overwrite the trader's choice
    setSorting(false);
    setCategory({ key, source: "you", confidence: 1 });
    setEditing(null);
  };
  const chooseMistake = (m: string) => {
    // "Others" needs a typed answer first, so it stays open instead of folding away.
    if (m === "other") {
      setMistake("other");
      setOtherDone(false);
      if (category?.source === "preset") { setCategory(null); sortedText.current = ""; }
      setEditing("mistake");
      if (blunder === 0) setBlunder(null);
      return;
    }
    settleMistake(m);
  };
  const confirmOther = () => {
    const text = mistakeOther.trim();
    if (!text) return;
    setOtherDone(true);
    setEditing(null);
    if (sortedText.current !== text) { // new or changed words: a manual choice about OLD words no longer applies; the tagger re-reads on its own
      sortedText.current = text;
      setCategory(null);
    }
  };
  const settleMistake = (m: string) => settle("mistake", m, () => {
    setMistake(m);
    sortRun.current++; setSorting(false);
    setCategory(m !== "none" && isMistakeKey(m) ? { key: m, source: "preset", confidence: 1 } : null);
    if (m === "none") setBlunder(0);
    else if (blunder === 0) setBlunder(null);
  });
  /** One tap: take the audit's finding as the mistake of the day (quick-picks file under themselves, others go to "Others"). */
  const acceptAudit = () => {
    if (!audit || audit.key === "none") return;
    setAuditDismissed(true);
    if (isPresetKey(audit.key)) { settleMistake(audit.key); return; }
    sortRun.current++; setSorting(false);
    setMistake("other"); setMistakeOther(auditLabel(audit)); setOtherDone(true); sortedText.current = auditLabel(audit);
    setCategory({ key: audit.key, source: "you", confidence: 1 });
    if (blunder === 0) setBlunder(null);
    setEditing(null);
  };
  const setSetupQuality = (next: JournalEntry["setupQuality"]) => {
    const nextVal = next ?? null;
    setSetupQualityState(nextVal);
    if (entryRef.current) {
      void useApp.getState().saveTradeReview(entryRef.current.id, { setupQuality: nextVal });
    }
  };
  const chooseBlunder = (v: Blunder) => settle("blunder", String(v), () => setBlunder(v));
  const otherOk = mistake !== "other" || (mistakeOther.trim().length > 0 && otherDone);
  const blunderDone = mistake === "none" || blunder !== null;
  const ready = setupQuality !== null && followedPlan !== null && emotion !== "" && goodProcess !== null && mistake !== "" && otherOk && blunderDone && (mistake === "none" || mistakeNote.trim().length > 0) && lesson.trim().length > 0;
  const firstUnanswered: ReviewFieldKey | null =
    setupQuality === null
      ? "setupQuality"
      : followedPlan === null
        ? "followedPlan"
        : emotion === ""
          ? "emotion"
          : goodProcess === null
            ? "goodProcess"
            : mistake === "" || !otherOk
              ? "mistake"
              : !blunderDone
                ? "blunder"
                : mistake !== "none" && mistakeNote.trim().length === 0
                  ? "mistakeNote"
                  : lesson.trim().length === 0
                    ? "lesson"
                    : null;
  const hint = null;
  const hasChart = (entry?.images.length ?? 0) > 0 || (entry?.videos?.length ?? 0) > 0;

  /** Saves the review. Resolves true on success; failures are reported inline via `error`. */
  const submit = async (overrideEntry?: JournalEntry): Promise<boolean> => {
    const current =
      overrideEntry ??
      (entryId ? useApp.getState().entries.find((e) => e.id === entryId) : undefined) ??
      entryRef.current;
    if (!current || !ready) return false;
    setSaving(true);
    setError(null);
    try {
      let cat: Category | null = null;
      let decision: Decision | null = null;
      if (mistake !== "none") {
        decision = await Promise.race([runTagging(inputsNow()), new Promise<null>((res) => window.setTimeout(() => res(null), 35_000))]);
        const prim = decision?.tags.find((t) => t.primary) ?? decision?.tags[0];
        if (prim && isMistakeKey(prim.key)) cat = { key: prim.key, source: prim.source, confidence: prim.support };
        else if (mistake !== "other" && isMistakeKey(mistake)) cat = { key: mistake, source: "preset", confidence: 1 };
      }
      const prior = current.review;
      const keepOld = mistake !== "none" && !decision?.tags.length && !!prior?.followUp?.tags?.length;
      if (keepOld && !cat && prior?.followUp?.mistakeCategory && isMistakeKey(prior.followUp.mistakeCategory)) cat = { key: prior.followUp.mistakeCategory, source: (prior.followUp.mistakeCategorySource ?? "ai") as Category["source"], confidence: prior.followUp.mistakeCategoryConfidence ?? 0.6 };
      const feel = feelingOf(emotion);
      const preTrade = current.preTradeChecklist ?? [];
      const preAllConfirmed = preTrade.length === 0 || preTrade.every((i) => i.confirmed);
      const trail = summarizeStopTrail(current.stopAdjustments, current.direction, current.entryPrice ?? null);
      const review: TradeReviewData = {
        ...prior,
        checklist: current.checklist,
        execution: {
          ...prior?.execution,
          followedStop: followedPlan,
          ...(trail.movedCount > 0 ? { movedStop: true, movedStopReason: trail.summaryText ?? prior?.execution?.movedStopReason } : {}),
        },
        psychology: {
          ...prior?.psychology,
          emotionAfter: emotion || undefined,
          convictionOrUrgency: feel?.drive ?? "",
          fomo: emotion === "fomo",
          revenge: emotion === "revenge",
          fearExit: emotion === "fear",
        },
        outcome: {
          ...prior?.outcome,
          followedPlan,
          goodTradeDespiteLoss: current.pnl < 0 ? goodProcess : null,
          badTradeDespiteWin: current.pnl > 0 ? goodProcess === false : null,
          processVerdict: goodProcess === true ? "a-plus" : goodProcess === false ? "process-failure" : "",
        },
        followUp: { ...prior?.followUp, biggestMistake: lesson.trim(), mistake, mistakeNote: mistake === "none" ? undefined : mistakeNote.trim() || undefined, mistakeOther: mistake === "other" ? mistakeOther.trim() || undefined : undefined, mistakeCategory: mistake === "none" ? undefined : cat?.key, mistakeCategorySource: mistake === "none" ? undefined : cat?.source, mistakeCategoryConfidence: mistake === "none" || !cat ? undefined : cat.confidence, tags: mistake === "none" ? undefined : decision?.tags.length ? decision.tags : keepOld ? prior?.followUp?.tags : undefined, tagging: mistake === "none" ? undefined : decision ? { ...decision.tagging, reviewed: tagsReviewed || (decision.tagging.suggestions.length === 0 && !decision.tagging.conflict) } : keepOld ? prior?.followUp?.tagging : undefined, blunderLevel: mistake === "none" ? 0 : (blunder ?? undefined) },
        reviewedAt: Date.now(),
      };
      const st = useApp.getState();
      const au = await auditTrade({ ...current, review }, st.entries, st.plans, 6000, st.settings.dayLimits);
      review.followUp = { ...review.followUp, audit: { key: au.key, confidence: au.confidence, reason: au.reason, objective: au.objective, source: au.source, flags: au.flags, at: Date.now() } };
      await useApp.getState().saveTradeReview(current.id, {
        setupQuality,
        review,
        reflection: {
          ...current.reflection,
          lesson: lesson.trim() || undefined,
          followedSetup: preAllConfirmed ? true : followedPlan,
          followedRisk: followedPlan,
          updatedAt: Date.now(),
        },
        reviewStatus: current.images.length > 0 ? "reviewed" : "incomplete",
      });
      haptic.success();
      return true;
    } catch {
      haptic.error();
      setError("Couldn't save — try again.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const pickTag = (key: string) => {
    if (!isMistakeKey(key)) return;
    sortRun.current++; setSorting(false); setTagsReviewed(false);
    if (mistake === "other") setCategory({ key, source: "you", confidence: 1 });
    else if (isPresetKey(key)) { setMistake(key); setCategory({ key, source: "preset", confidence: 1 }); }
    else { const name = categoryOf(key)?.label ?? key; setMistake("other"); setMistakeOther(name); setOtherDone(true); sortedText.current = name; setCategory({ key, source: "you", confidence: 1 }); }
    if (blunder === 0) setBlunder(null);
    setEditing(null);
  };
  const dismissTags = () => setTagsReviewed(true);
  const prim = tagging?.tags.find((t) => t.primary) ?? tagging?.tags[0];
  const sug = tagging?.tagging.suggestions[0];
  const shownCategory: Category | null = category ?? (prim && isMistakeKey(prim.key) ? { key: prim.key, source: prim.source, confidence: prim.support } : sug && isMistakeKey(sug.key) ? { key: sug.key, source: "ai", confidence: sug.support, suggested: true } : null);
  const tagView = tagging && tagsReviewed ? { ...tagging, tagging: { ...tagging.tagging, reviewed: true } } : tagging;
  return { tagging: tagView, tagBusy: sorting, pickTag, dismissTags, tagsReviewed, audit, auditDismissed, dismissAudit: () => setAuditDismissed(true), acceptAudit, risk, category: shownCategory, sorting, chooseCategory, entry, currency, setupQuality, setSetupQuality, followedPlan, setFollowedPlan, emotion, setEmotion, goodProcess, setGoodProcess, lesson, setLesson, mistake, chooseMistake, blunder, chooseBlunder, mistakeNote, setMistakeNote, mistakeOther, setMistakeOther, confirmOther, editing, setEditing, pending, hint, ready, firstUnanswered, hasChart, saving, error, submit, blunderDone };
}

export type AutopsyState = ReturnType<typeof useAutopsy>;

const glyph = "h-[16px] w-[16px]";
const GlyphWarning = () => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="M12 4.5 3.8 18.8a1 1 0 0 0 .9 1.5h14.6a1 1 0 0 0 .9-1.5L12 4.5Z" />
    <path d="M12 10v4.2M12 17.3v.1" />
  </svg>
);
const GlyphBars = () => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden>
    <path d="M6 19v-4M12 19V9.5M18 19V5" />
  </svg>
);
const GlyphSpark = () => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m11 3.5 1.7 5 5 1.7-5 1.7L11 17l-1.7-5.1-5-1.7 5-1.7zM19 15.5l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" />
  </svg>
);
const GlyphCheck = () => (
  <svg viewBox="0 0 24 24" className={glyph} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d="m5 12.5 4.5 4.5L19 7.5" />
  </svg>
);

function AnswerRow({
  tile,
  icon,
  title,
  value,
  onClick,
  label,
}: {
  tile: "green" | "orange" | "red" | "gray";
  icon: React.ReactNode;
  title: string;
  value: string;
  onClick: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={() => {
        haptic.selection();
        onClick();
      }}
      className="flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-black/[0.025] active:bg-black/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#D8B36A]/60 dark:hover:bg-white/[0.03] dark:active:bg-white/[0.05]"
    >
      <SettingsTile hue={tile}>{icon}</SettingsTile>
      <span className="min-w-0 flex-1 truncate text-[15px] font-medium text-black dark:text-white">{title}</span>
      <span className="min-w-0 max-w-[55%] shrink-0 truncate text-[15px] text-black/55 dark:text-white/60">{value}</span>
      <IconChevronRight className="text-black/30 dark:text-white/30" />
    </button>
  );
}

function AnswerList({ a }: { a: AutopsyState }) {
  const m = MISTAKES.find((x) => x.key === a.mistake);
  const l = a.blunder ? BLUNDER_LEVELS[a.blunder - 1] : null;
  if (!m) return null;
  const mLabel = a.mistake === "other" && a.mistakeOther.trim() ? a.mistakeOther.trim() : m.label;
  return (
    <InsetGroup className="mb-6">
      <AnswerRow
        label={`Mistake: ${mLabel}. Change`}
        icon={a.mistake === "none" ? <GlyphCheck /> : <GlyphWarning />}
        tile={a.mistake === "none" ? "green" : "orange"}
        title="Mistake"
        value={mLabel}
        onClick={() => a.setEditing("mistake")}
      />
      {a.mistake === "other" && (a.category || a.sorting) && (
        <AnswerRow
          label={`Category: ${a.sorting && !a.category ? "sorting" : categoryOf(a.category?.key)?.label}. Change`}
          icon={<span className={cn(a.sorting && !a.category && "animate-pulse")}><GlyphSpark /></span>}
          tile="gray"
          title={a.category?.suggested ? "Category · suggested" : "Category"}
          value={a.sorting && !a.category ? "Sorting…" : categoryOf(a.category?.key)?.label ?? "—"}
          onClick={() => a.setEditing("category")}
        />
      )}
      {l && a.mistake !== "none" && (
        <AnswerRow
          label={`Severity: ${l.label}. Change`}
          icon={<GlyphBars />}
          tile={a.blunder === 1 ? "orange" : "red"}
          title="Severity"
          value={l.label}
          onClick={() => a.setEditing("blunder")}
        />
      )}
    </InsetGroup>
  );
}

/** Neutral capsule with soft gold tint when selected (Apple HIG colour discipline). */
function ReviewCapsule({
  selected,
  onClick,
  children,
}: {
  selected: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => {
        haptic.selection();
        onClick();
      }}
      className={cn(
        "inline-flex h-[36px] items-center rounded-full px-4 text-[14px] font-medium tracking-[-0.01em] transition-all duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60",
        selected
          ? "bg-[#D8B36A]/18 text-[#D8B36A] ring-1 ring-inset ring-[#D8B36A]/35"
          : "bg-black/[0.06] text-black/75 hover:bg-black/[0.1] hover:text-black dark:bg-[#2C2C2E] dark:text-white/80 dark:hover:bg-[#3A3A3C] dark:hover:text-white",
      )}
    >
      {children}
    </button>
  );
}

/** Floating portal popover for the remaining feelings beyond the first 6. */
function MoreFeelingsPopover({
  selected,
  onSelect,
}: {
  selected: Emotion;
  onSelect: (key: FeelingKey) => void;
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
    const popW = 296;
    const popH = 196;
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
        className={cn(
          "inline-flex h-[36px] items-center gap-1 rounded-full px-3.5 text-[14px] font-medium transition-all duration-150 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D8B36A]/60",
          open
            ? "bg-black/[0.12] text-black dark:bg-[#3A3A3C] dark:text-white"
            : "bg-black/[0.04] text-black/55 hover:bg-black/[0.08] hover:text-black dark:bg-white/[0.06] dark:text-white/60 dark:hover:bg-white/[0.1] dark:hover:text-white",
        )}
      >
        <span>More</span>
        <span aria-hidden className="text-[12px] opacity-70">···</span>
      </button>

      {open && pos && typeof document !== "undefined" && createPortal(
        <AnimatePresence>
          <motion.div
            ref={popRef}
            role="dialog"
            aria-label="More feelings"
            initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -4 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.96, y: -2 }}
            transition={reduce ? { duration: 0.08 } : HIG_SPRING}
            style={{ position: "fixed", top: pos.top, left: pos.left, width: 296, zIndex: 110 }}
            className="rounded-[20px] bg-surface/95 p-3 shadow-[0_24px_60px_-12px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.1)] backdrop-blur-[40px] backdrop-saturate-[180%] dark:bg-[#2C2C2E]/95"
          >
            <p className="mb-2.5 px-1 text-[12px] font-medium text-black/50 dark:text-white/50">More feelings</p>
            <div className="flex flex-wrap gap-2">
              {OVERFLOW_FEELINGS.map((f) => (
                <ReviewCapsule
                  key={f.key}
                  selected={selected === f.key}
                  onClick={() => {
                    onSelect(f.key);
                    setOpen(false);
                  }}
                >
                  {f.label}
                </ReviewCapsule>
              ))}
            </div>
          </motion.div>
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}

/** 13px secondary label above a card-free Review question, with no per-label check mark. */
function QuestionLabel({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="block text-[13px] font-medium leading-[18px] text-black/55 dark:text-white/60">
      {children}
    </label>
  );
}

export function AutopsyBody({
  a,
  highlightField,
  highlightSeq = 0,
}: {
  a: AutopsyState;
  onAddChart?: () => void;
  highlightField?: ReviewFieldKey | null;
  highlightSeq?: number;
}) {
  const plans = useApp((s) => s.plans);
  const dailyPlans = useApp((s) => s.dailyPlans);
  const entry = a.entry;
  const fieldRefs = useRef<Partial<Record<ReviewFieldKey, HTMLDivElement | null>>>({});

  useEffect(() => {
    if (!highlightField || highlightSeq <= 0) return;
    const el = fieldRefs.current[highlightField];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightField, highlightSeq]);

  if (!entry) return null;

  const inheritedPlan = resolveTradePlan(entry, plans, dailyPlans);
  const planBias =
    inheritedPlan?.dailyBias?.current?.dailyBias ??
    (inheritedPlan?.bias
      ? { id: inheritedPlan.bias, label: inheritedPlan.bias.charAt(0).toUpperCase() + inheritedPlan.bias.slice(1) }
      : null);
  const planKillZone = inheritedPlan?.killZone ?? detectKillZoneFromTime(entry.entryTime);
  const subtitleParts = [
    inheritedPlan ? (planBias?.label ? `Plan · ${planBias.label}` : "Plan") : null,
    planKillZone || null,
  ].filter(Boolean);
  const reviewSubtitle = subtitleParts.join(" · ") || undefined;

  const holdMeta =
    entry.holdDuration ||
    (entry.holdMinutes != null
      ? entry.holdMinutes < 60
        ? `${entry.holdMinutes} min`
        : `${Math.floor(entry.holdMinutes / 60)}h${entry.holdMinutes % 60 ? ` ${entry.holdMinutes % 60}m` : ""}`
      : null);
  const summaryMeta = [
    entry.direction ? (entry.direction === "long" ? "Long" : "Short") : null,
    entry.instrument || null,
    holdMeta,
  ]
    .filter(Boolean)
    .join(" · ");

  const capture = computePeakCapture(entry.maxProfit, entry.pnl);
  const mfeVal = entry.maxProfit != null && entry.maxProfit > 0 ? entry.maxProfit : 0;
  const maeVal = entry.maxLoss != null && entry.maxLoss > 0 ? Math.abs(entry.maxLoss) : 0;
  const excursionTotal = mfeVal + maeVal;

  const noMistake = a.mistake === "none";
  const hasMistake = a.mistake !== "" && !noMistake;
  const otherOpen = a.mistake === "other" && (a.mistakeOther.trim().length === 0 || a.editing === "mistake");
  const askMistake = a.goodProcess !== null && (a.mistake === "" || a.editing === "mistake" || otherOpen);
  const askBlunder = hasMistake && a.editing !== "mistake" && (a.blunder === null || a.editing === "blunder");
  const askNote = hasMistake && a.blunder !== null && a.editing === null;
  const askLesson = a.editing === null && (noMistake || (hasMistake && a.blunder !== null && (a.mistakeNote.trim().length > 0 || a.lesson.trim().length > 0)));
  const shownMistake = a.pending?.kind === "mistake" ? a.pending.value : a.mistake;
  const shownBlunder = a.pending?.kind === "blunder" ? a.pending.value : a.blunder ? String(a.blunder) : "";
  const noun = a.blunder ? BLUNDER_LEVELS[a.blunder - 1]!.noun : "mistake";

  const effectiveQuality = a.setupQuality ?? entry.setupQuality ?? null;
  const selectedOverflowFeeling = OVERFLOW_FEELINGS.find((f) => f.key === a.emotion) ?? null;

  const hlCls = (field: ReviewFieldKey) =>
    highlightField === field && highlightSeq > 0
      ? "rounded-[14px] ring-2 ring-[#D8B36A]/65 ring-offset-4 ring-offset-transparent transition-shadow duration-300"
      : "rounded-[14px] transition-shadow duration-300";

  return (
    <div className="space-y-6 pb-4">
      {/* 1. Large title + single secondary context line */}
      <StepTitle title="Review" subtitle={reviewSubtitle} />

      {/* 2. Plain P&L summary (no card, no duplicate grade badge) */}
      <div className="space-y-1.5 border-b-[0.5px] border-black/[0.08] pb-5 dark:border-white/[0.08]">
        <p
          className={cn(
            "text-[44px] font-semibold leading-none tracking-[-0.03em] tabular-nums",
            entry.pnl > 0
              ? "text-[#1E7F3A] dark:text-[#30D158]"
              : entry.pnl < 0
                ? "text-[#C42B22] dark:text-[#FF453A]"
                : "text-black dark:text-white",
          )}
        >
          {formatSignedMoney(entry.pnl, a.currency)}
        </p>
        {summaryMeta && (
          <p className="text-[15px] leading-[20px] tabular-nums text-black/60 dark:text-white/60">
            {summaryMeta}
          </p>
        )}
        {excursionTotal > 0 && (
          <p className="pt-1 text-[13px] tabular-nums text-black/45 dark:text-white/45">
            MAE {maeVal > 0 ? formatSignedMoney(-maeVal, a.currency) : "—"} · MFE {mfeVal > 0 ? formatSignedMoney(mfeVal, a.currency) : "—"}
            {capture?.capturePct != null ? ` · ${capture.capturePct}% kept` : ""}
          </p>
        )}
      </div>

      {a.risk && <RiskMeter risk={a.risk} currency={a.currency} compact />}

      {/* 3. Three core questions upfront — card-free, 13px secondary label above, no per-label check marks */}
      <div className="space-y-6">
        <div
          ref={(el) => { fieldRefs.current.setupQuality = el; }}
          className={cn("space-y-2", hlCls("setupQuality"))}
        >
          <QuestionLabel>Setup quality</QuestionLabel>
          <SetupQualitySelector
            size="default"
            required
            layoutId="autopsy-setup-quality"
            value={effectiveQuality}
            onChange={(next) => a.setSetupQuality(next ?? null)}
          />
        </div>

        <div
          ref={(el) => { fieldRefs.current.followedPlan = el; }}
          className={cn("space-y-2", hlCls("followedPlan"))}
        >
          <QuestionLabel>Followed plan?</QuestionLabel>
          <SegmentedControl
            fullWidth
            layoutId="autopsy-followed-plan"
            label="Followed plan"
            value={a.followedPlan === null ? null : a.followedPlan ? "yes" : "no"}
            onChange={(v) => {
              if (v) a.setFollowedPlan(v === "yes");
            }}
            options={[
              { id: "yes", label: "Yes" },
              { id: "no", label: "No" },
            ]}
          />
        </div>

        <div
          ref={(el) => { fieldRefs.current.emotion = el; }}
          className={cn("space-y-2", hlCls("emotion"))}
        >
          <QuestionLabel>Feeling</QuestionLabel>
          <div className="flex flex-wrap items-center gap-2">
            {INLINE_FEELINGS.map((f) => (
              <ReviewCapsule
                key={f.key}
                selected={a.emotion === f.key}
                onClick={() => a.setEmotion(a.emotion === f.key ? "" : f.key)}
              >
                {f.label}
              </ReviewCapsule>
            ))}
            {selectedOverflowFeeling && (
              <ReviewCapsule
                selected
                onClick={() => a.setEmotion("")}
              >
                {selectedOverflowFeeling.label}
              </ReviewCapsule>
            )}
            <MoreFeelingsPopover
              selected={a.emotion}
              onSelect={(k) => a.setEmotion(a.emotion === k ? "" : k)}
            />
          </div>
        </div>
      </div>

      {/* Progressive autopsy follow-ups — card-free */}
      <div>
        <AnimatePresence initial={false}>
          {a.emotion !== "" && (
            <Reveal key="process" glow={false} className="pt-6">
              <div
                ref={(el) => { fieldRefs.current.goodProcess = el; }}
                className={cn("space-y-2", hlCls("goodProcess"))}
              >
                <QuestionLabel>Good process?</QuestionLabel>
                <SegmentedControl
                  fullWidth
                  layoutId="autopsy-good-process"
                  label="Good process"
                  value={a.goodProcess === null ? null : a.goodProcess ? "yes" : "no"}
                  onChange={(v) => {
                    if (v) a.setGoodProcess(v === "yes");
                  }}
                  options={[
                    { id: "yes", label: "Yes" },
                    { id: "no", label: "Not really" },
                  ]}
                />
              </div>
            </Reveal>
          )}

          {askMistake && (
            <Reveal key="mistake" glow={false} className="pt-6">
              <div
                ref={(el) => { fieldRefs.current.mistake = el; }}
                className={cn("space-y-3", hlCls("mistake"))}
              >
                <AnimatePresence initial={false}>
                  {a.audit && a.audit.key !== "none" && !a.auditDismissed && (a.mistake === "" || a.mistake === "none") && (
                    <motion.div
                      initial={{ opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={FLOW_FADE}
                      className="flex items-start gap-3 rounded-[16px] bg-black/[0.04] p-3.5 dark:bg-[#2C2C2E]"
                    >
                      <SettingsTile hue="gray"><GlyphSpark /></SettingsTile>
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-semibold text-black dark:text-white">{auditLabel(a.audit)}</p>
                        <p className="mt-0.5 text-[13px] leading-snug text-black/60 dark:text-white/60">{a.audit.reason}</p>
                        <div className="mt-2 flex items-center gap-4 text-[13px] font-medium">
                          <button type="button" onClick={a.acceptAudit} className="text-[#D8B36A] hover:underline">Use</button>
                          <button type="button" onClick={a.dismissAudit} className="text-black/45 hover:text-black dark:text-white/45 dark:hover:text-white">Dismiss</button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <QuestionLabel>Mistake</QuestionLabel>
                <div className="flex flex-wrap gap-2">
                  {MISTAKES.map((m) => (
                    <ReviewCapsule
                      key={m.key}
                      selected={shownMistake === m.key}
                      onClick={() => a.chooseMistake(m.key)}
                    >
                      {m.label}
                    </ReviewCapsule>
                  ))}
                </div>
              </div>
            </Reveal>
          )}

          {askMistake && a.mistake === "other" && (
            <Reveal key="other" focus glow={false} className="pt-5">
              <div className="space-y-2.5">
                <QuestionLabel htmlFor="autopsy-other">Name it</QuestionLabel>
                <TextBox
                  id="autopsy-other"
                  maxLength={60}
                  value={a.mistakeOther}
                  onChange={(e) => a.setMistakeOther(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); a.confirmOther(); } }}
                  placeholder="e.g. Ignored news"
                  enterKeyHint="done"
                />
                <div className="pt-1">
                  <PrimaryButton disabled={a.mistakeOther.trim().length === 0} onClick={a.confirmOther}>Continue</PrimaryButton>
                </div>
              </div>
            </Reveal>
          )}

          {a.editing === "category" && (
            <Reveal key="category" glow={false} className="pt-6">
              <div className="space-y-2.5">
                <QuestionLabel>Category</QuestionLabel>
                <div className="flex flex-wrap gap-2">
                  {MISTAKE_CATEGORIES.filter((c) => c.key !== "other")
                    .concat(MISTAKE_CATEGORIES.filter((c) => c.key === "other"))
                    .map((c) => (
                      <ReviewCapsule
                        key={c.key}
                        selected={a.category?.key === c.key}
                        onClick={() => a.chooseCategory(c.key)}
                      >
                        {c.label}
                      </ReviewCapsule>
                    ))}
                </div>
                {categoryOf(a.category?.key)?.hint && (
                  <p className="text-[13px] text-black/45 dark:text-white/45">{categoryOf(a.category?.key)?.hint}</p>
                )}
              </div>
            </Reveal>
          )}

          {askBlunder && (
            <Reveal key="blunder" glow={false} className="pt-6">
              <div
                ref={(el) => { fieldRefs.current.blunder = el; }}
                className={cn("space-y-2.5", hlCls("blunder"))}
              >
                <QuestionLabel>Severity</QuestionLabel>
                <SegmentedControl
                  fullWidth
                  layoutId="autopsy-severity"
                  label="Severity"
                  value={shownBlunder || null}
                  onChange={(id) => {
                    if (id) a.chooseBlunder(Number(id) as Blunder);
                  }}
                  options={BLUNDER_LEVELS.map((l) => ({ id: String(l.level), label: l.label }))}
                />
                {shownBlunder && (
                  <p className="text-[13px] text-black/55 dark:text-white/55">
                    {BLUNDER_LEVELS[Number(shownBlunder) - 1]!.caption}
                  </p>
                )}
              </div>
            </Reveal>
          )}

          {askNote && (
            <Reveal key="note" focus glow={false} className="pt-6">
              <AnswerList a={a} />
              <div
                ref={(el) => { fieldRefs.current.mistakeNote = el; }}
                className={cn("space-y-2", hlCls("mistakeNote"))}
              >
                <QuestionLabel htmlFor="autopsy-note">What happened</QuestionLabel>
                <TextBlock
                  id="autopsy-note"
                  maxLength={400}
                  value={a.mistakeNote}
                  onChange={(e) => a.setMistakeNote(e.target.value)}
                  placeholder={`What led to this ${noun}…`}
                />
              </div>
            </Reveal>
          )}

          {askLesson && (
            <Reveal key="lesson" glow={false} className="pt-6">
              {noMistake && <AnswerList a={a} />}
              <div
                ref={(el) => { fieldRefs.current.lesson = el; }}
                className={cn("space-y-2", hlCls("lesson"))}
              >
                <QuestionLabel htmlFor="autopsy-lesson">Lesson</QuestionLabel>
                <TextBlock
                  id="autopsy-lesson"
                  maxLength={280}
                  value={a.lesson}
                  onChange={(e) => a.setLesson(e.target.value)}
                  placeholder="One line to carry forward…"
                />
              </div>
            </Reveal>
          )}

          {!noMistake && a.mistake !== "" && (a.tagging || a.tagBusy) && (
            <Reveal key="tags" glow={false} className="pt-5">
              <TagPanel
                view={a.tagging}
                busy={a.tagBusy}
                onPick={a.pickTag}
                onDismiss={a.dismissTags}
                onOpenPicker={() => a.setEditing("category")}
              />
            </Reveal>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
