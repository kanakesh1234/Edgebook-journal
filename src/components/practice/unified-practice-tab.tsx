"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useTheme } from "@/lib/theme";
import {
  getOrderedPracticeItems,
  loadLearnStore,
  recordPracticeAttempt,
  type PracticeQueueItem,
} from "@/lib/practice/learn-store";
import {
  ArrowRightIcon,
  CheckIcon,
  CloseIcon,
  MarketStateIcon,
  TargetIcon,
  type MarketStateId,
} from "@/components/practice/learn-icons";
import {
  CandidateReviewChart,
  type ReviewCandidate,
} from "@/components/practice/candidate-review-chart";

interface UnifiedPracticeTabProps {
  refreshSignal?: number;
  onOpenLearn: () => void;
  onQueueChanged?: () => void;
}

interface ReviewDecision {
  status: "approved" | "rejected";
  reason: string;
  updatedAt: string;
}

interface CandidatesPayload {
  generatedAt: string;
  totalCandidates: number;
  candidates: Record<MarketStateId, ReviewCandidate[]>;
}

const REVIEW_STORAGE_KEY = "edgebook_m1l1_candidate_review_v1";

const STATE_CHOICES: Array<{ id: MarketStateId; label: string; hint: string }> = [
  { id: "consolidation", label: "Consolidation", hint: "Price stays in a box" },
  { id: "expansion", label: "Expansion", hint: "Fast jump out of a box" },
  { id: "retracement", label: "Retracement", hint: "Dip back into a gap or OB" },
  { id: "reversal", label: "Reversal", hint: "Sweeps stops, turns hard" },
];

function loadReviewDecisions(): Record<string, ReviewDecision> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(REVIEW_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, ReviewDecision>;
  } catch {
    return {};
  }
}

interface ApprovedSessionCard {
  candidate: ReviewCandidate;
  queueItem: PracticeQueueItem | null;
  priorityMissed: boolean;
}

