"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import type { ForexFactoryLookupResult, MajorNewsEvent } from "@/lib/minato/forexfactory";
import { getDeterministicMajorUsEvents } from "@/lib/minato/forexfactory";
import { formatDateMedium, formatSignedMoney } from "@/lib/format";
import { nyDateKey } from "@/lib/tz";
import { mondayOf, weekLabel, weekTradingSlots } from "@/lib/review/period";
import { useUi } from "@/lib/ui-store";
import { haptic } from "@/lib/haptics";
import { ChevronDownIcon } from "@/components/ui/icons";
import { cn } from "@/lib/utils";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

type CcyFilter = "USD" | "ALL" | "EUR" | "GBP";

const CCY_OPTIONS: { id: CcyFilter; label: string; query: string }[] = [
  { id: "USD", label: "USD", query: "USD" },
  { id: "ALL", label: "All", query: "USD,EUR,GBP,JPY,CAD" },
  { id: "EUR", label: "EUR", query: "EUR" },
  { id: "GBP", label: "GBP", query: "GBP" },
];

interface NewsStripProps {
  entries: JournalEntry[];
  currency: CurrencyCode;
}

export function NewsStrip({ entries, currency }: NewsStripProps) {
  const reduce = useReducedMotion();
  const hideBalances = useUi((s) => s.hideBalances);

  const today = useMemo(() => nyDateKey(), []);
  const monday = useMemo(() => mondayOf(today), [today]);
  const weekDates = useMemo(() => weekTradingSlots(monday), [monday]);

  const [open, setOpen] = useState(true);
  const [ccy, setCcy] = useState<CcyFilter>("USD");
  const [events, setEvents] = useState<MajorNewsEvent[]>([]);
  const [live, setLive] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [offline, setOffline] = useState<boolean>(false);
  const [reloadTick, setReloadTick] = useState<number>(0);

  const fetchWeek = useCallback(
    async (signal: AbortSignal) => {
      setLoading(true);
      setOffline(false);
      const query = CCY_OPTIONS.find((o) => o.id === ccy)?.query ?? "USD";

      try {
        const results = await Promise.all(
          weekDates.map(async (d) => {
            const res = await fetch(
              `/api/minato/news?date=${encodeURIComponent(d)}&currencies=${encodeURIComponent(query)}`,
              { signal, cache: "no-store" },
            );
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            return (await res.json()) as ForexFactoryLookupResult;
          }),
        );

        if (signal.aborted) return;

        const merged: MajorNewsEvent[] = [];
        const seen = new Set<string>();
        let anyLive = false;

        for (const r of results) {
          if (r.live) anyLive = true;
          for (const ev of r.events ?? []) {
            if (seen.has(ev.id)) continue;
            seen.add(ev.id);
            merged.push(ev);
          }
        }

        merged.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
        setEvents(merged);
        setLive(anyLive);
      } catch (err) {
        if ((err as { name?: string })?.name === "AbortError") return;
        setOffline(true);
        setEvents([]);
      } finally {
        if (!signal.aborted) setLoading(false);
      }
    },
    [ccy, weekDates],
  );

  useEffect(() => {
    const ctrl = new AbortController();
    void fetchWeek(ctrl.signal);
    return () => ctrl.abort();
  }, [fetchWeek, reloadTick]);

  // Group trades by NY date key for O(1) day P&L lookup
  const pnlByDate = useMemo(() => {
    const map = new Map<string, { pnl: number; count: number }>();
    for (const e of entries) {
      const cur = map.get(e.date);
      if (cur) {
        cur.pnl += e.pnl;
        cur.count += 1;
      } else {
        map.set(e.date, { pnl: e.pnl, count: 1 });
      }
    }
    return map;
  }, [entries]);

  // Historical P&L on high-impact macro news days (week's live event dates + deterministic US schedule)
  const newsDayStats = useMemo(() => {
    const weekEventDates = new Set(events.map((e) => e.date));
    let pnl = 0;
    let trades = 0;
    let days = 0;

    for (const [date, agg] of pnlByDate.entries()) {
      const isNewsDay =
        weekEventDates.has(date) || getDeterministicMajorUsEvents(date).length > 0;
      if (!isNewsDay) continue;
      pnl += agg.pnl;
      trades += agg.count;
      days += 1;
    }

    return { pnl, trades, days };
  }, [pnlByDate, events]);

  const newsTone =
    newsDayStats.pnl > 0 ? "text-profit" : newsDayStats.pnl < 0 ? "text-loss" : "text-muted";

  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: EASE_IOS }}
      aria-label="Macro news releases"
      className="panel overflow-hidden"
    >
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <span className="h-2 w-2 shrink-0 rounded-full bg-loss" aria-hidden />
          <span className="truncate text-[13px] font-semibold text-ink">
            High-impact releases
          </span>
          <span className="num hidden text-[12px] text-faint sm:inline">
            {weekLabel(monday)}
          </span>
          {!loading && !offline && (
            <span className="num rounded-full border border-line-soft bg-raised px-2 py-0.5 text-[11px] font-medium text-muted">
              {events.length} {live ? "live" : "sched"}
            </span>
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {newsDayStats.trades > 0 && (
            <span className="num inline-flex items-center gap-1.5 rounded-full border border-line-soft bg-raised px-2.5 py-1 text-[11.5px]">
              <span className="text-faint">News days</span>
              <span className={cn("font-semibold", newsTone)}>
                {formatSignedMoney(newsDayStats.pnl, currency, { masked: hideBalances })}
              </span>
              <span className="text-faint">· {newsDayStats.days}d</span>
            </span>
          )}

          {/* Currency filter */}
          <div
            role="tablist"
            aria-label="News currency"
            className="inline-flex items-center rounded-full border border-line bg-raised p-0.5"
          >
            {CCY_OPTIONS.map((opt) => {
              const active = ccy === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    haptic.selection();
                    setCcy(opt.id);
                  }}
                  className={cn(
                    "relative isolate rounded-full px-2.5 py-0.5 text-[11.5px] font-medium transition-colors",
                    active ? "text-ink" : "text-muted hover:text-ink",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="calendar-news-ccy"
                      transition={{ type: "spring", stiffness: 520, damping: 38 }}
                      className="absolute inset-0 -z-10 rounded-full border border-line-strong bg-surface shadow-xs"
                    />
                  )}
                  {opt.label}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              setOpen((v) => !v);
            }}
            aria-label={open ? "Collapse macro news" : "Expand macro news"}
            className="grid h-7 w-7 place-items-center rounded-full border border-line bg-raised text-muted transition-colors hover:border-line-strong hover:text-ink"
          >
            <ChevronDownIcon
              className={cn(
                "h-3.5 w-3.5 transition-transform duration-200",
                open && "rotate-180",
              )}
            />
          </button>
        </div>
      </div>

      {/* Collapsible release list */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE_IOS }}
            className="overflow-hidden border-t border-line-soft"
          >
            <div className="px-4 py-3 sm:px-6">
              {loading ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-12 animate-pulse rounded-[12px] border border-line-soft bg-raised/60"
                    />
                  ))}
                </div>
              ) : offline ? (
                <div className="flex items-center justify-between gap-3 py-1 text-[12.5px] text-muted">
                  <span>News feed unavailable offline.</span>
                  <button
                    type="button"
                    onClick={() => setReloadTick((n) => n + 1)}
                    className="font-medium text-gold hover:underline"
                  >
                    Retry
                  </button>
                </div>
              ) : events.length === 0 ? (
                <p className="py-1 text-[12.5px] text-faint">
                  No high-impact {ccy === "ALL" ? "" : `${ccy} `}releases this week.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {events.map((ev) => {
                    const isToday = ev.date === today;
                    const dayAgg = pnlByDate.get(ev.date);
                    return (
                      <div
                        key={ev.id}
                        className={cn(
                          "flex items-center justify-between gap-2.5 rounded-[12px] border px-3 py-2.5 transition-colors",
                          isToday
                            ? "border-loss/35 bg-loss/[0.05]"
                            : "border-line-soft bg-raised/60",
                        )}
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-loss" aria-hidden />
                            <span className="num text-[11px] font-semibold text-muted">
                              {isToday ? "Today" : formatDateMedium(ev.date)} · {ev.time}
                            </span>
                            <span className="rounded bg-surface px-1.5 py-px font-mono text-[10px] font-semibold text-faint">
                              {ev.currency}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[12.5px] font-medium text-ink">
                            {ev.name}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          {dayAgg ? (
                            <span
                              className={cn(
                                "num text-[12px] font-semibold",
                                dayAgg.pnl > 0
                                  ? "text-profit"
                                  : dayAgg.pnl < 0
                                    ? "text-loss"
                                    : "text-muted",
                              )}
                            >
                              {formatSignedMoney(dayAgg.pnl, currency, { masked: hideBalances })}
                            </span>
                          ) : ev.forecast ? (
                            <span className="num text-[11px] text-faint">
                              F {ev.forecast}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  );
}
