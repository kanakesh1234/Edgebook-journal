"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import type { BacktestSessionSummary } from "@/lib/backtesting/types";
import { useApp } from "@/lib/store";
import { resolveReplayStrategy } from "@/lib/strategies";
import { formatMoney, formatPct } from "@/lib/format";
import { cn } from "@/lib/utils";
import { pnlClass } from "@/components/ui/misc";
import { CandlestickIcon, PlusIcon, TrashIcon, ArrowRightIcon, CheckIcon, XIcon } from "@/components/ui/icons";
import { ReplaySessionPills } from "@/components/backtesting/replay-session-pills";
import { CardMotion, KebabMenu, ResultsLine, SPRING, StatusPill, btn, btnPrimary, btnText, plural } from "./lab-ui";
import { ago, btStatus, filterSessions, fmtDay, fmtProfitFactor, type BtFilter, type BtSort } from "./lab-model";
import { useLab } from "./lab-overlays";

/** Backtests: replay sessions. Click a card to pick up where you left off. */
export function BacktestsView({
  sessions,
  loading,
  query,
  sort,
  status,
  strategy = "all",
  firm = "all",
  windowFilter = "all",
  onClear,
  selectMode: controlledSelectMode,
  onSelectModeChange,
}: {
  sessions: BacktestSessionSummary[];
  loading: boolean;
  query: string;
  sort: BtSort;
  status: BtFilter;
  strategy?: string;
  firm?: string;
  windowFilter?: string;
  onClear: () => void;
  selectMode?: boolean;
  onSelectModeChange?: (next: boolean) => void;
}) {
  const lab = useLab();
  const list = useMemo(
    () => filterSessions(sessions, query, sort, status, strategy, firm, windowFilter),
    [sessions, query, sort, status, strategy, firm, windowFilter],
  );
  const q = query.trim();

  const [uncontrolledSelectMode, setUncontrolledSelectMode] = useState(false);
  const selectMode = controlledSelectMode ?? uncontrolledSelectMode;
  const setSelectMode = useCallback(
    (next: boolean) => {
      if (onSelectModeChange) onSelectModeChange(next);
      else setUncontrolledSelectMode(next);
    },
    [onSelectModeChange],
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const anchorRef = useRef<string | null>(null);

  const exitSelect = useCallback(() => {
    setSelectMode(false);
    setSelectedIds(new Set());
    anchorRef.current = null;
  }, [setSelectMode]);

  useEffect(() => {
    if (!selectMode) {
      setSelectedIds(new Set());
      anchorRef.current = null;
    }
  }, [selectMode]);

  // Prune deleted sessions from selection automatically; exit select mode if list becomes empty.
  useEffect(() => {
    const existing = new Set(sessions.map((s) => s.id));
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (existing.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
    if (sessions.length === 0 && selectMode) exitSelect();
  }, [sessions, selectMode, exitSelect]);

  // Escape exits select mode; Cmd/Ctrl+A selects all visible sessions.
  useEffect(() => {
    if (!selectMode) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        exitSelect();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setSelectedIds(new Set(list.map((s) => s.id)));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectMode, list, exitSelect]);

  const toggleSelect = useCallback((id: string, shift: boolean) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shift && anchorRef.current) {
        const a = list.findIndex((s) => s.id === anchorRef.current);
        const b = list.findIndex((s) => s.id === id);
        if (a >= 0 && b >= 0) {
          const [lo, hi] = a <= b ? [a, b] : [b, a];
          for (let i = lo; i <= hi; i++) next.add(list[i].id);
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      anchorRef.current = id;
      return next;
    });
  }, [list]);

  const selectedSessions = useMemo(
    () => sessions.filter((s) => selectedIds.has(s.id)),
    [sessions, selectedIds],
  );
  const selectedCount = selectedSessions.length;
  const allInView = list.length > 0 && list.every((s) => selectedIds.has(s.id));
  const toggleAll = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allInView) { for (const s of list) next.delete(s.id); }
      else { for (const s of list) next.add(s.id); }
      return next;
    });
  };

  if (loading && sessions.length === 0) {
    return (
      <div className="lb-grid" aria-busy="true" aria-label="Loading sessions">
        {[0, 1, 2].map((i) => (
          <div key={i} className="lb-card h-[188px] animate-pulse" aria-hidden />
        ))}
      </div>
    );
  }

  if (sessions.length === 0) {
    return (
      <section className="panel flex flex-col items-center justify-center rounded-[28px] px-8 py-16 text-center sm:px-12 sm:py-20">
        <div className="mb-6 grid h-16 w-16 place-items-center rounded-full border border-gold/25 bg-gold/[0.08] text-gold shadow-xs">
          <CandlestickIcon className="h-7 w-7" />
        </div>
        <h2 className="text-[24px] font-semibold tracking-[-0.025em] text-ink">
          No backtests yet
        </h2>
        <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-muted">
          Create a session to replay historical data candle by candle and practise your setups.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button type="button" className={cn(btnPrimary, "rounded-full px-6")} onClick={lab.newSession}>
            <PlusIcon className="h-4 w-4" />
            New session
          </button>
        </div>
      </section>
    );
  }

  return (
    <div>
      <ResultsLine
        trailing={
          !onSelectModeChange && list.length > 0 ? (
            <button
              type="button"
              className={btnText}
              onClick={() => (selectMode ? exitSelect() : setSelectMode(true))}
            >
              {selectMode ? "Done" : "Select"}
            </button>
          ) : undefined
        }
      >
        {q ? `${plural(list.length, "result")} for “${q}”` : plural(list.length, "session")}
      </ResultsLine>

      {list.length === 0 ? (
        <section className="panel flex flex-col items-center justify-center rounded-[28px] px-8 py-16 text-center sm:px-12">
          <div className="mb-6 grid h-16 w-16 place-items-center rounded-full border border-gold/25 bg-gold/[0.08] text-gold shadow-xs">
            <CandlestickIcon className="h-7 w-7" />
          </div>
          <h2 className="text-[22px] font-semibold tracking-[-0.025em] text-ink">
            No sessions match
          </h2>
          <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-muted">
            Try a different search, or clear the filters.
          </p>
          <div className="mt-7">
            <button type="button" className={cn(btn, "rounded-full px-5")} onClick={onClear}>
              Clear search and filters
            </button>
          </div>
        </section>
      ) : (
        <div className="lb-grid">
          <AnimatePresence initial={false}>
            {list.map((s, i) => (
              <CardMotion key={s.id} index={i}>
                <SessionCard
                  s={s}
                  selectMode={selectMode}
                  selected={selectedIds.has(s.id)}
                  onToggle={(shift) => toggleSelect(s.id, shift)}
                  onStartSelect={() => {
                    setSelectMode(true);
                    setSelectedIds(new Set([s.id]));
                    anchorRef.current = s.id;
                  }}
                />
              </CardMotion>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Selection bar */}
      <AnimatePresence>
        {selectMode && (
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 24 }}
            transition={SPRING}
            className="fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-1 rounded-full bg-surface/90 p-1.5 pl-4 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.3),0_0_0_0.5px_rgb(0_0_0/0.12)] backdrop-blur-2xl"
          >
            <p className="mr-2 text-[14px] text-muted">
              <b className="font-semibold text-ink tabular-nums">{selectedCount}</b> selected
            </p>
            <button
              type="button"
              onClick={toggleAll}
              className="h-8 rounded-full px-3.5 text-[14px] font-medium text-gold transition-colors hover:bg-gold/10 active:scale-[0.97]"
            >
              {allInView ? "Deselect all" : "Select all"}
            </button>
            <button
              type="button"
              disabled={selectedCount === 0}
              onClick={() => lab.deleteSessions(selectedSessions)}
              className="flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium text-loss transition-[background-color,transform] hover:bg-loss/10 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-30"
            >
              <TrashIcon className="h-4 w-4" />
              Delete
            </button>
            <button
              type="button"
              onClick={exitSelect}
              aria-label="Done selecting"
              className="grid h-8 w-8 place-items-center rounded-full text-muted transition-colors hover:bg-ink/[0.06]"
            >
              <XIcon className="h-4 w-4" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function SessionCard({
  s,
  selectMode,
  selected,
  onToggle,
  onStartSelect,
}: {
  s: BacktestSessionSummary;
  selectMode: boolean;
  selected: boolean;
  onToggle: (shift: boolean) => void;
  onStartSelect: () => void;
}) {
  const lab = useLab();
  const setups = useApp((a) => a.settings.playbook ?? []);
  const st = btStatus(s.status);
  const started = s.totalTrades > 0;
  return (
    <article
      className={cn(
        "lb-card transition-[box-shadow,background-color] duration-150",
        selectMode && selected && "ring-2 ring-gold-strong/70 bg-gold/[0.04]",
      )}
    >
      <div className="lb-card-body">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={st.tone}>{st.label}</StatusPill>
              {s.stage === "funded" && (
                <span className="inline-flex items-center rounded-full border border-gold/30 bg-gold/[0.10] px-2.5 py-0.5 text-[11px] font-semibold text-gold">
                  Funded
                </span>
              )}
              {typeof s.totalWithdrawnNet === "number" && s.totalWithdrawnNet > 0 && (
                <span className="inline-flex items-center rounded-full border border-line bg-white/[0.06] px-2.5 py-0.5 text-[11px] font-semibold text-ink tabular-nums in-[[data-theme='light']]:bg-black/[0.05]">
                  {formatMoney(s.totalWithdrawnNet)} withdrawn
                </span>
              )}
              <ReplaySessionPills session={s} showResultPill={false} />
              {(() => {
                const strategyTag = resolveReplayStrategy(s.strategyId, s.strategyName, setups);
                if (!strategyTag) return null;
                return (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-well px-2.5 py-0.5 text-[11.5px] font-medium text-ink">
                    <span
                      aria-hidden
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: strategyTag.color }}
                    />
                    <span className="max-w-[140px] truncate">{strategyTag.name}</span>
                  </span>
                );
              })()}
            </div>
            <h3 className="lb-title mt-2.5">
              {selectMode ? (
                <button
                  type="button"
                  className="lb-hit"
                  onClick={(e) => onToggle(e.shiftKey)}
                  aria-pressed={selected}
                  aria-label={`${selected ? "Deselect" : "Select"} session ${s.sessionName}`}
                >
                  {s.sessionName}
                </button>
              ) : (
                <Link
                  href={`/backtesting/detail?id=${encodeURIComponent(s.id)}`}
                  prefetch
                  className="lb-hit"
                  aria-label={`Open session ${s.sessionName}`}
                >
                  {s.sessionName}
                </Link>
              )}
            </h3>
            <p className="lb-meta">
              {s.instruments.join(" + ")} · {s.timeframe} · {fmtDay(s.dateRange.start)}
              {s.failureReason ? ` · ${s.failureReason}` : ""}
            </p>
          </div>
          {selectMode ? (
            <span
              aria-hidden
              className={cn(
                "relative z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full border transition-all duration-150",
                selected
                  ? "border-gold-strong bg-gold-strong text-on-gold shadow-sm"
                  : "border-line-strong bg-raised/80 text-transparent",
              )}
            >
              <CheckIcon className="h-3.5 w-3.5" />
            </span>
          ) : (
            <KebabMenu
              className="lb-kebab-wrap"
              label={`Actions for ${s.sessionName}`}
              items={[
                { label: "Open session", icon: <ArrowRightIcon />, onClick: () => lab.openSession(s.id) },
                { label: "Select", icon: <CheckIcon />, onClick: onStartSelect },
                "divider",
                { label: "Delete session", icon: <TrashIcon />, danger: true, onClick: () => lab.deleteSession(s) },
              ]}
            />
          )}
        </div>

        <div className="mt-5 flex items-baseline justify-between gap-3">
          <p className={cn("kpi text-[26px] tabular-nums", started ? pnlClass(s.netPnl) : "text-faint")}>
            {started ? `${s.netPnl > 0 ? "+" : ""}${formatMoney(s.netPnl)}` : "—"}
          </p>
          {s.lastModified > 0 && <p className="text-[12.5px] text-faint">Opened {ago(s.lastModified)}</p>}
        </div>
      </div>

      <dl className="lb-foot">
        <div>
          <dt>Trades</dt>
          <dd>{s.totalTrades}</dd>
        </div>
        <div>
          <dt>Win rate</dt>
          <dd>{started ? formatPct(s.winRate, 0) : "—"}</dd>
        </div>
        <div>
          <dt>Profit factor</dt>
          <dd>{started ? fmtProfitFactor(s.profitFactor) : "—"}</dd>
        </div>
      </dl>
    </article>
  );
}
