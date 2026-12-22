"use client";

import type { CSSProperties } from "react";
import type { DailyNoteRecord } from "@/lib/daily-note";
import { addDays, formatDateMedium } from "@/lib/format";

interface NextScreenProps {
  note: DailyNoteRecord;
  onChange: (patch: Partial<DailyNoteRecord>) => void;
}

const MAX_LEN = 100;

export function NextScreen({ note, onChange }: NextScreenProps) {
  const ifVal = note.tomorrowIf ?? "";
  const thenVal = note.tomorrowThen ?? "";
  const ifTrim = ifVal.trim();
  const thenTrim = thenVal.trim();

  const tomorrowDate = addDays(note.date, 1);

  const previewText =
    ifTrim && thenTrim
      ? `If ${ifTrim}, then ${thenTrim}`
      : ifTrim
        ? `If ${ifTrim}, then …`
        : thenTrim
          ? `If …, then ${thenTrim}`
          : "–";

  return (
    <div
      className="mx-auto flex min-h-full w-full max-w-[660px] flex-col justify-center gap-6"
      style={{ "--screen-accent": "var(--dn-teal)" } as CSSProperties}
    >
      {/* Two large fields: If, then (100 chars each) */}
      <div className="space-y-4">
        <label className="block rounded-2xl border border-line bg-raised/60 px-5 py-4 transition-colors focus-within:border-[var(--dn-teal)]">
          <div className="flex items-center justify-between text-[15px]">
            <span className="font-medium" style={{ color: "var(--dn-teal)" }}>
              If
            </span>
            <span className="tabular text-muted">
              {ifVal.length} / {MAX_LEN}
            </span>
          </div>
          <input
            type="text"
            maxLength={MAX_LEN}
            value={ifVal}
            onChange={(e) => onChange({ tomorrowIf: e.target.value.slice(0, MAX_LEN) })}
            placeholder="price sweeps London low before 9:45"
            aria-label="Tomorrow if trigger"
            className="mt-2 h-10 w-full bg-transparent text-[17px] font-medium text-ink placeholder:text-muted/55 focus:outline-none"
          />
        </label>

        <label className="block rounded-2xl border border-line bg-raised/60 px-5 py-4 transition-colors focus-within:border-[var(--dn-teal)]">
          <div className="flex items-center justify-between text-[15px]">
            <span className="font-medium" style={{ color: "var(--dn-teal)" }}>
              then
            </span>
            <span className="tabular text-muted">
              {thenVal.length} / {MAX_LEN}
            </span>
          </div>
          <input
            type="text"
            maxLength={MAX_LEN}
            value={thenVal}
            onChange={(e) => onChange({ tomorrowThen: e.target.value.slice(0, MAX_LEN) })}
            placeholder="wait for 1m SMT before entry"
            aria-label="Tomorrow then action"
            className="mt-2 h-10 w-full bg-transparent text-[17px] font-medium text-ink placeholder:text-muted/55 focus:outline-none"
          />
        </label>
      </div>

      {/* Preview card showing how it will appear tomorrow */}
      <div
        className="rounded-2xl border border-line bg-well/50 px-5 py-4"
        style={{
          borderLeftWidth: "3px",
          borderLeftColor: "var(--dn-teal)",
        }}
      >
        <div className="flex items-center justify-between gap-3 text-[15px]">
          <span className="font-medium text-muted">Shown tomorrow</span>
          <span className="tabular text-muted">{formatDateMedium(tomorrowDate)}</span>
        </div>
        <p className="mt-1.5 text-[17px] font-medium leading-snug text-ink">
          {previewText}
        </p>
      </div>
    </div>
  );
}
