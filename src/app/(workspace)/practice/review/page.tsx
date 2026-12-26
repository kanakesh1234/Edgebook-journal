"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useTheme } from "@/lib/theme";
import {
  MARKET_STATES,
  MarketStateIcon,
  CheckIcon,
  CloseIcon,
  RotateCcwIcon,
  type MarketStateId,
} from "@/components/practice/learn-icons";
import {
  CandidateReviewChart,
  type ReviewCandidate,
} from "@/components/practice/candidate-review-chart";

type ReviewStatus = "approved" | "rejected";

interface ReviewDecision {
  status: ReviewStatus;
  reason: string;
  updatedAt: string;
}

interface CandidatesPayload {
  generatedAt: string;
  totalCandidates: number;
  candidates: Record<MarketStateId, ReviewCandidate[]>;
}

const STORAGE_KEY = "edgebook_m1l1_candidate_review_v1";
const CONCEPTS: MarketStateId[] = ["consolidation", "expansion", "retracement", "reversal"];

const QUICK_REASONS = [
  "Not obvious at a glance",
  "Too choppy / noisy",
  "Wrong range bounds",
  "Weak displacement",
  "Bad retracement level",
  "Weak sweep / no real reversal",
  "Duplicate / correlated",
];

const RULE_LABELS: Record<string, string> = {
  candles: "Range Candles",
  rangeCandles: "Prior Range Candles",
  heightAtr: "Height (ATR)",
  topTouches: "Top Touches",
  bottomTouches: "Bottom Touches",
  driftPct: "Start–End Drift (%)",
  atrPre: "ATR14 (Pre)",
  rangeHigh: "Range High",
  rangeLow: "Range Low",
  equilibrium: "Equilibrium (50%)",
  travelVsRange: "Travel vs Range",
  largeBodyBars: "Large-Body Bars",
  avgBodyPct: "Avg Body (%)",
  expansionPeak: "Expansion Peak",
  targetLevel: "Target Level",
  barsToReturn: "Bars to Return",
  outcome: "Outcome",
  moveOrigin: "Move Origin",
  retracementLevel: "Retrace Level",
  sweptLevel: "Swept Swing",
  sweepExtreme: "Sweep Extreme",
  oppositeSwing: "Opposite Swing",
  moveAtr: "Reversal Move (ATR)",
  barsToBreak: "Bars to Break",
};

function formatRuleValue(key: string, val: string | number): string {
  if (typeof val === "string") return val;
  if (key === "driftPct" || key === "avgBodyPct") return `${val}%`;
  if (key === "heightAtr" || key === "moveAtr") return `${val}× ATR`;
  if (key === "travelVsRange") return `${val}× range`;
  return String(val);
}

