/* SERVER-ONLY cron route authentication helper. */
import crypto from "node:crypto";
import { NextResponse } from "next/server";

export type CronAuthResult =
  | { ok: true }
  | { ok: false; status: 401 | 503; error: "unauthorized" | "cron_secret_not_configured" };

/**
 * Verifies Vercel Cron / scheduled-job requests using `CRON_SECRET`.
 * Fails CLOSED: if `CRON_SECRET` is unset or empty, every request is rejected with 503.
 * Never trusts spoofable headers like `x-vercel-cron` alone.
 */
export function verifyCronRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env,
): CronAuthResult {
  const secret = (env.CRON_SECRET ?? "").trim();
  if (!secret) {
    return { ok: false, status: 503, error: "cron_secret_not_configured" };
  }

  const header = (request.headers.get("authorization") ?? "").trim();
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  const token = match?.[1];
  if (!token) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  const expectedBuf = Buffer.from(secret, "utf8");
  const actualBuf = Buffer.from(token, "utf8");
  if (expectedBuf.length !== actualBuf.length || !crypto.timingSafeEqual(expectedBuf, actualBuf)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }

  return { ok: true };
}

/** Returns a NextResponse error if the cron request is unauthorized, or null when authorized. */
export function requireCronAuth(request: Request): NextResponse | null {
  const result = verifyCronRequest(request);
  if (result.ok) return null;
  return NextResponse.json({ ok: false, error: result.error }, { status: result.status });
}
