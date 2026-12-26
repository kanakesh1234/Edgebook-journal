import { NextResponse } from "next/server";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import { getFile, putFile } from "@/lib/server/drive";
import type { DriveError } from "@/lib/server/drive";
import { sanitizeAutoMarkSidecar, type AutoMarkSidecar } from "@/lib/concept-engine/auto-mark";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";
import { logError } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

/**
 * Per-session Auto-Mark Sidecar persistence over the user's Google Drive.
 * Stored as EdgeBook/journals/auto-marks.json.
 * Holds ONLY concept IDs (adopted/deleted) + per-type switches + cleared flag.
 * NEVER stores drawing geometry.
 */
const AUTO_MARKS_FILE = "auto-marks.json";
const MAX_BYTES = 1 * 1024 * 1024;
const SESSION_ID_RE = /^[A-Za-z0-9_.:-]{1,120}$/;

type Doc = {
  version: 1;
  storedAt: number;
  sessions: Record<string, AutoMarkSidecar>;
};

function driveErrorResponse(err: unknown, requestId: string, operation: string): NextResponse | null {
  const de = (err as { driveError?: DriveError }).driveError;
  if (!de) return null;
  logError("drive.auto_mark_failed", { requestId, operation, status: de.status, reason: de.reason });
  const status = de.status >= 400 && de.status <= 599 ? de.status : 502;
  return NextResponse.json(
    { error: "drive_failed", detail: de.reason, googleStatus: de.status },
    { status },
  );
}

async function readDoc(token: string, folderId: string): Promise<Doc> {
  const blob = await getFile(token, folderId, AUTO_MARKS_FILE);
  if (!blob) return { version: 1, storedAt: 0, sessions: {} };
  try {
    const j = JSON.parse(await blob.text()) as Partial<Doc>;
    return {
      version: 1,
      storedAt: typeof j.storedAt === "number" ? j.storedAt : 0,
      sessions: j.sessions && typeof j.sessions === "object" ? j.sessions : {},
    };
  } catch {
    return { version: 1, storedAt: 0, sessions: {} };
  }
}

export async function GET(request: Request) {
  if (rateLimited(`auto-mark:get:${clientKey(request)}`, 60, 60_000)) return tooManyRequestsResponse(60);

  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });

  const { searchParams } = new URL(request.url);
  const sessionId = (searchParams.get("sessionId") || "").trim();
  const requestId = newRequestId();

  try {
    const doc = await withDrive(authed.drive, "readAutoMarks", requestId, (t) =>
      readDoc(t, authed.drive.folders.journals),
    );
    if (sessionId) {
      return NextResponse.json({ sidecar: doc.sessions[sessionId] ?? null });
    }
    return NextResponse.json({ sessions: doc.sessions });
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "readAutoMarks");
    if (resp) return resp;
    throw err;
  }
}

export async function PUT(request: Request) {
  if (rateLimited(`auto-mark:put:${clientKey(request)}`, 30, 60_000)) return tooManyRequestsResponse(60);

  const authed = await getAuthedDrive();
  if (!authed.ok) return NextResponse.json({ error: authed.error }, { status: authed.status });
  const requestId = newRequestId();

  const parsed = await readBoundedJson<{ sidecar?: unknown }>(request, MAX_BYTES);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.value;

  const rawSidecar = body.sidecar as Partial<AutoMarkSidecar> | undefined;
  const sessionId = typeof rawSidecar?.sessionId === "string" ? rawSidecar.sessionId.trim() : "";
  if (!sessionId || !SESSION_ID_RE.test(sessionId)) {
    return NextResponse.json({ error: "invalid_session_id" }, { status: 400 });
  }
  const clean = sanitizeAutoMarkSidecar(sessionId, rawSidecar);

  try {
    await withDrive(authed.drive, "writeAutoMarks", requestId, async (t) => {
      const cur = await readDoc(t, authed.drive.folders.journals);
      const prev = cur.sessions[sessionId];
      const nextSessions = { ...cur.sessions };
      if (!prev || clean.updatedAt >= (prev.updatedAt ?? 0)) {
        nextSessions[sessionId] = clean;
      }
      const nextDoc: Doc = { version: 1, storedAt: Date.now(), sessions: nextSessions };
      const json = JSON.stringify(nextDoc);
      if (Buffer.byteLength(json) > MAX_BYTES) {
        throw Object.assign(new Error("auto-marks.json exceeds 1 MB limit"), {
          driveError: { status: 413, reason: "auto_marks_too_large", message: "Auto-mark sidecar exceeded 1 MB" },
        });
      }
      await putFile(t, authed.drive.folders.journals, AUTO_MARKS_FILE, Buffer.from(json), "application/json");
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "writeAutoMarks");
    if (resp) return resp;
    throw err;
  }
}
