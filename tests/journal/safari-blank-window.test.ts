import { strict as assert } from "node:assert";
import fs from "node:fs";
import path from "node:path";

// Regression test: EdgeBook Silent Capture has ZERO injected UI on trading pages
// and uses the standalone extension dashboard (dashboard.html / dashboard.css / dashboard.js).
{
  const extDir = path.resolve("safari-extension/extension");
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, "manifest.json"), "utf8"));

  assert.equal(manifest.manifest_version, 3);
  assert.equal(fs.existsSync(path.join(extDir, "tradingview-overlay.js")), false, "legacy overlay JS must be removed");
  assert.equal(fs.existsSync(path.join(extDir, "tradingview-overlay.css")), false, "legacy overlay CSS must be removed");
  assert.equal(fs.existsSync(path.join(extDir, "dashboard.html")), true, "standalone dashboard.html must exist");
  assert.equal(fs.existsSync(path.join(extDir, "dashboard.css")), true, "standalone dashboard.css must exist");
  assert.equal(fs.existsSync(path.join(extDir, "dashboard.js")), true, "standalone dashboard.js must exist");

  for (const cs of manifest.content_scripts || []) {
    assert.equal(cs.css, undefined, "no CSS may be injected into trading pages");
  }

  console.log("[TEST] safari-blank-window.test.ts passed");
}
