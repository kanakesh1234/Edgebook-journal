import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  backupDateKey,
  backupFileName,
  checkJournalConcurrency,
  ensureDailyDriveBackup,
  listDailyDriveBackups,
  restoreDailyDriveBackup,
  selectExpiredBackups,
  validateBackupPayload,
} from "../../src/lib/server/drive-backup";
import type { EdgeBookFolders } from "../../src/lib/server/drive";

interface MockDriveFile {
  id: string;
  name: string;
  parentId: string | null;
  mimeType: string;
  content: string;
  modifiedTime: string;
}

/**
 * In-memory Google Drive v3 API simulator covering folders, multipart uploads,
 * media downloads, file listing, and deletes — exercises the real drive-backup.ts
 * round-trip without external network calls.
 */
function createMockDriveFetch() {
  const files = new Map<string, MockDriveFile>();
  let seq = 1;
  const nextId = (prefix: string) => `${prefix}_${seq++}`;

  const folders: EdgeBookFolders = {
    root: "folder_root",
    trades: "folder_trades",
    journals: "folder_journals",
    screenshots: "folder_screenshots",
    recordings: "folder_recordings",
    challenges: "folder_challenges",
    exports: "folder_exports",
  };

  const findByQuery = (q: string): MockDriveFile[] => {
    const isFolder = q.includes("mimeType = 'application/vnd.google-apps.folder'");
    const nameMatch = /name = '([^']+)'/.exec(q);
    const parentMatch = /'([^']+)' in parents/.exec(q);
    return [...files.values()].filter((f) => {
      if (isFolder && f.mimeType !== "application/vnd.google-apps.folder") return false;
      if (nameMatch && f.name !== nameMatch[1]) return false;
      if (parentMatch && f.parentId !== parentMatch[1]) return false;
      return true;
    });
  };

  const extractMultipart = (raw: string): { metadata: { name?: string; parents?: string[] }; body: string } => {
    const parts = raw.split(/--edgebook-[a-f0-9]+(?:--)?\r?\n/).filter((p) => p.trim().length > 0);
    const metaPart = parts[0] ?? "";
    const dataPart = parts[1] ?? "";
    const metaBody = metaPart.split(/\r?\n\r?\n/).slice(1).join("\r\n\r\n").trim();
    const fileBody = dataPart.split(/\r?\n\r?\n/).slice(1).join("\r\n\r\n").replace(/\r?\n$/, "");
    return { metadata: JSON.parse(metaBody), body: fileBody };
  };

  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const method = (init?.method ?? "GET").toUpperCase();

    // 1. Upload endpoint (/upload/drive/v3/files or /files/:id)
    if (url.pathname.startsWith("/upload/drive/v3/files")) {
      const raw = Buffer.isBuffer(init?.body)
        ? init.body.toString("utf8")
        : typeof init?.body === "string"
          ? init.body
          : Buffer.from(init?.body as Uint8Array).toString("utf8");
      const { metadata, body } = extractMultipart(raw);
      const idMatch = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
      if (method === "PATCH" && idMatch) {
        const existing = files.get(idMatch[1]!);
        if (!existing) return new Response(JSON.stringify({ error: { message: "Not found" } }), { status: 404 });
        existing.content = body;
        existing.modifiedTime = new Date().toISOString();
        return new Response(JSON.stringify({ id: existing.id }), { status: 200 });
      }
      const id = nextId("file");
      files.set(id, {
        id,
        name: metadata.name ?? "unnamed",
        parentId: metadata.parents?.[0] ?? null,
        mimeType: "application/json",
        content: body,
        modifiedTime: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ id }), { status: 200 });
    }

    // 2. Folder creation
    if (url.pathname === "/drive/v3/files" && method === "POST") {
      const meta = JSON.parse(String(init?.body ?? "{}")) as { name: string; mimeType: string; parents?: string[] };
      const id = nextId("folder");
      files.set(id, {
        id,
        name: meta.name,
        parentId: meta.parents?.[0] ?? null,
        mimeType: meta.mimeType,
        content: "",
        modifiedTime: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ id }), { status: 200 });
    }

    // 3. List files
    if (url.pathname === "/drive/v3/files" && method === "GET") {
      const q = url.searchParams.get("q") ?? "";
      const matched = findByQuery(q).map((f) => ({
        id: f.id,
        name: f.name,
        modifiedTime: f.modifiedTime,
        size: String(Buffer.byteLength(f.content, "utf8")),
      }));
      return new Response(JSON.stringify({ files: matched }), { status: 200 });
    }

    // 4. Download media or delete
    const fileMatch = /^\/drive\/v3\/files\/([^/]+)$/.exec(url.pathname);
    if (fileMatch) {
      const id = fileMatch[1]!;
      if (method === "DELETE") {
        files.delete(id);
        return new Response(null, { status: 204 });
      }
      if (method === "GET" && url.searchParams.get("alt") === "media") {
        const f = files.get(id);
        if (!f) return new Response("Not found", { status: 404 });
        return new Response(f.content, { status: 200, headers: { "Content-Type": f.mimeType } });
      }
    }

    return new Response("Unhandled mock Drive route", { status: 404 });
  }) as typeof fetch;

  return { fetchImpl, files, folders };
}

