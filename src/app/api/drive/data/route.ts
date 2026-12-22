import { NextResponse, after } from "next/server";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import { AI_DOSSIER_FILE, JOURNAL_FILE, readJournalDoc, writeAiDossierDoc, writeJournalDoc } from "@/lib/server/drive";
import { generateAiChatDossier } from "@/lib/server/cli-bridge-scripts";
import { invalidateMetricsCache } from "@/lib/server/metrics";
import type { DriveError } from "@/lib/server/drive";
import type { JournalPayload } from "@/lib/services/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cap journal payload size at 8 MB to prevent memory exhaustion on Vercel. */
const MAX_JOURNAL_BYTES = 8 * 1024 * 1024;

function driveErrorResponse(err: unknown, requestId: string, operation: string): NextResponse | null {
  const de = (err as { driveError?: DriveError }).driveError;
  if (!de) return null;
  console.error(
    `[DRIVE] OP_FAILED requestId=${requestId} operation=${operation} status=${de.status} reason=${de.reason} message="${de.message}"`,
  );
  const status = de.status >= 400 && de.status <= 599 ? de.status : 502;
  return NextResponse.json(
    {
      error: "drive_write_failed",
      detail: de.reason,
      googleStatus: de.status,
      message: de.message,
    },
    { status },
  );
}

export async function GET() {
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    console.log(
      `[DRIVE] GET_DATA_BLOCKED requestId=${requestId} error=${authed.error}${authed.detail ? ` reason=${authed.detail.reason}` : ""}`,
    );
    return NextResponse.json(
      { error: authed.error, googleStatus: authed.detail?.status, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }
  try {
    const doc = await withDrive(authed.drive, "readJournal", requestId, (t) => readJournalDoc(t, authed.drive.folders));
    if (doc == null) {
      console.log(`[DRIVE] GET_DATA_OK requestId=${requestId} handle=${authed.drive.handle} rootFolderId=${authed.drive.folders.root} result=no_journal_file_yet`);
      return NextResponse.json({ payload: null }, { status: 404 });
    }
    const count = (doc as { entries?: unknown[] }).entries?.length ?? 0;
    console.log(`[DRIVE] GET_DATA_OK requestId=${requestId} handle=${authed.drive.handle} rootFolderId=${authed.drive.folders.root} tradeCount=${count}`);
    return NextResponse.json({ payload: doc });
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "readJournal");
    if (resp) return resp;
    console.error(`[DRIVE] GET_DATA_UNEXPECTED requestId=${requestId}`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    console.log(
      `[DRIVE] PUT_DATA_BLOCKED requestId=${requestId} error=${authed.error}${authed.detail ? ` reason=${authed.detail.reason}` : ""}`,
    );
    return NextResponse.json(
      { error: authed.error, googleStatus: authed.detail?.status, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }

  let payload: JournalPayload;
  try {
    const rawText = await request.text();
    if (Buffer.byteLength(rawText, "utf8") > MAX_JOURNAL_BYTES) {
      return NextResponse.json({ error: "payload_too_large", message: "Journal payload exceeds 8 MB limit." }, { status: 413 });
    }
    payload = JSON.parse(rawText) as JournalPayload;
    if (!Array.isArray(payload?.entries) || !payload.settings || typeof payload.settings !== "object" || Array.isArray(payload.settings)) {
      return NextResponse.json({ error: "invalid_payload", message: "entries must be an array and settings must be an object" }, { status: 400 });
    }
    if (payload.dayLogs != null && !Array.isArray(payload.dayLogs)) {
      return NextResponse.json({ error: "invalid_payload", message: "dayLogs must be an array when present" }, { status: 400 });
    }
    if (payload.plans != null && !Array.isArray(payload.plans)) {
      return NextResponse.json({ error: "invalid_payload", message: "plans must be an array when present" }, { status: 400 });
    }
  } catch (err) {
    console.error(`[DRIVE] PUT_DATA_INVALID_JSON requestId=${requestId} message="${err instanceof Error ? err.message : String(err)}"`);
    return NextResponse.json({ error: "invalid_json", message: "Request body must be valid JSON" }, { status: 400 });
  }

  const storedAt = Date.now();
  const body = {
    ...payload,
    version: payload.version ?? 2,
    storedAt,
    owner: authed.drive.session.email,
  };

  try {
    // ── WRITE ──
    await withDrive(authed.drive, "writeJournal", requestId, (t) => writeJournalDoc(t, authed.drive.folders, body));

    // ── READ-BACK (Rule #13: a save is only confirmed once Google returns it) ──
    const back = (await withDrive(authed.drive, "readBackJournal", requestId, (t) => readJournalDoc(t, authed.drive.folders))) as
      | { storedAt?: number; entries?: unknown[] }
      | null;
    if (!back || back.storedAt !== storedAt) {
      console.error(
        `[DRIVE] WRITE_READBACK_MISMATCH requestId=${requestId} handle=${authed.drive.handle} rootFolderId=${authed.drive.folders.root} expectedStoredAt=${storedAt} gotStoredAt=${back?.storedAt ?? null}`,
      );
      return NextResponse.json(
        {
          error: "drive_readback_failed",
          message: "Google Drive accepted the write but the read-back did not confirm it. Data may not be persisted.",
        },
        { status: 502 },
      );
    }

    // Invalidate cached friend metrics for this user so their leaderboard score updates immediately
    invalidateMetricsCache(authed.drive.session.email);

    // Keep EdgeBook/EdgeBook-AI-Dossier.md fresh in Google Drive after response (non-blocking)
    after(async () => {
      try {
        const markdown = generateAiChatDossier(
          {
            entries: body.entries,
            challenges: Array.isArray(body.settings?.challenges) ? body.settings.challenges : [],
            plans: Array.isArray(body.plans) ? body.plans : [],
            dayLogs: Array.isArray(body.dayLogs) ? body.dayLogs : [],
            settings: body.settings,
            createdAt: storedAt,
          },
          { includeLessons: false },
        );
        await withDrive(authed.drive, "writeAiDossier", requestId, (t) =>
          writeAiDossierDoc(t, authed.drive.folders, markdown),
        );
      } catch (dossierErr) {
        console.warn(
          `[DRIVE] AI_DOSSIER_SYNC_SKIPPED requestId=${requestId} file=${AI_DOSSIER_FILE}`,
          dossierErr instanceof Error ? dossierErr.message : dossierErr,
        );
      }
    });

    console.log(
      `[DRIVE] PUT_DATA_OK requestId=${requestId} handle=${authed.drive.handle} operation=writeJournal rootFolderId=${authed.drive.folders.root} fileIdResolvedByName=${JOURNAL_FILE} tradeCount=${body.entries.length} readBackConfirmed=true`,
    );
    return NextResponse.json({ ok: true, storedAt });
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "writeJournal");
    if (resp) return resp;
    console.error(`[DRIVE] PUT_DATA_UNEXPECTED requestId=${requestId}`, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "drive_write_failed" }, { status: 502 });
  }
}
