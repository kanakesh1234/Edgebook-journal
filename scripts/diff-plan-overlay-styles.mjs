#!/usr/bin/env node
/**
 * Style, Token & Schema Parity Diff: Journal Plan & Record vs Quick Plan Overlay
 *
 * Compares design tokens (colors, typography, radii, buttons, chips, inputs, headings)
 * and step schema across:
 *   - Journal: src/app/globals.css, src/components/journal/plan-trade-flow.tsx, flow-ui.tsx
 *   - Overlay: src/app/embed/plan-trade/embed.css, safari-extension/extension/tradingview-overlay.css,
 *              safari-extension/extension/tradingview-overlay.js
 *
 * Exit code 0 = zero unintended token/schema drifts.
 * Exit code 1 = drift detected.
 */

import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const globalsCss = read("src/app/globals.css");
const embedCss = read("src/app/embed/plan-trade/embed.css");
const overlayCss = read("safari-extension/extension/tradingview-overlay.css");
const overlayJs = read("safari-extension/extension/tradingview-overlay.js");
const planFlowTsx = read("src/components/journal/plan-trade-flow.tsx");
const embedPageTsx = read("src/app/embed/plan-trade/page.tsx");

function extractVars(css, blockRegex, prefix = "--") {
  const m = blockRegex.exec(css);
  if (!m) return {};
  const body = m[1];
  const out = {};
  const re = new RegExp(`(${prefix}[a-z0-9-]+)\\s*:\\s*([^;]+);`, "gi");
  let match;
  while ((match = re.exec(body)) !== null) {
    out[match[1].trim()] = match[2].trim().toLowerCase();
  }
  return out;
}

const journalDark = extractVars(globalsCss, /\[data-theme="dark"\]\s*\{([\s\S]*?)\}/);
const overlayVars = extractVars(overlayCss, /\.eb-qp-root\s*\{([\s\S]*?)\}/, "--eb-");

const COLOR_TOKENS = [
  "canvas",
  "surface",
  "raised",
  "overlay",
  "line",
  "line-soft",
  "line-strong",
  "ink",
  "muted",
  "faint",
  "gold",
  "gold-strong",
  "gold-deep",
  "on-gold",
  "profit",
  "loss",
];

const rows = [];
let failures = 0;

function check(category, name, journalVal, overlayVal, ok, note = "") {
  if (!ok) failures++;
  rows.push({ category, name, journalVal, overlayVal, status: ok ? "MATCH" : "DRIFT", note });
}

// 1. Color tokens
for (const tok of COLOR_TOKENS) {
  const jVal = journalDark[`--${tok}`] ?? "(missing)";
  const oVal = overlayVars[`--eb-${tok}`] ?? "(missing)";
  check("Color", `--${tok}`, jVal, oVal, jVal === oVal && jVal !== "(missing)");
}

// 2. Shared component & step schema
const usesSameComponent = /<PlanTradeFlow\b[^>]*\bembedded\b/.test(embedPageTsx);
check(
  "Schema",
  "PlanTradeFlow component",
  "<PlanTradeFlow embedded={false} />",
  usesSameComponent ? "<PlanTradeFlow embedded={true} />" : "(divergent)",
  usesSameComponent,
  "Single source of truth for steps, fields, labels, validation",
);

const noInlineSyncInStep3 = !planFlowTsx.includes('aria-label="Sync with TradingView"');
check(
  "Schema",
  "Step 3 inline Sync button",
  "Not present",
  noInlineSyncInStep3 ? "Not present (moved to ⋯ overflow menu)" : "Present inline",
  noInlineSyncInStep3,
);

const hasOverflowSync = overlayJs.includes('"Sync from TradingView"');
check(
  "Feature",
  "Overlay overflow Sync action",
  "N/A (journal)",
  hasOverflowSync ? 'In ⋯ menu ("Sync from TradingView")' : "Missing",
  hasOverflowSync,
);

