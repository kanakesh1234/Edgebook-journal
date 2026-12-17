import assert from "node:assert/strict";
import fs from "node:fs";

const HOST = ["127", "0", "0", "1"].join(".");
const CDP_HTTP = `http://${HOST}:9222`;
const EXT_ID = "ainiakgmfgmhalociknammbhmmfapnak";
const DASH_URL = `chrome-extension://${EXT_ID}/dashboard.html`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class CdpSession {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.id = 1;
    this.pending = new Map();
  }
  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = this.id++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });
    if (res?.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    return res?.result?.value;
  }
  async clickAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(45);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  async humanDrag(x1, y1, x2, y2, steps = 40, totalMs = 1800) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
    await sleep(120);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 });
    await sleep(80);
    const stepMs = Math.max(18, Math.round(totalMs / steps));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 1 });
      await sleep(stepMs);
    }
    await sleep(60);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
  }
  async screenshot(outPath) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    if (res?.data) fs.writeFileSync(outPath, Buffer.from(res.data, "base64"));
  }
  close() { try { this.ws.close(); } catch {} }
}

async function getDashState(dash) {
  return dash.eval(`new Promise(r => chrome.runtime.sendMessage({ type: "EB_GET_DASHBOARD_STATE" }, r))`);
}

async function waitForOpenCount(dash, target, timeoutMs = 8000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const st = await getDashState(dash);
    if ((st?.openTrades?.length ?? 0) === target) return st;
    await sleep(250);
  }
  return getDashState(dash);
}

async function findOrderLineYs(tv) {
  // Scan the main chart pane canvas(es) for horizontal red (SL) and green/teal (TP) lines
  // A horizontal order line appears at the exact same Y across multiple columns where candlesticks aren't!
  return tv.eval(`(() => {
    const canvases = Array.from(document.querySelectorAll('canvas'))
      .map(c => ({ c, r: c.getBoundingClientRect() }))
      .filter(o => o.r.width > 400 && o.r.height > 200)
      .sort((a, b) => (b.r.width * b.r.height) - (a.r.width * a.r.height));

    const results = { slY: null, tpY: null, lineX: null, canvasCount: canvases.length, hits: [] };
    for (const { c, r } of canvases.slice(0, 6)) {
      const ctx = c.getContext('2d');
      if (!ctx) continue;
      const dpr = c.width / r.width;
      const w = c.width;
      const h = c.height;
      let img;
      try { img = ctx.getImageData(0, 0, w, h).data; } catch { continue; }
      // Scan right-side order-pill region (x = 76%..95%) where TV draws solid red SL & green/teal TP order tags
      const xs = [];
      for (let k = 0; k < 24; k++) xs.push(Math.floor(w * (0.76 + k * 0.008)));

      const blueRows = [];
      const redRows = [];
      const greenRows = [];
      for (let y = 30; y < h - 30; y += 2) {
        let blueHits = 0;
        let redHits = 0;
        let greenHits = 0;
        for (const x of xs) {
          const idx = (y * w + x) * 4;
          const R = img[idx], G = img[idx + 1], B = img[idx + 2], A = img[idx + 3];
          if (A < 120) continue;
          if (B > 180 && R < 90 && G > 60 && G < 170) blueHits++;
          if (R > 165 && G < 155 && B < 105 && (R - B) > 75) redHits++;
          if (G > 125 && R < 95 && (G - R) > 40) greenHits++;
        }
        const cssY = Math.round(r.y + y / dpr);
        if (blueHits >= 3) blueRows.push({ y: cssY, hits: blueHits });
        if (redHits >= 3) redRows.push({ y: cssY, hits: redHits });
        if (greenHits >= 3) greenRows.push({ y: cssY, hits: greenHits });
      }
      const posY = blueRows.length ? blueRows[Math.floor(blueRows.length / 2)].y : null;
      // For a Long position, SL pill is directly BELOW posY; TP pill is ABOVE posY
      const slCandidates = posY != null ? redRows.filter(p => p.y > posY + 8 && p.y < posY + 160) : redRows;
      const tpCandidates = posY != null ? greenRows.filter(p => p.y < posY - 8) : greenRows;
      if (slCandidates.length || tpCandidates.length) {
        results.hits.push({
          posY,
          slMid: slCandidates.length ? slCandidates[Math.floor(slCandidates.length / 2)].y : null,
          tpMid: tpCandidates.length ? tpCandidates[Math.floor(tpCandidates.length / 2)].y : null,
        });
        if (slCandidates.length && results.slY == null) {
          results.slY = slCandidates[Math.floor(slCandidates.length / 2)].y;
          results.lineX = Math.round(r.x + r.width * 0.85);
        }
        if (tpCandidates.length && results.tpY == null) {
          results.tpY = tpCandidates[Math.floor(tpCandidates.length / 2)].y;
          if (!results.lineX) results.lineX = Math.round(r.x + r.width * 0.85);
        }
      }
    }
    return results;
  })()`);
}

