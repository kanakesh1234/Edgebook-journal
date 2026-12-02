"use client";

import { formatNyParts } from "./format";
import { clearAllDraftCaches, invalidatePrefetchJournal } from "./services/storage";
import { setThemeChoice, type ThemeChoice } from "./theme";
import type { TradingViewSnapshot } from "./stop-trail";

/**
 * Runtime bridge for `/embed/plan-trade` running inside the macOS Safari
 * Quick Plan floating iframe over TradingView.
 *
 * Responsibilities (zero effect on normal Edgebook pages):
 *  1. Accepts an HMAC-sealed session token via `#eb_token=...` or trusted
 *     parent `postMessage` and strips fragments from the URL immediately.
 *  2. Attaches `Authorization: Bearer <token>` on same-origin `/api/*` requests
 *     so Google Drive sync, session checks and AI endpoints work even when
 *     Safari ITP blocks cross-origin cookies inside the TradingView iframe.
 *  3. Syncs light/dark theme preferences from the user's Edgebook website state.
 *  4. Delivers clean TradingView screenshots captured by the Safari extension
 *     directly into PlanTradeFlow's attachment pipeline.
 */

type ScreenshotHandler = (file: File) => void;
type VideoHandler = (file: File, meta?: { durationSec?: number; recordedAt?: number }) => void;
type TvSnapshotHandler = (snap: TradingViewSnapshot) => void;
type RecorderStateHandler = (state: { active: boolean; elapsedSec: number }) => void;
type TokenChangeHandler = (token: string | null) => void;

let _initialized = false;
let _embedToken: string | null = null;
let _fetchPatched = false;
const _screenshotHandlers = new Set<ScreenshotHandler>();
const _videoHandlers = new Set<VideoHandler>();
const _tvHandlers = new Set<TvSnapshotHandler>();
const _recorderHandlers = new Set<RecorderStateHandler>();
const _tokenHandlers = new Set<TokenChangeHandler>();
const _queuedScreenshots: File[] = [];
const _queuedVideos: Array<{ file: File; meta?: { durationSec?: number; recordedAt?: number } }> = [];
let _latestTvSnapshot: TradingViewSnapshot | null = null;
let _activeJournalSessionId: string | null = null;
let _recorderState: { active: boolean; elapsedSec: number } = { active: false, elapsedSec: 0 };
const EMBED_TOKEN_STORAGE_KEY = "edgebook:embed:session";

function readSessionToken(): string | null {
  try {
    const raw = window.sessionStorage.getItem(EMBED_TOKEN_STORAGE_KEY);
    return raw && raw.trim().length > 10 ? raw.trim() : null;
  } catch {
    return null;
  }
}