describe("optimistic concurrency guard for journal.json", () => {
  it("allows first write when no journal exists yet", () => {
    const res = checkJournalConcurrency({
      existing: null,
      incoming: { entries: [{ id: "t1" }] },
      expectedStoredAt: null,
    });
    assert.equal(res.ok, true);
  });

  it("allows write when expectedStoredAt matches current Drive storedAt", () => {
    const res = checkJournalConcurrency({
      existing: { storedAt: 1000, entries: [{ id: "t1" }] },
      incoming: { entries: [{ id: "t1" }, { id: "t2" }] },
      expectedStoredAt: 1000,
    });
    assert.equal(res.ok, true);
  });

  it("blocks stale write with journal_conflict when another save changed journal.json", () => {
    const res = checkJournalConcurrency({
      existing: { storedAt: 2000, entries: [{ id: "t1" }, { id: "t2" }] },
      incoming: { entries: [{ id: "t1" }, { id: "t3" }] },
      expectedStoredAt: 1000,
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, "journal_conflict");
      assert.equal(res.currentStoredAt, 2000);
    }
  });

  it("blocks accidental empty overwrite of non-empty journal when expectedStoredAt is missing", () => {
    const res = checkJournalConcurrency({
      existing: { storedAt: 2000, entries: [{ id: "t1" }] },
      incoming: { entries: [] },
      expectedStoredAt: null,
    });
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.reason, "empty_overwrite_blocked");
    }
  });
});

describe("daily Drive backup rotation & tested restore round-trip", () => {
  it("keeps the 7 most recent daily backups and marks older ones expired", () => {
    const backups = Array.from({ length: 10 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, "0");
      return {
        id: `b_${day}`,
        name: `journal-backup-2026-12-${day}.json`,
        date: `2026-12-${day}`,
        modifiedTime: null,
        size: 100,
      };
    });
    const expired = selectExpiredBackups(backups, 7);
    assert.deepEqual(
      expired.map((b) => b.date),
      ["2026-12-03", "2026-12-02", "2026-12-01"],
    );
  });

  it("rejects malformed backup payloads", () => {
    assert.equal(validateBackupPayload(null).ok, false);
    assert.equal(validateBackupPayload({ entries: "nope", settings: {} }).ok, false);
    assert.equal(validateBackupPayload({ entries: [], settings: null }).ok, false);
    assert.equal(validateBackupPayload({ entries: [], settings: {} }).ok, true);
  });

  it("creates daily backups, prunes beyond 7 days, and restores with pre-restore safety snapshot + read-back", async () => {
    const { fetchImpl, files, folders } = createMockDriveFetch();
    const token = "mock-token";

    // Seed 9 consecutive daily backups; retention should keep 7
    const baseMs = Date.UTC(2026, 11, 10, 12, 0, 0);
    for (let dayOffset = 0; dayOffset < 9; dayOffset++) {
      const nowMs = baseMs + dayOffset * 86_400_000;
      const payload = {
        version: 2,
        storedAt: nowMs,
        entries: [{ id: `trade_day_${dayOffset}`, pnl: 100 * (dayOffset + 1) }],
        settings: { currency: "USD" },
      };
      const res = await ensureDailyDriveBackup(token, folders, payload, { nowMs, fetchImpl });
      assert.equal(res.created, true);
    }

    const listAfter = await listDailyDriveBackups(token, folders, fetchImpl);
    assert.equal(listAfter.length, 7);
    assert.equal(listAfter[0]?.date, backupDateKey(baseMs + 8 * 86_400_000));

    // Repeating same day without force is a no-op
    const sameDayMs = baseMs + 8 * 86_400_000 + 3_600_000;
    const dup = await ensureDailyDriveBackup(
      token,
      folders,
      { entries: [{ id: "new" }], settings: {} },
      { nowMs: sameDayMs, fetchImpl },
    );
    assert.equal(dup.created, false);

    // Seed a current live journal.json with corrupted/unwanted state, then restore Day 5 backup
    const liveJournal = {
      version: 2,
      storedAt: sameDayMs + 1000,
      entries: [{ id: "accidental_overwrite" }],
      settings: { currency: "USD" },
    };
    files.set("live_journal", {
      id: "live_journal",
      name: "journal.json",
      parentId: folders.journals,
      mimeType: "application/json",
      content: JSON.stringify(liveJournal),
      modifiedTime: new Date(sameDayMs + 1000).toISOString(),
    });

    const targetBackupName = backupFileName(backupDateKey(baseMs + 5 * 86_400_000));
    const restoreRes = await restoreDailyDriveBackup(token, folders, targetBackupName, {
      nowMs: sameDayMs + 5000,
      fetchImpl,
    });

    assert.equal(restoreRes.ok, true);
    assert.equal(restoreRes.tradeCount, 1);
    assert.ok(restoreRes.safetySnapshotName?.startsWith("journal-pre-restore-"));
    assert.ok(restoreRes.restoredStoredAt > liveJournal.storedAt);

    // Verify journal.json now has Day 5 trade and pre-restore snapshot preserved the overwritten copy
    const restoredFile = [...files.values()].find((f) => f.parentId === folders.journals && f.name === "journal.json");
    assert.ok(restoredFile);
    const restoredJson = JSON.parse(restoredFile.content) as { entries: Array<{ id: string }>; restoredFromBackup: string };
    assert.equal(restoredJson.entries[0]?.id, "trade_day_5");
    assert.equal(restoredJson.restoredFromBackup, targetBackupName);

    const safetyFile = [...files.values()].find((f) => f.name === restoreRes.safetySnapshotName);
    assert.ok(safetyFile);
    const safetyJson = JSON.parse(safetyFile.content) as { entries: Array<{ id: string }> };
    assert.equal(safetyJson.entries[0]?.id, "accidental_overwrite");
  });
});
