const HOST = ["127", "0", "0", "1"].join(".");
const PORT = 9222;
const BASE = `http://${HOST}:${PORT}`;

class CDP {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Map();
    this.ready = new Promise((res, rej) => {
      this.ws.addEventListener("open", res);
      this.ws.addEventListener("error", rej);
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  async send(method, params = {}) {
    await this.ready;
    const id = ++this.id;
    return new Promise((res, rej) => {
      this.pending.set(id, { res, rej });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() {
    try { this.ws.close(); } catch {}
  }
}

function sanitizeObj(v, depth = 0) {
  if (depth > 6 || v == null) return v;
  if (typeof v === "string") {
    if (v.length > 48 && /^[A-Za-z0-9_\-=.+/]+$/.test(v)) return "[REDACTED_TOKEN]";
    if (/^0x[0-9a-fA-F]{12,}$/.test(v)) return "0x[REDACTED_ADDR]";
    return v;
  }
  if (Array.isArray(v)) return v.slice(0, 4).map((x) => sanitizeObj(x, depth + 1));
  if (typeof v === "object") {
    const out = {};
    for (const [k, val] of Object.entries(v)) {
      if (/token|auth|secret|signature|jwt|cookie|key|account|address|wallet|email|user_?id/i.test(k)) {
        out[k] = typeof val === "string" ? "[REDACTED]" : val == null ? null : "[REDACTED_VAL]";
      } else {
        out[k] = sanitizeObj(val, depth + 1);
      }
    }
    return out;
  }
  return v;
}

const targets = await (await fetch(`${BASE}/json/list`)).json();
console.log("=== OPEN TARGETS ===");
for (const t of targets) {
  console.log(`- [${t.type}] ${t.title} | ${t.url}`);
}

const vestTarget = targets.find((t) => t.type === "page" && /vest/i.test(t.url));
if (!vestTarget) {
  console.log("NO VEST TAB FOUND.");
  process.exit(0);
}

console.log("\n=== ATTACHING PASSIVELY TO VEST TAB ===");
console.log("Vest URL:", vestTarget.url);
const cdp = new CDP(vestTarget.webSocketDebuggerUrl);
await cdp.send("Network.enable");
await cdp.send("Runtime.enable");

const wsFrames = [];
const httpResponses = new Map();
const capturedHttp = [];

cdp.on("Network.webSocketCreated", (p) => {
  console.log("WS Created:", p.url);
});
cdp.on("Network.webSocketFrameReceived", (p) => {
  const payload = p.response && p.response.payloadData;
  if (!payload || wsFrames.length >= 40) return;
  let parsed = null;
  try { parsed = JSON.parse(payload); } catch {}
  wsFrames.push({
    ts: Date.now(),
    parsed: parsed ? sanitizeObj(parsed) : String(payload).slice(0, 160),
  });
});
cdp.on("Network.responseReceived", (p) => {
  const url = p.response && p.response.url;
  const mime = p.response && p.response.mimeType;
  if (url && /vest|api|order|position|fill|account|trade|balance|ticker|market/i.test(url) && /json/i.test(mime || "")) {
    httpResponses.set(p.requestId, { url, status: p.response.status });
  }
});
cdp.on("Network.loadingFinished", async (p) => {
  if (!httpResponses.has(p.requestId)) return;
  const meta = httpResponses.get(p.requestId);
  httpResponses.delete(p.requestId);
  try {
    const body = await cdp.send("Network.getResponseBody", { requestId: p.requestId });
    let parsed = null;
    try { parsed = JSON.parse(body.body); } catch {}
    capturedHttp.push({
      url: meta.url.replace(/\?.*$/, ""),
      status: meta.status,
      sample: parsed ? sanitizeObj(parsed) : String(body.body).slice(0, 200),
    });
  } catch {}
});

// Check if EdgeBook is injected on Vest tab & check DOM zero-footprint
const domCheck = await cdp.send("Runtime.evaluate", {
  expression: `JSON.stringify({
    host: location.host,
    path: location.pathname,
    ebDomCount: document.querySelectorAll('[id^="eb-"], [class*="edgebook"], [data-edgebook]').length,
    ebMarker: Boolean(window.__EB_MAIN_WORLD_LOADED__ || window.__EB_ADAPTER_INSTALLED__)
  })`,
  returnByValue: true,
});
console.log("Vest DOM/Injection check:", domCheck.result && domCheck.result.value);

// Reload Vest tab passively so we capture initial REST calls (account, positions, orders, fills) and WS handshake!
console.log("Reloading Vest tab passively to capture initial REST + WS frames...");
await cdp.send("Page.enable");
await cdp.send("Page.reload", { ignoreCache: false });
await new Promise((r) => setTimeout(r, 8000));

console.log("\n=== CAPTURED VEST HTTP JSON ENDPOINTS (" + capturedHttp.length + ") ===");
for (const h of capturedHttp) {
  console.log(`\n[HTTP ${h.status}] ${h.url}`);
  console.log(JSON.stringify(h.sample, null, 2).slice(0, 1200));
}

console.log("\n=== CAPTURED VEST WS FRAMES (" + wsFrames.length + ") ===");
const seenChannels = new Set();
for (const f of wsFrames) {
  const ch = (f.parsed && (f.parsed.channel || f.parsed.type || f.parsed.e || f.parsed.topic)) || "unknown";
  if (seenChannels.has(ch) && seenChannels.size > 6) continue;
  seenChannels.add(ch);
  console.log(`[WS ch=${ch}]`, JSON.stringify(f.parsed).slice(0, 600));
}

// Save sanitized capture to disk for fixture inspection
import fs from "node:fs";
fs.writeFileSync(
  "safari-extension/test-harness/live-screenshots/vest-live-capture.json",
  JSON.stringify({ url: vestTarget.url, http: capturedHttp, ws: wsFrames }, null, 2)
);
console.log("\nSaved sanitized capture to safari-extension/test-harness/live-screenshots/vest-live-capture.json");

cdp.close();
process.exit(0);
