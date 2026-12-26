import { NextResponse, after } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import { AI_DOSSIER_FILE, JOURNAL_FILE, readJournalDoc, writeAiDossierDoc, writeJournalDoc } from "@/lib/server/drive";
import { checkJournalConcurrency, ensureDailyDriveBackup } from "@/lib/server/drive-backup";
import { generateAiChatDossier } from "@/lib/server/cli-bridge-scripts";
import { invalidateMetricsCache } from "@/lib/server/metrics";
import { tooManyRequestsResponse } from "@/lib/server/validate";
import { logError, logInfo, logWarn, serverTimingHeader } from "@/lib/server/logger";
import type { DriveError } from "@/lib/server/drive";
import type { JournalPayload } from "@/lib/services/storage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Cap journal payload size at 8 MB to prevent memory exhaustion on Vercel. */
const MAX_JOURNAL_BYTES = 8 * 1024 * 1024;

function driveErrorResponse(err: unknown, requestId: string, operation: string): NextResponse | null {
  const de = (err as { driveError?: DriveError }).driveError;
  if (!de) return null;
  logError("drive.op_failed", { requestId, operation, status: de.status, reason: de.reason });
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

export async function GET(request: Request) {
  const t0 = performance.now();
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    logWarn("drive.get_data_blocked", { requestId, error: authed.error, reason: authed.detail?.reason });
    return NextResponse.json(
      { error: authed.error, googleStatus: authed.detail?.status, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }
  if (rateLimited(`drive:data:get:${clientKey(request, authed.drive.session.email)}`, 120, 60_000)) {
    return tooManyRequestsResponse(30);
  }
  try {
    const doc = await withDrive(authed.drive, "readJournal", requestId, (t) => readJournalDoc(t, authed.drive.folders));
    if (doc == null) {
      logInfo("drive.get_data_ok", { requestId, result: "no_journal_file_yet" });
      return NextResponse.json({ payload: null }, { status: 404 });
    }
    const count = (doc as { entries?: unknown[] }).entries?.length ?? 0;
    logInfo("drive.get_data_ok", { requestId, entryCount: count });
    return NextResponse.json(
      { payload: doc },
      { headers: { "Server-Timing": serverTimingHeader({ total: performance.now() - t0 }) } },
    );
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "readJournal");
    if (resp) return resp;
    logError("drive.get_data_unexpected", { requestId, message: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "drive_read_failed" }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const t0 = performance.now();
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    logWarn("drive.put_data_blocked", { requestId, error: authed.error, reason: authed.detail?.reason });
    return NextResponse.json(
      { error: authed.error, googleStatus: authed.detail?.status, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }
  if (rateLimited(`drive:data:put:${clientKey(request, authed.drive.session.email)}`, 60, 60_000)) {
    return tooManyRequestsResponse(30);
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
    logWarn("drive.put_data_invalid_json", { requestId, message: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "invalid_json", message: "Request body must be valid JSON" }, { status: 400 });
  }

  const rawExpected = request.headers.get("x-expected-stored-at");
  const parsedExpected = rawExpected != null && rawExpected.trim() !== "" ? Number(rawExpected) : null;
  const expectedStoredAt = parsedExpected !== null && Number.isFinite(parsedExpected) && parsedExpected > 0 ? parsedExpected : null;
  const forceOverwrite = request.headers.get("x-force-overwrite") === "1";

  try {
    // ── OPTIMISTIC CONCURRENCY CHECK ──
    const existing = (await withDrive(authed.drive, "readJournalBeforeWrite", requestId, (t) =>
      readJournalDoc(t, authed.drive.folders),
    )) as ({ storedAt?: number; entries?: unknown[] } & Record<string, unknown>) | null;

    const concurrency = checkJournalConcurrency({
      existing,
      incoming: payload,
      expectedStoredAt,
      forceOverwrite,
    });
    if (!concurrency.ok) {
      logWarn("drive.put_data_conflict", {
        requestId,
        reason: concurrency.reason,
        expectedStoredAt,
        currentStoredAt: concurrency.currentStoredAt,
      });
      return NextResponse.json(
        {
          error: concurrency.reason,
          detail: concurrency.reason,
          message: concurrency.message,
          currentStoredAt: concurrency.currentStoredAt,
          currentPayload: existing,
        },
        { status: 409 },
      );
    }

    const prevStoredAt = typeof existing?.storedAt === "number" && Number.isFinite(existing.storedAt) ? existing.storedAt : 0;
    const storedAt = Math.max(Date.now(), prevStoredAt + 1);
    const body = {
      ...payload,
      version: payload.version ?? 2,
      storedAt,
      owner: authed.drive.session.email,
    };

    // ── WRITE ──
    await withDrive(authed.drive, "writeJournal", requestId, (t) => writeJournalDoc(t, authed.drive.folders, body));

    // ── READ-BACK (Rule #13: a save is only confirmed once Google returns it) ──
    const back = (await withDrive(authed.drive, "readBackJournal", requestId, (t) => readJournalDoc(t, authed.drive.folders))) as
      | { storedAt?: number; entries?: unknown[] }
      | null;
    if (!back || back.storedAt !== storedAt) {
      logError("drive.write_readback_mismatch", {
        requestId,
        expectedStoredAt: storedAt,
        gotStoredAt: back?.storedAt ?? null,
      });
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

    // Keep EdgeBook/EdgeBook-AI-Dossier.md and rolling daily backup fresh in Google Drive after response (non-blocking)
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
        logWarn("drive.ai_dossier_sync_skipped", {
          requestId,
          file: AI_DOSSIER_FILE,
          message: dossierErr instanceof Error ? dossierErr.message : String(dossierErr),
        });
      }
      try {
        await withDrive(authed.drive, "ensureDailyBackup", requestId, (t) =>
          ensureDailyDriveBackup(t, authed.drive.folders, body),
        );
      } catch (backupErr) {
        logWarn("drive.daily_backup_skipped", {
          requestId,
          message: backupErr instanceof Error ? backupErr.message : String(backupErr),
        });
      }
    });

    logInfo("drive.put_data_ok", {
      requestId,
      operation: "writeJournal",
      file: JOURNAL_FILE,
      entryCount: body.entries.length,
      readBackConfirmed: true,
    });
    return NextResponse.json(
      { ok: true, storedAt },
      { headers: { "Server-Timing": serverTimingHeader({ total: performance.now() - t0 }) } },
    );
  } catch (err) {
    const resp = driveErrorResponse(err, requestId, "writeJournal");
    if (resp) return resp;
    logError("drive.put_data_unexpected", { requestId, message: err instanceof Error ? err.message : String(err) });
    return NextResponse.json({ error: "drive_write_failed" }, { status: 502 });
  }
}
