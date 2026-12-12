"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useApp } from "@/lib/store";
import type { JournalEntry } from "@/lib/types";
import {
  computeTradeLifecycleMetrics,
  PARTIAL_EXIT_REASONS,
  patchLifecycleEventReason,
  reasonLabelFor,
  samplesFromCandles,
  SL_MOVE_REASONS,
  type TradeLifecycleEvent,
} from "@/lib/trade-lifecycle";
import { currencySymbol } from "@/lib/format";
import { Sym } from "./symbols";
import { SPRING } from "./journal-ui";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

function fmtMs(ms?: number | null): string | null {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return null;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  if (m < 60) return rem ? `${m}m ${rem}s` : `${m}m`;
  const h = Math.floor(m / 60);
  const rm = m % 60;
  return rm ? `${h}h ${rm}m` : `${h}h`;
}

function fmtSigned(n: number, prefix = "", suffix = ""): string {
  const sign = n > 0 ? "+" : n < 0 ? "−" : "";
  return `${sign}${prefix}${Math.abs(Math.round(n * 100) / 100)}${suffix}`;
}

function eventLabel(ev: TradeLifecycleEvent): string {
  switch (ev.type) {
    case "entry":
      return `Entry${ev.direction ? ` ${ev.direction}` : ""}`;
    case "sl_move":
      return `SL trail #${ev.trailSeq ?? ""}`.trim();
    case "sl_cancel":
      return "SL removed";
    case "tp_move":
      return "TP moved";
    case "tp_cancel":
      return "TP cancelled";
    case "partial_exit":
      return `Partial${ev.qty != null ? ` ×${ev.qty}` : ""}`;
    case "final_exit":
      return ev.exitHow === "tp"
        ? "Exited at TP"
        : ev.exitHow === "trailed-sl"
          ? "Exited at trailed SL"
          : ev.exitHow === "sl"
            ? "Exited at SL"
            : ev.exitHow === "breakeven"
              ? "Exited at breakeven"
              : "Manual close";
  }
}

