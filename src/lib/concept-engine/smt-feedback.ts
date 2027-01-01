/* ------------------------------------------------------------------ */
/*  M5: Per-Session SMT Feedback Engine                               */
/*  Pure, deterministic, strictly bounded, zero-lookahead.            */
/*                                                                    */
/*  ALLOWED EFFECTS ONLY:                                             */
/*  - Display emphasis (thicker stroke, "Encouraged by you" label)    */
/*  - Display & suggestion ordering (encouraged SMTs ranked first)    */
/*  - Bounded nudges to recency/proximity/timeframe weights used ONLY */
/*    for display/suggestion ranking.                                 */
/*                                                                    */
/*  HARD GUARDRAILS (enforced by unit tests):                         */
/*  1. Never changes whether a divergence is detected or valid.       */
/*  2. Never adds lookahead.                                          */
/*  3. Never lets an HTF-conflicting setup be graded A++.             */
/*  4. Never mutates config.ts or mentor rules.                       */
/*  5. All nudges are strictly bounded; Reset returns exact baseline. */
/*  6. Session A's profile can never affect Session B.                */
/* ------------------------------------------------------------------ */

import type { ConceptObject, ConceptTimeframe, ReactionEvent } from "./types";

export type SmtFeedbackSentiment = "more" | "less";
export type SmtFeedbackReason = "timeframe" | "pair";
export type SmtFeedbackSource = "smt_line" | "smt_reaction" | "ny_checklist_grade";

export interface SmtFeedbackEvent {
  id: string;
  sentiment: SmtFeedbackSentiment;
  conceptId: string;
  timeframe: ConceptTimeframe;
  pairKey: string;
  replayTime: number;
  source: SmtFeedbackSource;
  reasons: SmtFeedbackReason[];
  recordedAt: number;
}

export interface SmtFeedbackProfile {
  sessionId: string;
  version: number;
  /** Bounded per-timeframe display ranking nudge in [-SMT_FEEDBACK_TF_MAX, +SMT_FEEDBACK_TF_MAX]. */
  timeframeNudges: Partial<Record<ConceptTimeframe, number>>;
  /** Bounded per-pair display ranking nudge in [-SMT_FEEDBACK_PAIR_MAX, +SMT_FEEDBACK_PAIR_MAX]. */
  pairNudges: Record<string, number>;
  /** Bounded recency preference nudge in [-SMT_FEEDBACK_RECENCY_MAX, +SMT_FEEDBACK_RECENCY_MAX]. */
  recencyNudge: number;
  /** Bounded proximity preference nudge in [-SMT_FEEDBACK_PROXIMITY_MAX, +SMT_FEEDBACK_PROXIMITY_MAX]. */
  proximityNudge: number;
  /** Explicit per-concept sentiment for exact instance emphasis. */
  conceptSentiments: Record<string, SmtFeedbackSentiment>;
  /** Full per-session event log (each entry carries replayTime + conceptId). */
  events: SmtFeedbackEvent[];
  updatedAt: number;
}

export interface SmtFeedbackRecordInput {
  sentiment: SmtFeedbackSentiment;
  conceptId: string;
  timeframe: ConceptTimeframe;
  pairKey: string;
  replayTime: number;
  source: SmtFeedbackSource;
  reasons?: readonly SmtFeedbackReason[];
  /** Optional metadata from the SMT concept for bounded recency/proximity preference nudges. */
  recencyScore?: number;
  proximityScore?: number;
  now?: number;
}

export interface SmtDisplayRank {
  baseScore: number;
  adjustedScore: number;
  emphasis: "encouraged" | "discouraged" | "neutral";
  labelBadge: string | null;
}

