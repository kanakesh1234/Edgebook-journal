import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(ROOT, "package.json"));
const puppeteer = require("puppeteer-core");

const BASE = process.env.PASS5_BASE_URL || process.env.BASE_URL || "http://localhost:3017/embed/plan-trade";
const SHOT_DIR = path.join(ROOT, "previews/pass5");
fs.mkdirSync(SHOT_DIR, { recursive: true });

const browser = await puppeteer.launch({
  executablePath: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  headless: "new",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const report = {
  scrollMatrix: [],
  extensionSizes: [],
  functional: {},
  speedRunMs: null,
  failures: [],
};

async function newCleanPage(width, height, reducedMotion = false) {
  const page = await browser.newPage();
  await page.setViewport({ width, height, deviceScaleFactor: 2 });
  if (reducedMotion) {
    await page.emulateMediaFeatures([{ name: "prefers-reduced-motion", value: "reduce" }]);
  }
  await page.goto(BASE, { waitUntil: "networkidle2", timeout: 30000 });
  await page.waitForSelector('[data-grid="unified"]', { timeout: 15000 });
  await new Promise((r) => setTimeout(r, 350));
  return page;
}

async function checkScrollReachability(page, label) {
  // Expand direction/side if present so category is at maximum height
  await page.evaluate(() => {
    const body = document.querySelector('[data-focus-body="true"]');
    if (!body) return;
    const btns = Array.from(body.querySelectorAll("button"));
    const bullish = btns.find((b) => b.textContent?.trim() === "Bullish");
    if (bullish && bullish.getAttribute("aria-checked") !== "true") bullish.click();
    const ssl = btns.find((b) => b.textContent?.includes("SSL"));
    if (ssl && ssl.getAttribute("aria-checked") !== "true") ssl.click();
  });
  await new Promise((r) => setTimeout(r, 220));
  // If NQ / ES exists in Large SMT, select it to expand "Which swept the low?"
  await page.evaluate(() => {
    const body = document.querySelector('[data-focus-body="true"]');
    if (!body) return;
    const btns = Array.from(body.querySelectorAll("button"));
    const nqes = btns.find((b) => b.textContent?.trim() === "NQ / ES");
    if (nqes && nqes.getAttribute("aria-pressed") !== "true") nqes.click();
  });
  await new Promise((r) => setTimeout(r, 220));

  // Scroll the single scroll container to its very bottom
  const res = await page.evaluate(() => {
    const body = document.querySelector('[data-focus-body="true"]');
    const footer = document.querySelector("footer");
    if (!body) return { ok: false, reason: "no focus body" };
    let scroller = body.parentElement;
    while (scroller && scroller !== document.body) {
      const st = getComputedStyle(scroller);
      if (/(auto|scroll)/.test(st.overflowY) && scroller.scrollHeight > scroller.clientHeight + 1) break;
      scroller = scroller.parentElement;
    }
    if (!scroller || scroller === document.body) scroller = document.scrollingElement;
    scroller.scrollTop = scroller.scrollHeight;
    return { scrolled: true, scrollTop: scroller.scrollTop, scrollHeight: scroller.scrollHeight };
  });
  await new Promise((r) => setTimeout(r, 120));

  const check = await page.evaluate(() => {
    const body = document.querySelector('[data-focus-body="true"]');
    const footer = document.querySelector("footer");
    const interactives = Array.from(body.querySelectorAll("button, input, textarea, [role='radio']"))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
      });
    if (!interactives.length) return { ok: false, reason: "no interactive elements" };
    // Pick element with largest bottom edge
    interactives.sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom);
    const last = interactives[0];
    const lr = last.getBoundingClientRect();
    const fr = footer ? footer.getBoundingClientRect() : { top: window.innerHeight };
    const cx = Math.min(Math.max(lr.left + lr.width / 2, 1), window.innerWidth - 1);
    const cy = Math.min(Math.max(lr.top + lr.height / 2, 1), window.innerHeight - 1);
    const hit = document.elementFromPoint(cx, cy);
    const hitOk = Boolean(hit && (hit === last || last.contains(hit) || hit.contains(last)));
    const aboveFooter = lr.bottom <= fr.top + 0.5;
    const horizOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    return {
      ok: aboveFooter && hitOk && !horizOverflow,
      lastText: (last.textContent || last.getAttribute("placeholder") || last.tagName).trim().slice(0, 32),
      lastBottom: Math.round(lr.bottom),
      footerTop: Math.round(fr.top),
      clearancePx: Math.round(fr.top - lr.bottom),
      hitOk,
      aboveFooter,
      horizOverflow,
    };
  });
  return { label, ...check };
}

