"use client";

import { motion, useReducedMotion } from "motion/react";
import type { AnalyticsInsight } from "@/lib/stats";
import { cn } from "@/lib/utils";

export type ProgressTabId =
  | "overview"
  | "math-edge"
  | "math-statistics"
  | "math-probability"
  | "math-risk"
  | "math-decisions"
  | "execution"
  | "context"
  | "behaviour"
  | "what-if"
  | "discipline"
  | "prop"
  | "prop-roi"
  | "prop-edge"
  | "strategies"
  | "practice";

function targetTabForInsight(id: string): ProgressTabId {
  if (id === "revenge-reentry" || id === "late-trades") return "behaviour";
  return "overview";
}

export function InsightBanner({
  insights,
  onSelectTab,
}: {
  insights: AnalyticsInsight[];
  onSelectTab?: (tab: ProgressTabId) => void;
}) {
  const reduce = useReducedMotion();
  if (insights.length === 0) return null;

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.32, 0.72, 0, 1] }}
      aria-label="What Edgebook noticed"
    >
      <div className="no-scrollbar -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-3 pt-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4">
        {insights.map((item) => {
          const targetTab = targetTabForInsight(item.id);
          const interactive = Boolean(onSelectTab && targetTab !== "overview");
          const dotTone =
            item.tone === "profit" ? "bg-profit" : item.tone === "loss" ? "bg-loss" : "bg-gold";

          const body = (
            <>
              <div className="flex items-start justify-between gap-3">
                <span className={cn("grid h-9 w-9 place-items-center rounded-full", item.tone === "profit" ? "bg-profit/15" : item.tone === "loss" ? "bg-loss/15" : "bg-gold/15")} aria-hidden>
                  <span className={cn("h-2.5 w-2.5 rounded-full", dotTone)} />
                </span>
                {interactive && (
                  <span className="grid h-8 w-8 place-items-center rounded-full bg-ink/[0.06] text-[14px] text-muted" aria-hidden>
                    ↗
                  </span>
                )}
              </div>
              <div>
                <p className="text-[17px] font-semibold leading-snug tracking-[-0.02em] text-ink">{item.headline}</p>
                <p className="mt-1 truncate text-[14px] text-muted">{item.detail}</p>
              </div>
            </>
          );

          const cls = "ap-tile ap-hover min-w-[15rem] shrink-0 snap-start sm:min-w-0";
          return interactive ? (
            <button key={item.id} type="button" onClick={() => onSelectTab?.(targetTab)} className={cls}>
              {body}
            </button>
          ) : (
            <div key={item.id} className={cls}>
              {body}
            </div>
          );
        })}
      </div>
    </motion.section>
  );
}
