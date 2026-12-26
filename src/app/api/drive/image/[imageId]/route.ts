import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import { deleteFile, getFileResponse, putFile, screenshotFileName } from "@/lib/server/drive";
import { tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const IMAGE_ID_RE = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * Screenshot persistence over the user's own Google Drive.
 * GET          → stream screenshots/<imageId>.jpg (404 when absent)
 * PUT          → upload screenshots/<imageId>.jpg
 * DELETE       → remove screenshots/<imageId>.jpg
 *
 * Isolation: imageId resolves strictly inside the caller's own
 * session-bound screenshots folder.
 */
export async function GET(request: Request, ctx: { params: Promise<{ imageId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  if (rateLimited(`drive:img:get:${clientKey(request, authed.drive.session.email)}`, 180, 60_000)) {
    return tooManyRequestsResponse(30);
  }

  const { imageId } = await ctx.params;
  if (!IMAGE_ID_RE.test(imageId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const requestId = newRequestId();
  let file: Awaited<ReturnType<typeof getFileResponse>>;
  try {
    file = await withDrive(authed.drive, "getImage", requestId, (t) =>
      getFileResponse(t, authed.drive.folders.screenshots, screenshotFileName(imageId)),
    );
  } catch (err) {
    const de = (err as { driveError?: { status: number } }).driveError;
    if (de) return NextResponse.json({ error: "drive_read_failed", detail: String(de.status) }, { status: 502 });
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
  if (!file || !file.body) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const headers: Record<string, string> = {
    "Content-Type": "image/jpeg",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Cache-Control": "private, max-age=31536000, immutable",
  };
  if (file.contentLength) headers["Content-Length"] = file.contentLength;
  return new NextResponse(file.body, { headers });
}

export async function PUT(request: Request, ctx: { params: Promise<{ imageId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  if (rateLimited(`drive:img:put:${clientKey(request, authed.drive.session.email)}`, 60, 60_000)) {
    return tooManyRequestsResponse(30);
  }

  const { imageId } = await ctx.params;
  if (!IMAGE_ID_RE.test(imageId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }

  const blob = await request.blob();
  if (blob.size === 0 || blob.size > 10 * 1024 * 1024) {
    return NextResponse.json({ error: "invalid_size" }, { status: 400 });
  }

  try {
    const bytes = Buffer.from(await blob.arrayBuffer());
    // The client always re-encodes screenshots to JPEG, so anything else is not a screenshot.
    if (bytes.length < 4 || !(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
      return NextResponse.json({ error: "invalid_image" }, { status: 400 });
    }
    await withDrive(authed.drive, "putImage", newRequestId(), (t) =>
      putFile(t, authed.drive.folders.screenshots, screenshotFileName(imageId), bytes, "image/jpeg"),
    );
    return NextResponse.json({ ok: true });
  } catch (err: unknown) {
    const driveErr = err as { driveError?: { status: number; reason: string; message: string } };
    if (driveErr.driveError) {
      console.error(`[Drive] Image write failed: ${driveErr.driveError.status} ${driveErr.driveError.message}`);
      return NextResponse.json(
        { error: "drive_write_failed", detail: driveErr.driveError.reason },
        { status: driveErr.driveError.status === 401 ? 401 : 502 },
      );
    }
    return NextResponse.json({ error: "drive_write_failed" }, { status: 502 });
  }
}

export async function DELETE(request: Request, ctx: { params: Promise<{ imageId: string }> }) {
  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  if (rateLimited(`drive:img:del:${clientKey(request, authed.drive.session.email)}`, 60, 60_000)) {
    return tooManyRequestsResponse(30);
  }

  const { imageId } = await ctx.params;
  if (!IMAGE_ID_RE.test(imageId)) {
    return NextResponse.json({ error: "invalid_id" }, { status: 400 });
  }
  try {
    await withDrive(authed.drive, "deleteImage", newRequestId(), (t) =>
      deleteFile(t, authed.drive.folders.screenshots, screenshotFileName(imageId)),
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
