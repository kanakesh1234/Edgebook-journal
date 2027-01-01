"use client";

import { motion, useReducedMotion } from "motion/react";
import {
  DEFAULT_EMOTION_LABELS,
  READINESS_LABELS,
  type DailyNoteFocus,
  type DailyNoteRecord,
  type DailyNoteSleep,
  type ResolvedDayPlan,
} from "@/lib/daily-note";
import { formatDateMedium, nyHhmm } from "@/lib/format";
import { cn } from "@/lib/utils";

interface BeforeStageProps {
  note: DailyNoteRecord;
  resolvedPlan: ResolvedDayPlan;
  carryOver: { fromDate: string; ifText: string; thenText: string } | null;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
}

const SLEEP_OPTIONS: { value: DailyNoteSleep; label: string }[] = [
  { value: "good", label: "Good" },
  { value: "ok", label: "Ok" },
  { value: "low", label: "Low" },
];

const FOCUS_OPTIONS: { value: DailyNoteFocus; label: string }[] = [
  { value: "sharp", label: "Sharp" },
  { value: "ok", label: "Ok" },
  { value: "scattered", label: "Scattered" },
];

const LEVELS: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];

export function BeforeStage({ note, resolvedPlan, carryOver, onChange }: BeforeStageProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const locked = resolvedPlan.locked;
  const mindBefore = note.mindBefore ?? null;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 md:gap-8">
      {/* LEFT: Carry-over + Ready */}
      <div className="space-y-6">
        {carryOver && (
          <section className="border-l-2 border-gold pl-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-gold">Carry-over</span>
              <span className="num text-[11px] text-muted">{formatDateMedium(carryOver.fromDate)}</span>
            </div>
            <p className="mt-1 text-[13px] font-medium text-ink">
              {carryOver.ifText && carryOver.thenText
                ? `If ${carryOver.ifText}, then ${carryOver.thenText}`
                : carryOver.ifText || carryOver.thenText}
            </p>
          </section>
        )}

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-ink">Ready</h3>
            <span className="num text-[13px] text-muted">
              {note.readiness ? `${note.readiness}/5 · ${READINESS_LABELS[note.readiness]}` : "–"}
            </span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] text-muted">
              <span>Calm</span>
              <span>Charged</span>
            </div>
            <div className="grid grid-cols-5 gap-2" role="radiogroup" aria-label="Readiness level">
              {LEVELS.map((lvl) => {
                const active = note.readiness === lvl;
                return (
                  <motion.button
                    key={lvl}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    whileTap={tap}
                    onClick={() => onChange({ readiness: active ? null : lvl })}
                    className={cn(
                      "num flex h-9 items-center justify-center rounded-lg border text-[13px] font-medium transition-colors",
                      active
                        ? "border-gold/50 bg-gold-strong text-on-gold"
                        : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                    )}
                  >
                    {lvl}
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 border-t border-line-soft pt-4 sm:grid-cols-2">
            <div className="space-y-2">
              <span className="block text-[11px] font-medium text-muted">Sleep</span>
              <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Sleep quality">
                {SLEEP_OPTIONS.map((opt) => {
                  const active = note.sleep === opt.value;
                  return (
                    <motion.button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      whileTap={tap}
                      onClick={() => onChange({ sleep: active ? null : opt.value })}
                      className={cn(
                        "h-8 rounded-lg border text-[11px] font-medium transition-colors",
                        active
                          ? "border-gold/45 bg-gold/[0.14] text-ink"
                          : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {opt.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-[11px] font-medium text-muted">Focus</span>
              <div className="grid grid-cols-3 gap-1" role="radiogroup" aria-label="Focus level">
                {FOCUS_OPTIONS.map((opt) => {
                  const active = note.focus === opt.value;
                  return (
                    <motion.button
                      key={opt.value}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      whileTap={tap}
                      onClick={() => onChange({ focus: active ? null : opt.value })}
                      className={cn(
                        "h-8 rounded-lg border text-[11px] font-medium transition-colors",
                        active
                          ? "border-gold/45 bg-gold/[0.14] text-ink"
                          : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {opt.label}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* RIGHT: Mind + Locked Plan */}
      <div className="space-y-6 md:border-l md:border-line-soft md:pl-8">
        <section className="space-y-2 pb-4 border-b border-line-soft">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-semibold text-ink">Mind</h3>
            <span className="num text-[13px] text-muted">
              {mindBefore ? `${mindBefore.emotion} · ${mindBefore.intensity}/5` : "–"}
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {DEFAULT_EMOTION_LABELS.map((emotion) => {
              const active = mindBefore?.emotion === emotion;
              return (
                <motion.button
                  key={emotion}
                  type="button"
                  aria-pressed={active}
                  whileTap={tap}
                  onClick={() =>
                    onChange({
                      mindBefore: active
                        ? null
                        : { emotion, intensity: mindBefore?.intensity ?? 2 },
                    })
                  }
                  className={cn(
                    "h-7 rounded-full border px-2.5 text-[11px] font-medium transition-colors",
                    active
                      ? "border-gold/45 bg-gold/[0.14] text-ink"
                      : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {emotion}
                </motion.button>
              );
            })}
          </div>

          {mindBefore && (
            <div className="flex items-center justify-between gap-4 pt-2">
              <span className="text-[11px] font-medium text-muted">Intensity</span>
              <div className="flex items-center gap-1" role="radiogroup" aria-label="Before emotion intensity">
                {LEVELS.map((lvl) => {
                  const active = mindBefore.intensity === lvl;
                  return (
                    <motion.button
                      key={lvl}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      whileTap={tap}
                      onClick={() => onChange({ mindBefore: { ...mindBefore, intensity: lvl } })}
                      className={cn(
                        "num grid h-7 w-7 place-items-center rounded-md border text-[11px] font-medium transition-colors",
                        active
                          ? "border-gold/50 bg-gold-strong text-on-gold"
                          : "border-line bg-transparent text-muted hover:border-line-strong hover:text-ink",
                      )}
                    >
                      {lvl}
                    </motion.button>
                  );
                })}
              </div>
            </div>
          )}
        </section>

        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2 pb-1">
            <h3 className="text-[15px] font-semibold text-ink">Plan</h3>
            {locked ? (
              <span className="num inline-flex items-center gap-1 text-[11px] text-muted">
                <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2">
                  <rect x="4" y="11" width="16" height="10" rx="2" />
                  <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                </svg>
                {nyHhmm(locked.lockedAt)} NY
              </span>
            ) : (
              <span className="text-[11px] text-muted">No plan</span>
            )}
          </div>

          <div className="divide-y divide-line-soft border-y border-line-soft">
            {[
              { label: "Plan bias", value: locked?.bias },
              { label: "SMT", value: locked?.smt },
              { label: "Liquidity", value: locked?.liquidity },
              { label: "PD array", value: locked?.pdArray },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-4 py-2 text-[13px]">
                <span className="shrink-0 text-muted">{row.label}</span>
                <span className="truncate text-right font-medium text-ink">{row.value || "–"}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
