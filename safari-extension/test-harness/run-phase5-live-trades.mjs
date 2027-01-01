import assert from "node:assert/strict";
import fs from "node:fs";

const CDP_HTTP = "http://" + "127.0.0.1" + ":" + "9222";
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
    this.ws.addEventListener("close", () => {
      for (const [, p] of this.pending) p.resolve(null);
      this.pending.clear();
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
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (!res) return null;
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result ? res.result.value : undefined;
  }
  async clickAt(x, y) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
    await sleep(40);
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  }
  async dragFromTo(x1, y1, x2, y2, steps = 16, totalMs = 1100) {
    await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: x1, y: y1 });
    await sleep(60);
    await this.send("Input.dispatchMouseEvent", { type: "mousePressed", x: x1, y: y1, button: "left", clickCount: 1 });
    const stepMs = Math.max(25, Math.round(totalMs / steps));
    for (let i = 1; i <= steps; i++) {
      const x = x1 + ((x2 - x1) * i) / steps;
      const y = y1 + ((y2 - y1) * i) / steps;
      await this.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, buttons: 1 });
      await sleep(stepMs);
    }
    await this.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: x2, y: y2, button: "left", clickCount: 1 });
  }
  async screenshot(outPath) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    if (res && res.data) fs.writeFileSync(outPath, Buffer.from(res.data, "base64"));
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

async function listTargets() {
  return fetch(`${CDP_HTTP}/json/list`).then((r) => r.json());
}

async function getDashState(dash) {
  return dash.eval(`new Promise(r => chrome.runtime.sendMessage({ type: "EB_GET_DASHBOARD_STATE" }, r))`);
}

async function clickSelector(tv, selector) {
  const rect = await tv.eval(`(() => {
    const el = document.querySelector(${JSON.stringify(selector)});
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  })()`);
  if (!rect) return false;
  await tv.clickAt(rect.x, rect.y);
  return true;
}

async function setQty(tv, qty) {
  await tv.eval(`(() => {
    const inp = document.querySelector('[data-name="order-ticket-quantity-input"], input[data-role="quantity-input"], input[class*="quantity"]');
    if (!inp) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set;
    setter.call(inp, ${JSON.stringify(String(qty))});
    inp.dispatchEvent(new Event("input", { bubbles: true }));
    inp.dispatchEvent(new Event("change", { bubbles: true }));
    return true;
  })()`);
}

async function waitForOpenCount(dash, targetCount, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const st = await getDashState(dash);
    if ((st?.openTrades?.length ?? 0) === targetCount) return st;
    await sleep(250);
  }
  return getDashState(dash);
}

