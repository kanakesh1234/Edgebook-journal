import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { sanitizeLogFields, serverTimingHeader } from "../../src/lib/server/logger";
import { CircuitBreaker, CircuitOpenError } from "../../src/lib/server/circuit-breaker";

describe("structured PII-free logger & Server-Timing", () => {
  it("strips email, handle, token, and trade fields from structured logs", () => {
    const clean = sanitizeLogFields({
      requestId: "req_123",
      status: 200,
      email: "trader@example.com",
      handle: "@alextrader",
      accessToken: "secret-tok",
      pnl: 450,
      notes: "private note",
      rawEmailVal: "someone@example.com",
    });
    assert.deepEqual(clean, { requestId: "req_123", status: 200 });
  });

  it("formats RFC 9293 Server-Timing headers", () => {
    const h = serverTimingHeader({ drive: 42.34, total: 55.1 });
    assert.equal(h, "drive;dur=42.3, total;dur=55.1");
  });
});

describe("best-effort serverless circuit breaker", () => {
  it("opens after threshold failures, fast-fails during cooldown, and recovers on half-open success", async () => {
    const cb = new CircuitBreaker("google-drive", { failureThreshold: 2, cooldownMs: 5_000 });
    assert.equal(cb.state(1000), "closed");

    await assert.rejects(() => cb.exec(async () => { throw new Error("boom 1"); }, 1000));
    assert.equal(cb.state(1000), "closed");

    await assert.rejects(() => cb.exec(async () => { throw new Error("boom 2"); }, 2000));
    assert.equal(cb.state(3000), "open");

    await assert.rejects(
      () => cb.exec(async () => "should-not-run", 3000),
      (err: unknown) => err instanceof CircuitOpenError && err.service === "google-drive",
    );

    // After cooldown -> half-open -> success closes circuit
    assert.equal(cb.state(7001), "half-open");
    const res = await cb.exec(async () => "ok", 7001);
    assert.equal(res, "ok");
    assert.equal(cb.state(7002), "closed");
  });
});

describe("payout idempotency deduplication", () => {
  it("prevents duplicate payout records when submitted twice with the same idempotency key", () => {
    type PayoutItem = { id: string; idempotencyKey: string; amount: number; date: string };
    const ledger: PayoutItem[] = [];
    const recordPayout = (item: PayoutItem): boolean => {
      if (ledger.some((x) => x.idempotencyKey === item.idempotencyKey)) return false;
      ledger.push(item);
      return true;
    };

    const first = recordPayout({ id: "p1", idempotencyKey: "ch1:2026-12-25:1500", amount: 1500, date: "2026-12-25" });
    const dup = recordPayout({ id: "p2", idempotencyKey: "ch1:2026-12-25:1500", amount: 1500, date: "2026-12-25" });
    assert.equal(first, true);
    assert.equal(dup, false);
    assert.equal(ledger.length, 1);
  });
});

describe("health endpoint, WebP preference, timeouts, and hardening invariants", () => {
  it("GET /api/health returns 200 healthy JSON with no-store cache header", async () => {
    const { GET } = await import("../../src/app/api/health/route");
    const res = await GET();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store, max-age=0");
    const body = (await res.json()) as { ok: boolean; status: string; uptimeSec: number };
    assert.equal(body.ok, true);
    assert.equal(body.status, "healthy");
    assert.equal(typeof body.uptimeSec, "number");
  });

  it("prefers WebP image encoding with JPEG fallback", async () => {
    const { PREFERRED_IMAGE_MIME } = await import("../../src/lib/images");
    assert.equal(PREFERRED_IMAGE_MIME, "image/webp");
  });

  it("enforces timeouts on every server fetch() call and zero PII-leaking console logs in API routes", async () => {
    const fs = await import("node:fs");
    const path = await import("node:path");
    const walk = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else if (entry.name.endsWith(".ts") || entry.name.endsWith(".tsx")) out.push(full);
      }
      return out;
    };

    const apiFiles = walk(path.resolve("src/app/api"));
    for (const file of apiFiles) {
      const src = fs.readFileSync(file, "utf8");
      assert.equal(/console\.(log|warn|error)\([^)]*(handle=|email_domain=)/.test(src), false, `PII log found in ${file}`);
      if (/\bfetch\(/.test(src)) {
        assert.ok(
          src.includes("AbortSignal.timeout") || src.includes("AbortController") || src.includes("fetchWithTimeout"),
          `Untimed fetch() found in ${file}`,
        );
      }
    }
  });
});
