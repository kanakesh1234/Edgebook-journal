import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import {
  deleteFile,
  getFileStream,
  recordingFileName,
} from "@/lib/server/drive";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Existing trade video playback & cleanup over the user's Google Drive (`EdgeBook/recordings/`).
 * Screen recording for new trades is discontinued (POST/PUT return 410 Gone).
 * - GET    : stream existing video with HTTP Range support when explicitly played
 * - DELETE : delete existing recording from Drive when deleting a legacy trade
 */
export async function GET(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  if (rateLimited(`drive:vid:get:${clientKey(request, authed.drive.session.email)}`, 120, 60_000)) {
    return tooManyRequestsResponse(30);
  }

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

export async function POST() {
  return NextResponse.json({ error: "recording_discontinued" }, { status: 410 });
}

export async function PUT() {
  return NextResponse.json({ error: "recording_discontinued" }, { status: 410 });
}

export async function DELETE(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  if (rateLimited(`drive:vid:del:${clientKey(request, authed.drive.session.email)}`, 30, 60_000)) {
    return tooManyRequestsResponse(30);
  }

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
