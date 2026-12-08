"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useApp } from "@/lib/store";
import { useUi } from "@/lib/ui-store";
import type { JournalEntry } from "@/lib/types";
import { formatDateMedium, formatSignedMoney } from "@/lib/format";
import { nyDateKey } from "@/lib/tz";
import { mistakesOfEntry } from "@/lib/review/mistakes";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";

const EASE_IOS = [0.32, 0.72, 0, 1] as const;

const escHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const DAILY_TEMPLATES = {
  "pre-market": {
    label: "Pre-market plan",
    titlePrefix: "Pre-market plan",
    html: "<h2>Market bias &amp; levels</h2><p></p><h2>A+ setup criteria</h2><ul><li><p></p></li></ul><h2>Risk &amp; invalidation</h2><p></p>",
  },
  "post-session": {
    label: "Post-session review",
    titlePrefix: "Post-session review",
    html: "<h2>Session summary</h2><p></p><h2>Execution &amp; discipline</h2><ul><li><p></p></li></ul><h2>Key takeaway for tomorrow</h2><p></p>",
  },
} as const;

export type DailyTemplateKey = keyof typeof DAILY_TEMPLATES;

interface TradeContextStripProps {
  onInsertHtml: (html: string) => void;
  onApplyTemplate: (key: DailyTemplateKey, dateKey: string) => void;
}

