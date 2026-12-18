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
      if (/token|auth|secret|signature|jwt|cookie|key|account_?id|address|wallet|email|user_?id|privy/i.test(k)) {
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
const vestTarget = targets.find((t) => t.type === "page" && /vest/i.test(t.url));
if (!vestTarget) { console.log("NO VEST TAB"); process.exit(1); }

const cdp = new CDP(vestTarget.webSocketDebuggerUrl);
await cdp.send("Network.enable");
await cdp.send("Runtime.enable");

const httpMap = new Map();
const captured = [];
const wsNonTicker = [];

cdp.on("Network.responseReceived", (p) => {
  const url = p.response && p.response.url;
  if (url && /vestmarkets\.com/i.test(url) && !/\.(js|css|svg|png|woff2?|ico)(\?|$)/i.test(url)) {
    httpMap.set(p.requestId, { url, status: p.response.status });
  }
});
cdp.on("Network.loadingFinished", async (p) => {
  if (!httpMap.has(p.requestId)) return;
  const meta = httpMap.get(p.requestId);
  httpMap.delete(p.requestId);
  try {
    const body = await cdp.send("Network.getResponseBody", { requestId: p.requestId });
    let parsed = null;
    try { parsed = JSON.parse(body.body); } catch {}
    captured.push({ url: meta.url.replace(/\?.*$/, ""), status: meta.status, sample: parsed ? sanitizeObj(parsed) : String(body.body).slice(0, 200) });
  } catch {}
});
cdp.on("Network.webSocketFrameReceived", (p) => {
  const payload = p.response && p.response.payloadData;
  if (!payload) return;
  let parsed = null;
  try { parsed = JSON.parse(payload); } catch {}
  if (parsed && typeof parsed === "object") {
    const ch = parsed.channel || "";
    if (!/@(ticker|depth|kline)/i.test(ch) && wsNonTicker.length < 30) {
      wsNonTicker.push(sanitizeObj(parsed));
    }
  }
});

// Check login state, bottom panel tabs, and EdgeBook globals
const uiInfo = await cdp.send("Runtime.evaluate", {
  expression: `JSON.stringify({
    title: document.title,
    ebEventModel: Boolean(window.EdgeBookEventModel),
    ebVestCfg: Boolean(window.EdgeBookVestConfig),
    ebDomCount: document.querySelectorAll('[id^="eb-"], [class*="edgebook"], [data-edgebook]').length,
    tabs: Array.from(document.querySelectorAll('button, [role="tab"]'))
      .map(el => (el.innerText || "").trim())
      .filter(t => /position|order|fill|trade|history|balance|tp|sl|account|sign|connect|login/i.test(t))
      .slice(0, 30)
  })`,
  returnByValue: true,
});
console.log("Vest UI & Injection Info:", uiInfo.result && uiInfo.result.value);

// Passively click read-only history/orders/positions tabs to trigger their REST GET calls
const tabNames = ["Positions", "Open Orders", "Order History", "Trade History", "Fills", "History"];
for (const name of tabNames) {
  await cdp.send("Runtime.evaluate", {
    expression: `(() => {
      const btn = Array.from(document.querySelectorAll('button, [role="tab"]'))
        .find(el => (el.innerText || "").trim().toLowerCase().startsWith(${JSON.stringify(name.toLowerCase())}));
      if (btn) { btn.click(); return btn.innerText.trim(); }
      return null;
    })()`,
    returnByValue: true,
  });
  await new Promise((r) => setTimeout(r, 900));
}

await new Promise((r) => setTimeout(r, 1500));

console.log("\n=== CAPTURED VEST API CALLS ON TAB CLICKS (" + captured.length + ") ===");
for (const c of captured) {
  console.log(`\n[HTTP ${c.status}] ${c.url}`);
  console.log(JSON.stringify(c.sample, null, 2).slice(0, 1400));
}
console.log("\n=== NON-TICKER WS FRAMES (" + wsNonTicker.length + ") ===");
for (const f of wsNonTicker) {
  console.log(JSON.stringify(f).slice(0, 600));
}

// Also check performance resource entries for all api-gateway calls made since page load
const perfRes = await cdp.send("Runtime.evaluate", {
  expression: `JSON.stringify(
    performance.getEntriesByType('resource')
      .map(e => e.name)
      .filter(u => /api-gateway|vestmarkets/i.test(u) && !/\\.(js|css|png|svg|woff2?)(\\?|$)/i.test(u))
      .map(u => u.replace(/\\?.*$/, ''))
  )`,
  returnByValue: true,
});
console.log("\n=== ALL VEST API URLS IN PERFORMANCE LOG ===");
console.log(perfRes.result && perfRes.result.value);

cdp.close();
process.exit(0);