// 3. No unintended radius / chip / input / body font-size overrides in embed.css
const noCardRadiusOverride = !/rounded-\\\[22px\\\]|rounded-\\\[26px\\\]/.test(embedCss);
check(
  "Radii",
  "Cards (22px / 26px)",
  "22px / 26px",
  noCardRadiusOverride ? "Inherited (22px / 26px)" : "Overridden in embed.css",
  noCardRadiusOverride,
);

const noInputRadiusOverride = !/textarea\[id\^="flow-"\][^}]*border-radius|input\[id\^="flow-"\][^}]*border-radius/.test(embedCss);
check(
  "Radii",
  "Inputs & Textareas (16px)",
  "16px (rounded-2xl)",
  noInputRadiusOverride ? "Inherited (16px)" : "Overridden in embed.css",
  noInputRadiusOverride,
);

const noChipOverride = !/\[role="group"\]\s*button|\[aria-pressed\]/.test(embedCss);
check(
  "Controls",
  "Chips & BinaryChoice buttons",
  "flow-ui.tsx tokens",
  noChipOverride ? "Inherited (flow-ui.tsx tokens)" : "Overridden in embed.css",
  noChipOverride,
);

const noBaseFontSizeOverride = !/\.eb-embed-flow\s*\{[^}]*font-size\s*:/.test(embedCss);
check(
  "Typography",
  "Base body font-size",
  "Inherited from globals.css",
  noBaseFontSizeOverride ? "Inherited from globals.css" : "Overridden in embed.css",
  noBaseFontSizeOverride,
);

const shellFontMatch = overlayCss.includes('"Inter Variable"');
check(
  "Typography",
  "Shell font-family",
  '"Inter Variable", -apple-system, ...',
  shellFontMatch ? '"Inter Variable", -apple-system, ...' : "Missing Inter Variable",
  shellFontMatch,
);

// 4. Chrome & tooltip discipline
const noHeaderNativeTooltips = !/function iconButton[\s\S]*?title:\s*label/.test(overlayJs);
check(
  "Chrome",
  "Header tooltips",
  "No lingering native title tooltips",
  noHeaderNativeTooltips ? "aria-label only (no lingering title)" : "Native title attribute present",
  noHeaderNativeTooltips,
);

const hasFadeMasks = embedCss.includes("mask-image:") && embedCss.includes("scroll-padding-bottom:");
check(
  "Scroll",
  "Fade masks & focus scroll-padding",
  "Modal scroll",
  hasFadeMasks ? "Top/bottom fade masks + 88px bottom padding" : "Missing",
  hasFadeMasks,
);

// Deliberate compact-layout-only differences
const deliberate = [
  "Sheet width: fixed compact range 360–400px (default 380px) vs full modal width",
  "Vertical spacing: space-y-8→14px, space-y-6→12px, space-y-5→10px, pt-7→14px, pt-6→12px",
  "Hero numerals scaled for narrow width: #flow-pnl 30px, #flow-qty 20px, price inputs 18px, h2 20px",
  "Step 4 retains 'Capture TradingView chart' (⌥⇧E) button (protected by remove-screen-recording.test.ts)",
  "Overlay shell chrome: slim drag handle, single sync dot popover, ⋯ overflow menu, minimize-to-pill / Live Trade HUD",
];

console.log("=== Plan & Record vs Quick Plan Overlay — Token & Style Diff ===\n");
for (const r of rows) {
  const tag = r.status === "MATCH" ? "[MATCH]" : "[DRIFT]";
  console.log(`${tag} ${r.category.padEnd(10)} | ${r.name.padEnd(30)} | Journal: ${r.journalVal} | Overlay: ${r.overlayVal}`);
}
console.log("\n=== Deliberate Compact-Layout-Only Differences ===");
for (const d of deliberate) console.log(`  - ${d}`);

console.log(`\nSummary: ${rows.length - failures}/${rows.length} checks matched, ${failures} unintended drifts.`);
process.exit(failures > 0 ? 1 : 0);
