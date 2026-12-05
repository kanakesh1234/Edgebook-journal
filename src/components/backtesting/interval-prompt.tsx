"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { parseIntervalInput } from "@/lib/backtesting/layouts";
import type { Timeframe } from "@/lib/backtesting/types";

interface Props {
  initialValue: string;
  onConfirm: (tf: Timeframe) => void;
  onClose: () => void;
}

const QUICK_HINTS: Array<{ key: string; tf: Timeframe }> = [
  { key: "1", tf: "1m" },
  { key: "5", tf: "5m" },
  { key: "15m", tf: "15m" },
  { key: "1h", tf: "1h" },
  { key: "4h", tf: "4h" },
  { key: "1d", tf: "1D" },
];

export default function IntervalPrompt({ initialValue, onConfirm, onClose }: Props) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setValue(initialValue);
  }, [initialValue]);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    el.setSelectionRange(len, len);
  }, []);

  const parsed = useMemo(() => parseIntervalInput(value), [value]);

  const submit = () => {
    if (!parsed) return;
    onConfirm(parsed);
  };

  return (
    <div
      className="ej-tf-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Change interval"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ej-tf-prompt">
        <div className="ej-tf-row">
          <input
            ref={inputRef}
            className="ej-tf-input ej-num"
            value={value}
            placeholder="1, 15m, 1h, 1d…"
            aria-label="Interval"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === "Enter") {
                e.preventDefault();
                submit();
              } else if (e.key === "Escape") {
                e.preventDefault();
                onClose();
              }
            }}
          />
          <button
            type="button"
            disabled={!parsed}
            className="ej-tf-badge ej-num"
            onClick={submit}
          >
            {parsed ?? "—"}
          </button>
        </div>
        <div className="ej-tf-hints">
          {QUICK_HINTS.map((h) => (
            <button
              key={h.tf}
              type="button"
              className={`ej-tf-hint ej-num${parsed === h.tf ? " is-match" : ""}`}
              onClick={() => onConfirm(h.tf)}
            >
              {h.key}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
