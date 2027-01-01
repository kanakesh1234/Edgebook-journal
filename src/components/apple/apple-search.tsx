"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { AnalyticsFilter } from "@/lib/stats";
import type { ProgressTabId } from "@/components/progress/insight-banner";
import { STANDARD_SESSIONS, WINDOW_OPTIONS } from "@/components/progress/filter-bar";
import { haptic } from "@/lib/haptics";
import { useDebouncedValue } from "@/lib/use-debounced-value";
import { cn } from "@/lib/utils";

type Result = {
  key: string;
  group: "Sections" | "Instruments" | "Sessions" | "Side" | "Period";
  label: string;
  hint?: string;
  run: () => void;
};

const GROUP_ORDER: Result["group"][] = ["Sections", "Instruments", "Side", "Period", "Sessions"];

export interface AppleSearchProps {
  tabs: { id: ProgressTabId; label: string }[];
  instruments: string[];
  filter: AnalyticsFilter;
  onTab: (id: ProgressTabId) => void;
  onFilter: (next: AnalyticsFilter) => void;
  placeholder?: string;
}

export function AppleSearch({
  tabs,
  instruments,
  filter,
  onTab,
  onFilter,
  placeholder = "Search analytics",
}: AppleSearchProps) {
  const reduce = useReducedMotion();
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const debouncedQuery = useDebouncedValue(query, 120);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  const close = useCallback(() => {
    setOpen(false);
    setCursor(0);
  }, []);

  const finish = useCallback(() => {
    setQuery("");
    close();
    inputRef.current?.blur();
  }, [close]);

  /* Everything that can be searched */
  const all = useMemo<Result[]>(() => {
    const out: Result[] = [];
    for (const t of tabs) {
      out.push({
        key: `tab:${t.id}`,
        group: "Sections",
        label: t.label,
        run: () => onTab(t.id),
      });
    }
    for (const s of instruments) {
      out.push({
        key: `sym:${s}`,
        group: "Instruments",
        label: s,
        hint: filter.symbol === s ? "Active" : "Filter",
        run: () => onFilter({ ...filter, symbol: s }),
      });
    }
    out.push(
      {
        key: "side:long",
        group: "Side",
        label: "Long trades",
        hint: filter.side === "long" ? "Active" : "Filter",
        run: () => onFilter({ ...filter, side: "long" }),
      },
      {
        key: "side:short",
        group: "Side",
        label: "Short trades",
        hint: filter.side === "short" ? "Active" : "Filter",
        run: () => onFilter({ ...filter, side: "short" }),
      },
    );
    for (const w of WINDOW_OPTIONS) {
      out.push({
        key: `win:${w.id}`,
        group: "Period",
        label: w.id === "all" ? "All time" : w.id === "7d" ? "Last 1 week (1W)" : "Last 1 month (1M)",
        hint: filter.window === w.id ? "Active" : undefined,
        run: () => onFilter({ ...filter, window: w.id }),
      });
    }
    for (const s of STANDARD_SESSIONS) {
      out.push({
        key: `ses:${s}`,
        group: "Sessions",
        label: s,
        hint: filter.session === s ? "Active" : "Filter",
        run: () => onFilter({ ...filter, session: s }),
      });
    }
    return out;
  }, [tabs, instruments, filter, onTab, onFilter]);

  const results = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    const pool = q
      ? all.filter((r) => r.label.toLowerCase().includes(q) || r.group.toLowerCase().includes(q))
      : all.filter((r) => r.group === "Sections" || r.group === "Instruments");
    return [...pool]
      .sort((a, b) => GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group))
      .slice(0, 9);
  }, [all, debouncedQuery]);

  useEffect(() => setCursor(0), [debouncedQuery]);

  /* ⌘K / Ctrl+K or "/" focuses the box from anywhere */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const el = e.target as HTMLElement | null;
      const typing =
        !!el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) {
        e.preventDefault();
        inputRef.current?.focus();
        setOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* click-away */
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) close();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open, close]);

  const choose = (r: Result | undefined) => {
    if (!r) return;
    haptic.selection();
    r.run();
    finish();
  };

  let lastGroup: string | null = null;

  return (
    <div ref={wrapRef} className="relative w-full sm:w-auto">
      <div
        className="ap-search"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listId}
      >
        <svg
          viewBox="0 0 24 24"
          className="sf-icon sf-icon-sm shrink-0 text-faint"
          aria-hidden
        >
          <circle cx="11" cy="11" r="6.5" />
          <path d="m20 20-3.6-3.6" />
        </svg>
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          value={query}
          placeholder={placeholder}
          aria-label="Search analytics"
          aria-autocomplete="list"
          aria-activedescendant={open && results[cursor] ? `${listId}-${cursor}` : undefined}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setOpen(true);
              setCursor((c) => (results.length ? (c + 1) % results.length : 0));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setCursor((c) => (results.length ? (c - 1 + results.length) % results.length : 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              choose(results[cursor]);
            } else if (e.key === "Escape") {
              if (query) setQuery("");
              else finish();
            }
          }}
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-ink/[0.09] text-muted hover:text-ink"
          >
            <svg viewBox="0 0 24 24" className="sf-icon sf-icon-sm" style={{ width: 12, height: 12, strokeWidth: 2.5 }}>
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        ) : (
          <span className="ap-kbd" aria-hidden>
            ⌘K
          </span>
        )}
      </div>

      <AnimatePresence>
        {open && results.length > 0 && (
          <motion.div
            id={listId}
            role="listbox"
            aria-label="Search results"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.97 }}
            animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 520, damping: 38, mass: 0.8 }}
            style={{ transformOrigin: "top right" }}
            className="ap-menu absolute right-0 top-[calc(100%+10px)] z-40 max-h-[26rem] w-[min(92vw,22rem)] overflow-y-auto p-2 sm:w-[24rem]"
          >
            {results.map((r, i) => {
              const header = r.group !== lastGroup ? r.group : null;
              lastGroup = r.group;
              return (
                <div key={r.key}>
                  {header && <p className="ap-menu-group">{header}</p>}
                  <button
                    id={`${listId}-${i}`}
                    type="button"
                    role="option"
                    aria-selected={i === cursor}
                    data-active={i === cursor}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => choose(r)}
                    className={cn("ap-menu-item w-full")}
                  >
                    <span className="truncate">{r.label}</span>
                    {r.hint && <span className="ap-menu-hint">{r.hint}</span>}
                  </button>
                </div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