export default function PracticeCandidateReviewPage() {
  const { resolved: theme, setChoice } = useTheme();
  const [data, setData] = useState<CandidatesPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeConcept, setActiveConcept] = useState<MarketStateId>("consolidation");
  const [statusFilter, setStatusFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, ReviewDecision>>({});
  const [reasonDraft, setReasonDraft] = useState("");
  const [showMarks, setShowMarks] = useState(true);
  const [autoNext, setAutoNext] = useState(true);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const reasonInputRef = useRef<HTMLInputElement | null>(null);

  // Load candidate JSON
  useEffect(() => {
    let alive = true;
    fetch("/practice/m1l1-candidates.json")
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((json: CandidatesPayload) => {
        if (!alive) return;
        setData(json);
        const first = json.candidates.consolidation?.[0]?.id ?? null;
        setSelectedId((prev) => prev ?? first);
      })
      .catch((err) => {
        if (!alive) return;
        setLoadError(err instanceof Error ? err.message : "Failed to load candidates");
      });
    return () => {
      alive = false;
    };
  }, []);

  // Load saved decisions
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object") setDecisions(parsed);
      }
    } catch {
      // ignore
    }
  }, []);

  const persistDecisions = useCallback((next: Record<string, ReviewDecision>) => {
    setDecisions(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }, []);

  const conceptItems = useMemo(() => {
    if (!data) return [];
    const list = data.candidates[activeConcept] ?? [];
    if (statusFilter === "all") return list;
    return list.filter((item) => {
      const d = decisions[item.id];
      if (statusFilter === "pending") return !d;
      return d?.status === statusFilter;
    });
  }, [data, activeConcept, statusFilter, decisions]);

  const currentCandidate = useMemo(() => {
    if (!conceptItems.length) return null;
    return conceptItems.find((c) => c.id === selectedId) ?? conceptItems[0];
  }, [conceptItems, selectedId]);

  useEffect(() => {
    if (currentCandidate) {
      setSelectedId(currentCandidate.id);
      setReasonDraft(decisions[currentCandidate.id]?.reason ?? "");
    }
  }, [currentCandidate?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const allCandidates = useMemo(() => {
    if (!data) return [];
    return CONCEPTS.flatMap((c) => data.candidates[c] ?? []);
  }, [data]);

  const summary = useMemo(() => {
    let approved = 0;
    let rejected = 0;
    for (const item of allCandidates) {
      const st = decisions[item.id]?.status;
      if (st === "approved") approved++;
      if (st === "rejected") rejected++;
    }
    return {
      total: allCandidates.length,
      approved,
      rejected,
      reviewed: approved + rejected,
    };
  }, [allCandidates, decisions]);

  const moveSelection = useCallback(
    (delta: number) => {
      if (!conceptItems.length || !currentCandidate) return;
      const idx = conceptItems.findIndex((c) => c.id === currentCandidate.id);
      const nextIdx = Math.max(0, Math.min(conceptItems.length - 1, idx + delta));
      setSelectedId(conceptItems[nextIdx].id);
    },
    [conceptItems, currentCandidate],
  );

  const decide = useCallback(
    (status: ReviewStatus, customReason?: string) => {
      if (!currentCandidate) return;
      const reason = (customReason ?? reasonDraft).trim();
      const next: Record<string, ReviewDecision> = {
        ...decisions,
        [currentCandidate.id]: {
          status,
          reason: status === "rejected" ? reason || "Rejected (no note)" : reason,
          updatedAt: new Date().toISOString(),
        },
      };
      persistDecisions(next);

      if (autoNext) {
        const idx = conceptItems.findIndex((c) => c.id === currentCandidate.id);
        if (idx >= 0 && idx + 1 < conceptItems.length) {
          setSelectedId(conceptItems[idx + 1].id);
        }
      }
    },
    [currentCandidate, reasonDraft, decisions, persistDecisions, autoNext, conceptItems],
  );

  const clearDecision = useCallback(() => {
    if (!currentCandidate) return;
    const next = { ...decisions };
    delete next[currentCandidate.id];
    persistDecisions(next);
    setReasonDraft("");
  }, [currentCandidate, decisions, persistDecisions]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        moveSelection(-1);
      } else if (e.key.toLowerCase() === "a") {
        e.preventDefault();
        decide("approved");
      } else if (e.key.toLowerCase() === "r") {
        e.preventDefault();
        reasonInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moveSelection, decide]);

  const copyReviewJson = async () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      summary,
      reviews: allCandidates
        .filter((c) => decisions[c.id])
        .map((c) => ({
          id: c.id,
          concept: c.concept,
          symbol: c.symbol,
          timeframe: c.timeframe,
          dateLabel: c.dateLabel,
          direction: c.direction,
          outcome: c.outcome ?? "n/a",
          status: decisions[c.id].status,
          reason: decisions[c.id].reason,
          ruleValues: c.ruleValues,
        })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedNotice(true);
      setTimeout(() => setCopiedNotice(false), 2200);
    } catch {
      // ignore
    }
  };

  const resetAll = () => {
    persistDecisions({});
    setReasonDraft("");
  };

  const isDark = theme === "dark";
  const currentDecision = currentCandidate ? decisions[currentCandidate.id] : undefined;
  const activeMeta = MARKET_STATES[activeConcept];

  return (
    <div className="min-h-screen bg-[#f7f7f8] text-[#14171f] transition-colors dark:bg-[#090b0f] dark:text-[#eceae4]">
      <div className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-black/10 pb-4 dark:border-white/10">
          <div className="flex items-center gap-3">
            <Link
              href="/practice"
              className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              ← Practice
            </Link>
            <div>
              <h1 className="text-base font-semibold tracking-tight sm:text-lg">
                Month 1 · Lesson 1 — Real-Candle Candidate Review
              </h1>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                10 visually verified LSE closed-candle candidates per concept ·{" "}
                <span className="font-medium text-neutral-800 dark:text-neutral-200">
                  {summary.reviewed}/{summary.total} reviewed
                </span>{" "}
                ({summary.approved} approved, {summary.rejected} rejected)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setChoice(isDark ? "light" : "dark")}
              className="rounded-lg border border-black/10 bg-white px-3 py-1.5 text-xs font-medium text-neutral-700 hover:bg-neutral-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              {isDark ? "Light Theme" : "Dark Theme"}
            </button>
            <button
              type="button"
              onClick={copyReviewJson}
              className="rounded-lg border border-[#d8b36a]/40 bg-[#d8b36a]/15 px-3 py-1.5 text-xs font-medium text-[#8a651d] hover:bg-[#d8b36a]/25 dark:text-[#f0cf88]"
            >
              {copiedNotice ? "Copied Review JSON ✓" : "Copy Review JSON"}
            </button>
            <button
              type="button"
              onClick={resetAll}
              className="inline-flex items-center gap-1 rounded-lg border border-black/10 bg-white px-2.5 py-1.5 text-xs text-neutral-600 hover:bg-neutral-50 dark:border-white/10 dark:bg-white/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.08]"
              title="Reset all saved review decisions"
            >
              <RotateCcwIcon className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {/* Concept Tabs + Status Filter */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {CONCEPTS.map((c) => {
              const meta = MARKET_STATES[c];
              const list = data?.candidates[c] ?? [];
              const appCount = list.filter((x) => decisions[x.id]?.status === "approved").length;
              const rejCount = list.filter((x) => decisions[x.id]?.status === "rejected").length;
              const active = activeConcept === c;
              return (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setActiveConcept(c);
                    const nextFirst = data?.candidates[c]?.[0]?.id ?? null;
                    setSelectedId(nextFirst);
                  }}
                  className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition ${
                    active
                      ? "bg-white shadow-sm dark:bg-white/[0.07]"
                      : "border-transparent bg-black/[0.03] text-neutral-600 hover:bg-black/[0.06] dark:bg-white/[0.025] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
                  }`}
                  style={
                    active
                      ? { borderColor: meta.border, color: isDark ? "#f5f4f0" : "#111827" }
                      : undefined
                  }
                >
                  <MarketStateIcon state={c} className="h-3.5 w-3.5" />
                  <span>{meta.label}</span>
                  <span className="rounded-md bg-black/[0.06] px-1.5 py-0.5 text-[11px] tabular-nums dark:bg-white/10">
                    {list.length}
                  </span>
                  {(appCount > 0 || rejCount > 0) && (
                    <span className="text-[11px] tabular-nums opacity-80">
                      ({appCount}✓/{rejCount}✗)
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1 rounded-xl border border-black/10 bg-white p-1 text-xs dark:border-white/10 dark:bg-white/[0.03]">
            {(["all", "pending", "approved", "rejected"] as const).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => setStatusFilter(f)}
                className={`rounded-lg px-2.5 py-1 capitalize transition ${
                  statusFilter === f
                    ? "bg-neutral-900 text-white dark:bg-white/15 dark:text-white"
                    : "text-neutral-600 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                }`}
              >
                {f}
              </button>
            ))}
          </div>
        </div>

        {/* Main Content */}
        {loadError && (
          <div className="mt-6 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-300">
            Could not load `/practice/m1l1-candidates.json`: {loadError}
          </div>
        )}

        {!data && !loadError && (
          <div className="mt-10 text-center text-sm text-neutral-500">
            Loading 40 real-candle candidates…
          </div>
        )}

        {data && (
          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-[310px_1fr]">
            {/* Left Queue Rail */}
            <aside className="rounded-2xl border border-black/10 bg-white p-2.5 dark:border-white/10 dark:bg-[#101319]">
              <div className="flex items-center justify-between px-2 pb-2 text-[11px] font-medium uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                <span>{activeMeta.label} Queue</span>
                <span>{conceptItems.length} shown</span>
              </div>

              {conceptItems.length === 0 ? (
                <div className="px-3 py-8 text-center text-xs text-neutral-500">
                  No candidates match this filter.
                </div>
              ) : (
                <div className="flex max-h-[640px] flex-col gap-1.5 overflow-y-auto pr-0.5">
                  {conceptItems.map((item) => {
                    const active = currentCandidate?.id === item.id;
                    const dec = decisions[item.id];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedId(item.id)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left transition ${
                          active
                            ? "border-[#d8b36a]/60 bg-[#d8b36a]/10 dark:bg-[#d8b36a]/12"
                            : "border-transparent hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold tabular-nums text-neutral-400">
                              #{item.rank}
                            </span>
                            <span className="truncate text-xs font-semibold">
                              {item.symbol}
                            </span>
                            <span className="rounded bg-black/[0.06] px-1.5 py-0.5 text-[10px] font-medium uppercase dark:bg-white/10">
                              {item.timeframe}
                            </span>
                            {item.outcome === "failed" && (
                              <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-medium text-red-600 dark:text-red-300">
                                Failed
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                            <span>{item.dateLabel}</span>
                            <span>·</span>
                            <span className="capitalize">{item.direction}</span>
                            <span>·</span>
                            <span className="tabular-nums">score {item.score}</span>
                          </div>
                        </div>

                        <div className="ml-2 shrink-0">
                          {dec?.status === "approved" && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-300">
                              <CheckIcon className="h-3 w-3" />
                            </span>
                          )}
                          {dec?.status === "rejected" && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-rose-500/20 text-rose-600 dark:text-rose-300">
                              <CloseIcon className="h-3 w-3" />
                            </span>
                          )}
                          {!dec && (
                            <span className="inline-block h-2 w-2 rounded-full bg-neutral-300 dark:bg-neutral-600" />
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </aside>

            {/* Right Inspector */}
            {currentCandidate ? (
              <main className="flex flex-col gap-4">
                {/* Chart Card */}
                <div className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#101319]">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium"
                        style={{
                          color: activeMeta.color,
                          backgroundColor: activeMeta.tint,
                          border: `1px solid ${activeMeta.border}`,
                        }}
                      >
                        <MarketStateIcon state={currentCandidate.concept} className="h-3.5 w-3.5" colored={false} />
                        {activeMeta.label} #{currentCandidate.rank}
                      </span>
                      <span className="text-sm font-semibold">{currentCandidate.symbol}</span>
                      <span className="rounded-md bg-black/[0.06] px-2 py-0.5 text-xs font-medium uppercase dark:bg-white/10">
                        {currentCandidate.timeframe}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        {currentCandidate.dateLabel}
                      </span>
                      <span className="rounded-md border border-black/10 px-2 py-0.5 text-xs capitalize dark:border-white/10">
                        {currentCandidate.direction}
                      </span>
                      {currentCandidate.outcome === "failed" && (
                        <span className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-xs font-medium text-rose-600 dark:text-rose-300">
                          Failed Setup (Negative Example)
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-neutral-600 dark:text-neutral-300">
                        <input
                          type="checkbox"
                          checked={showMarks}
                          onChange={(e) => setShowMarks(e.target.checked)}
                          className="accent-[#d8b36a]"
                        />
                        Show Marks
                      </label>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => moveSelection(-1)}
                          className="rounded-lg border border-black/10 px-2.5 py-1 text-xs hover:bg-black/[0.04] dark:border-white/10 dark:hover:bg-white/[0.06]"
                        >
                          ← Prev
                        </button>
                        <button
                          type="button"
                          onClick={() => moveSelection(1)}
                          className="rounded-lg border border-black/10 px-2.5 py-1 text-xs hover:bg-black/[0.04] dark:border-white/10 dark:hover:bg-white/[0.06]"
                        >
                          Next →
                        </button>
                      </div>
                    </div>
                  </div>

                  <CandidateReviewChart
                    candidate={currentCandidate}
                    theme={isDark ? "dark" : "light"}
                    showMarks={showMarks}
                  />

                  {/* Subtle Legend */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500 dark:text-neutral-400">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>Real closed LSE candles · Unedited</span>
                      <span>·</span>
                      <span>Score {currentCandidate.score}</span>
                      <span>·</span>
                      <span>Shortcuts: ←/→ navigate · A approve · R reject note</span>
                    </div>
                    {currentDecision && (
                      <span
                        className={`font-medium ${
                          currentDecision.status === "approved"
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-rose-600 dark:text-rose-400"
                        }`}
                      >
                        Status: {currentDecision.status.toUpperCase()}
                        {currentDecision.reason ? ` — ${currentDecision.reason}` : ""}
                      </span>
                    )}
                  </div>
                </div>

                {/* Bottom Grid: Rule Values + Approve / Reject */}
                <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
                  {/* Rule Values */}
                  <div className="rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#101319]">
                    <div className="mb-3 flex items-center justify-between">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                        Measured Rule Values (concept-rules.md)
                      </h2>
                      <span className="text-[11px] text-neutral-400">{currentCandidate.id}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      {Object.entries(currentCandidate.ruleValues).map(([k, v]) => (
                        <div
                          key={k}
                          className="rounded-xl border border-black/[0.07] bg-black/[0.02] px-3 py-2 dark:border-white/[0.07] dark:bg-white/[0.025]"
                        >
                          <div className="text-[10.5px] text-neutral-500 dark:text-neutral-400">
                            {RULE_LABELS[k] ?? k}
                          </div>
                          <div className="mt-0.5 text-xs font-semibold tabular-nums">
                            {formatRuleValue(k, v)}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Approve / Reject Controls */}
                  <div className="flex flex-col justify-between rounded-2xl border border-black/10 bg-white p-4 dark:border-white/10 dark:bg-[#101319]">
                    <div>
                      <div className="mb-2.5 flex items-center justify-between">
                        <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                          Decision & Rule Feedback
                        </h2>
                        <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                          <input
                            type="checkbox"
                            checked={autoNext}
                            onChange={(e) => setAutoNext(e.target.checked)}
                            className="accent-[#d8b36a]"
                          />
                          Auto-advance
                        </label>
                      </div>

                      {/* Quick Reject Reason Chips */}
                      <div className="mb-2.5 flex flex-wrap gap-1.5">
                        {QUICK_REASONS.map((chip) => {
                          const active = reasonDraft === chip;
                          return (
                            <button
                              key={chip}
                              type="button"
                              onClick={() => setReasonDraft(chip)}
                              className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                                active
                                  ? "border-rose-500/60 bg-rose-500/15 text-rose-700 dark:text-rose-200"
                                  : "border-black/10 bg-black/[0.02] text-neutral-600 hover:bg-black/[0.05] dark:border-white/10 dark:bg-white/[0.03] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
                              }`}
                            >
                              {chip}
                            </button>
                          );
                        })}
                      </div>

                      <input
                        ref={reasonInputRef}
                        type="text"
                        value={reasonDraft}
                        onChange={(e) => setReasonDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            decide("rejected", reasonDraft);
                          }
                        }}
                        placeholder="Rejection reason or rule tweak (press Enter to reject)…"
                        className="w-full rounded-xl border border-black/10 bg-neutral-50 px-3 py-2 text-xs text-neutral-900 placeholder:text-neutral-400 focus:border-[#d8b36a] focus:outline-none dark:border-white/10 dark:bg-black/30 dark:text-neutral-100"
                      />
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => decide("approved")}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-emerald-500"
                      >
                        <CheckIcon className="h-4 w-4" />
                        Approve (A)
                      </button>
                      <button
                        type="button"
                        onClick={() => decide("rejected")}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-rose-500"
                      >
                        <CloseIcon className="h-4 w-4" />
                        Reject
                      </button>
                      {currentDecision && (
                        <button
                          type="button"
                          onClick={clearDecision}
                          className="rounded-xl border border-black/10 px-3 py-2.5 text-xs text-neutral-600 hover:bg-black/[0.04] dark:border-white/10 dark:text-neutral-300 dark:hover:bg-white/[0.06]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </main>
            ) : (
              <div className="flex items-center justify-center rounded-2xl border border-black/10 bg-white p-12 text-sm text-neutral-500 dark:border-white/10 dark:bg-[#101319]">
                Select a candidate from the left queue to inspect.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
