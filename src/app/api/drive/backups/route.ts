import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAuthedDrive, newRequestId, withDrive } from "@/lib/server/authed-drive";
import { readJournalDoc } from "@/lib/server/drive";
import {
  ensureDailyDriveBackup,
  isAllowedBackupFileName,
  listDailyDriveBackups,
  restoreDailyDriveBackup,
} from "@/lib/server/drive-backup";
import { invalidateMetricsCache } from "@/lib/server/metrics";
import { readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    return NextResponse.json(
      { error: authed.error, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }
  if (rateLimited(`drive:backups:get:${clientKey(request, authed.drive.session.email)}`, 30, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  try {
    const backups = await withDrive(authed.drive, "listBackups", requestId, (t) =>
      listDailyDriveBackups(t, authed.drive.folders),
    );
    return NextResponse.json({ backups });
  } catch (err) {
    return NextResponse.json(
      { error: "backup_list_failed", message: err instanceof Error ? err.message : "Failed to list backups" },
      { status: 502 },
    );
  }
}

export async function POST(request: Request) {
  const requestId = newRequestId();
  const authed = await getAuthedDrive();
  if (!authed.ok) {
    return NextResponse.json(
      { error: authed.error, detail: authed.detail?.reason, message: authed.detail?.message },
      { status: authed.status },
    );
  }
  if (rateLimited(`drive:backups:post:${clientKey(request, authed.drive.session.email)}`, 10, 60_000)) {
    return tooManyRequestsResponse(60);
  }

  const parsed = await readBoundedJson<{ action?: string; fileName?: string }>(request, 8 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: "invalid_json", message: parsed.error }, { status: parsed.status });
  }
  const body = parsed.value;

  if (body.action === "snapshot") {
    try {
      const current = await withDrive(authed.drive, "readJournalForBackup", requestId, (t) =>
        readJournalDoc(t, authed.drive.folders),
      );
      if (!current) {
        return NextResponse.json({ error: "no_journal", message: "No journal.json exists yet to back up." }, { status: 404 });
      }
      const result = await withDrive(authed.drive, "createDailyBackup", requestId, (t) =>
        ensureDailyDriveBackup(t, authed.drive.folders, current, { force: true }),
      );
      return NextResponse.json({ ok: true, ...result });
    } catch (err) {
      return NextResponse.json(
        { error: "backup_snapshot_failed", message: err instanceof Error ? err.message : "Backup snapshot failed" },
        { status: 502 },
      );
    }
  }

  if (body.action === "restore") {
    const fileName = typeof body.fileName === "string" ? body.fileName.trim() : "";
    if (!fileName || !isAllowedBackupFileName(fileName)) {
      return NextResponse.json(
        { error: "invalid_file_name", message: "Provide a valid backup file name (journal-backup-YYYY-MM-DD.json)." },
        { status: 400 },
      );
    }
    try {
      const result = await withDrive(authed.drive, "restoreDailyBackup", requestId, (t) =>
        restoreDailyDriveBackup(t, authed.drive.folders, fileName),
      );
      invalidateMetricsCache(authed.drive.session.email);
      return NextResponse.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Backup restore failed";
      const status = message.includes("was not found") ? 404 : message.includes("missing") || message.includes("invalid") ? 422 : 502;
      return NextResponse.json({ error: "backup_restore_failed", message }, { status });
    }
  }

  return NextResponse.json(
    { error: "invalid_action", message: 'Action must be "snapshot" or "restore".' },
    { status: 400 },
  );
}
