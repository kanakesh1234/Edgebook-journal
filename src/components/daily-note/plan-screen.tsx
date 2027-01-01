"use client";

import { useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type {
  DailyNoteRecord,
  DailyNoteVerdict,
  ResolvedDayPlan,
} from "@/lib/daily-note";
import { nyHhmm } from "@/lib/format";
import { cn, uid } from "@/lib/utils";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  LiquidityIcon,
  LockIcon,
  MapIcon,
  MinusIcon,
  PdArrayIcon,
  PlusIcon,
  SmtIcon,
} from "./daily-note-icons";

interface PlanScreenProps {
  note: DailyNoteRecord;
  resolvedPlan: ResolvedDayPlan;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
  onCloseSheet: () => void;
}

const VERDICTS: { value: DailyNoteVerdict; label: string }[] = [
  { value: "right", label: "Right" },
  { value: "partly", label: "Partly" },
  { value: "wrong", label: "Wrong" },
];

function biasDirection(bias: string | null | undefined): "up" | "down" | "neutral" {
  if (!bias) return "neutral";
  const lower = bias.toLowerCase();
  if (lower.includes("bull") || lower.includes("long") || lower.includes("up")) return "up";
  if (lower.includes("bear") || lower.includes("short") || lower.includes("down")) return "down";
  return "neutral";
}

