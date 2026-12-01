/* SERVER-ONLY module — persistent comments + validated links on friends' shared Drive trades. */

import { randomBytes } from "node:crypto";
import { readMetaJson, updateMetaJson } from "./admin-drive";

const STORE_FILE = "friend-comments.json";
const CACHE_TTL_MS = 20_000;
const URL_IN_TEXT_RE = /\bhttps?:\/\/[^\s<>"{}|\\^`[\]]+/gi;

export interface CommentLink {
  url: string;
  label?: string;
}

export interface StoredComment {
  id: string;
  ownerEmail: string;
  entryId: string;
  authorEmail: string;
  authorHandle: string;
  authorName: string;
  body: string;
  links: CommentLink[];
  createdAt: number;
}

export interface PublicTradeComment {
  id: string;
  entryId: string;
  authorHandle: string;
  authorName: string;
  body: string;
  links: CommentLink[];
  createdAt: number;
  isMine: boolean;
}

type CommentStore = Record<string, StoredComment[]>;

let commentsCache: { at: number; data: CommentStore } | null = null;
let commentsInflight: Promise<CommentStore> | null = null;

async function readAll(): Promise<CommentStore> {
  if (commentsCache && Date.now() - commentsCache.at < CACHE_TTL_MS) {
    return commentsCache.data;
  }
  if (commentsInflight) return commentsInflight;
  commentsInflight = readMetaJson<CommentStore>(STORE_FILE, {})
    .then((data) => {
      commentsCache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      commentsInflight = null;
    });
  return commentsInflight;
}

async function updateComments<R>(
  fn: (store: CommentStore) => { next?: CommentStore; result: R } | Promise<{ next?: CommentStore; result: R }>,
): Promise<R> {
  return updateMetaJson<CommentStore, R>(STORE_FILE, {}, async (store) => {
    const out = await fn(store);
    if (out.next !== undefined) {
      commentsCache = { at: Date.now(), data: out.next };
    }
    return out;
  });
}

/** Validate strictly http/https links and merge explicit attachments + inline URLs from body. */
export function sanitizeCommentLinks(rawLinks: unknown, body: string): CommentLink[] {
  const seen = new Set<string>();
  const clean: CommentLink[] = [];

  const pushUrl = (rawUrl: string, rawLabel?: unknown) => {
    if (clean.length >= 6) return;
    const trimmed = rawUrl.trim().replace(/[),.!?]+$/, "");
    if (!trimmed || trimmed.length > 500) return;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
      const href = parsed.toString();
      if (seen.has(href)) return;
      seen.add(href);
      const label = typeof rawLabel === "string" ? rawLabel.trim().slice(0, 80) : undefined;
      clean.push(label ? { url: href, label } : { url: href });
    } catch {
      /* invalid URL */
    }
  };

  if (Array.isArray(rawLinks)) {
    for (const item of rawLinks.slice(0, 6)) {
      if (item && typeof item === "object") {
        const rec = item as { url?: unknown; label?: unknown };
        if (typeof rec.url === "string") pushUrl(rec.url, rec.label);
      } else if (typeof item === "string") {
        pushUrl(item);
      }
    }
  }

  for (const match of body.matchAll(URL_IN_TEXT_RE)) {
    pushUrl(match[0]);
  }
  return clean;
}

function toPublic(c: StoredComment, viewerEmail: string): PublicTradeComment {
  return {
    id: c.id,
    entryId: c.entryId,
    authorHandle: c.authorHandle,
    authorName: c.authorName,
    body: c.body,
    links: c.links,
    createdAt: c.createdAt,
    isMine: c.authorEmail.toLowerCase() === viewerEmail.toLowerCase(),
  };
}

export async function listCommentsForOwner(
  ownerEmail: string,
  viewerEmail: string,
  entryId?: string,
): Promise<PublicTradeComment[]> {
  const store = await readAll();
  const list = store[ownerEmail.toLowerCase()] ?? [];
  const filtered = entryId ? list.filter((c) => c.entryId === entryId) : list;
  return filtered
    .slice()
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((c) => toPublic(c, viewerEmail));
}

export async function addComment(args: {
  ownerEmail: string;
  entryId: string;
  authorEmail: string;
  authorHandle: string;
  authorName: string;
  body: string;
  links?: unknown;
}): Promise<PublicTradeComment | null> {
  const cleanBody = args.body.trim().slice(0, 2000);
  const cleanLinks = sanitizeCommentLinks(args.links, cleanBody);
  if (!cleanBody && cleanLinks.length === 0) return null;

  const ownerKey = args.ownerEmail.toLowerCase();
  const safeName = args.authorName.trim().split(/\s+/)[0]?.replace(/@.*/, "") || args.authorHandle || "Trader";
  const record: StoredComment = {
    id: `fc-${Date.now().toString(36)}-${randomBytes(4).toString("hex")}`,
    ownerEmail: ownerKey,
    entryId: args.entryId.trim().slice(0, 80) || "general",
    authorEmail: args.authorEmail.toLowerCase(),
    authorHandle: args.authorHandle,
    authorName: safeName.slice(0, 40),
    body: cleanBody,
    links: cleanLinks,
    createdAt: Date.now(),
  };

  return updateComments<PublicTradeComment>((store) => {
    const existing = store[ownerKey] ?? [];
    const nextList = [...existing, record].slice(-500);
    return {
      next: { ...store, [ownerKey]: nextList },
      result: toPublic(record, args.authorEmail),
    };
  });
}

export async function deleteComment(args: {
  ownerEmail: string;
  commentId: string;
  actorEmail: string;
}): Promise<boolean> {
  const ownerKey = args.ownerEmail.toLowerCase();
  const actorLower = args.actorEmail.toLowerCase();
  return updateComments<boolean>((store) => {
    const existing = store[ownerKey] ?? [];
    const target = existing.find((c) => c.id === args.commentId);
    if (!target) return { result: false };
    if (target.authorEmail.toLowerCase() !== actorLower && ownerKey !== actorLower) {
      return { result: false };
    }
    const nextList = existing.filter((c) => c.id !== args.commentId);
    return {
      next: { ...store, [ownerKey]: nextList },
      result: true,
    };
  });
}
