import { NextResponse } from "next/server";
import { PROP_FIRMS, PROP_PRESETS } from "@/lib/prop-presets";
import {
  computeNextRefreshAt,
  isPropRefreshDue,
  type PropRefreshState,
} from "@/lib/prop-refresh";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cachedState: PropRefreshState | null = null;
let inflightRefresh: Promise<PropRefreshState> | null = null;

async function checkUrlReachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "HEAD",
      redirect: "follow",
      signal: AbortSignal.timeout(3500),
    });
    if (res.ok || res.status === 403 || res.status === 429) return true;
    if (res.status === 405) {
      const getRes = await fetch(url, {
        method: "GET",
        redirect: "follow",
        signal: AbortSignal.timeout(3500),
      });
      return getRes.ok || getRes.status === 403 || getRes.status === 429;
    }
    return false;
  } catch {
    return false;
  }
}

async function performDailyRefresh(): Promise<PropRefreshState> {
  if (inflightRefresh) return inflightRefresh;

  inflightRefresh = (async () => {
    const now = new Date();
    const todayYmd = now.toISOString().slice(0, 10);
    const firmVerifiedAt: Record<string, string> = {
      ...(cachedState?.firmVerifiedAt ?? {}),
    };

    const checks = await Promise.all(
      PROP_FIRMS.map(async (firm) => {
        const target =
          firm.sources[0] ||
          (firm.website
            ? firm.website.startsWith("http")
              ? firm.website
              : `https://${firm.website}`
            : null);
        if (!target) return { id: firm.id, ok: false };
        const ok = await checkUrlReachable(target);
        return { id: firm.id, ok };
      }),
    );

    let reachableFirms = 0;
    for (const c of checks) {
      if (c.ok) {
        reachableFirms += 1;
        firmVerifiedAt[c.id] = todayYmd;
      }
    }

    const nextState: PropRefreshState = {
      lastRefreshedAt: now.toISOString(),
      nextRefreshAt: computeNextRefreshAt(now.getTime()),
      presetOverrides: cachedState?.presetOverrides ?? {},
      firmVerifiedAt,
      checkedFirms: checks.length,
      reachableFirms,
    };
    cachedState = nextState;
    return nextState;
  })();

  try {
    return await inflightRefresh;
  } finally {
    inflightRefresh = null;
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const isCron = req.headers.get("x-vercel-cron") != null || url.searchParams.get("run") === "1";

  let state = cachedState;
  if (!state || isCron || isPropRefreshDue(state)) {
    state = await performDailyRefresh();
  }

  return NextResponse.json({
    ok: true,
    ...state,
    firmCount: PROP_FIRMS.length,
    presetCount: PROP_PRESETS.length,
  });
}

export async function POST() {
  const state = await performDailyRefresh();
  return NextResponse.json({
    ok: true,
    ...state,
    firmCount: PROP_FIRMS.length,
    presetCount: PROP_PRESETS.length,
  });
}