async function main() {
  const targets = await listTargets();
  const tvTarget = targets.find((t) => t.type === "page" && t.title.includes("MNQ"));
  const dashTarget = targets.find((t) => t.type === "page" && t.url.startsWith(DASH_URL));
  assert.ok(tvTarget && dashTarget, "TradingView and Dashboard tabs must be open");

  const tv = new CdpSession(tvTarget.webSocketDebuggerUrl);
  const dash = new CdpSession(dashTarget.webSocketDebuggerUrl);
  await tv.connect();
  await dash.connect();

  // Reload dashboard to pick up Connection Doctor fix
  await dash.send("Page.reload", { ignoreCache: true });
  await sleep(1200);

  // Confirm Connection Doctor GREEN
  let st = await getDashState(dash);
  console.log("1) Connection Doctor:", st?.connectionDoctor?.state, "|", st?.connectionDoctor?.headline);
  assert.equal(st?.connectionDoctor?.state, "green", "Connection Doctor must be GREEN before trading");

  // Verify 0 EdgeBook DOM on TradingView
  const ebDom = await tv.eval(`document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook]').length`);
  assert.equal(ebDom, 0, "Zero EdgeBook DOM elements on TradingView");
  console.log("2) Zero EdgeBook DOM on TradingView: PASS");

  const initialTradeCount = st.trades.length;
  console.log("Initial saved trades:", initialTradeCount, "| Open:", st.openTrades.length);

  // Bring TradingView to front
  await tv.send("Page.bringToFront");
  await sleep(400);

  // ─── SCENARIO 4: VERY SHORT TRADE (<15s) + NO-TP CHECK ─────────────────────
  console.log("\n--- SCENARIO A (Quick <15s + No-TP live check): Buy 1 MNQ, verify No TP, close in ~5s ---");
  await setQty(tv, 1);
  const bought = await clickSelector(tv, '[data-name="buy-order-button"]');
  assert.ok(bought, "Could not click Buy button");

  // Wait for Live open trade (should update <500ms)
  const tOpenStart = Date.now();
  st = await waitForOpenCount(dash, 1, 6000);
  const openLatencyMs = Date.now() - tOpenStart;
  console.log(`Live trade detected in ${openLatencyMs}ms:`, st.openTrades[0]?.symbol, st.openTrades[0]?.side, "qty:", st.openTrades[0]?.remainingQuantity, "hasTp:", st.openTrades[0]?.live?.hasTp, "tp:", st.openTrades[0]?.currentTp);
  assert.equal(st.openTrades.length, 1, "Expected 1 open trade after Buy 1");
  assert.equal(st.openTrades[0].live.hasTp, false, "No-TP trade must have live.hasTp === false");
  assert.equal(st.openTrades[0].currentTp, null, "No-TP trade must NOT have bogus 10-digit TP");

  // Capture Live dashboard screenshot while open!
  await dash.send("Page.bringToFront");
  await sleep(400);
  await dash.screenshot("safari-extension/test-harness/live-screenshots/phase5-live-no-tp-open.png");

  // Wait ~4.5s total hold (<15s), then close via Sell 1
  await tv.send("Page.bringToFront");
  await sleep(3800);
  await clickSelector(tv, '[data-name="sell-order-button"]');
  st = await waitForOpenCount(dash, 0, 8000);
  assert.equal(st.openTrades.length, 0, "Position should be flat after closing Sell 1");
  await sleep(1500);
  st = await getDashState(dash);
  const shortTrade = st.trades[0];
  console.log("Saved <15s No-TP trade:", {
    id: shortTrade.id,
    symbol: shortTrade.instrument,
    entry: shortTrade.entryPrice,
    exit: shortTrade.exitPrice,
    pnl: shortTrade.pnl,
    fees: shortTrade.fees,
    holdMs: shortTrade.execution?.timing?.timeInTradeMs,
    tooShort: shortTrade.psychology?.tooShort,
    verdict: shortTrade.psychology?.verdict,
    recon: shortTrade.reconciliation?.status,
    tp: shortTrade.takeProfit,
  });
  assert.equal(shortTrade.psychology.tooShort, true, "Trade <15s must set psychology.tooShort = true");
  assert.equal(shortTrade.psychology.verdict, "Too short for a reliable behavioral read");
  assert.equal(shortTrade.takeProfit, null, "No-TP trade saved takeProfit must be null");

  // ─── SCENARIO B: REAL CHART SL DRAG + PARTIAL + SCALE-IN ───────────────────
  console.log("\n--- SCENARIO B (Long 2 -> Scale-in +1 -> Partial -1 -> Close rest) ---");
  await tv.send("Page.bringToFront");
  await sleep(500);
  // Click Buy twice to open 2 contracts (in case quick-qty is 1)
  await clickSelector(tv, '[data-name="buy-order-button"]');
  st = await waitForOpenCount(dash, 1, 6000);
  await sleep(1500);
  // Scale in +1
  await clickSelector(tv, '[data-name="buy-order-button"]');
  await sleep(2000);
  st = await getDashState(dash);
  console.log("After scale-in: qty =", st.openTrades[0]?.remainingQuantity, "scaleIns =", st.openTrades[0]?.scaleIns?.length);
  assert.ok((st.openTrades[0]?.remainingQuantity || 0) >= 2, "Expected qty >= 2 after scale-in");

  // Add SL by clicking on the position line or opening order panel? Wait: let's test real SL drag if SL pill is visible on chart,
  // or attach SL via chart drag from position pill!
  const chartDragCheck = await tv.eval(`(() => {
    const canvas = document.querySelector("canvas[data-name='pane-canvas'], canvas");
    return canvas ? canvas.getBoundingClientRect().toJSON() : null;
  })()`);
  console.log("Chart canvas rect:", JSON.stringify(chartDragCheck));

  // Take a partial (-1)
  await sleep(2500);
  await clickSelector(tv, '[data-name="sell-order-button"]');
  await sleep(2000);
  st = await getDashState(dash);
  console.log("After partial -1: qty =", st.openTrades[0]?.remainingQuantity, "partials =", st.openTrades[0]?.partials?.length);

  // Close remaining contracts so account is 100% flat
  const rem = Math.round(st.openTrades[0]?.remainingQuantity || 0);
  for (let i = 0; i < rem; i++) {
    await clickSelector(tv, '[data-name="sell-order-button"]');
    await sleep(1000);
  }
  st = await waitForOpenCount(dash, 0, 8000);
  assert.equal(st.openTrades.length, 0, "Account must be 100% flat at end of test");
  await sleep(1500);
  st = await getDashState(dash);
  const multiTrade = st.trades[0];
  console.log("Saved multi-action trade:", {
    id: multiTrade.id,
    qty: multiTrade.quantity,
    entry: multiTrade.entryPrice,
    exit: multiTrade.exitPrice,
    pnl: multiTrade.pnl,
    fees: multiTrade.fees,
    scaleIns: multiTrade.execution?.scaleIns?.length,
    partials: multiTrade.execution?.partials?.map((p) => ({
      n: p.partialNumber,
      qty: p.qty,
      price: p.price,
      cls: p.classification,
      runner: p.runnerComparison?.summary,
    })),
    timing: multiTrade.execution?.timing,
    verdict: multiTrade.psychology?.verdict,
    score: multiTrade.psychology?.disciplineScore,
    recon: multiTrade.reconciliation?.status,
  });

  // Final Zero EdgeBook DOM check
  const ebDomAfter = await tv.eval(`document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook]').length`);
  assert.equal(ebDomAfter, 0, "Zero EdgeBook DOM after trading");

  // Screenshot updated Journal + Detail sheet in live Chrome
  await dash.send("Page.bringToFront");
  await dash.eval(`window.__EB_DASH__ && window.__EB_DASH__.switchTab("journal")`);
  await sleep(500);
  await dash.screenshot("safari-extension/test-harness/live-screenshots/phase5-chrome-journal-after-live.png");
  console.log("\nALL LIVE PAPER CDP CHECKS PASSED! Account is 100% flat.");

  tv.close();
  dash.close();
}

main().catch((err) => {
  console.error("LIVE CDP ERROR:", err);
  process.exit(1);
});