export function TradeTimeline({ entry, canEdit }: { entry: JournalEntry; canEdit: boolean }) {
  const currency = useApp((s) => s.settings.currency);
  const sym = currencySymbol(currency);
  const [expanded, setExpanded] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [backfilling, setBackfilling] = useState(false);

  const events = entry.tradeEvents ?? [];
  const hasAnyLifecycle =
    events.length > 0 ||
    (entry.pricePath?.length ?? 0) > 0 ||
    (entry.postExitPath?.length ?? 0) > 0;

  const metrics = useMemo(() => {
    if (!hasAnyLifecycle) return null;
    return (
      entry.lifecycleMetrics ??
      computeTradeLifecycleMetrics({
        instrument: entry.instrument,
        direction: entry.direction,
        entryPrice: entry.entryPrice ?? null,
        exitPrice: entry.exitPrice ?? null,
        quantity: entry.quantity ?? 1,
        initialSl: entry.initialStopLoss ?? entry.stopLoss ?? null,
        initialTp: entry.takeProfit ?? null,
        events: entry.tradeEvents,
        pricePath: entry.pricePath,
        postExitPath: entry.postExitPath,
        postExitWindowMinutes: entry.postExitWindowMinutes ?? 30,
      })
    );
  }, [entry, hasAnyLifecycle]);

  if (!hasAnyLifecycle || !metrics) return null;

  const partialEvalById = new Map(metrics.partialEvaluations.map((p) => [p.eventId, p]));

  const summaryBits: string[] = [];
  if (events.length > 0) summaryBits.push(`${events.length} events`);
  if (metrics.trailCount > 0) summaryBits.push(`${metrics.trailCount} SL ${metrics.trailCount === 1 ? "trail" : "trails"}`);
  if (metrics.partialCount > 0) summaryBits.push(`${metrics.partialCount} ${metrics.partialCount === 1 ? "partial" : "partials"}`);
  if (metrics.holdTime?.totalHoldMs != null) {
    const h = fmtMs(metrics.holdTime.totalHoldMs);
    if (h) summaryBits.push(`held ${h}`);
  }
  if (metrics.totalLeftOnTableDollars != null && metrics.totalLeftOnTableDollars > 0) {
    summaryBits.push(`${sym}${Math.round(metrics.totalLeftOnTableDollars)} left`);
  }

  const saveReason = async (ev: TradeLifecycleEvent, key: string | null, note: string | null) => {
    const nextEvents = patchLifecycleEventReason(events, ev.id, key, note);
    const nextMetrics = computeTradeLifecycleMetrics({
      instrument: entry.instrument,
      direction: entry.direction,
      entryPrice: entry.entryPrice ?? null,
      exitPrice: entry.exitPrice ?? null,
      quantity: entry.quantity ?? 1,
      initialSl: entry.initialStopLoss ?? entry.stopLoss ?? null,
      initialTp: entry.takeProfit ?? null,
      events: nextEvents,
      pricePath: entry.pricePath,
      postExitPath: entry.postExitPath,
      postExitWindowMinutes: entry.postExitWindowMinutes ?? 30,
    });
    try {
      await useApp.getState().updateEntryLifecycle(entry.id, {
        tradeEvents: nextEvents,
        lifecycleMetrics: nextMetrics,
      });
      setEditingId(null);
      setDraftNote("");
    } catch {
      toast.error("Couldn't save reason");
    }
  };

  const backfillPostExit = async () => {
    if (backfilling || !entry.instrument) return;
    const finalEv = [...events].reverse().find((e) => e.type === "final_exit");
    const exitTs = finalEv?.at ?? null;
    if (!exitTs) {
      toast.info("Exit timestamp needed to backfill candles");
      return;
    }
    const windowMin = entry.postExitWindowMinutes ?? 30;
    const endTs = exitTs + windowMin * 60_000;
    setBackfilling(true);
    try {
      const qs = new URLSearchParams({
        symbol: entry.instrument,
        timeframe: "1m",
        start: String(exitTs),
        end: String(endTs),
      });
      const res = await fetch(`/api/market-data?${qs.toString()}`);
      if (!res.ok) throw new Error("fetch_failed");
      const data = (await res.json()) as {
        candles?: { time: number; open: number; high: number; low: number; close: number }[];
      };
      const samples = samplesFromCandles(data.candles ?? [], exitTs, endTs);
      if (samples.length === 0) {
        toast.info("No 1m candles returned for that window");
        return;
      }
      const nextMetrics = computeTradeLifecycleMetrics({
        instrument: entry.instrument,
        direction: entry.direction,
        entryPrice: entry.entryPrice ?? null,
        exitPrice: entry.exitPrice ?? null,
        quantity: entry.quantity ?? 1,
        initialSl: entry.initialStopLoss ?? entry.stopLoss ?? null,
        initialTp: entry.takeProfit ?? null,
        events,
        pricePath: entry.pricePath,
        postExitPath: samples,
        postExitWindowMinutes: windowMin,
        postExitSource: "candles",
      });
      await useApp.getState().updateEntryLifecycle(entry.id, {
        postExitPath: samples,
        postExitWindowMinutes: windowMin,
        lifecycleMetrics: nextMetrics,
      });
      toast.success("Post-exit window backfilled");
    } catch {
      toast.error("Couldn't backfill post-exit candles");
    } finally {
      setBackfilling(false);
    }
  };

  const ht = metrics.holdTime;

  return (
    <section
      aria-label="Trade timeline"
      className="mb-6 overflow-hidden rounded-[18px] border border-line bg-raised"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left outline-none transition-colors hover:bg-ink/[0.025] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gold/50"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" aria-hidden />
            <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">Trade timeline</span>
          </div>
          {summaryBits.length > 0 && (
            <p className="num mt-0.5 truncate pl-3.5 text-[12px] text-muted">{summaryBits.join(" · ")}</p>
          )}
        </div>
        <Sym
          name="chevronDown"
          className={cn("h-3.5 w-3.5 shrink-0 text-faint transition-transform duration-200", expanded && "rotate-180")}
          strokeWidth={2.2}
        />
      </button>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING}
            className="overflow-hidden border-t border-line-soft"
          >
            <div className="space-y-4 px-4 py-3.5">
              {/* Delayed-data disclosure for price-path metrics */}
              {metrics.delayedDataBased &&
                (metrics.mfeDollars != null ||
                  metrics.maeDollars != null ||
                  metrics.totalLeftOnTableDollars != null ||
                  ht?.timeInProfitMs != null) && (
                  <p className="inline-flex items-center gap-1.5 rounded-full border border-gold/25 bg-gold/[0.07] px-2.5 py-0.5 text-[10.5px] font-medium text-gold">
                    Price-path metrics (MFE/MAE, left-on-the-table, profit/underwater time) based on Indicative (delayed) data
                  </p>
                )}

              {/* Compact MFE / MAE / Continuation strip */}
              {(metrics.mfeDollars != null || metrics.maeDollars != null || metrics.postExitContinuation) && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {metrics.mfeDollars != null && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">MFE</p>
                      <p className="num mt-0.5 text-[13.5px] font-semibold text-profit">
                        {fmtSigned(metrics.mfeDollars, sym)}
                        {metrics.mfeR != null ? ` · +${metrics.mfeR}R` : ""}
                      </p>
                    </div>
                  )}
                  {metrics.maeDollars != null && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">MAE</p>
                      <p className="num mt-0.5 text-[13.5px] font-semibold text-loss">
                        −{sym}
                        {Math.abs(metrics.maeDollars)}
                        {metrics.maeR != null ? ` · −${metrics.maeR}R` : ""}
                      </p>
                    </div>
                  )}
                  {metrics.postExitContinuation && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">
                        Post-exit ({metrics.postExitContinuation.windowMinutes}m)
                      </p>
                      <p className="num mt-0.5 text-[13.5px] font-semibold text-gold">
                        +{metrics.postExitContinuation.continuationPoints ?? 0} pts
                        {metrics.postExitContinuation.continuationDollars != null
                          ? ` · ${sym}${Math.round(metrics.postExitContinuation.continuationDollars)}`
                          : ""}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Hold-time analysis */}
              {ht && (ht.totalHoldMs != null || ht.timeToFirstTrailMs != null || ht.timeInProfitMs != null) && (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {ht.totalHoldMs != null && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">Total hold</p>
                      <p className="num mt-0.5 text-[13px] font-semibold text-ink">{fmtMs(ht.totalHoldMs)}</p>
                    </div>
                  )}
                  {ht.timeToFirstTrailMs != null && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">To 1st trail</p>
                      <p className="num mt-0.5 text-[13px] font-semibold text-ink">{fmtMs(ht.timeToFirstTrailMs)}</p>
                    </div>
                  )}
                  {ht.avgTimeBetweenTrailsMs != null && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">Between trails</p>
                      <p className="num mt-0.5 text-[13px] font-semibold text-ink">{fmtMs(ht.avgTimeBetweenTrailsMs)}</p>
                    </div>
                  )}
                  {(ht.timeInProfitMs != null || ht.timeUnderwaterMs != null) && (
                    <div className="rounded-xl bg-surface px-3 py-2">
                      <p className="text-[11px] text-faint">In profit / under</p>
                      <p className="num mt-0.5 text-[12.5px] font-semibold text-ink">
                        <span className="text-profit">{fmtMs(ht.timeInProfitMs) ?? "0s"}</span>
                        <span className="text-faint"> / </span>
                        <span className="text-loss">{fmtMs(ht.timeUnderwaterMs) ?? "0s"}</span>
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Chronological event rows */}
              {events.length > 0 && (
                <ol className="space-y-2.5">
                  {events.map((ev) => {
                    const pe = ev.type === "partial_exit" ? partialEvalById.get(ev.id) : undefined;
                    const canTagReason = canEdit && (ev.type === "sl_move" || ev.type === "partial_exit");
                    const isEditing = editingId === ev.id;
                    const chips = ev.type === "partial_exit" ? PARTIAL_EXIT_REASONS : SL_MOVE_REASONS;
                    const reasonText = [reasonLabelFor(ev.type, ev.reasonKey), ev.reasonNote]
                      .filter(Boolean)
                      .join(" · ");

                    const detailBits: string[] = [];
                    if (ev.type === "entry") {
                      if (ev.qty != null) detailBits.push(`Qty ${ev.qty}`);
                      if (ev.initialSl != null) detailBits.push(`SL ${ev.initialSl}`);
                      if (ev.initialTp != null) detailBits.push(`TP ${ev.initialTp}`);
                      if (ev.initialRiskDollars != null) detailBits.push(`Risk ${sym}${ev.initialRiskDollars}`);
                    } else if (ev.type === "sl_move") {
                      if (ev.oldPrice != null) detailBits.push(`${ev.oldPrice} → ${ev.price}`);
                      if (ev.distanceMoved != null) detailBits.push(`Δ ${ev.distanceMoved} pts`);
                      if (ev.gapToMarket != null) detailBits.push(`Gap ${ev.gapToMarket} pts`);
                      const dur = fmtMs(ev.msSincePrev ?? ev.msSinceEntry);
                      if (dur) detailBits.push(`+${dur}`);
                    } else if (ev.type === "sl_cancel") {
                      if (ev.oldPrice != null) detailBits.push(`Was ${ev.oldPrice}`);
                    } else if (ev.type === "tp_move") {
                      if (ev.oldPrice != null) detailBits.push(`${ev.oldPrice} → ${ev.price}`);
                    } else if (ev.type === "tp_cancel") {
                      if (ev.oldPrice != null) detailBits.push(`Was ${ev.oldPrice}`);
                    } else if (ev.type === "partial_exit") {
                      if (pe?.positionPct != null) detailBits.push(`${pe.positionPct}% of pos`);
                      if (ev.realizedPnl != null) detailBits.push(fmtSigned(ev.realizedPnl, sym));
                      if (ev.rAtTime != null) detailBits.push(fmtSigned(ev.rAtTime, "", "R"));
                      if (ev.remainingQty != null) detailBits.push(`${ev.remainingQty} left`);
                      if (pe?.msToFinalExit != null) detailBits.push(`${fmtMs(pe.msToFinalExit)} to exit`);
                      if (pe?.ifHeldToFinalExit) {
                        detailBits.push(`vs exit ${fmtSigned(pe.ifHeldToFinalExit.netEffectDollars, sym)}`);
                      }
                      if (pe?.ifHeldToTp) {
                        detailBits.push(`vs TP ${fmtSigned(pe.ifHeldToTp.netEffectDollars, sym)}`);
                      }
                      if (pe?.ifStoppedAtSl) {
                        detailBits.push(`vs SL ${fmtSigned(pe.ifStoppedAtSl.netEffectDollars, sym)}`);
                      }
                      if (pe?.leftOnTableDollars != null && pe.leftOnTableDollars > 0) {
                        detailBits.push(`${sym}${Math.round(pe.leftOnTableDollars)} left`);
                      }
                    } else if (ev.type === "final_exit") {
                      if (ev.realizedPnl != null) detailBits.push(fmtSigned(ev.realizedPnl, sym));
                    }

                    return (
                      <li
                        key={ev.id}
                        className="rounded-xl border border-line-soft bg-surface/70 px-3 py-2.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="num text-[11.5px] text-faint">{ev.nyTime}</span>
                            <span className="truncate text-[13px] font-medium text-ink">{eventLabel(ev)}</span>
                          </div>
                          <span className="num shrink-0 text-[13px] font-semibold text-ink">{ev.price}</span>
                        </div>
                        {detailBits.length > 0 && (
                          <p className="num mt-1 text-[11.5px] text-muted">{detailBits.join(" · ")}</p>
                        )}

                        {reasonText && !isEditing && (
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-full bg-gold/12 px-2 py-0.5 text-[11px] font-medium text-gold">
                              {reasonText}
                            </span>
                            {canTagReason && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(ev.id);
                                  setDraftNote(ev.reasonNote ?? "");
                                }}
                                className="text-[11px] text-faint hover:text-gold"
                              >
                                Edit
                              </button>
                            )}
                          </div>
                        )}

                        {!reasonText && canTagReason && !isEditing && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(ev.id);
                              setDraftNote("");
                            }}
                            className="mt-1.5 text-[11.5px] font-medium text-gold hover:underline"
                          >
                            + Add reason
                          </button>
                        )}

                        {isEditing && (
                          <div className="mt-2 space-y-2 border-t border-line-soft pt-2">
                            <div className="flex flex-wrap gap-1.5">
                              {chips.map((c) => {
                                const picked = ev.reasonKey === c.key;
                                return (
                                  <button
                                    key={c.key}
                                    type="button"
                                    onClick={() => void saveReason(ev, picked ? null : c.key, draftNote || ev.reasonNote || null)}
                                    className={cn(
                                      "rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors",
                                      picked
                                        ? "border-gold bg-gold text-on-gold"
                                        : "border-line bg-raised text-ink hover:border-gold/50 hover:text-gold",
                                    )}
                                  >
                                    {c.label}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={draftNote}
                                onChange={(e) => setDraftNote(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") {
                                    e.preventDefault();
                                    void saveReason(ev, ev.reasonKey ?? null, draftNote);
                                  } else if (e.key === "Escape") {
                                    setEditingId(null);
                                  }
                                }}
                                placeholder="Short note…"
                                className="h-7 min-w-0 flex-1 rounded-lg border border-line bg-canvas px-2.5 text-[12px] text-ink outline-none focus:border-gold/60"
                              />
                              <button
                                type="button"
                                onClick={() => void saveReason(ev, ev.reasonKey ?? null, draftNote)}
                                className="h-7 rounded-lg bg-gold px-2.5 text-[11.5px] font-semibold text-on-gold"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="h-7 px-1.5 text-[11.5px] text-muted hover:text-ink"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}

              {/* Optional post-exit candle backfill when live window wasn't captured */}
              {canEdit && !metrics.postExitContinuation && entry.instrument && (
                <div className="flex items-center justify-between pt-1">
                  <span className="text-[11.5px] text-faint">No post-exit samples yet</span>
                  <button
                    type="button"
                    disabled={backfilling}
                    onClick={() => void backfillPostExit()}
                    className="rounded-full border border-line bg-surface px-3 py-1 text-[11.5px] font-medium text-gold transition-colors hover:border-gold/50 disabled:opacity-50"
                  >
                    {backfilling ? "Loading…" : "Backfill 30m"}
                  </button>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
