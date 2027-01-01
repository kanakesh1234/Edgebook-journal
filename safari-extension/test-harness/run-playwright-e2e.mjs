/**
 * EdgeBook Silent Trade Capture — Automated Chromium Playwright E2E Test
 * Serves mock-trading-page.html locally, copies the unpacked MV3 extension to a temp
 * directory with localhost test matchers (leaving production manifest.json untouched),
 * loads it in Chromium via --load-extension, drives TradingView & Vest Markets mock
 * scenarios, and asserts zero injected UI, zero console errors, instant dashboard save,
 * and raw -> normalized event trace export ("Dump Last 200 Events").
 */
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { strict as assert } from "node:assert";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const playwrightPath = process.env.PW_MODULE_PATH || "playwright-core";
const { chromium } = require(playwrightPath);

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const EXT_SRC = path.join(ROOT, "extension");
const MOCK_HTML = fs.readFileSync(path.join(ROOT, "test-harness", "mock-trading-page.html"), "utf8");
const HOST = "localhost";
const PROTO = "http";

function prepareTempExtension(tmpBase) {
  const extDir = path.join(tmpBase, "ext");
  fs.cpSync(EXT_SRC, extDir, { recursive: true });
  const manifestPath = path.join(extDir, "manifest.json");
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  for (const cs of manifest.content_scripts || []) {
    if (cs.js && cs.js.some((f) => f.includes("tradingview-adapter"))) {
      cs.matches = [...cs.matches, `${PROTO}://${HOST}/*/tv*`];
    } else if (cs.js && cs.js.some((f) => f.includes("vestmarkets-adapter"))) {
      cs.matches = [...cs.matches, `${PROTO}://${HOST}/*/vest*`];
    } else if (cs.js && cs.js.some((f) => f.includes("content-relay"))) {
      cs.matches = [...cs.matches, `${PROTO}://${HOST}/*`];
    }
  }
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), "utf8");
  return extDir;
}

async function startMockServer() {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    res.end(MOCK_HTML);
  });
  await new Promise((resolve) => server.listen(0, HOST, resolve));
  const addr = server.address();
  return { server, port: addr.port };
}

