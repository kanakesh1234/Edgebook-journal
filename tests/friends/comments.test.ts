import assert from "node:assert/strict";
import { sanitizeCommentLinks } from "../../src/lib/server/friend-comments.ts";

// 1. Valid http/https links + inline body URLs are preserved and deduplicated
const valid = sanitizeCommentLinks(
  [
    { url: "https://www.tradingview.com/x/abcd1234/", label: "TradingView markup" },
    { url: "http://example.com/notes" },
  ],
  "Nice entry! Also check https://www.tradingview.com/x/abcd1234/ and https://youtu.be/dQw4w9WgXcQ.",
);

assert.equal(valid.length, 3);
assert.deepEqual(valid[0], { url: "https://www.tradingview.com/x/abcd1234/", label: "TradingView markup" });
assert.equal(valid[1]?.url, "http://example.com/notes");
assert.equal(valid[2]?.url, "https://youtu.be/dQw4w9WgXcQ");

// 2. Dangerous non-http(s) URLs (javascript:, data:, file:) are strictly rejected
const unsafe = sanitizeCommentLinks(
  [
    { url: "javascript:alert(1)", label: "bad" },
    { url: "data:text/html,<script>alert(1)</script>" },
    { url: "file:///etc/passwd" },
  ],
  "Look at javascript:alert(2) instead",
);
assert.equal(unsafe.length, 0);

console.log("friend-comments tests passed");
