"use client";

import { useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import type { DailyNoteConfig, DailyNoteRecord } from "@/lib/daily-note";
import { cn, uid } from "@/lib/utils";
import { CheckIcon, PencilIcon, PlusIcon, XIcon } from "./daily-note-icons";

interface RulesScreenProps {
  note: DailyNoteRecord;
  config: DailyNoteConfig;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
  onUpdateConfig: (next: DailyNoteConfig) => void;
}

const RING_SIZE = 56;
const RING_STROKE = 4.5;
const RING_R = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRC = 2 * Math.PI * RING_R;

export function RulesScreen({
  note,
  config,
  onChange,
  onUpdateConfig,
}: RulesScreenProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.94 };

  const [editing, setEditing] = useState(false);
  const [newLabel, setNewLabel] = useState("");

  const ruleChecks = note.ruleChecks ?? {};
  const total = config.rules.length;
  const kept = config.rules.filter((r) => ruleChecks[r.id] === true).length;
  const ratio = total > 0 ? kept / total : 0;
  const targetOffset = RING_CIRC * (1 - ratio);

  const setRuleState = (ruleId: string, desired: boolean) => {
    const next = { ...ruleChecks };
    if (next[ruleId] === desired) {
      delete next[ruleId];
    } else {
      next[ruleId] = desired;
    }
    onChange({ ruleChecks: next });
  };

  const addRule = () => {
    const label = newLabel.trim();
    if (!label) return;
    onUpdateConfig({
      ...config,
      rules: [...config.rules, { id: uid("dnr"), label }],
      updatedAt: Date.now(),
    });
    setNewLabel("");
  };

  const removeRule = (id: string) => {
    onUpdateConfig({
      ...config,
      rules: config.rules.filter((r) => r.id !== id),
      updatedAt: Date.now(),
    });
  };

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center gap-6"
      style={{ "--screen-accent": "var(--dn-violet)" } as CSSProperties}
    >
      {/* Top summary row: progress ring + kept/total + edit pencil */}
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="relative grid h-14 w-14 shrink-0 place-items-center">
            <svg
              width={RING_SIZE}
              height={RING_SIZE}
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
              className="-rotate-90"
              aria-hidden
            >
              <circle
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_R}
                fill="none"
                stroke="var(--line)"
                strokeWidth={RING_STROKE}
              />
              <motion.circle
                key={note.date}
                cx={RING_SIZE / 2}
                cy={RING_SIZE / 2}
                r={RING_R}
                fill="none"
                stroke="var(--dn-violet)"
                strokeWidth={RING_STROKE}
                strokeLinecap="round"
                strokeDasharray={RING_CIRC}
                initial={reduced ? { strokeDashoffset: targetOffset } : { strokeDashoffset: RING_CIRC }}
                animate={{ strokeDashoffset: targetOffset }}
                transition={{ duration: reduced ? 0.01 : 0.5, ease: [0.32, 0.72, 0, 1] }}
              />
            </svg>
            <span className="tabular absolute text-[15px] font-semibold text-ink">
              {total > 0 ? `${Math.round(ratio * 100)}%` : "–"}
            </span>
          </div>

          <div className="flex items-baseline gap-2">
            <span className="tabular text-[26px] font-semibold leading-none tracking-[-0.02em] text-ink">
              {kept} / {total}
            </span>
            <span className="text-[15px] font-medium text-muted">kept</span>
          </div>
        </div>

        <motion.button
          type="button"
          whileTap={tap}
          aria-pressed={editing}
          aria-label={editing ? "Done editing rules" : "Edit rules"}
          onClick={() => setEditing((v) => !v)}
          style={
            editing
              ? {
                  backgroundColor: "color-mix(in srgb, var(--dn-violet) 16%, transparent)",
                  borderColor: "color-mix(in srgb, var(--dn-violet) 45%, transparent)",
                  color: "var(--dn-violet)",
                }
              : undefined
          }
          className={cn(
            "inline-flex h-10 items-center gap-2 rounded-full border px-3.5 text-[15px] font-medium transition-colors",
            editing
              ? ""
              : "border-line bg-raised/60 text-muted hover:border-line-strong hover:text-ink",
          )}
        >
          <PencilIcon className="h-4 w-4" />
          {editing && <span>Done</span>}
        </motion.button>
      </div>

      {/* One 56px row per rule with two round buttons: check and cross */}
      <div className="divide-y divide-line-soft rounded-2xl border border-line bg-raised/50">
        {config.rules.map((rule) => {
          const val = ruleChecks[rule.id];
          const isKept = val === true;
          const isBroken = val === false;

          return (
            <div
              key={rule.id}
              className="flex min-h-[56px] items-center justify-between gap-4 px-5 py-2.5"
            >
              <span
                className={cn(
                  "min-w-0 flex-1 text-[17px] font-medium leading-snug transition-colors",
                  isBroken ? "text-muted" : "text-ink",
                )}
              >
                {rule.label}
              </span>

              {editing ? (
                <motion.button
                  type="button"
                  whileTap={tap}
                  aria-label={`Remove ${rule.label}`}
                  onClick={() => removeRule(rule.id)}
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line text-muted transition-colors hover:border-loss/40 hover:bg-loss/14 hover:text-loss"
                >
                  <XIcon className="h-4 w-4" />
                </motion.button>
              ) : (
                <div className="flex shrink-0 items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={tap}
                    aria-pressed={isKept}
                    aria-label={`Kept ${rule.label}`}
                    onClick={() => setRuleState(rule.id, true)}
                    className={cn(
                      "grid h-10 w-10 place-items-center rounded-full border transition-colors",
                      isKept
                        ? "border-profit/50 bg-profit/18 text-profit"
                        : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <CheckIcon className="h-5 w-5" />
                  </motion.button>

                  <motion.button
                    type="button"
                    whileTap={tap}
                    aria-pressed={isBroken}
                    aria-label={`Broke ${rule.label}`}
                    onClick={() => setRuleState(rule.id, false)}
                    className={cn(
                      "grid h-10 w-10 place-items-center rounded-full border transition-colors",
                      isBroken
                        ? "border-loss/50 bg-loss/18 text-loss"
                        : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    <XIcon className="h-5 w-5" />
                  </motion.button>
                </div>
              )}
            </div>
          );
        })}

        {editing && (
          <div className="flex min-h-[56px] items-center gap-2.5 px-5 py-2.5">
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addRule();
              }}
              placeholder="New rule..."
              className="h-10 flex-1 bg-transparent text-[17px] text-ink placeholder:text-muted/70 focus:outline-none"
            />
            <motion.button
              type="button"
              whileTap={tap}
              onClick={addRule}
              className="inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong bg-raised px-4 text-[15px] font-medium text-ink transition-colors hover:bg-well-hover"
            >
              <PlusIcon className="h-4 w-4" />
              <span>Add</span>
            </motion.button>
          </div>
        )}
      </div>
    </div>
  );
}
