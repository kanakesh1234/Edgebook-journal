import { NextResponse } from "next/server";
import { getFileStream, recordingFileName } from "@/lib/server/drive";
import { authorizeFriendMedia } from "@/lib/server/friend-drive";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Stream an accepted friend's shared trade recording from their Google Drive (with HTTP Range support). */
export async function GET(request: Request, ctx: { params: Promise<{ videoId: string }> }) {
  if (rateLimited(`friend-vid:${clientKey(request)}`, 60, 60_000)) return tooManyRequestsResponse(60);

  const { videoId } = await ctx.params;
  if (!VIDEO_ID_RE.test(videoId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const handle = new URL(request.url).searchParams.get("handle");
  const auth = await authorizeFriendMedia(request, handle, "video", videoId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const stream = await getFileStream(
      auth.accessToken,
      auth.folders.recordings,
      recordingFileName(videoId),
      request.headers.get("range"),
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
  } catch {
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}
