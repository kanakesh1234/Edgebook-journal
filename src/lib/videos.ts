import type { EntryVideo } from "./types";
import { uid } from "./utils";

/* ------------------------------------------------------------------ */
/*  Screen-recording video intake & object-URL cache                   */
/* ------------------------------------------------------------------ */

export const MAX_VIDEO_UPLOAD_BYTES = 150 * 1024 * 1024; // 150 MB hard cap
/** Keep every chunk comfortably under Vercel's ~4.5 MB request body ceiling. */
export const VIDEO_CHUNK_BYTES = 2_800_000;

export class VideoError extends Error {}

export interface ProcessedVideo {
  meta: EntryVideo;
  blob: Blob;
}

const SUPPORTED_VIDEO_TYPES = new Set([
  "video/webm",
  "video/mp4",
  "video/quicktime",
  "video/x-matroska",
]);

export function videoTypeOf(file: File | Blob): string | null {
  const base = (file.type || "").split(";")[0]?.trim().toLowerCase();
  if (base && SUPPORTED_VIDEO_TYPES.has(base)) return base;
  if (base.startsWith("video/")) return base;
  if ("name" in file && typeof file.name === "string") {
    const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
    if (ext === "webm") return "video/webm";
    if (ext === "mp4" || ext === "m4v") return "video/mp4";
    if (ext === "mov") return "video/quicktime";
  }
  return null;
}

function readVideoDims(blob: Blob): Promise<{ durationSec?: number; width?: number; height?: number }> {
  if (typeof document === "undefined") return Promise.resolve({});
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const v = document.createElement("video");
    v.preload = "metadata";
    v.muted = true;
    const finish = (out: { durationSec?: number; width?: number; height?: number }) => {
      window.clearTimeout(timer);
      v.removeAttribute("src");
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = window.setTimeout(() => finish({}), 2500);
    v.onloadedmetadata = () => {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? Math.round(v.duration) : undefined;
      finish({
        durationSec: dur,
        width: v.videoWidth || undefined,
        height: v.videoHeight || undefined,
      });
    };
    v.onerror = () => finish({});
    v.src = url;
  });
}

export async function processVideoFile(
  file: File | Blob,
  opts?: { name?: string; durationSec?: number; recordedAt?: number },
): Promise<ProcessedVideo> {
  const mimeType = videoTypeOf(file);
  if (!mimeType) {
    throw new VideoError("Only WebM, MP4, or MOV screen recordings are supported.");
  }
  if (file.size === 0) {
    throw new VideoError("Recording is empty.");
  }
  if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
    throw new VideoError("Recording is larger than 150 MB.");
  }

  const probed = await readVideoDims(file);
  const d = new Date(opts?.recordedAt ?? Date.now());
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ext = mimeType === "video/mp4" ? "mp4" : mimeType === "video/quicktime" ? "mov" : "webm";
  const rawName = "name" in file && typeof file.name === "string" && file.name ? file.name : opts?.name;
  const name = rawName || `Trade recording ${hh}.${mm}.${ext}`;

  return {
    blob: file,
    meta: {
      id: uid("vid"),
      name,
      mimeType,
      durationSec: opts?.durationSec ?? probed.durationSec,
      width: probed.width,
      height: probed.height,
      size: file.size,
      recordedAt: opts?.recordedAt ?? Date.now(),
    },
  };
}

export function formatVideoDuration(sec?: number | null): string {
  if (sec == null || !Number.isFinite(sec) || sec < 0) return "0:00";
  const whole = Math.round(sec);
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/* --------------------------- object-URL cache --------------------------- */

const videoUrlCache = new Map<string, string>();
const videoPending = new Map<string, Promise<string | null>>();

export function resolveVideoUrl(
  id: string,
  fetcher: (id: string) => Promise<Blob | undefined>,
): Promise<string | null> {
  const cached = videoUrlCache.get(id);
  if (cached) return Promise.resolve(cached);

  let p = videoPending.get(id);
  if (!p) {
    p = fetcher(id)
      .then((blob) => {
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        videoUrlCache.set(id, url);
        return url;
      })
      .catch(() => null)
      .finally(() => videoPending.delete(id));
    videoPending.set(id, p);
  }
  return p;
}

export function primeVideoUrl(id: string, blob: Blob) {
  if (!videoUrlCache.has(id)) videoUrlCache.set(id, URL.createObjectURL(blob));
}

export function dropVideoUrl(id: string) {
  const url = videoUrlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    videoUrlCache.delete(id);
  }
}