export function UnifiedPracticeTab({
  refreshSignal = 0,
  onOpenLearn,
  onQueueChanged,
}: UnifiedPracticeTabProps) {
  const { resolved } = useTheme();
  const isDark = resolved === "dark";
  const [payload, setPayload] = useState<CandidatesPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);

  // Active full-screen Practice session state
  const [sessionCards, setSessionCards] = useState<ApprovedSessionCard[] | null>(null);
  const [cardIndex, setCardIndex] = useState(0);
  const [pickedState, setPickedState] = useState<MarketStateId | null>(null);
  const [checked, setChecked] = useState<boolean>(false);
  const [sessionScore, setSessionScore] = useState({ correct: 0, total: 0 });
  const [sessionDone, setSessionDone] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/practice/m1l1-candidates.json")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CandidatesPayload | null) => {
        if (!active) return;
        setPayload(data);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setPayload(null);
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setVersion((v) => v + 1);
  }, [refreshSignal]);

  const { approvedCards, missedQueueItems } = useMemo(() => {
    void version;
    const store = loadLearnStore();
    const { dueNow } = getOrderedPracticeItems(store);
    const missedItems = dueNow.filter(
      (i) => i.reason === "missed" || i.reason === "unsure"
    );
    const missedIdeaIds = new Set(missedItems.map((i) => i.ideaId));
    const decisions = loadReviewDecisions();

    if (!payload?.candidates) {
      return { approvedCards: [] as ApprovedSessionCard[], missedQueueItems: missedItems };
    }

    // STRICT: Only approved real-data examples appear in Practice. NEVER unapproved ones.
    const allApproved: ApprovedSessionCard[] = [];
    const order: MarketStateId[] = ["consolidation", "expansion", "retracement", "reversal"];
    for (const concept of order) {
      const list = payload.candidates[concept] ?? [];
      for (const candidate of list) {
        if (decisions[candidate.id]?.status !== "approved") continue;
        const queueItem =
          store.practiceQueue.find((q) => q.ideaId === candidate.concept) ?? null;
        allApproved.push({
          candidate,
          queueItem,
          priorityMissed: missedIdeaIds.has(candidate.concept),
        });
      }
    }

    // Missed or unsure lesson concepts come first
    allApproved.sort((a, b) => Number(b.priorityMissed) - Number(a.priorityMissed));

    return { approvedCards: allApproved, missedQueueItems: missedItems };
  }, [payload, version]);

  const startSession = () => {
    if (approvedCards.length === 0) return;
    setSessionCards(approvedCards);
    setCardIndex(0);
    setPickedState(null);
    setChecked(false);
    setSessionScore({ correct: 0, total: 0 });
    setSessionDone(false);
  };

  const closeSession = () => {
    setSessionCards(null);
    setSessionDone(false);
    setVersion((v) => v + 1);
    onQueueChanged?.();
  };

  // Full-screen Practice session overlay (approved real charts only)
  if (sessionCards) {
    const current = sessionCards[cardIndex];
    const isLast = cardIndex >= sessionCards.length - 1;
    const isCorrect = checked && pickedState === current?.candidate.concept;

    const handleCheck = () => {
      if (!current || !pickedState) return;
      const right = pickedState === current.candidate.concept;
      if (current.queueItem) {
        recordPracticeAttempt(current.queueItem.id, right, right ? "sure" : "unsure");
        onQueueChanged?.();
      }
      setSessionScore((s) => ({
        correct: s.correct + (right ? 1 : 0),
        total: s.total + 1,
      }));
      setChecked(true);
    };

    const handleNext = () => {
      if (isLast) {
        setSessionDone(true);
        return;
      }
      setCardIndex((i) => i + 1);
      setPickedState(null);
      setChecked(false);
    };

    return (
      <div className="fixed inset-0 z-[80] overflow-y-auto bg-[var(--canvas)] text-[var(--ink)] antialiased">
        <div className="fixed inset-x-0 top-0 z-[92] h-[2px] bg-[var(--line)]">
          <div
            className="h-full bg-[var(--gold)] transition-[width] duration-300"
            style={{
              width: `${((cardIndex + (sessionDone ? 1 : 0)) / Math.max(1, sessionCards.length)) * 100}%`,
            }}
          />
        </div>

        <header className="sticky top-0 z-[90] flex h-12 items-center justify-between border-b border-[var(--line)] bg-[color-mix(in_srgb,var(--canvas)_92%,transparent)] px-4 backdrop-blur-md sm:px-8">
          <div className="flex items-center gap-2.5 text-[13px]">
            <span className="font-semibold text-[var(--gold)]">Practice</span>
            {!sessionDone && (
              <>
                <span className="text-[var(--muted)]">/</span>
                <span className="text-[var(--muted)]">
                  {cardIndex + 1} of {sessionCards.length}
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={closeSession}
            aria-label="Close Practice"
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-[var(--muted)] transition-colors hover:text-[var(--ink)] cursor-pointer"
          >
            <CloseIcon className="h-4 w-4" />
            <span>Close</span>
          </button>
        </header>

        {sessionDone ? (
          <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-[60ch] flex-col items-start justify-center gap-6 px-5 py-16">
            <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--profit)_15%,transparent)] text-[var(--profit)]">
              <CheckIcon className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-[28px] font-semibold tracking-[-0.02em]">
                Practice session complete
              </h2>
              <p className="mt-2 text-[16.5px] leading-[1.65] text-[var(--muted)]">
                {sessionScore.correct} of {sessionScore.total} right on approved real-market charts. Missed concepts stay at the front for your next session.
              </p>
            </div>
            <button
              type="button"
              onClick={closeSession}
              className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--gold-strong)] px-6 text-[14.5px] font-semibold text-[var(--on-gold)] transition-colors hover:bg-[var(--gold-strong-hover)] cursor-pointer"
            >
              <span>Back to Practice</span>
              <ArrowRightIcon className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="mx-auto flex min-h-[calc(100dvh-3rem)] max-w-5xl flex-col justify-center gap-6 px-4 py-8 sm:px-8">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                <span className="font-semibold text-[var(--gold)]">
                  {current.candidate.symbol} · {current.candidate.timeframe.toUpperCase()} · {current.candidate.dateLabel}
                </span>
                {current.priorityMissed && (
                  <span className="rounded-full border border-[var(--loss)] px-2.5 py-0.5 text-[11.5px] font-medium text-[var(--loss)]">
                    Missed earlier · Priority
                  </span>
                )}
              </div>
              <h2 className="text-[22px] font-bold tracking-tight sm:text-[26px]">
                Which of the four moves is happening on this chart?
              </h2>
            </div>

            <div className="overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--surface)]">
              <CandidateReviewChart
                candidate={current.candidate}
                theme={isDark ? "dark" : "light"}
                showMarks={checked}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {STATE_CHOICES.map((opt) => {
                const selected = pickedState === opt.id;
                const showRight = checked && opt.id === current.candidate.concept;
                const showWrong = checked && selected && opt.id !== current.candidate.concept;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={checked}
                    onClick={() => setPickedState(opt.id)}
                    className={`flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-colors cursor-pointer disabled:cursor-default ${
                      showRight
                        ? "border-[var(--profit)] bg-[color-mix(in_srgb,var(--profit)_12%,var(--surface))]"
                        : showWrong
                          ? "border-[var(--loss)] bg-[color-mix(in_srgb,var(--loss)_10%,var(--surface))]"
                          : selected
                            ? "border-[var(--gold)] bg-[color-mix(in_srgb,var(--gold)_10%,var(--surface))]"
                            : "border-[var(--line)] bg-[var(--surface)] hover:border-[var(--gold)]"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <MarketStateIcon state={opt.id} className="h-5 w-5" />
                      {showRight && <CheckIcon className="h-4 w-4 text-[var(--profit)]" />}
                    </div>
                    <span className="text-[15px] font-bold">{opt.label}</span>
                    <span className="text-[12.5px] text-[var(--muted)]">{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-5">
              {!checked ? (
                <>
                  <p className="text-[13.5px] text-[var(--muted)]">
                    Chart marks unlock right after you check your answer.
                  </p>
                  <button
                    type="button"
                    disabled={!pickedState}
                    onClick={handleCheck}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--gold-strong)] px-6 text-[14.5px] font-semibold text-[var(--on-gold)] transition-colors hover:bg-[var(--gold-strong-hover)] disabled:opacity-40 cursor-pointer"
                  >
                    <span>Check answer</span>
                    <ArrowRightIcon className="h-4 w-4" />
                  </button>
                </>
              ) : (
                <>
                  <div className="space-y-0.5">
                    <p
                      className="text-[14.5px] font-bold"
                      style={{ color: isCorrect ? "var(--profit)" : "var(--loss)" }}
                    >
                      {isCorrect
                        ? "Right!"
                        : `This chart shows ${current.candidate.concept}.`}
                    </p>
                    <p className="text-[13.5px] text-[var(--muted)]">
                      {current.candidate.symbol} ({current.candidate.timeframe.toUpperCase()}, {current.candidate.dateLabel}) — marks are now shown on the chart above.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--gold-strong)] px-6 text-[14.5px] font-semibold text-[var(--on-gold)] transition-colors hover:bg-[var(--gold-strong-hover)] cursor-pointer"
                  >
                    <span>{isLast ? "Finish session" : "Next chart"}</span>
                    <ArrowRightIcon className="h-4 w-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // Unified Practice tab — ONE clean flow, APPROVED real-chart examples ONLY
  const approvedCount = approvedCards.length;

  return (
    <div className="mx-auto w-full max-w-[740px] pt-4">
      <div className="space-y-6 border-t border-[var(--line)] pt-6">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--gold)_14%,transparent)] text-[var(--gold)]">
            <TargetIcon className="h-5 w-5" />
          </span>
          <div>
            <p className="text-[12px] font-bold tracking-[0.12em] uppercase text-[var(--gold)]">
              Month 1 · Lesson 1
            </p>
            <h2 className="text-[24px] font-bold tracking-tight sm:text-[26px]">
              Practice on real charts
            </h2>
          </div>
        </div>

        {loading ? (
          <p className="text-[15px] text-[var(--muted)]">Checking approved examples...</p>
        ) : approvedCount > 0 ? (
          <div className="space-y-5">
            <p className="max-w-[60ch] text-[15.5px] leading-relaxed text-[var(--muted)]">
              Spot Consolidation, Expansion, Retracement, and Reversal on real market charts you have approved. Any concept you missed in the lesson comes first.
            </p>

            {missedQueueItems.length > 0 && (
              <p className="text-[14px] font-semibold text-[var(--gold)]">
                Priority first: {missedQueueItems.map((i) => i.ideaTitle).join(" · ")}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[var(--line)] pt-5">
              <p className="text-[14.5px] font-semibold">
                {approvedCount} approved {approvedCount === 1 ? "chart" : "charts"} ready
              </p>
              <button
                type="button"
                onClick={startSession}
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--gold-strong)] px-7 text-[15px] font-bold text-[var(--on-gold)] transition-colors hover:bg-[var(--gold-strong-hover)] cursor-pointer"
              >
                <span>Start</span>
                <ArrowRightIcon className="h-4 w-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            <p className="max-w-[60ch] text-[16px] leading-relaxed text-[var(--ink)]">
              No approved real-chart examples yet.
            </p>
            <p className="max-w-[60ch] text-[14.5px] leading-relaxed text-[var(--muted)]">
              Practice only shows real charts after you approve them—unapproved examples are never shown here.
            </p>

            {missedQueueItems.length > 0 && (
              <div className="border-l-2 border-[var(--gold)] pl-4 py-0.5">
                <p className="text-[12.5px] font-bold uppercase tracking-[0.08em] text-[var(--gold)]">
                  Saved from your lesson
                </p>
                <p className="mt-1 text-[14.5px] text-[var(--ink)]">
                  {missedQueueItems.map((i) => i.ideaTitle).join(" · ")}
                </p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 border-t border-[var(--line)] pt-5">
              <Link
                href="/practice/review"
                className="inline-flex h-11 items-center gap-2 rounded-full bg-[var(--gold-strong)] px-6 text-[14.5px] font-bold text-[var(--on-gold)] transition-colors hover:bg-[var(--gold-strong-hover)]"
              >
                <span>Review real charts</span>
                <ArrowRightIcon className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={onOpenLearn}
                className="inline-flex h-11 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-[14px] font-semibold text-[var(--ink)] transition-colors hover:border-[var(--gold)] cursor-pointer"
              >
                <span>Back to Learn</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