// 1. Scroll regression matrix: Full (640), Medium (460), Compact (380) x 700px & 600px heights
const matrix = [
  { name: "Full-700", w: 640, h: 700 },
  { name: "Full-600", w: 640, h: 600 },
  { name: "Medium-700", w: 460, h: 700 },
  { name: "Medium-600", w: 460, h: 600 },
  { name: "Compact-700", w: 380, h: 700 },
  { name: "Compact-600", w: 380, h: 600 },
];

for (const cfg of matrix) {
  const page = await newCleanPage(cfg.w, cfg.h);
  const tileKeys = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-tile-key]")).map((el) => el.getAttribute("data-tile-key"))
  );
  // Enter first tile, then walk all rail items
  await page.click(`[data-tile-key="${tileKeys[0]}"]`);
  await page.waitForSelector('[data-focus-mode="active"]', { timeout: 5000 });
  let passed = 0;
  const failedCats = [];
  for (const key of tileKeys) {
    // Switch via rail button or already active
    const cur = await page.evaluate(() => document.querySelector('[data-focus-mode="active"]')?.getAttribute("data-focus-key"));
    if (cur !== key) {
      const idx = tileKeys.indexOf(key);
      await page.evaluate((i) => {
        const nav = document.querySelector('[aria-label="Category quick switcher"]');
        const btns = nav ? Array.from(nav.querySelectorAll("button")) : [];
        if (btns[i]) btns[i].click();
      }, idx);
      await new Promise((r) => setTimeout(r, 180));
    }
    const r = await checkScrollReachability(page, key);
    if (r.ok) passed++;
    else {
      failedCats.push(r);
      report.failures.push(`${cfg.name}/${key}: ${JSON.stringify(r)}`);
    }
    // Capture Liquidity & 1st P.FVG & Gaps screenshots on Full-700
    if (cfg.name === "Full-700" && key === "liquidity") {
      await page.screenshot({ path: path.join(SHOT_DIR, "08-after-liquidity.png") });
    }
    if (cfg.name === "Full-700" && key === "first_pfvg") {
      await page.screenshot({ path: path.join(SHOT_DIR, "09-after-first-pfvg.png") });
    }
  }
  report.scrollMatrix.push({ ...cfg, total: tileKeys.length, passed, failedCats });
  await page.close();
}

// 2. Extension harness sizes: 320x420, 340x500, 380x560, 440x680, 640x900
const extSizes = [
  { name: "ext-320x420", w: 320, h: 420 },
  { name: "ext-340x500", w: 340, h: 500 },
  { name: "ext-380x560", w: 380, h: 560 },
  { name: "ext-440x680", w: 440, h: 680 },
  { name: "ext-640x900", w: 640, h: 900 },
];
for (const sz of extSizes) {
  const page = await newCleanPage(sz.w, sz.h);
  const metrics = await page.evaluate(() => {
    const tier = document.querySelector("[data-layout-tier]")?.getAttribute("data-layout-tier");
    const horizOverflow = document.documentElement.scrollWidth > window.innerWidth + 1;
    const touchBtns = Array.from(document.querySelectorAll(".db-touch-44"));
    const minTouch = touchBtns.length ? Math.min(...touchBtns.map((b) => b.getBoundingClientRect().height)) : 0;
    return { tier, horizOverflow, minTouch: Math.round(minTouch) };
  });
  if (sz.name === "ext-380x560") {
    await page.screenshot({ path: path.join(SHOT_DIR, "11-after-embed-compact-380x560.png") });
    // Switch to Summary in Compact
    await page.click('[role="tab"]:nth-child(2)');
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: path.join(SHOT_DIR, "12-after-embed-summary-compact.png") });
  }
  if (sz.name === "ext-440x680") {
    await page.click('[role="tab"]:nth-child(2)');
    await new Promise((r) => setTimeout(r, 300));
    await page.screenshot({ path: path.join(SHOT_DIR, "13-after-embed-summary-medium.png") });
  }
  report.extensionSizes.push({ ...sz, ...metrics });
  await page.close();
}

