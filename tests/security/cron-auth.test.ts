import test from "node:test";
import assert from "node:assert/strict";
import { verifyCronRequest } from "../../src/lib/server/cron-auth";

function reqWithHeaders(headers: Record<string, string> = {}): Request {
  return new Request("http://localhost:3000/api/cron/firm-edge-refresh", {
    method: "GET",
    headers,
  });
}

test("CRON_SECRET unset fails closed with 503", () => {
  const res = verifyCronRequest(reqWithHeaders({ authorization: "Bearer anything" }), {});
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 503);
    assert.equal(res.error, "cron_secret_not_configured");
  }
});

test("CRON_SECRET whitespace-only fails closed with 503", () => {
  const res = verifyCronRequest(reqWithHeaders({ authorization: "Bearer test" }), {
    CRON_SECRET: "   ",
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 503);
  }
});

test("Missing Authorization header returns 401 even if x-vercel-cron is spoofed", () => {
  const res = verifyCronRequest(reqWithHeaders({ "x-vercel-cron": "1" }), {
    CRON_SECRET: "super-secret-cron-token",
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 401);
    assert.equal(res.error, "unauthorized");
  }
});

test("Wrong Bearer token returns 401", () => {
  const res = verifyCronRequest(reqWithHeaders({ authorization: "Bearer wrong-token" }), {
    CRON_SECRET: "super-secret-cron-token",
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.equal(res.status, 401);
  }
});

test("Exact CRON_SECRET Bearer token succeeds", () => {
  const res = verifyCronRequest(
    reqWithHeaders({ authorization: "Bearer super-secret-cron-token" }),
    { CRON_SECRET: "super-secret-cron-token" },
  );
  assert.equal(res.ok, true);
});
