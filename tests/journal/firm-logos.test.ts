import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  APPROVED_FIRM_LOGO_FILES,
  FIRM_LOGO_PRESETS,
  MAX_CUSTOM_LOGO_BYTES,
  computeFirmInitials,
  isSafeLocalLogoSrc,
  matchFirmPreset,
  migrateChallengeFirmFields,
  resolveFirmBadge,
  resolvePropFirmMeta,
  validateCustomLogoFile,
} from "../../src/lib/firm-logos";
import { PROP_FIRMS } from "../../src/lib/prop-presets";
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

test("no approved additive files yet in public/firm-logos/", () => {
  assert.equal(Object.keys(APPROVED_FIRM_LOGO_FILES).length, 0);
});

test("presets cover MyFundedPerps, Vest Markets, Tradeify Perps, and Other", () => {
  const ids = FIRM_LOGO_PRESETS.map((p) => p.id);
  assert.deepEqual(ids, ["myfundedperps", "vest-markets", "tradeify-perps", "other"]);
});

test("rejects remote URLs (no hotlinking) and allows only local /firms/, /firm-logos/, or base64 data URLs", () => {
  assert.equal(isSafeLocalLogoSrc("https:" + "//example.invalid/logo.png"), false);
  assert.equal(isSafeLocalLogoSrc("http:" + "//example.invalid/logo.svg"), false);
  assert.equal(isSafeLocalLogoSrc("/firm-logos/../secret.png"), false);
  assert.equal(isSafeLocalLogoSrc("/firms/../secret.png"), false);
  assert.equal(isSafeLocalLogoSrc("/firms/tradeify-perps.png"), true);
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

test("resolves existing PROP_FIRMS and /firms/* logos for known firms and legacy aliases", () => {
  const firmsDir = path.join(process.cwd(), "public", "firms");

  const lucid = resolveFirmBadge({ firmId: "lucid-trading", firmName: "Lucid Trading", name: "LucidFlex 25K" });
  assert.equal(lucid.propFirm?.id, "lucid-trading");
  assert.equal(fs.existsSync(path.join(firmsDir, "lucid-trading.png")), true);

  const tradeifyPerps = resolveFirmBadge({ firmId: "tradeify-perps", firmName: "Tradeify Perps", name: "Tradeify Perps $5K" });
  assert.equal(tradeifyPerps.propFirm?.id, "tradeify-perps");
  assert.equal(fs.existsSync(path.join(firmsDir, "tradeify-perps.png")), true);

  const mfp = resolveFirmBadge({ firmId: "my-funded-perps", name: "MFP 10K" });
  assert.equal(mfp.firmId, "myfundedperps");
  assert.equal(mfp.propFirm?.id, "myfundedperps");
  assert.equal(fs.existsSync(path.join(firmsDir, "myfundedperps.png")), true);

  const legacyVest = resolveFirmBadge({ name: "vest 5k" });
  assert.equal(legacyVest.firmId, "vest-markets");
  assert.equal(legacyVest.propFirm?.id, "vest-markets");
  assert.equal(fs.existsSync(path.join(firmsDir, "vest-markets.svg")), true);

  const legacyLucid = resolveFirmBadge({ name: "Lucid" });
  assert.equal(legacyLucid.propFirm?.id, "lucid-trading");

  const legacyPaper = resolveFirmBadge({ name: "paper" });
  assert.equal(legacyPaper.firmId, null);
  assert.equal(legacyPaper.propFirm, null);
  assert.equal(legacyPaper.initials, "PA");
  assert.equal(legacyPaper.logoSrc, null);
});

test("resolvePropFirmMeta distinguishes Tradeify Perps from Tradeify", () => {
  assert.equal(resolvePropFirmMeta({ firmName: "Tradeify Perps" })?.id, "tradeify-perps");
  assert.equal(resolvePropFirmMeta({ firmName: "Tradeify" })?.id, "tradeify");
});

test("blocks hotlinked customLogoUrl and falls back safely", () => {
  const badge = resolveFirmBadge({
    name: "Custom Firm",
    customLogoUrl: "https:" + "//cdn.invalid/logo.png",
  });
  assert.equal(badge.logoSrc, null);
  assert.equal(badge.customLogoSrc, null);
  assert.equal(badge.initials, "CF");
});

test("accepts validated local customLogoUrl for custom firms", () => {
  const dataUrl = "data:image/png;base64,iVBORw0KGgo=";
  const badge = resolveFirmBadge({
    name: "My Custom Prop",
    customLogoUrl: dataUrl,
  });
  assert.equal(badge.propFirm, null);
  assert.equal(badge.customLogoSrc, dataUrl);
  assert.equal(badge.logoSrc, dataUrl);
});

test("migration is non-destructive, keeps firmId optional, and aligns aliases to PROP_FIRMS IDs", () => {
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
    firmId: "my-funded-perps",
    createdAt: 1700000000000,
  };
  const migratedOnce = migrateChallengeFirmFields(legacyAlias);
  const migratedTwice = migrateChallengeFirmFields(migratedOnce);
  assert.equal(migratedOnce.firmId, "myfundedperps");
  assert.equal(migratedOnce.firmName, "MyFundedPerps");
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
  assert.equal(matchFirmPreset("myfundedperps")?.id, "myfundedperps");
  assert.equal(matchFirmPreset("my-funded-perps")?.id, "myfundedperps");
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

test("every firm in PROP_FIRMS is registered in FIRM_LOGO_SRC and has a non-empty logo file in public/firms/", () => {
  const logoComponentSrc = fs.readFileSync(
    path.join(process.cwd(), "src", "components", "lab", "firm-logo.tsx"),
    "utf8",
  );
  const blockMatch = logoComponentSrc.match(/export const FIRM_LOGO_SRC:[\s\S]*?=\s*\{([\s\S]*?)\};/);
  assert.ok(blockMatch, "FIRM_LOGO_SRC block found in firm-logo.tsx");
  const registered = new Map<string, string>();
  const entryRe = /(?:"([^"]+)"|([a-z0-9-]+))\s*:\s*"([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(blockMatch[1])) !== null) {
    registered.set(m[1] ?? m[2], m[3]);
  }

  assert.ok(PROP_FIRMS.length >= 32, `expected >= 32 firms, got ${PROP_FIRMS.length}`);
  for (const firm of PROP_FIRMS) {
    const logoPath = registered.get(firm.id);
    assert.ok(logoPath, `FIRM_LOGO_SRC missing entry for firm "${firm.id}"`);
    assert.equal(isSafeLocalLogoSrc(logoPath), true, `unsafe logo path for "${firm.id}": ${logoPath}`);
    const fullPath = path.join(process.cwd(), "public", logoPath.replace(/^\//, ""));
    assert.equal(fs.existsSync(fullPath), true, `missing logo file for "${firm.id}": ${fullPath}`);
    assert.ok(fs.statSync(fullPath).size > 200, `logo file for "${firm.id}" is unexpectedly small`);
  }
});
