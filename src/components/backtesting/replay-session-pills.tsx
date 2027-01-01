"use client";

import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { firmMetaById } from "@/lib/prop-presets";
import { FirmLogo } from "@/components/lab/firm-logo";
import { cn } from "@/lib/utils";

/**
 * Shared firm + challenge outcome badges for replay session cards in Backtesting history,
 * Journal, and Analytics. Reuses the canonical FirmLogo assets from Trading Lab.
 */
export function ReplaySessionPills({
  session,
  showResultPill = true,
  className,
}: {
  session: Pick<
    BacktestSessionSummary,
    "accountType" | "firmId" | "firmName" | "planName" | "sizeLabel" | "status" | "failureReason" | "windowLabel"
  >;
  showResultPill?: boolean;
  className?: string;
}) {
  const isProp = session.accountType === "prop" || Boolean(session.firmId || session.firmName);
  const isPassed = session.status === "passed";
  const isFailed = session.status === "failed" || session.status === "breached";
  const hasCustomWindow = Boolean(session.windowLabel && session.windowLabel !== "Full day");

  if (!isProp && !(showResultPill && (isPassed || isFailed)) && !hasCustomWindow) {
    return null;
  }

  return (
    <span className={cn("inline-flex flex-wrap items-center gap-1.5", className)}>
      {isProp && (session.firmName || session.firmId) && (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-well px-2 py-0.5 text-[11px] font-medium text-ink">
          <FirmLogo
            firm={
              firmMetaById(session.firmId) ??
              (session.firmName
                ? {
                    id: session.firmId ?? "prop",
                    name: session.firmName,
                    monogram: session.firmName.slice(0, 2).toUpperCase(),
                    accent: "#eab308",
                  }
                : null)
            }
            fallbackMonogram="PF"
            size="xs"
          />
          <span className="max-w-[140px] truncate">
            {session.firmName ?? "Prop"}
            {session.sizeLabel ? ` · ${session.sizeLabel}` : ""}
          </span>
        </span>
      )}
      {showResultPill && isPassed && (
        <span className="inline-flex items-center rounded-full border border-gold/30 bg-gold/[0.1] px-2 py-0.5 text-[11px] font-medium text-gold-deep dark:text-gold">
          Passed
        </span>
      )}
      {showResultPill && isFailed && (
        <span
          title={session.failureReason ?? undefined}
          className="inline-flex items-center rounded-full border border-loss/30 bg-loss/[0.1] px-2 py-0.5 text-[11px] font-medium text-loss"
        >
          Failed
        </span>
      )}
      {hasCustomWindow && (
        <span className="inline-flex items-center rounded-full bg-well px-2 py-0.5 text-[11px] font-medium text-muted tabular-nums">
          {session.windowLabel}
        </span>
      )}
    </span>
  );
}