export function TradeContextStrip({
  onInsertHtml,
  onApplyTemplate,
}: TradeContextStripProps) {
  const reduce = useReducedMotion();
  const entries = useApp((s) => s.entries);
  const plans = useApp((s) => s.plans);
  const dayLogs = useApp((s) => s.dayLogs);
  const currency = useApp((s) => s.settings.currency);
  const hideBalances = useUi((s) => s.hideBalances);

  const today = useMemo(() => nyDateKey(), []);

  // Available dates with trades or plans (newest first, up to 14 recent dates)
  const recentDates = useMemo(() => {
    const set = new Set<string>([today]);
    for (const e of entries) set.add(e.date);
    for (const p of plans) if (p.date) set.add(p.date);
    for (const d of dayLogs) if (d.date) set.add(d.date);
    return [...set].sort((a, b) => b.localeCompare(a)).slice(0, 14);
  }, [entries, plans, dayLogs, today]);

  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const hasToday = entries.some((e) => e.date === today) || plans.some((p) => p.date === today);
    if (hasToday) return today;
    const latestTradeDate = [...entries].sort((a, b) => b.date.localeCompare(a.date))[0]?.date;
    return latestTradeDate ?? today;
  });

  const [open, setOpen] = useState<boolean>(true);

  const dayTrades = useMemo(
    () =>
      entries
        .filter((e) => e.date === selectedDate)
        .sort((a, b) => a.createdAt - b.createdAt),
    [entries, selectedDate],
  );

  const dayPlan = useMemo(
    () => plans.find((p) => p.date === selectedDate) ?? null,
    [plans, selectedDate],
  );

  const noTradeLog = useMemo(
    () => dayLogs.find((d) => d.date === selectedDate) ?? null,
    [dayLogs, selectedDate],
  );

  const dayNet = useMemo(
    () => dayTrades.reduce((sum, e) => sum + e.pnl, 0),
    [dayTrades],
  );

  const { setups, mistakes } = useMemo(() => {
    const setupSet = new Set<string>();
    const mistakeSet = new Set<string>();
    for (const t of dayTrades) {
      if (t.setup?.trim()) setupSet.add(t.setup.trim());
      for (const m of mistakesOfEntry(t)) {
        if (m.label) mistakeSet.add(m.label);
      }
    }
    return { setups: [...setupSet], mistakes: [...mistakeSet] };
  }, [dayTrades]);

  const insertSingleTrade = (t: JournalEntry) => {
    haptic.selection();
    const dir = t.direction ? ` ${t.direction.toUpperCase()}` : "";
    const pnlText = formatSignedMoney(t.pnl, currency);
    const rrText = t.rr != null ? ` (${t.rr > 0 ? "+" : ""}${t.rr}R)` : "";
    const setupText = t.setup ? ` — ${escHtml(t.setup)}` : "";
    const html = `<p><strong>${escHtml(t.instrument)}${dir}</strong> · ${escHtml(pnlText)}${escHtml(rrText)}${setupText}</p>`;
    onInsertHtml(html);
  };

  const insertFullSummary = () => {
    haptic.selection();
    const label = formatDateMedium(selectedDate);
    const lines: string[] = [];

    if (dayTrades.length > 0) {
      const wins = dayTrades.filter((t) => t.pnl > 0).length;
      const netText = formatSignedMoney(dayNet, currency);
      lines.push(
        `<h3>${escHtml(label)} · ${escHtml(netText)} (${dayTrades.length} ${dayTrades.length === 1 ? "trade" : "trades"}, ${wins}W)</h3>`,
      );
      const items = dayTrades
        .map((t) => {
          const dir = t.direction ? ` ${t.direction.toUpperCase()}` : "";
          const pnlText = formatSignedMoney(t.pnl, currency);
          const rrText = t.rr != null ? ` (${t.rr > 0 ? "+" : ""}${t.rr}R)` : "";
          const setupText = t.setup ? ` · ${escHtml(t.setup)}` : "";
          const tags = mistakesOfEntry(t).map((m) => m.label);
          const tagText = tags.length ? ` [${escHtml(tags.join(", "))}]` : "";
          return `<li><p><strong>${escHtml(t.instrument)}${dir}</strong> ${escHtml(pnlText)}${escHtml(rrText)}${setupText}${tagText}</p></li>`;
        })
        .join("");
      lines.push(`<ul>${items}</ul>`);
    } else if (noTradeLog) {
      lines.push(
        `<h3>${escHtml(label)} · No-trade day</h3><p>${escHtml(noTradeLog.reason || "Stood aside — no A+ setup.")}</p>`,
      );
    }

    if (dayPlan?.thesis) {
      lines.push(
        `<p><strong>Plan thesis:</strong> ${escHtml(dayPlan.thesis)}</p>`,
      );
    }

    if (lines.length === 0) return;
    onInsertHtml(lines.join("") + "<p></p>");
  };

  const netTone = dayNet > 0 ? "text-profit" : dayNet < 0 ? "text-loss" : "text-muted";

  return (
    <div className="panel mb-6 overflow-hidden">
      {/* Compact header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 sm:px-4">
        <button
          type="button"
          onClick={() => {
            haptic.selection();
            setOpen((v) => !v);
          }}
          aria-expanded={open}
          className="inline-flex items-center gap-2 text-left text-[12px] font-semibold uppercase tracking-[0.09em] text-muted transition-colors hover:text-ink"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-gold" aria-hidden />
          <span>{selectedDate === today ? "Today’s trades" : formatDateMedium(selectedDate)}</span>
          {dayTrades.length > 0 && (
            <span className={cn("num normal-case tracking-normal font-semibold", netTone)}>
              {formatSignedMoney(dayNet, currency, { masked: hideBalances })} · {dayTrades.length}t
            </span>
          )}
        </button>

        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="Select trading date"
            value={selectedDate}
            onChange={(e) => {
              haptic.selection();
              setSelectedDate(e.target.value);
            }}
            className="num h-7 rounded-full border border-line bg-raised px-2.5 text-[11.5px] font-medium text-muted outline-none transition-colors hover:border-line-strong focus:border-gold"
          >
            {recentDates.map((d) => (
              <option key={d} value={d}>
                {d === today ? `Today · ${formatDateMedium(d)}` : formatDateMedium(d)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onApplyTemplate("pre-market", selectedDate);
            }}
            className="h-7 rounded-full border border-line bg-raised px-2.5 text-[11.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink active:scale-95"
          >
            Pre-market plan
          </button>

          <button
            type="button"
            onClick={() => {
              haptic.selection();
              onApplyTemplate("post-session", selectedDate);
            }}
            className="h-7 rounded-full border border-line bg-raised px-2.5 text-[11.5px] font-medium text-muted transition-colors hover:border-line-strong hover:text-ink active:scale-95"
          >
            Post-session review
          </button>
        </div>
      </div>

      {/* Expandable trade & tag context */}
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: EASE_IOS }}
            className="overflow-hidden border-t border-line-soft"
          >
            <div className="space-y-3 px-3.5 py-3 sm:px-4">
              {dayTrades.length > 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {dayTrades.map((t) => (
                      <motion.button
                        key={t.id}
                        type="button"
                        whileTap={reduce ? undefined : { scale: 0.96 }}
                        onClick={() => insertSingleTrade(t)}
                        title="Insert trade into note"
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-raised px-2.5 py-1 text-[12px] transition-colors hover:border-gold/50"
                      >
                        <span className="font-semibold text-ink">{t.instrument}</span>
                        {t.direction && (
                          <span className="text-[10.5px] uppercase text-faint">
                            {t.direction === "long" ? "L" : "S"}
                          </span>
                        )}
                        <span
                          className={cn(
                            "num font-semibold",
                            t.pnl > 0 ? "text-profit" : t.pnl < 0 ? "text-loss" : "text-muted",
                          )}
                        >
                          {formatSignedMoney(t.pnl, currency, { masked: hideBalances })}
                        </span>
                      </motion.button>
                    ))}
                  </div>

                  <motion.button
                    type="button"
                    whileTap={reduce ? undefined : { scale: 0.97 }}
                    onClick={insertFullSummary}
                    className="shrink-0 rounded-full border border-gold/40 bg-gold/[0.08] px-3 py-1 text-[11.5px] font-semibold text-gold transition-colors hover:bg-gold/[0.14]"
                  >
                    Insert trade summary
                  </motion.button>
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 text-[12.5px] text-faint">
                  <span>
                    {noTradeLog
                      ? `No-trade day${noTradeLog.reason ? ` · ${noTradeLog.reason}` : ""}`
                      : "No trades logged for this date"}
                  </span>
                  {(noTradeLog || dayPlan?.thesis) && (
                    <button
                      type="button"
                      onClick={insertFullSummary}
                      className="shrink-0 rounded-full border border-gold/40 bg-gold/[0.08] px-2.5 py-0.5 text-[11.5px] font-semibold text-gold"
                    >
                      Insert summary
                    </button>
                  )}
                </div>
              )}

              {(setups.length > 0 || mistakes.length > 0) && (
                <div className="flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-2.5 text-[11px]">
                  {setups.map((s) => (
                    <span
                      key={s}
                      className="rounded-full border border-line-soft bg-surface px-2 py-0.5 font-medium text-muted"
                    >
                      {s}
                    </span>
                  ))}
                  {mistakes.map((m) => (
                    <span
                      key={m}
                      className="rounded-full border border-loss/25 bg-loss/[0.07] px-2 py-0.5 font-medium text-loss"
                    >
                      {m}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
