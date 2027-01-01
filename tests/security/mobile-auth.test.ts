import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
  __resetMobileAuthCodesForTests,
  buildMobileAuthDeepLink,
  buildMobileAuthFallbackHtml,
  consumeMobileAuthCode,
  createMobileAuthCode,
  isAndroidAppRequest,
  MOBILE_AUTH_COOKIE,
  MOBILE_CODE_TTL_MS,
} from "../../src/lib/server/mobile-auth";
import { getPublicOrigin, openAppSession, sealAppSession } from "../../src/lib/server/session";

describe("Android WebView platform detection", () => {
  it("detects EdgebookAndroidApp User-Agent", () => {
    const req = new Request("https://edgebook.example/api/auth/google/start", {
      headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14) EdgebookAndroidApp/1.0" },
    });
    assert.equal(isAndroidAppRequest(req), true);
  });

  it("detects ?platform=android query parameter", () => {
    const req = new Request("https://edgebook.example/api/auth/google/start?platform=android", {
      headers: { "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0 Mobile" },
    });
    assert.equal(isAndroidAppRequest(req), true);

    const reqUpper = new Request("https://edgebook.example/api/auth/google/start?platform=Android");
    assert.equal(isAndroidAppRequest(reqUpper), true);
  });

  it("returns false for desktop and standard mobile browsers", () => {
    const desktopReq = new Request("https://edgebook.example/api/auth/google/start?next=%2Fdashboard", {
      headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36" },
    });
    const mobileBrowserReq = new Request("https://edgebook.example/api/auth/google/start?next=%2Fdashboard", {
      headers: { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1" },
    });
    assert.equal(isAndroidAppRequest(desktopReq), false);
    assert.equal(isAndroidAppRequest(mobileBrowserReq), false);
  });
});

describe("mobile one-time auth exchange codes", () => {
  const secret = "unit-test-mobile-auth-secret-32-bytes";

  beforeEach(() => {
    __resetMobileAuthCodesForTests();
  });

  it("issues an encrypted 60-second single-use code and builds edgebook:// deep link", () => {
    const now = 1_700_000_000_000;
    const code = createMobileAuthCode(
      { email: "Trader@Example.com", name: "Trader", sub: "google-sub-1", next: "/dashboard" },
      secret,
      now,
    );
    assert.ok(code.length > 20);
    assert.equal(code.includes("Trader@Example.com"), false);
    assert.equal(code.includes("google-sub-1"), false);

    const deepLink = buildMobileAuthDeepLink(code);
    assert.ok(deepLink.startsWith("edgebook://auth-callback?code="));
    const parsedLink = new URL(deepLink);
    assert.equal(parsedLink.protocol, "edgebook:");
    assert.equal(parsedLink.host, "auth-callback");
    assert.equal(parsedLink.searchParams.get("code"), code);

    const first = consumeMobileAuthCode(code, secret, now + 5_000);
    assert.ok(first);
    assert.equal(first.session.email, "trader@example.com");
    assert.equal(first.session.name, "Trader");
    assert.equal(first.session.sub, "google-sub-1");
    assert.equal(first.next, "/dashboard");

    // Second use must be rejected (single-use)
    const second = consumeMobileAuthCode(code, secret, now + 5_001);
    assert.equal(second, null);
  });

  it("rejects codes after the 60-second TTL", () => {
    const now = 1_700_000_000_000;
    const code = createMobileAuthCode(
      { email: "trader@example.com", name: "Trader", sub: "123" },
      secret,
      now,
    );
    assert.equal(consumeMobileAuthCode(code, secret, now + MOBILE_CODE_TTL_MS + 1), null);
  });

  it("allows consumption right up to the 60-second boundary", () => {
    const now = 1_700_000_000_000;
    const code = createMobileAuthCode(
      { email: "trader@example.com", name: "Trader", sub: "123" },
      secret,
      now,
    );
    const consumed = consumeMobileAuthCode(code, secret, now + MOBILE_CODE_TTL_MS);
    assert.ok(consumed);
    assert.equal(consumed.session.email, "trader@example.com");
  });

  it("rejects tampered codes, wrong secrets, and cross-purpose session tokens", () => {
    const now = 1_700_000_000_000;
    const code = createMobileAuthCode(
      { email: "trader@example.com", name: "Trader", sub: "123" },
      secret,
      now,
    );
    const tampered = code.slice(0, -2) + (code.endsWith("AA") ? "BB" : "AA");
    assert.equal(consumeMobileAuthCode(tampered, secret, now), null);
    assert.equal(consumeMobileAuthCode(code, "wrong-secret", now), null);

    // Normal session cookie cannot be used as a mobile exchange code, and vice versa
    const sessionToken = sealAppSession({ email: "trader@example.com", name: "Trader", sub: "123" }, secret);
    assert.equal(consumeMobileAuthCode(sessionToken, secret, now), null);
    assert.equal(openAppSession(code, secret), null);
  });

  it("sanitizes unsafe next redirect paths to /dashboard", () => {
    const now = 1_700_000_000_000;
    const code = createMobileAuthCode(
      { email: "trader@example.com", name: "Trader", sub: "123", next: "//evil.example/phish" },
      secret,
      now,
    );
    const consumed = consumeMobileAuthCode(code, secret, now);
    assert.ok(consumed);
    assert.equal(consumed.next, "/dashboard");
  });
});

describe("mobile auth fallback page & cookie", () => {
  it("uses edgebook_mobile_auth cookie name", () => {
    assert.equal(MOBILE_AUTH_COOKIE, "edgebook_mobile_auth");
  });

  it("renders auto-redirect and Return to Edgebook App button with escaped deep link", () => {
    const deepLink = buildMobileAuthDeepLink("iv123.tag456.cipher789");
    const html = buildMobileAuthFallbackHtml(deepLink);
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0;url=${deepLink}" />`));
    assert.ok(html.includes(`href="${deepLink}"`));
    assert.ok(html.includes("Return to Edgebook App"));
    assert.ok(html.includes(`window.location.replace("${deepLink}");`));

    const hostile = buildMobileAuthFallbackHtml('edgebook://auth-callback?code="><script>alert(1)</script>');
    assert.equal(hostile.includes("<script>alert(1)</script>"), false);
    assert.ok(hostile.includes("&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"));
    assert.ok(hostile.includes("\\u003cscript\\u003ealert(1)\\u003c/script\\u003e"));
  });
});

describe("getPublicOrigin", () => {
  it("normalizes 0.0.0.0 to localhost and honors forwarded headers", () => {
    const localReq = new Request("http://0.0.0.0:3000/api/auth/mobile-callback");
    assert.equal(getPublicOrigin(localReq), "http://localhost:3000");

    const prodReq = new Request("http://internal:3000/api/auth/mobile-callback", {
      headers: { "x-forwarded-host": "edgebook.app", "x-forwarded-proto": "https" },
    });
    assert.equal(getPublicOrigin(prodReq), "https://edgebook.app");
  });
});
