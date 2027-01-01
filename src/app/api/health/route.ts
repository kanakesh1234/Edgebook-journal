import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const STARTED_AT = Date.now();

/**
 * Lightweight liveness / post-deploy smoke-check endpoint for CI rollback verification.
 * Returns HTTP 200 with no PII and no external dependencies.
 */
export async function GET() {
  return NextResponse.json(
    {
      ok: true,
      status: "healthy",
      uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000),
      commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? "local",
      timestamp: new Date().toISOString(),
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