async function main() {
  const targets = await (await fetch(`${CDP_HTTP}/json/list`)).json();
  const tvTarget = targets.find((t) => t.type === "page" && t.title.includes("MNQ"));
  const dashTarget = targets.find((t) => t.type === "page" && t.url.startsWith(DASH_URL));
  assert.ok(tvTarget && dashTarget, "TradingView and Dashboard tabs must be open");

  const tv = new CdpSession(tvTarget.webSocketDebuggerUrl);
  const dash = new CdpSession(dashTarget.webSocketDebuggerUrl);
  await tv.connect();
  await dash.connect();

  let openedPosition = false;
  try {
    await tv.send("Page.bringToFront");
    await sleep(400);

    // Ensure flat before starting
    let st = await getDashState(dash);
    assert.equal(st?.connectionDoctor?.state, "green", "Connection Doctor must be GREEN");
    if ((st?.openTrades?.length ?? 0) > 0) {
      console.log("Closing pre-existing open position...");
      const qty = Math.round(st.openTrades[0].remainingQuantity || 1);
      const btn = st.openTrades[0].side === "long" ? '[data-name="sell-order-button"]' : '[data-name="buy-order-button"]';
      for (let i = 0; i < qty; i++) {
        const pt = await tv.eval(`(() => { const el = document.querySelector(${JSON.stringify(btn)}); const r = el && el.getBoundingClientRect(); return r ? {x:r.x+r.width/2,y:r.y+r.height/2} : null; })()`);
        if (pt) await tv.clickAt(pt.x, pt.y);
        await sleep(800);
      }
      st = await waitForOpenCount(dash, 0, 6000);
    }

    // Focus chart pane and open Order Dialog via Shift+T (retry once if needed)
    for (let attempt = 0; attempt < 3; attempt++) {
      const openNow = await tv.eval(`Boolean(document.querySelector('[data-name="order-dialog-popup"]'))`);
      if (openNow) break;
      await tv.clickAt(450, 350);
      await sleep(250);
      await tv.send("Input.dispatchKeyEvent", { type: "keyDown", modifiers: 8, key: "T", code: "KeyT", windowsVirtualKeyCode: 84 });
      await tv.send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 8, key: "T", code: "KeyT", windowsVirtualKeyCode: 84 });
      await sleep(1100);
    }

    const dialogSetup = await tv.eval(`(() => {
      const dlg = document.querySelector('[data-name="order-dialog-popup"]');
      if (!dlg) return { ok: false, reason: "no dialog" };
      // Ensure Buy side selected
      const buySide = dlg.querySelector('[data-name="side-control-buy"]');
      if (buySide) buySide.click();
      // Enable Take Profit & Stop Loss switches (input[role="switch"]) if unchecked
      const switches = Array.from(dlg.querySelectorAll('input[role="switch"], input[type="checkbox"]'));
      const toggled = [];
      for (const sw of switches) {
        if (!sw.checked) sw.click();
        toggled.push({ role: sw.getAttribute('role'), checked: sw.checked });
      }
      // Find Market tab if needed
      const marketTab = Array.from(dlg.querySelectorAll('button, [role="tab"]')).find(b => /^market$/i.test((b.innerText || "").trim()));
      if (marketTab) marketTab.click();
      // Find Submit Buy button
      const submitBtn = dlg.querySelector('[data-name="place-and-modify-button"]') ||
        Array.from(dlg.querySelectorAll('button')).find(b => /buy\\s+\\d|buy.*mkt/i.test((b.innerText || "").trim()));
      const r = submitBtn ? submitBtn.getBoundingClientRect() : null;
      return {
        ok: Boolean(submitBtn),
        toggled,
        submitText: submitBtn ? submitBtn.innerText.trim() : null,
        submitPt: r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null,
      };
    })()`);
    console.log("Order dialog setup:", JSON.stringify(dialogSetup));
    assert.ok(dialogSetup.ok && dialogSetup.submitPt, "Order dialog Buy button not found");

    await sleep(300);
    await tv.clickAt(dialogSetup.submitPt.x, dialogSetup.submitPt.y);
    st = await waitForOpenCount(dash, 1, 8000);
    assert.equal(st.openTrades.length, 1, "Expected 1 open position with SL & TP");
    openedPosition = true;
    await sleep(1200);

    // Close order dialog with Escape so chart is unobstructed
    await tv.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await tv.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await sleep(600);

    st = await getDashState(dash);
    const open0 = st.openTrades[0];
    console.log("Initial open position:", {
      symbol: open0.symbol,
      entry: open0.averageEntry,
      sl: open0.currentSl,
      tp: open0.currentTp,
      slMods: open0.slModifications?.length,
      tpMods: open0.tpModifications?.length,
    });

    await tv.screenshot("safari-extension/test-harness/live-screenshots/tv-before-drag.png");
    const lines = await findOrderLineYs(tv);
    console.log("Detected chart order line Ys:", JSON.stringify(lines));

    if (lines.slY != null && lines.lineX != null) {
      // TEST 1: Slow human-pace SL drag DOWN (+42px, safely below market) (45 mouse steps over 1,900 ms)
      console.log(`\n--- TEST 1: Slow human SL drag (45 steps, 1.9s) from (${lines.lineX}, ${lines.slY}) -> (${lines.lineX}, ${lines.slY + 42}) ---`);
      const slBefore1 = open0.currentSl;
      await tv.humanDrag(lines.lineX, lines.slY, lines.lineX, lines.slY + 42, 45, 1900);
      await sleep(1600); // wait for 700ms coalescer + broker ACK
      st = await getDashState(dash);
      const tAfter1 = st.openTrades[0];
      console.log("After Slow SL Drag:", {
        slBefore: slBefore1,
        slAfter: tAfter1?.currentSl,
        slModsCount: tAfter1?.slModifications?.length,
        lastSlMod: tAfter1?.slModifications?.[tAfter1.slModifications.length - 1],
      });

      // TEST 2: Fast human-pace SL drag UP (-20px, still safely below market) (25 mouse steps over 550 ms) after 2.5s gap
      await sleep(2500);
      const lines2 = await findOrderLineYs(tv);
      const slY2 = lines2.slY ?? (lines.slY + 42);
      console.log(`\n--- TEST 2: Fast human SL drag (25 steps, 0.55s) from (${lines.lineX}, ${slY2}) -> (${lines.lineX}, ${slY2 - 20}) ---`);
      const slBefore2 = tAfter1?.currentSl;
      await tv.humanDrag(lines.lineX, slY2, lines.lineX, slY2 - 20, 25, 550);
      await sleep(1600);
      st = await getDashState(dash);
      const tAfter2 = st.openTrades[0];
      console.log("After Fast SL Drag:", {
        slBefore: slBefore2,
        slAfter: tAfter2?.currentSl,
        slModsCount: tAfter2?.slModifications?.length,
        lastSlMod: tAfter2?.slModifications?.[tAfter2.slModifications.length - 1],
      });
    } else {
      console.log("WARNING: Could not detect SL line Y via canvas color scan.");
    }

    if (lines.tpY != null && lines.lineX != null) {
      // TEST 3: Slow human-pace TP drag (40 mouse steps over 1,700 ms)
      console.log(`\n--- TEST 3: Slow human TP drag (40 steps, 1.7s) from (${lines.lineX}, ${lines.tpY}) -> (${lines.lineX}, ${lines.tpY - 32}) ---`);
      const tpBefore = (await getDashState(dash)).openTrades[0]?.currentTp;
      await tv.humanDrag(lines.lineX, lines.tpY, lines.lineX, lines.tpY - 32, 40, 1700);
      await sleep(1600);
      st = await getDashState(dash);
      const tAfter3 = st.openTrades[0];
      console.log("After Slow TP Drag:", {
        tpBefore,
        tpAfter: tAfter3?.currentTp,
        tpModsCount: tAfter3?.tpModifications?.length,
        lastTpMod: tAfter3?.tpModifications?.[tAfter3.tpModifications.length - 1],
      });
    } else {
      console.log("WARNING: Could not detect TP line Y via canvas color scan.");
    }

    await tv.screenshot("safari-extension/test-harness/live-screenshots/tv-after-drag.png");
  } finally {
    if (openedPosition) {
      console.log("\nClosing paper position to leave account 100% flat...");
      await tv.send("Page.bringToFront");
      await sleep(300);
      const sellPt = await tv.eval(`(() => { const el = document.querySelector('[data-name="sell-order-button"]'); const r = el && el.getBoundingClientRect(); return r ? {x:r.x+r.width/2,y:r.y+r.height/2} : null; })()`);
      if (sellPt) await tv.clickAt(sellPt.x, sellPt.y);
      const stFinal = await waitForOpenCount(dash, 0, 8000);
      await sleep(1500);
      const stSaved = await getDashState(dash);
      const saved = stSaved.trades[0];
      console.log("Final flat openTrades:", stFinal.openTrades.length);
      console.log("Saved Drag-Test Trade:", {
        id: saved?.id,
        entry: saved?.entryPrice,
        exit: saved?.exitPrice,
        initialSl: saved?.execution?.riskPlan?.initialSl,
        finalSl: saved?.execution?.riskPlan?.finalSl,
        initialTp: saved?.execution?.riskPlan?.initialTp,
        finalTp: saved?.execution?.riskPlan?.finalTp,
        slModifications: saved?.execution?.slModifications,
        tpModifications: saved?.execution?.tpModifications,
        recon: saved?.reconciliation?.status,
      });
    }
    tv.close();
    dash.close();
  }
}

main().catch((err) => {
  console.error("DRAG TEST ERROR:", err);
  process.exit(1);
});
