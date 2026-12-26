import type { EntryImage } from "./types";
import { uid } from "./utils";

/* ------------------------------------------------------------------ */
/*  Image intake pipeline                                              */
/*  Validates, downscales to a max edge and re-encodes to JPEG so      */
/*  screenshots stay crisp but storage stays sane.                     */
/* ------------------------------------------------------------------ */

export const MAX_UPLOAD_BYTES = 12 * 1024 * 1024; // hard stop before decode
const MAX_EDGE = 1800;
const QUALITY = 0.86;

export class ImageError extends Error {}

export interface ProcessedImage {
  meta: EntryImage;
  blob: Blob;
}

const EXT_TYPES: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", jfif: "image/jpeg", pjpeg: "image/jpeg",
  gif: "image/gif", webp: "image/webp", avif: "image/avif", bmp: "image/bmp",
  heic: "image/heic", heif: "image/heif",
};

/** MIME type of a picked file. Falls back to the extension — some browsers/OSes leave `file.type` empty (HEIC, .jfif, drag from some apps). */
export function imageTypeOf(file: File): string | null {
  if (file.type.startsWith("image/")) return file.type.toLowerCase();
  if (file.type && file.type !== "application/octet-stream") return null;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return EXT_TYPES[ext] ?? null;
}

const HEIC_HELP =
  "This browser can't open HEIC/HEIF photos. Save it as JPG or PNG first (on iPhone: Settings → Camera → Formats → Most Compatible).";

function loadImageBitmap(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      const t = imageTypeOf(file);
      reject(new ImageError(t === "image/heic" || t === "image/heif" ? HEIC_HELP : "That file could not be read as an image."));
    };
    img.src = url;
  });
}

/** Decode, optionally downscale, and re-encode as WebP (falling back to JPEG if unsupported). */
export const PREFERRED_IMAGE_MIME = "image/webp";

async function renderToBlob(
  file: File,
  maxEdge: number,
  quality: number,
): Promise<{ blob: Blob; width: number; height: number; ext: "webp" | "jpg"; mime: "image/webp" | "image/jpeg" }> {
  const img = await loadImageBitmap(file);
  const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new ImageError("Your browser blocked image processing.");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, width, height);

  const webpBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, PREFERRED_IMAGE_MIME, quality));
  if (webpBlob && webpBlob.type === PREFERRED_IMAGE_MIME && webpBlob.size > 0) {
    return { blob: webpBlob, width, height, ext: "webp", mime: "image/webp" };
  }

  const jpegBlob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  if (!jpegBlob) throw new ImageError("Could not encode the image.");
  return { blob: jpegBlob, width, height, ext: "jpg", mime: "image/jpeg" };
}

export async function processImageFile(file: File): Promise<ProcessedImage> {
  if (!imageTypeOf(file)) {
    throw new ImageError("Only image files are supported (PNG, JPG, WebP).");
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ImageError("Image is larger than 12 MB.");
  }

  const { blob, width, height, ext } = await renderToBlob(file, MAX_EDGE, QUALITY);

  return {
    blob,
    meta: {
      id: uid("img"),
      name: file.name.replace(/\.[^.]+$/, "") + `.${ext}`,
      width,
      height,
      size: blob.size,
    },
  };
}

/**
 * Prepare an image for the Lessons media upload.
 * - GIFs are sent untouched (re-encoding would kill the animation).
 * - Small WebP images are sent untouched.
 * - Everything else (HEIC on Safari, AVIF, BMP, PNG/JPEG, or oversized images)
 *   is converted to WebP (with JPEG fallback) so lesson cards load fast under 4 MB.
 */
/** Hosting rejects request bodies above ~4.5 MB, so lesson media stays under 4 MB. */
export const MAX_LESSON_MEDIA_BYTES = 4 * 1024 * 1024;
/** Compress large PNG/JPEG/WebP down so lesson cards load fast instead of downloading 3+ MB raw screenshots. */
const LESSON_PASSTHROUGH_BYTES = 600 * 1024;
const LESSON_MAX_EDGE = 1600;
export async function prepareLessonImage(file: File): Promise<File> {
  const type = imageTypeOf(file);
  if (!type) throw new ImageError("Use a PNG, JPG, GIF or WebP image.");
  if (type === "image/gif") {
    if (file.size > MAX_LESSON_MEDIA_BYTES) throw new ImageError("That GIF is over 4 MB. Use a shorter or smaller GIF.");
    return file;
  }
  if (type === "image/webp" && file.size <= LESSON_PASSTHROUGH_BYTES) {
    return file.type === type ? file : new File([file], file.name, { type });
  }
  let encoded = await renderToBlob(file, LESSON_MAX_EDGE, 0.84);
  if (encoded.blob.size > 1_200_000) encoded = await renderToBlob(file, 1400, 0.78);
  return new File([encoded.blob], file.name.replace(/\.[^.]+$/, "") + `.${encoded.ext}`, { type: encoded.mime });
}

/* --------------------------- object-URL cache --------------------------- */

const urlCache = new Map<string, string>();
const pending = new Map<string, Promise<string | null>>();

/** Synchronous read of an already-resolved object URL so components paint on frame 0 without flashing blank. */
export function peekImageUrl(id: string): string | undefined {
  return urlCache.get(id);
}

/** Resolve (and memoize) an object URL for a stored image id. */
export function resolveImageUrl(
  id: string,
  fetcher: (id: string) => Promise<Blob | undefined>,
): Promise<string | null> {
  const cached = urlCache.get(id);
  if (cached) return Promise.resolve(cached);

  let p = pending.get(id);
  if (!p) {
    p = fetcher(id)
      .then((blob) => {
        if (!blob) return null;
        const url = URL.createObjectURL(blob);
        urlCache.set(id, url);
        return url;
      })
      .catch(() => null)
      .finally(() => pending.delete(id));
    pending.set(id, p);
  }
  return p;
}

/** Pre-warm image blobs into IndexedDB + memory with bounded concurrency so charts appear instantly. */
export async function prefetchImageUrls(
  ids: string[],
  fetcher: (id: string) => Promise<Blob | undefined>,
  concurrency = 4,
): Promise<void> {
  const queue = Array.from(new Set(ids)).filter((id) => Boolean(id) && !urlCache.has(id));
  if (queue.length === 0) return;
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (cursor < queue.length) {
      const id = queue[cursor++];
      if (!id || urlCache.has(id)) continue;
      await resolveImageUrl(id, fetcher);
    }
  });
  await Promise.allSettled(workers);
}

/** Shows a just-picked image instantly from memory, so no screen waits for the Drive upload to read it back. */
export function primeImageUrl(id: string, blob: Blob) {
  if (!urlCache.has(id)) urlCache.set(id, URL.createObjectURL(blob));
}

export function dropImageUrl(id: string) {
  const url = urlCache.get(id);
  if (url) {
    URL.revokeObjectURL(url);
    urlCache.delete(id);
  }
}
