import { NextResponse } from "next/server";
import { getFile, screenshotFileName } from "@/lib/server/drive";
import { authorizeFriendMedia } from "@/lib/server/friend-drive";

export const dynamic = "force-dynamic";

const IMAGE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/** Stream an accepted friend's shared trade screenshot from their Google Drive. */
export async function GET(request: Request, ctx: { params: Promise<{ imageId: string }> }) {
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
    const blob = await getFile(auth.accessToken, auth.folders.screenshots, screenshotFileName(imageId));
    if (!blob) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return new NextResponse(blob, {
      headers: {
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}
