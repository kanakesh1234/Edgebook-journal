import assert from "node:assert/strict";
import {
  APPROVED_FIRM_LOGO_FILES,
  FIRM_LOGO_PRESETS,
  MAX_CUSTOM_LOGO_BYTES,
  computeFirmInitials,
  isSafeLocalLogoSrc,
  matchFirmPreset,
  migrateChallengeFirmFields,
  resolveFirmBadge,
  validateCustomLogoFile,
} from "../../src/lib/firm-logos";
import type { Challenge } from "../../src/lib/types";

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  ok  ${name}`);
  } catch (err) {
    console.error(`  FAIL ${name}`);
    throw err;
  }
}

console.log("firm-logos");

test("no approved local files yet (0 files in public/firm-logos/)", () => {
  assert.equal(Object.keys(APPROVED_FIRM_LOGO_FILES).length, 0);
});

test("presets cover My Funded Perps, Vest Markets, Tradeify Perps, and Other", () => {
  const ids = FIRM_LOGO_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ["my-funded-perps", "vest-markets", "tradeify-perps", "other"]);
});

test("rejects remote URLs (no hotlinking) and allows only local /firm-logos/ or base64 data URLs", () => {
  assert.equal(isSafeLocalLogoSrc("https:" + "//example.invalid/logo.png"), false);
  assert.equal(isSafeLocalLogoSrc("http:" + "//example.invalid/logo.svg"), false);
  assert.equal(isSafeLocalLogoSrc("/firm-logos/../secret.png"), false);
  assert.equal(isSafeLocalLogoSrc("/firms/tradeify-perps.png"), false);
  assert.equal(isSafeLocalLogoSrc("/firm-logos/tradeify-perps.svg"), true);
  assert.equal(isSafeLocalLogoSrc("data:image/png;base64,iVBORw0KGgo="), true);
});

test("computes deterministic initials for short, multi-word, long, and empty names", () => {
  assert.equal(computeFirmInitials("My Funded Perps"), "MF");
  assert.equal(computeFirmInitials("Vest Markets"), "VM");
  assert.equal(computeFirmInitials("Tradeify Perps"), "TP");
  assert.equal(computeFirmInitials("paper"), "PA");
  assert.equal(computeFirmInitials("A Very Long Proprietary Trading Firm Name With Many Words LLC 2026"), "AV");
  assert.equal(computeFirmInitials(""), "AC");
  assert.equal(computeFirmInitials(undefined), "AC");
});

test("resolves badges for all 3 presets, legacy aliases, and old challenges without firmId", () => {
  const mfp = resolveFirmBadge({ firmId: "myfundedperps", name: "MFP 10K" });
  assert.equal(mfp.firmId, "my-funded-perps");
  assert.equal(mfp.initials, "MF");
  assert.equal(mfp.logoSrc, null);
  assert.equal(mfp.alt, "My Funded Perps logo");

  const legacyVest = resolveFirmBadge({ name: "vest 5k" });
  assert.equal(legacyVest.firmId, "vest-markets");
  assert.equal(legacyVest.initials, "VM");
  assert.equal(legacyVest.logoSrc, null);

  const legacyPaper = resolveFirmBadge({ name: "paper" });
  assert.equal(legacyPaper.firmId, null);
  assert.equal(legacyPaper.initials, "PA");
  assert.equal(legacyPaper.logoSrc, null);

  const longName = resolveFirmBadge({
    name: "Ultra Long Proprietary Futures & Perpetuals Evaluation Challenge Account 500K",
    firmName: "Ultra Long Proprietary Futures & Perpetuals Capital Group International",
  });
  assert.equal(longName.initials, "UL");
  assert.equal(longName.logoSrc, null);
});

test("blocks hotlinked customLogoUrl and falls back to initials", () => {
  const badge = resolveFirmBadge({
    firmId: "tradeify-perps",
    firmName: "Tradeify Perps",
    customLogoUrl: "https:" + "//cdn.invalid/logo.png",
  });
  assert.equal(badge.logoSrc, null);
  assert.equal(badge.initials, "TP");
});

test("migration is non-destructive, keeps firmId optional, and is idempotent", () => {
  const oldChallenge: Challenge = {
    id: "ch-old-1",
    name: "paper",
    startingBalance: 10000,
    targetBalance: 12000,
    createdAt: 1700000000000,
  };
  const once = migrateChallengeFirmFields(oldChallenge);
  const twice = migrateChallengeFirmFields(once);
  assert.deepEqual(once, oldChallenge);
  assert.deepEqual(twice, once);
  assert.equal(once.firmId, undefined);

  const legacyAlias: Challenge = {
    id: "ch-mfp-1",
    name: "MFP 10K",
    firmId: "myfundedperps",
    createdAt: 1700000000000,
  };
  const migratedOnce = migrateChallengeFirmFields(legacyAlias);
  const migratedTwice = migrateChallengeFirmFields(migratedOnce);
  assert.equal(migratedOnce.firmId, "my-funded-perps");
  assert.equal(migratedOnce.firmName, "My Funded Perps");
  assert.deepEqual(migratedTwice, migratedOnce);

  const otherFirm: Challenge = {
    id: "ch-lucid-1",
    name: "LucidFlex 25K",
    firmId: "lucid-trading",
    firmName: "Lucid Trading",
    createdAt: 1700000000000,
  };
  assert.deepEqual(migrateChallengeFirmFields(otherFirm), otherFirm);
});

test("matchFirmPreset matches canonical IDs and aliases", () => {
  assert.equal(matchFirmPreset("myfundedperps")?.id, "my-funded-perps");
  assert.equal(matchFirmPreset("vest-markets")?.id, "vest-markets");
  assert.equal(matchFirmPreset("tradeify-perps")?.id, "tradeify-perps");
  assert.equal(matchFirmPreset("lucid-trading"), null);
});

test("validates custom logo uploads by MIME type and 256 KB size cap", () => {
  assert.equal(validateCustomLogoFile({ type: "image/png", size: 12_000 }).ok, true);
  assert.equal(validateCustomLogoFile({ type: "image/svg+xml", size: 4_000 }).ok, true);
  assert.equal(validateCustomLogoFile({ type: "image/gif", size: 4_000 }).ok, false);
  assert.equal(validateCustomLogoFile({ type: "image/png", size: MAX_CUSTOM_LOGO_BYTES + 1 }).ok, false);
  assert.equal(validateCustomLogoFile({ type: "image/png", size: 0 }).ok, false);
});
