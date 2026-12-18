import assert from "node:assert/strict";
import fs from "node:fs";

const CDP_HOST = "127.0.0.1" + ":" + "9222";
const CDP_HTTP = "http://" + CDP_HOST;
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
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.exception?.description || res.exceptionDetails.text);
    }
    return res.result ? res.result.value : undefined;
  }
  async screenshot(outPath) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    fs.writeFileSync(outPath, Buffer.from(res.data, "base64"));
  }
  close() {
    try {
      this.ws.close();
    } catch {}
  }
}

async function listTargets() {
  const res = await fetch(`${CDP_HTTP}/json/list`);
  return res.json();
}

async function main() {
  let targets = await listTargets();
  let dashTarget = targets.find((t) => t.type === "page" && t.url.startsWith(DASH_URL));
  let tvTarget = targets.find((t) => t.type === "page" && t.url.includes("tradingview.com/chart"));
  assert.ok(tvTarget, "TradingView chart tab not found");

  // 1. Reload unpacked extension so all Phase 5 code is active
  if (dashTarget) {
    console.log("Reloading EdgeBook extension...");
    const d = new CdpSession(dashTarget.webSocketDebuggerUrl);
    await d.connect();
    await d.eval("chrome.runtime.reload()").catch(() => {});
    d.close();
    await sleep(2500);
  }

  // Re-open dashboard tab if extension reload closed it
  targets = await listTargets();
  dashTarget = targets.find((t) => t.type === "page" && t.url.startsWith(DASH_URL));
  if (!dashTarget) {
    const created = await fetch(`${CDP_HTTP}/json/new?${encodeURIComponent(DASH_URL)}`, { method: "PUT" }).then((r) => r.json());
    dashTarget = created;
    await sleep(1500);
  }

  // Reload TradingView tab so updated MAIN-world adapter injects cleanly
  targets = await listTargets();
  tvTarget = targets.find((t) => t.type === "page" && t.url.includes("tradingview.com/chart"));
  const tv = new CdpSession(tvTarget.webSocketDebuggerUrl);
  await tv.connect();
  console.log("Reloading TradingView tab...");
  await tv.send("Page.reload", { ignoreCache: false });
  await sleep(8000);

  // Connect to dashboard & check Connection Doctor
  targets = await listTargets();
  dashTarget = targets.find((t) => t.type === "page" && t.url.startsWith(DASH_URL));
  const dash = new CdpSession(dashTarget.webSocketDebuggerUrl);
  await dash.connect();
  await dash.send("Page.reload", { ignoreCache: true });
  await sleep(1500);

  let state = await dash.eval(`new Promise(r => chrome.runtime.sendMessage({ type: "EB_GET_DASHBOARD_STATE" }, r))`);
  console.log("Connection Doctor:", state?.connectionDoctor?.status, "|", state?.connectionDoctor?.headline);

  if (!state?.connectionDoctor || state.connectionDoctor.status !== "green") {
    console.log("Re-injecting trading tabs...");
    await dash.eval(`new Promise(r => chrome.runtime.sendMessage({ type: "EB_REINJECT_TRADING_TABS" }, r))`);
    await sleep(3000);
    state = await dash.eval(`new Promise(r => chrome.runtime.sendMessage({ type: "EB_GET_DASHBOARD_STATE" }, r))`);
    console.log("Connection Doctor after reinject:", state?.connectionDoctor?.status, "|", state?.connectionDoctor?.headline);
  }

  // Verify zero EdgeBook DOM elements on TradingView
  const ebDomCount = await tv.eval(`document.querySelectorAll('[id*="edgebook" i], [class*="edgebook" i], [data-edgebook]').length`);
  assert.equal(ebDomCount, 0, `Expected 0 EdgeBook DOM elements on TV, found ${ebDomCount}`);
  console.log("Zero EdgeBook DOM on TradingView: PASS (0 elements)");

  // Check TradingView paper trading UI state (buy/sell buttons, current price, open positions)
  const tvInfo = await tv.eval(`(() => {
    const buyBtn = document.querySelector('[data-name="buy-button"], button[class*="buyButton"]');
    const sellBtn = document.querySelector('[data-name="sell-button"], button[class*="sellButton"]');
    const lastPriceMatch = document.title.match(/([0-9,]+\\.\\d+)/);
    return {
      title: document.title,
      lastPrice: lastPriceMatch ? Number(lastPriceMatch[1].replace(/,/g, "")) : null,
      hasBuyBtn: Boolean(buyBtn),
      hasSellBtn: Boolean(sellBtn),
      adapterLoaded: Boolean(window.__edgebookTvAdapterLoaded),
      trackedPositions: window.__edgebookAdapter ? window.__edgebookAdapter.getTrackedPositions() : [],
    };
  })()`);
  console.log("TV State:", JSON.stringify(tvInfo));

  await dash.send("Page.bringToFront");
  await sleep(500);
  await dash.screenshot("safari-extension/test-harness/live-screenshots/phase5-chrome-dashboard-ready.png");
  console.log("Saved screenshot: phase5-chrome-dashboard-ready.png");

  tv.close();
  dash.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
