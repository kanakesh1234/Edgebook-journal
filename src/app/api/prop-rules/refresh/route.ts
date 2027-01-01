import { NextResponse } from "next/server";
import { applyPropRuleOverrides, PROP_FIRMS, PROP_PRESETS } from "@/lib/prop-presets";
import {
  isPropRefreshDue,
  type PropRefreshState,
} from "@/lib/prop-refresh";
import { isAdminDriveConfigured, readMetaJson, writeMetaJson } from "@/lib/server/admin-drive";
import { requireCronAuth } from "@/lib/server/cron-auth";
import { runLivePropRulesSync } from "@/lib/server/prop-scraper";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const LIVE_META_FILE = "prop-rules-live.json";

let cachedState: PropRefreshState | null = null;
let inflightRefresh: Promise<PropRefreshState> | null = null;

async function loadPersistedState(): Promise<PropRefreshState | null> {
  if (cachedState) return cachedState;
  if (!isAdminDriveConfigured()) return null;
  try {
    const stored = await readMetaJson<PropRefreshState | null>(LIVE_META_FILE, null);
    if (stored && typeof stored.nextRefreshAt === "string") {
      cachedState = stored;
      applyPropRuleOverrides(
        stored.presetOverrides,
        stored.firmVerifiedAt,
        stored.addedPresets ?? [],
        stored.firmNotes ?? {},
      );
      return stored;
    }
  } catch {
    // Non-fatal: fall back to fresh live fetch
  }
  return null;
}

async function persistState(state: PropRefreshState): Promise<void> {
  cachedState = state;
  applyPropRuleOverrides(
    state.presetOverrides,
    state.firmVerifiedAt,
    state.addedPresets ?? [],
    state.firmNotes ?? {},
  );
  if (!isAdminDriveConfigured()) return;
  try {
    await writeMetaJson(LIVE_META_FILE, state);
  } catch {
    // Non-fatal: state remains cached in memory and returned to caller
  }
}

async function performDailyRefresh(opts?: {
  force?: boolean;
  firmId?: string;
}): Promise<PropRefreshState> {
  if (inflightRefresh && !opts?.firmId) return inflightRefresh;

  const task = (async () => {
    const prevState = await loadPersistedState();
    const nextState = await runLivePropRulesSync({
      prevState,
      force: opts?.force,
      firmId: opts?.firmId,
    });
    await persistState(nextState);
    return nextState;
  })();

  if (!opts?.firmId) {
    inflightRefresh = task;
  }

  try {
    return await task;
  } finally {
    if (!opts?.firmId && inflightRefresh === task) {
      inflightRefresh = null;
    }
  }
}

export async function GET(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const url = new URL(req.url);
  const isCron = req.headers.get("x-vercel-cron") != null || url.searchParams.get("run") === "1";
  const force = url.searchParams.get("force") === "1";
  const firmId = url.searchParams.get("firm")?.trim() || undefined;

  let state = await loadPersistedState();
  if (!state || isCron || force || firmId || isPropRefreshDue(state)) {
    state = await performDailyRefresh({ force, firmId });
  }

  return NextResponse.json({
    ok: true,
    ...state,
    firmCount: PROP_FIRMS.length,
    presetCount: PROP_PRESETS.length,
  });
}

export async function POST(req: Request) {
  const denied = requireCronAuth(req);
  if (denied) return denied;

  const body = (await req.json().catch(() => ({}))) as {
    force?: boolean;
    firmId?: string;
  };
  const force = Boolean(body?.force);
  const firmId = typeof body?.firmId === "string" && body.firmId.trim() ? body.firmId.trim() : undefined;

  let state = await loadPersistedState();
  if (!state || force || firmId || isPropRefreshDue(state)) {
    state = await performDailyRefresh({ force, firmId });
  }

  return NextResponse.json({
    ok: true,
    ...state,
    firmCount: PROP_FIRMS.length,
    presetCount: PROP_PRESETS.length,
  });
}