// 3. Functional, CRUD, Keyboard, Reduced Motion & Speed Run (unauthenticated local mode!)
{
  const page = await newCleanPage(640, 720, false);

  // Timed speed run: bias + 3 categories (taps only)
  const t0 = Date.now();
  await page.click('[aria-label="Bullish"]');
  await page.click('[data-tile-key="market_phase"]');
  await page.waitForSelector('[data-focus-mode="active"]');
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('[data-focus-body="true"] button'))[0];
    b?.click();
  });
  await page.click('[data-focus-mode="active"] button:has-text("Done"), [title^="Done"]');
  await new Promise((r) => setTimeout(r, 150));
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('[data-focus-body="true"] button')).find((x) => x.textContent?.trim() === "Bullish");
    b?.click();
  });
  await page.click('[title^="Done"]');
  await new Promise((r) => setTimeout(r, 150));
  await page.evaluate(() => {
    const b = Array.from(document.querySelectorAll('[data-focus-body="true"] button')).find((x) => x.textContent?.trim() === "Bullish");
    b?.click();
  });
  await page.click('[aria-label="Back to overview"]');
  report.speedRunMs = Date.now() - t0;

  // Plan <-> Summary round trip & tap summary row -> focus -> Back -> Summary
  await page.click('[role="tab"]:nth-child(2)');
  await page.waitForSelector('[data-plan-mode="summary"]');
  await new Promise((r) => setTimeout(r, 250));
  await page.screenshot({ path: path.join(SHOT_DIR, "14-after-embed-summary-full.png") });
  await page.click('[data-summary-key="large_smt"]');
  await page.waitForSelector('[data-focus-mode="active"]');
  // Test Focus Edit Mode + adding 5 options & scrolling
  await page.click('[aria-label="Edit category"]');
  await new Promise((r) => setTimeout(r, 200));
  await page.screenshot({ path: path.join(SHOT_DIR, "15-after-focus-edit-mode.png") });
  for (let i = 1; i <= 5; i++) {
    await page.evaluate(() => {
      const addBtn = Array.from(document.querySelectorAll('[data-focus-body="true"] button')).find((b) => b.textContent?.includes("Add option"));
      if (addBtn) addBtn.click();
    });
    await new Promise((r) => setTimeout(r, 80));
    const inp = await page.$('[data-focus-body="true"] input[placeholder*="30M"], [data-focus-body="true"] input');
    if (inp) {
      await inp.type(`Opt${i}`);
      await page.keyboard.press("Enter");
      await new Promise((r) => setTimeout(r, 80));
    }
  }
  const afterAdd5 = await checkScrollReachability(page, "large_smt_plus5");
  report.functional.add5OptionsScroll = afterAdd5.ok;

  // Esc order: 1st Esc exits focus edit mode, 2nd Esc exits focus mode back to Summary!
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 120));
  const stillInFocusAfterEsc1 = Boolean(await page.$('[data-focus-mode="active"]'));
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 180));
  const returnedToSummary = Boolean(await page.$('[data-plan-mode="summary"]'));
  report.functional.escOrderAndReturnToSummary = stillInFocusAfterEsc1 && returnedToSummary;

  // Back to Plan -> Edit mode -> Create "RTH ORG" -> Rename & Hide -> Hidden strip -> Delete & Reset
  await page.click('[role="tab"]:nth-child(1)');
  await page.waitForSelector('[data-grid="unified"]');
  await page.click('[aria-label="Edit"]');
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => {
    const newBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("+ New"));
    newBtn?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const nameInp = await page.$('input[placeholder*="RTH ORG"]');
  await nameInp.type("RTH ORG");
  const optsInp = await page.$('input[placeholder*="Above ORG"]');
  await optsInp.type("Above ORG, Below ORG, Inside ORG");
  await page.evaluate(() => {
    const btn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Create"));
    btn?.click();
  });
  await page.waitForSelector('[data-focus-mode="active"]');
  const createdTitle = await page.evaluate(() => document.querySelector('[data-focus-mode="active"] h3')?.textContent?.trim());
  report.functional.createdRthOrg = createdTitle === "RTH ORG";

  // Exit focus -> reload persistence check
  await page.keyboard.press("Escape");
  await new Promise((r) => setTimeout(r, 200));
  await page.reload({ waitUntil: "networkidle2" });
  await page.waitForSelector('[data-grid="unified"]');
  const persistedRthOrg = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-tile-key]")).some((el) => el.textContent?.includes("RTH ORG"))
  );
  report.functional.reloadPersistedRthOrg = persistedRthOrg;

  // Hide RTH ORG -> verify Hidden strip + capture screenshot -> restore
  await page.click('[aria-label="Edit"]');
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => {
    const tile = Array.from(document.querySelectorAll("[data-tile-key]")).find((el) => el.textContent?.includes("RTH ORG"));
    tile?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => {
    const hiddenBtn = Array.from(document.querySelectorAll('[aria-label="Category visibility"] button')).find((b) => b.textContent?.trim() === "Hidden");
    hiddenBtn?.click();
  });
  await page.evaluate(() => {
    const saveBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Save");
    saveBtn?.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const hiddenStripVisible = Boolean(await page.$('[data-hidden-strip="true"]'));
  await page.screenshot({ path: path.join(SHOT_DIR, "16-after-hidden-strip.png") });
  // Restore from hidden strip
  await page.evaluate(() => {
    const btn = document.querySelector('[data-hidden-strip="true"] button');
    btn?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  const restored = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-tile-key]")).some((el) => el.textContent?.includes("RTH ORG"))
  );
  report.functional.hideAndRestoreStrip = hiddenStripVisible && restored;

  // Delete built-in category (Market Phase) -> verify history-safe confirm sheet -> delete -> Advanced -> Reset to defaults
  await page.click('[aria-label="Delete Market Phase"]');
  await new Promise((r) => setTimeout(r, 200));
  const confirmShown = await page.evaluate(() => document.body.innerText.includes("Delete “Market Phase”?") || document.body.innerText.includes('Delete "Market Phase"?'));
  await page.evaluate(() => {
    const delBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Delete");
    delBtn?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => {
    const advBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Advanced"));
    advBtn?.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.evaluate(() => {
    const rstBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Reset to defaults"));
    rstBtn?.click();
  });
  await new Promise((r) => setTimeout(r, 200));
  await page.evaluate(() => {
    const confirmRst = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.trim() === "Reset");
    confirmRst?.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const marketPhaseRestored = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[data-tile-key]")).some((el) => el.textContent?.includes("Market Phase"))
  );
  report.functional.deleteAndResetToDefaults = confirmShown && marketPhaseRestored;

  await page.close();
}

// 4. Reduced motion check
{
  const page = await newCleanPage(640, 700, true);
  await page.click('[aria-label="Edit"]');
  await new Promise((r) => setTimeout(r, 150));
  const animName = await page.evaluate(() => {
    const tile = document.querySelector("[data-tile-key]")?.parentElement;
    return tile ? getComputedStyle(tile).animationName : "none";
  });
  report.functional.reducedMotionNoWiggle = animName === "none";
  await page.close();
}

await browser.close();
console.log(JSON.stringify(report, null, 2));