export function PlanScreen({
  note,
  resolvedPlan,
  onChange,
  onCloseSheet,
}: PlanScreenProps) {
  const router = useRouter();
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const [changesOpen, setChangesOpen] = useState(false);
  const [changeText, setChangeText] = useState("");

  const locked = resolvedPlan.locked;
  const planChanges = note.planChanges ?? [];
  const totalChanges = planChanges.length + (resolvedPlan.liveDiff ? 1 : 0);

  const commitPlanChange = () => {
    const text = changeText.trim();
    if (!text) return;
    onChange({
      planChanges: [...planChanges, { id: uid("dnc"), note: text, at: Date.now() }],
    });
    setChangeText("");
  };

  if (!locked) {
    return (
      <div
        className="flex min-h-full flex-col items-center justify-center gap-5 py-8 text-center"
        style={{ "--screen-accent": "var(--dn-blue)" } as CSSProperties}
      >
        <span
          className="grid h-16 w-16 place-items-center rounded-full border border-line"
          style={{
            backgroundColor: "color-mix(in srgb, var(--dn-blue) 12%, transparent)",
            color: "var(--dn-blue)",
          }}
        >
          <MapIcon className="h-8 w-8" />
        </span>
        <p className="text-[17px] font-medium text-muted">No plan saved for this day</p>
        <motion.button
          type="button"
          whileTap={tap}
          onClick={() => {
            onCloseSheet();
            router.push("/plan");
          }}
          className="inline-flex h-12 items-center gap-2 rounded-full border border-line-strong bg-raised px-6 text-[17px] font-medium text-ink transition-colors hover:bg-well-hover"
        >
          <PlusIcon className="h-5 w-5" />
          <span>Add plan</span>
        </motion.button>
      </div>
    );
  }

  const dir = biasDirection(locked.bias);
  const BiasIcon = dir === "up" ? ArrowUpIcon : dir === "down" ? ArrowDownIcon : MinusIcon;
  const biasColor =
    dir === "up" ? "var(--profit)" : dir === "down" ? "var(--loss)" : "var(--dn-blue)";

  const rows = [
    {
      label: "Bias",
      value: locked.bias,
      Icon: BiasIcon,
      iconColor: biasColor,
    },
    {
      label: "SMT",
      value: locked.smt,
      Icon: SmtIcon,
      iconColor: "var(--dn-blue)",
    },
    {
      label: "Liquidity",
      value: locked.liquidity,
      Icon: LiquidityIcon,
      iconColor: "var(--dn-blue)",
    },
    {
      label: "PD array",
      value: locked.pdArray,
      Icon: PdArrayIcon,
      iconColor: "var(--dn-blue)",
    },
  ];

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center gap-5"
      style={{ "--screen-accent": "var(--dn-blue)" } as CSSProperties}
    >
      {/* Lock time row */}
      <div className="flex items-center justify-end">
        <span className="tabular inline-flex items-center gap-1.5 text-[15px] text-muted">
          <LockIcon className="h-4 w-4" />
          <span>Locked {nyHhmm(locked.lockedAt)}</span>
        </span>
      </div>

      {/* Four large rows with icons */}
      <div className="divide-y divide-line-soft rounded-2xl border border-line bg-raised/50">
        {rows.map(({ label, value, Icon, iconColor }) => (
          <div
            key={label}
            className="flex min-h-[56px] items-center justify-between gap-4 px-5 py-3"
          >
            <div className="flex shrink-0 items-center gap-3">
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                style={{
                  backgroundColor: `color-mix(in srgb, ${iconColor} 14%, transparent)`,
                  color: iconColor,
                }}
              >
                <Icon className="h-5 w-5" />
              </span>
              <span className="text-[15px] font-medium text-muted">{label}</span>
            </div>
            <span className="truncate text-right text-[17px] font-semibold text-ink">
              {value || "–"}
            </span>
          </div>
        ))}
      </div>

      {/* One verdict rail: Right, Partly, Wrong */}
      <div
        className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-well/60 p-1.5"
        role="radiogroup"
        aria-label="Plan verdict"
      >
        {VERDICTS.map((v) => {
          const active = note.planVerdict === v.value;
          const activeStyle: CSSProperties | undefined = active
            ? v.value === "right"
              ? {
                  backgroundColor: "color-mix(in srgb, var(--profit) 16%, transparent)",
                  borderColor: "color-mix(in srgb, var(--profit) 42%, transparent)",
                  color: "var(--profit)",
                }
              : v.value === "wrong"
                ? {
                    backgroundColor: "color-mix(in srgb, var(--loss) 16%, transparent)",
                    borderColor: "color-mix(in srgb, var(--loss) 42%, transparent)",
                    color: "var(--loss)",
                  }
                : {
                    backgroundColor: "color-mix(in srgb, var(--dn-blue) 16%, transparent)",
                    borderColor: "color-mix(in srgb, var(--dn-blue) 45%, transparent)",
                    color: "var(--ink)",
                  }
            : undefined;

          return (
            <motion.button
              key={v.value}
              type="button"
              role="radio"
              aria-checked={active}
              whileTap={tap}
              onClick={() => onChange({ planVerdict: active ? null : v.value })}
              style={activeStyle}
              className={cn(
                "h-12 rounded-xl border text-[17px] font-medium transition-colors",
                active
                  ? ""
                  : "border-transparent bg-transparent text-muted hover:text-ink",
              )}
            >
              {v.label}
            </motion.button>
          );
        })}
      </div>

      {/* Collapsed "Changes (N)" row */}
      <div className="rounded-2xl border border-line bg-raised/40">
        <button
          type="button"
          aria-expanded={changesOpen}
          onClick={() => setChangesOpen((o) => !o)}
          className="flex h-12 w-full items-center justify-between px-5 text-[15px] font-medium text-muted transition-colors hover:text-ink"
        >
          <span className="tabular">Changes ({totalChanges})</span>
          <ChevronDownIcon
            className={cn(
              "h-4 w-4 transition-transform duration-200",
              changesOpen && "rotate-180",
            )}
          />
        </button>

        <AnimatePresence initial={false}>
          {changesOpen && (
            <motion.div
              initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              animate={reduced ? { opacity: 1 } : { opacity: 1, height: "auto" }}
              exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
              transition={{ duration: reduced ? 0.01 : 0.2, ease: [0.32, 0.72, 0, 1] }}
              className="overflow-hidden border-t border-line-soft"
            >
              <div className="space-y-3 px-5 py-4">
                {resolvedPlan.liveDiff && (
                  <div className="flex items-center justify-between gap-3 text-[15px] text-muted">
                    <span className="truncate">
                      Updated: {resolvedPlan.liveDiff.bias || "–"}
                      {resolvedPlan.liveDiff.liquidity
                        ? ` · ${resolvedPlan.liveDiff.liquidity}`
                        : ""}
                    </span>
                    <span className="tabular shrink-0">{nyHhmm(resolvedPlan.liveDiff.updatedAt)}</span>
                  </div>
                )}

                {planChanges.map((ch) => (
                  <div
                    key={ch.id}
                    className="flex items-center justify-between gap-3 text-[15px] text-ink"
                  >
                    <span className="truncate">{ch.note}</span>
                    <span className="tabular shrink-0 text-muted">{nyHhmm(ch.at)}</span>
                  </div>
                ))}

                <div className="flex items-center gap-2.5 pt-1">
                  <input
                    type="text"
                    value={changeText}
                    onChange={(e) => setChangeText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") commitPlanChange();
                    }}
                    placeholder="Log a plan change..."
                    className="h-11 flex-1 rounded-xl border border-line bg-surface px-3.5 text-[15px] text-ink placeholder:text-muted/70 focus:border-line-strong focus:outline-none"
                  />
                  <motion.button
                    type="button"
                    whileTap={tap}
                    onClick={commitPlanChange}
                    className="h-11 rounded-xl border border-line-strong bg-raised px-4 text-[15px] font-medium text-ink transition-colors hover:bg-well-hover"
                  >
                    Add
                  </motion.button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
