"use client";

import type { CSSProperties } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  READINESS_LABELS,
  type DailyNoteFocus,
  type DailyNoteRecord,
  type DailyNoteSleep,
} from "@/lib/daily-note";
import { formatDateMedium } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  FaceAlertIcon,
  FaceCalmIcon,
  FaceChargedIcon,
  FaceSteadyIcon,
  FaceTenseIcon,
} from "./daily-note-icons";

interface ReadyScreenProps {
  note: DailyNoteRecord;
  carryOver: { fromDate: string; ifText: string; thenText: string } | null;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
}

const FACE_LEVELS: Array<{
  level: 1 | 2 | 3 | 4 | 5;
  label: string;
  Icon: typeof FaceCalmIcon;
}> = [
  { level: 1, label: READINESS_LABELS[1], Icon: FaceCalmIcon },
  { level: 2, label: READINESS_LABELS[2], Icon: FaceSteadyIcon },
  { level: 3, label: READINESS_LABELS[3], Icon: FaceAlertIcon },
  { level: 4, label: READINESS_LABELS[4], Icon: FaceTenseIcon },
  { level: 5, label: READINESS_LABELS[5], Icon: FaceChargedIcon },
];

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

export function ReadyScreen({ note, carryOver, onChange }: ReadyScreenProps) {
  const reduced = useReducedMotion();
  const tap = reduced ? undefined : { scale: 0.97 };

  const softFillStyle: CSSProperties = {
    backgroundColor: "color-mix(in srgb, var(--dn-amber) 14%, transparent)",
    borderColor: "color-mix(in srgb, var(--dn-amber) 45%, transparent)",
  };

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[680px] flex-col justify-center gap-7"
      style={{ "--screen-accent": "var(--dn-amber)" } as CSSProperties}
    >
      {/* Carry-over rule from previous trading day */}
      {carryOver && (
        <div
          className="rounded-2xl border border-line bg-raised/70 px-5 py-3.5"
          style={{
            borderLeftWidth: "3px",
            borderLeftColor: "var(--dn-amber)",
          }}
        >
          <div className="flex items-center justify-between gap-3 text-[15px]">
            <span className="font-medium" style={{ color: "var(--dn-amber)" }}>
              From {formatDateMedium(carryOver.fromDate)}
            </span>
          </div>
          <p className="mt-1 text-[17px] font-medium leading-snug text-ink">
            {carryOver.ifText && carryOver.thenText
              ? `If ${carryOver.ifText}, then ${carryOver.thenText}`
              : carryOver.ifText || carryOver.thenText}
          </p>
        </div>
      )}

      {/* Calm to charged: 1-5 rail with five face icons */}
      <section className="space-y-3">
        <div className="flex items-center justify-between text-[15px] font-medium text-muted">
          <span>Calm</span>
          <span>Charged</span>
        </div>

        <div
          className="grid grid-cols-5 gap-1.5 sm:gap-3"
          role="radiogroup"
          aria-label="Readiness level from calm to charged"
        >
          {FACE_LEVELS.map(({ level, label, Icon }) => {
            const active = note.readiness === level;
            return (
              <motion.button
                key={level}
                type="button"
                role="radio"
                aria-checked={active}
                whileTap={tap}
                onClick={() => onChange({ readiness: active ? null : level })}
                style={active ? softFillStyle : undefined}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center gap-1.5 rounded-2xl border px-1 py-3 transition-colors sm:gap-2 sm:px-2 sm:py-4",
                  active
                    ? "text-ink"
                    : "border-line bg-raised/50 text-muted hover:border-line-strong hover:text-ink",
                )}
              >
                <Icon
                  className="h-6 w-6 shrink-0 sm:h-7 sm:w-7"
                  style={active ? { color: "var(--dn-amber)" } : undefined}
                />
                <span className="max-w-full truncate text-[15px] font-medium leading-tight">
                  {label}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* Sleep and Focus: one 3-option rail each */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6">
        <section className="space-y-2.5">
          <span className="block text-[15px] font-medium text-muted">Sleep</span>
          <div
            className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-well/60 p-1.5"
            role="radiogroup"
            aria-label="Sleep quality"
          >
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
                  style={active ? softFillStyle : undefined}
                  className={cn(
                    "h-12 rounded-xl border text-[17px] font-medium transition-colors",
                    active
                      ? "text-ink"
                      : "border-transparent bg-transparent text-muted hover:text-ink",
                  )}
                >
                  {opt.label}
                </motion.button>
              );
            })}
          </div>
        </section>

        <section className="space-y-2.5">
          <span className="block text-[15px] font-medium text-muted">Focus</span>
          <div
            className="grid grid-cols-3 gap-2 rounded-2xl border border-line bg-well/60 p-1.5"
            role="radiogroup"
            aria-label="Focus level"
          >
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
                  style={active ? softFillStyle : undefined}
                  className={cn(
                    "h-12 rounded-xl border text-[17px] font-medium transition-colors",
                    active
                      ? "text-ink"
                      : "border-transparent bg-transparent text-muted hover:text-ink",
                  )}
                >
                  {opt.label}
                </motion.button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
