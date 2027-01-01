"use client";

import { useEffect, useMemo, useState } from "react";
import { LearnTab } from "@/components/practice/learn-tab";
import { UnifiedPracticeTab } from "@/components/practice/unified-practice-tab";
import { getOrderedPracticeItems, loadLearnStore } from "@/lib/practice/learn-store";

type PracticeTabId = "learn" | "practice";

/**
 * Edgebook > Analytics > Strategies > Practice
 * Strictly two tabs: Learn | Practice.
 * Legacy five-arena components and Weekly Practice code/data remain intact on disk
 * and in user storage, hidden from this UI.
 */
export default function PracticePage() {
  const [activeTab, setActiveTab] = useState<PracticeTabId>("learn");
  const [queueVersion, setQueueVersion] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "practice") {
      setActiveTab("practice");
    }
  }, []);

  const dueCount = useMemo(() => {
    void queueVersion;
    return getOrderedPracticeItems(loadLearnStore()).dueNow.length;
  }, [queueVersion]);

  const tabs: { id: PracticeTabId; label: string; count?: number }[] = [
    { id: "learn", label: "Learn" },
    { id: "practice", label: "Practice", count: dueCount > 0 ? dueCount : undefined },
  ];

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 pb-28 sm:pb-16">
      {/* Strictly two tabs: Learn | Practice */}
      <nav
        aria-label="Practice sections"
        role="tablist"
        className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] p-1"
      >
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-[13.5px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-[var(--gold-strong)] text-[var(--on-gold)]"
                  : "text-[var(--muted)] hover:text-[var(--ink)]"
              }`}
            >
              <span>{t.label}</span>
              {t.count !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                    active
                      ? "bg-[var(--on-gold)]/15 text-[var(--on-gold)]"
                      : "bg-[var(--gold)]/15 text-[var(--gold)]"
                  }`}
                >
                  {t.count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {activeTab === "learn" && (
        <LearnTab
          onProgressChanged={() => setQueueVersion((v) => v + 1)}
          onOpenPractice={() => {
            setQueueVersion((v) => v + 1);
            setActiveTab("practice");
          }}
        />
      )}

      {activeTab === "practice" && (
        <UnifiedPracticeTab
          refreshSignal={queueVersion}
          onOpenLearn={() => setActiveTab("learn")}
          onQueueChanged={() => setQueueVersion((v) => v + 1)}
        />
      )}
    </div>
  );
}
