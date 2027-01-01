import { NextResponse } from "next/server";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import type { ExportLessonRecord } from "@/lib/export-zip";
import type { PersistedSession } from "@/lib/backtesting/persistence";
import { defaultSettings, type JournalEntry, type JournalSettings, type NoTradeLog, type TradePlan } from "@/lib/types";
import { getGoogleConfig } from "@/lib/server/google-config";
import { APP_SESSION_COOKIE, openAppSession, readCookie, sealAppSession, type AppSession } from "@/lib/server/session";
import { newRequestId, resolveDriveForSession, withDrive } from "@/lib/server/authed-drive";
import { AI_DOSSIER_FILE, getFile, readJournalDoc, writeAiDossierDoc } from "@/lib/server/drive";
import { readLessons } from "@/lib/server/lessons-store";
import { blocksToHtml, coverOf, hookOf, readMinutes, textOf } from "@/lib/server/lessons-html";
import { listAccounts } from "@/lib/server/accounts";
import { listFor } from "@/lib/server/friends";
import {
  generateAiChatDossier,
  generateBashScript,
  generatePowerShellScript,
  mergeCliBundles,
  type ExportBundle,
} from "@/lib/server/cli-bridge-scripts";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

const exportCache = new Map<string, ExportBundle>();
const CACHE_DIR = path.join(os.tmpdir(), "edgebook-cli-exports");
try {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
} catch {
  // Ignore temp dir errors on read-only environments
}

function saveBundle(key: string, bundle: ExportBundle) {
  exportCache.set(key, bundle);
  try {
    fs.writeFileSync(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(bundle), "utf-8");
  } catch {
    // Memory cache remains active
  }
}

function loadBundle(key: string): ExportBundle | null {
  const mem = exportCache.get(key);
  if (mem) return mem;
  try {
    const file = path.join(CACHE_DIR, `${key}.json`);
    if (fs.existsSync(file)) {
      const data = JSON.parse(fs.readFileSync(file, "utf-8")) as ExportBundle;
      exportCache.set(key, data);
      return data;
    }
  } catch {
    // Fall back to null
  }
  return null;
}

async function loadLessonsForUser(email: string): Promise<ExportLessonRecord[]> {
  try {
    const [friends, allLessons, accounts] = await Promise.all([listFor(email), readLessons(), listAccounts()]);
    const visibleAuthors = new Set<string>([email]);
    for (const f of friends) {
      if (f.status === "accepted") visibleAuthors.add(f.from === email ? f.to : f.from);
    }
    const byEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a]));
    const who = (em: string) => {
      const a = byEmail.get(em.toLowerCase());
      return { handle: a?.handle ?? "trader", name: a?.name?.split(" ")[0] ?? a?.handle ?? "Trader" };
    };
    return allLessons
      .filter((l) => visibleAuthors.has(l.author))
      .map((l) => {
        const html = l.html ?? blocksToHtml(l.blocks ?? []);
        return {
          id: l.id,
          title: l.title,
          subtitle: l.subtitle,
          html,
          cover: l.cover ?? coverOf(html),
          customCover: l.cover ?? null,
          excerpt: textOf(html).slice(0, 180),
          hook: hookOf(html),
          readMins: readMinutes(html),
          createdAt: l.createdAt,
          author: who(l.author),
          bylines: l.bylines ?? [],
          mine: l.author === email,
          likes: l.likes.length,
          likedByMe: l.likes.includes(email),
          reposts: l.reposts.length,
          repostedByMe: l.reposts.includes(email),
          savedByMe: (l.saves ?? []).includes(email),
          comments: l.comments.map((c) => ({ id: c.id, body: c.body, at: c.at, by: who(c.by).name })),
        };
      });
  } catch {
    return [];
  }
}

