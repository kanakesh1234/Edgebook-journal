"use client";

import { useState, type CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  DEFAULT_EMOTION_LABELS,
  type DailyNoteEmotionEntry,
  type DailyNoteRecord,
} from "@/lib/daily-note";
import { cn } from "@/lib/utils";
import {
  BoltIcon,
  CalmHorizonIcon,
  ClockIcon,
  FlameIcon,
  HeartIcon,
  MoonIcon,
  SparkIcon,
  TargetIcon,
  WaveIcon,
} from "./daily-note-icons";

interface MindScreenProps {
  note: DailyNoteRecord;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
}

const EMOTION_ICONS: Record<string, typeof HeartIcon> = {
  Calm: CalmHorizonIcon,
  Focused: TargetIcon,
  Confident: SparkIcon,
  Anxious: WaveIcon,
  FOMO: FlameIcon,
  Impatient: ClockIcon,
  Frustrated: BoltIcon,
  Tired: MoonIcon,
};

const LEVELS: Array<1 | 2 | 3 | 4 | 5> = [1, 2, 3, 4, 5];

export function MindScreen({ note, onChange }: MindScreenProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const [tab, setTab] = useState<"before" | "after">("after");

  const activeEntry: DailyNoteEmotionEntry | null =
    tab === "before" ? note.mindBefore ?? null : note.mindAfter ?? null;

  const setActiveEntry = (next: DailyNoteEmotionEntry | null) => {
    if (tab === "before") onChange({ mindBefore: next });
    else onChange({ mindAfter: next });
  };

  const softPinkStyle: CSSProperties = {
    backgroundColor: "color-mix(in srgb, var(--dn-pink) 14%, transparent)",
    borderColor: "color-mix(in srgb, var(--dn-pink) 45%, transparent)",
  };

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center gap-6"
      style={{ "--screen-accent": "var(--dn-pink)" } as CSSProperties}
    >
      {/* Before | After rail */}
      <div className="flex justify-center">
        <div
          role="tablist"
          aria-label="Before or after trading"
          className="inline-grid grid-cols-2 rounded-full border border-line bg-well/70 p-1"
        >
          {(["before", "after"] as const).map((t) => {
            const active = tab === t;
            const entry = t === "before" ? note.mindBefore : note.mindAfter;
            return (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t)}
                className={cn(
                  "relative inline-flex h-10 min-w-[128px] items-center justify-center gap-2 rounded-full px-5 text-[15px] font-medium capitalize transition-colors",
                  active ? "text-ink" : "text-muted hover:text-ink",
                )}
              >
                {active && (
                  <motion.span
                    layoutId="dn-mind-tab-pill"
                    transition={
                      reduced
                        ? { duration: 0 }
                        : { type: "spring", stiffness: 500, damping: 36 }
                    }
                    className="absolute inset-0 rounded-full border border-line-strong bg-raised shadow-sm"
                  />
                )}
                <span className="relative z-10">{t}</span>
                {entry && (
                  <span
                    className="relative z-10 h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: "var(--dn-pink)" }}
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Eight large icon tiles in a 4x2 grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {DEFAULT_EMOTION_LABELS.map((emotion) => {
          const active = activeEntry?.emotion === emotion;
          const Icon = EMOTION_ICONS[emotion] ?? HeartIcon;

          return (
            <motion.button
              key={emotion}
              type="button"
              aria-pressed={active}
              whileTap={tap}
              onClick={() =>
                setActiveEntry(
                  active ? null : { emotion, intensity: activeEntry?.intensity ?? 2 },
                )
              }
              style={active ? softPinkStyle : undefined}
              className={cn(
                "flex min-h-[88px] flex-col items-center justify-center gap-2 rounded-2xl border px-3 py-3.5 transition-colors",
                active
                  ? "text-ink"
                  : "border-line bg-raised/50 text-muted hover:border-line-strong hover:text-ink",
              )}
            >
              <Icon
                className="h-6 w-6 shrink-0"
                style={active ? { color: "var(--dn-pink)" } : undefined}
              />
              <span className="text-[17px] font-medium leading-tight">{emotion}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Intensity rail, 1-5 */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between text-[15px] font-medium text-muted">
          <span>Intensity</span>
          <span className="tabular">
            {activeEntry ? `${activeEntry.intensity} / 5` : "–"}
          </span>
        </div>

        <div
          className="grid grid-cols-5 gap-2 rounded-2xl border border-line bg-well/60 p-1.5"
          role="radiogroup"
          aria-label={`${tab} emotion intensity`}
        >
          {LEVELS.map((lvl) => {
            const active = activeEntry?.intensity === lvl;
            const disabled = !activeEntry;
            return (
              <motion.button
                key={lvl}
                type="button"
                role="radio"
                disabled={disabled}
                aria-checked={active}
                whileTap={disabled ? undefined : tap}
                onClick={() => {
                  if (!activeEntry) return;
                  setActiveEntry({ ...activeEntry, intensity: lvl });
                }}
                style={active ? softPinkStyle : undefined}
                className={cn(
                  "tabular h-12 rounded-xl border text-[17px] font-semibold transition-colors",
                  disabled
                    ? "cursor-not-allowed border-transparent text-muted/40"
                    : active
                      ? "text-ink"
                      : "border-transparent bg-transparent text-muted hover:text-ink",
                )}
              >
                {lvl}
              </motion.button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
