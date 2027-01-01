"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { CurrencyCode, JournalEntry } from "@/lib/types";
import { formatDateMedium, formatSignedMoney } from "@/lib/format";
import { PeakProfitSummary, StopTrailSummary } from "@/components/journal/stop-trail-card";
import { Icon } from "./primitives";
import { TradeCommentsPanel, type TradeCommentItem } from "./trade-comments";

interface SharedPlanSummary {
  id: string;
  date: string;
  instrument?: string;
  playbookName?: string;
  thesis?: string;
  drawOnLiquidity?: string;
}

interface FriendJournalResponse {
  handle: string;
  displayName: string;
  isSelf: boolean;
  currency: CurrencyCode;
  startingEquity: number;
  entries: JournalEntry[];
  plans: SharedPlanSummary[];
  comments: TradeCommentItem[];
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; data: FriendJournalResponse }
  | { status: "error"; code: string };

const journalCache = new Map<string, { at: number; data: FriendJournalResponse }>();
const FRESH_MS = 25_000;

export function FriendJournalView({
  handle,
  displayName,
  active,
}: {
  handle: string;
  displayName: string;
  active: boolean;
}) {
  const [state, setState] = useState<LoadState>(() => {
    const c = journalCache.get(handle);
    return c ? { status: "ready", data: c.data } : { status: "loading" };
  });
  const [nonce, setNonce] = useState(0);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [videoMuted, setVideoMuted] = useState(false);
  const [loadedVideos, setLoadedVideos] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setSelectedId(null);
    setLoadedVideos({});
  }, [handle]);

  useEffect(() => {
    setLoadedVideos({});
  }, [selectedId]);

  const loadJournal = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch(`/api/friends/journal?handle=${encodeURIComponent(handle)}`, {
        cache: "no-store",
        signal,
      });
      const d = (await res.json().catch(() => ({}))) as Partial<FriendJournalResponse> & { error?: string };
      if (!res.ok || !Array.isArray(d.entries)) {
        throw new Error(typeof d.error === "string" ? d.error : res.status === 401 ? "not_logged_in" : "unknown");
      }
      const data = d as FriendJournalResponse;
      journalCache.set(handle, { at: Date.now(), data });
      setState({ status: "ready", data });
    } catch (err) {
      if (signal?.aborted) return;
      const code = err instanceof TypeError ? "network" : err instanceof Error ? err.message : "unknown";
      setState((s) => (s.status === "ready" ? s : { status: "error", code }));
    }
  }, [handle]);

  useEffect(() => {
    if (!active) return;
    const cached = journalCache.get(handle);
    if (cached && nonce === 0) {
      setState({ status: "ready", data: cached.data });
      if (Date.now() - cached.at < FRESH_MS) return;
    } else {
      setState((s) => (s.status === "ready" ? s : { status: "loading" }));
    }
    const ctl = new AbortController();
    void loadJournal(ctl.signal);
    return () => ctl.abort();
  }, [active, handle, nonce, loadJournal]);

  const handleCommentAdded = (comment: TradeCommentItem) => {
    setState((prev) => {
      if (prev.status !== "ready") return prev;
      const nextData = { ...prev.data, comments: [...prev.data.comments, comment] };
      journalCache.set(handle, { at: Date.now(), data: nextData });
      return { status: "ready", data: nextData };
    });
  };

  const handleCommentDeleted = (commentId: string) => {
    setState((prev) => {
      if (prev.status !== "ready") return prev;
      const nextData = { ...prev.data, comments: prev.data.comments.filter((c) => c.id !== commentId) };
      journalCache.set(handle, { at: Date.now(), data: nextData });
      return { status: "ready", data: nextData };
    });
  };

  const selectedEntry = useMemo(
    () => (state.status === "ready" && selectedId ? state.data.entries.find((e) => e.id === selectedId) ?? null : null),
    [state, selectedId],
  );

  const selectedPlan = useMemo(() => {
    if (state.status !== "ready" || !selectedEntry?.planId) return null;
    return state.data.plans.find((p) => p.id === selectedEntry.planId) ?? null;
  }, [state, selectedEntry]);

  if (state.status === "loading") {
    return (
      <div style={{ padding: "12px 20px 28px", display: "grid", gap: 12 }} aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="fr-skel fr-squircle" style={{ height: 74, borderRadius: 14, animationDelay: `${i * 70}ms` }} />
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    const title =
      state.code === "sharing_disabled"
        ? `${displayName} hasn't shared Drive data`
        : state.code === "not_friends"
          ? "Not connected"
          : "Couldn't load shared Drive data";
    const body =
      state.code === "sharing_disabled"
        ? "They can turn on Drive journal sharing from their Friends tab anytime."
        : state.code === "not_friends"
          ? "Accept each other via Connection ID to view shared Drive trades and comment."
          : "Check your connection and try again.";
    return (
      <div style={{ padding: "28px 24px 36px", textAlign: "center" }}>
        <p className="fr-headline" style={{ color: "var(--ink)" }}>{title}</p>
        <p className="fr-subhead" style={{ color: "var(--muted)", marginTop: 4 }}>{body}</p>
        {state.code !== "sharing_disabled" && state.code !== "not_friends" && (
          <button type="button" className="fr-capsule" style={{ marginTop: 14 }} onClick={() => setNonce((n) => n + 1)}>
            <Icon.Refresh className="h-4 w-4" /> Try again
          </button>
        )}
      </div>
    );
  }

  const { entries, comments, currency, isSelf } = state.data;

  if (selectedEntry) {
    const sym = currency;
    const vids = selectedEntry.videos ?? [];
    const imgs = selectedEntry.images ?? [];
    const prices: [string, string][] = [
      selectedEntry.entryPrice != null ? ["Entry", String(selectedEntry.entryPrice)] : null,
      selectedEntry.exitPrice != null ? ["Exit", String(selectedEntry.exitPrice)] : null,
      selectedEntry.stopLoss != null ? ["Stop loss", String(selectedEntry.stopLoss)] : null,
      selectedEntry.takeProfit != null ? ["Take profit", String(selectedEntry.takeProfit)] : null,
      selectedEntry.rr != null ? ["R : R", `${selectedEntry.rr}R`] : null,
      selectedEntry.quantity != null ? ["Qty", String(selectedEntry.quantity)] : null,
    ].filter((x): x is [string, string] => x !== null);

    return (
      <div style={{ padding: "6px 20px 26px", display: "grid", gap: 16 }}>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[13px] font-medium text-gold-deep hover:bg-ink/[0.05] dark:text-gold"
          >
            <Icon.ChevronLeft className="h-4 w-4" /> All trades
          </button>
          <span className="text-[12px] text-faint">
            {formatDateMedium(selectedEntry.date)}
            {selectedEntry.entryTime ? ` · ${selectedEntry.entryTime}${selectedEntry.exitTime ? `–${selectedEntry.exitTime}` : ""} NY` : ""}
          </span>
        </div>

        <div className="rounded-2xl border border-line bg-surface/60 p-4">
          <div className="flex items-baseline justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h3 className="text-[18px] font-semibold tracking-tight text-ink">{selectedEntry.instrument}</h3>
                {selectedEntry.direction && (
                  <span className="rounded-full bg-ink/[0.07] px-2 py-0.5 text-[11px] font-semibold uppercase text-muted">
                    {selectedEntry.direction}
                  </span>
                )}
              </div>
              {selectedEntry.setup && (
                <p className="mt-0.5 text-[12.5px] text-muted">{selectedEntry.setup}</p>
              )}
            </div>
            <p className={`num text-[22px] font-bold tracking-tight ${selectedEntry.pnl > 0 ? "text-profit" : selectedEntry.pnl < 0 ? "text-loss" : "text-ink"}`}>
              {formatSignedMoney(selectedEntry.pnl, sym)}
            </p>
          </div>

          {prices.length > 0 && (
            <dl className="mt-4 grid grid-cols-3 gap-x-3 gap-y-2.5 border-t border-line-soft pt-3 sm:grid-cols-6">
              {prices.map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px] text-faint">{k}</dt>
                  <dd className="num text-[14px] font-semibold text-ink">{v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>

        {(vids.length > 0 || imgs.length > 0) && (
          <div className="space-y-2.5">
            {vids.map((v) => (
              <div key={v.id} className="overflow-hidden rounded-2xl border border-line bg-black">
                {loadedVideos[v.id] ? (
                  <div className="relative">
                    <video
                      src={`/api/friends/media/video/${encodeURIComponent(v.id)}?handle=${encodeURIComponent(handle)}`}
                      controls
                      playsInline
                      preload="none"
                      muted={videoMuted}
                      className="max-h-[300px] w-full object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setVideoMuted((m) => !m)}
                      className="absolute left-2.5 top-2.5 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur"
                    >
                      {videoMuted ? "Muted" : "Sound"}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3 bg-surface/90 px-4 py-3">
                    <div className="min-w-0">
                      <p className="truncate text-[13px] font-medium text-ink">{v.name || "Saved recording"}</p>
                      <p className="text-[11.5px] text-muted">Load recording on demand</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setLoadedVideos((prev) => ({ ...prev, [v.id]: true }))}
                      className="shrink-0 rounded-full bg-gold-strong px-3.5 py-1.5 text-[12px] font-semibold text-on-gold transition-opacity hover:opacity-90"
                    >
                      Play recording
                    </button>
                  </div>
                )}
              </div>
            ))}
            {imgs.length > 0 && (
              <div className={`grid gap-2 ${imgs.length > 1 ? "grid-cols-2" : "grid-cols-1"}`}>
                {imgs.map((im) => {
                  const src = `/api/friends/media/image/${encodeURIComponent(im.id)}?handle=${encodeURIComponent(handle)}`;
                  return (
                    <a
                      key={im.id}
                      href={src}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block overflow-hidden rounded-2xl border border-line bg-black/5"
                    >
                      <img src={src} alt={im.name || "Trade chart"} className="max-h-[260px] w-full object-cover" />
                    </a>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {selectedEntry.stopAdjustments && selectedEntry.stopAdjustments.length > 0 && (
          <StopTrailSummary
            adjustments={selectedEntry.stopAdjustments}
            direction={selectedEntry.direction}
            entryPrice={selectedEntry.entryPrice ?? null}
          />
        )}

        {(selectedEntry.maxProfit != null || (selectedEntry.maxLoss != null && selectedEntry.maxLoss > 0) || selectedEntry.exitReason || selectedEntry.profitLeftReason) && (
          <PeakProfitSummary entry={selectedEntry} />
        )}

        {(selectedPlan?.thesis || selectedEntry.notes || selectedEntry.reflection?.lesson) && (
          <div className="space-y-2 rounded-2xl border border-line bg-surface/60 p-3.5 text-[13px] leading-relaxed text-ink">
            {selectedPlan?.thesis && (
              <p><span className="font-semibold text-muted">Plan: </span>{selectedPlan.thesis}</p>
            )}
            {selectedEntry.notes && (
              <p className="whitespace-pre-wrap"><span className="font-semibold text-muted">Notes: </span>{selectedEntry.notes}</p>
            )}
            {selectedEntry.reflection?.lesson && (
              <p><span className="font-semibold text-muted">Lesson: </span>{selectedEntry.reflection.lesson}</p>
            )}
          </div>
        )}

        <TradeCommentsPanel
          ownerHandle={handle}
          entryId={selectedEntry.id}
          comments={comments}
          isOwner={isSelf}
          onAdded={handleCommentAdded}
          onDeleted={handleCommentDeleted}
        />
      </div>
    );
  }

  return (
    <div style={{ padding: "6px 20px 26px", display: "grid", gap: 16 }}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[12.5px] text-muted">
          {entries.length} {entries.length === 1 ? "trade" : "trades"} synced on Drive
        </p>
        <button
          type="button"
          onClick={() => void loadJournal()}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-muted hover:bg-ink/[0.06] hover:text-ink"
        >
          <Icon.Refresh className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line p-6 text-center">
          <p className="text-[14px] font-medium text-ink">No trades synced yet</p>
          <p className="mt-1 text-[12.5px] text-faint">Trades saved to Google Drive will appear here automatically.</p>
        </div>
      ) : (
        <ul className="divide-y divide-line-soft overflow-hidden rounded-2xl border border-line bg-surface/60">
          {entries.slice(0, 60).map((e) => {
            const count = comments.filter((c) => c.entryId === e.id).length;
            const mediaCount = (e.images?.length ?? 0) + (e.videos?.length ?? 0);
            return (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(e.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-ink/[0.03]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[14.5px] font-semibold text-ink">{e.instrument}</span>
                      {e.direction && (
                        <span className="rounded-full bg-ink/[0.07] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-muted">
                          {e.direction}
                        </span>
                      )}
                      {e.setup && <span className="truncate text-[12px] text-muted">· {e.setup}</span>}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-faint">
                      {formatDateMedium(e.date)}
                      {e.entryTime ? ` · ${e.entryTime} NY` : ""}
                      {mediaCount > 0 ? ` · ${mediaCount} media` : ""}
                      {count > 0 ? ` · ${count} ${count === 1 ? "comment" : "comments"}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`num text-[14.5px] font-semibold ${e.pnl > 0 ? "text-profit" : e.pnl < 0 ? "text-loss" : "text-ink"}`}>
                      {formatSignedMoney(e.pnl, currency)}
                    </span>
                    <Icon.ChevronRight className="h-4 w-4 text-faint" />
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <TradeCommentsPanel
        ownerHandle={handle}
        entryId="general"
        comments={comments}
        isOwner={isSelf}
        onAdded={handleCommentAdded}
        onDeleted={handleCommentDeleted}
      />
    </div>
  );
}