function writeSessionToken(token: string | null): void {
  try {
    if (token) window.sessionStorage.setItem(EMBED_TOKEN_STORAGE_KEY, token);
    else window.sessionStorage.removeItem(EMBED_TOKEN_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

function isTrustedParentOrigin(origin: string): boolean {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.protocol === "https:") {
      return (
        u.hostname === "tradingview.com" ||
        u.hostname.endsWith(".tradingview.com") ||
        u.hostname === "edgebook-journal.vercel.app"
      );
    }
    if (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getEmbedToken(): string | null {
  return _embedToken;
}

export function setEmbedToken(token: string | null): void {
  const clean = token && token.trim().length > 10 ? token.trim() : null;
  writeSessionToken(clean);
  if (_embedToken === clean) return;
  _embedToken = clean;
  invalidatePrefetchJournal();
  _tokenHandlers.forEach((fn) => fn(_embedToken));
}

export function requestEmbedTokenRefresh(timeoutMs = 2_000): Promise<boolean> {
  if (typeof window === "undefined" || window.parent === window) return Promise.resolve(false);
  return new Promise<boolean>((resolve) => {
    const prev = _embedToken;
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsub();
      resolve(ok);
    };
    const timer = window.setTimeout(() => finish(Boolean(_embedToken && _embedToken !== prev)), timeoutMs);
    const unsub = subscribeEmbedToken((next) => {
      if (next && next !== prev) finish(true);
    });
    postToEmbedHost("edgebook:request-session");
  });
}

export function subscribeEmbedToken(fn: TokenChangeHandler): () => void {
  _tokenHandlers.add(fn);
  return () => {
    _tokenHandlers.delete(fn);
  };
}

export function subscribeEmbedScreenshots(fn: ScreenshotHandler): () => void {
  _screenshotHandlers.add(fn);
  // Flush any screenshot captured just before PlanTradeFlow mounted/opened
  while (_queuedScreenshots.length > 0) {
    const f = _queuedScreenshots.shift();
    if (f) fn(f);
  }
  return () => {
    _screenshotHandlers.delete(fn);
  };
}

export function subscribeEmbedVideos(fn: VideoHandler): () => void {
  _videoHandlers.add(fn);
  while (_queuedVideos.length > 0) {
    const item = _queuedVideos.shift();
    if (item) fn(item.file, item.meta);
  }
  return () => {
    _videoHandlers.delete(fn);
  };
}

/** Stop an active extension screen recording and wait for the finalized File. */
export function stopAndWaitForEmbedVideo(
  timeoutMs = 6000,
): Promise<{ file: File; meta?: { durationSec?: number; recordedAt?: number } } | null> {
  if (typeof window === "undefined" || window.parent === window) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (res: { file: File; meta?: { durationSec?: number; recordedAt?: number } } | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      unsub();
      resolve(res);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    const handler: VideoHandler = (file, meta) => finish({ file, meta });
    _videoHandlers.add(handler);
    const unsub = () => _videoHandlers.delete(handler);
    postToEmbedHost("edgebook:stop-recording-for-finish");
  });
}

export function subscribeEmbedTvSnapshot(fn: TvSnapshotHandler): () => void {
  _tvHandlers.add(fn);
  if (_latestTvSnapshot) fn(_latestTvSnapshot);
  return () => {
    _tvHandlers.delete(fn);
  };
}

export function getLatestTvSnapshot(): TradingViewSnapshot | null {
  return _latestTvSnapshot;
}

export function setActiveEmbedJournalSession(sessionId: string | null): void {
  _activeJournalSessionId = sessionId;
}

export function clearLatestTvSnapshot(): void {
  _latestTvSnapshot = null;
  _queuedScreenshots.length = 0;
  _queuedVideos.length = 0;
  _recorderState = { active: false, elapsedSec: 0 };
}

export function subscribeEmbedRecorderState(fn: RecorderStateHandler): () => void {
  _recorderHandlers.add(fn);
  fn(_recorderState);
  return () => {
    _recorderHandlers.delete(fn);
  };
}

function emitRecordedVideo(
  blobOrBuffer: Blob | ArrayBuffer,
  opts?: { fileName?: string; mimeType?: string; durationSec?: number; recordedAt?: number },
) {
  const mime = opts?.mimeType || (blobOrBuffer instanceof Blob ? blobOrBuffer.type : "") || "video/webm";
  const { hh, mm, ss } = formatNyParts(opts?.recordedAt ?? Date.now());
  const ext = mime.includes("mp4") ? "mp4" : "webm";
  const name = opts?.fileName || `TradingView recording ${hh}.${mm}.${ss} NY.${ext}`;
  const file = new File([blobOrBuffer], name, { type: mime });
  const meta = { durationSec: opts?.durationSec, recordedAt: opts?.recordedAt };
  if (_videoHandlers.size === 0) {
    _queuedVideos.push({ file, meta });
    return;
  }
  _videoHandlers.forEach((fn) => fn(file, meta));
}

function dataUrlToFile(dataUrl: string, fileName: string): File | null {
  try {
    const [head, body] = dataUrl.split(",", 2);
    if (!head || !body) return null;
    const mimeMatch = /data:([^;]+)/.exec(head);
    const mime = mimeMatch?.[1] || "image/png";
    const bin = atob(body);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new File([arr], fileName, { type: mime });
  } catch {
    return null;
  }
}

function emitCapturedScreenshot(dataUrl: string, fileName?: string) {
  const { hh, mm, ss } = formatNyParts(Date.now());
  const name = fileName || `TradingView capture ${hh}.${mm}.${ss} NY.png`;
  const file = dataUrlToFile(dataUrl, name);
  if (!file) return;
  if (_screenshotHandlers.size === 0) {
    _queuedScreenshots.push(file);
    return;
  }
  _screenshotHandlers.forEach((fn) => fn(file));
}

function installSameOriginBearerFetch() {
  if (_fetchPatched || typeof window === "undefined") return;
  _fetchPatched = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    if (!_embedToken) return origFetch(input, init);
    try {
      const rawUrl =
        typeof input === "string"
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      const target = new URL(rawUrl, window.location.origin);
      if (target.origin === window.location.origin && target.pathname.startsWith("/api/")) {
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined),
        );
        if (!headers.has("Authorization")) {
          headers.set("Authorization", `Bearer ${_embedToken}`);
        }
        return origFetch(input, { ...init, headers });
      }
    } catch {
      /* fall through to original fetch */
    }
    return origFetch(input, init);
  };
}

function applyThemeChoice(raw: string | null | undefined) {
  if (raw === "light" || raw === "dark" || raw === "system") {
    setThemeChoice(raw as ThemeChoice);
  }
}