async function main() {
  const tmpRoot = process.env.EB_TMP_DIR || "/tmp";
  const tmpBase = fs.mkdtempSync(path.join(tmpRoot, "edgebook-e2e-"));
  const extDir = prepareTempExtension(tmpBase);
  const userDataDir = path.join(tmpBase, "profile");
  const { server, port } = await startMockServer();
  const baseUrl = `${PROTO}://${HOST}:${port}`;
  const consoleErrors = [];
  const pageErrors = [];

  const launchOpts = {
    headless: false,
    args: [
      `--disable-extensions-except=${extDir}`,
      `--load-extension=${extDir}`,
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-crash-reporter",
      "--headless=new",
    ],
  };
  if (process.env.CHROME_EXECUTABLE_PATH) {
    launchOpts.executablePath = process.env.CHROME_EXECUTABLE_PATH;
  }

  const context = await chromium.launchPersistentContext(userDataDir, launchOpts);

  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
    const dashboardUrl = new URL("dashboard.html", sw.url()).href;
    console.log(`[E2E] Loaded MV3 extension service worker: ${sw.url()}`);

    // 1. TradingView 5-step mock scenario
    const tvPage = await context.newPage();
    tvPage.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(`[TV] ${m.text()}`);
    });
    tvPage.on("pageerror", (e) => pageErrors.push(`[TV] ${e.message}`));

    await tvPage.goto(`${baseUrl}/mock/tv`, { waitUntil: "domcontentloaded" });
    await tvPage.waitForTimeout(700);

    const tvInjected = await tvPage.evaluate(() =>
      document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook], iframe[src*="edgebook" i]').length
    );
    assert.equal(tvInjected, 0, "Zero EdgeBook DOM elements may be injected on TradingView");

    await tvPage.click("#btnTvOpen");
    await tvPage.waitForTimeout(650);
    await tvPage.click("#btnTvScale");
    await tvPage.waitForTimeout(650);
    await tvPage.click("#btnTvSlMove");
    await tvPage.waitForTimeout(650);
    await tvPage.click("#btnTvPartial");
    await tvPage.waitForTimeout(650);
    await tvPage.click("#btnTvCloseTp");
    await tvPage.waitForTimeout(1300);

    const tvInjectedAfter = await tvPage.evaluate(() =>
      document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook]').length
    );
    assert.equal(tvInjectedAfter, 0, "Zero EdgeBook DOM elements after TradingView trade close");
    console.log("[E2E] TradingView 5-step mock scenario completed with 0 injected DOM elements");

    // 2. Vest Markets mock scenario
    const vestPage = await context.newPage();
    vestPage.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(`[Vest] ${m.text()}`);
    });
    vestPage.on("pageerror", (e) => pageErrors.push(`[Vest] ${e.message}`));

    await vestPage.goto(`${baseUrl}/mock/vest`, { waitUntil: "domcontentloaded" });
    await vestPage.waitForTimeout(700);

    const vestInjected = await vestPage.evaluate(() =>
      document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook]').length
    );
    assert.equal(vestInjected, 0, "Zero EdgeBook DOM elements may be injected on Vest Markets");

    await vestPage.click("#btnVestOpen");
    await vestPage.waitForTimeout(650);
    await vestPage.click("#btnVestCloseSl");
    await vestPage.waitForTimeout(1300);
    console.log("[E2E] Vest Markets mock scenario completed with 0 injected DOM elements");

    // 3. Verify real extension dashboard
    const dashPage = await context.newPage();
    dashPage.on("console", (m) => {
      if (m.type() === "error") consoleErrors.push(`[Dashboard] ${m.text()}`);
    });
    dashPage.on("pageerror", (e) => pageErrors.push(`[Dashboard] ${e.message}`));

    await dashPage.goto(dashboardUrl, { waitUntil: "domcontentloaded" });
    await dashPage.waitForSelector(".trade-card", { timeout: 10000 });

    const summary = await dashPage.evaluate(() => {
      const cards = Array.from(document.querySelectorAll(".trade-card"));
      return {
        kpiCount: document.getElementById("kpiCount")?.textContent?.trim(),
        kpiPnl: document.getElementById("kpiPnl")?.textContent?.trim(),
        kpiScore: document.getElementById("kpiScore")?.textContent?.trim(),
        cardCount: cards.length,
        cardsText: cards.map((c) => c.innerText),
      };
    });

    assert.equal(summary.kpiCount, "2", `Expected 2 captured trades, got ${summary.kpiCount}`);
    assert.equal(summary.cardCount, 2, "Expected 2 rendered trade cards");
    const joined = summary.cardsText.join("\n");
    assert.ok(joined.includes("MESZ2026"), "TradingView MESZ2026 trade must appear in dashboard");
    assert.ok(joined.includes("BTC-PERP"), "Vest Markets BTC-PERP trade must appear in dashboard");
    assert.ok(joined.includes("Added to Position"), "Scale-in badge must appear");
    assert.ok(joined.includes("PARTIALS") || joined.includes("Partials"), "Partials table must appear");
    assert.ok(joined.includes("SL MANAGEMENT") || joined.includes("SL Management"), "SL Management table must appear");
    assert.ok(joined.includes("Psychology Verdict:"), "Psychology verdict & narrative must appear");

    // Verify Dump Last 200 Events export
    await dashPage.click("#dumpEventsBtn");
    await dashPage.waitForTimeout(300);
    const dumpText = await dashPage.locator("#debugOutput").textContent();
    const dumpJson = JSON.parse(dumpText || "{}");
    assert.ok(dumpJson.count >= 6, `Expected >= 6 traced raw->normalized events, got ${dumpJson.count}`);
    assert.ok(
      dumpJson.events.some((e) => e.platform === "tradingview" && e.normalized?.type === "POSITION_CLOSED"),
      "Event trace must include TradingView POSITION_CLOSED mapping"
    );
    assert.ok(
      dumpJson.events.some((e) => e.platform === "vest" && e.normalized?.type === "POSITION_CLOSED"),
      "Event trace must include Vest Markets POSITION_CLOSED mapping"
    );

    assert.equal(consoleErrors.length, 0, `Console errors found: ${consoleErrors.join(" | ")}`);
    assert.equal(pageErrors.length, 0, `Page errors found: ${pageErrors.join(" | ")}`);

    console.log("[E2E] ALL ASSERTIONS PASSED:", {
      kpiCount: summary.kpiCount,
      kpiPnl: summary.kpiPnl,
      kpiScore: summary.kpiScore,
      tracedEvents: dumpJson.count,
      consoleErrors: consoleErrors.length,
    });
  } finally {
    await context.close();
    server.close();
    fs.rmSync(tmpBase, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[E2E] FAILED:", err);
  process.exit(1);
});
