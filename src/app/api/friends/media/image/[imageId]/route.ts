import { NextResponse } from "next/server";
import { getFileResponse, screenshotFileName } from "@/lib/server/drive";
import { authorizeFriendMedia } from "@/lib/server/friend-drive";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

const IMAGE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Stream an accepted friend's shared trade screenshot from their Google Drive. */
export async function GET(request: Request, ctx: { params: Promise<{ imageId: string }> }) {
  if (rateLimited(`friend-img:${clientKey(request)}`, 120, 60_000)) return tooManyRequestsResponse(60);

  const { imageId } = await ctx.params;
  if (!IMAGE_ID_RE.test(imageId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const handle = new URL(request.url).searchParams.get("handle");
  const auth = await authorizeFriendMedia(request, handle, "image", imageId);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const file = await getFileResponse(auth.accessToken, auth.folders.screenshots, screenshotFileName(imageId));
    if (!file || !file.body) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const headers: Record<string, string> = {
      "Content-Type": "image/jpeg",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cache-Control": "private, max-age=31536000, immutable",
    };
    if (file.contentLength) headers["Content-Length"] = file.contentLength;
    return new NextResponse(file.body, { headers });
  } catch {
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}
