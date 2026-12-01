import { NextResponse } from "next/server";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import {
  deleteFile,
  getFileStream,
  initResumableUpload,
  putFile,
  putResumableChunk,
  recordingFileName,
} from "@/lib/server/drive";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const ALLOWED_MIME_RE = /^video\/(webm|mp4|quicktime|x-matroska)(;.*)?$/i;
const MAX_VIDEO_BYTES = 150 * 1024 * 1024;
const MAX_CHUNK_BYTES = 4 * 1024 * 1024;

function normalizeMime(raw: string | null | undefined): string | null {
  if (!raw || !ALLOWED_MIME_RE.test(raw.trim())) return null;
  return raw.split(";")[0]!.trim().toLowerCase();
}

/**
 * Trade screen-recording persistence over the user's own Google Drive (`EdgeBook/recordings/`).
 * - GET    : stream video with HTTP Range support for instant <video> autoplay & seeking
 * - POST   : initiate a Google Drive resumable upload session (`{ mimeType, size }`)
 * - PUT    : upload a chunk (`x-upload-uri` + `x-content-range`) or a small video (< 4 MB)
 * - DELETE : delete recording from Drive
 */
export async function GET(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });

  const { videoId } = await ctx.params;
  if (!VIDEO_ID_RE.test(videoId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const rangeHeader = request.headers.get("range");
  const requestId = newRequestId();
  try {
    const stream = await withDrive(authed.drive, "getVideo", requestId, (t) =>
      getFileStream(t, authed.drive.folders.recordings, recordingFileName(videoId), rangeHeader),
    );
    if (!stream) return NextResponse.json({ error: "not_found" }, { status: 404 });

    const headers: Record<string, string> = {
      "Content-Type": stream.mimeType,
      "Accept-Ranges": "bytes",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, max-age=3600",
    };
    if (stream.contentLength) headers["Content-Length"] = stream.contentLength;
    if (stream.contentRange) headers["Content-Range"] = stream.contentRange;

    return new NextResponse(stream.body, {
      status: stream.status === 206 ? 206 : 200,
      headers,
    });
  } catch (err) {
    const de = (err as { driveError?: { status: number } }).driveError;
    if (de) return NextResponse.json({ error: "drive_read_failed", detail: String(de.status) }, { status: 502 });
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}

export async function POST(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });

  const { videoId } = await ctx.params;
  if (!VIDEO_ID_RE.test(videoId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  let body: { mimeType?: string; size?: number };
  try {
    body = (await request.json()) as { mimeType?: string; size?: number };
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const mimeType = normalizeMime(body.mimeType);
  const size = Number(body.size);
  if (!mimeType || !Number.isFinite(size) || size <= 0 || size > MAX_VIDEO_BYTES) {
    return NextResponse.json({ error: "invalid_video_metadata" }, { status: 400 });
  }

  try {
    const uploadUri = await withDrive(authed.drive, "initVideoUpload", newRequestId(), (t) =>
      initResumableUpload(t, authed.drive.folders.recordings, recordingFileName(videoId), mimeType, size),
    );
    return NextResponse.json({ uploadUri });
  } catch (err) {
    const de = (err as { driveError?: { status: number; reason: string } }).driveError;
    if (de) {
      return NextResponse.json(
        { error: "drive_write_failed", detail: de.reason },
        { status: de.status === 401 ? 401 : 502 },
      );
    }
    return NextResponse.json({ error: "drive_write_failed" }, { status: 502 });
  }
}

export async function PUT(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });

  const { videoId } = await ctx.params;
  if (!VIDEO_ID_RE.test(videoId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const uploadUri = request.headers.get("x-upload-uri");
  const rangeSpec = request.headers.get("x-content-range");
  const mimeType = normalizeMime(request.headers.get("x-video-mime") ?? request.headers.get("content-type")) ?? "video/webm";

  const blob = await request.blob();
  if (blob.size === 0 || blob.size > MAX_CHUNK_BYTES) {
    return NextResponse.json({ error: "invalid_size" }, { status: 400 });
  }
  const bytes = Buffer.from(await blob.arrayBuffer());

  try {
    if (uploadUri && rangeSpec) {
      const m = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(rangeSpec.trim());
      if (!m) return NextResponse.json({ error: "invalid_range" }, { status: 400 });
      const start = Number(m[1]);
      const end = Number(m[2]);
      const total = Number(m[3]);
      if (end < start || total <= 0 || total > MAX_VIDEO_BYTES || end - start + 1 !== bytes.byteLength) {
        return NextResponse.json({ error: "invalid_range" }, { status: 400 });
      }
      const res = await withDrive(authed.drive, "putVideoChunk", newRequestId(), (t) =>
        putResumableChunk(t, uploadUri, bytes, start, end, total, mimeType),
      );
      return NextResponse.json({ ok: true, complete: res.complete });
    }

    await withDrive(authed.drive, "putVideo", newRequestId(), (t) =>
      putFile(t, authed.drive.folders.recordings, recordingFileName(videoId), bytes, mimeType),
    );
    return NextResponse.json({ ok: true, complete: true });
  } catch (err) {
    const de = (err as { driveError?: { status: number; reason: string } }).driveError;
    if (de) {
      return NextResponse.json(
        { error: "drive_write_failed", detail: de.reason },
        { status: de.status === 401 ? 401 : de.status === 400 ? 400 : 502 },
      );
    }
    return NextResponse.json({ error: "drive_write_failed" }, { status: 502 });
  }
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });

  const { videoId } = await ctx.params;
  if (!VIDEO_ID_RE.test(videoId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }
  try {
    await withDrive(authed.drive, "deleteVideo", newRequestId(), (t) =>
      deleteFile(t, authed.drive.folders.recordings, recordingFileName(videoId)),
    );
    return NextResponse.json({ ok: true });
  } catch (err) {
    const de = (err as { driveError?: { status: number; reason: string } }).driveError;
    if (de) {
      return NextResponse.json({ error: "drive_delete_failed", detail: de.reason }, { status: de.status === 401 ? 401 : 502 });
    }
    return NextResponse.json({ error: "drive_delete_failed" }, { status: 502 });
  }
}
