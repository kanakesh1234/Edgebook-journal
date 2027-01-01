import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MASKED_BALANCE, formatMoney, formatSignedMoney } from "../../src/lib/format.ts";

// 1. formatSignedMoney / formatMoney masking behavior
assert.equal(formatSignedMoney(450, "USD", { masked: true }), MASKED_BALANCE);
assert.equal(formatSignedMoney(-125.5, "USD", { masked: true }), MASKED_BALANCE);
assert.equal(formatSignedMoney(0, "USD", { masked: true }), MASKED_BALANCE);
assert.equal(formatMoney(25450, "USD", { masked: true }), MASKED_BALANCE);
assert.equal(formatSignedMoney(450, "USD", { masked: false }), "+$450");
assert.equal(formatSignedMoney(-450, "USD", { masked: false }), "−$450");

// 2. Regression guard: critical PnL surfaces must wire hideBalances into formatSignedMoney
const root = path.resolve(import.meta.dirname, "../..");
const guardedFiles = [
  "src/components/journal/entry-detail-modal.tsx",
  "src/components/journal/entry-card.tsx",
  "src/app/(workspace)/journal/page.tsx",
  "src/app/(workspace)/review/[id]/page.tsx",
  "src/components/journal/stop-trail-card.tsx",
  "src/components/lab/challenges.tsx",
];

for (const rel of guardedFiles) {
  const src = fs.readFileSync(path.join(root, rel), "utf8");
  assert.ok(
    src.includes("hideBalances") && src.includes("masked: hideBalances"),
    `${rel} must respect hideBalances when formatting PnL/balances`,
  );
}

console.log("[TEST] balance-privacy.test.ts passed");