export const SMT_FEEDBACK_TF_STEP = 0.16;
export const SMT_FEEDBACK_TF_MAX = 0.35;
export const SMT_FEEDBACK_PAIR_STEP = 0.12;
export const SMT_FEEDBACK_PAIR_MAX = 0.25;
export const SMT_FEEDBACK_RECENCY_STEP = 0.08;
export const SMT_FEEDBACK_RECENCY_MAX = 0.2;
export const SMT_FEEDBACK_PROXIMITY_STEP = 0.08;
export const SMT_FEEDBACK_PROXIMITY_MAX = 0.2;
export const SMT_FEEDBACK_MAX_EVENTS = 100;

const STORAGE_PREFIX = "edgebook:smt-feedback:";

const CANONICAL_PAIR_ORDER: ReadonlyArray<readonly [string, string]> = [
  ["MNQ", "MES"],
  ["NQ", "ES"],
  ["NQ1!", "ES1!"],
  ["MYM", "M2K"],
  ["YM", "RTY"],
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round4(v: number): number {
  return Number(v.toFixed(4));
}

export function smtTimeframeLabel(tf: ConceptTimeframe): string {
  switch (tf) {
    case "1W":
      return "1W";
    case "1D":
      return "1D";
    case "4h":
      return "4H";
    case "1h":
      return "1H";
    case "15m":
      return "15m";
    case "5m":
      return "5m";
    case "1m":
      return "1m";
  }
}

/** Canonicalizes a correlated pair key (e.g. MNQ+MES or MES+MNQ -> "MNQ/MES"). */
export function canonicalPairKey(
  symbolA: string,
  symbolB: string | null | undefined,
): string {
  const a = (symbolA || "").trim().toUpperCase();
  const b = (symbolB || "").trim().toUpperCase();
  if (!a && !b) return "";
  if (!b || a === b) return a;
  for (const [first, second] of CANONICAL_PAIR_ORDER) {
    if ((a === first && b === second) || (a === second && b === first)) {
      return `${first}/${second}`;
    }
  }
  return a < b ? `${a}/${b}` : `${b}/${a}`;
}

export function createEmptySmtFeedbackProfile(sessionId: string): SmtFeedbackProfile {
  return {
    sessionId,
    version: 1,
    timeframeNudges: {},
    pairNudges: {},
    recencyNudge: 0,
    proximityNudge: 0,
    conceptSentiments: {},
    events: [],
    updatedAt: 0,
  };
}

export function hasActiveSmtFeedback(
  profile: SmtFeedbackProfile | null | undefined,
): boolean {
  if (!profile) return false;
  if (profile.events.length > 0) return true;
  if (Object.keys(profile.conceptSentiments).length > 0) return true;
  if (Object.values(profile.timeframeNudges).some((v) => typeof v === "number" && Math.abs(v) > 1e-6)) {
    return true;
  }
  if (Object.values(profile.pairNudges).some((v) => typeof v === "number" && Math.abs(v) > 1e-6)) {
    return true;
  }
  return Math.abs(profile.recencyNudge) > 1e-6 || Math.abs(profile.proximityNudge) > 1e-6;
}

/**
 * Purely records one feedback event and returns a new bounded profile.
 * Never mutates the input profile, config.ts, or any mentor rule.
 */
export function recordSmtFeedback(
  profile: SmtFeedbackProfile,
  input: SmtFeedbackRecordInput,
): SmtFeedbackProfile {
  const now = input.now ?? Date.now();
  const sign = input.sentiment === "more" ? 1 : -1;
  const reasons = Array.from(
    new Set((input.reasons ?? []).filter((r): r is SmtFeedbackReason => r === "timeframe" || r === "pair")),
  );
  const explicitTf = reasons.includes("timeframe");
  const explicitPair = reasons.includes("pair");
  const noReasons = reasons.length === 0;

  const pairKey = input.pairKey.includes("/")
    ? canonicalPairKey(input.pairKey.split("/")[0] ?? "", input.pairKey.split("/")[1] ?? "")
    : input.pairKey.trim().toUpperCase();

  // 1. Bounded timeframe weight nudge (display/suggestion ranking only)
  const nextTfNudges: Partial<Record<ConceptTimeframe, number>> = { ...profile.timeframeNudges };
  const tfDelta = explicitTf
    ? sign * SMT_FEEDBACK_TF_STEP * 1.25
    : noReasons
      ? sign * SMT_FEEDBACK_TF_STEP
      : sign * SMT_FEEDBACK_TF_STEP * 0.5;
  const curTf = nextTfNudges[input.timeframe] ?? 0;
  nextTfNudges[input.timeframe] = round4(
    clamp(curTf + tfDelta, -SMT_FEEDBACK_TF_MAX, SMT_FEEDBACK_TF_MAX),
  );

  // 2. Bounded pair nudge (display/suggestion ranking only)
  const nextPairNudges: Record<string, number> = { ...profile.pairNudges };
  if (pairKey) {
    const pairDelta = explicitPair
      ? sign * SMT_FEEDBACK_PAIR_STEP * 1.25
      : noReasons
        ? sign * SMT_FEEDBACK_PAIR_STEP * 0.5
        : 0;
    if (pairDelta !== 0) {
      const curPair = nextPairNudges[pairKey] ?? 0;
      nextPairNudges[pairKey] = round4(
        clamp(curPair + pairDelta, -SMT_FEEDBACK_PAIR_MAX, SMT_FEEDBACK_PAIR_MAX),
      );
    }
  }

  // 3. Bounded recency & proximity nudges when metadata is available
  let nextRecency = profile.recencyNudge;
  if (typeof input.recencyScore === "number" && Number.isFinite(input.recencyScore)) {
    const recDir = input.recencyScore >= 0.5 ? 1 : -1;
    nextRecency = round4(
      clamp(
        nextRecency + sign * recDir * SMT_FEEDBACK_RECENCY_STEP,
        -SMT_FEEDBACK_RECENCY_MAX,
        SMT_FEEDBACK_RECENCY_MAX,
      ),
    );
  }

  let nextProximity = profile.proximityNudge;
  if (typeof input.proximityScore === "number" && Number.isFinite(input.proximityScore)) {
    const proxDir = input.proximityScore >= 0.5 ? 1 : -1;
    nextProximity = round4(
      clamp(
        nextProximity + sign * proxDir * SMT_FEEDBACK_PROXIMITY_STEP,
        -SMT_FEEDBACK_PROXIMITY_MAX,
        SMT_FEEDBACK_PROXIMITY_MAX,
      ),
    );
  }

  const nextSentiments: Record<string, SmtFeedbackSentiment> = {
    ...profile.conceptSentiments,
    [input.conceptId]: input.sentiment,
  };

  const event: SmtFeedbackEvent = {
    id: `smtfb_${profile.events.length + 1}_${Math.floor(input.replayTime)}_${now.toString(36)}`,
    sentiment: input.sentiment,
    conceptId: input.conceptId,
    timeframe: input.timeframe,
    pairKey,
    replayTime: input.replayTime,
    source: input.source,
    reasons,
    recordedAt: now,
  };

  const nextEvents = [...profile.events, event].slice(-SMT_FEEDBACK_MAX_EVENTS);

  return {
    sessionId: profile.sessionId,
    version: profile.version + 1,
    timeframeNudges: nextTfNudges,
    pairNudges: nextPairNudges,
    recencyNudge: nextRecency,
    proximityNudge: nextProximity,
    conceptSentiments: nextSentiments,
    events: nextEvents,
    updatedAt: now,
  };
}

export function resetSmtFeedbackProfile(sessionId: string): SmtFeedbackProfile {
  return createEmptySmtFeedbackProfile(sessionId);
}

/**
 * Computes bounded display emphasis & suggestion rank for a single SMT concept.
 * Returns exact baseline score and "neutral" emphasis when profile is empty/reset.
 */
export function computeSmtDisplayRank(
  concept: ConceptObject,
  profile: SmtFeedbackProfile | null | undefined,
): SmtDisplayRank {
  const baseScore = round4(
    concept.smtMeta?.totalScore ?? Math.max(0.05, concept.priority / 10),
  );

  if (concept.type !== "smt_divergence" || !profile || !hasActiveSmtFeedback(profile)) {
    return {
      baseScore,
      adjustedScore: baseScore,
      emphasis: "neutral",
      labelBadge: null,
    };
  }

  const tfNudge = clamp(
    profile.timeframeNudges[concept.timeframe] ?? 0,
    -SMT_FEEDBACK_TF_MAX,
    SMT_FEEDBACK_TF_MAX,
  );
  const pairKey = canonicalPairKey(concept.symbol, concept.correlatedSymbol);
  const pairNudge = pairKey
    ? clamp(profile.pairNudges[pairKey] ?? 0, -SMT_FEEDBACK_PAIR_MAX, SMT_FEEDBACK_PAIR_MAX)
    : 0;
  const recWeight = concept.smtMeta ? (concept.smtMeta.recencyScore - 0.5) * 2 : 0;
  const proxWeight = concept.smtMeta ? (concept.smtMeta.proximityScore - 0.5) * 2 : 0;
  const recNudge = clamp(profile.recencyNudge, -SMT_FEEDBACK_RECENCY_MAX, SMT_FEEDBACK_RECENCY_MAX) * recWeight;
  const proxNudge = clamp(profile.proximityNudge, -SMT_FEEDBACK_PROXIMITY_MAX, SMT_FEEDBACK_PROXIMITY_MAX) * proxWeight;

  const directSentiment = profile.conceptSentiments[concept.id];
  const directBonus = directSentiment === "more" ? 0.25 : directSentiment === "less" ? -0.25 : 0;

  // Multiplicative bounded ranking factor in [0.5, 1.65] so ranking shifts stay gentle & honest
  const rawMultiplier = 1 + tfNudge + pairNudge + recNudge + proxNudge + directBonus;
  const boundedMultiplier = clamp(rawMultiplier, 0.5, 1.65);
  const adjustedScore = round4(baseScore * boundedMultiplier);

  const hasTfPrefs = Object.values(profile.timeframeNudges).some(
    (v) => typeof v === "number" && Math.abs(v) > 1e-6,
  );
  const netSignal = tfNudge + pairNudge + directBonus;
  let emphasis: "encouraged" | "discouraged" | "neutral" = "neutral";
  if (directSentiment === "more") {
    emphasis = "encouraged";
  } else if (directSentiment === "less") {
    emphasis = "discouraged";
  } else if (hasTfPrefs) {
    // When the trader expressed timeframe preferences (e.g. "More 1H SMT + MNQ/MES"),
    // require a matching timeframe nudge before stamping emphasis so unrelated
    // timeframes (1m/5m/4H/1D) never falsely show "Encouraged by you".
    if (tfNudge > 0 && netSignal >= 0.1) emphasis = "encouraged";
    else if (tfNudge < 0 && netSignal <= -0.1) emphasis = "discouraged";
  } else {
    if (netSignal >= 0.1) emphasis = "encouraged";
    else if (netSignal <= -0.1) emphasis = "discouraged";
  }

  return {
    baseScore,
    adjustedScore,
    emphasis,
    labelBadge: emphasis === "encouraged" ? "Encouraged by you" : null,
  };
}

/**
 * Re-orders ONLY `smt_divergence` concepts by bounded display rank.
 * Never adds, removes, or mutates any concept; returns exact input order when profile is empty/reset.
 */
export function rankSmtConceptsForDisplay<T extends ConceptObject>(
  concepts: readonly T[],
  profile: SmtFeedbackProfile | null | undefined,
): T[] {
  if (!profile || !hasActiveSmtFeedback(profile)) {
    return [...concepts];
  }
  const smtIndices: number[] = [];
  const smtItems: Array<{ item: T; rank: SmtDisplayRank; origIdx: number }> = [];
  for (let i = 0; i < concepts.length; i++) {
    const c = concepts[i];
    if (c.type === "smt_divergence") {
      smtIndices.push(i);
      smtItems.push({ item: c, rank: computeSmtDisplayRank(c, profile), origIdx: i });
    }
  }
  if (smtItems.length <= 1) return [...concepts];

  const emphasisOrder = { encouraged: 2, neutral: 1, discouraged: 0 } as const;
  smtItems.sort((a, b) => {
    const empDiff = emphasisOrder[b.rank.emphasis] - emphasisOrder[a.rank.emphasis];
    if (empDiff !== 0) return empDiff;
    const scoreDiff = b.rank.adjustedScore - a.rank.adjustedScore;
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
    return a.origIdx - b.origIdx;
  });

  const out = [...concepts];
  for (let k = 0; k < smtIndices.length; k++) {
    out[smtIndices[k]] = smtItems[k].item;
  }
  return out;
}

/**
 * Re-orders ONLY SMT reaction notes (`kind === "smt_confirm"`) so encouraged SMTs appear first.
 * Returns exact input order when profile is empty/reset.
 */
export function rankSmtReactionsForDisplay(
  reactions: readonly ReactionEvent[],
  conceptsById: ReadonlyMap<string, ConceptObject>,
  profile: SmtFeedbackProfile | null | undefined,
): ReactionEvent[] {
  if (!profile || !hasActiveSmtFeedback(profile)) {
    return [...reactions];
  }
  const smtIndices: number[] = [];
  const smtItems: Array<{ item: ReactionEvent; rank: SmtDisplayRank; origIdx: number }> = [];
  for (let i = 0; i < reactions.length; i++) {
    const r = reactions[i];
    const concept = conceptsById.get(r.conceptId);
    if (r.kind === "smt_confirm" && concept) {
      smtIndices.push(i);
      smtItems.push({ item: r, rank: computeSmtDisplayRank(concept, profile), origIdx: i });
    }
  }
  if (smtItems.length <= 1) return [...reactions];

  const emphasisOrder = { encouraged: 2, neutral: 1, discouraged: 0 } as const;
  smtItems.sort((a, b) => {
    const empDiff = emphasisOrder[b.rank.emphasis] - emphasisOrder[a.rank.emphasis];
    if (empDiff !== 0) return empDiff;
    const scoreDiff = b.rank.adjustedScore - a.rank.adjustedScore;
    if (Math.abs(scoreDiff) > 1e-6) return scoreDiff;
    return a.origIdx - b.origIdx;
  });

  const out = [...reactions];
  for (let k = 0; k < smtIndices.length; k++) {
    out[smtIndices[k]] = smtItems[k].item;
  }
  return out;
}

/**
 * Builds the compact active-profile strip text for Host and Remote.
 * Example: "You encouraged: 1H SMT, MNQ/MES · Less: 1m SMT"
 */
export function summarizeSmtFeedbackProfile(
  profile: SmtFeedbackProfile | null | undefined,
): { encouraged: string[]; discouraged: string[]; summaryText: string | null } {
  if (!profile || !hasActiveSmtFeedback(profile)) {
    return { encouraged: [], discouraged: [], summaryText: null };
  }

  const encouraged: string[] = [];
  const discouraged: string[] = [];

  const tfEntries = Object.entries(profile.timeframeNudges) as Array<[ConceptTimeframe, number]>;
  tfEntries
    .filter(([, v]) => typeof v === "number" && Math.abs(v) >= 0.08)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .forEach(([tf, v]) => {
      const label = `${smtTimeframeLabel(tf)} SMT`;
      if (v > 0) encouraged.push(label);
      else discouraged.push(label);
    });

  const pairEntries = Object.entries(profile.pairNudges);
  pairEntries
    .filter(([, v]) => typeof v === "number" && Math.abs(v) >= 0.08)
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .forEach(([pair, v]) => {
      if (v > 0) encouraged.push(pair);
      else discouraged.push(pair);
    });

  const parts: string[] = [];
  if (encouraged.length > 0) {
    parts.push(`You encouraged: ${encouraged.slice(0, 3).join(", ")}`);
  }
  if (discouraged.length > 0) {
    parts.push(`Less: ${discouraged.slice(0, 2).join(", ")}`);
  }

  if (parts.length === 0) {
    const moreCount = Object.values(profile.conceptSentiments).filter((s) => s === "more").length;
    const lessCount = Object.values(profile.conceptSentiments).filter((s) => s === "less").length;
    if (moreCount > 0) parts.push(`You encouraged ${moreCount} SMT`);
    if (lessCount > 0) parts.push(`Less on ${lessCount} SMT`);
  }

  return {
    encouraged,
    discouraged,
    summaryText: parts.length > 0 ? parts.join(" · ") : null,
  };
}

/* ------------------------------------------------------------------ */
/*  Per-Session localStorage Persistence (Drive/storage untouched)    */
/* ------------------------------------------------------------------ */

export function smtFeedbackStorageKey(sessionId: string): string {
  return `${STORAGE_PREFIX}${sessionId}`;
}

export function loadSmtFeedbackProfile(
  sessionId: string,
  storage?: Pick<Storage, "getItem"> | null,
): SmtFeedbackProfile {
  if (!sessionId) return createEmptySmtFeedbackProfile("");
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return createEmptySmtFeedbackProfile(sessionId);
  try {
    const raw = store.getItem(smtFeedbackStorageKey(sessionId));
    if (!raw) return createEmptySmtFeedbackProfile(sessionId);
    const parsed = JSON.parse(raw) as Partial<SmtFeedbackProfile>;
    if (!parsed || parsed.sessionId !== sessionId) {
      return createEmptySmtFeedbackProfile(sessionId);
    }
    return {
      sessionId,
      version: typeof parsed.version === "number" ? parsed.version : 1,
      timeframeNudges:
        parsed.timeframeNudges && typeof parsed.timeframeNudges === "object"
          ? parsed.timeframeNudges
          : {},
      pairNudges:
        parsed.pairNudges && typeof parsed.pairNudges === "object" ? parsed.pairNudges : {},
      recencyNudge:
        typeof parsed.recencyNudge === "number"
          ? clamp(parsed.recencyNudge, -SMT_FEEDBACK_RECENCY_MAX, SMT_FEEDBACK_RECENCY_MAX)
          : 0,
      proximityNudge:
        typeof parsed.proximityNudge === "number"
          ? clamp(parsed.proximityNudge, -SMT_FEEDBACK_PROXIMITY_MAX, SMT_FEEDBACK_PROXIMITY_MAX)
          : 0,
      conceptSentiments:
        parsed.conceptSentiments && typeof parsed.conceptSentiments === "object"
          ? parsed.conceptSentiments
          : {},
      events: Array.isArray(parsed.events) ? parsed.events.slice(-SMT_FEEDBACK_MAX_EVENTS) : [],
      updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
    };
  } catch {
    return createEmptySmtFeedbackProfile(sessionId);
  }
}

export function saveSmtFeedbackProfile(
  profile: SmtFeedbackProfile,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  if (!profile.sessionId) return;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (!store) return;
  try {
    store.setItem(smtFeedbackStorageKey(profile.sessionId), JSON.stringify(profile));
  } catch {
    /* ignore quota errors */
  }
}

export function clearSmtFeedbackProfile(
  sessionId: string,
  storage?: Pick<Storage, "removeItem"> | null,
): SmtFeedbackProfile {
  const fresh = createEmptySmtFeedbackProfile(sessionId);
  if (!sessionId) return fresh;
  const store = storage ?? (typeof window !== "undefined" ? window.localStorage : null);
  if (store) {
    try {
      store.removeItem(smtFeedbackStorageKey(sessionId));
    } catch {
      /* ignore */
    }
  }
  return fresh;
}