/** Pulls the trader's entire historical + live journal, backtests, and lessons directly from Google Drive. */
async function loadServerDriveBundle(session: AppSession): Promise<ExportBundle | null> {
  const config = getGoogleConfig();
  if (!config) return null;
  const resolved = await resolveDriveForSession(session, config);
  if (!resolved.ok) return null;

  const requestId = newRequestId();
  const [doc, backtestsRaw, lessons] = await Promise.all([
    withDrive(resolved.drive, "cliBridgeJournal", requestId, (t) => readJournalDoc(t, resolved.drive.folders)).catch(() => null),
    withDrive(resolved.drive, "cliBridgeBacktests", requestId, async (t) => {
      const blob = await getFile(t, resolved.drive.folders.journals, "backtests.json");
      if (!blob) return [] as PersistedSession[];
      const parsed = JSON.parse(await blob.text()) as { sessions?: PersistedSession[] };
      return Array.isArray(parsed.sessions) ? parsed.sessions : [];
    }).catch(() => [] as PersistedSession[]),
    loadLessonsForUser(session.email),
  ]);

  if (!doc || typeof doc !== "object") {
    return {
      entries: [],
      challenges: [],
      plans: [],
      dayLogs: [],
      lessons,
      backtestSessions: backtestsRaw.filter((s) => !s?.config?.journalReplay && !s?.config?.replayTrade),
      createdAt: Date.now(),
    };
  }

  const d = doc as {
    entries?: JournalEntry[];
    plans?: TradePlan[];
    dayLogs?: NoTradeLog[];
    settings?: JournalSettings;
    storedAt?: number;
    deletedEntryIds?: Record<string, number>;
    deletedPlanIds?: Record<string, number>;
    deletedDayLogs?: Record<string, number>;
    deletedSetupIds?: Record<string, number>;
    deletedChallengeIds?: Record<string, number>;
  };
  const settings = d.settings ?? defaultSettings();
  return {
    entries: Array.isArray(d.entries) ? d.entries : [],
    challenges: Array.isArray(settings.challenges) ? settings.challenges : [],
    plans: Array.isArray(d.plans) ? d.plans : [],
    dayLogs: Array.isArray(d.dayLogs) ? d.dayLogs : [],
    settings,
    lessons,
    backtestSessions: backtestsRaw.filter((s) => !s?.config?.journalReplay && !s?.config?.replayTrade),
    storedAt: typeof d.storedAt === "number" ? d.storedAt : undefined,
    deletedEntryIds: d.deletedEntryIds,
    deletedPlanIds: d.deletedPlanIds,
    deletedDayLogs: d.deletedDayLogs,
    deletedSetupIds: d.deletedSetupIds,
    deletedChallengeIds: d.deletedChallengeIds,
    createdAt: Date.now(),
  };
}

export async function POST(request: Request) {
  if (rateLimited(`cli-bridge:post:${clientKey(request)}`, 20, 60_000)) return tooManyRequestsResponse(60);

  const parsed = await readBoundedJson<Partial<ExportBundle> & { syncDrive?: boolean }>(request, 8 * 1024 * 1024);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status });

  try {
    const body = parsed.value;
    const key = crypto.randomBytes(12).toString("hex");

    const bundle: ExportBundle = {
      entries: Array.isArray(body.entries) ? body.entries : [],
      challenges: Array.isArray(body.challenges) ? body.challenges : [],
      plans: Array.isArray(body.plans) ? body.plans : [],
      dayLogs: Array.isArray(body.dayLogs) ? body.dayLogs : [],
      settings: body.settings,
      lessons: Array.isArray(body.lessons) ? body.lessons : undefined,
      backtestSessions: Array.isArray(body.backtestSessions)
        ? body.backtestSessions.filter((s) => !s?.config?.journalReplay && !s?.config?.replayTrade)
        : undefined,
      deletedEntryIds: body.deletedEntryIds,
      deletedPlanIds: body.deletedPlanIds,
      deletedDayLogs: body.deletedDayLogs,
      deletedSetupIds: body.deletedSetupIds,
      deletedChallengeIds: body.deletedChallengeIds,
      createdAt: Date.now(),
    };

    saveBundle(key, bundle);

    let token: string | null = null;
    let driveConnected = false;
    let driveSynced = false;
    const config = getGoogleConfig();
    if (config) {
      const cookie = readCookie(request, APP_SESSION_COOKIE);
      const session = openAppSession(cookie, config.tokenSecret);
      if (session) {
        token = sealAppSession(session, config.tokenSecret);
        driveConnected = true;

        if (body.syncDrive) {
          try {
            const resolved = await resolveDriveForSession(session, config);
            if (resolved.ok) {
              const driveBundle = await loadServerDriveBundle(session).catch(() => null);
              const merged = mergeCliBundles(driveBundle, bundle);
              const markdown = generateAiChatDossier(merged, { includeLessons: true });
              const requestId = newRequestId();
              await withDrive(resolved.drive, "syncAiDossier", requestId, (t) =>
                writeAiDossierDoc(t, resolved.drive.folders, markdown),
              );
              driveSynced = true;
            }
          } catch (syncErr) {
            console.warn("[CLI_BRIDGE] Drive AI dossier sync skipped:", syncErr instanceof Error ? syncErr.message : syncErr);
          }
        }
      }
    }

    return NextResponse.json({
      key,
      token,
      driveConnected,
      driveSynced,
      driveFile: driveConnected ? `EdgeBook/${AI_DOSSIER_FILE}` : null,
    });
  } catch (err) {
    console.error("[CLI_BRIDGE] Failed to register export bundle:", err);
    return NextResponse.json({ error: "failed_to_register" }, { status: 400 });
  }
}

