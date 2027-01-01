"use client";

import { motion, useReducedMotion } from "motion/react";
import { MASKED_BALANCE } from "@/lib/format";
import { useUi } from "@/lib/ui-store";
import { cn } from "@/lib/utils";
import { EASE } from "@/components/landing/reveal";

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = "neutral",
  sensitive = false,
  delay = 0,
  className,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "neutral" | "profit" | "loss" | "gold";
  /** Masks the KPI value with •••• when the global Hide balances toggle is active. */
  sensitive?: boolean;
  delay?: number;
  className?: string;
}) {
  const reduce = useReducedMotion();
  const hideBalances = useUi((s) => s.hideBalances);
  const masked = sensitive && hideBalances;
  const toneText = masked
    ? "text-muted"
    : tone === "profit"
      ? "text-profit"
      : tone === "loss"
        ? "text-loss"
        : tone === "gold"
          ? "text-gold"
          : "text-ink";

  return (
    <motion.div
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, delay, ease: EASE }}
      whileHover={reduce ? undefined : { y: -2 }}
      className={cn("panel panel-hover relative overflow-hidden p-5", className)}
    >
      <div className="relative flex items-start justify-between gap-3">
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-faint">{label}</p>
        {icon && (
          <span
            className={cn(
              "grid h-8 w-8 shrink-0 place-items-center rounded-control border border-line bg-raised",
              tone === "profit" && "text-profit",
              tone === "loss" && "text-loss",
              tone === "gold" && "text-gold",
              tone === "neutral" && "text-muted",
            )}
          >
            {icon}
          </span>
        )}
      </div>
      <p className={cn("kpi relative mt-3 text-[27px] leading-none tabular-nums", toneText)}>
        {masked ? MASKED_BALANCE : value}
      </p>
      {sub && <p className="relative mt-2 text-xs text-muted">{sub}</p>}
    </motion.div>
  );
}
