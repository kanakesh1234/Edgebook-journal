"use client";

import { useMemo, useState } from "react";
import { haptic } from "@/lib/haptics";
import { toast } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/button";
import { Avatar, Icon } from "./primitives";

export interface CommentLinkItem {
  url: string;
  label?: string;
}

export interface TradeCommentItem {
  id: string;
  entryId: string;
  authorHandle: string;
  authorName: string;
  body: string;
  links: CommentLinkItem[];
  createdAt: number;
  isMine: boolean;
}

const URL_SPLIT_RE = /(https?:\/\/[^\s<>"{}|\\^`[\]]+)/gi;

function safeHttpUrl(raw: string): string | null {
  try {
    const cleaned = raw.trim().replace(/[),.!?]+$/, "");
    const u = new URL(cleaned);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.toString();
  } catch {
    return null;
  }
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function formatAgo(ts: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 45) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(ts).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function CommentText({ text }: { text: string }) {
  const parts = useMemo(() => text.split(URL_SPLIT_RE), [text]);
  return (
    <p className="mt-1 whitespace-pre-wrap break-words text-[13.5px] leading-[1.48] text-ink">
      {parts.map((part, idx) => {
        if (/^https?:\/\//i.test(part)) {
          const href = safeHttpUrl(part);
          if (href) {
            return (
              <a
                key={idx}
                href={href}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="font-medium text-gold-deep underline decoration-gold/45 underline-offset-2 hover:opacity-80 dark:text-gold"
              >
                {part}
              </a>
            );
          }
        }
        return <span key={idx}>{part}</span>;
      })}
    </p>
  );
}

/**
 * Comments & verified http(s) links thread used inside both Friends shared journal
 * and the owner's own Journal detail view.
 */
export function TradeCommentsPanel({
  ownerHandle,
  entryId,
  comments,
  isOwner = false,
  onAdded,
  onDeleted,
}: {
  ownerHandle: string;
  entryId: string;
  comments: TradeCommentItem[];
  isOwner?: boolean;
  onAdded: (comment: TradeCommentItem) => void;
  onDeleted: (commentId: string) => void;
}) {
  const [body, setBody] = useState("");
  const [showLinkInput, setShowLinkInput] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [posting, setPosting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const thread = useMemo(
    () => comments.filter((c) => c.entryId === entryId),
    [comments, entryId],
  );

  const postComment = async () => {
    const cleanBody = body.trim();
    const rawLink = linkUrl.trim();
    const validExtraUrl = rawLink ? safeHttpUrl(rawLink.startsWith("http") ? rawLink : `https://${rawLink}`) : null;
    if (rawLink && !validExtraUrl) {
      toast.error("Invalid link", "Use a valid http:// or https:// URL.");
      return;
    }
    if (!cleanBody && !validExtraUrl) return;

    setPosting(true);
    try {
      const res = await fetch("/api/friends/comments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: ownerHandle,
          entryId,
          body: cleanBody,
          links: validExtraUrl
            ? [{ url: validExtraUrl, ...(linkLabel.trim() ? { label: linkLabel.trim() } : {}) }]
            : [],
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: TradeCommentItem; error?: string };
      if (!res.ok || !data.comment) {
        toast.error("Couldn't post comment", data.error === "rate_limited" ? "Posting too fast — wait a moment." : undefined);
        return;
      }
      haptic.success();
      onAdded(data.comment);
      setBody("");
      setLinkUrl("");
      setLinkLabel("");
      setShowLinkInput(false);
    } catch {
      toast.error("Couldn't post comment", "Check your connection and try again.");
    } finally {
      setPosting(false);
    }
  };

  const removeComment = async (commentId: string) => {
    setDeletingId(commentId);
    try {
      const res = await fetch(
        `/api/friends/comments?handle=${encodeURIComponent(ownerHandle)}&commentId=${encodeURIComponent(commentId)}`,
        { method: "DELETE" },
      );
      if (!res.ok) {
        toast.error("Couldn't delete comment");
        return;
      }
      haptic.selection();
      onDeleted(commentId);
    } catch {
      toast.error("Couldn't delete comment");
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section aria-label="Comments and links" className="space-y-3">
      <div className="flex items-center justify-between px-0.5">
        <h3 className="text-[13px] font-medium text-muted">
          Comments &amp; links {thread.length > 0 ? `· ${thread.length}` : ""}
        </h3>
      </div>

      {thread.length > 0 ? (
        <ul className="space-y-2.5">
          {thread.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-surface/70 p-3">
              <div className="flex items-start gap-2.5">
                <Avatar name={c.authorName} seed={c.authorHandle} size={28} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[12.5px] font-semibold text-ink">
                      {c.authorName}{" "}
                      <span className="font-normal text-faint">@{c.authorHandle}</span>
                      <span className="ml-1.5 font-normal text-faint">· {formatAgo(c.createdAt)}</span>
                    </p>
                    {(c.isMine || isOwner) && (
                      <button
                        type="button"
                        onClick={() => void removeComment(c.id)}
                        disabled={deletingId === c.id}
                        aria-label="Delete comment"
                        className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-faint transition-colors hover:bg-ink/[0.08] hover:text-loss"
                      >
                        {deletingId === c.id ? <Spinner className="h-3 w-3" /> : <Icon.Xmark className="h-3.5 w-3.5" />}
                      </button>
                    )}
                  </div>
                  {c.body && <CommentText text={c.body} />}
                  {c.links.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {c.links.map((lk) => {
                        const safe = safeHttpUrl(lk.url);
                        if (!safe) return null;
                        return (
                          <a
                            key={safe}
                            href={safe}
                            target="_blank"
                            rel="noopener noreferrer nofollow"
                            className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-gold/30 bg-gold/[0.08] px-2.5 py-1 text-[12px] font-medium text-gold-deep transition-opacity hover:opacity-80 dark:text-gold"
                          >
                            <span className="truncate">{lk.label || hostOf(safe)}</span>
                            <span aria-hidden>↗</span>
                          </a>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-2xl border border-dashed border-line px-3.5 py-3 text-[12.5px] text-faint">
          No comments yet — share feedback or drop a TradingView chart link below.
        </p>
      )}

      <div className="rounded-2xl border border-line bg-surface/80 p-3 space-y-2.5">
        <textarea
          rows={2}
          maxLength={2000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void postComment();
            }
          }}
          placeholder="Write a comment or paste any https:// link…"
          className="w-full resize-none border-0 bg-transparent p-0 text-[13.5px] leading-snug text-ink outline-none placeholder:text-faint"
        />

        {showLinkInput && (
          <div className="grid grid-cols-1 gap-2 rounded-xl border border-line-soft bg-raised/70 p-2.5 sm:grid-cols-[1.4fr_1fr]">
            <input
              type="url"
              value={linkUrl}
              onChange={(e) => setLinkUrl(e.target.value)}
              placeholder="https://www.tradingview.com/x/…"
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-gold/55"
            />
            <input
              type="text"
              maxLength={80}
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Link label (optional)"
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12.5px] text-ink outline-none focus:border-gold/55"
            />
          </div>
        )}

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => setShowLinkInput((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-medium text-muted transition-colors hover:bg-ink/[0.06] hover:text-ink"
          >
            <Icon.Plus className="h-3.5 w-3.5" />
            {showLinkInput ? "Hide link" : "Attach link"}
          </button>
          <button
            type="button"
            disabled={posting || (!body.trim() && !linkUrl.trim())}
            onClick={() => void postComment()}
            className="inline-flex items-center gap-1.5 rounded-full bg-gold-strong px-3.5 py-1.5 text-[12.5px] font-semibold text-on-gold transition-opacity disabled:opacity-40"
          >
            {posting ? <Spinner className="h-3.5 w-3.5" /> : null}
            Post
          </button>
        </div>
      </div>
    </section>
  );
}