/** Call once before `useBootstrap()` mounts inside `/embed/plan-trade`. */
export function bootstrapEmbedBridge(): void {
  if (_initialized || typeof window === "undefined") return;
  _initialized = true;

  // 1. Extract token/theme from `#fragment` cleanly without hitting server HTTP logs (falling back to partition sessionStorage across frame reloads)
  const hash = window.location.hash.replace(/^#/, "");
  let foundHashToken = false;
  if (hash) {
    const params = new URLSearchParams(hash);
    const token = params.get("eb_token");
    const theme = params.get("eb_theme");
    const fresh = params.get("eb_fresh");
    if (fresh === "1") {
      clearAllDraftCaches();
      clearLatestTvSnapshot();
    }
    if (token) {
      setEmbedToken(token);
      foundHashToken = true;
    }
    if (theme) applyThemeChoice(theme);
    params.delete("eb_token");
    params.delete("eb_theme");
    params.delete("eb_fresh");
    const nextHash = params.toString();
    const cleanUrl =
      window.location.pathname +
      window.location.search +
      (nextHash ? `#${nextHash}` : "");
    try {
      window.history.replaceState(null, "", cleanUrl);
    } catch {
      /* ignore */
    }
  } else {
    const sp = new URLSearchParams(window.location.search);
    applyThemeChoice(sp.get("theme"));
  }
  if (!foundHashToken) {
    const cached = readSessionToken();
    if (cached) _embedToken = cached;
  }

  // 2. Patch same-origin `/api/*` fetch to forward Bearer token automatically
  installSameOriginBearerFetch();

  // 3. Listen for live extension bridge updates (theme, refreshed session, clean screenshot captures)
  window.addEventListener("message", (event: MessageEvent) => {
    if (!isTrustedParentOrigin(event.origin)) return;
    const data = event.data as {
      source?: string;
      type?: string;
      token?: string | null;
      theme?: string | null;
      dataUrl?: string;
      fileName?: string;
      blob?: Blob;
      buffer?: ArrayBuffer;
      mimeType?: string;
      durationSec?: number;
      recordedAt?: number;
      snapshot?: TradingViewSnapshot;
      sessionId?: string;
      active?: boolean;
      elapsedSec?: number;
    } | null;
    if (!data || data.source !== "edgebook-quick-plan-host") return;

    if (data.type === "edgebook:init" || data.type === "edgebook:session") {
      if ("token" in data) setEmbedToken(data.token ?? null);
      if (data.theme) applyThemeChoice(data.theme);
    } else if (data.type === "edgebook:theme") {
      applyThemeChoice(data.theme);
    } else if (data.type === "edgebook:refresh-journal" || data.type === "edgebook:window-opened") {
      window.dispatchEvent(new CustomEvent("edgebook:external-sync"));
    } else if (data.type === "edgebook:discard-and-reset") {
      clearLatestTvSnapshot();
      clearAllDraftCaches();
      window.dispatchEvent(new CustomEvent("edgebook:discard-trade-draft"));
    } else if (data.type === "edgebook:captured-screenshot" && data.dataUrl) {
      emitCapturedScreenshot(data.dataUrl, data.fileName);
    } else if (data.type === "edgebook:recorded-video" && (data.blob || data.buffer)) {
      emitRecordedVideo(data.blob ?? data.buffer!, {
        fileName: data.fileName,
        mimeType: data.mimeType,
        durationSec: data.durationSec,
        recordedAt: data.recordedAt,
      });
    } else if (data.type === "edgebook:tv-trade-state" && data.snapshot) {
      if (data.sessionId && _activeJournalSessionId && data.sessionId !== _activeJournalSessionId) {
        return;
      }
      const snapWithSession = data.sessionId
        ? ({ ...data.snapshot, sessionId: data.sessionId } as TradingViewSnapshot & { sessionId?: string })
        : data.snapshot;
      _latestTvSnapshot = snapWithSession;
      _tvHandlers.forEach((fn) => fn(snapWithSession));
    } else if (data.type === "edgebook:recording-state") {
      _recorderState = { active: Boolean(data.active), elapsedSec: Number(data.elapsedSec) || 0 };
      _recorderHandlers.forEach((fn) => fn(_recorderState));
    }
  });

  // Notify host overlay when Drive write confirms so any open Edgebook site tabs refresh immediately
  window.addEventListener("edgebook:local-journal-saved", () => {
    postToEmbedHost("edgebook:journal-synced");
  });

  // 4. Support Option+Shift+P / Option+Shift+E even while focus sits inside the embedded iframe
  window.addEventListener(
    "keydown",
    (e: KeyboardEvent) => {
      if (e.repeat || !e.altKey || !e.shiftKey || e.metaKey || e.ctrlKey) return;
      if (e.code === "KeyP") {
        e.preventDefault();
        postToEmbedHost("edgebook:hotkey", { action: "toggle-quick-plan" });
      } else if (e.code === "KeyE") {
        e.preventDefault();
        postToEmbedHost("edgebook:hotkey", { action: "capture-clean-chart" });
      } else if (e.code === "KeyR") {
        e.preventDefault();
        postToEmbedHost("edgebook:hotkey", { action: "toggle-screen-recording" });
      }
    },
    true,
  );
}

export function postToEmbedHost(type: string, detail?: Record<string, unknown>): void {
  if (typeof window === "undefined" || window.parent === window) return;
  try {
    window.parent.postMessage({ source: "edgebook-quick-plan-embed", type, ...detail }, "*");
  } catch {
    /* ignore */
  }
}