export async function GET(request: Request) {
  if (rateLimited(`cli-bridge:get:${clientKey(request)}`, 60, 60_000)) return tooManyRequestsResponse(60);

  const ua = request.headers.get("user-agent") || "";
  const uaLow = ua.toLowerCase();
  const isCurl = uaLow.includes("curl");
  const isPowerShell = uaLow.includes("powershell") || uaLow.includes("windowspowershell");
  const url = new URL(request.url);
  const origin = url.origin;
  const key = url.searchParams.get("k");
  const token = url.searchParams.get("t");
  const format = url.searchParams.get("format");
  const scope = url.searchParams.get("scope");
  const download = url.searchParams.get("download") === "1";

  const memBundle = key ? loadBundle(key) : null;
  let driveBundle: ExportBundle | null = null;

  const config = getGoogleConfig();
  if (config) {
    const rawSession = token || readCookie(request, APP_SESSION_COOKIE);
    const session = openAppSession(rawSession, config.tokenSecret);
    if (session) {
      driveBundle = await loadServerDriveBundle(session).catch(() => null);
    }
  }

  const bundle = mergeCliBundles(driveBundle, memBundle);

  if (format === "md" || format === "dossier") {
    const isCompact = scope === "compact";
    const markdown = generateAiChatDossier(bundle, {
      maxTrades: isCompact ? 30 : Infinity,
      maxPlans: isCompact ? 20 : Infinity,
      includeLessons: !isCompact,
    });
    const headers: Record<string, string> = {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "no-store",
    };
    if (download) {
      headers["Content-Disposition"] = `attachment; filename="${AI_DOSSIER_FILE}"`;
    }
    return new NextResponse(markdown, { status: 200, headers });
  }

  const syncParams = new URLSearchParams();
  if (token) syncParams.set("t", token);
  else if (key) syncParams.set("k", key);
  const syncQuery = syncParams.toString() ? `?${syncParams.toString()}` : "";

  if (format === "ps1" || isPowerShell) {
    return new NextResponse(generatePowerShellScript(origin, bundle, syncQuery), {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  if (isCurl || format === "sh") {
    return new NextResponse(generateBashScript(origin, bundle, syncQuery), {
      status: 200,
      headers: {
        "Content-Type": "text/x-shellscript; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }

  const psParams = new URLSearchParams(syncParams);
  psParams.set("format", "ps1");
  const psQuery = `?${psParams.toString()}`;

  return NextResponse.json({
    name: "edgebook-bridge",
    command: `curl -fsSL "${origin}/api/cli/bridge${syncQuery}" | bash && cd edgebook-journal && agy`,
    windowsCommand: `irm "${origin}/api/cli/bridge${psQuery}" | iex; cd edgebook-journal; agy`,
    tradesSynced: bundle?.entries.length ?? 0,
    challengesSynced: bundle?.challenges.length ?? 0,
    plansSynced: bundle?.plans.length ?? 0,
    lessonsSynced: bundle?.lessons?.length ?? 0,
    source: driveBundle ? "google_drive" : memBundle ? "session_snapshot" : "none",
    targetDir: "edgebook-journal",
    reportsDir: "edgebook-journal/reports",
  });
}
