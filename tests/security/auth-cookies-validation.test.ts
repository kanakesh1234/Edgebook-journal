import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  APP_SESSION_COOKIE,
  OAUTH_STATE_COOKIE,
  openAppSession,
  safeNextPath,
  sealAppSession,
  sessionCookieOptions,
} from "../../src/lib/server/session";
import { rateLimited } from "../../src/lib/server/auth";
import {
  assertEnum,
  assertFiniteNumber,
  assertPlainObject,
  assertString,
  readBoundedJson,
} from "../../src/lib/server/validate";

describe("session cookie security flags & signing", () => {
  const secret = "unit-test-hmac-secret-32-bytes-minimum";

  it("sets HttpOnly, SameSite=lax, and Secure=true for HTTPS / x-forwarded-proto=https", () => {
    const httpsReq = new Request("https://localhost/api/auth/google/callback", {
      headers: { "x-forwarded-proto": "https" },
    });
    const opts = sessionCookieOptions(httpsReq);
    assert.equal(opts.httpOnly, true);
    assert.equal(opts.secure, true);
    assert.equal(opts.sameSite, "lax");
    assert.equal(opts.path, "/");

    const httpReq = new Request("http://localhost:3000/api/auth/google/callback");
    const devOpts = sessionCookieOptions(httpReq);
    assert.equal(devOpts.httpOnly, true);
    assert.equal(devOpts.secure, false);
    assert.equal(devOpts.sameSite, "lax");

    assert.equal(APP_SESSION_COOKIE, "edgebook.session");
    assert.equal(OAUTH_STATE_COOKIE, "edgebook.oauth.state");
  });

  it("seals and opens valid sessions and rejects tampered or expired cookies", () => {
    const sealed = sealAppSession({ email: "trader@example.com", name: "Trader", sub: "123" }, secret);
    const opened = openAppSession(sealed, secret);
    assert.ok(opened);
    assert.equal(opened.email, "trader@example.com");

    // Wrong secret fails
    assert.equal(openAppSession(sealed, "wrong-secret"), null);

    // Tampered payload fails
    const tampered = sealed.slice(0, -2) + (sealed.endsWith("AA") ? "BB" : "AA");
    assert.equal(openAppSession(tampered, secret), null);

    // Expired session fails
    const expiredBody = JSON.stringify({ email: "a@b.com", name: "A", sub: "1", exp: Date.now() - 10_000 });
    const expiredCookie = Buffer.from(JSON.stringify({ body: expiredBody, mac: "bad" })).toString("base64url");
    assert.equal(openAppSession(expiredCookie, secret), null);
  });

  it("blocks open-redirect paths in safeNextPath", () => {
    assert.equal(safeNextPath("/dashboard"), "/dashboard");
    assert.equal(safeNextPath("/journal?tab=all"), "/journal?tab=all");
    assert.equal(safeNextPath("//evil.test/steal"), "/dashboard");
    assert.equal(safeNextPath("/\\evil.test"), "/dashboard");
    assert.equal(safeNextPath("https://evil.test"), "/dashboard");
    assert.equal(safeNextPath("/ok\nSet-Cookie: evil=1"), "/dashboard");
  });
});

describe("in-memory sliding-window rate limiter & input validators", () => {
  it("rate-limits requests above max inside window", () => {
    const key = `test:rl:${Date.now()}:${Math.random()}`;
    assert.equal(rateLimited(key, 3, 60_000), false);
    assert.equal(rateLimited(key, 3, 60_000), false);
    assert.equal(rateLimited(key, 3, 60_000), false);
    assert.equal(rateLimited(key, 3, 60_000), true);
  });

  it("validates bounded JSON, strings, finite numbers, enums, and plain objects", async () => {
    const okReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      body: JSON.stringify({ action: "snapshot" }),
    });
    const parsed = await readBoundedJson<{ action: string }>(okReq, 1024);
    assert.equal(parsed.ok, true);

    const bigReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      body: JSON.stringify({ data: "x".repeat(2048) }),
    });
    const tooBig = await readBoundedJson(bigReq, 512);
    assert.equal(tooBig.ok, false);
    if (!tooBig.ok) assert.equal(tooBig.status, 413);

    const badJsonReq = new Request("http://localhost:3000/api/test", {
      method: "POST",
      body: "{not-json",
    });
    const badJson = await readBoundedJson(badJsonReq, 1024);
    assert.equal(badJson.ok, false);
    if (!badJson.ok) assert.equal(badJson.status, 400);

    assert.equal(assertPlainObject([], "obj").ok, false);
    assert.equal(assertPlainObject({ a: 1 }, "obj").ok, true);
    assert.equal(assertString("  hi ", "name", { min: 2, trim: true }).ok, true);
    assert.equal(assertString("a", "name", { min: 2 }).ok, false);
    assert.equal(assertFiniteNumber(Number.NaN, "n").ok, false);
    assert.equal(assertFiniteNumber(10, "n", { min: 1, max: 20 }).ok, true);
    assert.equal(assertEnum("restore", "action", ["snapshot", "restore"] as const).ok, true);
    assert.equal(assertEnum("drop", "action", ["snapshot", "restore"] as const).ok, false);
  });
});
